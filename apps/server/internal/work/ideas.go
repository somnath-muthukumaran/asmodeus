package work

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Want says that a person wants an idea too, or no longer.
func (s *Service) Want(ctx context.Context, person contracts.Person, cmd contracts.WantCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameWant, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		idea, err := store.Get[contracts.Idea](st, cmd.IdeaId)
		if err != nil {
			return contracts.CommandAnswer{}, err
		}
		mine := func(id string) bool { return id == person.Id }
		w := contracts.Work{Kind: contracts.ItemKindIdea, State: string(idea.State)}
		effect, err := contracts.CheckWant(w, slices.ContainsFunc(idea.WantedByIds, mine), cmd.Wanted)
		if err == nil && effect == contracts.EffectDone {
			idea.WantedByIds = slices.DeleteFunc(idea.WantedByIds, mine)
			if cmd.Wanted {
				idea.WantedByIds = append(idea.WantedByIds, person.Id)
			}
			err = st.save(&idea)
		}
		return done(contracts.ObjectKindIdea, idea.Id, idea.Revision, effect), err
	})
}

// SendIdea sends a draft on: it starts, or becomes a suggestion.
func (s *Service) SendIdea(ctx context.Context, person contracts.Person, cmd contracts.SendIdeaCommand) (contracts.CommandAnswer, error) {
	return s.onItem(ctx, person, contracts.CommandNameSendIdea, cmd.CommandId, cmd, contracts.ItemKindIdea, cmd.IdeaId,
		contracts.CheckSendIdea, func(st *step, it item) ([]string, error) { return nil, st.sendIdea(it.idea) })
}

func (s *step) sendIdea(idea *contracts.Idea) error {
	// A clear change has its note instead.
	clear := idea.Path != nil && *idea.Path == contracts.IdeaPathClearChange
	if !clear && strings.TrimSpace(text(idea.Problem)) == "" {
		return invalid("Describe the problem before sending it on.")
	}
	_, err := s.begin(item{kind: contracts.ItemKindIdea, idea: idea})
	return err
}

// DeleteDraft deletes what was written of an idea that was never sent, and its
// files. What stays is that there was one.
func (s *Service) DeleteDraft(ctx context.Context, person contracts.Person, id string) error {
	var contents []string
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		idea, err := store.Get[contracts.Idea](st, id)
		if err != nil {
			return err
		}
		if idea.State != contracts.IdeaStateDraft {
			return refuse(contracts.ErrorCodeWrongStep, "This idea was sent already. It can be declined or cancelled.")
		}
		kept, err := store.List[contracts.Attachment](st, store.Of{Kind: string(contracts.AttachedToIdea), ID: id})
		if err != nil {
			return err
		}
		for _, a := range kept {
			if a.Removed {
				continue
			}
			if a.Content != nil {
				contents = append(contents, *a.Content)
			}
			a.Name, a.Address, a.Removed = "", nil, true
			if err := st.save(&a); err != nil {
				return err
			}
		}
		idea.Title, idea.Problem, idea.WhoFor, idea.Goal, idea.Removed = "", nil, nil, nil, new(true)
		return st.save(&idea)
	})
	if err != nil {
		return err
	}
	for _, content := range contents {
		// If this fails, the next start does it.
		if err := s.files.Remove(content); err != nil {
			return err
		}
	}
	return nil
}

// Decline says that a new idea is not going ahead.
func (s *Service) Decline(ctx context.Context, person contracts.Person, cmd contracts.DeclineCommand) (contracts.CommandAnswer, error) {
	reason, err := said(cmd.Reason, 1000, "Say why this idea is not going ahead.")
	if err != nil {
		return contracts.CommandAnswer{}, err
	}
	return s.onItem(ctx, person, contracts.CommandNameDecline, cmd.CommandId, cmd, contracts.ItemKindIdea, cmd.IdeaId,
		contracts.CheckDecline, func(st *step, it item) ([]string, error) {
			cards, err := decisionsOf(st, it.kind, it.id())
			if err != nil {
				return nil, err
			}
			voided, err := st.engine().void(slices.DeleteFunc(cards, func(c contracts.Decision) bool { return !isOpen(c) }))
			if err != nil {
				return nil, err
			}
			return voided, st.decline(it, reason)
		})
}

func (s *step) decline(it item, reason string) error {
	it.setState(string(contracts.IdeaStateDeclined))
	return s.change(store.Change{Object: it.object(), Note: reason})
}

// Reopen makes a declined idea new again, and lets a cancelled one go on.
func (s *Service) Reopen(ctx context.Context, person contracts.Person, cmd contracts.ReopenCommand) (contracts.CommandAnswer, error) {
	return s.onItem(ctx, person, contracts.CommandNameReopen, cmd.CommandId, cmd, contracts.ItemKindIdea, cmd.IdeaId,
		contracts.CheckReopen, func(st *step, it item) ([]string, error) {
			// A declined one waits until somebody starts it.
			goesOn := it.idea.State == contracts.IdeaStateCancelled
			if err := st.engine().reopen(it); err != nil || !goesOn {
				return nil, err
			}
			return nil, st.engine().move(it.kind, it.id(), true)
		})
}

// Archive takes an idea out of the lists, or brings it back to where its work
// has come in the meantime.
func (s *Service) Archive(ctx context.Context, person contracts.Person, cmd contracts.ArchiveCommand) (contracts.CommandAnswer, error) {
	judge := func(w contracts.Work) (contracts.Effect, error) { return contracts.CheckArchive(w, cmd.Archived) }
	return s.onItem(ctx, person, contracts.CommandNameArchive, cmd.CommandId, cmd, contracts.ItemKindIdea, cmd.IdeaId, judge,
		func(st *step, it item) ([]string, error) {
			if cmd.Archived {
				it.setState(string(contracts.IdeaStateArchived))
				return nil, st.save(it.object())
			}
			if err := st.engine().reopen(it); err != nil {
				return nil, err
			}
			return nil, st.engine().move(it.kind, it.id(), false)
		})
}

// ending is the event with which an idea came into its state.
func (s *Service) ending(idea contracts.Idea) (contracts.Event, error) {
	history, err := s.Store.History(contracts.ObjectKindIdea, idea.Id)
	if err != nil {
		return contracts.Event{}, err
	}
	for _, event := range slices.Backward(history) {
		if text(event.After) == string(idea.State) {
			return event, nil
		}
	}
	return contracts.Event{}, nil
}

// declined tells people that their idea is not going ahead, unless they said it.
func (s *Service) declined(who access.Asker, about objects, since time.Time, add func(contracts.InboxNews) error) error {
	ideas, err := store.List[contracts.Idea](s.Store, store.Of{})
	if err != nil {
		return err
	}
	for _, idea := range ideas {
		if idea.State != contracts.IdeaStateDeclined || idea.OwnerId != who.Person.Id {
			continue
		}
		event, err := s.ending(idea)
		if err != nil {
			return err
		}
		by, err := s.declinedBy(idea, event)
		if err != nil {
			return err
		}
		if event.At.Before(since) || by == who.Person.Id {
			continue
		}
		news := contracts.InboxNews{
			Kind: contracts.InboxNewsKindDeclined, Item: about[contracts.ObjectKindIdea][idea.Id], At: event.At, Why: event.Note,
		}
		if person, err := store.Get[contracts.Person](s.Store, by); err == nil {
			news.By = &person.Name
		} else if !notFound(err) {
			return err
		}
		if err := add(news); err != nil {
			return err
		}
	}
	return nil
}

// declinedBy is who declined an idea, themselves or with their answer to the
// question whether it should start.
func (s *Service) declinedBy(idea contracts.Idea, event contracts.Event) (string, error) {
	if event.Actor.Kind == contracts.ActorKindPerson {
		return text(event.Actor.Id), nil
	}
	cards, err := decisionsOf(s.Store, contracts.ItemKindIdea, idea.Id)
	for _, card := range slices.Backward(cards) {
		if card.Kind == contracts.DecisionKindIdea && card.State == contracts.DecisionStateSentBack && len(card.Signatures) > 0 {
			return card.Signatures[len(card.Signatures)-1].PersonId, err
		}
	}
	return "", err
}

// IdeaProgress says how far the ideas are that a person sees, and how many are
// being prepared that they do not see yet.
func (s *Service) IdeaProgress(who access.Asker) (contracts.IdeasProgress, error) {
	found := contracts.IdeasProgress{Ideas: []contracts.IdeaProgress{}, Preparing: []contracts.IdeasInApp{}}
	st := &step{Tx: onlyReads{s.Store}, Service: s}
	ideas, err := store.List[contracts.Idea](s.Store, store.Of{})
	if err != nil {
		return found, err
	}
	atWork, err := working(s.Store, s.Now())
	if err != nil {
		return found, err
	}
	agents, preparing := map[string]int{}, map[string]int{}
	for _, w := range atWork {
		if w.run.ItemKind == contracts.ItemKindIdea {
			agents[w.run.ItemId]++
		}
	}
	for _, idea := range ideas {
		err := who.SeeIdea(idea)
		if access.Refused(err) {
			if beingPrepared(idea.State) {
				preparing[idea.AppId]++
			}
			continue
		}
		if notFound(err) {
			continue
		}
		if err != nil {
			return found, err
		}
		one, err := st.howFar(idea)
		if err != nil {
			return found, err
		}
		one.Working = agents[idea.Id]
		found.Ideas = append(found.Ideas, one)
	}
	for app, n := range preparing {
		found.Preparing = append(found.Preparing, contracts.IdeasInApp{AppId: app, Ideas: n})
	}
	slices.SortFunc(found.Preparing, func(a, b contracts.IdeasInApp) int { return cmp.Compare(a.AppId, b.AppId) })
	return found, nil
}

func beingPrepared(state contracts.IdeaState) bool {
	switch state {
	case contracts.IdeaStateDiscovery, contracts.IdeaStateRequirements, contracts.IdeaStateScreenMap,
		contracts.IdeaStateScreens, contracts.IdeaStateSplit:
		return true
	}
	return false
}

// howFar counts the gates of an idea that wait for a person, and their yeses.
func (s *step) howFar(idea contracts.Idea) (contracts.IdeaProgress, error) {
	one := contracts.IdeaProgress{IdeaId: idea.Id}
	switch idea.State {
	case contracts.IdeaStateDraft, contracts.IdeaStateNew:
		return one, nil
	case contracts.IdeaStateDeclined, contracts.IdeaStateCancelled:
		event, err := s.ending(idea)
		one.Why = event.Note
		return one, err
	}
	it := item{kind: contracts.ItemKindIdea, idea: &idea}
	runs, err := runsOf(s, it.kind, idea.Id)
	if err != nil {
		return one, err
	}
	_, strategy, err := s.strategyFor(it, runs, contracts.StageKeyDiscovery)
	if err != nil {
		return one, err
	}
	until := contracts.IdeaUntil("")
	if idea.Until != nil {
		until = *idea.Until
	}
	for stage, gate := range gateAfter {
		on := ideaStageOn(idea, strategy, stage)
		// Before it is known whether a screen changes, its gate counts.
		if gate == contracts.GateKeyLook && idea.ScreensChange == nil {
			on = strategy.Stages.Ux != contracts.StageDepthOff
		}
		if !on || !waitsAt(strategy, gate) || slices.Contains(beyond[until], stage) {
			continue
		}
		one.Gates++
		if run, ok := latestRun(runs, stage); ok && run.State == contracts.StageRunStateDone && !run.SentBack {
			one.Yeses++
		}
	}
	return one, nil
}
