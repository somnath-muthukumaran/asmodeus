package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) detailsOf(id string) contracts.AppDetails {
	e.t.Helper()
	for _, one := range want[[]contracts.AppDetails](e.t, e.send("GET", "/apps/details", nil), 200) {
		if one.App.Id == id {
			return one
		}
	}
	e.t.Fatal("the app is not there")
	return contracts.AppDetails{}
}

func (e *env) archiveApp(id string, archived bool) response {
	return e.send("PUT", "/apps/"+id+"/archived", contracts.ArchiveApp{Archived: archived})
}

func TestAppsWithTheirCode(t *testing.T) {
	e := newTeam(t)
	second, _ := testkit.App(t, e.store, "SEC", "mvp")
	one := e.detailsOf(e.app.Id)
	if len(one.Repositories) != 1 || one.Repositories[0].Id != e.repo.Id || one.Agreements == nil || one.LastActiveAt.IsZero() {
		t.Fatalf("%+v", one)
	}
	(&agents{env: e.env}).quick(contracts.TicketPathQuickFix)
	if now := e.detailsOf(e.app.Id); !now.LastActiveAt.After(one.LastActiveAt) {
		t.Error("a new ticket is no activity")
	}
	want[contracts.AppDetails](t, e.archiveApp(e.app.Id, true), 200)
	if all := want[[]contracts.AppDetails](t, e.send("GET", "/apps/details", nil), 200); all[0].App.Id != second.Id {
		t.Error("an archived app is not the last")
	}
}

func TestNameAndKeyOfAnApp(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	other, _ := testkit.App(t, a.store, "OTH", "mvp")
	set := func(id, name, key string) response {
		return a.send("PUT", "/apps/"+id, contracts.AppChange{Revision: a.detailsOf(id).App.Revision, Name: name, Key: key, DocsRepositoryId: &a.repo.Id})
	}
	now := want[contracts.AppDetails](t, set(a.app.Id, "  Pay   later ", "LAT"), 200)
	if now.App.Name != "Pay later" || now.App.Key != "LAT" || text(now.App.DocsRepositoryId) != a.repo.Id {
		t.Fatalf("%+v", now.App)
	}
	if kept := want[contracts.Ticket](t, a.send("GET", "/tickets/"+ticket.Id, nil), 200); kept.Number != ticket.Number {
		t.Error("the number of a ticket changed", kept.Number)
	}
	if next := a.quick(contracts.TicketPathQuickFix); !strings.HasPrefix(next.Number, "LAT-") {
		t.Error(next.Number)
	}
	saysIn(t, set(a.app.Id, "pay LATER", "OTH"), 400, "has this key")
	saysIn(t, set(a.app.Id, other.Name, "LAT"), 400, "has this name")
	saysIn(t, set(a.app.Id, "Pay", "L"), 400, "2 to 4 capital letters")
	saysIn(t, set(a.app.Id, strings.Repeat("a", 81), "LAT"), 400, "needs a name")
	// The old key still stands in the number of a ticket.
	first, _, _ := strings.Cut(string(ticket.Number), "-")
	change := contracts.AppChange{Revision: a.detailsOf(other.Id).App.Revision, Name: "Other", Key: first}
	saysIn(t, a.send("PUT", "/apps/"+other.Id, change), 400, "in their number")
	change.Key, change.DocsRepositoryId = "OTH", &a.repo.Id
	saysIn(t, a.send("PUT", "/apps/"+other.Id, change), 400, "a repository of this app")
	change.DocsRepositoryId, change.Revision = nil, 0
	if r := a.send("PUT", "/apps/"+other.Id, change); r.status != 409 {
		t.Error(r.status, string(r.body))
	}
}

func TestArchivingStopsAgentsAtASafePoint(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	want[contracts.AppDetails](t, a.archiveApp(a.app.Id, true), 200)
	renew := contracts.RenewJob{Delivery: d.Job.Delivery, Versions: versions}
	if !want[contracts.JobKept](t, a.send("POST", "/jobs/"+d.Job.Id+"/renew", renew, "Job-Token", d.Token), 200).Paused {
		t.Fatal("the agent goes on")
	}
	// What was done until then is still kept.
	a.breakOff(d, contracts.BreakReasonPaused)
	for _, computer := range []string{"mac", "other"} {
		if r := a.send("POST", "/jobs/take", takeCommand(computer)); r.status != 204 {
			t.Fatal("something started", string(r.body))
		}
	}
	want[contracts.AppDetails](t, a.archiveApp(a.app.Id, false), 200)
	if again := a.take("mac"); again.Job.Id != d.Job.Id || again.StageRun.ItemId != ticket.Id {
		t.Fatal("it does not go on with what was begun")
	}
}

func TestAnArchivedAppIsReadOnly(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	idea := a.idea("Pay later")
	card := testkit.Card(t, a.store, contracts.DecisionKindQuestions, contracts.ItemKindTicket, ticket.Id, []contracts.Role{"owner"})
	card.AppId = &a.app.Id
	testkit.Save(t, a.store, &card)
	waiting := func() int {
		open := 0
		for _, c := range want[contracts.Inbox](t, a.send("GET", "/inbox", nil), 200).Cards {
			if c.Decision.State == contracts.DecisionStateWaiting {
				open++
			}
		}
		if counted := want[contracts.Counts](t, a.send("GET", "/counts", nil), 200).Decisions; counted != open {
			t.Errorf("%d are counted, %d are there", counted, open)
		}
		return open
	}
	if waiting() != 1 {
		t.Fatal("no card")
	}
	want[contracts.AppDetails](t, a.archiveApp(a.app.Id, true), 200)
	if waiting() != 0 {
		t.Error("a card waits that nobody can answer")
	}
	path := contracts.TicketPathQuickFix
	revision := a.detailsOf(a.app.Id).App.Revision
	for name, r := range map[string]response{
		"a ticket":   a.send("POST", "/tickets", contracts.TicketNew{AppId: a.app.Id, Title: "A fix", Kind: contracts.TicketKindBug, Path: &path, Note: note()}),
		"an idea":    a.send("POST", "/ideas", contracts.IdeaNew{AppId: a.app.Id, Title: "One"}),
		"a cancel":   a.send("POST", "/commands/cancel", contracts.CancelCommand{CommandId: id(), ItemKind: "ticket", ItemId: ticket.Id}),
		"a pause":    a.send("POST", "/commands/pause", contracts.PauseCommand{CommandId: id(), ItemKind: "idea", ItemId: idea.Id}),
		"a name":     a.send("PUT", "/apps/"+a.app.Id, contracts.AppChange{Revision: revision, Name: "New", Key: a.app.Key}),
		"a strategy": a.send("PUT", "/apps/"+a.app.Id+"/strategy", contracts.StrategyChoice{Strategy: "mvp"}),
		"a card":     a.send("POST", "/commands/decide", contracts.DecideCommand{CommandId: id(), DecisionId: card.Id, Answer: "Yes", Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{}}),
	} {
		if r.status != 409 {
			t.Errorf("%s: %d %s", name, r.status, r.body)
		}
	}
	want[contracts.Ticket](t, a.send("GET", "/tickets/"+ticket.Id, nil), 200)
	want[contracts.AppDetails](t, a.archiveApp(a.app.Id, false), 200)
	if waiting() != 1 {
		t.Error("the card is gone")
	}
	want[contracts.Ticket](t, a.send("POST", "/tickets", contracts.TicketNew{AppId: a.app.Id, Title: "A fix", Kind: contracts.TicketKindBug, Path: &path, Note: note()}), 201)
}

func TestARepositoryThatMovedKeepsAnAppArchived(t *testing.T) {
	a := newAgents(t, "production")
	want[contracts.AppDetails](t, a.archiveApp(a.app.Id, true), 200)
	// Both test apps have their code at the same place.
	other, _ := testkit.App(t, a.store, "OTH", "mvp")
	saysIn(t, a.archiveApp(a.app.Id, false), 409, "belongs to "+other.Name+" now")
	want[contracts.AppDetails](t, a.archiveApp(other.Id, true), 200)
	want[contracts.AppDetails](t, a.archiveApp(a.app.Id, false), 200)
}

func service(name string, settings ...string) contracts.FoundRepository {
	one := foundRepository(name, "/work/shop/"+name)
	one.Run.Kind, one.Run.Start, one.Run.Settings = contracts.RunKindOpens, ptr("run"), settings
	return one
}

// shop is an app of two services, of which web calls billing.
func shop(t *testing.T) (e *env, web, billing contracts.Repository) {
	t.Helper()
	e = newEnv(t)
	call := contracts.FoundCall{Caller: "web", Called: "billing", Kind: "openapi", File: "api.yaml", Names: []string{}}
	found := []contracts.FoundRepository{service("web", "BILLING_URL", "TAX_URL"), service("billing")}
	c := e.connect("/work/shop")
	e.nextStep()
	e.reports(c.Id, contracts.ConnectionReport{Found: &found, Calls: &[]contracts.FoundCall{call}})
	body := newApp(c.Id, found...)
	body.Calls = &[]contracts.FoundCall{call}
	app := want[contracts.AppShort](t, e.send("POST", "/apps", body), 200)
	e.app.Id = app.Id
	for _, r := range e.detailsOf(app.Id).Repositories {
		if r.Name == "web" {
			web = r
		} else {
			billing = r
		}
	}
	return e, web, billing
}

func partIn(t *testing.T, one contracts.AppDetails, id string) contracts.RunPart {
	t.Helper()
	i := slices.IndexFunc(one.App.RunRecipe.Parts, func(p contracts.RunPart) bool { return p.RepositoryId == id })
	if i < 0 {
		t.Fatal("it has no part")
	}
	return one.App.RunRecipe.Parts[i]
}

func TestRepositoriesComeAndGo(t *testing.T) {
	e, web, billing := shop(t)
	tax := service("tax")
	call := contracts.FoundCall{Caller: "web", Called: "tax", Kind: "openapi", File: "tax.yaml", Names: []string{}}
	found := []contracts.FoundRepository{service("web"), tax}
	look := func() string {
		c := e.connect("/work/shop")
		e.nextStep()
		e.reports(c.Id, contracts.ConnectionReport{Found: &found, Calls: &[]contracts.FoundCall{call}})
		return c.Id
	}
	add := func(body contracts.MoreRepositories) response {
		return e.send("POST", "/apps/"+e.app.Id+"/repositories", body)
	}
	saysIn(t, add(contracts.MoreRepositories{ConnectionId: look(), Repositories: picked(found...)}), 400, "belongs to another app")
	now := want[contracts.AppDetails](t, add(contracts.MoreRepositories{ConnectionId: look(), Repositories: picked(tax), Calls: &[]contracts.FoundCall{call}}), 200)
	if len(now.Repositories) != 3 || len(now.Agreements) != 2 || len(now.App.RunRecipe.Parts) != 3 {
		t.Fatalf("%+v", now)
	}
	if needs := partIn(t, now, web.Id).Needs; needs == nil || len(*needs) != 2 {
		t.Fatalf("web does not know where both are: %+v", needs)
	}

	own := "/apps/" + e.app.Id + "/repositories/"
	ticket := (&agents{env: e}).quick(contracts.TicketPathQuickFix, billing.Id)
	saysIn(t, e.send("DELETE", own+billing.Id, nil), 409, string(ticket.Number)+" works in billing")
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/cancel", contracts.CancelCommand{CommandId: id(), ItemKind: "ticket", ItemId: ticket.Id}), 200)
	change := contracts.AppChange{Revision: e.detailsOf(e.app.Id).App.Revision, Name: "Shop", Key: "SHP", DocsRepositoryId: &billing.Id}
	want[contracts.AppDetails](t, e.send("PUT", "/apps/"+e.app.Id, change), 200)
	now = want[contracts.AppDetails](t, e.send("DELETE", own+billing.Id, nil), 200)
	if len(now.Repositories) != 2 || len(now.Agreements) != 1 || now.App.DocsRepositoryId != nil || len(*partIn(t, now, web.Id).Needs) != 1 {
		t.Fatalf("%+v", now)
	}
	refused(t, e.send("DELETE", own+billing.Id, nil), 404, contracts.ErrorCodeNotFound)
	// The pages that name old work still open.
	for _, path := range []string{"/tickets/" + ticket.Id, "/tickets", "/repositories", "/runs", "/inbox", "/designs", "/providers"} {
		if r := e.send("GET", path, nil); r.status != 200 {
			t.Errorf("%s: %d %s", path, r.status, r.body)
		}
	}
	want[contracts.AppDetails](t, e.send("DELETE", own+web.Id, nil), 200)
	for _, r := range e.detailsOf(e.app.Id).Repositories {
		saysIn(t, e.send("DELETE", own+r.Id, nil), 409, "one repository at least")
	}
	// It is free for this app or another one.
	found = []contracts.FoundRepository{service("billing")}
	want[contracts.AppDetails](t, add(contracts.MoreRepositories{ConnectionId: look(), Repositories: picked(found...)}), 200)
}

func TestHowARepositoryRunsIsCorrected(t *testing.T) {
	e, web, _ := shop(t)
	path := "/apps/" + e.app.Id + "/repositories/" + web.Id
	run := contracts.FoundRun{Kind: contracts.RunKindOpens, Start: ptr("npm start"), Test: ptr("npm test"), Settings: []string{"BILLING_URL"}}
	body := contracts.RepositoryChange{Revision: e.detailsOf(e.app.Id).App.Revision, Languages: []string{" Go", "Go", ""}, Run: run}
	now := want[contracts.AppDetails](t, e.send("PUT", path, body), 200)
	part := partIn(t, now, web.Id)
	if text(part.Start) != "npm start" || part.Needs == nil || (*part.Needs)[0].Setting != "BILLING_URL" {
		t.Fatalf("%+v", part)
	}
	for _, r := range now.Repositories {
		if r.Id == web.Id && (!slices.Equal(r.Languages, []string{"Go"}) || text(r.Commands.Test) != "npm test") {
			t.Fatalf("%+v", r)
		}
	}
	if r := e.send("PUT", path, body); r.status != 409 {
		t.Error("an old page wins", r.status)
	}
	body.Revision, body.Run.Start = now.App.Revision, nil
	saysIn(t, e.send("PUT", path, body), 400, "needs a command to start")
}

func TestAChangeOfTheMapNeedsAYes(t *testing.T) {
	e, web, billing := shop(t)
	c := want[contracts.Connection](t, e.send("POST", "/connections", contracts.ConnectCode{From: "Shop", AppId: &e.app.Id}), 200)
	work := e.nextStep()
	if len(work.Repositories) != 2 || work.Repositories[0].Place == "" || work.Repositories[0].Key != web.Id && work.Repositories[0].Key != billing.Id {
		t.Fatalf("%+v", work)
	}
	one, two := service("web"), service("billing")
	one.Key, two.Key = web.Id, billing.Id
	events := contracts.FoundCall{Caller: billing.Id, Called: web.Id, Kind: "events", File: "bus.go", Names: []string{"paid"}}
	e.reports(c.Id, contracts.ConnectionReport{Found: &[]contracts.FoundRepository{one, two}, Calls: &[]contracts.FoundCall{events}})
	before := e.detailsOf(e.app.Id)
	if len(before.Agreements) != 1 || before.Agreements[0].Kind != "openapi" {
		t.Fatal("the map changed without a yes")
	}
	made := events
	made.File = "made-up.go"
	change := contracts.CallsChange{ConnectionId: c.Id, Add: []contracts.FoundCall{made}, RemoveIds: []string{}}
	path := "/apps/" + e.app.Id + "/calls"
	saysIn(t, e.send("PUT", path, change), 400, "that were found")
	change.Add, change.RemoveIds = []contracts.FoundCall{events}, []string{before.Agreements[0].Id}
	now := want[contracts.AppDetails](t, e.send("PUT", path, change), 200)
	if len(now.Agreements) != 1 || now.Agreements[0].Kind != "events" || now.Agreements[0].Version != 1 || partIn(t, now, web.Id).Needs != nil {
		t.Fatalf("%+v", now)
	}
	// The same call about something else is the next version of it.
	events.Names = []string{"paid", "refunded"}
	want[contracts.Connection](t, e.goOn(c.Id, contracts.ConnectionStep{Do: "look"}), 200)
	if again := e.nextStep(); len(again.Repositories) != 2 {
		t.Fatalf("%+v", again)
	}
	e.reports(c.Id, contracts.ConnectionReport{Found: &[]contracts.FoundRepository{one, two}, Calls: &[]contracts.FoundCall{events}})
	change.Add, change.RemoveIds = []contracts.FoundCall{events}, []string{}
	now = want[contracts.AppDetails](t, e.send("PUT", path, change), 200)
	if len(now.Agreements) != 1 || now.Agreements[0].Version != 2 || len(*now.Agreements[0].Names) != 2 {
		t.Fatalf("%+v", now.Agreements)
	}
}

func TestATestEnvironmentNeedsAYesForItsAddress(t *testing.T) {
	e, web, billing := shop(t)
	path := "/apps/" + e.app.Id + "/repositories/" + billing.Id + "/test-environment"
	for address, why := range map[string]string{
		"billing.test":                 "is like https",
		"ftp://billing.test":           "is like https",
		"https://me:pass@billing.test": "Leave names, passwords and keys out",
		"https://billing.test?key=1":   "Leave names, passwords and keys out",
		"http://localhost:4000":        "is like https",
		"http://127.0.0.1:4000":        "is like https",
		"https://billing.test:8443":    "is like https",
		"https://10.0.0.7":             "not by a number",
		"https://billing.test/a b":     "is like https",
	} {
		saysIn(t, e.send("PUT", path, contracts.TestAddress{Address: address}), 400, why)
	}
	now := want[contracts.AppDetails](t, e.send("PUT", path, contracts.TestAddress{Address: " https://billing.test.example.com/ "}), 200)
	at := partIn(t, now, billing.Id).TestEnvironment
	if at == nil || at.Address != "https://billing.test.example.com" || at.PersonId != e.me.Id || partIn(t, now, web.Id).TestEnvironment != nil {
		t.Fatalf("%+v", at)
	}
	// It stays when the way it runs is corrected, and goes with the yes.
	body := contracts.RepositoryChange{Revision: now.App.Revision, Languages: []string{}, Run: service("billing").Run}
	now = want[contracts.AppDetails](t, e.send("PUT", "/apps/"+e.app.Id+"/repositories/"+billing.Id, body), 200)
	if partIn(t, now, billing.Id).TestEnvironment == nil {
		t.Error("the yes is gone")
	}
	now = want[contracts.AppDetails](t, e.send("DELETE", path, nil), 200)
	if partIn(t, now, billing.Id).TestEnvironment != nil {
		t.Error("the yes is still there")
	}
}

func TestPeopleOfANewApp(t *testing.T) {
	e := newTeam(t)
	c := e.looked(foundRepository("web", "/work/shop/web"))
	body := newApp(c.Id, foundRepository("web", "/work/shop/web"))
	for _, wrong := range [][]string{{e.people["developer"].Id}, {"nobody"}, {e.people["lead"].Id, e.people["lead"].Id}, {}} {
		body.PeopleIds = &wrong
		refused(t, e.send("POST", "/apps", body), 400, contracts.ErrorCodeInvalid)
	}
	body.PeopleIds = &[]string{e.people["developer"].Id, e.people["lead"].Id}
	app := want[contracts.AppShort](t, e.send("POST", "/apps", body), 200)
	if got := testkit.Get[contracts.App](t, e.store, app.Id).PeopleIds; !slices.Equal(got, *body.PeopleIds) {
		t.Fatal(got)
	}
}

func TestRequestForAnApp(t *testing.T) {
	e := newTeam(t)
	ask := contracts.AppRequest{Text: " An app for tax reports "}
	saysIn(t, e.as("admin", "POST", "/app-requests", ask), 409, "yourself")
	refused(t, e.as("developer", "POST", "/app-requests", contracts.AppRequest{Text: "  "}), 400, contracts.ErrorCodeInvalid)
	card := want[contracts.Decision](t, e.as("developer", "POST", "/app-requests", ask), 200)
	if card.Reason != "An app for tax reports" || !slices.Equal(card.MayDecide, []contracts.Role{"owner", "admin"}) {
		t.Fatalf("%+v", card)
	}
	saysIn(t, e.as("developer", "POST", "/app-requests", ask), 409, "still waits")
	inbox := func(role contracts.Role) contracts.Inbox {
		return want[contracts.Inbox](t, e.as(role, "GET", "/inbox", nil), 200)
	}
	for role, sees := range map[contracts.Role]int{"owner": 1, "admin": 1, "developer": 1, "qa": 0} {
		if got := len(inbox(role).Cards); got != sees {
			t.Errorf("%s sees %d", role, got)
		}
	}
	answer := contracts.SendBackCommand{CommandId: id(), DecisionId: card.Id, Note: "We have one", Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{}}
	refused(t, e.as("developer", "POST", "/commands/send-back", answer), 403, contracts.ErrorCodeNotAllowed)
	want[contracts.CommandAnswer](t, e.as("admin", "POST", "/commands/send-back", answer), 200)
	if len(inbox("developer").News) != 0 {
		t.Error("the answer can still be taken back")
	}
	e.due(time.Minute)
	news := inbox("developer").News
	if len(news) != 1 || news[0].Kind != contracts.InboxNewsKindAppDeclined || text(news[0].Why) != "We have one" || text(news[0].By) != e.people["admin"].Name {
		t.Fatalf("%+v", news)
	}
	again := want[contracts.Decision](t, e.as("developer", "POST", "/app-requests", ask), 200)
	want[contracts.CommandAnswer](t, e.as("owner", "POST", "/commands/decide", contracts.DecideCommand{CommandId: id(), DecisionId: again.Id, Answer: "yes", Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{}}), 200)
	e.due(time.Minute)
	if news = inbox("developer").News; len(news) != 2 || news[1].Kind != contracts.InboxNewsKindAppAgreed {
		t.Fatalf("%+v", news)
	}
}
