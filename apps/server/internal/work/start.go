package work

import (
	"context"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Start starts an idea or a ticket, or goes on with it.
func (s *Service) Start(ctx context.Context, person contracts.Person, cmd contracts.StartCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameStart, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		it, err := load(st, cmd.ItemKind, cmd.ItemId)
		if err != nil {
			return none, err
		}
		w, err := workOf(st, it)
		if err != nil {
			return none, err
		}
		var until contracts.IdeaUntil
		if cmd.Until != nil {
			until = *cmd.Until
		}
		effect, err := contracts.CheckStart(w, until)
		if err != nil {
			return none, err
		}
		if effect == contracts.EffectDone {
			if it.ticket != nil {
				if err := st.cannotOpen(*it.ticket, person); err != nil {
					return none, err
				}
			}
			// Somebody who may start it did not wait for the card.
			cards, err := decisionsOf(st, it.kind, it.id())
			if err != nil {
				return none, err
			}
			if _, err := st.engine().void(slices.DeleteFunc(cards, func(c contracts.Decision) bool {
				return !isOpen(c) || c.Kind != contracts.DecisionKindBug && c.Kind != contracts.DecisionKindIdea
			})); err != nil {
				return none, err
			}
			if it.kind == contracts.ItemKindIdea {
				changed := text((*string)(it.idea.Until)) != text((*string)(cmd.Until))
				it.idea.Until = cmd.Until
				if changed {
					if err := st.save(it.idea); err != nil {
						return none, err
					}
				}
			}
			if err := st.engine().reopen(it); err != nil {
				return none, err
			}
			if err := st.engine().move(it.kind, it.id(), true); err != nil {
				return none, err
			}
			if it, err = load(st, it.kind, it.id()); err != nil {
				return none, err
			}
		}
		return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKind(it.kind), Id: it.id(), Revision: it.revision()}, nil
	})
}
