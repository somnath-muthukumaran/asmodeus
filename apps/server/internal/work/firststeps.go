package work

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// FirstSteps says what a person has done of their first steps. It tells only
// that something is there, never what.
func (s *Service) FirstSteps(who access.Asker) (contracts.FirstSteps, error) {
	r := s.Store
	now := contracts.FirstSteps{Tools: []string{}, Joined: !slices.Contains(who.Person.Roles, contracts.RoleOwner)}
	if who.Person.Tools != nil {
		for _, tool := range *who.Person.Tools {
			if tool.Ready && !slices.Contains(now.Tools, tool.Tool) {
				now.Tools = append(now.Tools, tool.Tool)
			}
		}
	}
	people, err := store.List[contracts.Person](r, store.Of{})
	if err != nil {
		return now, err
	}
	for _, p := range people {
		if p.Id != who.Person.Id && p.Status != contracts.PersonStatusDeactivated {
			now.Others++
		}
	}
	ideas, err := store.List[contracts.Idea](r, store.Of{})
	if err != nil {
		return now, err
	}
	now.Begun = slices.ContainsFunc(ideas, func(i contracts.Idea) bool { return i.State != contracts.IdeaStateDraft })
	if !now.Begun {
		apps, err := store.List[contracts.App](r, store.Of{})
		if err != nil {
			return now, err
		}
		tickets, err := store.List[contracts.Ticket](r, store.Of{})
		if err != nil {
			return now, err
		}
		// The base of a new product is not what somebody asked for.
		now.Begun = slices.ContainsFunc(tickets, func(t contracts.Ticket) bool {
			return !slices.ContainsFunc(apps, func(app contracts.App) bool { return isBase(app, t.Id) })
		})
	}
	decisions, err := store.List[contracts.Decision](r, store.Of{})
	if err != nil {
		return now, err
	}
	for _, d := range decisions {
		if (d.Kind == contracts.DecisionKindWhat || d.Kind == contracts.DecisionKindAccept) && text(d.Answer) == "yes" {
			now.Approved = true
		}
		if slices.ContainsFunc(d.Signatures, func(one contracts.Signature) bool { return one.PersonId == who.Person.Id }) {
			now.Decided = true
		}
	}
	return now, nil
}
