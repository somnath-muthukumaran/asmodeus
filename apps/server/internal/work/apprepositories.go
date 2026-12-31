package work

import (
	"context"
	"net"
	"net/url"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// placesOf are the repositories of an app as something to look at.
func (s *Service) placesOf(appID string) (string, []contracts.FoundRepository, error) {
	st := s.reads(contracts.Person{})
	app, err := store.Get[contracts.App](st, appID)
	if err != nil {
		return "", nil, err
	}
	if app.Archived {
		return "", nil, archivedNow(app)
	}
	own, err := st.repositoriesOf(appID)
	if err != nil {
		return "", nil, err
	}
	places := []contracts.FoundRepository{}
	for _, r := range own {
		places = append(places, contracts.FoundRepository{Key: r.Id, Name: r.Name, Place: r.Place, MainBranch: &r.MainBranch,
			Git: contracts.FoundRepositoryGitReady, Languages: []string{}, ProtectedFiles: []string{}, Missing: []contracts.MissingTool{},
			Run: contracts.FoundRun{Kind: contracts.RunKindTestsOnly, Settings: []string{}}})
	}
	if len(places) == 0 {
		return "", nil, refuse(contracts.ErrorCodeWrongStep, noCodeText)
	}
	return app.Name, places, nil
}

// changeCode changes the repositories of an app that is in use, and answers with
// what it has then.
func (s *Service) changeCode(ctx context.Context, person contracts.Person, id string,
	do func(*step, *contracts.App) error) (one contracts.AppDetails, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		app, err := store.Get[contracts.App](st, id)
		if err != nil {
			return err
		}
		if app.Archived {
			return archivedNow(app)
		}
		if app.RunRecipe == nil {
			app.RunRecipe = &contracts.RunRecipe{Parts: []contracts.RunPart{}}
		}
		if err := do(st, &app); err != nil {
			return err
		}
		if app, err = store.Get[contracts.App](st, id); err != nil {
			return err
		}
		one, err = st.detailsOf(app)
		return err
	})
	return one, err
}

// wireAgain finds out anew which part needs which.
func (s *step) wireAgain(app *contracts.App) error {
	for i := range app.RunRecipe.Parts {
		app.RunRecipe.Parts[i].Needs = nil
	}
	if err := s.save(app); err != nil {
		return err
	}
	return s.wireParts(app)
}

// ownRepository is one that belongs to the app.
func (s *step) ownRepository(appID, id string) (contracts.Repository, error) {
	r, err := store.Get[contracts.Repository](s, id)
	if err == nil && r.AppId != appID {
		err = store.ErrNotFound
	}
	return r, err
}

// AddRepositories lets an app have more of the code that was looked at.
func (s *Service) AddRepositories(ctx context.Context, person contracts.Person, id string, body contracts.MoreRepositories) (contracts.AppDetails, error) {
	s.mu.Lock()
	c, err := s.connectionOf(person.Id, body.ConnectionId)
	if err != nil {
		s.mu.Unlock()
		return contracts.AppDetails{}, err
	}
	found, started := c.at(s.Now()), c.Start
	s.mu.Unlock()
	if found.State == contracts.ConnectionStateLooking || found.State == contracts.ConnectionStateChanging {
		return contracts.AppDetails{}, refuse(contracts.ErrorCodeWrongStep, wrongStepText)
	}
	one, err := s.changeCode(ctx, person, id, func(st *step, app *contracts.App) error {
		places, err := takenPlaces(st)
		if err != nil {
			return err
		}
		picked, err := chosen(found.Repositories, body.Repositories, places)
		if err != nil {
			return err
		}
		if len(app.RunRecipe.Parts)+len(picked) > mostRepositories {
			return invalid("An app has 50 repositories at most.")
		}
		ids, err := st.addRepositories(app, picked, started, false)
		if err != nil {
			return err
		}
		if err := st.addAgreements(body.Calls, found, picked, ids); err != nil {
			return err
		}
		return st.wireAgain(app)
	})
	if err != nil {
		return one, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, gone := s.connectionOf(person.Id, body.ConnectionId); gone == nil {
		s.forget(person.Id)
	}
	return one, nil
}

// ChangeRepository corrects the languages of a repository and how it runs.
func (s *Service) ChangeRepository(ctx context.Context, person contracts.Person, id, repositoryID string,
	body contracts.RepositoryChange) (contracts.AppDetails, error) {
	return s.changeCode(ctx, person, id, func(st *step, app *contracts.App) error {
		if app.Revision != body.Revision {
			return &Conflict{Message: "Somebody else changed this app in the meantime.", Sent: body, Saved: *app}
		}
		r, err := st.ownRepository(id, repositoryID)
		if err != nil {
			return err
		}
		run := cutRun(body.Run)
		if err := checkRun(r.Name, run); err != nil {
			return err
		}
		if !run.Kind.Valid() || run.Database != nil && !run.Database.Kind.Valid() {
			return invalid("Say how " + r.Name + " runs.")
		}
		languages := []string{}
		for _, name := range cutAll(body.Languages, 20, 100) {
			if name = strings.TrimSpace(name); name != "" && !slices.Contains(languages, name) {
				languages = append(languages, name)
			}
		}
		r.Languages = languages
		runsAs(&r, run)
		if err := st.save(&r); err != nil {
			return err
		}
		part := partOf(r.Id, run)
		i := slices.IndexFunc(app.RunRecipe.Parts, func(p contracts.RunPart) bool { return p.RepositoryId == r.Id })
		if i < 0 {
			app.RunRecipe.Parts = append(app.RunRecipe.Parts, part)
		} else {
			part.TestEnvironment = app.RunRecipe.Parts[i].TestEnvironment
			app.RunRecipe.Parts[i] = part
		}
		return st.wireAgain(app)
	})
}

// TakeOutRepository lets a repository belong to no app. What was built in it
// stays, and old tickets still name it.
func (s *Service) TakeOutRepository(ctx context.Context, person contracts.Person, id, repositoryID string) (contracts.AppDetails, error) {
	return s.changeCode(ctx, person, id, func(st *step, app *contracts.App) error {
		r, err := st.ownRepository(id, repositoryID)
		if err != nil {
			return err
		}
		own, err := st.repositoriesOf(id)
		if err != nil {
			return err
		}
		if len(own) == 1 {
			return refuse(contracts.ErrorCodeWrongStep, "An app needs one repository at least. Archive the app instead.")
		}
		tickets, err := store.List[contracts.Ticket](st, store.Of{})
		if err != nil {
			return err
		}
		for _, t := range tickets {
			if !closedState(string(t.State)) && !merged(t) && slices.ContainsFunc(t.Repositories, func(o contracts.TicketRepository) bool { return o.RepositoryId == r.Id }) {
				return refuse(contracts.ErrorCodeWrongStep, string(t.Number)+" works in "+r.Name+". Finish or cancel it first.")
			}
		}
		calls, err := st.agreementsOf([]contracts.Repository{r})
		if err != nil {
			return err
		}
		for i := range calls {
			calls[i].Removed = new(true)
			if err := st.save(&calls[i]); err != nil {
				return err
			}
		}
		app.RunRecipe.Parts = slices.DeleteFunc(app.RunRecipe.Parts, func(p contracts.RunPart) bool { return p.RepositoryId == r.Id })
		if text(app.DocsRepositoryId) == r.Id {
			app.DocsRepositoryId = nil
		}
		r.AppId = ""
		if err := st.save(&r); err != nil {
			return err
		}
		return st.wireAgain(app)
	})
}

// ChangeCalls takes over what a new look at the code of an app found, as far as
// the person said yes to it.
func (s *Service) ChangeCalls(ctx context.Context, person contracts.Person, id string, body contracts.CallsChange) (contracts.AppDetails, error) {
	found, err := s.Connection(person, body.ConnectionId)
	if err != nil {
		return contracts.AppDetails{}, err
	}
	known := orNone(found.Calls)
	if found.State != contracts.ConnectionStateFound {
		return contracts.AppDetails{}, refuse(contracts.ErrorCodeWrongStep, wrongStepText)
	}
	return s.changeCode(ctx, person, id, func(st *step, app *contracts.App) error {
		own, err := st.repositoriesOf(id)
		if err != nil {
			return err
		}
		calls, err := st.agreementsOf(own)
		if err != nil {
			return err
		}
		isOwn := func(key string) bool {
			return slices.ContainsFunc(own, func(r contracts.Repository) bool { return r.Id == key })
		}
		for i, one := range body.Add {
			at := slices.IndexFunc(known, func(k contracts.FoundCall) bool { return sameCall(k, one) })
			if at < 0 || slices.ContainsFunc(body.Add[:i], func(k contracts.FoundCall) bool { return sameCall(k, one) }) ||
				!isOwn(one.Caller) || !isOwn(one.Called) {
				return invalid("Confirm calls that were found, each once.")
			}
			call := contracts.Agreement{FromRepositoryId: one.Caller, ToRepositoryId: one.Called, Kind: one.Kind, File: known[at].File, Tests: []string{}}
			if j := slices.IndexFunc(calls, func(a contracts.Agreement) bool {
				return a.FromRepositoryId == one.Caller && a.ToRepositoryId == one.Called && a.Kind == one.Kind && a.File == known[at].File
			}); j >= 0 {
				call = calls[j]
			}
			call.Names, call.Version = optionalList(known[at].Names), call.Version+1
			if err := st.save(&call); err != nil {
				return err
			}
		}
		for _, gone := range body.RemoveIds {
			i := slices.IndexFunc(calls, func(a contracts.Agreement) bool { return a.Id == gone })
			if i < 0 || !isOwn(calls[i].FromRepositoryId) || !isOwn(calls[i].ToRepositoryId) {
				return invalid("Choose calls of this app.")
			}
			calls[i].Removed = new(true)
			if err := st.save(&calls[i]); err != nil {
				return err
			}
		}
		return st.wireAgain(app)
	})
}

// NameTestEnvironment keeps the yes of a person for the address where a service
// answers that cannot run on every computer. Without an address it takes the yes
// back.
func (s *Service) NameTestEnvironment(ctx context.Context, person contracts.Person, id, repositoryID string, address *string) (contracts.AppDetails, error) {
	return s.changeCode(ctx, person, id, func(st *step, app *contracts.App) error {
		r, err := st.ownRepository(id, repositoryID)
		if err != nil {
			return err
		}
		i := slices.IndexFunc(app.RunRecipe.Parts, func(p contracts.RunPart) bool { return p.RepositoryId == r.Id })
		if i < 0 || app.RunRecipe.Parts[i].Kind != contracts.RunKindOpens {
			return refuse(contracts.ErrorCodeWrongStep, r.Name+" is not a service that others call by an address.")
		}
		part := &app.RunRecipe.Parts[i]
		part.TestEnvironment = nil
		if address != nil {
			clean, err := testAddress(*address)
			if err != nil {
				return err
			}
			part.TestEnvironment = &contracts.TestEnvironment{Address: clean, PersonId: st.person.Id, At: st.Now().UTC()}
		}
		return st.save(app)
	})
}

// testAddress refuses what holds a key, and what a program in a closed space
// could never reach: only encrypted connections to hosts by their name get out.
func testAddress(typed string) (string, error) {
	typed = strings.TrimRight(strings.TrimSpace(typed), "/")
	at, err := url.Parse(typed)
	if err != nil || at.Scheme != "https" || !strings.Contains(at.Hostname(), ".") || at.Port() != "" && at.Port() != "443" || strings.ContainsAny(typed, " \t\r\n\\") || len(typed) > 500 {
		return "", invalid("The address is like https://billing.test.example.com.")
	}
	if at.User != nil || at.RawQuery != "" || at.Fragment != "" || cover(typed) != typed {
		return "", invalid("Leave names, passwords and keys out of the address.")
	}
	// The closed space lets nothing out to a number, or to this computer.
	if host := strings.ToLower(at.Hostname()); net.ParseIP(host) != nil || strings.HasSuffix(host, ".localhost") {
		return "", invalid("Name the test environment by its name on the internet, not by a number.")
	}
	return typed, nil
}
