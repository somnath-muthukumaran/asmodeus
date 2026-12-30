package work

import (
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// SinceLastVisit says what was done since a time, and what it cost. In a team it
// is about the items of the person, like the news in their inbox.
func (s *Service) SinceLastVisit(who access.Asker, from time.Time) (contracts.SinceLastVisit, error) {
	var since contracts.SinceLastVisit
	r := s.Store
	mine := map[string]bool{}
	count := func(kind contracts.ObjectKind, id, owner string, state string, there bool) error {
		if !who.Alone && owner != who.Person.Id {
			return nil
		}
		mine[id] = true
		if !there {
			return nil
		}
		at, err := s.reached(kind, id, state)
		if err == nil && !at.IsZero() && !at.Before(from) {
			since.Done++
		}
		return err
	}
	tickets, err := store.List[contracts.Ticket](r, store.Of{})
	if err != nil {
		return since, err
	}
	for _, t := range tickets {
		in := t.State == contracts.TicketStateReadyToRelease || t.State == contracts.TicketStateReleased
		if err := count(contracts.ObjectKindTicket, t.Id, t.OwnerId, string(contracts.TicketStateReadyToRelease), in); err != nil {
			return since, err
		}
	}
	ideas, err := store.List[contracts.Idea](r, store.Of{})
	if err != nil {
		return since, err
	}
	for _, i := range ideas {
		if err := count(contracts.ObjectKindIdea, i.Id, i.OwnerId, string(contracts.IdeaStateDone), i.State == contracts.IdeaStateDone); err != nil {
			return since, err
		}
	}
	if !who.May(contracts.FeatureCosts, contracts.LevelView, false) {
		return since, nil
	}
	lines, err := store.List[contracts.CostLine](r, store.Of{})
	if err != nil {
		return since, err
	}
	sum := costs.Sum(slices.DeleteFunc(lines, func(l contracts.CostLine) bool {
		return l.Time.Before(from) || !who.Alone && !mine[text(l.TicketId)] && !mine[text(l.IdeaId)]
	}))
	since.Usd = &sum.Usd
	if sum.NotKnown > 0 {
		yes := true
		since.NotKnown = &yes
	}
	return since, nil
}
