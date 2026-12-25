package work

import (
	"context"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// mayChangeRules lets the Owner, an Admin and somebody working alone through.
func (s *step) mayChangeRules() error {
	if slices.Contains(s.person.Roles, contracts.RoleOwner) || slices.Contains(s.person.Roles, contracts.RoleAdmin) {
		return nil
	}
	people, err := store.List[contracts.Person](s, store.Of{})
	if err != nil {
		return err
	}
	people = slices.DeleteFunc(people, func(p contracts.Person) bool { return p.Status != contracts.PersonStatusActive })
	if len(people) == 1 {
		return nil
	}
	return refuse(contracts.ErrorCodeNotAllowed, "Only the Owner or an Admin can change who decides.")
}

// ChangeDecisionRule sets who takes a kind of decision in an app. Its open cards
// follow at once.
func (s *Service) ChangeDecisionRule(ctx context.Context, person contracts.Person, appID string, kind contracts.DecisionKind,
	change contracts.DecisionRuleChange) (app contracts.App, err error) {
	if !kind.Valid() {
		return app, invalid("This is not a kind of decision.")
	}
	if len(change.Roles) == 0 {
		return app, invalid("A decision keeps at least one role.")
	}
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if err := st.mayChangeRules(); err != nil {
			return err
		}
		if app, err = store.Get[contracts.App](st, appID); err != nil {
			return err
		}
		if err := checkRevision(change.Revision, app.Revision, change, app); err != nil {
			return err
		}
		rules := map[string]contracts.RoleRule{}
		if app.DecisionRules != nil {
			rules = *app.DecisionRules
		}
		rules[string(kind)] = contracts.RoleRule{Roles: change.Roles, Rule: change.Rule}
		app.DecisionRules = &rules
		if err := st.save(&app); err != nil {
			return err
		}
		cards, err := store.List[contracts.Decision](st, store.Of{})
		if err != nil {
			return err
		}
		for _, card := range cards {
			if card.Kind != kind || !isOpen(card) || text(card.AppId) != appID {
				continue
			}
			card.MayDecide, card.Rule = change.Roles, change.Rule
			// What was signed may already be all that is needed now. The answer
			// is missing when the one who gave it took it back.
			if complete(card) && card.Answer != nil {
				card.State = contracts.DecisionStateDone
				if err := st.countDown(&card); err != nil {
					return err
				}
			}
			if err := st.save(&card); err != nil {
				return err
			}
		}
		return nil
	})
	return app, err
}

func complete(card contracts.Decision) bool {
	signed := func(role contracts.Role) bool {
		return slices.ContainsFunc(card.Signatures, func(g contracts.Signature) bool { return g.Role == role })
	}
	if card.Rule == contracts.DecisionRuleOneIsEnough {
		return slices.ContainsFunc(card.MayDecide, signed)
	}
	return !slices.ContainsFunc(card.MayDecide, func(r contracts.Role) bool { return !signed(r) })
}
