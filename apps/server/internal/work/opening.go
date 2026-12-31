package work

import (
	"regexp"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	// openWithin is how long a runner may stay silent while a result is open.
	openWithin = 2 * time.Minute
	// mostEmails is how many emails of an app are shown.
	mostEmails  = 20
	noStartText = "Nobody has said yet how this app starts."
)

// opening is the result of a ticket that a person tries on their own computer.
// It is gone with the server, so it is not kept anywhere else. A person has one.
type opening struct {
	contracts.Opening
	id, ticket string
	work       contracts.OpeningWork
	// commits are those of the ticket when it was opened.
	commits []contracts.RepositoryCommit
	// pending is set until the runner has taken it.
	pending bool
	// since is when it was asked for, taken or last reported.
	since time.Time
}

// at is the opening as it is, also when the runner is too late.
func (o opening) at(now time.Time) contracts.Opening {
	shown := o.Opening
	within := openWithin
	switch {
	case shown.State == contracts.OpeningStateStarting && !o.pending:
		within = startWithin
	case shown.State == contracts.OpeningStateStarting:
		within = stepWithin
	case shown.State != contracts.OpeningStateOpen:
		return shown
	}
	if now.Sub(o.since) <= within {
		return shown
	}
	reason := tooLongText
	if o.pending {
		reason = noRunnerText
	}
	shown.State, shown.Reason, shown.Address, shown.Doing = contracts.OpeningStateFailed, &reason, nil, nil
	return shown
}

func closedOpening() contracts.Opening {
	return contracts.Opening{State: contracts.OpeningStateClosed, Missing: []string{}}
}

// shut lets the runner end what a person has open. The caller holds the lock.
func (s *Service) shut(person string) {
	o := s.openings[person]
	if o == nil {
		return
	}
	if !o.pending {
		s.closings[person] = append(s.closings[person], contracts.OpeningWork{
			Id: o.id, Do: contracts.OpeningWorkDoClose, Repositories: []contracts.Repository{}, Commits: []contracts.RepositoryCommit{},
		})
	}
	delete(s.openings, person)
}

// openingWork is what a runner needs to start the result of a ticket: its own
// commits, and the last good ones of the other repositories of the app.
func (s *step) openingWork(ticket contracts.Ticket) (contracts.OpeningWork, error) {
	work := contracts.OpeningWork{Id: newToken(), Do: contracts.OpeningWorkDoOpen, Commits: []contracts.RepositoryCommit{}}
	own := commitsOf(ticket)
	if len(own) == 0 {
		return work, refuse(contracts.ErrorCodeWrongStep, "There is no code to try yet.")
	}
	app, err := store.Get[contracts.App](s, ticket.AppId)
	if err != nil {
		return work, err
	}
	if app.RunRecipe == nil || len(app.RunRecipe.Parts) == 0 {
		return work, refuse(contracts.ErrorCodeWrongStep, noStartText)
	}
	work.Recipe = app.RunRecipe
	if work.Repositories, err = s.repositoriesOf(app.Id); err != nil {
		return work, err
	}
	for _, r := range work.Repositories {
		one := contracts.RepositoryCommit{RepositoryId: r.Id, Commit: text(r.LastGoodCommit)}
		if i := slices.IndexFunc(own, func(c contracts.RepositoryCommit) bool { return c.RepositoryId == r.Id }); i >= 0 {
			one = own[i]
		}
		if one.Commit == "" {
			return work, refuse(contracts.ErrorCodeWrongStep, r.Name+" has no code that is known to work.")
		}
		work.Commits = append(work.Commits, one)
	}
	changed := []string{}
	for _, c := range own {
		changed = append(changed, c.RepositoryId)
	}
	agreements, err := s.agreementsOf(work.Repositories)
	work.Changed, work.Agreements = &changed, &agreements
	return work, err
}

func (s *Service) reads(person contracts.Person) *step {
	return &step{Tx: onlyReads{s.Store}, Service: s, person: person}
}

// OpenResult lets the runner of a person start the result of a ticket. It takes
// the place of what that person had open.
func (s *Service) OpenResult(person contracts.Person, ticketID string) (contracts.Opening, error) {
	st := s.reads(person)
	ticket, err := store.Get[contracts.Ticket](st, ticketID)
	if err != nil {
		return closedOpening(), err
	}
	work, err := st.openingWork(ticket)
	if err != nil {
		return closedOpening(), err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.shut(person.Id)
	o := &opening{
		Opening: contracts.Opening{State: contracts.OpeningStateStarting, Missing: []string{}},
		id:      work.Id, ticket: ticketID, work: work, commits: commitsOf(ticket), pending: true, since: s.Now(),
	}
	s.openings[person.Id] = o
	return o.Opening, nil
}

// Opening says whether a person has the result of a ticket open.
func (s *Service) Opening(person contracts.Person, ticketID string) (contracts.Opening, error) {
	ticket, err := store.Get[contracts.Ticket](s.Store, ticketID)
	if err != nil {
		return closedOpening(), err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	o := s.openings[person.Id]
	if o == nil || o.ticket != ticketID {
		return closedOpening(), nil
	}
	shown := o.at(s.Now())
	if !sameCommits(o.commits, commitsOf(ticket)) {
		old := true
		shown.OutOfDate = &old
	}
	return shown, nil
}

// CloseResult ends what a person has open of a ticket.
func (s *Service) CloseResult(person contracts.Person, ticketID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if o := s.openings[person.Id]; o != nil && o.ticket == ticketID {
		s.shut(person.Id)
	}
}

// TakeOpening gives the runner of a person the next thing to do, once. It
// returns nil when there is nothing.
func (s *Service) TakeOpening(person contracts.Person) *contracts.OpeningWork {
	s.mu.Lock()
	defer s.mu.Unlock()
	if all := s.closings[person.Id]; len(all) > 0 {
		s.closings[person.Id] = all[1:]
		return &all[0]
	}
	o := s.openings[person.Id]
	if o == nil || !o.pending || o.at(s.Now()).State == contracts.OpeningStateFailed {
		return nil
	}
	o.pending, o.since = false, s.Now()
	return &o.work
}

// openAddress is on the computer of the person and nowhere else, because the app
// opens it for them.
var openAddress = regexp.MustCompile(`^https?://(localhost|127\.0\.0\.1):\d{1,5}(/[^\s\\]*)?$`)

// ReportOpening keeps how far the start of a result is.
func (s *Service) ReportOpening(person contracts.Person, id string, body contracts.OpeningReport) error {
	address := text(body.Address)
	switch {
	case !body.Reached.Valid():
		return invalid("This is not a state of a result.")
	case address != "" && !openAddress.MatchString(address):
		return invalid("The address has to be on this computer.")
	case body.Reached == contracts.OpeningStateOpen && address == "":
		return invalid("A result that is open has an address.")
	}
	missing := []string{}
	if body.Missing != nil {
		for _, name := range (*body.Missing)[:min(len(*body.Missing), 100)] {
			if settingName.MatchString(name) && len(name) <= 200 {
				missing = append(missing, name)
			}
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	o := s.openings[person.Id]
	if o == nil || o.id != id || o.pending {
		return refuse(contracts.ErrorCodeNotFound, notAskedText)
	}
	o.Opening = contracts.Opening{
		State: body.Reached, Doing: cutOptional(body.Doing, 300), Address: optionalText(address),
		Reason: cutOptional(body.Reason, 1000), Missing: missing,
	}
	if body.Lines != nil {
		lines := cutAll((*body.Lines)[max(0, len(*body.Lines)-20):], 20, 500)
		o.Lines = &lines
	}
	o.Emails, o.Messages = nil, nil
	if body.Emails != nil && len(*body.Emails) > 0 {
		// Kept in memory only, and shown as it is: a link to log in has to work.
		emails := slices.Clone((*body.Emails)[:min(len(*body.Emails), mostEmails)])
		for i := range emails {
			e := &emails[i]
			e.Id, e.From, e.Subject = startOf(e.Id, 100), startOf(e.From, 300), startOf(e.Subject, 300)
			e.Text, e.SentTo = startOf(e.Text, 5000), cutAll(e.SentTo, 20, 300)
		}
		o.Emails = &emails
	}
	if m := body.Messages; m != nil && body.Reached == contracts.OpeningStateOpen && ownPath.MatchString(m.Path) && len(m.Samples) <= 20 {
		o.Messages = m
	}
	if body.Elsewhere != nil {
		if names := namesOf(o.work.Repositories, *body.Elsewhere); len(names) > 0 {
			o.Elsewhere = &names
		}
	}
	if body.StandIns != nil {
		if names := namesOf(o.work.Repositories, *body.StandIns); len(names) > 0 {
			o.StandIns = &names
		}
	}
	o.since = s.Now()
	return nil
}

func startOf(words string, signs int) string {
	all := []rune(words)
	return string(all[:min(len(all), signs)])
}

// ownPath leads to a place in the app itself, never to another address.
var ownPath = regexp.MustCompile(`^/([^/\s\\][^\s\\]{0,298})?$`)

// PlayMessage plays a recorded message of a payment service to what a person has
// open. The runner says how the app answered.
func (s *Service) PlayMessage(person contracts.Person, ticketID string, body contracts.PlayMessage) (contracts.Opening, error) {
	if !ownPath.MatchString(body.Path) {
		return closedOpening(), invalid("Name a path of the app, such as /webhooks/stripe.")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	o := s.openings[person.Id]
	if o == nil || o.ticket != ticketID || o.at(s.Now()).State != contracts.OpeningStateOpen {
		return closedOpening(), refuse(contracts.ErrorCodeWrongStep, "Open the result first.")
	}
	if o.Messages == nil || !slices.ContainsFunc(o.Messages.Samples, func(one struct {
		Key  string `json:"key"`
		Name string `json:"name"`
	}) bool {
		return one.Key == body.Sample
	}) {
		return closedOpening(), invalid("This message is not known.")
	}
	asked := *o.Messages
	asked.Path, asked.Last = body.Path, nil
	o.Messages = &asked
	s.closings[person.Id] = append(s.closings[person.Id], contracts.OpeningWork{
		Id: o.id, Do: contracts.OpeningWorkDoPlay, Play: &body, Repositories: []contracts.Repository{}, Commits: []contracts.RepositoryCommit{},
	})
	return o.Opening, nil
}

// namesOf are the names of those repositories that are named by an id.
func namesOf(repositories []contracts.Repository, ids []string) []string {
	names := []string{}
	for _, r := range repositories {
		if slices.Contains(ids, r.Id) {
			names = append(names, r.Name)
		}
	}
	return names
}
