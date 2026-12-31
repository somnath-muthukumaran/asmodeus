package work

import (
	"slices"
	"strconv"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// mergeStep says where the jobs of a merge or a take back stand. next is empty
// when every repository is done, and failed when the last job did not work.
type mergeStep struct {
	open   bool
	done   []string
	failed []contracts.Failure
	// conflict is set when that was because main has changed the same places, and
	// jobID is then the job that found it.
	conflict *contracts.MergeConflict
	jobID    string
}

func (s *step) mergeJobs(run contracts.StageRun) (mergeStep, error) {
	var m mergeStep
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return m, err
	}
	// A check of a result by hand is no merge.
	jobs = slices.DeleteFunc(jobs, func(j contracts.Job) bool { return isTrue(j.SettledOnly) })
	reports, err := s.reports(jobs)
	if err != nil {
		return m, err
	}
	m.open = slices.ContainsFunc(jobs, func(j contracts.Job) bool { return j.End == nil })
	for i, r := range reports {
		switch found := failures(reports[i : i+1]); {
		case len(found) == 0:
			m.done = append(m.done, *r.job.RepositoryId)
			m.failed, m.conflict = nil, nil
		default:
			m.failed, m.conflict, m.jobID = found, r.Conflict, r.job.Id
		}
	}
	// A job that was added after the failure is the next try.
	if m.open {
		m.failed, m.conflict = nil, nil
	}
	return m, nil
}

// mergeRun merges one repository after another, in the order of the ticket.
func (s *step) mergeRun(w ticketWork, run contracts.StageRun) error {
	m, err := s.mergeJobs(run)
	if err != nil {
		return err
	}
	ticket := w.ticket
	changed := false
	for i, r := range ticket.Repositories {
		if !r.Merged && slices.Contains(m.done, r.RepositoryId) {
			ticket.Repositories[i].Merged, changed = true, true
		}
	}
	if changed {
		if err := s.save(ticket); err != nil {
			return err
		}
	}
	if m.open {
		return nil
	}
	count := 0
	for _, r := range ticket.Repositories {
		if r.Merged {
			count++
		}
	}
	switch {
	case m.conflict != nil && count == 0:
		return s.collided(w, run, m)
	case m.failed != nil && count == 0:
		if err := s.keepTestedWith(run); err != nil {
			return err
		}
		return s.retry(w.item, contracts.StageKeyBuild, m.failed,
			contracts.StageKeyReview, contracts.StageKeyTesting, contracts.StageKeyRelease)
	case m.failed != nil:
		fact := strconv.Itoa(count) + " of " + strconv.Itoa(len(ticket.Repositories)) + " merged"
		tried := newTry(mergeTried, strings.Join(linesOf(m.failed), "; "), contracts.TryWhyFailed)
		return s.stuck(w.item, mergeText, mergeOptions, []string{fact}, []contracts.Try{tried})
	}
	for _, r := range ticket.Repositories {
		if !r.Merged {
			return s.newJob(w.item, run, contracts.Job{RepositoryId: &r.RepositoryId})
		}
	}
	if err := s.toChecking(&run); err != nil {
		return err
	}
	if err := s.advanceRun(&run, contracts.StageRunStateDone); err != nil {
		return err
	}
	return s.afterMerge(*ticket, run)
}

// movedTo is the commit that main got from this run, for each repository.
func (s *step) movedTo(run contracts.StageRun) (map[string]string, error) {
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return nil, err
	}
	moved := map[string]string{}
	for _, job := range jobs {
		if job.RepositoryId != nil && job.ResultCommit != nil {
			moved[*job.RepositoryId] = *job.ResultCommit
		}
	}
	return moved, nil
}

// keepGood writes down the commits that were tested together.
func (s *step) keepGood(ticket contracts.Ticket, moved map[string]string) error {
	for _, r := range ticket.Repositories {
		commit, ok := moved[r.RepositoryId]
		if !ok {
			continue
		}
		repository, err := store.Get[contracts.Repository](s, r.RepositoryId)
		if err != nil {
			return err
		}
		repository.LastGoodCommit = &commit
		if err := s.save(&repository); err != nil {
			return err
		}
	}
	return nil
}

// mergeWork is what a merge or a take back of this job is about, or nothing.
func (s *step) mergeWork(it item, run contracts.StageRun, job contracts.Job) (*contracts.MergeWork, error) {
	if run.Stage != contracts.StageKeyRelease || it.ticket == nil || job.RepositoryId == nil {
		return nil, nil
	}
	if job.Copy == nil || *job.Copy != copyTakeBack {
		for _, r := range it.ticket.Repositories {
			if r.RepositoryId == *job.RepositoryId && r.Commit != nil {
				return &contracts.MergeWork{Commit: *r.Commit}, nil
			}
		}
		return nil, nil
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return nil, err
	}
	// The last merge of this ticket that moved main.
	var work *contracts.MergeWork
	for _, before := range runs {
		if before.Stage != contracts.StageKeyRelease {
			continue
		}
		jobs, err := jobsOf(s, before.Id)
		if err != nil {
			return nil, err
		}
		for _, j := range jobs {
			if j.Copy == nil && j.ResultCommit != nil && j.RepositoryId != nil && *j.RepositoryId == *job.RepositoryId {
				work = &contracts.MergeWork{Commit: *j.ResultCommit, TakeBack: true}
			}
		}
	}
	return work, nil
}

// afterMerge keeps the last commit that works, and opens Try and accept again for
// tickets that change the same files.
func (s *step) afterMerge(ticket contracts.Ticket, run contracts.StageRun) error {
	merged, err := s.movedTo(run)
	if err != nil {
		return err
	}
	if err := s.keepGood(ticket, merged); err != nil {
		return err
	}
	mine, err := s.tasksOf(ticket.Id)
	if err != nil {
		return err
	}
	tickets, err := store.List[contracts.Ticket](s, store.Of{})
	if err != nil {
		return err
	}
	for _, other := range tickets {
		if other.Id == ticket.Id || other.AppId != ticket.AppId || over(other) {
			continue
		}
		theirs, err := s.tasksOf(other.Id)
		if err != nil {
			return err
		}
		for _, r := range ticket.Repositories {
			commit, ok := merged[r.RepositoryId]
			if !ok || !sharedFile(mine, theirs, r.RepositoryId) {
				continue
			}
			cards, err := decisionsOf(s, contracts.ItemKindTicket, other.Id)
			if err != nil {
				return err
			}
			voided, err := s.void(contracts.VoidedByCommit(cards, contracts.RepositoryCommit{RepositoryId: r.RepositoryId, Commit: commit}))
			if err != nil {
				return err
			}
			if len(voided) > 0 {
				if err := s.move(contracts.ItemKindTicket, other.Id, false); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func sharedFile(a, b []contracts.Task, repositoryID string) bool {
	return slices.ContainsFunc(a, func(x contracts.Task) bool {
		return x.RepositoryId == repositoryID && slices.ContainsFunc(b, func(y contracts.Task) bool {
			return y.RepositoryId == repositoryID && slices.ContainsFunc(x.Files, func(f string) bool { return slices.Contains(y.Files, f) })
		})
	})
}

// beginTakeBack starts the run that takes a merged ticket out of main.
func (s *step) beginTakeBack(it item) error {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	key, strategy, err := s.strategyFor(it, runs, contracts.StageKeyRelease)
	if err != nil {
		return err
	}
	_, err = s.newRun(it, contracts.StageKeyRelease, key, strategy, takingBack)
	return err
}

// takeBackRun makes the opposite change in the opposite order, then a person
// tries it, and then the ticket is out of main.
func (s *step) takeBackRun(w ticketWork, run contracts.StageRun) error {
	m, err := s.mergeJobs(run)
	if err != nil || m.open {
		return err
	}
	if m.failed != nil {
		tried := newTry(takeBackGone, strings.Join(linesOf(m.failed), "; "), contracts.TryWhyFailed)
		return s.stuck(w.item, mergeText, mergeOptions[:1], nil, []contracts.Try{tried})
	}
	for _, r := range slices.Backward(w.ticket.Repositories) {
		if r.Merged && !slices.Contains(m.done, r.RepositoryId) {
			label := copyTakeBack
			return s.newJob(w.item, run, contracts.Job{RepositoryId: &r.RepositoryId, Copy: &label})
		}
	}
	// Once: while a person tries it, other tickets may move main on.
	if run.State == contracts.StageRunStateRunning {
		moved, err := s.movedTo(run)
		if err != nil {
			return err
		}
		if err := s.keepGood(*w.ticket, moved); err != nil {
			return err
		}
	}
	if err := s.toChecking(&run); err != nil {
		return err
	}
	if err := s.advanceRun(&run, contracts.StageRunStateDeciding); err != nil {
		return err
	}
	_, yes, held, err := s.gateCard(w.item, contracts.DecisionKindAccept, []contracts.RepositoryCommit{})
	if err != nil || yes || held {
		return err
	}
	_, err = s.openCard(w.item, contracts.Decision{Kind: contracts.DecisionKindAccept}, takeBackText)
	return err
}

// finishTakeBack is the yes to a take back: the ticket is in development again.
func (s *step) finishTakeBack(it item) error {
	for i := range it.ticket.Repositories {
		it.ticket.Repositories[i].Merged = false
	}
	if err := s.save(it.ticket); err != nil {
		return err
	}
	return s.sendBackStages(it, takenBack, contracts.StageKeyBuild, contracts.StageKeyReview,
		contracts.StageKeyTesting, contracts.StageKeyRelease)
}
