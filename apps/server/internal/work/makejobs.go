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
	repositories, err := store.List[contracts.Repository](s, store.Of{})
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
	job.Failures, job.StartCommits = failuresOf(runs, run.Stage), []contracts.RepositoryCommit{}
	for _, r := range repositories {
		if r.AppId == appID && r.LastGoodCommit != nil {
			job.StartCommits = append(job.StartCommits, contracts.RepositoryCommit{RepositoryId: r.Id, Commit: *r.LastGoodCommit})
		}
	}
	return s.save(&job)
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
func (s *step) reports(jobs []contracts.Job) ([]report, error) {
	var all []report
	for _, job := range jobs {
		if job.End == nil || *job.End != contracts.JobEndHandedIn || job.OutOfDate {
			continue
		}
		body, err := s.Report(job.Id, job.Delivery)
		if err != nil {
			return nil, err
		}
		if body == nil {
			continue
		}
		r := report{job: job}
		if err := decodeReport(body, &r.HandInCommand); err != nil {
			return nil, err
		}
		all = append(all, r)
	}
	return all, nil
}
