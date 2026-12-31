package work

import (
	"cmp"
	"context"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// judge checks an answer to a card on behalf of the person of the step.
func (s *step) judge(card contracts.Decision, seen contracts.Seen, note string) (contracts.Decided, error) {
	var none contracts.Decided
	people, err := s.teamNow(s)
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
			screen, err := store.Get[contracts.Screen](r, v.DocumentId)
			if err == nil {
				// Who drew a screen by hand is an author like that of a text.
				documents = append(documents, contracts.Document{AuthorId: screen.AuthorId})
			} else if !notFound(err) {
				return nil, err
			}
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

// eachAnswer puts the lines of an answer beside the questions of a card.
func eachAnswer(card contracts.Decision, answer string) (all []contracts.AnsweredQuestion, whole bool) {
	if card.Questions == nil {
		return []contracts.AnsweredQuestion{{Question: card.Question, Answer: answer}}, true
	}
	lines := strings.Split(answer, "\n")
	if len(lines) != len(*card.Questions) {
		return nil, false
	}
	for i, q := range *card.Questions {
		if strings.TrimSpace(lines[i]) == "" {
			return nil, false
		}
		all = append(all, contracts.AnsweredQuestion{Question: q.Text, Answer: lines[i]})
	}
	return all, true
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
		if _, whole := eachAnswer(card, cmd.Answer); !whole {
			return none, invalid("Answer each question.")
		}
		starts := card.Kind == contracts.DecisionKindAccept || card.Kind == contracts.DecisionKindBug || card.Kind == contracts.DecisionKindPlanPrice
		if starts && card.ItemKind == contracts.ObjectKindTicket {
			ticket, err := store.Get[contracts.Ticket](st, card.ItemId)
			if err == nil {
				err = st.cannotOpen(ticket, person)
			}
			if err != nil {
				return none, err
			}
		}
		if card.NotReadyBecause != nil && strings.TrimSpace(note) == "" {
			return none, invalid("This is not ready. A yes needs a note that says why it is right.")
		}
		if err := st.checkCovered(card); err != nil {
			return none, err
		}
		if err := st.setPrice(&card, cmd); err != nil {
			return none, err
		}
		st.signCard(&card, decided.Signatures)
		card.State, card.Answer = contracts.DecisionStateSignedByOne, &cmd.Answer
		if decided.Complete {
			card.State = contracts.DecisionStateDone
			if err := st.countDown(&card); err != nil {
				return none, err
			}
		}
		if err := st.change(store.Change{Object: &card, Note: note, StandingInFor: text(decided.Signatures[0].StandingInFor)}); err != nil {
			return none, err
		}
		return cardAnswer(contracts.EffectDone, card), nil
	})
}

// setPrice keeps the limit and the tickets to try that come with an answer.
// Everybody who signs a card signs the same price.
func (s *step) setPrice(card *contracts.Decision, cmd contracts.DecideCommand) error {
	if cmd.Limit == nil && cmd.Tries == nil {
		return nil
	}
	price := card.Kind == contracts.DecisionKindPlanPrice
	if cmd.Tries != nil && (!price || card.ItemKind != contracts.ObjectKindIdea || !cmd.Tries.Valid()) {
		return invalid("Which tickets a person tries is chosen with the price of an idea.")
	}
	if cmd.Limit != nil {
		if !price && card.Kind != contracts.DecisionKindBudget {
			return invalid("This card has no limit.")
		}
		who, err := s.asker()
		if err != nil {
			return err
		}
		if err := who.Need(contracts.FeatureCosts, contracts.LevelView, false); err != nil {
			return err
		}
		if *cmd.Limit <= 0 || card.Money != nil && *cmd.Limit <= card.Money.Limit {
			return invalid("The new limit is too low.")
		}
	}
	if price {
		it, err := load(s, contracts.ItemKind(card.ItemKind), card.ItemId)
		if err != nil {
			return err
		}
		limit, tries := card.Limit, card.Tries
		if it.idea != nil {
			limit, tries = cmp.Or(limit, it.idea.Limit), cmp.Or(tries, it.idea.Tries)
		} else if it.ticket != nil {
			limit = cmp.Or(limit, it.ticket.Limit)
		}
		if len(card.Signatures) > 0 && (differs(cmd.Limit, limit) || differs(cmd.Tries, tries)) {
			return refuse(contracts.ErrorCodeWrongStep, "Somebody has signed this price already. Ask for changes instead.")
		}
	}
	card.Limit, card.Tries = cmp.Or(cmd.Limit, card.Limit), cmp.Or(cmd.Tries, card.Tries)
	return nil
}

func differs[T comparable](wanted, now *T) bool {
	return wanted != nil && (now == nil || *wanted != *now)
}

// sendBackTo checks the stage a card is sent back to.
func (s *step) sendBackTo(card contracts.Decision, stage *contracts.StageKey) (*string, error) {
	switch card.Kind {
	case contracts.DecisionKindQuestions:
		return nil, refuse(contracts.ErrorCodeWrongStep, "A question is answered, not sent back.")
	case contracts.DecisionKindStuck, contracts.DecisionKindConflict:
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
	// A card that no engine work led to has no stages to choose from.
	if len(runs) > 0 && (!slices.Contains(stages, target) || !mayGoBackTo(runs, target)) {
		return nil, refuse(contracts.ErrorCodeWrongStep, "Work cannot be sent back to that stage from here.")
	}
	answer := string(target)
	return &answer, nil
}

// setWhy keeps whether something was missed or is wished for. A new wish is built
// from the start of the code: its tests first, when somebody else writes them.
func (s *step) setWhy(card *contracts.Decision, cmd *contracts.SendBackCommand) error {
	if card.Kind != contracts.DecisionKindAccept || card.ItemKind != contracts.ObjectKindTicket {
		if cmd.Why != nil {
			return invalid("Only the result of a ticket is missing something, or gets a new wish.")
		}
		return nil
	}
	why := contracts.SentBackWhyMissed
	if cmd.Why != nil {
		why = *cmd.Why
	}
	if !why.Valid() {
		return invalid("Say if something was missed or if it is a new wish.")
	}
	card.SentBackWhy = &why
	if why != contracts.SentBackWhyNewWish {
		return nil
	}
	it, err := load(s, contracts.ItemKindTicket, card.ItemId)
	if err != nil {
		return err
	}
	if beyondTests(*it.ticket) {
		return refuse(contracts.ErrorCodeWrongStep, "This ticket is in main. A new wish needs a new ticket.")
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	stage := contracts.StageKeyBuild
	if mayGoBackTo(runs, contracts.StageKeyTests) {
		stage = contracts.StageKeyTests
	}
	cmd.Stage = &stage
	return nil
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
		if err := st.setWhy(&card, &cmd); err != nil {
			return none, err
		}
		if card.Answer, err = st.sendBackTo(card, cmd.Stage); err != nil {
			return none, err
		}
		st.signCard(&card, decided.Signatures[:1])
		card.State = contracts.DecisionStateSentBack
		if err := st.countDown(&card); err != nil {
			return none, err
		}
		if err := st.change(store.Change{Object: &card, Note: cmd.Note, StandingInFor: text(decided.Signatures[0].StandingInFor)}); err != nil {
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

// TakeBack takes back a decision, a merged ticket, a check by hand or a remark.
func (s *Service) TakeBack(ctx context.Context, person contracts.Person, cmd contracts.TakeBackCommand) (contracts.CommandAnswer, error) {
	named := 0
	for _, id := range []*string{cmd.DecisionId, cmd.TicketId, cmd.CheckId, cmd.RemarkId} {
		if id != nil {
			named++
		}
	}
	if named != 1 {
		return contracts.CommandAnswer{}, invalid("Name either a decision, a ticket, a check or a remark.")
	}
	reason := text(cmd.Reason)
	return s.run(ctx, person, contracts.CommandNameTakeBack, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		if cmd.DecisionId != nil {
			return st.takeBackDecision(*cmd.DecisionId, reason)
		}
		if cmd.CheckId != nil {
			return st.takeBackCheck(*cmd.CheckId, reason)
		}
		if cmd.RemarkId != nil {
			return st.takeBackRemark(*cmd.RemarkId)
		}
		return st.takeBackTicket(*cmd.TicketId, reason)
	})
}

// PassOn lets a card wait for somebody else who may decide it.
func (s *Service) PassOn(ctx context.Context, person contracts.Person, cmd contracts.PassOnCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNamePassOn, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		return st.handleCard(cmd.DecisionId, func(card *contracts.Decision, people []contracts.Person, authors []string) error {
			passed, err := contracts.CheckPassOn(*card, person, cmd.PersonId, people, authors, st.Now().UTC())
			card.PassedOn = &passed
			return err
		})
	})
}

// Remind reminds a person of a card at a time.
func (s *Service) Remind(ctx context.Context, person contracts.Person, cmd contracts.RemindCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameRemind, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		return st.handleCard(cmd.DecisionId, func(card *contracts.Decision, people []contracts.Person, authors []string) error {
			if err := contracts.CheckRemind(*card, person, cmd.At, people, authors, st.Now()); err != nil {
				return err
			}
			reminders := []contracts.CardReminder{}
			if card.Reminders != nil {
				reminders = slices.DeleteFunc(*card.Reminders, func(r contracts.CardReminder) bool { return r.PersonId == person.Id })
			}
			reminders = append(reminders, contracts.CardReminder{PersonId: person.Id, At: cmd.At.UTC()})
			card.Reminders = &reminders
			return st.AddTimer(store.Timer{Kind: timerRemindMe, ID: card.Id + "/" + person.Id, Due: cmd.At})
		})
	})
}

// handleCard changes who has a card, not what is decided.
func (s *step) handleCard(id string, change func(*contracts.Decision, []contracts.Person, []string) error) (contracts.CommandAnswer, error) {
	var none contracts.CommandAnswer
	card, err := store.Get[contracts.Decision](s, id)
	if err != nil {
		return none, err
	}
	people, err := s.teamNow(s)
	if err != nil {
		return none, err
	}
	authors, err := authorsOf(s, card)
	if err != nil {
		return none, err
	}
	if err := change(&card, people, authors); err != nil {
		return none, err
	}
	err = s.save(&card)
	return cardAnswer(contracts.EffectDone, card), err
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
	card.State, card.Answer, card.EffectiveAt, card.SentBackWhy = contracts.DecisionStateWaiting, nil, nil, nil
	card.Signatures = slices.DeleteFunc(card.Signatures, func(g contracts.Signature) bool { return g.PersonId == s.person.Id })
	if err := s.save(&card); err != nil {
		return none, err
	}
	if len(card.Signatures) == 0 && (card.Limit != nil || card.Tries != nil) {
		card.Limit, card.Tries = nil, nil
		if err := s.save(&card); err != nil {
			return none, err
		}
	}
	if len(card.Signatures) > 0 {
		card.State = contracts.DecisionStateSignedByOne
		if err := s.save(&card); err != nil {
			return none, err
		}
	}
	if err := s.RemoveTimer(timerEffect, card.Id); err != nil {
		return none, err
	}
	// What the card is about may have changed while the answer counted.
	switch card.Kind {
	case contracts.DecisionKindRelease:
		err = s.settleRelease(card.ItemId, false)
	case contracts.DecisionKindStale, contracts.DecisionKindStuck:
		err = s.advance(contracts.ItemKind(card.ItemKind), card.ItemId)
	default:
		return cardAnswer(effect, card), nil
	}
	if err == nil {
		card, err = store.Get[contracts.Decision](s, id)
	}
	return cardAnswer(effect, card), err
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
		if it.ticket.ReleaseId != nil {
			if _, err := s.openRelease(*it.ticket.ReleaseId); err != nil {
				return none, err
			}
		}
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
