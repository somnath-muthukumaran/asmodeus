package work

import (
	"context"
	"slices"
	"strings"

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
	authors, err := authorsOf(s, card)
	if err != nil {
		return none, err
	}
	return contracts.CheckDecide(card, seen, note, s.person, people, authors)
}

// authorsOf lists who changed by hand what a card is about.
func authorsOf(r store.Reader, card contracts.Decision) ([]string, error) {
	var documents []contracts.Document
	for _, v := range card.Versions {
		document, err := store.Get[contracts.Document](r, v.DocumentId)
		if notFound(err) {
			// A screen is no document.
			continue
		}
		if err != nil {
			return nil, err
		}
		documents = append(documents, document)
	}
	var tickets []contracts.Ticket
	if card.ItemKind == contracts.ObjectKindTicket {
		ticket, err := store.Get[contracts.Ticket](r, card.ItemId)
		if err != nil {
			return nil, err
		}
		tickets = append(tickets, ticket)
	}
	return contracts.Authors(documents, tickets), nil
}

func (s *step) signCard(card *contracts.Decision, signatures []contracts.Signature) {
	for _, signature := range signatures {
		signature.At = s.Now().UTC()
		card.Signatures = append(card.Signatures, signature)
	}
}

// countDown lets the answer take effect after the time to take it back.
func (s *step) countDown(card *contracts.Decision) error {
	at := s.Now().UTC().Add(contracts.TakeBackFor)
	card.EffectiveAt = &at
	return s.AddTimer(store.Timer{Kind: timerEffect, ID: card.Id, Due: at})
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
		note := text(cmd.Note)
		decided, err := st.judge(card, contracts.Seen{Versions: cmd.Versions, Commits: cmd.Commits}, note)
		if err != nil || decided.Effect != contracts.EffectDone {
			return cardAnswer(decided.Effect, card), err
		}
		if card.Options != nil && !slices.ContainsFunc(*card.Options, func(o contracts.DecisionOption) bool { return o.Key == cmd.Answer }) {
			return none, invalid("Choose one of the answers on the card.")
		}
		if card.NotReadyBecause != nil && strings.TrimSpace(note) == "" {
			return none, invalid("This is not ready. A yes needs a note that says why it is right.")
		}
		st.signCard(&card, decided.Signatures)
		card.State, card.Answer = contracts.DecisionStateSignedByOne, &cmd.Answer
		if decided.Complete {
			card.State = contracts.DecisionStateDone
			if err := st.countDown(&card); err != nil {
				return none, err
			}
		}
		if err := st.change(store.Change{Object: &card, Note: note}); err != nil {
			return none, err
		}
		return cardAnswer(contracts.EffectDone, card), nil
	})
}

// sendBackTo checks the stage a card is sent back to.
func (s *step) sendBackTo(card contracts.Decision, stage *contracts.StageKey) (*string, error) {
	switch card.Kind {
	case contracts.DecisionKindQuestions:
		return nil, refuse(contracts.ErrorCodeWrongStep, "A question is answered, not sent back.")
	case contracts.DecisionKindStuck:
		return nil, refuse(contracts.ErrorCodeWrongStep, "Choose one of the answers on the card.")
	}
	stages, gate := gateStages[card.Kind]
	if !gate {
		return nil, nil
	}
	runs, err := runsOf(s, contracts.ItemKind(card.ItemKind), card.ItemId)
	if err != nil {
		return nil, err
	}
	target := stages[len(stages)-1]
	if stage != nil {
		target = *stage
	}
	run, ran := latestRun(runs, target)
	// A card that no engine work led to has no stages to choose from.
	if len(runs) > 0 && (!slices.Contains(stages, target) || !ran || run.State == contracts.StageRunStateSkipped) {
		return nil, refuse(contracts.ErrorCodeWrongStep, "Work cannot be sent back to that stage from here.")
	}
	answer := string(target)
	return &answer, nil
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
		if card.Answer, err = st.sendBackTo(card, cmd.Stage); err != nil {
			return none, err
		}
		st.signCard(&card, decided.Signatures[:1])
		card.State = contracts.DecisionStateSentBack
		if err := st.countDown(&card); err != nil {
			return none, err
		}
		if err := st.change(store.Change{Object: &card, Note: cmd.Note}); err != nil {
			return none, err
		}
		return cardAnswer(contracts.EffectDone, card), nil
	})
}

// StartNow lets a decision take effect without waiting.
func (s *Service) StartNow(ctx context.Context, person contracts.Person, cmd contracts.StartNowCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameStartNow, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		card, err := store.Get[contracts.Decision](st, cmd.DecisionId)
		if err != nil {
			return none, err
		}
		effect, err := contracts.CheckStartNow(card, person.Id, st.Now())
		if err != nil {
			return none, err
		}
		waits, err := pending(st, card)
		if err != nil || !waits || effect != contracts.EffectDone {
			return cardAnswer(contracts.EffectNothing, card), err
		}
		if err := st.RemoveTimer(timerEffect, card.Id); err != nil {
			return none, err
		}
		if err := st.engine().apply(card); err != nil {
			return none, err
		}
		if card, err = store.Get[contracts.Decision](st, card.Id); err != nil {
			return none, err
		}
		return cardAnswer(effect, card), nil
	})
}

// TakeBack takes back a decision or a merged ticket.
func (s *Service) TakeBack(ctx context.Context, person contracts.Person, cmd contracts.TakeBackCommand) (contracts.CommandAnswer, error) {
	if (cmd.DecisionId == nil) == (cmd.TicketId == nil) {
		return contracts.CommandAnswer{}, invalid("Name either a decision or a ticket.")
	}
	reason := text(cmd.Reason)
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
	// The card is open again, with what others had signed.
	card.State, card.Answer, card.EffectiveAt = contracts.DecisionStateWaiting, nil, nil
	card.Signatures = slices.DeleteFunc(card.Signatures, func(g contracts.Signature) bool { return g.PersonId == s.person.Id })
	if err := s.save(&card); err != nil {
		return none, err
	}
	if len(card.Signatures) > 0 {
		card.State = contracts.DecisionStateSignedByOne
		if err := s.save(&card); err != nil {
			return none, err
		}
	}
	return cardAnswer(effect, card), s.RemoveTimer(timerEffect, card.Id)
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
		if err := s.change(store.Change{Object: it.ticket, Note: reason}); err != nil {
			return none, err
		}
		if err := s.engine().beginTakeBack(it); err != nil {
			return none, err
		}
		if err := s.advance(it.kind, id); err != nil {
			return none, err
		}
		if it, err = load(s, it.kind, id); err != nil {
			return none, err
		}
	}
	return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKindTicket, Id: id, Revision: it.revision()}, nil
}
