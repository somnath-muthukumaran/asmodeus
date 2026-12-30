package work

import (
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// newJob adds a job to a stage run. The caller sets what is special about it.
func (s *step) newJob(it item, run contracts.StageRun, job contracts.Job) error {
	appID, err := it.appID(s)
	if err != nil {
		return err
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	job.StageRunId, job.Attempt, job.Versions = run.Id, run.Attempt, versions
	_, job.Size = s.agents.Work(agents.Job{
		Stage: run.Stage, Reader: job.Copy != nil && *job.Copy == copyReader, Ticket: it.ticket,
		Tries: triesUsed(runs, run.Stage),
	})
	back, err := s.failuresOf(runs, run.Stage)
	if err != nil {
		return err
	}
	job.Failures = back.Failures
	if contests(job) {
		// It looks at one point, with a mind of its own.
		job.Failures = []contracts.Failure{}
	}
	if job.StartCommits, err = s.startCommits(run, appID); err != nil {
		return err
	}
	if run.Stage == contracts.StageKeyBuild && job.RepositoryId != nil && !withoutAgent(job) {
		waiting, err := s.waitingRemarks(it.id(), *job.RepositoryId)
		if err != nil {
			return err
		}
		job.Failures = append(job.Failures, waiting...)
	}
	if withoutAgent(job) {
		// It works on what the ticket has now, and brings nothing back to an agent.
		job.Failures = []contracts.Failure{}
		for _, own := range commitsOf(*it.ticket) {
			for i := range job.StartCommits {
				if job.StartCommits[i].RepositoryId == own.RepositoryId {
					job.StartCommits[i].Commit = own.Commit
				}
			}
		}
	}
	return s.save(&job)
}

// withoutAgent says whether only the runner works on a job: it runs the tests, or
// puts in texts that a person accepted. That needs no tool and costs nothing.
func withoutAgent(job contracts.Job) bool { return isTrue(job.TestsOnly) || isTrue(job.RulesOnly) }

// startCommits are the last commits of the repositories that worked together. A
// merge over several repositories is tested with what it has merged so far.
func (s *step) startCommits(run contracts.StageRun, appID string) ([]contracts.RepositoryCommit, error) {
	repositories, err := store.List[contracts.Repository](s, store.Of{})
	if err != nil {
		return nil, err
	}
	moved := map[string]string{}
	if run.Stage == contracts.StageKeyRelease {
		if moved, err = s.movedTo(run); err != nil {
			return nil, err
		}
	}
	commits := []contracts.RepositoryCommit{}
	for _, r := range repositories {
		commit := r.LastGoodCommit
		if to, ok := moved[r.Id]; ok {
			commit = &to
		}
		if r.AppId == appID && commit != nil {
			commits = append(commits, contracts.RepositoryCommit{RepositoryId: r.Id, Commit: *commit})
		}
	}
	return commits, nil
}

// repositoryJobs adds one job for each repository of a ticket.
func (s *step) repositoryJobs(it item, run contracts.StageRun) error {
	for _, r := range it.ticket.Repositories {
		if err := s.newJob(it, run, contracts.Job{RepositoryId: &r.RepositoryId}); err != nil {
			return err
		}
	}
	if len(it.ticket.Repositories) == 0 {
		return s.newJob(it, run, contracts.Job{})
	}
	return nil
}

// jobsDone says whether a run has no job that is still open, and whether one of
// them was held as out of date.
func jobsDone(jobs []contracts.Job) (done, outOfDate bool) {
	done = true
	for _, job := range jobs {
		done = done && job.End != nil
		outOfDate = outOfDate || job.OutOfDate && job.End != nil && *job.End == contracts.JobEndHandedIn
	}
	return done, outOfDate
}

// reports are what was handed in for the jobs whose result counts.
func (s *step) reports(jobs []contracts.Job) ([]report, error) { return reportsOf(s, jobs) }

func reportsOf(r store.Reader, jobs []contracts.Job) ([]report, error) {
	var all []report
	for _, job := range jobs {
		if job.End == nil || *job.End != contracts.JobEndHandedIn || job.OutOfDate {
			continue
		}
		body, err := r.Report(job.Id, job.Delivery)
		if err != nil {
			return nil, err
		}
		if body == nil {
			continue
		}
		one := report{job: job}
		if err := decodeReport(body, &one.HandInCommand); err != nil {
			return nil, err
		}
		all = append(all, one)
	}
	return all, nil
}
