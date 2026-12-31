package work

import (
	"maps"
	"slices"
	"strconv"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// pointsOf are the numbered points that the tickets of an idea have to cover.
func (s *step) pointsOf(ideaID string) ([]contracts.Point, error) {
	documents, err := store.List[contracts.Document](s, of(contracts.ItemKindIdea, ideaID))
	for _, kind := range []contracts.DocumentType{contracts.DocumentTypeRequirements, contracts.DocumentTypeNote} {
		for _, d := range documents {
			if d.Type == kind && d.Points != nil && len(*d.Points) > 0 {
				return *d.Points, err
			}
		}
	}
	return nil, err
}

func (s *step) repositoriesOf(appID string) ([]contracts.Repository, error) {
	all, err := store.List[contracts.Repository](s, store.Of{})
	return slices.DeleteFunc(all, func(r contracts.Repository) bool { return r.AppId != appID }), err
}

// checkSplit names what is wrong with the tickets of a split, together with those
// that stay. needs says what each that stays waits for.
func checkSplit(tickets []contracts.HandedTicket, stays []contracts.Ticket, needs map[string][]string, points []contracts.Point,
	rows []contracts.MapRow, repositories []contracts.Repository) []string {
	apps := map[string]string{}
	for _, r := range repositories {
		apps[r.Id] = r.AppId
	}
	var drafts []contracts.Ticket
	var found []string
	for _, t := range tickets {
		if _, twice := needs[t.Key]; twice || t.Key == "" {
			return []string{"Every ticket needs a key of its own."}
		}
		needs[t.Key] = t.Needs
		drafts = append(drafts, contracts.Ticket{Number: t.Key, Covers: contracts.TicketCovers{Points: t.Points, ScreenIds: t.ScreenIds}})
		for _, id := range t.RepositoryIds {
			if apps[id] == "" {
				found = append(found, "Ticket “"+t.Key+"” names a repository that the app does not have.")
			} else if apps[id] != apps[t.RepositoryIds[0]] {
				found = append(found, "Ticket “"+t.Key+"” changes repositories of two apps. Write one ticket for each app, the one that is called first.")
			}
		}
		if len(t.RepositoryIds) == 0 {
			found = append(found, "Ticket “"+t.Key+"” names no repository.")
		}
	}
	if len(tickets) == 0 && len(stays) == 0 {
		return []string{"The split has no ticket."}
	}
	// A point that was taken out since is no fault of a ticket that stays.
	all := slices.Clone(drafts)
	for _, t := range stays {
		t.Covers.Points = slices.DeleteFunc(slices.Clone(t.Covers.Points), func(n int) bool {
			return !slices.ContainsFunc(points, func(p contracts.Point) bool { return p.Number == n })
		})
		// What a person cancelled is not made again.
		t.State = ""
		all = append(all, t)
	}
	if err := contracts.CheckSplit(points, all); err != nil {
		found = append(found, strings.Split(err.Error(), "\n")...)
	}
	// A map that was written before it had rows says nothing.
	if len(rows) > 0 {
		if err := contracts.CheckScreens(rows, stays, drafts); err != nil {
			found = append(found, strings.Split(err.Error(), "\n")...)
		}
	}
	if problem, bad := circle(needs); bad {
		found = append(found, problem)
	}
	return found
}

// takeSplit creates the tickets of a split, or says what is wrong with it.
// Tickets of an earlier split that are split again are cancelled.
func (s *step) takeSplit(it item, run contracts.StageRun, reports []report) ([]string, error) {
	i := slices.IndexFunc(reports, func(r report) bool { return r.Tickets != nil })
	if i < 0 {
		return nil, nil
	}
	handed := *reports[i].Tickets
	points, err := s.pointsOf(it.idea.Id)
	if err != nil {
		return nil, err
	}
	rows, err := s.rowsOf(it.idea.Id)
	if err != nil {
		return nil, err
	}
	repositories, _, err := s.readBy(it.idea.AppId)
	if err != nil {
		return nil, err
	}
	stays, old, err := s.parted(it, run)
	if err != nil {
		return nil, err
	}
	// What waited for a ticket that is split again waits for those in its place.
	needs, ids := map[string][]string{}, map[string]string{}
	for _, t := range stays {
		needs[t.Number], ids[t.Number] = []string{}, t.Id
		for _, id := range t.NeedsIds {
			if i := slices.IndexFunc(stays, func(o contracts.Ticket) bool { return o.Id == id }); i >= 0 {
				needs[t.Number] = append(needs[t.Number], stays[i].Number)
			} else if i := slices.IndexFunc(old, func(o contracts.Ticket) bool { return o.Id == id }); i >= 0 {
				needs[t.Number] = append(needs[t.Number], inPlaceOf(old[i], handed)...)
			}
		}
	}
	waits := maps.Clone(needs)
	if found := partsNamed(*it.idea, handed); len(found) > 0 {
		return found, nil
	}
	if found := checkSplit(handed, stays, needs, points, rows, repositories); len(found) > 0 {
		return found, nil
	}
	for _, t := range old {
		var all cancelled
		if err := s.cancel(item{kind: contracts.ItemKindTicket, ticket: &t}, "Split again", &all); err != nil {
			return nil, err
		}
		open, _ := contracts.VoidedByCancel(all.cards, all.jobs)
		if _, err := s.void(open); err != nil {
			return nil, err
		}
	}
	made := make([]contracts.Ticket, len(handed))
	for i, h := range handed {
		made[i] = contracts.Ticket{
			Title: plainTitle(h.Title), Kind: h.Kind, Size: &h.Size, SizeReason: &h.SizeReason, Range: h.Range,
			FromPrototype: h.FromPrototype,
			Risks:         append([]contracts.RiskKind{}, h.Risks...),
			Covers:        contracts.TicketCovers{Points: append([]int{}, h.Points...), ScreenIds: append([]string{}, h.ScreenIds...)},
		}
		if len(h.ScreenIds) > 0 {
			made[i].State = contracts.TicketStateWaitingForScreens
		}
		if err := s.addTicket(&made[i], *it.idea, h.RepositoryIds); err != nil {
			return nil, err
		}
		ids[h.Key] = made[i].Id
	}
	for i, h := range handed {
		for _, key := range h.Needs {
			made[i].NeedsIds = append(made[i].NeedsIds, ids[key])
		}
		if len(h.Needs) > 0 {
			if err := s.save(&made[i]); err != nil {
				return nil, err
			}
		}
	}
	for _, t := range stays {
		gone := func(id string) bool {
			return slices.ContainsFunc(old, func(o contracts.Ticket) bool { return o.Id == id })
		}
		if t.State == contracts.TicketStateCancelled || !slices.ContainsFunc(t.NeedsIds, gone) {
			continue
		}
		t.NeedsIds = slices.DeleteFunc(slices.Clone(t.NeedsIds), gone)
		for _, key := range waits[t.Number] {
			if !slices.Contains(t.NeedsIds, ids[key]) {
				t.NeedsIds = append(t.NeedsIds, ids[key])
			}
		}
		if err := s.save(&t); err != nil {
			return nil, err
		}
	}
	if err := s.keep(splitPointsKey(run.Id), points); err != nil {
		return nil, err
	}
	return nil, s.keep(splitMapKey(run.Id), rows)
}

// addTicket numbers and saves a ticket of an idea.
func (s *step) addTicket(t *contracts.Ticket, idea contracts.Idea, repositoryIDs []string) error {
	t.AppId, t.IdeaId, t.OwnerId, t.Agents = idea.AppId, &idea.Id, idea.OwnerId, idea.Agents
	if len(repositoryIDs) > 0 {
		// A change in the repository of another app is a ticket of that app.
		repository, err := store.Get[contracts.Repository](s, repositoryIDs[0])
		if err != nil {
			return err
		}
		t.AppId = repository.AppId
	}
	return s.newTicket(t, repositoryIDs)
}

// newTicket fills what every new ticket has and saves it.
func (s *step) newTicket(t *contracts.Ticket, repositoryIDs []string) error {
	app, err := store.Get[contracts.App](s, t.AppId)
	if err != nil {
		return err
	}
	n, err := s.NextNumber("ticket:" + app.Id)
	if err != nil {
		return err
	}
	if t.Number, err = contracts.NewTicketNumber(app.Key, n); err != nil {
		return err
	}
	if t.State == "" {
		t.State = contracts.TicketStateReadyForPlan
	}
	t.Parts, t.CodeAuthorIds, t.NeedsIds = []contracts.PartName{}, []string{}, []string{}
	t.Links, t.Flags, t.Repositories = []string{}, []contracts.Flag{}, []contracts.TicketRepository{}
	if t.Risks == nil {
		t.Risks = []contracts.RiskKind{}
	}
	if t.Covers.Points == nil {
		t.Covers = contracts.TicketCovers{Points: []int{}, ScreenIds: []string{}}
	}
	_, agreements, err := s.readBy(t.AppId)
	if err != nil {
		return err
	}
	for _, id := range calledFirst(repositoryIDs, agreements) {
		t.Repositories = append(t.Repositories, contracts.TicketRepository{RepositoryId: id, Branch: t.Number})
	}
	return s.save(t)
}

// calledFirst puts a repository before those that call it. They go into main in
// this order, so that nobody calls what is not there yet.
func calledFirst(ids []string, agreements []contracts.Agreement) []string {
	var sorted []string
	seen := map[string]bool{}
	var add func(id string)
	add = func(id string) {
		if seen[id] {
			return
		}
		seen[id] = true
		for _, a := range agreements {
			if a.FromRepositoryId == id && slices.Contains(ids, a.ToRepositoryId) {
				add(a.ToRepositoryId)
			}
		}
		sorted = append(sorted, id)
	}
	for _, id := range ids {
		add(id)
	}
	return sorted
}

// oneTicket is the split of an idea that needs no Planner for it.
func (s *step) oneTicket(it item) error {
	tickets, err := ticketsOf(s, it.idea.Id)
	if err != nil || slices.ContainsFunc(tickets, func(t contracts.Ticket) bool { return t.State != contracts.TicketStateCancelled }) {
		return err
	}
	points, err := s.pointsOf(it.idea.Id)
	if err != nil {
		return err
	}
	repositories, err := s.repositoriesOf(it.idea.AppId)
	if err != nil {
		return err
	}
	t := contracts.Ticket{Title: it.idea.Title, Kind: contracts.TicketKindFeature,
		Covers: contracts.TicketCovers{Points: []int{}, ScreenIds: []string{}}}
	for _, p := range points {
		t.Covers.Points = append(t.Covers.Points, p.Number)
	}
	var ids []string
	if len(repositories) == 1 {
		ids = []string{repositories[0].Id}
	}
	return s.addTicket(&t, *it.idea, ids)
}

// checkCovered refuses the first yes to a split that leaves something without a
// ticket, such as after one was cancelled. What a person cancels later is left
// out on purpose.
func (s *step) checkCovered(card contracts.Decision) error {
	if card.Kind != contracts.DecisionKindPlanPrice || card.ItemKind != contracts.ObjectKindIdea {
		return nil
	}
	cards, err := decisionsOf(s, contracts.ItemKindIdea, card.ItemId)
	if err != nil || slices.ContainsFunc(cards, func(c contracts.Decision) bool {
		// A yes that counted stays one, also when work went back behind it since.
		return c.Kind == card.Kind && text(c.Answer) == "yes" && c.EffectiveAt != nil &&
			(c.State == contracts.DecisionStateDone || c.State == contracts.DecisionStateVoid)
	}) {
		return err
	}
	points, err := s.pointsOf(card.ItemId)
	if err != nil {
		return err
	}
	rows, err := s.rowsOf(card.ItemId)
	if err != nil {
		return err
	}
	tickets, err := ticketsOf(s, card.ItemId)
	if err != nil || len(tickets) == 0 {
		return err
	}
	tickets = slices.DeleteFunc(tickets, func(t contracts.Ticket) bool { return t.State == contracts.TicketStateCancelled })
	var open []string
	for _, p := range points {
		if !slices.ContainsFunc(tickets, func(t contracts.Ticket) bool { return slices.Contains(t.Covers.Points, p.Number) }) {
			open = append(open, "Point "+strconv.Itoa(p.Number)+" “"+p.Text+"”")
		}
	}
	for _, row := range rows {
		if !slices.ContainsFunc(tickets, func(t contracts.Ticket) bool { return slices.Contains(t.Covers.ScreenIds, row.Id) }) {
			open = append(open, "The screen “"+row.Name+"”")
		}
	}
	if len(open) == 0 {
		return nil
	}
	return refuse(contracts.ErrorCodeWrongStep, "Nothing builds this yet: "+strings.Join(open, ". ")+
		". Start the cancelled ticket again, or take it out of the requirements.")
}
