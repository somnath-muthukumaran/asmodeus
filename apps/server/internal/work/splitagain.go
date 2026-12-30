package work

import (
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// splitMapKey and splitPointsKey keep the rows of the map and the points that a
// split was made from, and splitStaysKey the tickets that a new split leaves alone.
func splitMapKey(runID string) string    { return "split-map/" + runID }
func splitPointsKey(runID string) string { return "split-points/" + runID }
func splitStaysKey(runID string) string  { return "split-stays/" + runID }

// madeFrom is what a split was made from.
type madeFrom struct {
	rows   []contracts.MapRow
	points []contracts.Point
}

func (s *step) rowsOf(ideaID string) ([]contracts.MapRow, error) {
	documents, err := store.List[contracts.Document](s, of(contracts.ItemKindIdea, ideaID))
	for _, d := range documents {
		if d.Type == contracts.DocumentTypeScreenMap && d.Screens != nil {
			return *d.Screens, err
		}
	}
	return []contracts.MapRow{}, err
}

// hasSplit says whether a split was made whose tickets can stay when the map is
// drawn again.
func (s *step) hasSplit(runs []contracts.StageRun) bool {
	_, from, found, err := s.lastSplit(runs)
	return err == nil && found && len(from.rows) > 0
}

// lastSplit is the last run that made tickets, with what it made them from.
// Without that nobody knows which ticket a change means.
func (s *step) lastSplit(runs []contracts.StageRun) (last contracts.StageRun, from madeFrom, found bool, err error) {
	for _, run := range runs {
		if run.Stage != contracts.StageKeySlicing || found && run.Attempt < last.Attempt {
			continue
		}
		body, err := s.Report(splitMapKey(run.Id), 1)
		if err != nil {
			return last, from, false, err
		}
		if body != nil {
			last, found = run, true
		}
	}
	if found {
		if err = s.kept(splitMapKey(last.Id), &from.rows); err == nil {
			err = s.kept(splitPointsKey(last.Id), &from.points)
		}
	}
	return last, from, found && len(from.rows)+len(from.points) > 0, err
}

// splitTickets are the tickets of the splits of an idea: those that nobody works
// on yet, those that began, and those that a person cancelled.
func (s *step) splitTickets(ideaID string) (waiting, begun, dropped []contracts.Ticket, err error) {
	all, err := ticketsOf(s, ideaID)
	if err != nil {
		return nil, nil, nil, err
	}
	// A ticket without a point was added by a person.
	all = slices.DeleteFunc(all, func(t contracts.Ticket) bool { return len(t.Covers.Points) == 0 })
	for _, t := range all {
		if t.State == contracts.TicketStateCancelled {
			// One that was split again has others in its place.
			if replaced := slices.ContainsFunc(all, func(o contracts.Ticket) bool {
				return o.State != contracts.TicketStateCancelled && (overlap(o.Covers.Points, t.Covers.Points) || overlap(o.Covers.ScreenIds, t.Covers.ScreenIds))
			}); !replaced {
				dropped = append(dropped, t)
			}
			continue
		}
		runs, err := runsOf(s, contracts.ItemKindTicket, t.Id)
		if err != nil {
			return nil, nil, nil, err
		}
		if len(runs) == 0 {
			waiting = append(waiting, t)
		} else {
			begun = append(begun, t)
		}
	}
	return waiting, begun, dropped, nil
}

func overlap[T comparable](a, b []T) bool {
	return slices.ContainsFunc(a, func(one T) bool { return slices.Contains(b, one) })
}

// moved compares the map and the points with those that the last split was made
// from. moved says whether a ticket has to be split again, or something is new.
// stays are the ids of the waiting tickets that this does not touch.
func (s *step) moved(it item, from madeFrom) (stays []string, moved bool, err error) {
	before := from.rows
	points, err := s.pointsOf(it.idea.Id)
	if err != nil {
		return nil, false, err
	}
	changed := []int{}
	if len(from.points) > 0 {
		changed = changedPoints(&from.points, &points)
	}
	now, err := s.rowsOf(it.idea.Id)
	if err != nil {
		return nil, false, err
	}
	waiting, begun, _, err := s.splitTickets(it.idea.Id)
	if err != nil {
		return nil, false, err
	}
	stays = []string{}
	for _, t := range waiting {
		if overlap(t.Covers.Points, changed) || len(before) > 0 && slices.ContainsFunc(t.Covers.ScreenIds, func(id string) bool {
			same := func(r contracts.MapRow) bool { return r.Id == id }
			i, j := slices.IndexFunc(before, same), slices.IndexFunc(now, same)
			return i >= 0 && (j < 0 || before[i] != now[j])
		}) {
			moved = true
		} else {
			stays = append(stays, t.Id)
		}
	}
	for _, p := range points {
		// What is in main already gets a ticket for its new words. What an agent
		// works on is asked about.
		covered := slices.ContainsFunc(append(waiting, begun...), func(t contracts.Ticket) bool {
			return slices.Contains(t.Covers.Points, p.Number) && !merged(t)
		})
		moved = moved || slices.Contains(changed, p.Number) && !covered
	}
	for _, r := range now {
		if len(before) == 0 {
			break
		}
		known := slices.ContainsFunc(before, func(b contracts.MapRow) bool { return b.Id == r.Id })
		covered := slices.ContainsFunc(append(waiting, begun...), func(t contracts.Ticket) bool { return slices.Contains(t.Covers.ScreenIds, r.Id) })
		moved = moved || !known && !covered
	}
	return stays, moved, nil
}

// mapMoved says whether a split that is through has to be made again, because a
// screen or a point that it was made from changed.
func (s *step) mapMoved(it item, runs []contracts.StageRun) (bool, error) {
	_, before, found, err := s.lastSplit(runs)
	if err != nil || !found {
		return false, err
	}
	_, moved, err := s.moved(it, before)
	return moved, err
}

// splitAgain notes which tickets a new split leaves alone. same says that there is
// nothing to split.
func (s *step) splitAgain(it item, runs []contracts.StageRun, run contracts.StageRun) (same bool, err error) {
	previous, ok := latestRun(runs, contracts.StageKeySlicing)
	if !ok {
		return false, nil
	}
	reason := text(previous.Reason)
	if previous.SentBack && (strings.HasPrefix(reason, rework) || reason == tryAgain) {
		// The same work once more, and no more than it was.
		if body, err := s.Report(splitStaysKey(previous.Id), 1); err != nil || body == nil {
			return false, err
		}
		var stays []string
		if err := s.kept(splitStaysKey(previous.Id), &stays); err != nil {
			return false, err
		}
		return false, s.keep(splitStaysKey(run.Id), stays)
	}
	last, before, found, err := s.lastSplit(runs)
	if err != nil || !found {
		return false, err
	}
	if previous.SentBack {
		if reason != changedSince {
			return false, nil
		}
		for _, ref := range last.Reads {
			d, err := store.Get[contracts.Document](s, ref.DocumentId)
			if err != nil {
				return false, err
			}
			if (d.Type == contracts.DocumentTypeRequirements || d.Type == contracts.DocumentTypeNote) && d.Fingerprint != ref.Fingerprint {
				return false, nil
			}
		}
	}
	stays, moved, err := s.moved(it, before)
	if err != nil {
		return false, err
	}
	return !moved, s.keep(splitStaysKey(run.Id), stays)
}

// parted says which tickets stay in the split of a run, and which it replaces.
// When only a part is split again, what a person cancelled stays cancelled.
func (s *step) parted(it item, run contracts.StageRun) (stays, again []contracts.Ticket, err error) {
	waiting, begun, dropped, err := s.splitTickets(it.idea.Id)
	if err != nil {
		return nil, nil, err
	}
	body, err := s.Report(splitStaysKey(run.Id), 1)
	if err != nil {
		return nil, nil, err
	}
	if begun, err = s.withoutChanged(it, begun); err != nil {
		return nil, nil, err
	}
	if body == nil {
		return begun, waiting, nil
	}
	var ids []string
	if err := s.kept(splitStaysKey(run.Id), &ids); err != nil {
		return nil, nil, err
	}
	stays = append(begun, dropped...)
	for _, t := range waiting {
		if slices.Contains(ids, t.Id) {
			stays = append(stays, t)
		} else {
			again = append(again, t)
		}
	}
	return stays, again, nil
}

// withoutChanged takes the points that changed since the last split away from what
// the tickets in main cover: they were built for the old words.
func (s *step) withoutChanged(it item, tickets []contracts.Ticket) ([]contracts.Ticket, error) {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return nil, err
	}
	_, from, _, err := s.lastSplit(runs)
	if err != nil || len(from.points) == 0 {
		return tickets, err
	}
	points, err := s.pointsOf(it.idea.Id)
	if err != nil {
		return nil, err
	}
	changed := changedPoints(&from.points, &points)
	for i, t := range tickets {
		if merged(t) {
			tickets[i].Covers.Points = slices.DeleteFunc(slices.Clone(t.Covers.Points), func(n int) bool { return slices.Contains(changed, n) })
		}
	}
	return tickets, nil
}

// inPlaceOf are the keys of the new tickets that do what an old one was for.
func inPlaceOf(old contracts.Ticket, handed []contracts.HandedTicket) []string {
	keys := []string{}
	for _, h := range handed {
		if overlap(h.Points, old.Covers.Points) || overlap(h.ScreenIds, old.Covers.ScreenIds) {
			keys = append(keys, h.Key)
		}
	}
	return keys
}
