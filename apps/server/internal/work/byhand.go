package work

import (
	"context"
	"path"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

var protectedText = cardText{
	afterYes: "The work goes on with the change.",
	afterNo:  "It goes back to the person who made it, and they take it out.",
}

// onJob loads a job that a command of a person is about, and answers with it.
func (s *Service) onJob(ctx context.Context, person contracts.Person, name contracts.CommandName, commandID, jobID string, body any,
	do func(*step, *contracts.Job, contracts.StageRun) (contracts.Effect, []string, error)) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, name, commandID, body, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		job, err := store.Get[contracts.Job](st, jobID)
		if err != nil {
			return none, err
		}
		run, err := store.Get[contracts.StageRun](st, job.StageRunId)
		if err != nil {
			return none, err
		}
		effect, voided, err := do(st, &job, run)
		if err != nil {
			return none, err
		}
		return contracts.CommandAnswer{
			Effect: effect, Object: contracts.ObjectKindJob, Id: job.Id, Revision: job.Revision, VoidedDecisionIds: voided,
		}, nil
	})
}

// TakeOver gives the code of a job to the person on whose computer it is.
func (s *Service) TakeOver(ctx context.Context, person contracts.Person, cmd contracts.TakeOverCommand) (contracts.CommandAnswer, error) {
	return s.onJob(ctx, person, contracts.CommandNameTakeOver, cmd.CommandId, cmd.JobId, cmd,
		func(st *step, job *contracts.Job, run contracts.StageRun) (contracts.Effect, []string, error) {
			if err := contracts.CheckTakeOver(*job, run, person.Id); err != nil {
				return "", nil, err
			}
			if job.ByHand == nil {
				job.ByHand = &contracts.ByHand{
					PersonId: person.Id, Since: st.Now().UTC(), State: contracts.ByHandStateStopping, Files: []contracts.ByHandFile{},
				}
				if job.TaskId != nil {
					if err := st.engine().setTask(*job.TaskId, contracts.TaskStateWorking); err != nil {
						return "", nil, err
					}
				}
			}
			job.ByHand.Where, job.ByHand.AtOnce = cmd.Where, cmd.AtOnce
			job.ByHand.Opens++
			return contracts.EffectDone, nil, st.save(job)
		})
}

// AskOwner asks the person who has a job if they still work on it.
func (s *Service) AskOwner(ctx context.Context, person contracts.Person, cmd contracts.AskOwnerCommand) (contracts.CommandAnswer, error) {
	return s.onJob(ctx, person, contracts.CommandNameAskOwner, cmd.CommandId, cmd.JobId, cmd,
		func(st *step, job *contracts.Job, _ contracts.StageRun) (contracts.Effect, []string, error) {
			effect, err := contracts.CheckAskOwner(*job, person.Id)
			if err != nil || effect != contracts.EffectDone {
				return effect, nil, err
			}
			holder, asked := contracts.HolderOf(*job), []contracts.OwnerQuestion{}
			if job.Asked != nil {
				// What an earlier person was asked is over.
				asked = slices.DeleteFunc(*job.Asked, func(q contracts.OwnerQuestion) bool { return q.ToId != holder })
			}
			asked = append(asked, contracts.OwnerQuestion{PersonId: person.Id, ToId: holder, At: st.Now().UTC()})
			job.Asked = &asked
			return effect, nil, st.save(job)
		})
}

// TestByHand asks the computer of the person to run the tests on their work.
func (s *Service) TestByHand(ctx context.Context, person contracts.Person, cmd contracts.ByHandCommand) (contracts.CommandAnswer, error) {
	return s.onJob(ctx, person, contracts.CommandNameTestByHand, cmd.CommandId, cmd.JobId, cmd,
		func(st *step, job *contracts.Job, _ contracts.StageRun) (contracts.Effect, []string, error) {
			if err := contracts.CheckByHand(*job, person.Id); err != nil {
				return "", nil, err
			}
			job.ByHand.Tests = &contracts.ByHandTests{Outcome: contracts.ByHandTestsOutcomeWanted}
			return contracts.EffectDone, nil, st.save(job)
		})
}

// HandBack asks for the work of the person to be saved. The job goes on when
// their computer has said that it is.
func (s *Service) HandBack(ctx context.Context, person contracts.Person, cmd contracts.HandBackCommand) (contracts.CommandAnswer, error) {
	return s.onJob(ctx, person, contracts.CommandNameHandBack, cmd.CommandId, cmd.JobId, cmd,
		func(st *step, job *contracts.Job, run contracts.StageRun) (contracts.Effect, []string, error) {
			if job.ByHand != nil && job.ByHand.PersonId == person.Id && job.ByHand.State == contracts.ByHandStateHandingBack {
				return contracts.EffectNothing, nil, nil
			}
			if err := contracts.CheckHandBack(*job, person.Id, cmd); err != nil {
				return "", nil, err
			}
			// What the agent asked is for the person who took over.
			cards, err := decisionsOf(st, run.ItemKind, run.ItemId)
			if err != nil {
				return "", nil, err
			}
			voided, err := st.void(slices.DeleteFunc(cards, func(c contracts.Decision) bool {
				return c.JobId == nil || *c.JobId != job.Id || !isOpen(c)
			}))
			if err != nil {
				return "", nil, err
			}
			b := job.ByHand
			b.State, b.Next, b.Problem = contracts.ByHandStateHandingBack, &cmd.Next, nil
			b.Note, b.Reason = optionalText(cover(strings.TrimSpace(text(cmd.Note)))), nil
			if cmd.Next == contracts.AfterHandBackFinished && b.Tests.Outcome == contracts.ByHandTestsOutcomeFailed {
				b.Reason = optionalText(cover(strings.TrimSpace(text(cmd.Reason))))
			}
			return contracts.EffectDone, voided, st.save(job)
		})
}

// JobsByHand lists for a computer what its person has taken over there.
func (s *Service) JobsByHand(person contracts.Person, computer string) (contracts.JobsByHand, error) {
	found := contracts.JobsByHand{Jobs: []struct {
		Job      contracts.Job      `json:"job"`
		StageRun contracts.StageRun `json:"stageRun"`
	}{}}
	jobs, err := store.List[contracts.Job](s.Store, store.Of{})
	if err != nil {
		return found, err
	}
	for _, job := range jobs {
		if job.End != nil || !withPerson(job) || job.ByHand.PersonId != person.Id || text(job.Computer) != computer {
			continue
		}
		run, err := store.Get[contracts.StageRun](s.Store, job.StageRunId)
		if err != nil {
			return found, err
		}
		found.Jobs = append(found.Jobs, struct {
			Job      contracts.Job      `json:"job"`
			StageRun contracts.StageRun `json:"stageRun"`
		}{job, run})
	}
	return found, nil
}

// withPerson says that the agent of a job does nothing, because a person has it.
func withPerson(job contracts.Job) bool {
	return job.ByHand != nil && job.ByHand.State != contracts.ByHandStateFinished
}

// ReportByHand takes what the computer of a person says about their work.
func (s *Service) ReportByHand(ctx context.Context, person contracts.Person, jobID string, body contracts.ByHandReport) (
	answer contracts.ByHandAnswer, err error) {
	err = s.do(ctx, person, contracts.EventCommandByHand, func(st *step) error {
		job, err := store.Get[contracts.Job](st, jobID)
		if err != nil {
			return err
		}
		if err := contracts.CheckReportByHand(job, person.Id, body); err != nil {
			return err
		}
		b := job.ByHand
		if body.Opened != nil {
			b.Problem = nil
			if b.State == contracts.ByHandStateStopping {
				b.State = contracts.ByHandStateOpen
			}
			token := NewToken()
			if err := st.SetJobToken(job.Id, Hash(token)); err != nil {
				return err
			}
			answer.Token = &token
		}
		if body.Problem != nil {
			b.Problem = optionalText(cover(*body.Problem))
			// Nothing was saved, so it is still with the person.
			if b.State == contracts.ByHandStateHandingBack {
				b.State = contracts.ByHandStateOpen
			}
		}
		if body.Files != nil {
			if b.Files, err = st.outside(job, *body.Files); err != nil {
				return err
			}
			// They ran on something else.
			if b.Tests != nil && b.Tests.Outcome != contracts.ByHandTestsOutcomeWanted {
				b.Tests = nil
			}
		}
		if body.Tests != nil {
			b.Tests = body.Tests
			if b.Tests.Happened != nil {
				b.Tests.Happened = optionalText(cover(*b.Tests.Happened))
			}
		}
		if isTrue(body.Saved) {
			err = st.savedByHand(&job)
		} else {
			err = st.save(&job)
		}
		answer.Job = job
		return err
	})
	return answer, err
}

// outside marks the files that the task does not name.
func (s *step) outside(job contracts.Job, files []contracts.ByHandFile) ([]contracts.ByHandFile, error) {
	var named []string
	if job.TaskId != nil {
		task, err := store.Get[contracts.Task](s, *job.TaskId)
		if err != nil {
			return nil, err
		}
		named = task.Files
	}
	for i := range files {
		files[i].Outside = len(named) > 0 && !slices.ContainsFunc(named, func(n string) bool { return within(n, files[i].Path) })
	}
	return files, nil
}

// within says whether a name of a task means a file: itself, a folder above it,
// or a pattern.
func within(name, file string) bool {
	name = strings.TrimSuffix(strings.TrimSuffix(name, "/**"), "/")
	if name == file || strings.HasPrefix(file, name+"/") {
		return true
	}
	fits, err := path.Match(name, file)
	return err == nil && fits
}

// savedByHand gives a job back. A protected file waits for somebody else first.
func (s *step) savedByHand(job *contracts.Job) error {
	b := job.ByHand
	run, err := store.Get[contracts.StageRun](s, job.StageRunId)
	if err != nil {
		return err
	}
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return err
	}
	// Before the card: nobody decides about their own change.
	if it.ticket != nil && len(b.Files) > 0 && !slices.Contains(it.ticket.CodeAuthorIds, b.PersonId) {
		it.ticket.CodeAuthorIds = append(it.ticket.CodeAuthorIds, b.PersonId)
		if err := s.save(it.ticket); err != nil {
			return err
		}
	}
	files := []string{}
	for _, f := range b.Files {
		if f.Protected {
			files = append(files, f.Path)
		}
	}
	if len(files) == 0 {
		return s.givenBack(job)
	}
	b.State = contracts.ByHandStateWaitsForYes
	if err := s.save(job); err != nil {
		return err
	}
	person, err := store.Get[contracts.Person](s, b.PersonId)
	if err != nil {
		return err
	}
	_, err = s.openCard(it, contracts.Decision{
		Kind: contracts.DecisionKindFile, JobId: &job.Id, Facts: files,
		Question: "May this change of a protected file go in?", Reason: person.Name + " changed it by hand. Agents may not.",
	}, protectedText)
	return err
}

// givenBack lets the job go to its computer again.
func (s *step) givenBack(job *contracts.Job) error {
	b := job.ByHand
	if b.Note != nil {
		messages := []contracts.JobMessage{}
		if job.Messages != nil {
			messages = *job.Messages
		}
		messages = append(messages, contracts.JobMessage{PersonId: b.PersonId, Text: *b.Note, Time: s.Now().UTC()})
		job.Messages = &messages
	}
	if b.Next != nil && *b.Next == contracts.AfterHandBackFinished {
		b.State = contracts.ByHandStateFinished
	} else {
		job.ByHand = nil
	}
	return s.save(job)
}

// answerFile lets the answer about a protected file take effect.
func (s *step) answerFile(card contracts.Decision) error {
	if card.JobId == nil {
		return nil
	}
	job, _, err := s.jobRun(card)
	if err != nil || job.End != nil || job.ByHand == nil || job.ByHand.State != contracts.ByHandStateWaitsForYes {
		return err
	}
	if card.State == contracts.DecisionStateDone {
		return s.givenBack(&job)
	}
	why := "The change of the protected file was not accepted. Take it out, and hand back again."
	if n := len(card.Signatures); n > 0 && text(card.Signatures[n-1].Note) != "" {
		why += " " + *card.Signatures[n-1].Note
	}
	job.ByHand.State, job.ByHand.Problem = contracts.ByHandStateOpen, &why
	return s.save(&job)
}

// withoutReason leaves out the results that a person finished with a failing
// test, and said why. The review reads it, and main is still only reached with
// tests that pass.
func withoutReason(reports []report) []report {
	return slices.DeleteFunc(slices.Clone(reports), func(r report) bool {
		return r.job.ByHand != nil && r.job.ByHand.Reason != nil
	})
}

// PauseAll pauses the agents of all computers, or lets them go on.
func (s *Service) pauseAll(ctx context.Context, person contracts.Person, name contracts.CommandName, cmd contracts.PauseAllCommand,
	paused bool) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, name, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		org, found, err := organisation(st)
		if err == nil && !found {
			err = store.ErrNotFound
		}
		if err != nil {
			return contracts.CommandAnswer{}, err
		}
		effect := contracts.EffectNothing
		if (org.AgentsPaused != nil) != paused {
			effect, org.AgentsPaused = contracts.EffectDone, nil
			if paused {
				org.AgentsPaused = &contracts.AllPaused{PersonId: person.Id, At: st.Now().UTC()}
			}
			if err := st.save(&org); err != nil {
				return contracts.CommandAnswer{}, err
			}
		}
		return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKindOrganisation, Id: org.Id, Revision: org.Revision}, nil
	})
}

// PauseAll stops the agents of all computers. Nothing starts until somebody
// lets them go on.
func (s *Service) PauseAll(ctx context.Context, person contracts.Person, cmd contracts.PauseAllCommand) (contracts.CommandAnswer, error) {
	return s.pauseAll(ctx, person, contracts.CommandNamePauseAll, cmd, true)
}

// ContinueAll ends what PauseAll began.
func (s *Service) ContinueAll(ctx context.Context, person contracts.Person, cmd contracts.PauseAllCommand) (contracts.CommandAnswer, error) {
	return s.pauseAll(ctx, person, contracts.CommandNameContinueAll, cmd, false)
}
