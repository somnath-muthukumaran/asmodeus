package work

import (
	"context"
	"net/url"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	// lookWithin is how long reading the code may take, startWithin how long a
	// start may stay silent, and stepWithin every other step.
	lookWithin  = 2 * time.Minute
	startWithin = 25 * time.Minute
	stepWithin  = 2 * time.Minute

	mostRepositories = 50
	mostCalls        = 500

	goneText      = "This is not here any more. Choose the folder again."
	wrongStepText = "This cannot be done now."
	notAskedText  = "Nobody asked for this."
	testsTitle    = "Add a small basic set of tests"

	noStrategyText = "This strategy does not exist."
)

// connection is code that a person looks at before it belongs to an app. It is
// found out anew each time, so it is not kept anywhere else. A person has one.
type connection struct {
	contracts.Connection
	// from is what the person typed, keys and all. The shown one is covered.
	from string
	// do is the last step that was asked for, and about what it is about.
	do    contracts.ConnectionWorkDo
	about []contracts.FoundRepository
	// pending is set until the runner has taken the step.
	pending bool
	// running is set once the runner has been told to start something.
	running bool
	// since is when the step was asked for, taken or last reported.
	since time.Time
	// product is what the person said yes to, while its folder is made.
	product *agreedProduct
	// places are the repositories of an app that is looked at again. Their keys
	// are their ids.
	places []contracts.FoundRepository
}

// at is the connection as it is, also when the runner is too late.
func (c connection) at(now time.Time) contracts.Connection {
	shown := c.Connection
	var within time.Duration
	switch {
	case shown.State == contracts.ConnectionStateLooking:
		within = lookWithin
	case shown.State == contracts.ConnectionStateStarting && !c.pending:
		within = startWithin
	case shown.State == contracts.ConnectionStateStarting || shown.State == contracts.ConnectionStateChanging:
		within = stepWithin
	default:
		return shown
	}
	if now.Sub(c.since) <= within {
		return shown
	}
	reason := tooLongText
	if c.pending {
		reason = noRunnerText
	}
	shown.State, shown.Reason = contracts.ConnectionStateFailed, &reason
	return shown
}

// connectionOf is the one of this person with this id. That of somebody else is
// not there. The caller holds the lock.
func (s *Service) connectionOf(person, id string) (*connection, error) {
	c := s.connections[person]
	if c == nil || c.Id != id {
		return nil, refuse(contracts.ErrorCodeNotFound, goneText)
	}
	return c, nil
}

func (s *Service) order(person string, work contracts.ConnectionWork) {
	s.orders[person] = append(s.orders[person], work)
}

// halt lets the runner end what it started. The caller holds the lock.
func (s *Service) halt(person string, c *connection) {
	if !c.running {
		return
	}
	c.running = false
	s.order(person, contracts.ConnectionWork{Id: c.Id, From: c.from, Do: contracts.ConnectionWorkDoStop,
		Repositories: []contracts.FoundRepository{}})
}

func (s *Service) forget(person string) {
	if c := s.connections[person]; c != nil {
		s.halt(person, c)
		delete(s.connections, person)
	}
}

func (s *Service) ask(c *connection, do contracts.ConnectionWorkDo, state contracts.ConnectionState,
	about []contracts.FoundRepository) {
	c.do, c.State, c.about, c.pending, c.since, c.Reason = do, state, about, true, s.Now(), nil
}

// Connect lets the runner of a person look at a folder or an address. It takes
// the place of what that person looked at before.
func (s *Service) Connect(person contracts.Person, body contracts.ConnectCode) (contracts.Connection, error) {
	from := strings.TrimSpace(body.From)
	places := []contracts.FoundRepository{}
	if body.AppId != nil {
		var err error
		if from, places, err = s.placesOf(*body.AppId); err != nil {
			return contracts.Connection{}, err
		}
	}
	if len([]rune(from)) > 2000 || strings.ContainsAny(from, "\r\n\x00") {
		return contracts.Connection{}, invalid("Name one folder or one address.")
	}
	if address, err := url.Parse(from); err == nil && address.User != nil {
		if _, secret := address.User.Password(); secret {
			return contracts.Connection{}, invalid("Take the password out of the address. Git asks for it on your computer.")
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.forget(person.Id)
	c := &connection{Connection: contracts.Connection{Id: newToken(), From: cover(from),
		Repositories: []contracts.FoundRepository{}}, from: from, places: places}
	s.ask(c, contracts.ConnectionWorkDoLook, contracts.ConnectionStateLooking, places)
	s.connections[person.Id] = c
	return c.Connection, nil
}

// Connection says what was found and how it started.
func (s *Service) Connection(person contracts.Person, id string) (contracts.Connection, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.connectionOf(person.Id, id)
	if err != nil {
		return contracts.Connection{}, err
	}
	return c.at(s.Now()), nil
}

// ForgetConnection drops what was found, and ends what was started.
func (s *Service) ForgetConnection(person contracts.Person, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := s.connectionOf(person.Id, id); err != nil {
		return err
	}
	s.forget(person.Id)
	return nil
}

// GoOnConnecting asks for the next step with what was found.
func (s *Service) GoOnConnecting(person contracts.Person, id string, body contracts.ConnectionStep) (contracts.Connection, error) {
	var none contracts.Connection
	places, err := takenPlaces(s.Store)
	if err != nil {
		return none, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.connectionOf(person.Id, id)
	if err != nil {
		return none, err
	}
	state := c.at(s.Now()).State
	wrong := refuse(contracts.ErrorCodeWrongStep, wrongStepText)
	if body.Do == contracts.ConnectionStepDoStop {
		if state != contracts.ConnectionStateStarting && state != contracts.ConnectionStateStarted &&
			(state != contracts.ConnectionStateFailed || !c.running) {
			return none, wrong
		}
		s.halt(person.Id, c)
		c.do, c.State, c.pending, c.Start, c.Reason = contracts.ConnectionWorkDoStop, contracts.ConnectionStateFound, false, nil, nil
		return c.Connection, nil
	}
	if state == contracts.ConnectionStateLooking || state == contracts.ConnectionStateChanging ||
		state == contracts.ConnectionStateStarting {
		return none, wrong
	}
	var do contracts.ConnectionWorkDo
	var next contracts.ConnectionState
	about := []contracts.FoundRepository{}
	switch body.Do {
	case contracts.ConnectionStepDoLook:
		do, next = contracts.ConnectionWorkDoLook, contracts.ConnectionStateLooking
		about = append(about, c.places...)
	case contracts.ConnectionStepDoBeginGit, contracts.ConnectionStepDoSaveChanges:
		i := slices.IndexFunc(c.Repositories, func(r contracts.FoundRepository) bool { return r.Key == text(body.Key) })
		if i < 0 {
			return none, invalid("Choose a folder that was found.")
		}
		one := c.Repositories[i]
		begins := body.Do == contracts.ConnectionStepDoBeginGit
		if begins && one.Git == contracts.FoundRepositoryGitReady ||
			!begins && (one.Git != contracts.FoundRepositoryGitReady || one.Unsaved == 0) {
			return none, wrong
		}
		do, next, about = contracts.ConnectionWorkDo(body.Do), contracts.ConnectionStateChanging, append(about, one)
	case contracts.ConnectionStepDoStart:
		var run []contracts.ChosenRepository
		if body.Run != nil {
			run = *body.Run
		}
		if about, err = chosen(c.Repositories, run, places); err != nil {
			return none, err
		}
		do, next = contracts.ConnectionWorkDoStart, contracts.ConnectionStateStarting
	default:
		return none, invalid("This is not a step of connecting.")
	}
	s.halt(person.Id, c)
	c.Start = nil
	s.ask(c, do, next, about)
	return c.Connection, nil
}

// TakeConnection gives the runner of a person the next thing to do, once. It
// returns nil when there is nothing.
func (s *Service) TakeConnection(person contracts.Person) *contracts.ConnectionWork {
	s.mu.Lock()
	defer s.mu.Unlock()
	if all := s.orders[person.Id]; len(all) > 0 {
		s.orders[person.Id] = all[1:]
		return &all[0]
	}
	c := s.connections[person.Id]
	if c == nil || !c.pending || c.at(s.Now()).State == contracts.ConnectionStateFailed {
		return nil
	}
	c.pending, c.since = false, s.Now()
	c.running = c.running || c.do == contracts.ConnectionWorkDoStart
	work := &contracts.ConnectionWork{Id: c.Id, From: c.from, Do: c.do, Repositories: c.about}
	if c.product != nil {
		work.Product = &c.product.make
	}
	return work
}

// ReportConnection keeps what the runner found or did for its person.
func (s *Service) ReportConnection(ctx context.Context, person contracts.Person, id string, body contracts.ConnectionReport) (contracts.Connection, error) {
	var none contracts.Connection
	if body.Found == nil && body.Start == nil && body.Saved == nil && body.Problem == nil {
		return none, invalid("The report is empty.")
	}
	places, err := takenPlaces(s.Store)
	if err != nil {
		return none, err
	}
	var found []contracts.FoundRepository
	if body.Found != nil {
		if found, err = checkFound(*body.Found, places); err != nil {
			return none, err
		}
	}
	if body.Found != nil {
		if with, err := s.rulesAdded(ctx, person, id, found); with || err != nil {
			return contracts.Connection{Id: id, Repositories: found, State: contracts.ConnectionStateFound}, err
		}
		if made, one, err := s.productMade(ctx, person, id, found); made || err != nil {
			return one, err
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.connectionOf(person.Id, id)
	if err != nil {
		return none, err
	}
	looks := c.do == contracts.ConnectionWorkDoLook
	changes := c.do == contracts.ConnectionWorkDoBeginGit || c.do == contracts.ConnectionWorkDoSaveChanges
	starts := c.do == contracts.ConnectionWorkDoStart
	if c.pending || c.do == contracts.ConnectionWorkDoStop ||
		body.Found != nil && !looks && !changes || body.Saved != nil && c.do != contracts.ConnectionWorkDoSaveChanges ||
		body.Start != nil && (!starts || c.State == contracts.ConnectionStateFailed) {
		return none, refuse(contracts.ErrorCodeWrongStep, notAskedText)
	}
	if body.Calls != nil && body.Found == nil {
		return none, invalid("Calls come with the repositories.")
	}
	var start *contracts.StartReport
	if body.Start != nil {
		if start, err = checkStart(*body.Start, c.about); err != nil {
			return none, err
		}
	}
	if body.Saved != nil {
		saved := cut(*body.Saved, 200)
		c.Saved, c.State, c.Reason = &saved, contracts.ConnectionStateFound, nil
	}
	if body.Found != nil {
		if looks {
			c.Repositories = found
		} else {
			// Only what changed may come.
			all := slices.Clone(c.Repositories)
			for _, one := range found {
				if i := slices.IndexFunc(all, func(r contracts.FoundRepository) bool { return r.Key == one.Key }); i >= 0 {
					all[i] = one
				} else if len(all) < mostRepositories {
					all = append(all, one)
				}
			}
			c.Repositories = all
		}
		if body.Calls != nil {
			calls := checkCalls(*body.Calls, c.Repositories)
			c.Calls = &calls
		}
		c.State, c.Reason = contracts.ConnectionStateFound, nil
	}
	if start != nil {
		c.Start, c.Reason = start, nil
		c.State = contracts.ConnectionStateStarting
		if start.Done {
			c.State = contracts.ConnectionStateStarted
		}
	}
	if body.Problem != nil {
		reason := cut(*body.Problem, 300)
		c.State, c.Reason = contracts.ConnectionStateFailed, &reason
	}
	c.since = s.Now()
	return c.Connection, nil
}

// rulesAdded lets the work in a new app begin with the rules that its person
// wanted. The connection is gone by then. It says whether the report was about it.
func (s *Service) rulesAdded(ctx context.Context, person contracts.Person, id string, found []contracts.FoundRepository) (bool, error) {
	key := appMadeKey(person.Id, id)
	s.mu.Lock()
	asked, ok := s.ruled[key]
	delete(s.ruled, key)
	s.mu.Unlock()
	if !ok {
		return false, nil
	}
	return true, s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		app := ""
		if err := st.kept(key, &app); err != nil {
			return err
		}
		all, err := st.repositoriesOf(app)
		if err != nil {
			return err
		}
		for _, before := range asked {
			now := slices.IndexFunc(found, func(r contracts.FoundRepository) bool { return r.Key == before.Key && r.HasRules })
			at := slices.IndexFunc(all, func(r contracts.Repository) bool { return r.Place == before.Place })
			// Main may have moved on by a merge, which counts more.
			if now < 0 || at < 0 || text(found[now].Commit) == "" || text(all[at].LastGoodCommit) != text(before.Commit) {
				continue
			}
			all[at].LastGoodCommit = found[now].Commit
			if err := st.save(&all[at]); err != nil {
				return err
			}
		}
		return nil
	})
}

// cut covers keys and keeps the start of a text.
func cut(words string, signs int) string {
	all := []rune(cover(words))
	return string(all[:min(len(all), signs)])
}

func cutOptional(words *string, signs int) *string {
	if words == nil {
		return nil
	}
	return optionalText(cut(*words, signs))
}

func cutAll(list []string, most, signs int) []string {
	all := make([]string, 0, min(len(list), most))
	for _, one := range list[:min(len(list), most)] {
		all = append(all, cut(one, signs))
	}
	return all
}

func cutRun(run contracts.FoundRun) contracts.FoundRun {
	for _, one := range []**string{&run.Install, &run.Build, &run.Test, &run.Start, &run.Address, &run.ReadyWhen} {
		*one = cutOptional(*one, 2000)
	}
	run.Settings = cutAll(run.Settings, 100, 200)
	if run.Database != nil {
		database := *run.Database
		database.Setting = cut(database.Setting, 200)
		database.Name = cutOptional(database.Name, 200)
		run.Database = &database
	}
	return run
}

// samePlace makes two ways to write a folder or an address comparable.
func samePlace(place string) string {
	place = strings.TrimRight(strings.TrimSpace(place), "/")
	if filepath.IsAbs(place) {
		return filepath.Clean(place)
	}
	return strings.TrimSuffix(place, ".git")
}

// takenPlaces says which app has each place. Archived apps let theirs go.
func takenPlaces(r store.Reader) (map[string]string, error) {
	apps, err := store.List[contracts.App](r, store.Of{})
	if err != nil {
		return nil, err
	}
	repositories, err := store.List[contracts.Repository](r, store.Of{})
	places := map[string]string{}
	for _, one := range repositories {
		if slices.ContainsFunc(apps, func(a contracts.App) bool { return a.Id == one.AppId && !a.Archived }) {
			places[samePlace(one.Place)] = one.AppId
		}
	}
	return places, err
}

func checkFound(found []contracts.FoundRepository, places map[string]string) ([]contracts.FoundRepository, error) {
	if len(found) > mostRepositories {
		return nil, invalid("There are more than 50 repositories. Choose a smaller folder.")
	}
	all := make([]contracts.FoundRepository, 0, len(found))
	keys := map[string]bool{}
	for _, one := range found {
		if one.Key == "" || len(one.Key) > 200 || keys[one.Key] || one.Unsaved < 0 || !one.Git.Valid() || !one.Run.Kind.Valid() {
			return nil, invalid("This is not something that was found in a folder.")
		}
		keys[one.Key] = true
		one.BelongsTo = nil
		if app, taken := places[samePlace(one.Place)]; taken {
			one.BelongsTo = &app
		}
		one.Name, one.Place = cut(one.Name, 200), cut(one.Place, 2000)
		one.MainBranch, one.Commit = cutOptional(one.MainBranch, 200), cutOptional(one.Commit, 100)
		one.Languages = cutAll(one.Languages, 20, 100)
		one.ProtectedFiles = cutAll(one.ProtectedFiles, 200, 500)
		one.Rules = cutOptional(one.Rules, longestText)
		one.Run = cutRun(one.Run)
		missing := make([]contracts.MissingTool, 0, min(len(one.Missing), 20))
		for _, m := range one.Missing[:min(len(one.Missing), 20)] {
			missing = append(missing, contracts.MissingTool{Name: cut(m.Name, 100), Command: cutOptional(m.Command, 500)})
		}
		one.Missing = missing
		all = append(all, one)
	}
	return all, nil
}

// checkCalls keeps the calls between two repositories that were found.
func checkCalls(calls []contracts.FoundCall, found []contracts.FoundRepository) []contracts.FoundCall {
	known := func(key string) bool {
		return slices.ContainsFunc(found, func(r contracts.FoundRepository) bool { return r.Key == key })
	}
	all := []contracts.FoundCall{}
	for _, one := range calls {
		if len(all) == mostCalls {
			break
		}
		if one.Caller == one.Called || !known(one.Caller) || !known(one.Called) {
			continue
		}
		one.File, one.Names = cut(one.File, 500), cutAll(one.Names, 20, 200)
		if !slices.ContainsFunc(all, func(o contracts.FoundCall) bool { return sameCall(o, one) }) {
			all = append(all, one)
		}
	}
	return all
}

func sameCall(a, b contracts.FoundCall) bool {
	return a.Caller == b.Caller && a.Called == b.Called && a.Kind == b.Kind && a.File == b.File
}

func lastLines(lines *[]string) *[]string {
	if lines == nil {
		return nil
	}
	all := cutAll((*lines)[max(0, len(*lines)-200):], 200, 500)
	return &all
}

func checkStart(report contracts.StartReport, about []contracts.FoundRepository) (*contracts.StartReport, error) {
	report.Doing, report.TestsOnly = cutOptional(report.Doing, 300), cutOptional(report.TestsOnly, 300)
	report.Address = cutOptional(report.Address, 500)
	unknown := invalid("This is not a part of what was started.")
	if len(report.Parts) > len(about) {
		return nil, unknown
	}
	parts := make([]contracts.StartedPart, 0, len(report.Parts))
	for _, part := range report.Parts {
		if !part.Went.Valid() || !slices.ContainsFunc(about, func(r contracts.FoundRepository) bool { return r.Key == part.Key }) {
			return nil, unknown
		}
		part.Problem, part.Lines = cutOptional(part.Problem, 500), lastLines(part.Lines)
		if part.Tests != nil {
			tests := *part.Tests
			if !tests.Outcome.Valid() {
				return nil, unknown
			}
			tests.Failed, tests.Lines = cutAll(tests.Failed, 500, 500), lastLines(tests.Lines)
			part.Tests = &tests
		}
		parts = append(parts, part)
	}
	report.Parts = parts
	return &report, nil
}

var settingName = regexp.MustCompile(`^[A-Za-z_]\w*$`)

var localAddress = regexp.MustCompile(`^https?://(localhost|127\.0\.0\.1):\{port\}(/|$)`)

// checkRun refuses what the runner would not start.
func checkRun(name string, run contracts.FoundRun) error {
	if run.Kind != contracts.RunKindTestsOnly && strings.TrimSpace(text(run.Start)) == "" {
		return invalid(name + " needs a command to start.")
	}
	if address := text(run.Address); address != "" && !localAddress.MatchString(address) {
		return invalid("The address of " + name + " has to be like http://localhost:{port}.")
	}
	settings := run.Settings
	if run.Database != nil {
		settings = append(slices.Clone(settings), run.Database.Setting)
	}
	for i, setting := range settings {
		if !settingName.MatchString(setting) || setting == "PORT" || slices.Contains(settings[:i], setting) {
			return invalid("Each setting of " + name + " needs its own name, of letters, digits and _, and not PORT.")
		}
	}
	return nil
}

// chosen are the found repositories that a person picked, in their order. Only
// how they run comes from the person, everything else is what was found.
func chosen(found []contracts.FoundRepository, picked []contracts.ChosenRepository,
	places map[string]string) ([]contracts.FoundRepository, error) {
	if len(picked) == 0 {
		return nil, invalid("Choose at least one repository.")
	}
	all := make([]contracts.FoundRepository, 0, len(picked))
	for _, pick := range picked {
		i := slices.IndexFunc(found, func(r contracts.FoundRepository) bool { return r.Key == pick.Key })
		if i < 0 || slices.ContainsFunc(all, func(r contracts.FoundRepository) bool { return r.Key == pick.Key }) {
			return nil, invalid("Choose repositories that were found, each once.")
		}
		one := found[i]
		if one.Git != contracts.FoundRepositoryGitReady || text(one.Commit) == "" || text(one.MainBranch) == "" {
			return nil, invalid(one.Name + " has nothing saved in Git yet.")
		}
		if _, taken := places[samePlace(one.Place)]; taken {
			return nil, invalid(one.Name + " belongs to another app already.")
		}
		one.Run = cutRun(pick.Run)
		if err := checkRun(one.Name, one.Run); err != nil {
			return nil, err
		}
		all = append(all, one)
	}
	return all, nil
}

func appMadeKey(person, connection string) string { return "app-of/" + person + "/" + connection }

// CreateApp makes an app of what was looked at, in one step. Sent again, it
// answers with the app that it made.
func (s *Service) CreateApp(ctx context.Context, person contracts.Person, body contracts.NewApp) (app contracts.App, err error) {
	s.mu.Lock()
	var found contracts.Connection
	var started *contracts.StartReport
	c, gone := s.connectionOf(person.Id, body.ConnectionId)
	from := ""
	if gone == nil {
		found, started, from = c.at(s.Now()), c.Start, c.from
	}
	s.mu.Unlock()

	var rules []contracts.FoundRepository
	made := false
	err = s.do(ctx, person, contracts.EventCommandCreate, func(st *step) error {
		rules, made = []contracts.FoundRepository{}, false
		id := ""
		if err := st.kept(appMadeKey(person.Id, body.ConnectionId), &id); err != nil {
			return err
		}
		if id != "" {
			app, err = store.Get[contracts.App](st, id)
			return err
		}
		if gone != nil {
			return gone
		}
		if found.State == contracts.ConnectionStateLooking || found.State == contracts.ConnectionStateChanging {
			return refuse(contracts.ErrorCodeWrongStep, wrongStepText)
		}
		places, err := takenPlaces(st)
		if err != nil {
			return err
		}
		picked, err := chosen(found.Repositories, body.Repositories, places)
		if err != nil {
			return err
		}
		if app, err = st.newApp(body); err != nil {
			return err
		}
		if body.AddRules != nil {
			for _, key := range *body.AddRules {
				i := slices.IndexFunc(picked, func(r contracts.FoundRepository) bool { return r.Key == key })
				if i < 0 {
					return invalid("Only a chosen repository can get an AGENTS.md.")
				}
				if !picked[i].HasRules && strings.TrimSpace(text(picked[i].Rules)) != "" {
					rules = append(rules, picked[i])
				}
			}
		}
		ids, err := st.addRepositories(&app, picked, started, isTrue(body.AddTests))
		if err != nil {
			return err
		}
		if err := st.addAgreements(body.Calls, found, picked, ids); err != nil {
			return err
		}
		if err := st.wireParts(&app); err != nil {
			return err
		}
		made = true
		return st.keep(appMadeKey(person.Id, body.ConnectionId), app.Id)
	})
	if err != nil || !made {
		return app, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, gone := s.connectionOf(person.Id, body.ConnectionId); gone == nil {
		s.forget(person.Id)
	}
	if len(rules) > 0 {
		s.ruled[appMadeKey(person.Id, body.ConnectionId)] = rules
		s.order(person.Id, contracts.ConnectionWork{Id: body.ConnectionId, From: from,
			Do: contracts.ConnectionWorkDoAddRules, Repositories: rules})
	}
	return app, nil
}

func (s *step) newApp(body contracts.NewApp) (contracts.App, error) {
	app, err := s.checkNewApp(body)
	if err != nil {
		return app, err
	}
	ask := true
	app.PeopleIds, app.AskBeforeWork = []string{s.person.Id}, &ask
	if body.PeopleIds != nil {
		if app.PeopleIds, err = s.checkTeam(*body.PeopleIds); err != nil {
			return app, err
		}
	}
	return app, s.save(&app)
}

// checkNewApp refuses a name or a key that another app has.
func (s *step) checkNewApp(body contracts.NewApp) (contracts.App, error) {
	name, err := s.checkName("", body.Name, string(body.Key))
	if err != nil {
		return contracts.App{}, err
	}
	if err := s.checkStrategy(s, body.Strategy); err != nil {
		return contracts.App{}, err
	}
	return contracts.App{Name: name, Key: body.Key, Strategy: body.Strategy}, nil
}

// addRepositories saves more repositories of an app, how they run, and the first
// ticket for tests when the person wants one.
func (s *step) addRepositories(app *contracts.App, picked []contracts.FoundRepository, started *contracts.StartReport,
	addTests bool) ([]string, error) {
	recipe := contracts.RunRecipe{Parts: []contracts.RunPart{}}
	if app.RunRecipe != nil {
		recipe.Parts = append(recipe.Parts, app.RunRecipe.Parts...)
	}
	var ids []string
	untested := -1
	for i, one := range picked {
		run := one.Run
		repository := contracts.Repository{
			AppId: app.Id, Name: one.Name, Place: one.Place, MainBranch: *one.MainBranch,
			Languages: one.Languages, ProtectedFiles: one.ProtectedFiles, LastGoodCommit: one.Commit,
		}
		runsAs(&repository, run)
		if started != nil {
			for _, part := range started.Parts {
				if part.Key == one.Key && part.Tests != nil && part.Tests.Outcome != contracts.MainTestsOutcomeDidNotRun {
					repository.FailingTests = &part.Tests.Failed
				}
			}
		}
		if err := s.save(&repository); err != nil {
			return nil, err
		}
		ids = append(ids, repository.Id)
		if untested < 0 && !one.HasTests && text(run.Test) == "" {
			untested = i
		}
		recipe.Parts = append(recipe.Parts, partOf(repository.Id, run))
	}
	app.RunRecipe = &recipe
	if err := s.save(app); err != nil {
		return nil, err
	}
	if !addTests {
		return ids, nil
	}
	i := max(untested, 0)
	path := contracts.TicketPathQuickFix
	ticket := contracts.Ticket{AppId: app.Id, OwnerId: s.person.Id, Title: testsTitle, Kind: contracts.TicketKindSmallChange, Path: &path}
	if err := s.newTicket(&ticket, []string{ids[i]}); err != nil {
		return nil, err
	}
	_, err := s.writeDocument(contracts.ItemKindTicket, ticket.Id, noteDocument(contracts.NoteText{
		Text: "Add a small basic set of tests for what the app does most, so that later changes are proven." +
			" Add one command that runs them.",
		Where:      "In the repository " + picked[i].Name + ".",
		HowToCheck: "The command runs the tests, and they pass on the code as it is.",
	}))
	return ids, err
}

func runsAs(repository *contracts.Repository, run contracts.FoundRun) {
	repository.Commands.Install, repository.Commands.Build = run.Install, run.Build
	repository.Commands.Test, repository.Commands.Start = run.Test, run.Start
}

func partOf(repositoryID string, run contracts.FoundRun) contracts.RunPart {
	return contracts.RunPart{
		RepositoryId: repositoryID, Kind: run.Kind, Install: run.Install, Start: run.Start, Address: run.Address,
		ReadyWhen: run.ReadyWhen, Tests: run.Test, Settings: run.Settings, Database: run.Database,
	}
}

// addAgreements saves the calls that the person confirmed. What was found
// counts, never what the request says about it.
func (s *step) addAgreements(kept *[]contracts.FoundCall, found contracts.Connection, picked []contracts.FoundRepository, ids []string) error {
	if kept == nil {
		return nil
	}
	known := []contracts.FoundCall{}
	if found.Calls != nil {
		known = *found.Calls
	}
	isPicked := func(key string) bool {
		return slices.ContainsFunc(picked, func(r contracts.FoundRepository) bool { return r.Key == key })
	}
	all, err := store.List[contracts.Repository](s, store.Of{})
	if err != nil {
		return err
	}
	idOf := func(key string) (string, error) {
		if i := slices.IndexFunc(picked, func(r contracts.FoundRepository) bool { return r.Key == key }); i >= 0 {
			return ids[i], nil
		}
		// One side may belong to another app, which stays as it is.
		for _, one := range found.Repositories {
			for _, r := range all {
				if one.Key == key && one.BelongsTo != nil && r.AppId == *one.BelongsTo && samePlace(r.Place) == samePlace(one.Place) {
					return r.Id, nil
				}
			}
		}
		return "", invalid("A call is between two repositories of the app, or of apps that are here.")
	}
	for i, one := range *kept {
		at := slices.IndexFunc(known, func(k contracts.FoundCall) bool { return sameCall(k, one) })
		if at < 0 || slices.ContainsFunc((*kept)[:i], func(k contracts.FoundCall) bool { return sameCall(k, one) }) {
			return invalid("Confirm calls that were found, each once.")
		}
		if !isPicked(one.Caller) && !isPicked(one.Called) {
			return invalid("A call has one side in the new app.")
		}
		from, err := idOf(one.Caller)
		if err != nil {
			return err
		}
		to, err := idOf(one.Called)
		if err != nil {
			return err
		}
		agreement := contracts.Agreement{FromRepositoryId: from, ToRepositoryId: to, Kind: known[at].Kind,
			File: known[at].File, Names: optionalList(known[at].Names), Version: 1, Tests: []string{}}
		if err := s.save(&agreement); err != nil {
			return err
		}
	}
	return nil
}

// wireParts tells each part of an app where the parts are that it calls, and
// starts those first. A part learns an address by one of its settings.
func (s *step) wireParts(app *contracts.App) error {
	repositories, err := s.repositoriesOf(app.Id)
	if err != nil {
		return err
	}
	agreements, err := s.agreementsOf(repositories)
	if err != nil || len(agreements) == 0 {
		return err
	}
	parts := app.RunRecipe.Parts
	byID := map[string]contracts.RunPart{}
	var ids []string
	for i, part := range parts {
		called := []contracts.Repository{}
		for _, r := range repositories {
			opens := slices.ContainsFunc(parts, func(p contracts.RunPart) bool {
				return p.RepositoryId == r.Id && p.Kind == contracts.RunKindOpens
			})
			if opens && slices.ContainsFunc(agreements, func(a contracts.Agreement) bool {
				return a.FromRepositoryId == part.RepositoryId && a.ToRepositoryId == r.Id
			}) {
				called = append(called, r)
			}
		}
		if needs := needsOf(part.Settings, called); len(needs) > 0 {
			parts[i].Needs = &needs
		}
		byID[part.RepositoryId], ids = parts[i], append(ids, part.RepositoryId)
	}
	sorted := []contracts.RunPart{}
	for _, id := range calledFirst(ids, agreements) {
		sorted = append(sorted, byID[id])
	}
	app.RunRecipe.Parts = sorted
	return s.save(app)
}

var (
	addressEnd  = regexp.MustCompile(`_(BASE_?URL|URL|URI|ADDRESS|ADDR|ENDPOINT|ORIGIN)$`)
	anyServices = []string{"API", "BACKEND", "SERVER", "SERVICE"}
	wordsOf     = regexp.MustCompile(`[A-Z0-9]+`)
)

// needsOf finds the settings that hold the addresses of called repositories,
// such as BILLING_URL for shop-billing. API_URL fits when only one is called.
func needsOf(settings []string, called []contracts.Repository) []contracts.RunNeed {
	needs := []contracts.RunNeed{}
	for _, r := range called {
		name := wordsOf.FindAllString(strings.ToUpper(r.Name), -1)
		i := slices.IndexFunc(settings, func(setting string) bool {
			upper := strings.ToUpper(setting)
			if !addressEnd.MatchString(upper) || slices.ContainsFunc(needs, func(n contracts.RunNeed) bool { return n.Setting == setting }) {
				return false
			}
			words := wordsOf.FindAllString(addressEnd.ReplaceAllString(upper, ""), -1)
			// A prefix of a build tool is no part of the name.
			words = slices.DeleteFunc(words, func(w string) bool { return w == "VITE" || w == "NEXT" || w == "PUBLIC" || w == "REACT" || w == "APP" })
			if len(called) == 1 && len(words) == 1 && slices.Contains(anyServices, words[0]) {
				return true
			}
			words = slices.DeleteFunc(words, func(w string) bool { return slices.Contains(anyServices, w) && !slices.Contains(name, w) })
			return len(words) > 0 && !slices.ContainsFunc(words, func(w string) bool { return !slices.Contains(name, w) })
		})
		if i >= 0 {
			needs = append(needs, contracts.RunNeed{RepositoryId: r.Id, Setting: settings[i]})
		}
	}
	return needs
}

func optionalList(all []string) *[]string {
	if len(all) == 0 {
		return nil
	}
	return &all
}
