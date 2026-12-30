package work

import (
	"path"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func inMain(t contracts.Ticket) bool {
	return t.State == contracts.TicketStateReadyToRelease || t.State == contracts.TicketStateReleased
}

// shortestName keeps names like a.go from matching by chance.
const shortestName = 6

// Origin suggests the ticket in main that a bug came from: the one that shares
// most files and checks with what was written, and of those the newest.
func (s *Service) Origin(body contracts.TicketOriginQuestion) (best contracts.TicketOrigin, err error) {
	best.Names = []string{}
	words := strings.ToLower(body.Text)
	tickets, err := store.List[contracts.Ticket](s.Store, store.Of{})
	if err != nil {
		return best, err
	}
	slices.SortStableFunc(tickets, func(a, b contracts.Ticket) int { return b.UpdatedAt.Compare(a.UpdatedAt) })
	for _, t := range tickets {
		if t.AppId != body.AppId || !inMain(t) {
			continue
		}
		of := store.Of{Kind: string(contracts.ItemKindTicket), ID: t.Id}
		names := []string{}
		add := func(name, shown string) {
			if len(name) >= shortestName && strings.Contains(words, strings.ToLower(name)) && !slices.Contains(names, shown) {
				names = append(names, shown)
			}
		}
		tasks, err := store.List[contracts.Task](s.Store, of)
		if err != nil {
			return best, err
		}
		for _, task := range tasks {
			for _, file := range task.Files {
				add(path.Base(file), path.Base(file))
			}
		}
		if len(names) > len(best.Names) {
			best = contracts.TicketOrigin{TicketId: &t.Id, Number: &t.Number, Title: &t.Title, Names: names}
		}
	}
	return best, nil
}
