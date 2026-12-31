package work

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// asker says what the person of this step may do.
func (s *step) asker() (access.Asker, error) { return access.Of(s, s.person, s.defaults.Access) }

func (s *step) mayChangeRules() error {
	who, err := s.asker()
	if err != nil {
		return err
	}
	return who.Need(contracts.FeaturePeople, contracts.LevelEdit, false)
}

const ownColumn = "Only the Owner changes the column of your own role."

// ChangeAccess sets what roles may do with features, all of it or nothing. It
// works at once: every request reads the table again, and open windows hear of
// the change.
func (s *Service) ChangeAccess(ctx context.Context, person contracts.Person, all []contracts.AccessChange) (now contracts.AccessTable, err error) {
	if len(all) == 0 {
		return nil, invalid("Nothing is changed.")
	}
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		who, err := st.asker()
		if err != nil {
			return err
		}
		if err := who.Need(contracts.FeaturePeople, contracts.LevelEdit, false); err != nil {
			return err
		}
		org, found, err := organisation(st)
		if err != nil {
			return err
		}
		if !found {
			return refuse(contracts.ErrorCodeNotFound, "There is no organisation yet.")
		}
		var before, after []string
		var changes contracts.AccessTable
		for _, change := range all {
			if !who.Everything() && slices.Contains(person.Roles, change.Role) {
				return refuse(contracts.ErrorCodeNotAllowed, ownColumn)
			}
			row := func(level contracts.Level) string {
				return fmt.Sprintf("%s for %s: %s", change.Feature, change.Role, level)
			}
			before = append(before, row(who.Rules.OfRole(change.Role, change.Feature)))
			after = append(after, row(change.Level))
			var ok bool
			if changes, ok = who.Rules.Change(st.defaults.Access, change.Feature, change.Role, change.Level); !ok {
				return invalid("This level does not exist for this feature and role.")
			}
		}
		org.Access, now = &changes, who.Rules.Table()
		return st.change(store.Change{Object: &org, Before: strings.Join(before, ", "), After: strings.Join(after, ", ")})
	})
	return now, err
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
		who, err := st.asker()
		if err != nil {
			return err
		}
		before, err := st.ruleFor(app.Id, kind)
		if err != nil {
			return err
		}
		for _, role := range person.Roles {
			if !who.Everything() && slices.Contains(before.Roles, role) != slices.Contains(change.Roles, role) {
				return refuse(contracts.ErrorCodeNotAllowed, ownColumn)
			}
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
