package work

import (
	"context"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Message leaves a message for the agent that works on a job. The runner hands
// it over at the next checkpoint.
func (s *Service) Message(ctx context.Context, person contracts.Person, jobID string, body contracts.NewJobMessage) (job contracts.Job, err error) {
	said := cover(strings.TrimSpace(body.Text))
	if said == "" {
		return job, invalid("The message is empty.")
	}
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if job, err = store.Get[contracts.Job](st, jobID); err != nil {
			return err
		}
		run, err := store.Get[contracts.StageRun](st, job.StageRunId)
		if err != nil {
			return err
		}
		it, err := load(st, run.ItemKind, run.ItemId)
		if err != nil {
			return err
		}
		paused, err := st.jobPaused(job, it)
		if err != nil {
			return err
		}
		switch {
		case run.Stage == contracts.StageKeyRelease:
			return refuse(contracts.ErrorCodeWrongStep, "No agent works on a merge.")
		case job.End != nil || job.Delivery == 0 || job.BrokeOff != nil || paused:
			return refuse(contracts.ErrorCodeWrongStep, "This agent is not working, so it takes no message.")
		}
		messages := []contracts.JobMessage{}
		if job.Messages != nil {
			messages = *job.Messages
		}
		messages = append(messages, contracts.JobMessage{PersonId: person.Id, Text: said, Time: st.Now().UTC()})
		job.Messages = &messages
		return st.save(&job)
	})
	return job, err
}

// markRead writes down when the agent read its first messages. It says whether
// something changed.
func (s *step) markRead(job *contracts.Job, read *int) bool {
	if read == nil || job.Messages == nil {
		return false
	}
	now, changed := s.Now().UTC(), false
	for i := range min(*read, len(*job.Messages)) {
		if one := &(*job.Messages)[i]; one.ReadAt == nil {
			one.ReadAt, changed = &now, true
		}
	}
	return changed
}
