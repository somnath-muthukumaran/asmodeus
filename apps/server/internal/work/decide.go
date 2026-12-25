package work

import (
	"context"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// judge checks an answer to a card on behalf of the person of the step.
func (s *step) judge(card contracts.Decision, seen contracts.Seen, note string) (contracts.Decided, error) {
	var none contracts.Decided
	people, err := store.List[contracts.Person](s, store.Of{})
	if err != nil {
		return none, err
	}
	var documents []contracts.Document
	for _, v := range card.Versions {
		document, err := store.Get[contracts.Document](s, v.DocumentId)
		if notFound(err) {
			// A screen is no document.
			continue
		}
		if err != nil {
			return none, err
		}
		documents = append(documents, document)
	}
	var tickets []contracts.Ticket
	if card.ItemKind == contracts.ObjectKindTicket {
		ticket, err := store.Get[contracts.Ticket](s, card.ItemId)
		if err != nil {
			return none, err
		}
		tickets = append(tickets, ticket)
	}
	return contracts.CheckDecide(card, seen, note, s.person, people, contracts.Authors(documents, tickets))
}

func (s *step) sign(card *contracts.Decision, signatures []contracts.Signature) {
	for _, signature := range signatures {
		signature.At = s.Now().UTC()
		card.Signatures = append(card.Signatures, signature)
	}
}

func cardAnswer(effect contracts.Effect, card contracts.Decision) contracts.CommandAnswer {
	return contracts.CommandAnswer{
		Effect: effect, Object: contracts.ObjectKindDecision, Id: card.Id, Revision: card.Revision, Decision: &card,
	}
}

// Decide signs a card.
func (s *Service) Decide(ctx context.Context, person contracts.Person, cmd contracts.DecideCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameDecide, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		card, err := store.Get[contracts.Decision](st, cmd.DecisionId)
		if err != nil {
			return none, err
		}
		note := ""
		if cmd.Note != nil {
			note = *cmd.Note
		}
		decided, err := st.judge(card, contracts.Seen{Versions: cmd.Versions, Commits: cmd.Commits}, note)
		if err != nil || decided.Effect != contracts.EffectDone {
			return cardAnswer(decided.Effect, card), err
		}
		st.sign(&card, decided.Signatures)
		card.State = contracts.DecisionStateSignedByOne
		if decided.Complete {
			card.State, card.Answer = contracts.DecisionStateDone, &cmd.Answer
		}
		if err := st.change(store.Change{Object: &card, Note: note}); err != nil {
			return none, err
		}
		return cardAnswer(contracts.EffectDone, card), nil
	})
}

// SendBack sends the work of a card back.
func (s *Service) SendBack(ctx context.Context, person contracts.Person, cmd contracts.SendBackCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameSendBack, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		card, err := store.Get[contracts.Decision](st, cmd.DecisionId)
		if err != nil {
			return none, err
		}
		decided, err := st.judge(card, contracts.Seen{Versions: cmd.Versions, Commits: cmd.Commits}, cmd.Note)
		if err != nil || decided.Effect != contracts.EffectDone {
			return cardAnswer(decided.Effect, card), err
		}
		related, err := st.related(card)
		if err != nil {
			return none, err
		}
		st.sign(&card, decided.Signatures[:1])
		card.State = contracts.DecisionStateSentBack
		if err := st.change(store.Change{Object: &card, Note: cmd.Note}); err != nil {
			return none, err
		}
		voided, err := st.void(contracts.VoidedBySendBack(related, card))
		if err != nil {
			return none, err
		}
		answer := cardAnswer(contracts.EffectDone, card)
		answer.VoidedDecisionIds = voided
		return answer, nil
	})
}

// related lists the cards of the idea of a card and of its tickets.
func (s *step) related(card contracts.Decision) ([]contracts.Decision, error) {
	ideaID := ""
	switch card.ItemKind {
	case contracts.ObjectKindIdea:
		ideaID = card.ItemId
	case contracts.ObjectKindTicket:
		ticket, err := store.Get[contracts.Ticket](s, card.ItemId)
		if err != nil {
			return nil, err
		}
		if ticket.IdeaId != nil {
			ideaID = *ticket.IdeaId
		}
	}
	if ideaID == "" {
		return store.List[contracts.Decision](s, store.Of{Kind: string(card.ItemKind), ID: card.ItemId})
	}
	all, err := decisionsOf(s, contracts.ItemKindIdea, ideaID)
	if err != nil {
		return nil, err
	}
	tickets, err := ticketsOf(s, ideaID)
	if err != nil {
		return nil, err
	}
	for _, ticket := range tickets {
		cards, err := decisionsOf(s, contracts.ItemKindTicket, ticket.Id)
		if err != nil {
			return nil, err
		}
		all = slices.Concat(all, cards)
	}
	return all, nil
}

func (s *step) void(cards []contracts.Decision) ([]string, error) {
	ids := []string{}
	for _, card := range cards {
		card.State = contracts.DecisionStateVoid
		if err := s.save(&card); err != nil {
			return nil, err
		}
		ids = append(ids, card.Id)
	}
	return ids, nil
}

// TakeBack takes back a decision or a merged ticket.
func (s *Service) TakeBack(ctx context.Context, person contracts.Person, cmd contracts.TakeBackCommand) (contracts.CommandAnswer, error) {
	if (cmd.DecisionId == nil) == (cmd.TicketId == nil) {
		return contracts.CommandAnswer{}, invalid("Name either a decision or a ticket.")
	}
	reason := ""
	if cmd.Reason != nil {
		reason = *cmd.Reason
	}
	return s.run(ctx, person, contracts.CommandNameTakeBack, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		if cmd.DecisionId != nil {
			return st.takeBackDecision(*cmd.DecisionId, reason)
		}
		return st.takeBackTicket(*cmd.TicketId, reason)
	})
}

func (s *step) takeBackDecision(id, reason string) (contracts.CommandAnswer, error) {
	var none contracts.CommandAnswer
	card, err := store.Get[contracts.Decision](s, id)
	if err != nil {
		return none, err
	}
	effect, err := contracts.CheckTakeBackDecision(card, s.person.Id, s.Now())
	if err != nil || effect != contracts.EffectDone {
		return cardAnswer(effect, card), err
	}
	card.State = contracts.DecisionStateTakenBack
	if err := s.change(store.Change{Object: &card, Note: reason}); err != nil {
		return none, err
	}
	card.State, card.Signatures, card.Answer = contracts.DecisionStateWaiting, []contracts.Signature{}, nil
	if err := s.save(&card); err != nil {
		return none, err
	}
	return cardAnswer(effect, card), nil
}

func (s *step) takeBackTicket(id, reason string) (contracts.CommandAnswer, error) {
	var none contracts.CommandAnswer
	it, err := load(s, contracts.ItemKindTicket, id)
	if err != nil {
		return none, err
	}
	w, err := workOf(s, it)
	if err != nil {
		return none, err
	}
	effect, err := contracts.CheckTakeBackTicket(w)
	if err != nil {
		return none, err
	}
	if effect == contracts.EffectDone {
		runs, err := runsOf(s, it.kind, id)
		if err != nil {
			return none, err
		}
		key, strategy, err := s.strategyOf(it.ticket.AppId)
		if err != nil {
			return none, err
		}
		run, ok := latestRun(runs, contracts.StageKeyRelease)
		if ok {
			key, strategy = run.StrategyKey, run.Strategy
		}
		if err := s.newRun(it, contracts.StageKeyRelease, run.Attempt+1, key, strategy); err != nil {
			return none, err
		}
		state, err := stateNow(s, it)
		if err != nil {
			return none, err
		}
		it.setState(state)
		if err := s.change(store.Change{Object: it.ticket, Note: reason}); err != nil {
			return none, err
		}
	}
	return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKindTicket, Id: id, Revision: it.revision()}, nil
}
