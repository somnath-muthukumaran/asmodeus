package work

import (
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// atWork is a job that an agent works on now, and who has its computer.
type atWork struct {
	job   contracts.Job
	run   contracts.StageRun
	taker string
}

// working lists the jobs that agents work on now.
func working(r store.Reader, now time.Time) ([]atWork, error) {
	jobs, err := store.List[contracts.Job](r, store.Of{})
	if err != nil {
		return nil, err
	}
	var all []atWork
	for _, job := range jobs {
		if job.End != nil || job.Computer == nil || job.BrokeOff != nil || job.LeaseUntil == nil || !job.LeaseUntil.After(now) {
			continue
		}
		run, err := store.Get[contracts.StageRun](r, job.StageRunId)
		if err != nil {
			return nil, err
		}
		// No agent works on a merge.
		if run.Stage == contracts.StageKeyRelease {
			continue
		}
		all = append(all, atWork{job, run, text(job.PersonId)})
	}
	return all, nil
}

// Counts says how many decisions wait for a person, and how many agents work on
// their computers.
func (s *Service) Counts(person contracts.Person) (contracts.Counts, error) {
	counts := contracts.Counts{DecisionsByApp: map[string]int{}}
	people, err := store.List[contracts.Person](s.Store, store.Of{})
	if err != nil {
		return counts, err
	}
	cards, err := store.List[contracts.Decision](s.Store, store.Of{})
	if err != nil {
		return counts, err
	}
	apps, err := unused(s.Store)
	if err != nil {
		return counts, err
	}
	for _, card := range cards {
		if !isOpen(card) || apps[text(card.AppId)] {
			continue
		}
		authors, err := authorsOf(s.Store, card)
		if err != nil {
			return counts, err
		}
		if !contracts.WaitsFor(card, person, people, authors) {
			continue
		}
		counts.Decisions++
		if card.AppId != nil {
			counts.DecisionsByApp[*card.AppId]++
		}
	}
	jobs, err := working(s.Store, s.Now())
	if err != nil {
		return counts, err
	}
	for _, w := range jobs {
		if w.taker == person.Id {
			counts.Agents++
		}
	}
	return counts, nil
}
