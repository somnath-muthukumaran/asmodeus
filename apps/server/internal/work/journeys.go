package work

import (
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/documents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// journeysFor are the journeys of the idea that need a ticket, and what they mean
// for a job of it.
func (s *step) journeysFor(it item, runs []contracts.StageRun, run contracts.StageRun, job contracts.Job, app contracts.App) ([]contracts.Journey, error) {
	if it.ticket.IdeaId == nil || !slices.Contains([]contracts.StageKey{
		contracts.StageKeyTests, contracts.StageKeyBuild, contracts.StageKeyReview, contracts.StageKeyTesting, contracts.StageKeyRelease,
	}, run.Stage) {
		return nil, nil
	}
	idea, err := store.Get[contracts.Idea](s, *it.ticket.IdeaId)
	if err != nil {
		return nil, err
	}
	all, err := store.List[contracts.Document](s, of(contracts.ItemKindIdea, idea.Id))
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(all, func(d contracts.Document) bool { return d.Type == contracts.DocumentTypeRequirements })
	if i < 0 {
		return nil, nil
	}
	used, err := s.inUse(all[i])
	if err != nil {
		return nil, err
	}
	named := documents.Journeys(text(used.Content))
	if len(named) == 0 {
		return nil, nil
	}
	tickets, err := ticketsOf(s, idea.Id)
	if err != nil {
		return nil, err
	}
	since, err := s.lastSawMain(runs, run)
	if err != nil {
		return nil, err
	}
	takesBack := text(job.Copy) == copyTakeBack
	journeys := []contracts.Journey{}
	for _, one := range named {
		mine := slices.DeleteFunc(slices.Clone(tickets), func(t contracts.Ticket) bool {
			return t.State == contracts.TicketStateCancelled || len(one.Points) > 0 && !overlap(t.Covers.Points, one.Points)
		})
		if !slices.ContainsFunc(mine, func(t contracts.Ticket) bool { return t.Id == it.id() }) {
			continue
		}
		j := contracts.Journey{
			Mark: "Journey " + string(idea.Number) + " J" + strconv.Itoa(one.Number), Text: one.Text, Holds: !takesBack,
		}
		for _, t := range mine {
			if t.Id == it.id() || !j.Holds {
				continue
			}
			if j.Holds, err = s.mergedBefore(t, since); err != nil {
				return nil, err
			}
		}
		if run.Stage == contracts.StageKeyTests {
			if j.Writes, err = s.writesJourney(it, runs, job, app, mine); err != nil {
				return nil, err
			}
		}
		journeys = append(journeys, j)
	}
	return journeys, nil
}

// lastSawMain is until when the code of a job has what others brought into main.
// A merge is tested with all of it, and then it is nothing.
func (s *step) lastSawMain(runs []contracts.StageRun, run contracts.StageRun) (*time.Time, error) {
	if run.Stage == contracts.StageKeyRelease {
		return nil, nil
	}
	since, err := s.mainCame(runs)
	if err != nil || !since.IsZero() {
		return &since, err
	}
	for _, r := range runs {
		if slices.Contains(writesCode, r.Stage) && r.State != contracts.StageRunStateSkipped && (since.IsZero() || r.CreatedAt.Before(since)) {
			since = r.CreatedAt
		}
	}
	return &since, nil
}

// mergedBefore says whether a ticket was in main at a time, or is now without one.
func (s *step) mergedBefore(t contracts.Ticket, at *time.Time) (bool, error) {
	if !merged(t) || at == nil {
		return merged(t), nil
	}
	runs, err := runsOf(s, contracts.ItemKindTicket, t.Id)
	if err != nil {
		return false, err
	}
	merge, ok := latestRun(runs, contracts.StageKeyRelease)
	return ok && !merge.UpdatedAt.After(*at), nil
}

// writesJourney says whether a job writes the test of a journey: that is the
// ticket of it whose tests began first, in its first repository that has tests.
func (s *step) writesJourney(it item, runs []contracts.StageRun, job contracts.Job, app contracts.App, tickets []contracts.Ticket) (bool, error) {
	repositories, err := s.repositoriesOf(it.ticket.AppId)
	if err != nil {
		return false, err
	}
	own := slices.IndexFunc(it.ticket.Repositories, func(r contracts.TicketRepository) bool {
		i := slices.IndexFunc(repositories, func(one contracts.Repository) bool { return one.Id == r.RepositoryId })
		return i >= 0 && hasTests(app, repositories[i])
	})
	if own < 0 || it.ticket.Repositories[own].RepositoryId != text(job.RepositoryId) {
		return false, nil
	}
	// Written before, when the tests came back for something else than themselves.
	if slices.ContainsFunc(runs, func(r contracts.StageRun) bool {
		why := text(r.Reason)
		return r.Stage == contracts.StageKeyTests && r.SentBack &&
			!strings.HasPrefix(why, rework) && why != changedSince && why != tryAgain
	}) {
		return false, nil
	}
	first, began := "", time.Time{}
	for _, t := range tickets {
		all, err := runsOf(s, contracts.ItemKindTicket, t.Id)
		if err != nil {
			return false, err
		}
		for _, r := range all {
			if r.Stage == contracts.StageKeyTests && r.State != contracts.StageRunStateSkipped && (first == "" || r.CreatedAt.Before(began)) {
				first, began = t.Id, r.CreatedAt
			}
		}
	}
	return first == it.id(), nil
}
