package work

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
	table "github.com/somnath-muthukumaran/asmodeus/packages/contracts/access"
)

// longestAway keeps a forgotten stand-in from deciding for good.
const longestAway = 366

// teamNow lists all people as they count for a decision now: a stand-in whose
// time is over is left out.
func (s *Service) teamNow(r store.Reader) ([]contracts.Person, error) {
	people, err := store.List[contracts.Person](r, store.Of{})
	if err != nil {
		return nil, err
	}
	org, _, err := organisation(r)
	today := s.Now().In(zoneOf(org)).Format(time.DateOnly)
	for i := range people {
		if away := people[i].StandIn; away != nil && today >= away.BackOn {
			people[i].StandIn = nil
		}
	}
	return people, err
}

// appsOf lists the apps that are in use and that a person works in.
func appsOf(p contracts.Person, apps []contracts.App) []string {
	ids := []string{}
	for _, app := range apps {
		if !app.Archived && (slices.Contains(p.AppIds, app.Id) || slices.Contains(app.PeopleIds, p.Id)) {
			ids = append(ids, app.Id)
		}
	}
	return ids
}

func wasCancelled(p contracts.Person) bool {
	return p.Invitation != nil && p.Invitation.CancelledAt != nil
}

// People lists who is here, was here or is invited.
func (s *Service) People() (contracts.PeopleList, error) {
	list := contracts.PeopleList{People: []contracts.PersonRow{}}
	people, err := s.teamNow(s.Store)
	if err != nil {
		return list, err
	}
	apps, err := store.List[contracts.App](s.Store, store.Of{})
	if err != nil {
		return list, err
	}
	for _, p := range people {
		if wasCancelled(p) {
			continue
		}
		row := contracts.PersonRow{
			Id: p.Id, Name: p.Name, Email: p.Email, Roles: p.Roles, Status: contracts.PersonRowStatus(p.Status),
			AppIds: appsOf(p, apps), StandIn: p.StandIn, Tools: []contracts.ToolConnection{},
		}
		if p.Status == contracts.PersonStatusInvited && p.Invitation != nil {
			row.InvitedAt, row.DeclinedAt = &p.Invitation.At, p.Invitation.DeclinedAt
		}
		sessions, err := s.Store.Sessions(p.Id)
		if err != nil {
			return list, err
		}
		for _, one := range sessions {
			if row.ActiveAt == nil || one.UsedAt.After(*row.ActiveAt) {
				row.ActiveAt = &one.UsedAt
			}
		}
		for _, key := range s.toolKeys() {
			row.Tools = append(row.Tools, contracts.ToolConnection{Tool: key, State: connectionTo(p, key)})
		}
		list.People = append(list.People, row)
	}
	return list, nil
}

// changesPeople says that the person of this step may change others.
func (s *step) changesPeople(p contracts.Person) (access.Asker, error) {
	who, err := s.asker()
	if err != nil {
		return who, err
	}
	if err := who.Need(contracts.FeaturePeople, contracts.LevelEdit, false); err != nil {
		return who, err
	}
	if p.Id != s.person.Id && isOwner(p) && !isOwner(s.person) {
		return who, refuse(contracts.ErrorCodeNotAllowed, "Only an Owner changes an Owner.")
	}
	return who, nil
}

func isOwner(p contracts.Person) bool { return slices.Contains(p.Roles, contracts.RoleOwner) }

// onlyOne says that a person is the only active one with a role.
func onlyOne(p contracts.Person, role contracts.Role, people []contracts.Person) bool {
	has := func(p contracts.Person) bool {
		return p.Status == contracts.PersonStatusActive && slices.Contains(p.Roles, role)
	}
	return has(p) && !slices.ContainsFunc(people, func(other contracts.Person) bool { return other.Id != p.Id && has(other) })
}

// ChangePerson changes the role or the apps of a person.
func (s *Service) ChangePerson(ctx context.Context, person contracts.Person, id string, change contracts.PersonChange) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		p, err := store.Get[contracts.Person](st, id)
		if err != nil {
			return err
		}
		if _, err := st.changesPeople(p); err != nil {
			return err
		}
		if p.Status == contracts.PersonStatusDeactivated {
			return refuse(contracts.ErrorCodeWrongStep, p.Name+" is not active. Reactivate them first.")
		}
		if change.Role != nil {
			if err := st.setRole(&p, *change.Role); err != nil {
				return err
			}
		}
		if change.AppIds != nil {
			if err := st.setApps(&p, *change.AppIds); err != nil {
				return err
			}
		}
		return st.save(&p)
	})
}

func (s *step) setRole(p *contracts.Person, role contracts.Role) error {
	if !role.Valid() {
		return invalid("Choose a role from the list.")
	}
	if p.Id == s.person.Id {
		return refuse(contracts.ErrorCodeNotAllowed, "You cannot change your own role.")
	}
	if len(p.Roles) == 1 && p.Roles[0] == role {
		return nil
	}
	if role == contracts.RoleOwner && !isOwner(s.person) {
		return refuse(contracts.ErrorCodeNotAllowed, "Only an Owner makes somebody an Owner.")
	}
	if p.Status == contracts.PersonStatusInvited && !contracts.InviteRole(role).Valid() {
		return refuse(contracts.ErrorCodeWrongStep, "Somebody becomes Owner or Admin after they have joined.")
	}
	people, err := store.List[contracts.Person](s, store.Of{})
	if err != nil {
		return err
	}
	if role != contracts.RoleOwner && onlyOne(*p, contracts.RoleOwner, people) {
		return refuse(contracts.ErrorCodeWrongStep, p.Name+" is the only Owner. Make someone else an Owner first.")
	}
	if role != contracts.RoleLead && onlyOne(*p, contracts.RoleLead, people) {
		return refuse(contracts.ErrorCodeWrongStep, p.Name+" is the only Lead. Make somebody else a Lead first.")
	}
	p.Roles = []contracts.Role{role}
	return nil
}

// setApps writes down on both sides where a person works. Apps that are out of
// use stay as they are.
func (s *step) setApps(p *contracts.Person, ids []string) error {
	apps, err := store.List[contracts.App](s, store.Of{})
	if err != nil {
		return err
	}
	if len(ids) == 0 {
		return invalid(p.Name + " needs at least one app. Deactivate them instead.")
	}
	for i, id := range ids {
		known := slices.ContainsFunc(apps, func(a contracts.App) bool { return a.Id == id && !a.Archived })
		if !known || slices.Contains(ids[:i], id) {
			return invalid("Choose apps that are in use, each once.")
		}
	}
	kept := slices.DeleteFunc(slices.Clone(p.AppIds), func(id string) bool {
		return !slices.ContainsFunc(apps, func(a contracts.App) bool { return a.Id == id && a.Archived })
	})
	for _, app := range apps {
		wanted := slices.Contains(ids, app.Id)
		if app.Archived || wanted == slices.Contains(app.PeopleIds, p.Id) {
			continue
		}
		app.PeopleIds = slices.DeleteFunc(slices.Clone(app.PeopleIds), func(id string) bool { return id == p.Id })
		if wanted {
			app.PeopleIds = append(app.PeopleIds, p.Id)
		}
		if err := s.save(&app); err != nil {
			return err
		}
	}
	p.AppIds = append(slices.Clone(ids), kept...)
	return nil
}

// held is what belongs to a person and goes to somebody else when they leave.
type held struct {
	ideas    []contracts.Idea
	tickets  []contracts.Ticket
	releases []contracts.Release
	pages    []contracts.Page
	jobs     []contracts.Job
}

// heldBy reads what a person holds in the apps that are in use. A draft of an
// idea is seen by nobody else, so it stays with them.
func (s *Service) heldBy(r store.Reader, id string) (h held, err error) {
	archived, err := unused(r)
	if err != nil {
		return h, err
	}
	ideas, err := store.List[contracts.Idea](r, store.Of{})
	if err != nil {
		return h, err
	}
	over := []contracts.IdeaState{contracts.IdeaStateDraft, contracts.IdeaStateDone, contracts.IdeaStateDeclined, contracts.IdeaStateCancelled, contracts.IdeaStateArchived}
	for _, one := range ideas {
		if one.OwnerId == id && !isTrue(one.Removed) && !archived[one.AppId] && !slices.Contains(over, one.State) {
			h.ideas = append(h.ideas, one)
		}
	}
	tickets, err := store.List[contracts.Ticket](r, store.Of{})
	if err != nil {
		return h, err
	}
	for _, one := range tickets {
		if one.OwnerId == id && !archived[one.AppId] && one.State != contracts.TicketStateReleased && one.State != contracts.TicketStateCancelled {
			h.tickets = append(h.tickets, one)
		}
	}
	releases, err := store.List[contracts.Release](r, store.Of{})
	if err != nil {
		return h, err
	}
	for _, one := range releases {
		if one.OwnerId == id && !archived[one.AppId] && one.State != contracts.ReleaseStateReleased && one.State != contracts.ReleaseStateCancelled {
			h.releases = append(h.releases, one)
		}
	}
	pages, err := store.List[contracts.Page](r, store.Of{})
	if err != nil {
		return h, err
	}
	for _, one := range pages {
		if one.OwnerId == id && !isTrue(one.Removed) && !archived[text(one.AppId)] && one.State != contracts.PageStateArchived && one.State != contracts.PageStateReplaced {
			h.pages = append(h.pages, one)
		}
	}
	jobs, err := working(r, s.Now())
	for _, one := range jobs {
		if one.taker == id {
			h.jobs = append(h.jobs, one.job)
		}
	}
	return h, err
}

// waitingFor lists the open cards that wait for a person.
func (s *Service) waitingFor(r store.Reader, p contracts.Person, people []contracts.Person) ([]contracts.Decision, error) {
	cards, err := store.List[contracts.Decision](r, store.Of{})
	if err != nil {
		return nil, err
	}
	archived, err := unused(r)
	if err != nil {
		return nil, err
	}
	var found []contracts.Decision
	for _, card := range cards {
		if !isOpen(card) || archived[text(card.AppId)] {
			continue
		}
		authors, err := authorsOf(r, card)
		if err != nil {
			return nil, err
		}
		if contracts.WaitsFor(card, p, people, authors) {
			found = append(found, card)
		}
	}
	return found, nil
}

const notSeen = "Something your role does not see"

// Holds says what a person holds, and who could take it over or stand in.
func (s *Service) Holds(who access.Asker, id string) (contracts.PersonHolds, error) {
	all := contracts.PersonHolds{Decisions: []contracts.HeldItem{}, Ideas: []contracts.HeldItem{}, Tickets: []contracts.HeldItem{}, Releases: []contracts.HeldItem{}}
	p, err := store.Get[contracts.Person](s.Store, id)
	if err != nil {
		return all, err
	}
	people, err := s.teamNow(s.Store)
	if err != nil {
		return all, err
	}
	h, err := s.heldBy(s.Store, id)
	if err != nil {
		return all, err
	}
	add := func(to *[]contracts.HeldItem, id, title string, sees error) error {
		if access.Refused(sees) || errors.Is(sees, store.ErrNotFound) {
			title, sees = notSeen, nil
		}
		*to = append(*to, contracts.HeldItem{Id: id, Title: title})
		return sees
	}
	for _, one := range h.ideas {
		if err := add(&all.Ideas, one.Id, one.Title, who.SeeIdea(one)); err != nil {
			return all, err
		}
	}
	for _, one := range h.tickets {
		if err := add(&all.Tickets, one.Id, one.Title, who.See(contracts.ObjectKindTicket, one.Id)); err != nil {
			return all, err
		}
	}
	for _, one := range h.releases {
		if err := add(&all.Releases, one.Id, one.Name, who.See(contracts.ObjectKindRelease, one.Id)); err != nil {
			return all, err
		}
	}
	all.Pages, all.Agents = len(h.pages), len(h.jobs)
	cards, err := s.waitingFor(s.Store, p, people)
	if err != nil {
		return all, err
	}
	for _, card := range cards {
		if err := add(&all.Decisions, card.Id, card.Question, who.SeeCard(card)); err != nil {
			return all, err
		}
	}
	apps, err := store.List[contracts.App](s.Store, store.Of{})
	if err != nil {
		return all, err
	}
	all.Successors = successors(p, people, apps)
	all.StandIns = slices.DeleteFunc(slices.Clone(all.Successors), func(id string) bool {
		i := slices.IndexFunc(people, func(one contracts.Person) bool { return one.Id == id })
		return !seesAsMuch(who.Rules, people[i], p)
	})
	return all, nil
}

// successors are the active people who share an app with a person, or all when
// nobody does. Who has the same role comes first, then the Lead.
func successors(p contracts.Person, people []contracts.Person, apps []contracts.App) []string {
	mine := appsOf(p, apps)
	var near, far []contracts.Person
	for _, one := range people {
		if one.Id == p.Id || one.Status != contracts.PersonStatusActive {
			continue
		}
		if slices.ContainsFunc(appsOf(one, apps), func(id string) bool { return slices.Contains(mine, id) }) {
			near = append(near, one)
		} else {
			far = append(far, one)
		}
	}
	if len(near) == 0 {
		near = far
	}
	rank := func(one contracts.Person) int {
		switch {
		case slices.ContainsFunc(one.Roles, func(r contracts.Role) bool { return slices.Contains(p.Roles, r) }):
			return 0
		case slices.Contains(one.Roles, contracts.RoleLead):
			return 1
		}
		return 2
	}
	slices.SortStableFunc(near, func(a, b contracts.Person) int { return rank(a) - rank(b) })
	ids := []string{}
	for _, one := range near {
		ids = append(ids, one.Id)
	}
	return ids
}

// seesAsMuch says that a stand-in sees the work that a person decides about.
// Standing in opens nothing that their own role keeps closed.
func seesAsMuch(rules table.Rules, standIn, p contracts.Person) bool {
	sees := func(one contracts.Person, feature contracts.Feature) bool {
		return rules.May(table.Who{Roles: one.Roles}, feature, contracts.LevelView, false)
	}
	return !slices.ContainsFunc([]contracts.Feature{contracts.FeatureIdeas, contracts.FeatureEarly, contracts.FeatureTickets, contracts.FeatureReleases},
		func(f contracts.Feature) bool { return sees(p, f) && !sees(standIn, f) })
}

// awayOf finds a person for whom a stand-in is named: oneself, or with the right
// to change people somebody else.
func (s *step) awayOf(id string) (p contracts.Person, who access.Asker, err error) {
	if p, err = store.Get[contracts.Person](s, id); err != nil {
		return p, who, err
	}
	if id == s.person.Id {
		who, err = s.asker()
		return p, who, err
	}
	who, err = s.changesPeople(p)
	return p, who, err
}

// StandIn lets somebody decide too while a person is away.
func (s *Service) StandIn(ctx context.Context, person contracts.Person, id string, change contracts.StandInChange) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		p, who, err := st.awayOf(id)
		if err != nil {
			return err
		}
		if p.Status != contracts.PersonStatusActive {
			return refuse(contracts.ErrorCodeWrongStep, p.Name+" is not active.")
		}
		org, _, err := organisation(st)
		if err != nil {
			return err
		}
		day, wrong := time.Parse(time.DateOnly, change.BackOn)
		today := st.Now().In(zoneOf(org))
		if wrong != nil || change.BackOn <= today.Format(time.DateOnly) || day.After(today.AddDate(0, 0, longestAway)) {
			return invalid("Choose a day within the next year.")
		}
		other, err := store.Get[contracts.Person](st, change.PersonId)
		if notFound(err) || err == nil && (other.Id == p.Id || other.Status != contracts.PersonStatusActive) {
			return invalid("Choose another active person.")
		}
		if err != nil {
			return err
		}
		if !seesAsMuch(who.Rules, other, p) {
			return invalid(other.Name + " does not see everything that " + p.Name + " decides about.")
		}
		p.StandIn = &contracts.StandIn{PersonId: other.Id, BackOn: change.BackOn, At: st.Now().UTC()}
		return st.save(&p)
	})
}

// EndStandIn ends the time away.
func (s *Service) EndStandIn(ctx context.Context, person contracts.Person, id string) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		p, _, err := st.awayOf(id)
		if err != nil || p.StandIn == nil {
			return err
		}
		p.StandIn = nil
		return st.save(&p)
	})
}

// heir is who gets something: the chosen person, or where their role may not own
// it, the first Lead or Owner who may.
func heir(rules table.Rules, chosen contracts.Person, people []contracts.Person, gone string, feature contracts.Feature) (contracts.Person, bool) {
	may := func(one contracts.Person) bool {
		return one.Id != gone && one.Status == contracts.PersonStatusActive && rules.May(table.Who{Roles: one.Roles}, feature, contracts.LevelEdit, false)
	}
	if may(chosen) {
		return chosen, true
	}
	for _, role := range []contracts.Role{contracts.RoleLead, contracts.RoleOwner} {
		for _, one := range people {
			if slices.Contains(one.Roles, role) && may(one) {
				return one, true
			}
		}
	}
	return contracts.Person{}, false
}

// Deactivate signs a person out everywhere and gives what they hold to somebody.
func (s *Service) Deactivate(ctx context.Context, person contracts.Person, id string, body contracts.Deactivation) (contracts.HandedOver, error) {
	var others []string
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		others = []string{}
		p, err := store.Get[contracts.Person](st, id)
		if err != nil {
			return err
		}
		who, err := st.changesPeople(p)
		if err != nil {
			return err
		}
		if id == person.Id {
			return refuse(contracts.ErrorCodeNotAllowed, "You cannot deactivate yourself.")
		}
		if p.Status != contracts.PersonStatusActive {
			return refuse(contracts.ErrorCodeWrongStep, p.Name+" is not active.")
		}
		people, err := store.List[contracts.Person](st, store.Of{})
		if err != nil {
			return err
		}
		if onlyOne(p, contracts.RoleOwner, people) {
			return refuse(contracts.ErrorCodeWrongStep, p.Name+" is the only Owner. Make someone else an Owner first.")
		}
		i := slices.IndexFunc(people, func(one contracts.Person) bool { return one.Id == body.PersonId })
		if i < 0 || body.PersonId == id || people[i].Status != contracts.PersonStatusActive {
			return invalid("Choose an active person who takes over.")
		}
		give := func(feature contracts.Feature, object any, owner *string) error {
			to, found := heir(who.Rules, people[i], people, id, feature)
			if !found {
				return refuse(contracts.ErrorCodeWrongStep, "Nobody else may own what "+p.Name+" holds. Give somebody a role that may first.")
			}
			if to.Id != body.PersonId && !slices.Contains(others, to.Name) {
				others = append(others, to.Name)
			}
			*owner = to.Id
			return st.change(store.Change{Object: object, Before: id, After: to.Id, Note: "made " + to.Name + " the owner, because " + p.Name + " left"})
		}
		if err := st.handOver(p, give); err != nil {
			return err
		}
		for _, one := range people {
			if one.StandIn != nil && one.StandIn.PersonId == id && one.Id != id {
				one.StandIn = nil
				if err := st.save(&one); err != nil {
					return err
				}
			}
		}
		if err := st.signOutAll(id); err != nil {
			return err
		}
		p.Status, p.StandIn = contracts.PersonStatusDeactivated, nil
		p.TookOver = &contracts.TookOver{PersonId: body.PersonId, At: st.Now().UTC()}
		return st.save(&p)
	})
	return contracts.HandedOver{Others: others}, err
}

func (s *step) handOver(p contracts.Person, give func(feature contracts.Feature, object any, owner *string) error) error {
	h, err := s.heldBy(s, p.Id)
	if err != nil {
		return err
	}
	for i := range h.ideas {
		if err := give(contracts.FeatureIdeas, &h.ideas[i], &h.ideas[i].OwnerId); err != nil {
			return err
		}
	}
	for i := range h.tickets {
		if err := give(contracts.FeatureTickets, &h.tickets[i], &h.tickets[i].OwnerId); err != nil {
			return err
		}
	}
	for i := range h.releases {
		if err := give(contracts.FeatureReleases, &h.releases[i], &h.releases[i].OwnerId); err != nil {
			return err
		}
	}
	for i := range h.pages {
		if err := give(contracts.FeatureKnowledge, &h.pages[i], &h.pages[i].OwnerId); err != nil {
			return err
		}
	}
	// Their computer can no longer hand anything in, so another one goes on now
	// from what was saved last.
	for i := range h.jobs {
		why := contracts.BreakReasonPaused
		h.jobs[i].BrokeOff, h.jobs[i].LeaseUntil = &why, nil
		if err := s.save(&h.jobs[i]); err != nil {
			return err
		}
	}
	return nil
}

// signOutAll ends the sessions of a person. The one of the app on the computer of
// the server stays, so that the app still knows whose computer it is. Nobody
// gets in with it while they are not active.
func (s *step) signOutAll(id string) error {
	sessions, err := s.Sessions(id)
	if err != nil {
		return err
	}
	for _, one := range sessions {
		if one.Local {
			continue
		}
		if err := s.EndSession(one.ID); err != nil {
			return err
		}
	}
	return nil
}

// Reactivate lets a person sign in again. What was handed over stays there.
func (s *Service) Reactivate(ctx context.Context, person contracts.Person, id string) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		p, err := store.Get[contracts.Person](st, id)
		if err != nil {
			return err
		}
		if _, err := st.changesPeople(p); err != nil {
			return err
		}
		if p.Status != contracts.PersonStatusDeactivated || wasCancelled(p) {
			return refuse(contracts.ErrorCodeWrongStep, p.Name+" was not deactivated.")
		}
		p.Status, p.TookOver = contracts.PersonStatusActive, nil
		return st.save(&p)
	})
}

// invited finds somebody who was invited and has not joined.
func (s *step) invited(id string) (contracts.Person, error) {
	p, err := store.Get[contracts.Person](s, id)
	if err != nil {
		return p, err
	}
	if _, err := s.changesPeople(p); err != nil {
		return p, err
	}
	if p.Status != contracts.PersonStatusInvited {
		return p, refuse(contracts.ErrorCodeWrongStep, p.Name+" is not invited any more.")
	}
	return p, nil
}

// InviteAgain sends an invitation again, also to somebody who said no.
func (s *Service) InviteAgain(ctx context.Context, person contracts.Person, id string) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		p, err := st.invited(id)
		if err != nil {
			return err
		}
		p.Invitation = &contracts.InvitedBy{PersonId: person.Id, At: st.Now()}
		return st.save(&p)
	})
}

// CancelInvitation takes an invitation back.
func (s *Service) CancelInvitation(ctx context.Context, person contracts.Person, id string) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		p, err := st.invited(id)
		if err != nil {
			return err
		}
		if err := st.signOutAll(id); err != nil {
			return err
		}
		if p.Invitation == nil {
			p.Invitation = &contracts.InvitedBy{PersonId: person.Id, At: st.Now()}
		}
		now := st.Now()
		p.Status, p.Invitation.CancelledAt = contracts.PersonStatusDeactivated, &now
		return st.save(&p)
	})
}

// concerns tells a person that they stand in for somebody or took over from them.
func (s *Service) concerns(personID string, since time.Time, inbox *contracts.Inbox) error {
	people, err := s.teamNow(s.Store)
	if err != nil {
		return err
	}
	for _, p := range people {
		news := contracts.InboxNews{By: &p.Name, Item: contracts.InboxItem{Kind: contracts.ObjectKindPerson, Id: p.Id, Title: p.Name, OwnerId: &personID}}
		if p.StandIn != nil && p.StandIn.PersonId == personID && p.Status == contracts.PersonStatusActive {
			news.Kind, news.At, news.Why = contracts.InboxNewsKindStandsIn, p.StandIn.At, &p.StandIn.BackOn
			inbox.News = append(inbox.News, news)
		}
		if p.TookOver != nil && p.TookOver.PersonId == personID && !p.TookOver.At.Before(since) {
			news.Kind, news.At = contracts.InboxNewsKindTookOver, p.TookOver.At
			inbox.News = append(inbox.News, news)
		}
	}
	return nil
}
