package work

import (
	"encoding/json"
	"slices"
	"strconv"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// keep writes something down that belongs to an object, once. The first one
// stays.
func (s *step) keep(key string, value any) error {
	before, err := s.Report(key, 1)
	if err != nil || before != nil {
		return err
	}
	body, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return s.KeepReport(key, 1, body)
}

// kept reads what keep wrote down, and leaves the value as it is when there is
// nothing.
func (s *step) kept(key string, into any) error {
	body, err := s.Report(key, 1)
	if err != nil || body == nil {
		return err
	}
	return json.Unmarshal(body, into)
}

func cameBackKey(runID string) string { return "came-back/" + runID }
func reviewedKey(runID string) string { return "reviewed/" + runID }
func contestKey(runID string) string  { return "contested/" + runID }
func startKey(jobID string) string    { return "tests-start/" + jobID }

// cameBack is what a stage run was sent back with.
type cameBack struct {
	Failures []contracts.Failure `json:"failures"`
	// NewStart is set when the same error came for the second time.
	NewStart bool `json:"newStart"`
}

func (c cameBack) has(line string) bool {
	return slices.ContainsFunc(c.Failures, func(f contracts.Failure) bool { return lineOf(f) == line })
}

// sentBackRow are the runs of a stage that were sent back one after another, the
// latest first. A word of a person ends the row.
func sentBackRow(runs []contracts.StageRun, stage contracts.StageKey, why string) []contracts.StageRun {
	mine := slices.DeleteFunc(slices.Clone(runs), func(r contracts.StageRun) bool { return r.Stage != stage })
	slices.SortStableFunc(mine, func(a, b contracts.StageRun) int { return b.Attempt - a.Attempt })
	var row []contracts.StageRun
	for _, run := range mine {
		if !run.SentBack {
			continue
		}
		if run.Reason != nil && *run.Reason == changedSince {
			continue
		}
		if run.Reason == nil || !strings.HasPrefix(*run.Reason, why) {
			break
		}
		row = append(row, run)
	}
	return row
}

// before is what the runs of the row were sent back with.
func (s *step) before(runs []contracts.StageRun, stage contracts.StageKey, why string) ([]cameBack, error) {
	var all []cameBack
	for _, run := range sentBackRow(runs, stage, why) {
		var one cameBack
		if err := s.kept(cameBackKey(run.Id), &one); err != nil {
			return nil, err
		}
		all = append(all, one)
	}
	return all, nil
}

// retry sends a stage back to its agent with what has to change. After three
// extra tries a person is asked, and earlier when the same error came three
// times. also names the stages that run again with it.
func (s *step) retry(it item, stage contracts.StageKey, found []contracts.Failure, also ...contracts.StageKey) error {
	return s.retryAs(rework, it, stage, found, also...)
}

// retryAs counts only the tries with the same reason.
func (s *step) retryAs(why string, it item, stage contracts.StageKey, found []contracts.Failure, also ...contracts.StageKey) error {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	before, err := s.before(runs, stage, why)
	if err != nil {
		return err
	}
	tried, err := s.tried(runs, stage)
	if err != nil {
		return err
	}
	same := 0
	found = slices.Clone(found)
	for i, f := range found {
		times := 1
		for _, b := range before {
			if b.has(lineOf(f)) {
				times++
			}
		}
		same = max(same, times)
		found[i].Tried = tried
	}
	back := cameBack{Failures: found, NewStart: same > 1}
	stages := append([]contracts.StageKey{stage}, also...)
	for _, one := range stages {
		if run, ok := latestRun(runs, one); ok && !run.SentBack {
			if err := s.keep(cameBackKey(run.Id), back); err != nil {
				return err
			}
		}
	}
	lines := linesOf(found)
	var question *cardText
	switch {
	case same > 1 && slices.ContainsFunc(found, func(f contracts.Failure) bool {
		return f.Happened == nothingChanged && slices.ContainsFunc(before, func(b cameBack) bool { return b.has(lineOf(f)) })
	}):
		question = &unchangedText
	case same > 2:
		question = &sameText
	case triesUsed(runs, stage, why) >= extraTries:
		question = &triesText
	}
	if question != nil {
		all, err := s.earlierTries(runs, stage, why)
		if err != nil {
			return err
		}
		if run, ok := latestRun(runs, stage); ok {
			last, err := s.runTry(run, lines)
			if err != nil {
				return err
			}
			all = append(all, last)
		}
		return s.stuck(it, *question, stuckOptions, nil, all)
	}
	return s.sendBackStages(it, why+strings.Join(lines, "\n"), stages...)
}

// keepCameBack writes down what a person wants repaired.
func (s *step) keepCameBack(runs []contracts.StageRun, found []contracts.Failure) error {
	for i := range found {
		if found[i].Tried == nil {
			found[i].Tried = []string{}
		}
	}
	for _, stage := range []contracts.StageKey{contracts.StageKeyBuild, contracts.StageKeyReview, contracts.StageKeyTesting} {
		if run, ok := latestRun(runs, stage); ok {
			if err := s.keep(cameBackKey(run.Id), cameBack{Failures: found}); err != nil {
				return err
			}
		}
	}
	return nil
}

// tried is what the agents of the latest run of a stage say they did.
func (s *step) tried(runs []contracts.StageRun, stage contracts.StageKey) ([]string, error) {
	run, ok := latestRun(runs, stage)
	if !ok {
		return []string{}, nil
	}
	done, err := s.done(run)
	return done[:min(len(done), 10)], err
}

// done is what the agents of a run say they did.
func (s *step) done(run contracts.StageRun) ([]string, error) {
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return nil, err
	}
	reports, err := s.reports(jobs)
	if err != nil {
		return nil, err
	}
	done := []string{}
	for _, r := range reports {
		done = append(done, r.Handover.Done...)
	}
	return done, nil
}

// failuresOf is what the agent gets back from the run before.
func (s *step) failuresOf(runs []contracts.StageRun, stage contracts.StageKey) (cameBack, error) {
	back := cameBack{Failures: []contracts.Failure{}}
	latest, ok := latestRun(runs, stage)
	i := slices.IndexFunc(runs, func(r contracts.StageRun) bool {
		return ok && r.Stage == stage && r.Attempt == latest.Attempt-1
	})
	if i < 0 || !runs[i].SentBack || runs[i].Reason == nil {
		return back, nil
	}
	if err := s.kept(cameBackKey(runs[i].Id), &back); err != nil {
		return back, err
	}
	reason := *runs[i].Reason
	if len(back.Failures) > 0 && (strings.HasPrefix(reason, rework) || strings.HasPrefix(reason, trialWas) || reason == tryAgain) {
		return back, nil
	}
	if words, ok := strings.CutPrefix(reason, sentBack); ok {
		if request, err := s.isRequest(runs[i], words); err != nil || request {
			return back, err
		}
	}
	reason = strings.TrimPrefix(strings.TrimPrefix(strings.TrimPrefix(reason, rework), trialWas), sentBack)
	back.Failures = append(back.Failures, sentBackWith(strings.Split(reason, "\n"))...)
	return back, nil
}

func sentBackWith(lines []string) []contracts.Failure {
	failures := []contracts.Failure{}
	for _, line := range lines {
		failures = append(failures, contracts.Failure{Check: "Sent back", Happened: line, Tried: []string{}})
	}
	return failures
}

// hasTests says whether a repository has tests that the runner can run.
func hasTests(app contracts.App, r contracts.Repository) bool {
	if text(r.Commands.Test) != "" {
		return true
	}
	return app.RunRecipe != nil && slices.ContainsFunc(app.RunRecipe.Parts, func(p contracts.RunPart) bool {
		return p.RepositoryId == r.Id && text(p.Tests) != ""
	})
}

// checkProof refuses a result without what proves it. “Done” is what the runner
// has seen, not what the agent says.
func (s *step) checkProof(run contracts.StageRun, job contracts.Job, cmd contracts.HandInCommand) error {
	if cmd.Contested != nil {
		for _, c := range *cmd.Contested {
			if job.Failures[c.Number-1].Check != reviewCheck {
				return invalid("Only what a review found can be contested.")
			}
		}
	}
	if run.ItemKind != contracts.ItemKindTicket {
		return nil
	}
	if err := s.checkRuleChanges(run, job, cmd); err != nil {
		return err
	}
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return err
	}
	if err := checkConflict(it, run, job, cmd); err != nil {
		return err
	}
	if isTrue(job.SettledOnly) && (cmd.TestRuns == nil || len(*cmd.TestRuns) == 0) {
		return invalid("Types and tests did not run.")
	}
	if isTrue(job.TestsOnly) {
		switch {
		case cmd.TestRuns == nil || len(*cmd.TestRuns) == 0:
			return invalid("The tests did not run.")
		case !slices.Contains(job.StartCommits, contracts.RepositoryCommit{RepositoryId: text(job.RepositoryId), Commit: text(cmd.Commit)}):
			return invalid("The tests ran on other code.")
		}
	}
	switch run.Stage {
	case contracts.StageKeyReview:
		if !contests(job) {
			if err := s.checkAsked(it, cmd.Checks); err != nil {
				return err
			}
		}
		why, err := s.noTest(run.ItemId)
		if err != nil {
			return err
		}
		if why != "" && cmd.NoTestConfirmed == nil && !contests(job) {
			return invalid("The builder wrote no test. A review says if that is right.")
		}
		same, err := s.looksTheSame(run.ItemId)
		if err != nil {
			return err
		}
		if same != "" && cmd.LooksTheSameConfirmed == nil && !contests(job) {
			return invalid("The builder says that nothing can be seen. A review says if that is right.")
		}
	case contracts.StageKeyTests, contracts.StageKeyBuild:
		if job.RepositoryId == nil {
			return nil
		}
		repository, err := store.Get[contracts.Repository](s, *job.RepositoryId)
		if err != nil {
			return err
		}
		app, err := store.Get[contracts.App](s, repository.AppId)
		if err != nil {
			return err
		}
		task, _, err := s.triedBefore(job)
		if err != nil {
			return err
		}
		// A group is not tested alone. All tests run when the last one is in.
		if !isGrouped(task) && hasTests(app, repository) && (cmd.TestRuns == nil || len(*cmd.TestRuns) == 0) {
			return invalid("The tests of this repository did not run.")
		}
		if isBase(app, run.ItemId) {
			return checkBase(cmd)
		}
	}
	return nil
}

// testFailures are the tests that failed on the code that the ticket has now. A
// part of a build is not judged alone: the tests of the other parts still fail.
func (s *step) testFailures(it item, reports []report) ([]contracts.Failure, error) {
	repositories, err := s.repositoriesOf(it.ticket.AppId)
	if err != nil {
		return nil, err
	}
	app, err := store.Get[contracts.App](s, it.ticket.AppId)
	if err != nil {
		return nil, err
	}
	now := commitsOf(*it.ticket)
	found := []contracts.Failure{}
	for _, r := range reports {
		if r.TestRuns == nil {
			continue
		}
		for _, run := range *r.TestRuns {
			if !slices.Contains(now, contracts.RepositoryCommit{RepositoryId: run.RepositoryId, Commit: run.Commit}) {
				continue
			}
			i := slices.IndexFunc(repositories, func(r contracts.Repository) bool { return r.Id == run.RepositoryId })
			switch {
			case run.Outcome == contracts.CheckOutcomeFailed:
				found = append(found, *run.Failure)
			case run.Outcome == contracts.CheckOutcomeNotRun && i >= 0 && hasTests(app, repositories[i]):
				found = append(found, contracts.Failure{Check: "Tests", Expected: "The tests run.", Happened: text(run.Reason)})
			}
		}
	}
	return withoutDoubles(found), nil
}

// proposeTickets makes a ticket for each test that fails only sometimes. A
// person decides if it is worked on.
func (s *step) proposeTickets(it item, cmd contracts.HandInCommand) error {
	if cmd.TestRuns == nil {
		return nil
	}
	tickets, err := store.List[contracts.Ticket](s, store.Of{})
	if err != nil {
		return err
	}
	for _, run := range *cmd.TestRuns {
		for _, test := range run.Unreliable[:min(len(run.Unreliable), 5)] {
			title := "Unreliable test: " + strings.Join(strings.Fields(test), " ")
			if slices.ContainsFunc(tickets, func(t contracts.Ticket) bool {
				return t.AppId == it.ticket.AppId && t.Title == title && !over(t)
			}) {
				continue
			}
			path := contracts.TicketPathQuickFix
			ticket := contracts.Ticket{
				AppId: it.ticket.AppId, OwnerId: it.ticket.OwnerId, Title: title, Kind: contracts.TicketKindBug, Path: &path,
			}
			if err := s.newTicket(&ticket, []string{run.RepositoryId}); err != nil {
				return err
			}
			_, err := s.writeDocument(contracts.ItemKindTicket, ticket.Id, noteDocument(contracts.NoteText{
				Text:       "This test failed and passed on the same code. It was seen while “" + it.ticket.Title + "” was tested.",
				Where:      test,
				HowToCheck: "Run it many times. It ends the same way each time.",
			}))
			if err != nil {
				return err
			}
			tickets = append(tickets, ticket)
		}
	}
	return nil
}

// buildReports are the results of the latest build of a ticket by an agent. New
// rules that a person let in say nothing about what was built.
func (s *step) buildReports(ticketID string) ([]report, error) {
	runs, err := runsOf(s, contracts.ItemKindTicket, ticketID)
	if err != nil {
		return nil, err
	}
	run, ok := latestRun(slices.DeleteFunc(runs, partBuild), contracts.StageKeyBuild)
	if !ok {
		return nil, nil
	}
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return nil, err
	}
	return s.reports(jobs)
}

// noTest is why the builder says that no new test makes sense.
func (s *step) noTest(ticketID string) (string, error) {
	reports, err := s.buildReports(ticketID)
	var why []string
	for _, r := range reports {
		if r.NoTest != nil && !slices.Contains(why, *r.NoTest) {
			why = append(why, *r.NoTest)
		}
	}
	return strings.Join(why, " "), err
}

// looksTheSame is what changed, when the builder says of all of it that nothing
// can be seen.
func (s *step) looksTheSame(ticketID string) (string, error) {
	reports, err := s.buildReports(ticketID)
	var what []string
	for _, r := range reports {
		if r.LooksTheSame == nil {
			return "", err
		}
		if !slices.Contains(what, *r.LooksTheSame) {
			what = append(what, *r.LooksTheSame)
		}
	}
	return strings.Join(what, " "), err
}

// sameConfirmed says whether every reviewer who was asked agreed that nothing can
// be seen.
func (s *step) sameConfirmed(w ticketWork) (bool, error) {
	review, ok := latestRun(w.runs, contracts.StageKeyReview)
	if !ok {
		return false, nil
	}
	jobs, err := jobsOf(s, review.Id)
	if err != nil {
		return false, err
	}
	reports, err := s.reports(jobs)
	yes := false
	for _, r := range reports {
		if r.LooksTheSameConfirmed == nil {
			continue
		}
		if !*r.LooksTheSameConfirmed {
			return false, err
		}
		yes = true
	}
	return yes, err
}

// needsTest says whether the builder of a job writes the new test itself.
func (s *step) needsTest(it item, run contracts.StageRun, job contracts.Job, app contracts.App) (bool, error) {
	if run.Stage != contracts.StageKeyBuild || it.ticket == nil || job.RepositoryId == nil {
		return false, nil
	}
	w, err := s.ticketWork(it.id())
	if err != nil || w.stageOn(contracts.StageKeyTests) || w.strategy.Lands != contracts.LandsMain || w.rules.Tests == contracts.TestScopeNone {
		return false, err
	}
	repository, err := store.Get[contracts.Repository](s, *job.RepositoryId)
	return err == nil && hasTests(app, repository), err
}

// writtenTests are the tests that were written before the code, the oldest first.
func (s *step) writtenTests(it item, runs []contracts.StageRun) ([]contracts.WrittenTests, error) {
	written := []contracts.WrittenTests{}
	for _, run := range runs {
		if run.Stage != contracts.StageKeyTests {
			continue
		}
		// Main may have changed the same tests, and what it did is not undone.
		if joined, err := s.joinedSince(runs, run); err != nil {
			return nil, err
		} else if joined {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return nil, err
		}
		for _, job := range jobs {
			start := ""
			if err := s.kept(startKey(job.Id), &start); err != nil {
				return nil, err
			}
			if start != "" && job.RepositoryId != nil && job.ResultCommit != nil {
				written = append(written, contracts.WrittenTests{RepositoryId: *job.RepositoryId, Start: start, Commit: *job.ResultCommit})
			}
		}
	}
	return written, nil
}

// proofMaterial adds what a job has to know about tests and earlier reviews.
func (s *step) proofMaterial(m *contracts.JobMaterial, it item, run contracts.StageRun, job contracts.Job, app contracts.App) error {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	back, err := s.failuresOf(runs, run.Stage)
	if err != nil {
		return err
	}
	if back.NewStart {
		m.NewStart = &back.NewStart
	}
	if it.ticket == nil {
		return nil
	}
	if run.Stage != contracts.StageKeyRelease && !withoutAgent(job) && !contests(job) {
		asked, err := s.asked(it, job.RepositoryId)
		if err != nil {
			return err
		}
		if len(asked) > 0 {
			m.Asked = &asked
		}
		requests, err := s.requestsOf(it.id())
		if err != nil {
			return err
		}
		if n := len(requests); n > 0 {
			m.Tried = &requests[n-1].Commits
		}
	}
	settled, err := s.settled(it)
	if err != nil {
		return err
	}
	if len(settled) > 0 {
		m.Settled = &settled
	}
	journeys, err := s.journeysFor(it, runs, run, job, app)
	if err != nil {
		return err
	}
	if len(journeys) > 0 {
		m.Journeys = &journeys
	}
	if err := s.batchMaterial(m, it, run, job); err != nil {
		return err
	}
	scripts, err := s.scriptsOf(it, run, job)
	if err != nil {
		return err
	}
	if len(scripts) > 0 {
		m.Scripts = &scripts
	}
	switch run.Stage {
	case contracts.StageKeyRelease:
		if m.Settle, err = s.settleMaterial(job); err != nil {
			return err
		}
	case contracts.StageKeyBuild:
		if isTrue(job.RulesOnly) {
			texts := []contracts.RuleChange{}
			m.RuleChanges = &texts
			return s.kept(ruleTextsKey(run.Id, text(job.RepositoryId)), &texts)
		}
		if m.Settle, err = s.settleMaterial(job); err != nil || m.Settle != nil {
			return err
		}
		needs, err := s.needsTest(it, run, job, app)
		if err != nil {
			return err
		}
		// All tests of a base are new, and nothing was there without it. A change
		// in many places is measured by the list.
		if needs && !isTrue(m.Base) && m.Batch == nil {
			m.NeedsTest = &needs
		}
		written, err := s.writtenTests(it, runs)
		if err != nil {
			return err
		}
		if len(written) > 0 {
			m.WrittenTests = &written
		}
	case contracts.StageKeyReview, contracts.StageKeyTesting:
		if i, ok := contestedNumber(job); ok {
			points, err := s.contestedIn(run)
			if err == nil && i < len(points) {
				m.Contested = &points[i]
			}
			return err
		}
		why, err := s.noTest(it.id())
		if err != nil {
			return err
		}
		if why != "" && run.Stage == contracts.StageKeyReview {
			m.NoTest = &why
		}
		same, err := s.looksTheSame(it.id())
		if err != nil {
			return err
		}
		if same != "" && run.Stage == contracts.StageKeyReview {
			m.LooksTheSame = &same
		}
		rules, err := s.ruleChanges(it, runs)
		if err != nil {
			return err
		}
		var proposed []contracts.RuleChange
		for _, one := range rules {
			if one.State == contracts.ProposedRuleChangeStateProposed {
				proposed = append(proposed, one.Change)
			}
		}
		if len(proposed) > 0 {
			m.ProposedRules = &proposed
		}
		j := slices.IndexFunc(runs, func(r contracts.StageRun) bool { return r.Stage == run.Stage && r.Attempt == run.Attempt-1 })
		if j < 0 {
			return nil
		}
		var reviewed []contracts.RepositoryCommit
		if err := s.kept(reviewedKey(runs[j].Id), &reviewed); err != nil {
			return err
		}
		joined, err := s.joinedSince(runs, runs[j])
		if err != nil {
			return err
		}
		// Else what others did in main would look like a change of the ticket.
		if len(reviewed) > 0 && !joined && !sameCommits(reviewed, commitsOf(*it.ticket)) {
			m.Reviewed = &reviewed
		}
	}
	return nil
}

// contestedNumber is the place of the point that a reviewer looks at alone.
func contestedNumber(job contracts.Job) (int, bool) {
	number, ok := strings.CutPrefix(text(job.Copy), copyContested)
	n, err := strconv.Atoi(number)
	return n - 1, ok && err == nil && n > 0
}

func contests(job contracts.Job) bool {
	_, ok := contestedNumber(job)
	return ok
}

func (s *step) contestedIn(review contracts.StageRun) ([]contracts.ContestedPoint, error) {
	points := []contracts.ContestedPoint{}
	return points, s.kept(contestKey(review.Id), &points)
}

// beginContested gives each point that the builder contests to one reviewer
// more, who looks at nothing else.
func (s *step) beginContested(it item, review contracts.StageRun) error {
	reports, err := s.buildReports(it.id())
	if err != nil {
		return err
	}
	points := []contracts.ContestedPoint{}
	for _, r := range reports {
		if r.Contested == nil {
			continue
		}
		for _, c := range *r.Contested {
			point := lineOf(r.job.Failures[c.Number-1])
			if !slices.ContainsFunc(points, func(p contracts.ContestedPoint) bool { return p.Point == point }) {
				points = append(points, contracts.ContestedPoint{Point: point, Reason: c.Reason})
			}
		}
	}
	if len(points) == 0 {
		return nil
	}
	if err := s.keep(contestKey(review.Id), points); err != nil {
		return err
	}
	for i := range points {
		label := copyContested + strconv.Itoa(i+1)
		if err := s.newJob(it, review, contracts.Job{Copy: &label}); err != nil {
			return err
		}
	}
	return nil
}

// settled are the points that a person left as they are.
func (s *step) settled(it item) ([]string, error) {
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return nil, err
	}
	settled := []string{}
	if it.ticket != nil {
		if settled, err = s.dismissed(it.id()); err != nil {
			return nil, err
		}
	}
	for _, card := range cards {
		if card.Kind != contracts.DecisionKindConflict || card.State != contracts.DecisionStateDone || text(card.Answer) != optionLeave {
			continue
		}
		wait, err := pending(s, card)
		if err != nil {
			return nil, err
		}
		if !wait {
			settled = append(settled, card.Facts[0])
		}
	}
	return settled, nil
}

// repairs are the points that somebody looked at again and that stay right.
func (s *step) repairs(runs []contracts.StageRun) ([]string, error) {
	var lines []string
	for _, run := range runs {
		if run.Stage != contracts.StageKeyBuild {
			continue
		}
		var back cameBack
		if err := s.kept(cameBackKey(run.Id), &back); err != nil {
			return nil, err
		}
		for _, f := range back.Failures {
			if f.Final != nil && *f.Final {
				lines = append(lines, lineOf(f))
			}
		}
	}
	return lines, nil
}

// verdict is what review and testing found together.
type verdict struct {
	found []contracts.Failure
	// person is set when a person said that a point has to be repaired.
	person bool
	// waits is set while a person is asked about a point.
	waits bool
}

// weigh joins the findings, and takes out what was decided before. A point that
// the builder contested counts as its own reviewer sees it. When that one says
// no, two disagree and a person decides.
func (s *step) weigh(it item, runs []contracts.StageRun, reports []report) (verdict, error) {
	var v verdict
	settled, err := s.settled(it)
	if err != nil {
		return v, err
	}
	final, err := s.repairs(runs)
	if err != nil {
		return v, err
	}
	var points []contracts.ContestedPoint
	if review, ok := latestRun(runs, contracts.StageKeyReview); ok {
		if points, err = s.contestedIn(review); err != nil {
			return v, err
		}
	}
	yes := true
	usual := slices.DeleteFunc(slices.Clone(reports), func(r report) bool { return contests(r.job) })
	for _, f := range failures(usual) {
		line := lineOf(f)
		if slices.Contains(settled, line) || slices.ContainsFunc(points, func(p contracts.ContestedPoint) bool { return p.Point == line }) {
			continue
		}
		if slices.Contains(final, line) {
			f.Final = &yes
		}
		v.found = append(v.found, f)
	}
	for _, r := range usual {
		if r.NoTestConfirmed != nil && !*r.NoTestConfirmed {
			v.found = append(v.found, contracts.Failure{
				Check: "New tests", Expected: "A test that fails before the change and passes after it.", Happened: "A reviewer says that a test makes sense here.",
			})
		}
	}
	v.found = withoutDoubles(v.found)
	for _, r := range reports {
		i, ok := contestedNumber(r.job)
		if !ok || i >= len(points) || slices.Contains(settled, points[i].Point) {
			continue
		}
		repair := contracts.Failure{Check: reviewCheck, Happened: points[i].Point, Final: &yes}
		if again := failures([]report{r}); len(again) > 0 {
			repair.Log = strings.Join(linesOf(again), "\n")
			v.found = append(v.found, repair)
			continue
		}
		answer, waits, err := s.disagreement(it, points[i], strings.Join(r.Handover.Done, " "))
		if err != nil {
			return v, err
		}
		v.waits = v.waits || waits
		if answer == optionRepair {
			v.found, v.person = append(v.found, repair), true
		}
	}
	return v, nil
}

// disagreement asks a person about a point that two see in different ways. The
// card shows both reasons.
func (s *step) disagreement(it item, point contracts.ContestedPoint, second string) (answer string, waits bool, err error) {
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return "", false, err
	}
	for _, card := range cards {
		if card.Kind != contracts.DecisionKindConflict || card.State == contracts.DecisionStateVoid || card.Facts[0] != point.Point {
			continue
		}
		wait, err := unsettled(s, card)
		return text(card.Answer), wait, err
	}
	if second == "" {
		second = "The second reviewer does not see it."
	}
	_, err = s.openCard(it, contracts.Decision{
		Kind: contracts.DecisionKindConflict, Options: &disagreeOptions,
		Facts: []string{point.Point, "The builder: " + point.Reason, "The second reviewer: " + second},
	}, disagreeText)
	return "", true, err
}

// reviewVoid says whether the code has changed since it was reviewed or tested.
func (s *step) reviewVoid(w ticketWork) (bool, error) {
	for _, stage := range []contracts.StageKey{contracts.StageKeyReview, contracts.StageKeyTesting} {
		run, ok := latestRun(w.runs, stage)
		if !ok || run.State == contracts.StageRunStateSkipped {
			continue
		}
		var reviewed []contracts.RepositoryCommit
		if err := s.kept(reviewedKey(run.Id), &reviewed); err != nil {
			return false, err
		}
		if reviewed != nil && !sameCommits(reviewed, commitsOf(*w.ticket)) {
			return true, nil
		}
	}
	return false, nil
}

// proofFacts is what a person reads before trying a ticket, and whether it is
// certain that nothing can be seen.
func (s *step) proofFacts(w ticketWork) (facts []string, same bool, err error) {
	reports, err := s.buildReports(w.id())
	if err != nil {
		return nil, false, err
	}
	now := commitsOf(*w.ticket)
	passed := false
	what, err := s.looksTheSame(w.id())
	if err != nil {
		return nil, false, err
	}
	if what != "" {
		facts = append(facts, what)
		if same, err = s.sameConfirmed(w); err != nil {
			return nil, false, err
		}
		if !same {
			facts = append(facts, "The builder says that nothing can be seen. The review does not confirm it.")
		}
	}
	ran := reports
	if last, ok := latestRun(w.runs, contracts.StageKeyBuild); ok && partBuild(last) {
		jobs, err := jobsOf(s, last.Id)
		if err != nil {
			return nil, false, err
		}
		if ran, err = s.reports(jobs); err != nil {
			return nil, false, err
		}
	}
	for _, r := range ran {
		if r.TestRuns != nil {
			passed = passed || slices.ContainsFunc(*r.TestRuns, func(t contracts.TestRun) bool {
				return t.Outcome == contracts.CheckOutcomePassed &&
					slices.Contains(now, contracts.RepositoryCommit{RepositoryId: t.RepositoryId, Commit: t.Commit})
			})
		}
	}
	switch {
	case w.untested:
		facts = append(facts, "This app has no tests. Only your try shows that it works.")
	case passed:
		facts = append(facts, "All tests passed on this code.")
	}
	why, err := s.noTest(w.id())
	if why != "" {
		facts = append(facts, "No new test: "+why)
	}
	return facts, same, err
}
