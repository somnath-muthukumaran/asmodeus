package api

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *team) id(role contracts.Role) string { return e.people[role].Id }

func (e *team) role(as, of, to contracts.Role) response {
	e.t.Helper()
	return e.as(as, "PATCH", "/people/"+e.id(of), contracts.PersonChange{Role: &to})
}

func (e *team) leaves(as, who, to contracts.Role) response {
	e.t.Helper()
	return e.as(as, "POST", "/people/"+e.id(who)+"/deactivate", contracts.Deactivation{PersonId: e.id(to)})
}

func (e *team) standsIn(as, away, by contracts.Role, days int) response {
	e.t.Helper()
	day := e.service.Now().UTC().AddDate(0, 0, days).Format(time.DateOnly)
	return e.as(as, "PUT", "/people/"+e.id(away)+"/stand-in", contracts.StandInChange{PersonId: e.id(by), BackOn: day})
}

func fine(t *testing.T, got response) {
	t.Helper()
	if got.status != 204 {
		t.Fatalf("%d %s", got.status, got.body)
	}
}

// oneOwner leaves the person with the role as the only Owner.
func (e *team) oneOwner() {
	e.t.Helper()
	fine(e.t, e.as("owner", "PATCH", "/people/"+e.me.Id, contracts.PersonChange{Role: new(contracts.RoleQa)}))
}

func TestRoles(t *testing.T) {
	e := newTeam(t)
	// Nobody changes their own role, also not an Owner.
	refused(t, e.role("owner", "owner", "lead"), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.role("admin", "admin", "lead"), 403, contracts.ErrorCodeNotAllowed)
	// An Admin makes nobody an Owner, and does nothing to one.
	refused(t, e.role("admin", "qa", "owner"), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.role("admin", "owner", "qa"), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.leaves("admin", "owner", "lead"), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.standsIn("admin", "owner", "admin", 3), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.role("lead", "qa", "design"), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.role("owner", "qa", "boss"), 400, contracts.ErrorCodeInvalid)

	// The change works at once, in a session that is open.
	refused(t, e.as("qa", "GET", "/people/details", nil), 403, contracts.ErrorCodeNotAllowed)
	fine(t, e.role("owner", "qa", "admin"))
	want[contracts.PeopleList](t, e.as("qa", "GET", "/people/details", nil), 200)

	refused(t, e.role("owner", "lead", "qa"), 409, contracts.ErrorCodeWrongStep)
	fine(t, e.role("owner", "design", "lead"))
	fine(t, e.role("owner", "lead", "qa"))

	e.oneOwner()
	fine(t, e.role("owner", "developer", "owner"))
	fine(t, e.role("developer", "owner", "design"))
	refused(t, e.role("owner", "developer", "qa"), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.role("developer", "developer", "qa"), 403, contracts.ErrorCodeNotAllowed)

	var said []string
	for _, entry := range e.activity("developer", "?kind=people") {
		if entry.Setting != nil && entry.Setting.Setting == contracts.SettingKeyPersonRole {
			said = append(said, entry.About.Name)
			if entry.Needs != nil {
				t.Error("a role can be set back from the activity")
			}
		}
	}
	if len(said) != 6 || said[0] != "The owner" {
		t.Errorf("%v", said)
	}
}

func TestTheLastOwnerStays(t *testing.T) {
	e := newTeam(t)
	e.oneOwner()
	// Whoever else may change people cannot take the last Owner away.
	for _, got := range []response{e.role("admin", "owner", "qa"), e.leaves("admin", "owner", "lead"), e.leaves("owner", "owner", "lead"), e.role("owner", "owner", "qa")} {
		refused(t, got, 403, contracts.ErrorCodeNotAllowed)
	}
	if p := testkit.Get[contracts.Person](t, e.store, e.id("owner")); p.Status != "active" || p.Roles[0] != "owner" {
		t.Fatalf("%+v", p)
	}
}

func TestAppsOfAPerson(t *testing.T) {
	e := newTeam(t)
	other, _ := testkit.App(t, e.store, "OTH", "production")
	apps := func(ids ...string) response {
		return e.as("admin", "PATCH", "/people/"+e.id("qa"), contracts.PersonChange{AppIds: new(append([]string{}, ids...))})
	}
	refused(t, apps(), 400, contracts.ErrorCodeInvalid)
	refused(t, apps("nothing"), 400, contracts.ErrorCodeInvalid)
	refused(t, apps(other.Id, other.Id), 400, contracts.ErrorCodeInvalid)
	fine(t, apps(e.app.Id, other.Id))
	fine(t, apps(other.Id))
	if in := testkit.Get[contracts.App](t, e.store, other.Id).PeopleIds; !slices.Contains(in, e.id("qa")) {
		t.Error(in)
	}
	if in := testkit.Get[contracts.App](t, e.store, e.app.Id).PeopleIds; slices.Contains(in, e.id("qa")) {
		t.Error(in)
	}
	for _, row := range want[contracts.PeopleList](t, e.as("admin", "GET", "/people/details", nil), 200).People {
		if row.Id == e.id("qa") && !slices.Equal(row.AppIds, []string{other.Id}) {
			t.Errorf("%+v", row)
		}
	}
}

func TestSomebodyLeaves(t *testing.T) {
	e := newTeam(t)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	idea, ticket, done := e.ideaOf("product", "in_build"), e.ticketOf("product"), e.ticketOf("product")
	done.State = contracts.TicketStateCancelled
	testkit.Save(t, e.store, &done)
	draft := testkit.Get[contracts.Idea](t, e.store, want[contracts.Idea](t, e.as("product", "POST", "/ideas", contracts.IdeaNew{AppId: e.app.Id, Title: "Mine"}), 201).Id)
	card := testkit.Card(t, e.store, "what", "idea", idea.Id, []contracts.Role{"product"})
	holds := want[contracts.PersonHolds](t, e.as("admin", "GET", "/people/"+e.id("product")+"/holds", nil), 200)
	if len(holds.Decisions) != 1 || len(holds.Tickets) != 1 || len(holds.Ideas) != 1 || holds.Ideas[0].Title != idea.Title || slices.Contains(holds.Successors, e.id("product")) {
		t.Fatalf("%+v", holds)
	}
	// Everybody may ask about themselves, and about nobody else.
	want[contracts.PersonHolds](t, e.as("product", "GET", "/people/"+e.id("product")+"/holds", nil), 200)
	refused(t, e.as("qa", "GET", "/people/"+e.id("product")+"/holds", nil), 403, contracts.ErrorCodeNotAllowed)

	run := contracts.StageRun{ItemKind: "ticket", ItemId: ticket.Id, Stage: "build", Attempt: 1, State: "waiting"}
	testkit.Save(t, e.store, &run)
	until, mac, who := e.service.Now().Add(time.Minute), "Mac", e.id("product")
	job := contracts.Job{StageRunId: run.Id, Size: "standard", Attempt: 1, Delivery: 1, Computer: &mac, PersonId: &who, LeaseUntil: &until}
	testkit.Save(t, e.store, &job)
	if err := setSession(e.env, "second computer", e.id("product")); err != nil {
		t.Fatal(err)
	}
	conn := e.dial(ctx, "", &websocket.DialOptions{Subprotocols: []string{"asmodeus", "bearer.product"}})
	fine(t, e.standsIn("lead", "lead", "product", 3))

	refused(t, e.leaves("qa", "product", "lead"), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.leaves("admin", "admin", "lead"), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.leaves("admin", "product", "product"), 400, contracts.ErrorCodeInvalid)
	// A Developer may own neither, so the Lead gets them.
	over := want[contracts.HandedOver](t, e.leaves("admin", "product", "developer"), 200)
	if !slices.Equal(over.Others, []string{"The lead"}) {
		t.Fatalf("%+v", over)
	}
	if got := testkit.Get[contracts.Ticket](t, e.store, ticket.Id).OwnerId; got != e.id("lead") {
		t.Error("the ticket belongs to", got)
	}
	if got := testkit.Get[contracts.Idea](t, e.store, idea.Id).OwnerId; got != e.id("lead") {
		t.Error("the idea belongs to", got)
	}
	// What is over, and what only they have seen, stays.
	if testkit.Get[contracts.Ticket](t, e.store, done.Id).OwnerId != who || testkit.Get[contracts.Idea](t, e.store, draft.Id).OwnerId != who {
		t.Error("something else was handed over")
	}
	if got := testkit.Get[contracts.Job](t, e.store, job.Id); got.BrokeOff == nil || got.LeaseUntil != nil {
		t.Errorf("%+v", got)
	}
	if testkit.Get[contracts.Person](t, e.store, e.id("lead")).StandIn != nil {
		t.Error("they still stand in for somebody")
	}
	// Signed out on every computer, and what was open closes.
	for _, token := range []string{"product", "second computer"} {
		e.token = token
		refused(t, e.send("GET", "/me", nil), 401, contracts.ErrorCodeNotSignedIn)
	}
	for {
		if _, _, err := conn.Read(ctx); err != nil {
			if websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
				t.Error(err)
			}
			break
		}
	}
	// Nobody else is Product, so the decision waits for the Owners.
	if got := e.waits(card.Id); !slices.Contains(got, contracts.RoleOwner) {
		t.Error("the decision waits for", got)
	}
	heard := false
	for _, n := range want[contracts.Inbox](t, e.as("developer", "GET", "/inbox", nil), 200).News {
		heard = heard || n.Kind == contracts.InboxNewsKindTookOver && *n.By == "The product"
	}
	if !heard {
		t.Error("who takes over does not hear of it")
	}

	refused(t, e.leaves("admin", "product", "lead"), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.role("admin", "product", "qa"), 409, contracts.ErrorCodeWrongStep)
	fine(t, e.as("admin", "POST", "/people/"+e.id("product")+"/reactivate", nil))
	refused(t, e.as("admin", "POST", "/people/"+e.id("product")+"/reactivate", nil), 409, contracts.ErrorCodeWrongStep)
	if testkit.Get[contracts.Ticket](t, e.store, ticket.Id).OwnerId != e.id("lead") {
		t.Error("the ticket went back")
	}
	// The old sessions stay ended.
	refused(t, e.as("product", "GET", "/me", nil), 401, contracts.ErrorCodeNotSignedIn)
}

func TestAStandInDecides(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("qa", "requirements")
	first, second := testkit.Card(t, e.store, "what", "idea", idea.Id, []contracts.Role{"product"}), testkit.Card(t, e.store, "plan_price", "idea", idea.Id, []contracts.Role{"product"})

	refused(t, e.standsIn("lead", "product", "lead", 3), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.standsIn("product", "product", "product", 3), 400, contracts.ErrorCodeInvalid)
	refused(t, e.standsIn("product", "product", "lead", 0), 400, contracts.ErrorCodeInvalid)
	refused(t, e.standsIn("product", "product", "lead", 400), 400, contracts.ErrorCodeInvalid)
	refused(t, e.as("product", "PUT", "/people/"+e.id("product")+"/stand-in", contracts.StandInChange{PersonId: e.id("lead"), BackOn: "soon"}), 400, contracts.ErrorCodeInvalid)
	// Developers do not see ideas this early, and standing in does not open them.
	refused(t, e.standsIn("product", "product", "developer", 3), 400, contracts.ErrorCodeInvalid)
	holds := want[contracts.PersonHolds](t, e.as("product", "GET", "/people/"+e.id("product")+"/holds", nil), 200)
	if slices.Contains(holds.StandIns, e.id("developer")) || !slices.Contains(holds.StandIns, e.id("lead")) || !slices.Contains(holds.Successors, e.id("developer")) {
		t.Fatalf("%+v", holds)
	}

	refused(t, e.as("lead", "POST", "/commands/decide", seen(first)), 403, contracts.ErrorCodeNotAllowed)
	fine(t, e.standsIn("product", "product", "lead", 2))
	if got := e.waits(first.Id); !slices.Equal(got, []contracts.Role{"lead", "product"}) {
		t.Fatal(got)
	}
	want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/decide", seen(first)), 200)
	signed := testkit.Get[contracts.Decision](t, e.store, first.Id).Signatures
	if len(signed) != 1 || signed[0].PersonId != e.id("lead") || signed[0].StandingInFor == nil || *signed[0].StandingInFor != e.id("product") {
		t.Fatalf("%+v", signed)
	}
	if got := e.activity("lead", "?kind=decisions"); len(got) != 1 || got[0].StandingInForId == nil || *got[0].StandingInForId != e.id("product") {
		t.Errorf("%+v", got)
	}
	heard := false
	for _, n := range want[contracts.Inbox](t, e.as("lead", "GET", "/inbox", nil), 200).News {
		heard = heard || n.Kind == contracts.InboxNewsKindStandsIn && *n.By == "The product"
	}
	if !heard {
		t.Error("the stand-in does not hear of it")
	}

	// On the day they are back it is over, without anybody doing something.
	e.later(48 * time.Hour)
	if got := e.waits(second.Id); !slices.Equal(got, []contracts.Role{"product"}) {
		t.Error(got)
	}
	refused(t, e.as("lead", "POST", "/commands/decide", seen(second)), 403, contracts.ErrorCodeNotAllowed)

	// It can also end earlier, and an Admin may name one for others.
	fine(t, e.standsIn("admin", "product", "lead", 5))
	refused(t, e.as("lead", "DELETE", "/people/"+e.id("product")+"/stand-in", nil), 403, contracts.ErrorCodeNotAllowed)
	fine(t, e.as("product", "DELETE", "/people/"+e.id("product")+"/stand-in", nil))
	refused(t, e.as("lead", "POST", "/commands/decide", seen(second)), 403, contracts.ErrorCodeNotAllowed)
}

func TestInvitations(t *testing.T) {
	e := newTells(t, "2030-05-15 12:00")
	lee := "lee@example.com"
	invite := func(role contracts.InviteRole, apps *[]string) response {
		return e.as("admin", "POST", "/people/invites", contracts.InvitePeople{Invites: []contracts.Invite{{Email: lee, Role: role, AppIds: apps}}})
	}
	refused(t, invite("qa", &[]string{}), 400, contracts.ErrorCodeInvalid)
	refused(t, invite("qa", &[]string{"nothing"}), 400, contracts.ErrorCodeInvalid)
	p := want[[]contracts.PersonShort](t, invite("qa", &[]string{e.app.Id}), 200)[0]
	path := "/people/" + p.Id
	mailed := func() (n int) {
		for _, one := range e.emails() {
			if one.to == lee {
				n++
				if !strings.Contains(one.text, "https://team.example.com") || !strings.Contains(one.subject, "The admin invites you to Us") || strings.Contains(one.text, "Settings") {
					t.Errorf("%+v", one)
				}
			}
		}
		return n
	}
	if mailed() != 1 || mailed() != 0 {
		t.Error("an invitation goes out once")
	}
	role := contracts.RoleAdmin
	refused(t, e.as("owner", "PATCH", path, contracts.PersonChange{Role: &role}), 409, contracts.ErrorCodeWrongStep)
	role = contracts.RoleDesign
	fine(t, e.as("admin", "PATCH", path, contracts.PersonChange{Role: &role}))
	refused(t, e.as("lead", "POST", path+"/invitation", nil), 403, contracts.ErrorCodeNotAllowed)
	e.later(time.Hour)
	fine(t, e.as("admin", "POST", path+"/invitation", nil))
	if mailed() != 1 {
		t.Error("sent again, and it does not go out")
	}
	details := func() (found []contracts.PersonRow) {
		for _, row := range want[contracts.PeopleList](t, e.as("admin", "GET", "/people/details", nil), 200).People {
			if row.Id == p.Id {
				found = append(found, row)
			}
		}
		return found
	}
	if got := details(); len(got) != 1 || got[0].InvitedAt == nil || got[0].Status != "invited" || got[0].Roles[0] != "design" {
		t.Fatalf("%+v", got)
	}

	fine(t, e.as("admin", "DELETE", path+"/invitation", nil))
	refused(t, e.as("admin", "DELETE", path+"/invitation", nil), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.as("admin", "POST", path+"/invitation", nil), 409, contracts.ErrorCodeWrongStep)
	// Taking an invitation back is no way to let somebody in.
	refused(t, e.as("admin", "POST", path+"/reactivate", nil), 409, contracts.ErrorCodeWrongStep)
	if len(details()) != 0 || mailed() != 0 {
		t.Error("still there after the invitation was taken back")
	}
	if again := want[[]contracts.PersonShort](t, invite("lead", nil), 200); again[0].Id != p.Id || again[0].Status != "invited" || again[0].Roles[0] != "lead" || len(details()) != 1 {
		t.Fatalf("%+v", again)
	}
	refused(t, e.as("admin", "DELETE", "/people/"+e.id("qa")+"/invitation", nil), 409, contracts.ErrorCodeWrongStep)
}

// The app on the computer of the server stays with its person, whatever becomes
// of their role.
func TestTheAppStaysWithItsPerson(t *testing.T) {
	e := newTeam(t)
	folder := t.TempDir()
	first, second := strings.Repeat("a", 43), strings.Repeat("b", 43)
	if err := e.service.SetUp(t.Context(), folder, first); err != nil {
		t.Fatal(err)
	}
	e.token = first
	mine := want[contracts.Me](t, e.send("GET", "/me", nil), 200).Person.Id
	fine(t, e.as("owner", "PATCH", "/people/"+mine, contracts.PersonChange{Role: new(contracts.RoleQa)}))
	if err := e.service.SetUp(t.Context(), folder, second); err != nil {
		t.Fatal(err)
	}
	e.token = second
	if me := want[contracts.Me](t, e.send("GET", "/me", nil), 200).Person; me.Id != mine || me.Roles[0] != "qa" {
		t.Fatalf("%+v", me)
	}
	// Not active, they get in with no session, and as nobody else.
	want[contracts.HandedOver](t, e.as("owner", "POST", "/people/"+mine+"/deactivate", contracts.Deactivation{PersonId: e.id("lead")}), 200)
	refused(t, e.send("GET", "/me", nil), 401, contracts.ErrorCodeNotSignedIn)
	if err := e.service.SetUp(t.Context(), folder, first); err != nil {
		t.Fatal(err)
	}
	e.token = first
	refused(t, e.send("GET", "/me", nil), 401, contracts.ErrorCodeNotSignedIn)
	sessions, err := e.store.Sessions(e.id("owner"))
	if err != nil || slices.ContainsFunc(sessions, func(one store.Session) bool { return one.Local }) {
		t.Errorf("%+v, %v", sessions, err)
	}
}

// A link that was sent before somebody was deactivated opens nothing.
func TestALinkOfSomebodyWhoLeft(t *testing.T) {
	s := newSigns(t)
	kim := s.invite("kim@example.com")
	token := s.session("kim@example.com")
	fine(t, s.with(token, "POST", "/invitations/"+kim.Id, contracts.InvitationAnswer{Joins: true}))
	started := want[contracts.SignInStarted](t, s.start("email", "kim@example.com"), 201)
	_, link := s.mailed("kim@example.com")
	want[contracts.HandedOver](t, s.as("owner", "POST", "/people/"+kim.Id+"/deactivate", contracts.Deactivation{PersonId: s.id("lead")}), 200)
	if got := s.finish(started.Secret, link); got.status == 200 && want[contracts.SignedIn](t, got, 200).Session != nil {
		refused(t, s.with(*want[contracts.SignedIn](t, got, 200).Session, "GET", "/me", nil), 403, contracts.ErrorCodeNotAllowed)
	}
	refused(t, s.with(token, "GET", "/me", nil), 401, contracts.ErrorCodeNotSignedIn)
}
