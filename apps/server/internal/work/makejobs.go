package work

import (
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// newJob adds a job to a stage run. The caller sets what is special about it.
func (s *step) newJob(it item, run contracts.StageRun, job contracts.Job) error {
	_, err := s.addJob(it, run, job)
	return err
}

func (s *step) addJob(it item, run contracts.StageRun, job contracts.Job) (contracts.Job, error) {
	appID, err := it.appID(s)
	if err != nil {
		return job, err
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return job, err
	}
	job.StageRunId, job.Attempt, job.Versions = run.Id, run.Attempt, versions
	task, before, err := s.triedBefore(job)
	if err != nil {
		return job, err
	}
	sizes, err := s.sizesOf(appID, it.agents())
	if err != nil {
		return job, err
	}
	_, job.Size = s.agents.Work(agents.Job{
		Sizes: sizes,
		Stage: run.Stage, Reader: job.Copy != nil && *job.Copy == copyReader, Ticket: it.ticket,
		Tries: triesOf(runs, run.Stage, task, len(before)), Group: isGroup(task, contracts.TaskGroupGroup),
	})
	back, err := s.failuresOf(runs, run.Stage)
	if err != nil {
		return job, err
	}
	job.Failures = back.Failures
	if !isGroup(task, contracts.TaskGroupTrial) && isGrouped(task) || len(before) > 0 {
		// What came back is about other places. Only its own try counts.
		job.Failures = append([]contracts.Failure{}, failures(before)...)
	}
	if contests(job) {
		// It looks at one point, with a mind of its own.
		job.Failures = []contracts.Failure{}
	}
	if job.StartCommits, err = s.startCommits(run, appID); err != nil {
		return job, err
	}
	if run.Stage == contracts.StageKeyBuild && job.RepositoryId != nil && !withoutAgent(job) {
		if err := s.sendRemarks(it.id(), *job.RepositoryId); err != nil {
			return job, err
		}
	}
	if run.Stage == contracts.StageKeyBuild && job.RepositoryId != nil && job.Joins == nil && !withoutAgent(job) {
		if job.Joins, err = s.failedWith(runs, *job.RepositoryId); err != nil {
			return job, err
		}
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
	return job, s.save(&job)
}

// withoutAgent says whether only the runner works on a job: it runs the tests, or
// puts in texts that a person accepted or wrote. That needs no tool and costs
// nothing.
func withoutAgent(job contracts.Job) bool {
	return isTrue(job.TestsOnly) || isTrue(job.RulesOnly) || isTrue(job.SettledOnly)
}

// startCommits are the last commits of the repositories that worked together. A
// merge over several repositories is tested with what it has merged so far.
func (s *step) startCommits(run contracts.StageRun, appID string) ([]contracts.RepositoryCommit, error) {
	repositories, _, err := s.readBy(appID)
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
		if commit != nil {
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
