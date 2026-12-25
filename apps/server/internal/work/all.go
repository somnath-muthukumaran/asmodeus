package work

import (
	"context"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Advance does whatever follows for every idea and ticket. Every change already
// advances what it touches, so this finds nothing to do.
func (s *Service) Advance(ctx context.Context) error {
	return s.Store.Step(ctx, func(tx store.Tx) error {
		st := &step{Tx: tx, Service: s}
		ideas, err := store.List[contracts.Idea](st, store.Of{})
		if err != nil {
			return err
		}
		for _, idea := range ideas {
			if err := st.advance(contracts.ItemKindIdea, idea.Id); err != nil {
				return err
			}
		}
		tickets, err := store.List[contracts.Ticket](st, store.Of{})
		if err != nil {
			return err
		}
		for _, ticket := range tickets {
			if err := st.advance(contracts.ItemKindTicket, ticket.Id); err != nil {
				return err
			}
		}
		return nil
	})
}
