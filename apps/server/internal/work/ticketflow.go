package work

import (
	"errors"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

var errEndless = errors.New("the next step does not end")

var ticketOrder = []contracts.StageKey{
	contracts.StageKeyPlan, contracts.StageKeyTests, contracts.StageKeyBuild,
	contracts.StageKeyReview, contracts.StageKeyTesting,
}

var ticketNeeds = map[contracts.StageKey][]contracts.StageKey{
	contracts.StageKeyTests:   {contracts.StageKeyPlan},
	contracts.StageKeyBuild:   {contracts.StageKeyTests},
	contracts.StageKeyReview:  {contracts.StageKeyBuild},
	contracts.StageKeyTesting: {contracts.StageKeyBuild},
}

// ticketWork is what the next step of a ticket depends on.
type ticketWork struct {
	item
	idea     *contracts.Idea
	above    []contracts.StageRun
	runs     []contracts.StageRun
	key      string
	strategy contracts.Strategy
	rules    contracts.TicketRules
	// untested is set when a repository that it changes has no tests to run.
	untested bool
}

// quickPath marks a ticket with a note, that skips the stages in between.
func quickPath(t contracts.Ticket) bool { return t.Path != nil }

// isBatch marks a ticket whose plan names the places of one change.
func isBatch(t contracts.Ticket) bool { return t.Path != nil && *t.Path == contracts.TicketPathBatch }

func (w ticketWork) stageOn(stage contracts.StageKey) bool {
	off := contracts.StageDepthOff
	switch stage {
	case contracts.StageKeyPlan:
		return w.strategy.Stages.Plan != off && (isBatch(*w.ticket) || !quickPath(*w.ticket) && w.rules.Class != contracts.ClassSmall)
	case contracts.StageKeyTests:
		return !quickPath(*w.ticket) && w.strategy.Lands == contracts.LandsMain &&
			w.rules.Tests != contracts.TestScopeNone && w.rules.TestsBy == contracts.AgentKeyTester
	case contracts.StageKeyReview:
		return w.rules.Reviewers > 0
	case contracts.StageKeyTesting:
		return !quickPath(*w.ticket) && w.rules.TesterWalks
	case contracts.StageKeyRelease:
		return w.strategy.Stages.Release != off && w.strategy.Lands == contracts.LandsMain
	}
	return true
}

// personTries says whether the ticket waits for a person. What can be seen, and
// what no test can prove, never gets into main by itself.
func (w ticketWork) personTries(same bool) bool {
	// Nobody has checked a prototype before, so each part of it waits.
	return quickPath(*w.ticket) || w.rules.PersonTries || w.idea != nil && w.idea.Promotes != nil || w.strategy.Lands == contracts.LandsMain && (w.untested || !same)
}

// ticketWork loads a ticket with its idea and works out its rules.
func (s *step) ticketWork(id string) (ticketWork, error) {
	var w ticketWork
	var err error
	if w.item, err = load(s, contracts.ItemKindTicket, id); err != nil {
		return w, err
	}
	if w.runs, err = runsOf(s, w.kind, id); err != nil {
		return w, err
	}
	var tries contracts.TriesChoice
	last := true
	if w.ticket.IdeaId != nil {
		idea, err := store.Get[contracts.Idea](s, *w.ticket.IdeaId)
		if err != nil {
			return w, err
		}
		w.idea = &idea
		if idea.Tries != nil {
			tries = *idea.Tries
		}
		if w.above, err = runsOf(s, contracts.ItemKindIdea, idea.Id); err != nil {
			return w, err
		}
		others, err := ticketsOf(s, idea.Id)
		if err != nil {
			return w, err
		}
		last = !slices.ContainsFunc(others, func(t contracts.Ticket) bool { return t.Id != id && !over(t) })
	}
	split, splitDone := latestRun(w.above, contracts.StageKeySlicing)
	switch {
	case len(w.runs) > 0:
		w.key, w.strategy = w.runs[0].StrategyKey, w.runs[0].Strategy
	// A ticket in another app than its idea follows the rules of that app.
	case splitDone && finishedRun(split) && w.idea.AppId == w.ticket.AppId:
		w.key, w.strategy = split.StrategyKey, split.Strategy
	case w.idea != nil && w.idea.Promotes != nil:
		if w.key, w.strategy, err = s.strategyNamed(w.idea.Promotes.Strategy); err != nil {
			return w, err
		}
	default:
		app, err := store.Get[contracts.App](s, w.ticket.AppId)
		if err != nil {
			return w, err
		}
		if w.key, w.strategy, err = s.strategyNamed(app.Strategy); err != nil {
			return w, err
		}
		if isBase(app, id) {
			w.strategy = forBase(w.strategy)
		}
	}
	w.rules = contracts.RulesFor(w.strategy, *w.ticket, tries, last)
	w.untested, err = s.untested(*w.ticket)
	if err != nil {
		return w, err
	}
	return w, nil
}

func (s *step) untested(ticket contracts.Ticket) (bool, error) {
	app, err := store.Get[contracts.App](s, ticket.AppId)
	if err != nil {
		return false, err
	}
	for _, r := range ticket.Repositories {
		repository, err := store.Get[contracts.Repository](s, r.RepositoryId)
		if err != nil || !hasTests(app, repository) {
			return true, err
		}
	}
	return len(ticket.Repositories) == 0, nil
}

// over marks a ticket that nothing more happens to.
func over(t contracts.Ticket) bool {
	return t.State == contracts.TicketStateReadyToRelease || t.State == contracts.TicketStateReleased ||
		t.State == contracts.TicketStateCancelled
}

// mayBegin says whether a ticket of an idea starts by itself.
func (s *step) mayBegin(w ticketWork) (bool, error) {
	if w.idea == nil || w.idea.Until != nil || !finished(w.above, contracts.StageKeySlicing) ||
		w.ticket.State != contracts.TicketStateReadyForPlan {
		return false, nil
	}
	for _, id := range w.ticket.NeedsIds {
		needed, err := store.Get[contracts.Ticket](s, id)
		if err != nil || !over(needed) {
			return false, err
		}
	}
	return true, nil
}

func (s *step) moveTicketOn(id string, starting bool) error {
	return s.untilFixed(func() error {
		if err := s.ticketPass(id, starting); err != nil {
			return err
		}
		if err := s.settle(contracts.ItemKindTicket, id); err != nil {
			return err
		}
		ticket, err := store.Get[contracts.Ticket](s, id)
		if err != nil || ticket.ReleaseId == nil {
			return err
		}
		return s.settleRelease(*ticket.ReleaseId, false)
	})
}

func (s *step) ticketPass(id string, starting bool) error {
	w, err := s.ticketWork(id)
	if err != nil || closedState(w.state()) || w.paused() || w.idea != nil && (item{kind: contracts.ItemKindIdea, idea: w.idea}).paused() {
		return err
	}
	if len(w.runs) > 0 {
		if err := s.syncChecks(w.item); err != nil {
			return err
		}
	}
	if held, err := s.engineCard(w.item); err != nil || held {
		return err
	}
	if len(w.runs) == 0 {
		screensDone := len(w.ticket.Covers.ScreenIds) == 0 || finished(w.above, contracts.StageKeyScreens)
		if w.ticket.State == contracts.TicketStateWaitingForScreens {
			if !screensDone {
				return nil
			}
			return s.moveTo(w.item, string(contracts.TicketStateReadyForPlan), nil)
		}
		if !starting {
			begin, err := s.mayBegin(w)
			if err != nil || !begin {
				return err
			}
		}
	}
	release, merging := latestRun(w.runs, contracts.StageKeyRelease)
	if merging && !ended(release) && release.Reason != nil && *release.Reason == takingBack {
		return s.takeBackRun(w, release)
	}
	for _, stage := range ticketOrder {
		if w.runs, err = runsOf(s, w.kind, id); err != nil {
			return err
		}
		if !finished(w.runs, ticketNeeds[stage]...) {
			continue
		}
		run, ok := latestRun(w.runs, stage)
		switch {
		case !ok || run.SentBack && ended(run):
			err = s.beginTicketStage(w, stage)
		case !ended(run):
			err = s.ticketRun(w, run)
		}
		if err != nil {
			return err
		}
		if held, err := s.engineCard(w.item); err != nil || held {
			return err
		}
	}
	if err := s.judgeWork(w.item); err != nil {
		return err
	}
	return s.mergeWhenAccepted(id)
}

func (s *step) beginTicketStage(w ticketWork, stage contracts.StageKey) error {
	if !w.stageOn(stage) {
		return s.skipRun(w.item, stage, w.key, w.strategy)
	}
	run, err := s.newRun(w.item, stage, w.key, w.strategy, "")
	if err != nil {
		return err
	}
	if stage == contracts.StageKeyReview || stage == contracts.StageKeyTesting {
		if err := s.keep(reviewedKey(run.Id), commitsOf(*w.ticket)); err != nil {
			return err
		}
	}
	switch stage {
	case contracts.StageKeyTests:
		return s.repositoryJobs(w.item, run)
	case contracts.StageKeyBuild:
		tasks, err := s.tasksOf(w.ticket.Id)
		if err != nil || len(tasks) == 0 {
			if err == nil {
				err = s.repositoryJobs(w.item, run)
			}
			return err
		}
		_, err = s.buildComplete(w.item, run)
		return err
	case contracts.StageKeyReview:
		for i := range w.rules.Reviewers {
			job := contracts.Job{}
			if w.rules.Reviewers == len(questions) {
				job.Copy = &questions[i]
			}
			if err := s.newJob(w.item, run, job); err != nil {
				return err
			}
		}
		return s.beginContested(w.item, run)
	}
	return s.newJob(w.item, run, contracts.Job{})
}

// ticketRun takes an open run of a ticket as far as it goes.
func (s *step) ticketRun(w ticketWork, run contracts.StageRun) error {
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return err
	}
	done, stale := jobsDone(jobs)
	switch {
	case stale && done:
		return s.sendBackRun(run, changedSince)
	case stale:
		// What was built on the old text is not built on further.
		return nil
	case run.Stage == contracts.StageKeyBuild:
		complete, err := s.buildComplete(w.item, run)
		if err != nil || !complete {
			return err
		}
		if jobs, err = jobsOf(s, run.Id); err != nil {
			return err
		}
		if done, _ = jobsDone(jobs); !done {
			return nil
		}
	case !done:
		return nil
	}
	if err := s.toChecking(&run); err != nil {
		return err
	}
	reports, err := s.reports(jobs)
	if err != nil {
		return err
	}
	switch run.Stage {
	case contracts.StageKeyReview, contracts.StageKeyTesting:
		// Judged together, when both are through.
		return nil
	case contracts.StageKeyPlan:
		found, err := s.takePlan(w.item, reports)
		if err != nil {
			return err
		}
		if len(found) > 0 {
			return s.retry(w.item, run.Stage, sentBackWith(found))
		}
	case contracts.StageKeyTests, contracts.StageKeyBuild:
		reports = lastOfEach(withoutReason(reports))
		tests, err := s.testFailures(w.item, reports)
		if err != nil {
			return err
		}
		found := withoutDoubles(append(tests, failures(reports)...))
		if run.Stage == contracts.StageKeyBuild {
			same, err := s.unchanged(w.item, reports)
			if err != nil {
				return err
			}
			found = append(found, same...)
		}
		if len(found) > 0 {
			return s.retry(w.item, run.Stage, found)
		}
	}
	return s.advanceRun(&run, contracts.StageRunStateDone)
}

// judgeWork joins what review and testing found, when both have ended.
func (s *step) judgeWork(it item) error {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	var open []contracts.StageRun
	var all []report
	for _, stage := range []contracts.StageKey{contracts.StageKeyReview, contracts.StageKeyTesting} {
		run, ok := latestRun(runs, stage)
		switch {
		case !ok || run.SentBack || !ended(run) && run.State != contracts.StageRunStateChecking:
			return nil
		case ended(run) && run.State == contracts.StageRunStateSkipped:
			continue
		case !ended(run):
			open = append(open, run)
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return err
		}
		if done, _ := jobsDone(jobs); !done {
			return nil
		}
		reports, err := s.reports(jobs)
		if err != nil {
			return err
		}
		all = append(all, reports...)
	}
	if len(open) == 0 {
		return nil
	}
	again, err := s.testFailures(it, slices.DeleteFunc(slices.Clone(all), func(r report) bool { return !isTrue(r.job.TestsOnly) }))
	if err != nil {
		return err
	}
	// A risk that was found on the way asks for more than was begun.
	if missing, err := s.checksMissing(it, runs); err != nil || len(missing) > 0 {
		if err != nil {
			return err
		}
		return s.sendBackStages(it, riskFound, missing...)
	}
	v, err := s.weigh(it, runs, all)
	v.found = withoutDoubles(append(v.found, again...))
	switch {
	case err != nil || v.waits:
		return err
	case v.person:
		// The word of a person is not a try of the agent.
		if err := s.keepCameBack(runs, v.found); err != nil {
			return err
		}
		return s.sendBackStages(it, sentBack+strings.Join(linesOf(v.found), "\n"),
			contracts.StageKeyBuild, contracts.StageKeyReview, contracts.StageKeyTesting)
	case len(v.found) > 0:
		return s.retry(it, contracts.StageKeyBuild, v.found, contracts.StageKeyReview, contracts.StageKeyTesting)
	}
	for _, run := range open {
		if err := s.advanceRun(&run, contracts.StageRunStateDone); err != nil {
			return err
		}
	}
	return nil
}

// checksMissing are the stages that checked less than the rules now ask for.
func (s *step) checksMissing(it item, runs []contracts.StageRun) ([]contracts.StageKey, error) {
	w, err := s.ticketWork(it.id())
	if err != nil {
		return nil, err
	}
	var missing []contracts.StageKey
	if review, ok := latestRun(runs, contracts.StageKeyReview); ok {
		jobs, err := jobsOf(s, review.Id)
		if err != nil {
			return nil, err
		}
		jobs = slices.DeleteFunc(jobs, contests)
		if len(jobs) < w.rules.Reviewers {
			missing = append(missing, contracts.StageKeyReview)
		}
	}
	testing, ok := latestRun(runs, contracts.StageKeyTesting)
	if ok && testing.State == contracts.StageRunStateSkipped && w.stageOn(contracts.StageKeyTesting) {
		missing = append(missing, contracts.StageKeyTesting)
	}
	return missing, nil
}

func commitsOf(t contracts.Ticket) []contracts.RepositoryCommit {
	commits := []contracts.RepositoryCommit{}
	for _, r := range t.Repositories {
		if r.Commit != nil {
			commits = append(commits, contracts.RepositoryCommit{RepositoryId: r.RepositoryId, Commit: *r.Commit})
		}
	}
	return commits
}

// mergeWhenAccepted asks for Try and accept where the rules say so, and then
// merges.
func (s *step) mergeWhenAccepted(id string) error {
	w, err := s.ticketWork(id)
	if err != nil || !finished(w.runs, ticketOrder...) {
		return err
	}
	release, ok := latestRun(w.runs, contracts.StageKeyRelease)
	if ok && !ended(release) {
		return s.mergeRun(w, release)
	}
	if ok && !release.SentBack {
		return nil
	}
	if void, err := s.reviewVoid(w); err != nil || void {
		if err != nil {
			return err
		}
		return s.sendBackStages(w.item, codeChanged, contracts.StageKeyReview, contracts.StageKeyTesting)
	}
	if err := s.syncChecks(w.item); err != nil {
		return err
	}
	facts, same, err := s.proofFacts(w)
	if err != nil {
		return err
	}
	if w.personTries(same) {
		texts := gateTexts[contracts.DecisionKindAccept]
		if same {
			texts.reason = "Everything should look the same as before."
		}
		yes, err := s.accepted(w.item, texts, facts...)
		if err != nil || !yes {
			return err
		}
	}
	if !w.stageOn(contracts.StageKeyRelease) {
		return s.skipRun(w.item, contracts.StageKeyRelease, w.key, w.strategy)
	}
	// A merge waits while something above it needs a new yes.
	if w.idea != nil {
		above := item{kind: contracts.ItemKindIdea, idea: w.idea}
		for stage, gate := range gateAfter {
			passed, ran := latestRun(w.above, stage)
			if !ran || passed.State == contracts.StageRunStateSkipped || !waitsAt(w.strategy, gate) {
				continue
			}
			documents, err := s.coveredBy(above, gate)
			if err != nil {
				return err
			}
			if slices.ContainsFunc(documents, func(d contracts.Document) bool { return d.State != contracts.DocumentStateSigned }) {
				return nil
			}
		}
	}
	run, err := s.newRun(w.item, contracts.StageKeyRelease, w.key, w.strategy, "")
	if err != nil {
		return err
	}
	return s.mergeRun(w, run)
}

// accepted says whether there is a yes for the code as it is, and asks if not.
func (s *step) accepted(it item, texts cardText, facts ...string) (bool, error) {
	commits := commitsOf(*it.ticket)
	_, yes, held, err := s.gateCard(it, contracts.DecisionKindAccept, commits)
	if err != nil || yes || held {
		return yes && !held, err
	}
	card := contracts.Decision{Kind: contracts.DecisionKindAccept, Commits: commits, Facts: facts}
	missing, err := s.notReady(it)
	if err != nil {
		return false, err
	}
	if missing != "" {
		card.NotReadyBecause = &missing
	}
	_, err = s.openCard(it, card, texts)
	return false, err
}
