package work

import (
	"context"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const cancelledReason = "Cancelled"

// onItem loads an item and what the rules need to know about it, lets judge
// decide, and calls do when there is something to do now or later.
func (s *Service) onItem(ctx context.Context, person contracts.Person, name contracts.CommandName, commandID string, body any,
	kind contracts.ItemKind, id string, judge func(contracts.Work) (contracts.Effect, error),
	do func(*step, item) (voided []string, err error)) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, name, commandID, body, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		it, err := load(st, kind, id)
		if err != nil {
			return none, err
		}
		w, err := workOf(st, it)
		if err != nil {
			return none, err
		}
		effect, err := judge(w)
		if err != nil {
			return none, err
		}
		var voided []string
		if effect != contracts.EffectNothing {
			if voided, err = do(st, it); err != nil {
				return none, err
			}
		}
		return contracts.CommandAnswer{
			Effect: effect, Object: contracts.ObjectKind(kind), Id: id, Revision: it.revision(), VoidedDecisionIds: voided,
		}, nil
	})
}

func text(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// Cancel cancels an idea or a ticket, or stops a task.
func (s *Service) Cancel(ctx context.Context, person contracts.Person, cmd contracts.CancelCommand) (contracts.CommandAnswer, error) {
	return s.onItem(ctx, person, contracts.CommandNameCancel, cmd.CommandId, cmd, cmd.ItemKind, cmd.ItemId,
		contracts.CheckCancel, func(st *step, it item) ([]string, error) {
			var all cancelled
			if err := st.cancel(it, text(cmd.Reason), &all); err != nil {
				return nil, err
			}
			voided, err := st.endCancelled(all)
			if err != nil {
				return nil, err
			}
			return voided, st.advance(it.kind, it.id())
		})
}

// cancelled collects what hangs below a cancelled item.
type cancelled struct {
	cards []contracts.Decision
	jobs  []contracts.Job
	// releases that had one of the cancelled tickets.
	releases []string
}

// endCancelled voids the open cards and ends the jobs of what was cancelled.
func (s *step) endCancelled(all cancelled) ([]string, error) {
	open, running := contracts.VoidedByCancel(all.cards, all.jobs)
	voided, err := s.void(open)
	if err != nil {
		return nil, err
	}
	for _, job := range running {
		if err := s.endJob(job, contracts.JobEndCancelled); err != nil {
			return nil, err
		}
	}
	for _, id := range all.releases {
		if err := s.settleRelease(id, false); err != nil {
			return nil, err
		}
	}
	return voided, nil
}

func (s *step) endJob(job contracts.Job, end contracts.JobEnd) error {
	job.End = &end
	return s.save(&job)
}

func (s *step) cancel(it item, reason string, all *cancelled) error {
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	all.cards = append(all.cards, cards...)
	*it.flags() = slices.DeleteFunc(*it.flags(), isPaused)

	with := endedWith{TicketIDs: []string{}, TaskIDs: []string{}}
	switch it.kind {
	case contracts.ItemKindIdea:
		tickets, err := ticketsOf(s, it.idea.Id)
		if err != nil {
			return err
		}
		for _, t := range tickets {
			if merged(t) || t.State == contracts.TicketStateReleased || t.State == contracts.TicketStateCancelled {
				continue
			}
			if err := s.cancel(item{kind: contracts.ItemKindTicket, ticket: &t}, reason, all); err != nil {
				return err
			}
			with.TicketIDs = append(with.TicketIDs, t.Id)
		}
	case contracts.ItemKindTicket:
		if id := it.ticket.ReleaseId; id != nil && !slices.Contains(all.releases, *id) {
			all.releases = append(all.releases, *id)
		}
		tasks, err := store.List[contracts.Task](s, of(contracts.ItemKindTicket, it.ticket.Id))
		if err != nil {
			return err
		}
		for _, t := range tasks {
			if t.State == contracts.TaskStateDone || t.State == contracts.TaskStateStopped {
				continue
			}
			if err := s.cancel(item{kind: contracts.ItemKindTask, task: &t}, reason, all); err != nil {
				return err
			}
			with.TaskIDs = append(with.TaskIDs, t.Id)
		}
	case contracts.ItemKindTask:
		jobs, err := store.List[contracts.Job](s, store.Of{})
		if err != nil {
			return err
		}
		all.jobs = append(all.jobs, slices.DeleteFunc(jobs, func(j contracts.Job) bool {
			return j.TaskId == nil || *j.TaskId != it.task.Id
		})...)
		it.task.State = contracts.TaskStateStopped
		return s.change(store.Change{Object: it.task, Note: reason})
	}

	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	for _, run := range runs {
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return err
		}
		// A job of a task may already be listed with its task.
		for _, job := range jobs {
			if !slices.ContainsFunc(all.jobs, func(j contracts.Job) bool { return j.Id == job.Id }) {
				all.jobs = append(all.jobs, job)
			}
		}
		if !ended(run) {
			if err := s.sendBackRun(run, cancelledReason); err != nil {
				return err
			}
		}
	}
	it.setState(string(contracts.IdeaStateCancelled))
	if err := s.change(store.Change{Object: it.object(), Note: reason}); err != nil {
		return err
	}
	return s.keep(endedWithKey(it.id(), it.revision()), with)
}

// Pause pauses work.
func (s *Service) Pause(ctx context.Context, person contracts.Person, cmd contracts.PauseCommand) (contracts.CommandAnswer, error) {
	return s.onItem(ctx, person, contracts.CommandNamePause, cmd.CommandId, cmd, cmd.ItemKind, cmd.ItemId,
		contracts.CheckPause, func(st *step, it item) ([]string, error) {
			flag := contracts.Flag{Kind: contracts.FlagKindPaused, Reason: text(cmd.Reason)}
			if flag.Reason == "" {
				flag.Reason = "Paused"
			}
			flag.ClearedBy.PersonId = &person.Id
			*it.flags() = append(*it.flags(), flag)
			return nil, st.change(store.Change{Object: it.object(), Note: flag.Reason})
		})
}

// Continue goes on with paused or stopped work.
func (s *Service) Continue(ctx context.Context, person contracts.Person, cmd contracts.ContinueCommand) (contracts.CommandAnswer, error) {
	return s.onItem(ctx, person, contracts.CommandNameContinue, cmd.CommandId, cmd, cmd.ItemKind, cmd.ItemId,
		contracts.CheckContinue, func(st *step, it item) ([]string, error) {
			*it.flags() = slices.DeleteFunc(*it.flags(), isPaused)
			if it.kind == contracts.ItemKindTask && it.task.State == contracts.TaskStateStopped {
				if err := st.restart(it); err != nil {
					return nil, err
				}
			} else if err := st.save(it.object()); err != nil {
				return nil, err
			}
			return nil, st.advance(it.kind, it.id())
		})
}

// restart lets a stopped task work again, with a new job.
func (s *step) restart(it item) error {
	it.task.State = contracts.TaskStateWorking
	if err := s.save(it.task); err != nil {
		return err
	}
	runs, err := runsOf(s, contracts.ItemKindTicket, it.task.TicketId)
	if err != nil {
		return err
	}
	build, ok := latestRun(runs, contracts.StageKeyBuild)
	if !ok || ended(build) {
		return refuse(contracts.ErrorCodeWrongStep, "The build of this ticket is not open.")
	}
	ticket, err := load(s, contracts.ItemKindTicket, it.task.TicketId)
	if err != nil {
		return err
	}
	return s.newJob(ticket, build, contracts.Job{TaskId: &it.task.Id, RepositoryId: &it.task.RepositoryId})
}
