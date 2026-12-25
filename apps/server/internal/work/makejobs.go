package work

import (
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

var sizes = []contracts.ModelSize{contracts.ModelSizeSmall, contracts.ModelSizeStandard, contracts.ModelSizeStrong}

// sizeFor is the model size of the job of an agent. ticket is nil for an idea.
func (s *step) sizeFor(agent contracts.AgentKey, stage contracts.StageKey, ticket *contracts.Ticket) contracts.ModelSize {
	var size contracts.AgentSize
	for _, a := range s.defaults.Agents.Agents {
		if a.Key == agent {
			size = a.Size
		}
	}
	risky := ticket != nil && len(ticket.Risks) > 0
	var result contracts.ModelSize
	switch size {
	case contracts.AgentSizeByTicket:
		result = contracts.ModelSizeStandard
		if ticket != nil && ticket.Size != nil {
			result = *ticket.Size
		}
	case contracts.AgentSizeOneAboveWriter:
		writer := stageAgent[stage]
		if stage == contracts.StageKeyReview {
			writer = contracts.AgentKeyBuilder
		}
		result = above(s.sizeFor(writer, stage, ticket))
	default:
		result = contracts.ModelSize(size)
	}
	if risky && result == contracts.ModelSizeSmall {
		result = contracts.ModelSizeStandard
	}
	return result
}

func above(size contracts.ModelSize) contracts.ModelSize {
	for i, one := range sizes[:len(sizes)-1] {
		if one == size {
			return sizes[i+1]
		}
	}
	return contracts.ModelSizeStrong
}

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
	agent := stageAgent[run.Stage]
	if job.Copy != nil && *job.Copy == copyReader {
		agent = contracts.AgentKeyReviewer
	}
	job.StageRunId, job.Attempt, job.Versions = run.Id, run.Attempt, versions
	job.Size = s.sizeFor(agent, run.Stage, it.ticket)
	// A small job that failed its check once moves one size up.
	if job.Size == contracts.ModelSizeSmall && triesUsed(runs, run.Stage) > 0 {
		job.Size = above(job.Size)
	}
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
