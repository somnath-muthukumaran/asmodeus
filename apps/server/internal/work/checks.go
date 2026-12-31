package work

import (
	"context"
	"errors"
	"path"
	"slices"
	"strconv"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	howToCheck = "\n\nHow to check: "
	// testsAgain is the reason of a test stage that only runs the tests again.
	testsAgain = "Somebody ran the tests again."
)

// wantedCheck is a check that a document asks for.
type wantedCheck struct {
	point *int
	text  string
	// wish is set for a point that came up while the result was tried.
	wish bool
}

// wantedChecks are one for each point that a ticket covers, and for a ticket with
// a note the way to check it. from is the document that says so.
func (s *step) wantedChecks(ticket contracts.Ticket) (wanted []wantedCheck, from *contracts.Document, err error) {
	own, err := store.List[contracts.Document](s, of(contracts.ItemKindTicket, ticket.Id))
	if err != nil {
		return nil, nil, err
	}
	if wanted, from, err = s.firstChecks(ticket, own); err != nil {
		return nil, nil, err
	}
	for _, d := range own {
		wanted = append(wanted, wishesOf(d)...)
	}
	return wanted, from, nil
}

// firstChecks are what the ticket was made for, without later wishes.
func (s *step) firstChecks(ticket contracts.Ticket, own []contracts.Document) (wanted []wantedCheck, from *contracts.Document, err error) {
	if ticket.IdeaId != nil && len(ticket.Covers.Points) > 0 {
		documents, err := store.List[contracts.Document](s, of(contracts.ItemKindIdea, *ticket.IdeaId))
		if err != nil {
			return nil, nil, err
		}
		for _, kind := range []contracts.DocumentType{contracts.DocumentTypeRequirements, contracts.DocumentTypeNote} {
			for _, d := range documents {
				if from != nil || d.Type != kind {
					continue
				}
				if d, err = s.inUse(d); err != nil {
					return nil, nil, err
				}
				if d.Points == nil || len(*d.Points) == 0 {
					continue
				}
				from = &d
				for _, p := range *d.Points {
					if slices.Contains(ticket.Covers.Points, p.Number) {
						wanted = append(wanted, wantedCheck{point: &p.Number, text: p.Text})
					}
				}
			}
		}
		return wanted, from, nil
	}
	for _, d := range own {
		if d.Type != contracts.DocumentTypeNote {
			continue
		}
		said, content := "", text(d.Content)
		if i := strings.LastIndex(content, howToCheck); i >= 0 {
			said = strings.TrimSpace(content[i+len(howToCheck):])
		}
		if said == "" && d.Points != nil {
			var points []string
			later := wishesOf(d)
			for _, p := range *d.Points {
				if !slices.ContainsFunc(later, func(w wantedCheck) bool { return *w.point == p.Number }) {
					points = append(points, p.Text)
				}
			}
			said = strings.Join(points, "\n")
		}
		if said != "" {
			return []wantedCheck{{text: said}}, &d, nil
		}
	}
	return nil, nil, nil
}

func (w wantedCheck) is(c contracts.Check) bool {
	if w.wish != isTrue(c.Wish) {
		return false
	}
	if w.point == nil || c.Point == nil {
		return w.point == nil && c.Point == nil
	}
	return *w.point == *c.Point
}

// checksOf lists the checks of a ticket that its documents still ask for, in the
// order of their numbers.
func (s *step) checksOf(ticket contracts.Ticket) ([]contracts.Check, *contracts.Document, error) {
	all, err := store.List[contracts.Check](s, of(contracts.ItemKindTicket, ticket.Id))
	if err != nil {
		return nil, nil, err
	}
	wanted, from, err := s.wantedChecks(ticket)
	if err != nil {
		return nil, nil, err
	}
	all = slices.DeleteFunc(all, func(c contracts.Check) bool {
		return !slices.ContainsFunc(wanted, func(w wantedCheck) bool { return w.is(c) })
	})
	slices.SortFunc(all, func(a, b contracts.Check) int { return numberOf(a) - numberOf(b) })
	return all, from, nil
}

func numberOf(c contracts.Check) int {
	n, _ := strconv.Atoi(strings.TrimPrefix(c.Number, "AC"))
	return n
}

// testFile is a file with a test, and what it proves.
type testFile struct{ repository, file, check string }

// evidence is all that is known about the code that a ticket has now.
type evidence struct {
	now   []contracts.RepositoryCommit
	files []testFile
	// runs are the newest tests of each repository.
	runs map[string]testedRun
	// said is what the Tester found, and what a review says of the changes that a
	// person asked for, the newest first.
	said []saidOf
}

type testedRun struct {
	contracts.TestRun
	job contracts.Job
}

type saidOf struct {
	contracts.CheckResult
	job contracts.Job
}

func (s *step) evidenceOf(it item) (evidence, error) {
	e := evidence{now: commitsOf(*it.ticket), runs: map[string]testedRun{}}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return e, err
	}
	for _, run := range runs {
		switch run.Stage {
		case contracts.StageKeyTests, contracts.StageKeyBuild, contracts.StageKeyReview, contracts.StageKeyTesting:
		default:
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return e, err
		}
		reports, err := s.reports(jobs)
		if err != nil {
			return e, err
		}
		var looked []contracts.RepositoryCommit
		if run.Stage == contracts.StageKeyTesting || run.Stage == contracts.StageKeyReview {
			if err := s.kept(reviewedKey(run.Id), &looked); err != nil {
				return e, err
			}
		}
		for _, r := range reports {
			if r.NewTests != nil && r.job.RepositoryId != nil {
				for _, t := range *r.NewTests {
					one := testFile{*r.job.RepositoryId, t.File, text(t.Check)}
					if !slices.Contains(e.files, one) {
						e.files = append(e.files, one)
					}
				}
			}
			// Tests that were written before the code are meant to fail.
			if r.TestRuns != nil && run.Stage != contracts.StageKeyTests {
				for _, t := range *r.TestRuns {
					known, ok := e.runs[t.RepositoryId]
					if slices.Contains(e.now, contracts.RepositoryCommit{RepositoryId: t.RepositoryId, Commit: t.Commit}) &&
						(!ok || !r.job.UpdatedAt.Before(known.job.UpdatedAt)) {
						e.runs[t.RepositoryId] = testedRun{t, r.job}
					}
				}
			}
			if len(looked) > 0 && sameCommits(looked, e.now) {
				for _, c := range r.Checks {
					e.said = append(e.said, saidOf{c, r.job})
				}
			}
		}
	}
	slices.SortStableFunc(e.said, func(a, b saidOf) int { return b.job.UpdatedAt.Compare(a.job.UpdatedAt) })
	return e, nil
}

// filesFor are the tests of a check. A test that names none belongs to the only
// check that the ticket began with.
func (e evidence) filesFor(c contracts.Check, only bool) (files []testFile) {
	for _, f := range e.files {
		if f.check == c.Number || only && f.check == "" {
			files = append(files, f)
		}
	}
	return files
}

func mentions(f *contracts.Failure, file string) bool {
	return f != nil && strings.Contains(f.Happened+"\n"+f.Log, path.Base(file))
}

// outcome of the tests of a check, from the tests of its repositories. When some
// fail and the output names files, only the checks with these files fail.
func (e evidence) outcome(files []testFile) (contracts.CheckOutcome, bool) {
	all := contracts.CheckOutcomePassed
	for _, f := range files {
		run, ok := e.runs[f.repository]
		switch {
		case !ok || run.Outcome == contracts.CheckOutcomeNotRun:
			all = contracts.CheckOutcomeNotRun
		case run.Outcome == contracts.CheckOutcomeFailed:
			named := slices.ContainsFunc(e.files, func(o testFile) bool {
				return o.repository == f.repository && mentions(run.Failure, o.file)
			})
			if !named || mentions(run.Failure, f.file) {
				return contracts.CheckOutcomeFailed, true
			}
			all = contracts.CheckOutcomeNotRun
		}
	}
	return all, len(files) > 0
}

func (e evidence) stateOf(c contracts.Check, only bool) contracts.CheckState {
	if c.ByHand != nil && sameCommits(c.ByHand.Commits, e.now) {
		return contracts.CheckStatePassedByHand
	}
	outcome, tested := e.outcome(e.filesFor(c, only))
	i := slices.IndexFunc(e.said, func(r saidOf) bool { return r.Check == c.Number && r.Outcome != contracts.CheckOutcomeNotRun })
	switch {
	case outcome == contracts.CheckOutcomeFailed, i >= 0 && e.said[i].Outcome == contracts.CheckOutcomeFailed:
		return contracts.CheckStateFailing
	case i >= 0, tested && outcome == contracts.CheckOutcomePassed:
		return contracts.CheckStatePassed
	case tested || c.State != contracts.CheckStateNotWritten:
		return contracts.CheckStateWritten
	}
	return contracts.CheckStateNotWritten
}

// syncChecks brings the checks of a ticket in line with its documents and with
// what is known about its code. New code takes back what was proved before.
func (s *step) syncChecks(it item) error {
	wanted, _, err := s.wantedChecks(*it.ticket)
	if err != nil || len(wanted) == 0 {
		return err
	}
	all, err := store.List[contracts.Check](s, of(contracts.ItemKindTicket, it.id()))
	if err != nil {
		return err
	}
	last := 0
	for _, c := range all {
		last = max(last, numberOf(c))
	}
	e, err := s.evidenceOf(it)
	if err != nil {
		return err
	}
	first := 0
	for _, w := range wanted {
		if !w.wish {
			first++
		}
	}
	for _, w := range wanted {
		i := slices.IndexFunc(all, w.is)
		if i < 0 {
			last++
			c := contracts.Check{Number: "AC" + strconv.Itoa(last), TicketId: it.id(), Text: w.text, Point: w.point, State: contracts.CheckStateNotWritten}
			if w.wish {
				c.Wish = &w.wish
			}
			if err := s.save(&c); err != nil {
				return err
			}
			all = append(all, c)
			i = len(all) - 1
		}
		c := all[i]
		// Another text is another question: what a person tried does not answer it.
		changed := c.Text != w.text
		if changed {
			c.Text = w.text
		}
		if c.ByHand != nil && (changed || !sameCommits(c.ByHand.Commits, e.now)) {
			c.ByHand, changed = nil, true
		}
		state := e.stateOf(c, first == 1 && !w.wish)
		if err := s.setCheck(&c, state, changed); err != nil {
			return err
		}
	}
	return s.refreshAccept(it)
}

// setCheck saves a check in a new state, over “Written” where the way leads there.
func (s *step) setCheck(c *contracts.Check, state contracts.CheckState, changed bool) error {
	if c.State != state && contracts.CheckStep(contracts.Step{
		Object: contracts.StateObjectCheck, From: string(c.State), To: string(state),
	}) != nil {
		c.State = contracts.CheckStateWritten
		if err := s.save(c); err != nil {
			return err
		}
		changed = false
	}
	if c.State == state && !changed {
		return nil
	}
	c.State = state
	return s.save(c)
}

func proved(c contracts.Check) bool {
	return c.State == contracts.CheckStatePassed || c.State == contracts.CheckStatePassedByHand
}

// notReady says why a yes for a ticket needs a reason: checks without proof, and
// what nobody ran.
func (s *step) notReady(it item) (string, error) {
	checks, _, err := s.checksOf(*it.ticket)
	if err != nil {
		return "", err
	}
	var open, lines []string
	for _, c := range checks {
		if !proved(c) {
			open = append(open, c.Number)
		}
	}
	if len(open) > 0 {
		have := " checks have no proof: "
		if len(open) == 1 {
			have = " checks has no proof: "
		}
		lines = append(lines, strconv.Itoa(len(open))+" of "+strconv.Itoa(len(checks))+have+strings.Join(open, ", "))
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return "", err
	}
	var reports []report
	for _, stage := range ticketOrder {
		run, ok := latestRun(runs, stage)
		if !ok {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return "", err
		}
		found, err := s.reports(jobs)
		if err != nil {
			return "", err
		}
		if partBuild(run) {
			// What the builder could not check is still not checked.
			built, err := s.buildReports(it.id())
			if err != nil {
				return "", err
			}
			found = append(found, built...)
		}
		reports = append(reports, found...)
	}
	// A check with proof from elsewhere is not open any more.
	for i := range reports {
		reports[i].Checks = slices.DeleteFunc(slices.Clone(reports[i].Checks), func(r contracts.CheckResult) bool {
			return slices.ContainsFunc(checks, func(c contracts.Check) bool { return c.Number == r.Check && proved(c) })
		})
	}
	if missing := notRun(reports); missing != "" {
		lines = append(lines, missing)
	}
	return strings.Join(lines, ". "), nil
}

// refreshAccept keeps the open card in line with the checks.
func (s *step) refreshAccept(it item) error {
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	for _, card := range cards {
		if card.Kind != contracts.DecisionKindAccept || !isOpen(card) || !sameCommits(card.Commits, commitsOf(*it.ticket)) {
			continue
		}
		missing, err := s.notReady(it)
		if err != nil {
			return err
		}
		if text(card.NotReadyBecause) == missing {
			continue
		}
		card.NotReadyBecause = nil
		if missing != "" {
			card.NotReadyBecause = &missing
		}
		if err := s.save(&card); err != nil {
			return err
		}
	}
	return nil
}

// Checks lists the checks of a ticket with their proof, and what a person may do.
func (s *Service) Checks(who access.Asker, ticketID string) (contracts.TicketChecks, error) {
	list := contracts.TicketChecks{Checks: []contracts.CheckWithProof{}, Commits: []contracts.RepositoryCommit{}, ByHandRoles: []contracts.Role{}}
	st := &step{Tx: onlyReads{s.Store}, Service: s, person: who.Person}
	it, err := load(st, contracts.ItemKindTicket, ticketID)
	if err != nil {
		return list, err
	}
	w, err := st.ticketWork(ticketID)
	if err != nil {
		return list, err
	}
	checks, from, err := st.checksOf(*it.ticket)
	if err != nil {
		return list, err
	}
	e, err := st.evidenceOf(it)
	if err != nil {
		return list, err
	}
	why, err := st.noTest(ticketID)
	if err != nil {
		return list, err
	}
	_, built := latestRun(w.runs, contracts.StageKeyReview)
	switch {
	case why != "":
		why = cover(why)
	case w.rules.Tests == contracts.TestScopeNone:
		why = "This way of working writes no tests."
	case w.untested:
		why = "This app has no tests."
	case it.ticket.Path != nil && *it.ticket.Path == contracts.TicketPathBatch:
		why = "Code compared every place with the list. Whether it reads right, a person has to see."
	case built:
		why = "No test was written for it."
	}
	first := 0
	for _, c := range checks {
		if !isTrue(c.Wish) {
			first++
		}
	}
	for _, c := range checks {
		one := contracts.CheckWithProof{Check: c, Tests: []string{}, Proof: []contracts.CheckProof{}}
		if from != nil {
			one.From = &struct {
				DocumentId string                 `json:"documentId"`
				ItemId     string                 `json:"itemId"`
				ItemKind   contracts.ItemKind     `json:"itemKind"`
				Type       contracts.DocumentType `json:"type"`
				Version    int                    `json:"version"`
			}{from.Id, from.ItemId, contracts.ItemKind(from.ItemKind), from.Type, from.Version}
		}
		files := e.filesFor(c, first == 1 && !isTrue(c.Wish))
		for _, f := range files {
			one.Tests = append(one.Tests, f.file)
		}
		if len(files) == 0 && why != "" {
			one.WhyNoTest = &why
		}
		if one.Proof, err = st.proofOf(c, e, files); err != nil {
			return list, err
		}
		list.Checks = append(list.Checks, one)
	}
	list.Commits = e.now
	testing, ok := latestRun(w.runs, contracts.StageKeyTesting)
	list.Running = ok && !ended(testing) && text(testing.Reason) == testsAgain

	rule, err := st.ruleFor(it.ticket.AppId, contracts.DecisionKindAccept)
	if err != nil {
		return list, err
	}
	list.ByHandRoles = append(list.ByHandRoles, rule.Roles...)
	if err := st.mayRunAgain(w); err != nil {
		if list.WhyNotAgain, err = whyNot(err); err != nil {
			return list, err
		}
	} else if err := who.Change(contracts.ObjectKindTicket, ticketID); err != nil {
		if list.WhyNotAgain, err = whyNot(err); err != nil {
			return list, err
		}
	} else {
		list.MayRunAgain = true
	}
	if err := st.mayCheckByHand(it); err != nil {
		if list.WhyNotByHand, err = whyNot(err); err != nil {
			return list, err
		}
	} else {
		list.MayCheckByHand = true
	}
	return list, nil
}

// whyNot is the text of a refusal. Any other error stays one.
func whyNot(err error) (*string, error) {
	var refused *contracts.Refusal
	if errors.As(err, &refused) {
		return &refused.Message, nil
	}
	return nil, err
}

func (s *step) proofOf(c contracts.Check, e evidence, files []testFile) ([]contracts.CheckProof, error) {
	proof := []contracts.CheckProof{}
	if c.ByHand != nil && sameCommits(c.ByHand.Commits, e.now) {
		note := cover(c.ByHand.Note)
		proof = append(proof, contracts.CheckProof{
			From: contracts.CheckProofFromPerson, Outcome: contracts.CheckOutcomePassed, At: c.ByHand.At,
			PersonId: &c.ByHand.PersonId, Note: &note, Pictures: []contracts.TestPicture{},
		})
	}
	var seen []string
	for _, f := range files {
		run, ok := e.runs[f.repository]
		if !ok || slices.Contains(seen, f.repository) {
			continue
		}
		seen = append(seen, f.repository)
		one := contracts.CheckProof{
			From: contracts.CheckProofFromTests, Outcome: run.Outcome, At: run.job.UpdatedAt, JobId: &run.job.Id,
			Pictures: []contracts.TestPicture{},
		}
		if run.Outcome == contracts.CheckOutcomeFailed {
			one.Outcome, _ = e.outcome(slices.DeleteFunc(slices.Clone(files), func(o testFile) bool { return o.repository != f.repository }))
		}
		note, log := text(run.Reason), text(run.Log)
		if run.Failure != nil {
			note, log = run.Failure.Happened, run.Failure.Log
		}
		if note != "" {
			note = cover(note)
			one.Note = &note
		}
		if log != "" {
			log = cover(log)
			one.Log = &log
		}
		if run.Pictures != nil {
			for _, p := range *run.Pictures {
				kept, found, err := s.picture(p.Id)
				if err != nil {
					return nil, err
				}
				if found && strings.HasPrefix(p.Id, run.job.Id+".") {
					one.Pictures = append(one.Pictures, kept.TestPicture)
				}
			}
		}
		proof = append(proof, one)
	}
	for _, r := range e.said {
		if r.Check != c.Number {
			continue
		}
		one := contracts.CheckProof{
			From: contracts.CheckProofFromAgent, Outcome: r.Outcome, At: r.job.UpdatedAt, JobId: &r.job.Id, Pictures: []contracts.TestPicture{},
		}
		note, log := text(r.Reason), ""
		if r.Failure != nil {
			note, log = r.Failure.Happened, r.Failure.Log
		}
		if note != "" {
			note = cover(note)
			one.Note = &note
		}
		if log != "" {
			log = cover(log)
			one.Log = &log
		}
		proof = append(proof, one)
	}
	slices.SortStableFunc(proof, func(a, b contracts.CheckProof) int { return b.At.Compare(a.At) })
	return proof, nil
}

func beyondTests(t contracts.Ticket) bool {
	return over(t) || slices.ContainsFunc(t.Repositories, func(r contracts.TicketRepository) bool { return r.Merged })
}

// mayRunAgain refuses while something works on the code or after it is in main.
func (s *step) mayRunAgain(w ticketWork) error {
	if beyondTests(*w.ticket) {
		return refuse(contracts.ErrorCodeWrongStep, "This ticket is in main or closed. Its tests do not run again.")
	}
	if w.paused() || w.idea != nil && (item{kind: contracts.ItemKindIdea, idea: w.idea}).paused() {
		return refuse(contracts.ErrorCodeWrongStep, "This ticket is paused.")
	}
	if !finished(w.runs, ticketOrder...) {
		return refuse(contracts.ErrorCodeWrongStep, "The tests can run again when the code is built and reviewed.")
	}
	if release, ok := latestRun(w.runs, contracts.StageKeyRelease); ok && !release.SentBack {
		return refuse(contracts.ErrorCodeWrongStep, "This ticket is being merged.")
	}
	card, yes, held, err := s.gateCard(w.item, contracts.DecisionKindAccept, commitsOf(*w.ticket))
	if err != nil {
		return err
	}
	if yes || held && !isOpen(card) {
		return refuse(contracts.ErrorCodeWrongStep, "Somebody has just accepted this ticket.")
	}
	tested, err := s.testedRepositories(*w.ticket)
	if err == nil && len(tested) == 0 {
		err = refuse(contracts.ErrorCodeWrongStep, "This app has no tests to run.")
	}
	return err
}

func (s *step) testedRepositories(ticket contracts.Ticket) (ids []string, err error) {
	app, err := store.Get[contracts.App](s, ticket.AppId)
	if err != nil {
		return nil, err
	}
	for _, r := range ticket.Repositories {
		repository, err := store.Get[contracts.Repository](s, r.RepositoryId)
		if err != nil {
			return nil, err
		}
		if r.Commit != nil && hasTests(app, repository) {
			ids = append(ids, r.RepositoryId)
		}
	}
	return ids, nil
}

func codeMoved(seen []contracts.RepositoryCommit, ticket contracts.Ticket) error {
	if now := commitsOf(ticket); len(now) == 0 || !sameCommits(seen, now) {
		return refuse(contracts.ErrorCodeOutOfDate, "The code has changed since you looked. Look again.")
	}
	return nil
}

// RunChecks runs the tests of a ticket again. No agent works.
func (s *Service) RunChecks(ctx context.Context, person contracts.Person, cmd contracts.RunChecksCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameRunChecks, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		w, err := st.ticketWork(cmd.TicketId)
		if err != nil {
			return none, err
		}
		answer := contracts.CommandAnswer{
			Effect: contracts.EffectNothing, Object: contracts.ObjectKindTicket, Id: cmd.TicketId, Revision: w.ticket.Revision,
		}
		if last, ok := latestRun(w.runs, contracts.StageKeyTesting); ok && !ended(last) && text(last.Reason) == testsAgain {
			return answer, nil
		}
		if err := st.mayRunAgain(w); err != nil {
			return none, err
		}
		if err := codeMoved(cmd.Commits, *w.ticket); err != nil {
			return none, err
		}
		tested, err := st.testedRepositories(*w.ticket)
		if err != nil {
			return none, err
		}
		run, err := st.newRun(w.item, contracts.StageKeyTesting, w.key, w.strategy, testsAgain)
		if err != nil {
			return none, err
		}
		// Nobody says yes while they run. The card comes back afterwards.
		cards, err := decisionsOf(st, w.kind, w.id())
		if err != nil {
			return none, err
		}
		e := st.engine()
		answer.VoidedDecisionIds, err = e.void(slices.DeleteFunc(cards, func(c contracts.Decision) bool {
			return c.Kind != contracts.DecisionKindAccept || !isOpen(c)
		}))
		if err != nil {
			return none, err
		}
		if err := e.keep(reviewedKey(run.Id), commitsOf(*w.ticket)); err != nil {
			return none, err
		}
		yes := true
		for _, id := range tested {
			if err := e.newJob(w.item, run, contracts.Job{RepositoryId: &id, TestsOnly: &yes}); err != nil {
				return none, err
			}
		}
		if err := st.advance(w.kind, w.id()); err != nil {
			return none, err
		}
		it, err := load(st, w.kind, w.id())
		if err != nil {
			return none, err
		}
		answer.Effect, answer.Revision = contracts.EffectDone, it.revision()
		return answer, nil
	})
}

// mayCheckByHand is for the owner of a ticket, and for those who decide about it.
func (s *step) mayCheckByHand(it item) error {
	if beyondTests(*it.ticket) {
		return refuse(contracts.ErrorCodeWrongStep, "This ticket is in main or closed.")
	}
	if len(commitsOf(*it.ticket)) == 0 {
		return refuse(contracts.ErrorCodeWrongStep, "There is no code to try yet.")
	}
	if it.ticket.OwnerId == s.person.Id {
		return nil
	}
	rule, err := s.ruleFor(it.ticket.AppId, contracts.DecisionKindAccept)
	if err != nil {
		return err
	}
	people, err := store.List[contracts.Person](s, store.Of{})
	if err != nil {
		return err
	}
	_, err = contracts.MayDecide(rule.Roles, s.person, people, nil)
	return err
}

func (s *step) checkAndTicket(id string) (contracts.Check, item, error) {
	c, err := store.Get[contracts.Check](s, id)
	if err != nil {
		return c, item{}, err
	}
	it, err := load(s, contracts.ItemKindTicket, c.TicketId)
	if err != nil {
		return c, it, err
	}
	return c, it, s.mayCheckByHand(it)
}

func (s *step) checkAnswer(id string, effect contracts.Effect) (contracts.CommandAnswer, error) {
	c, err := store.Get[contracts.Check](s, id)
	return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKindCheck, Id: id, Revision: c.Revision}, err
}

// CheckByHand keeps that a person tried a check on the code of now.
func (s *Service) CheckByHand(ctx context.Context, person contracts.Person, cmd contracts.CheckByHandCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameCheckByHand, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		c, it, err := st.checkAndTicket(cmd.CheckId)
		if err != nil {
			return none, err
		}
		note := strings.TrimSpace(cmd.Note)
		if note == "" {
			return none, invalid("Say what you did and what you saw.")
		}
		if err := codeMoved(cmd.Commits, *it.ticket); err != nil {
			return none, err
		}
		if c.State == contracts.CheckStatePassedByHand {
			return st.checkAnswer(c.Id, contracts.EffectNothing)
		}
		c.ByHand = &contracts.CheckedByHand{PersonId: person.Id, At: st.Now().UTC(), Note: note, Commits: commitsOf(*it.ticket)}
		if c.State == contracts.CheckStatePassed {
			// It has proof already. What the person saw is kept beside it.
			c.State = contracts.CheckStateWritten
			if err := st.save(&c); err != nil {
				return none, err
			}
		}
		c.State = contracts.CheckStatePassedByHand
		if err := st.change(store.Change{Object: &c, Note: note}); err != nil {
			return none, err
		}
		if err := st.advance(it.kind, it.id()); err != nil {
			return none, err
		}
		return st.checkAnswer(c.Id, contracts.EffectDone)
	})
}

func (s *step) takeBackCheck(id, reason string) (contracts.CommandAnswer, error) {
	var none contracts.CommandAnswer
	c, it, err := s.checkAndTicket(id)
	if err != nil {
		return none, err
	}
	if c.ByHand == nil {
		return s.checkAnswer(id, contracts.EffectNothing)
	}
	c.ByHand, c.State = nil, contracts.CheckStateWritten
	if err := s.change(store.Change{Object: &c, Note: reason}); err != nil {
		return none, err
	}
	if err := s.advance(it.kind, it.id()); err != nil {
		return none, err
	}
	return s.checkAnswer(id, contracts.EffectDone)
}
