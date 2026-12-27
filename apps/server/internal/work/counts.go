package work

import (
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Counts says how many decisions wait for a person, and how many agents work on
// their computers.
func (s *Service) Counts(person contracts.Person) (counts contracts.Counts, err error) {
	people, err := store.List[contracts.Person](s.Store, store.Of{})
	if err != nil {
		return counts, err
	}
	cards, err := store.List[contracts.Decision](s.Store, store.Of{})
	if err != nil {
		return counts, err
	}
	for _, card := range cards {
		if card.State != contracts.DecisionStateWaiting && card.State != contracts.DecisionStateSignedByOne {
			continue
		}
		authors, err := authorsOf(s.Store, card)
		if err != nil {
			return counts, err
		}
		if contracts.WaitsFor(card, person, people, authors) {
			counts.Decisions++
		}
	}
	jobs, err := store.List[contracts.Job](s.Store, store.Of{})
	if err != nil {
		return counts, err
	}
	for _, job := range jobs {
		works := job.End == nil && job.Computer != nil && job.BrokeOff == nil && job.LeaseUntil != nil && job.LeaseUntil.After(s.Now())
		if !works {
			continue
		}
		run, err := store.Get[contracts.StageRun](s.Store, job.StageRunId)
		if err != nil {
			return counts, err
		}
		// No agent works on a merge.
		if run.Stage == contracts.StageKeyRelease {
			continue
		}
		taker, err := takerOf(s.Store, job.Id)
		if err != nil {
			return counts, err
		}
		if taker == person.Id {
			counts.Agents++
		}
	}
	return counts, nil
}
