package work

import (
	"fmt"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// inUse is the version that tickets work with: the signed one, until the next
// one is signed. A document that was never signed is used as it is.
func (s *step) inUse(document contracts.Document) (contracts.Document, error) {
	if document.ItemKind != contracts.ItemKindIdea || isSigned(document) || document.Version == 1 {
		return document, nil
	}
	all, err := versionsOf(s, document.Id)
	if err != nil {
		return document, err
	}
	if i := slices.IndexFunc(all, isSigned); i >= 0 {
		return all[i], nil
	}
	return document, nil
}

func isSigned(d contracts.Document) bool { return d.State == contracts.DocumentStateSigned }

// changedPoints are the numbers of the points that are not in both lists with
// the same words.
func changedPoints(before, now *[]contracts.Point) []int {
	a, b := orNone(before), orNone(now)
	changed := []int{}
	for _, lists := range [][2][]contracts.Point{{a, b}, {b, a}} {
		for _, p := range lists[0] {
			if !slices.Contains(lists[1], p) && !slices.Contains(changed, p.Number) {
				changed = append(changed, p.Number)
			}
		}
	}
	slices.Sort(changed)
	return changed
}

// askRedo marks the tickets that were begun with an older version of signed
// requirements, and asks for each whether it is done again.
func (s *step) askRedo(it item, signed contracts.Document) error {
	if signed.Type != contracts.DocumentTypeRequirements || signed.Version == 1 || it.idea == nil {
		return nil
	}
	versions, err := versionsOf(s, signed.Id)
	if err != nil {
		return err
	}
	_, begun, _, err := s.splitTickets(it.idea.Id)
	if err != nil {
		return err
	}
	for _, t := range begun {
		if t.State == contracts.TicketStateReleased || merged(t) {
			continue
		}
		ticket := item{kind: contracts.ItemKindTicket, ticket: &t}
		known, err := s.versionOf(ticket, signed)
		if err != nil {
			return err
		}
		i := slices.IndexFunc(versions, func(d contracts.Document) bool { return d.Version == known })
		if i < 0 {
			continue
		}
		facts := s.whatChanged(t, versions[i], signed)
		if len(facts) == 0 {
			if err := s.markOutOfDate(ticket, "", nil); err != nil {
				return err
			}
			continue
		}
		if err := s.stopMerge(ticket); err != nil {
			return err
		}
		card, err := s.openCard(ticket, contracts.Decision{
			Kind: contracts.DecisionKindStale, Facts: facts, Versions: []contracts.DocumentRef{refOf(signed)},
			Reason: fmt.Sprintf("It was planned with version %d of the requirements. Version %d is signed now.", known, signed.Version),
		}, redoText)
		if err != nil {
			return err
		}
		if err := s.markOutOfDate(ticket, "The requirements changed after it was planned", &card.Id); err != nil {
			return err
		}
	}
	return nil
}

// versionOf is the last version of a document that a ticket was planned with, or
// that a person has already answered about.
func (s *step) versionOf(it item, document contracts.Document) (int, error) {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return 0, err
	}
	known := 0
	for _, run := range runs {
		for _, ref := range run.Reads {
			// The first run after a plan shows what was known then.
			if ref.DocumentId == document.Id && (run.Stage == contracts.StageKeyPlan || known == 0) {
				known = max(known, ref.Version)
			}
		}
	}
	cards, err := decisionsOf(s, it.kind, it.id())
	for _, c := range cards {
		if c.Kind == contracts.DecisionKindStale && (c.State == contracts.DecisionStateDone || c.State == contracts.DecisionStateSentBack) && len(c.Versions) > 0 {
			known = max(known, c.Versions[0].Version)
		}
	}
	return known, err
}

// whatChanged says in words what a new version changes for a ticket. When no
// point is another one, but the text around them is, all tickets are asked.
func (s *step) whatChanged(t contracts.Ticket, before, now contracts.Document) []string {
	if before.Fingerprint == now.Fingerprint {
		return nil
	}
	changed := changedPoints(before.Points, now.Points)
	if len(changed) == 0 {
		return []string{"The points are the same. The text around them changed."}
	}
	facts := []string{}
	for _, n := range changed {
		if !slices.Contains(t.Covers.Points, n) {
			continue
		}
		is := func(p contracts.Point) bool { return p.Number == n }
		i, j := slices.IndexFunc(orNone(before.Points), is), slices.IndexFunc(orNone(now.Points), is)
		switch {
		case j < 0:
			facts = append(facts, fmt.Sprintf("Point %d is gone: %s", n, (*before.Points)[i].Text))
		case i < 0:
			facts = append(facts, fmt.Sprintf("Point %d is new: %s", n, (*now.Points)[j].Text))
		default:
			facts = append(facts, fmt.Sprintf("Point %d is now: %s", n, (*now.Points)[j].Text))
		}
	}
	return facts
}

// markOutOfDate sets the mark on a ticket and its tasks, or takes it away when
// there is no card that clears it.
func (s *step) markOutOfDate(it item, reason string, cardID *string) error {
	set := func(flags *[]contracts.Flag) bool {
		had := len(*flags)
		*flags = slices.DeleteFunc(slices.Clone(*flags), func(f contracts.Flag) bool { return f.Kind == contracts.FlagKindOutOfDate })
		if cardID == nil {
			return len(*flags) != had
		}
		flag := contracts.Flag{Kind: contracts.FlagKindOutOfDate, Reason: reason}
		flag.ClearedBy.DecisionId = cardID
		*flags = append(*flags, flag)
		return true
	}
	ticket, err := store.Get[contracts.Ticket](s, it.id())
	if err != nil {
		return err
	}
	if set(&ticket.Flags) {
		if err := s.save(&ticket); err != nil {
			return err
		}
	}
	tasks, err := s.tasksOf(ticket.Id)
	if err != nil {
		return err
	}
	for _, task := range tasks {
		// What has not begun was not built on anything.
		begun := task.State != contracts.TaskStateNotStarted && task.State != contracts.TaskStateStopped
		if (begun || cardID == nil) && set(&task.Flags) {
			if err := s.save(&task); err != nil {
				return err
			}
		}
	}
	return nil
}

// stopMerge takes a ticket out of the queue. It comes back when nothing holds it.
func (s *step) stopMerge(it item) error {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	release, ok := latestRun(runs, contracts.StageKeyRelease)
	if !ok || release.State != contracts.StageRunStateWaiting {
		return nil
	}
	return s.sendBackStages(it, changedSince, contracts.StageKeyRelease)
}

// redo lets the answer about an out of date ticket take effect.
func (s *step) redo(it item, card contracts.Decision) error {
	if err := s.markOutOfDate(it, "", nil); err != nil || card.State != contracts.DecisionStateDone {
		return err
	}
	points := []string{}
	for _, fact := range card.Facts {
		points = append(points, strings.TrimSuffix(fact, "."))
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	// Work never goes back behind its plan. Before the build there is only a plan.
	stages := downstream[contracts.StageKeyTests]
	_, tested := latestRun(runs, contracts.StageKeyTests)
	if _, built := latestRun(runs, contracts.StageKeyBuild); !built && !tested {
		stages = []contracts.StageKey{contracts.StageKeyPlan}
	}
	return s.sendBackStages(it, sentBack+"The requirements changed. "+strings.Join(points, ". "), stages...)
}
