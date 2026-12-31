package work

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// conflictSettled is the reason of a build that only brings main into a ticket
// because both changed the same place. What was built before stays.
const conflictSettled = "The ticket and main changed the same place."

const (
	optionBuilder    = "builder"
	optionHand       = "hand"
	optionMergeAgain = "merge_again"
	copySettled      = "Settled by hand"
)

// partBuild says whether a build only adds something to what was built before.
func partBuild(run contracts.StageRun) bool {
	return run.Stage == contracts.StageKeyBuild && (text(run.Reason) == rulesAccepted || text(run.Reason) == conflictSettled)
}

func settleKey(jobID string) string { return "settle/" + jobID }

// ConflictCardKey is where it is kept which card is about the conflict of a merge.
func ConflictCardKey(jobID string) string { return "conflict-card/" + jobID }

// settling is what a person or nobody has said about a conflict.
type settling struct {
	contracts.SettleWork
	PersonID string `json:"personId,omitempty"`
}

// disagrees says whether a card of the kind conflict is about two agents that see
// a point in different ways, and not about a merge.
func disagrees(card contracts.Decision) bool {
	return card.Options != nil && slices.ContainsFunc(*card.Options, func(o contracts.DecisionOption) bool { return o.Key == optionRepair })
}

var commitName = regexp.MustCompile(`^[0-9a-f]{40,64}$`)

// checkConflict refuses a conflict that no merge can have.
func checkConflict(it item, run contracts.StageRun, job contracts.Job, cmd contracts.HandInCommand) error {
	c := cmd.Conflict
	if c == nil {
		return nil
	}
	if run.Stage != contracts.StageKeyRelease || it.ticket == nil || isTrue(job.SettledOnly) || cmd.Commit != nil ||
		len(failures([]report{{HandInCommand: cmd}})) == 0 {
		return invalid("Only a merge that failed has a conflict.")
	}
	if !commitName.MatchString(c.Main) || len(c.Files) == 0 ||
		!slices.ContainsFunc(it.ticket.Repositories, func(r contracts.TicketRepository) bool { return r.RepositoryId == c.RepositoryId }) {
		return invalid("This conflict is not about the ticket.")
	}
	for _, f := range c.Files {
		if !cleanPath(f.Path) || !f.Kind.Valid() {
			return invalid("This is not a file of a conflict.")
		}
	}
	return nil
}

// mechanical says that there is nothing to decide about a conflict. A file that no
// agent may change is always for a person.
func mechanical(c contracts.MergeConflict) bool {
	return !slices.ContainsFunc(c.Files, func(f contracts.ConflictFile) bool {
		return f.Kind == contracts.ConflictKindMeaning || isTrue(f.Reserved)
	})
}

func pathsOf(c contracts.MergeConflict) []string {
	paths := []string{}
	for _, f := range c.Files {
		paths = append(paths, f.Path)
	}
	return paths
}

// collided goes on after a merge that did not fit. Without anything to decide the
// builder settles it at once. Anything else waits for a person.
func (s *step) collided(w ticketWork, run contracts.StageRun, m mergeStep) error {
	c := *m.conflict
	if mechanical(c) {
		return s.joinMain(w.id(), c, settling{SettleWork: contracts.SettleWork{Paths: pathsOf(c), ByItself: true}})
	}
	card, found, err := s.conflictCard(m.jobID)
	if err != nil {
		return err
	}
	if found && card.State == contracts.DecisionStateVoid {
		// Main or the ticket has moved on since, so it may fit now. It is merged
		// only while the yes for its code still holds.
		return s.sendBackStages(w.item, tryAgain, contracts.StageKeyRelease)
	}
	if found && card.State != contracts.DecisionStateWaiting {
		return nil
	}
	check, err := s.checkOf(run, m.jobID)
	if err != nil {
		return err
	}
	options := conflictOptions(c, check)
	if found {
		if card.Options != nil && slices.Equal(*card.Options, options) {
			return nil
		}
		card.Options = &options
		return s.save(&card)
	}
	card, err = s.openCard(w.item, contracts.Decision{
		Kind: contracts.DecisionKindConflict, Options: &options, Facts: pathsOf(c), Commits: commitsOf(*w.ticket),
	}, conflictText)
	if err != nil {
		return err
	}
	return s.keep(ConflictCardKey(m.jobID), card.Id)
}

// conflictCard is the card about the conflict that a merge has found.
func (s *step) conflictCard(jobID string) (card contracts.Decision, found bool, err error) {
	id := ""
	if err := s.kept(ConflictCardKey(jobID), &id); err != nil || id == "" {
		return card, false, err
	}
	card, err = store.Get[contracts.Decision](s, id)
	return card, err == nil, err
}

// conflictOptions are the answers to a conflict. A result by hand is one of them
// only after its types and tests have passed.
func conflictOptions(c contracts.MergeConflict, check *contracts.ConflictCheck) []contracts.DecisionOption {
	var options []contracts.DecisionOption
	if !slices.ContainsFunc(c.Files, func(f contracts.ConflictFile) bool { return isTrue(f.Reserved) }) {
		options = append(options, contracts.DecisionOption{Key: optionBuilder, Text: "Let the Builder fix it"})
	}
	if check != nil && check.State == contracts.ConflictCheckStatePassed {
		options = append(options, contracts.DecisionOption{Key: optionHand, Text: "Use the result by hand"})
	}
	if len(options) == 0 {
		options = append(options, contracts.DecisionOption{Key: optionMergeAgain, Text: "Try the merge again"})
	}
	return options
}

// checkOf is the last check of a result by hand since a merge has failed.
func (s *step) checkOf(run contracts.StageRun, mergeJobID string) (*contracts.ConflictCheck, error) {
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return nil, err
	}
	at := slices.IndexFunc(jobs, func(j contracts.Job) bool { return j.Id == mergeJobID })
	for _, job := range slices.Backward(jobs[at+1:]) {
		if !isTrue(job.SettledOnly) || job.End != nil && *job.End != contracts.JobEndHandedIn {
			continue
		}
		var about settling
		if err := s.kept(settleKey(job.Id), &about); err != nil {
			return nil, err
		}
		check := contracts.ConflictCheck{State: contracts.ConflictCheckStateRunning, PersonId: about.PersonID, Files: []contracts.SettledFile{}}
		if about.Files != nil {
			check.Files = *about.Files
		}
		reports, err := s.reports([]contracts.Job{job})
		if err != nil || len(reports) == 0 {
			return &check, err
		}
		check.State = contracts.ConflictCheckStatePassed
		if len(failures(reports)) > 0 {
			check.State = contracts.ConflictCheckStateFailed
		}
		for _, one := range *reports[0].TestRuns {
			check.Run = &one
			if one.Outcome == contracts.CheckOutcomeFailed {
				check.State = contracts.ConflictCheckStateFailed
			}
		}
		return &check, nil
	}
	return nil, nil
}

// joinMain builds the ticket on with main in it. Review and testing run again, and
// a person tries it again.
func (s *step) joinMain(ticketID string, c contracts.MergeConflict, about settling) error {
	w, err := s.ticketWork(ticketID)
	if err != nil {
		return err
	}
	if err := s.sendBackStages(w.item, conflictSettled, contracts.StageKeyReview, contracts.StageKeyTesting, contracts.StageKeyRelease); err != nil {
		return err
	}
	run, err := s.newRun(w.item, contracts.StageKeyBuild, w.key, w.strategy, conflictSettled)
	if err != nil {
		return err
	}
	job := contracts.Job{RepositoryId: &c.RepositoryId, Joins: &c.Main}
	if about.Files != nil {
		yes := true
		job.SettledOnly = &yes
		if !slices.Contains(w.ticket.CodeAuthorIds, about.PersonID) {
			w.ticket.CodeAuthorIds = append(w.ticket.CodeAuthorIds, about.PersonID)
			if err := s.save(w.ticket); err != nil {
				return err
			}
		}
	}
	if job, err = s.addJob(w.item, run, job); err != nil {
		return err
	}
	return s.keep(settleKey(job.Id), about)
}

// conflictOf is the merge that is open for a ticket, with its conflict if it has one.
func (s *step) conflictOf(it item) (run contracts.StageRun, m mergeStep, err error) {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return run, m, err
	}
	run, ok := latestRun(runs, contracts.StageKeyRelease)
	if !ok || ended(run) {
		return run, m, nil
	}
	m, err = s.mergeJobs(run)
	return run, m, err
}

// answerConflict carries out what a person chose about a conflict.
func (s *step) answerConflict(it item, card contracts.Decision) error {
	if card.State != contracts.DecisionStateDone || disagrees(card) {
		return nil
	}
	run, m, err := s.conflictOf(it)
	if err != nil || m.conflict == nil {
		return err
	}
	if own, found, err := s.conflictCard(m.jobID); err != nil || !found || own.Id != card.Id {
		return err
	}
	about := settling{SettleWork: contracts.SettleWork{Paths: pathsOf(*m.conflict)}}
	switch text(card.Answer) {
	case optionMergeAgain:
		return s.sendBackStages(it, tryAgain, contracts.StageKeyRelease)
	case optionHand:
		check, err := s.checkOf(run, m.jobID)
		if err != nil {
			return err
		}
		if check == nil || check.State != contracts.ConflictCheckStatePassed {
			return invalid("This result was not checked.")
		}
		about.Files, about.PersonID = &check.Files, check.PersonId
	case optionBuilder:
		if note := lastNote(card); note != "" {
			about.Note = &note
		}
	default:
		return nil
	}
	return s.joinMain(it.id(), *m.conflict, about)
}

// Conflict shows both versions of what a ticket and main have changed.
func (s *Service) Conflict(who access.Asker, ticketID string) (contracts.TicketConflict, error) {
	var shown contracts.TicketConflict
	st := &step{Tx: onlyReads{s.Store}, Service: s, person: who.Person}
	it, err := load(st, contracts.ItemKindTicket, ticketID)
	if err != nil {
		return shown, err
	}
	run, m, err := st.conflictOf(it)
	if err != nil || m.conflict == nil {
		return shown, err
	}
	card, found, err := st.conflictCard(m.jobID)
	if err != nil || !found || !isOpen(card) {
		return shown, err
	}
	shown.Conflict, shown.DecisionId = m.conflict, &card.Id
	for i, f := range m.conflict.Files {
		covered := false
		for _, one := range []*string{f.Ticket, f.Main, f.Merged} {
			covered = covered || one != nil && cover(*one) != *one
		}
		if covered {
			why := "This file holds a password or a key."
			f.Ticket, f.Main, f.Merged, f.NotShown = nil, nil, nil, &why
			m.conflict.Files[i] = f
		}
	}
	if shown.Check, err = st.checkOf(run, m.jobID); err != nil {
		return shown, err
	}
	shown.MayCheck = st.mayCheckConflict(it, card, shown.Check) == nil
	return shown, nil
}

// mayCheckConflict judges who may try a result of their own, and when.
func (s *step) mayCheckConflict(it item, card contracts.Decision, last *contracts.ConflictCheck) error {
	if it.paused() {
		return refuse(contracts.ErrorCodeWrongStep, "This ticket is paused.")
	}
	if card.State != contracts.DecisionStateWaiting {
		return refuse(contracts.ErrorCodeWrongStep, "This conflict is not open any more.")
	}
	if last != nil && last.State == contracts.ConflictCheckStateRunning {
		return refuse(contracts.ErrorCodeWrongStep, "A result is being checked. Wait for it first.")
	}
	people, err := store.List[contracts.Person](s, store.Of{})
	if err != nil {
		return err
	}
	authors, err := authorsOf(s, card)
	if err != nil {
		return err
	}
	_, err = contracts.MayDecide(card.MayDecide, s.person, people, authors)
	return err
}

// CheckConflict runs types and tests with the texts of a person. Nothing is saved.
func (s *Service) CheckConflict(ctx context.Context, person contracts.Person, cmd contracts.CheckConflictCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameCheckConflict, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		it, err := load(st, contracts.ItemKindTicket, cmd.TicketId)
		if err != nil {
			return none, err
		}
		run, m, err := st.conflictOf(it)
		if err != nil {
			return none, err
		}
		if m.conflict == nil {
			return none, refuse(contracts.ErrorCodeOutOfDate, "This conflict is over. Look again.")
		}
		card, found, err := st.conflictCard(m.jobID)
		if err != nil {
			return none, err
		}
		if !found || card.Id != cmd.DecisionId {
			return none, refuse(contracts.ErrorCodeOutOfDate, "This conflict has changed since you looked. Look again.")
		}
		last, err := st.checkOf(run, m.jobID)
		if err != nil {
			return none, err
		}
		if err := st.mayCheckConflict(it, card, last); err != nil {
			return none, err
		}
		if err := checkSettled(*m.conflict, cmd.Files); err != nil {
			return none, err
		}
		yes, label := true, copySettled
		e := st.engine()
		job, err := e.addJob(it, run, contracts.Job{RepositoryId: &m.conflict.RepositoryId, Joins: &m.conflict.Main, SettledOnly: &yes, Copy: &label})
		if err != nil {
			return none, err
		}
		about := settling{SettleWork: contracts.SettleWork{Paths: pathsOf(*m.conflict), Files: &cmd.Files}, PersonID: person.Id}
		if err := e.keep(settleKey(job.Id), about); err != nil {
			return none, err
		}
		if err := st.advance(it.kind, it.id()); err != nil {
			return none, err
		}
		if it, err = load(st, it.kind, it.id()); err != nil {
			return none, err
		}
		return contracts.CommandAnswer{Effect: contracts.EffectDone, Object: contracts.ObjectKindTicket, Id: it.id(), Revision: it.revision()}, nil
	})
}

// checkSettled refuses texts that do not settle exactly this conflict.
func checkSettled(c contracts.MergeConflict, files []contracts.SettledFile) error {
	seen := map[string]bool{}
	for _, one := range files {
		i := slices.IndexFunc(c.Files, func(f contracts.ConflictFile) bool { return f.Path == one.Path })
		switch {
		case i < 0 || seen[one.Path]:
			return invalid("Only the files of the conflict are settled here.")
		case c.Files[i].NotShown != nil:
			return invalid("“" + one.Path + "” cannot be settled by hand here.")
		case marked(one.Text):
			return invalid("Conflict marks are still in “" + one.Path + "”.")
		case cover(one.Text) != one.Text:
			return invalid("There is a password or a key in “" + one.Path + "”.")
		}
		seen[one.Path] = true
	}
	if len(seen) != len(c.Files) {
		return invalid("Settle each file of the conflict first.")
	}
	return nil
}

func marked(content string) bool {
	return slices.ContainsFunc(strings.Split(content, "\n"), func(line string) bool {
		return strings.HasPrefix(line, "<<<<<<< ") || strings.HasPrefix(line, ">>>>>>> ")
	})
}

// settleMaterial is what a build knows about the conflict that it settles.
func (s *step) settleMaterial(job contracts.Job) (*contracts.SettleWork, error) {
	if job.Joins == nil {
		return nil, nil
	}
	var about settling
	// Without a file to settle, main only came in for the tests.
	if err := s.kept(settleKey(job.Id), &about); err != nil || len(about.Paths) == 0 {
		return nil, err
	}
	return &about.SettleWork, nil
}

// joinedSince says whether main came into a ticket after a run has begun.
func (s *step) joinedSince(runs []contracts.StageRun, before contracts.StageRun) (bool, error) {
	came, err := s.mainCame(runs)
	return err == nil && !came.IsZero() && !came.Before(before.CreatedAt), err
}

// mainCame is when main last came into a ticket after its work had begun.
func (s *step) mainCame(runs []contracts.StageRun) (last time.Time, err error) {
	for _, r := range runs {
		at := r.CreatedAt
		switch {
		case r.Stage == contracts.StageKeyBuild && text(r.Reason) == conflictSettled:
		case r.Stage == contracts.StageKeyRelease:
			var with testedWith
			if err := s.kept(testedWithKey(r.Id), &with); err != nil {
				return last, err
			}
			at = with.At
		default:
			continue
		}
		if at.After(last) {
			last = at
		}
	}
	return last, nil
}

func testedWithKey(runID string) string { return "tested-with/" + runID }

// testedWith is the main that the tests of a merge failed with.
type testedWith struct {
	Commits []contracts.RepositoryCommit `json:"commits"`
	At      time.Time                    `json:"at"`
}

// keepTestedWith remembers main for the builder, who else would not see what
// fails only together with it.
func (s *step) keepTestedWith(merge contracts.StageRun) error {
	jobs, err := jobsOf(s, merge.Id)
	if err != nil || len(jobs) == 0 {
		return err
	}
	last := jobs[len(jobs)-1]
	return s.keep(testedWithKey(merge.Id), testedWith{last.StartCommits, last.CreatedAt})
}

// failedWith is the commit of main that a build begins with, when the last merge
// failed its tests.
func (s *step) failedWith(runs []contracts.StageRun, repositoryID string) (*string, error) {
	merge, ok := latestRun(runs, contracts.StageKeyRelease)
	if !ok {
		return nil, nil
	}
	var with testedWith
	if err := s.kept(testedWithKey(merge.Id), &with); err != nil {
		return nil, err
	}
	for _, c := range with.Commits {
		if c.RepositoryId == repositoryID {
			return &c.Commit, nil
		}
	}
	return nil, nil
}
