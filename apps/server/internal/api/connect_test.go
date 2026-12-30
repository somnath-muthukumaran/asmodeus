package api

import (
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func foundRepository(key, place string) contracts.FoundRepository {
	return contracts.FoundRepository{
		Key: key, Name: key, Place: place, Git: "ready", MainBranch: ptr("main"), Commit: ptr("c0ffee-" + key),
		Languages: []string{"Go"}, ProtectedFiles: []string{".env*"}, HasRules: false, Rules: ptr("# Rules\nTest first."),
		Run:     contracts.FoundRun{Kind: "opens", Start: ptr("npm start"), Address: ptr("http://localhost:{port}"), Settings: []string{"API_URL"}, Test: ptr("npm test")},
		Missing: []contracts.MissingTool{},
	}
}

func (e *env) connect(from string) contracts.Connection {
	e.t.Helper()
	return want[contracts.Connection](e.t, e.send("POST", "/connections", contracts.ConnectCode{From: from}), 200)
}

func (e *env) nextStep() contracts.ConnectionWork {
	e.t.Helper()
	return want[contracts.ConnectionWork](e.t, e.send("POST", "/connections/take", nil), 200)
}

func (e *env) nothingToDo() {
	e.t.Helper()
	if r := e.send("POST", "/connections/take", nil); r.status != 204 {
		e.t.Fatalf("%d %s", r.status, r.body)
	}
}

func (e *env) reports(id string, body contracts.ConnectionReport) contracts.Connection {
	e.t.Helper()
	return want[contracts.Connection](e.t, e.send("PUT", "/connections/"+id+"/report", body), 200)
}

func (e *env) goOn(id string, step contracts.ConnectionStep) response {
	e.t.Helper()
	return e.send("POST", "/connections/"+id, step)
}

func (e *env) connection(id string) contracts.Connection {
	e.t.Helper()
	return want[contracts.Connection](e.t, e.send("GET", "/connections/"+id, nil), 200)
}

// looked is a connection with what was found in it.
func (e *env) looked(found ...contracts.FoundRepository) contracts.Connection {
	e.t.Helper()
	c := e.connect("/work/shop")
	e.nextStep()
	return e.reports(c.Id, contracts.ConnectionReport{Found: &found})
}

func picked(found ...contracts.FoundRepository) []contracts.ChosenRepository {
	all := []contracts.ChosenRepository{}
	for _, one := range found {
		all = append(all, contracts.ChosenRepository{Key: one.Key, Run: one.Run})
	}
	return all
}

func newApp(connection string, found ...contracts.FoundRepository) contracts.NewApp {
	return contracts.NewApp{Name: "Shop", Key: "SHP", Strategy: "mvp", ConnectionId: connection, Repositories: picked(found...)}
}

func TestConnectingAndMakingAnApp(t *testing.T) {
	e := newEnv(t)
	web, server, other := foundRepository("web", "/work/shop/web"), foundRepository("server", "/work/shop/server"), foundRepository("old", "/code/")
	server.Git, server.Commit, server.MainBranch = "none", nil, nil
	server.HasRules, server.HasTests = true, false
	server.Run = contracts.FoundRun{Kind: "tests_only", Settings: []string{}}
	web.Rules = ptr("password = hunter2hunter2")

	c := e.connect(" /work/shop ")
	if c.State != "looking" || c.From != "/work/shop" || len(c.Repositories) != 0 {
		t.Fatalf("%+v", c)
	}
	refused(t, e.goOn(c.Id, contracts.ConnectionStep{Do: "look"}), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.send("PUT", "/connections/"+c.Id+"/report", contracts.ConnectionReport{Found: &[]contracts.FoundRepository{}}), 409, contracts.ErrorCodeWrongStep)
	if work := e.nextStep(); work.Do != "look" || work.From != "/work/shop" || work.Id != c.Id {
		t.Fatalf("%+v", work)
	}
	e.nothingToDo()
	refused(t, e.send("PUT", "/connections/"+c.Id+"/report", contracts.ConnectionReport{}), 400, contracts.ErrorCodeInvalid)
	got := e.reports(c.Id, contracts.ConnectionReport{Found: &[]contracts.FoundRepository{web, server, other}})
	if got.State != "found" || len(got.Repositories) != 3 {
		t.Fatalf("%+v", got)
	}
	if got.Repositories[2].BelongsTo == nil || *got.Repositories[2].BelongsTo != e.app.Id || got.Repositories[0].BelongsTo != nil {
		t.Fatalf("whose it is: %+v", got.Repositories)
	}
	if strings.Contains(*got.Repositories[0].Rules, "hunter2") {
		t.Fatal(*got.Repositories[0].Rules)
	}
	web = got.Repositories[0]

	refused(t, e.goOn(c.Id, contracts.ConnectionStep{Do: "start", Run: &[]contracts.ChosenRepository{{Key: "server", Run: server.Run}}}), 400, contracts.ErrorCodeInvalid)
	refused(t, e.goOn(c.Id, contracts.ConnectionStep{Do: "stop"}), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.goOn(c.Id, contracts.ConnectionStep{Do: "begin_git", Key: ptr("web")}), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.goOn(c.Id, contracts.ConnectionStep{Do: "save_changes", Key: ptr("web")}), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.goOn(c.Id, contracts.ConnectionStep{Do: "begin_git", Key: ptr("none")}), 400, contracts.ErrorCodeInvalid)
	changing := want[contracts.Connection](t, e.goOn(c.Id, contracts.ConnectionStep{Do: "begin_git", Key: ptr("server")}), 200)
	if changing.State != "changing" {
		t.Fatalf("%+v", changing)
	}
	if work := e.nextStep(); work.Do != "begin_git" || len(work.Repositories) != 1 || work.Repositories[0].Key != "server" {
		t.Fatalf("%+v", work)
	}
	server.Git, server.Commit, server.MainBranch, server.Unsaved = "ready", ptr("beef"), ptr("main"), 2
	got = e.reports(c.Id, contracts.ConnectionReport{Found: &[]contracts.FoundRepository{server}})
	if got.State != "found" || len(got.Repositories) != 3 || got.Repositories[1].Git != "ready" {
		t.Fatalf("%+v", got)
	}
	want[contracts.Connection](t, e.goOn(c.Id, contracts.ConnectionStep{Do: "save_changes", Key: ptr("server")}), 200)
	e.nextStep()
	if got = e.reports(c.Id, contracts.ConnectionReport{Saved: ptr("unsaved-work")}); got.State != "found" || *got.Saved != "unsaved-work" {
		t.Fatalf("%+v", got)
	}

	run := web.Run
	run.Start = ptr("npm run dev")
	step := contracts.ConnectionStep{Do: "start", Run: &[]contracts.ChosenRepository{{Key: "server", Run: server.Run}, {Key: "web", Run: run}}}
	if got = want[contracts.Connection](t, e.goOn(c.Id, step), 200); got.State != "starting" {
		t.Fatalf("%+v", got)
	}
	work := e.nextStep()
	if work.Do != "start" || len(work.Repositories) != 2 || work.Repositories[0].Key != "server" || *work.Repositories[1].Run.Start != "npm run dev" ||
		work.Repositories[1].Place != "/work/shop/web" || *work.Repositories[1].Commit != "c0ffee-web" {
		t.Fatalf("%+v", work)
	}
	report := contracts.StartReport{Doing: ptr("Installing"), Parts: []contracts.StartedPart{{Key: "web", Went: "waiting"}}}
	if got = e.reports(c.Id, contracts.ConnectionReport{Start: &report}); got.State != "starting" {
		t.Fatalf("%+v", got)
	}
	refused(t, e.goOn(c.Id, step), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.send("PUT", "/connections/"+c.Id+"/report", contracts.ConnectionReport{Start: &contracts.StartReport{Parts: []contracts.StartedPart{{Key: "old", Went: "ran"}}}}), 400, contracts.ErrorCodeInvalid)
	report = contracts.StartReport{Done: true, Parts: []contracts.StartedPart{
		{Key: "server", Went: "ran"},
		{Key: "web", Went: "started", Tests: &contracts.MainTests{Outcome: "failed", Failed: []string{"pays in parts"}}},
	}}
	if got = e.reports(c.Id, contracts.ConnectionReport{Start: &report}); got.State != "started" || len(got.Start.Parts) != 2 {
		t.Fatalf("%+v", got)
	}

	body := newApp(c.Id, server, web)
	body.Repositories[1].Run = run
	body.AddRules, body.AddTests = &[]string{"server", "web"}, ptr(true)
	made := want[contracts.AppShort](t, e.send("POST", "/apps", body), 200)
	if made.Name != "Shop" || string(made.Key) != "SHP" || len(made.Repositories) != 2 || made.Repositories[0].Name != "server" {
		t.Fatalf("%+v", made)
	}
	app := testkit.Get[contracts.App](t, e.store, made.Id)
	if app.AskBeforeWork == nil || !*app.AskBeforeWork || !slices.Equal(app.PeopleIds, []string{e.me.Id}) || len(app.RunRecipe.Parts) != 2 ||
		app.RunRecipe.Parts[1].RepositoryId != made.Repositories[1].Id || *app.RunRecipe.Parts[1].Start != "npm run dev" ||
		*app.RunRecipe.Parts[1].Tests != "npm test" {
		t.Fatalf("%+v", app)
	}
	repository := want[contracts.Repository](t, e.send("GET", "/repositories/"+made.Repositories[1].Id, nil), 200)
	if repository.Place != "/work/shop/web" || repository.MainBranch != "main" || *repository.LastGoodCommit != "c0ffee-web" ||
		*repository.Commands.Test != "npm test" || *repository.Commands.Start != "npm run dev" ||
		!slices.Equal(repository.ProtectedFiles, []string{".env*"}) || !slices.Equal(*repository.FailingTests, []string{"pays in parts"}) {
		t.Fatalf("%+v", repository)
	}
	tickets := testkit.List[contracts.Ticket](t, e.store)
	if len(tickets) != 1 || tickets[0].AppId != made.Id || tickets[0].Kind != "small_change" || *tickets[0].Path != "quick_fix" ||
		tickets[0].Title != "Add a small basic set of tests" || tickets[0].State != "ready_for_plan" ||
		tickets[0].Repositories[0].RepositoryId != made.Repositories[0].Id {
		t.Fatalf("%+v", tickets)
	}
	if len(testkit.List[contracts.Job](t, e.store)) != 0 || len(testkit.List[contracts.Document](t, e.store)) != 1 {
		t.Fatal("the ticket has a note and is not started")
	}
	if stop := e.nextStep(); stop.Do != "stop" || stop.Id != c.Id {
		t.Fatalf("%+v", stop)
	}
	// The one with rules of its own keeps them.
	if rules := e.nextStep(); rules.Do != "add_rules" || len(rules.Repositories) != 1 || rules.Repositories[0].Key != "web" {
		t.Fatalf("%+v", rules)
	}
	e.nothingToDo()
	refused(t, e.send("GET", "/connections/"+c.Id, nil), 404, contracts.ErrorCodeNotFound)

	events := e.latest()
	for i := range 2 {
		if i == 1 {
			e.restart()
		}
		if again := want[contracts.AppShort](t, e.send("POST", "/apps", body), 200); !reflect.DeepEqual(again, made) {
			t.Fatalf("%+v", again)
		}
	}
	if e.latest() != events {
		t.Fatal("sent again changed something")
	}
	e.nothingToDo()
}

func TestWhatIsRefusedMakesNoApp(t *testing.T) {
	e := newEnv(t)
	web, bare, taken := foundRepository("web", "/work/web"), foundRepository("bare", "/work/bare"), foundRepository("taken", "/code")
	bare.Git, bare.Commit = "empty", nil
	c := e.looked(web, bare, taken)
	good := newApp(c.Id, web)
	run := func(change func(*contracts.FoundRun)) []contracts.ChosenRepository {
		changed := web.Run
		changed.Settings = slices.Clone(changed.Settings)
		change(&changed)
		return []contracts.ChosenRepository{{Key: "web", Run: changed}}
	}
	cases := map[string]func(*contracts.NewApp){
		"taken name":       func(a *contracts.NewApp) { a.Name = "app pay" },
		"taken key":        func(a *contracts.NewApp) { a.Key = "PAY" },
		"small key":        func(a *contracts.NewApp) { a.Key = "shp" },
		"long key":         func(a *contracts.NewApp) { a.Key = "SHOPS" },
		"reserved key":     func(a *contracts.NewApp) { a.Key = "IDEA" },
		"unknown strategy": func(a *contracts.NewApp) { a.Strategy = "fast" },
		"nothing chosen":   func(a *contracts.NewApp) { a.Repositories = []contracts.ChosenRepository{} },
		"unknown key":      func(a *contracts.NewApp) { a.Repositories = picked(foundRepository("none", "/x")) },
		"doubled key":      func(a *contracts.NewApp) { a.Repositories = picked(web, web) },
		"no commit":        func(a *contracts.NewApp) { a.Repositories = picked(bare) },
		"of another app":   func(a *contracts.NewApp) { a.Repositories = picked(taken) },
		"no start":         func(a *contracts.NewApp) { a.Repositories = run(func(r *contracts.FoundRun) { r.Start = nil }) },
		"far address": func(a *contracts.NewApp) {
			a.Repositories = run(func(r *contracts.FoundRun) { r.Address = ptr("http://example.com:{port}") })
		},
		"fixed port": func(a *contracts.NewApp) {
			a.Repositories = run(func(r *contracts.FoundRun) { r.Address = ptr("http://localhost:3000") })
		},
		"port setting": func(a *contracts.NewApp) {
			a.Repositories = run(func(r *contracts.FoundRun) { r.Settings = []string{"PORT"} })
		},
		"odd setting": func(a *contracts.NewApp) {
			a.Repositories = run(func(r *contracts.FoundRun) { r.Settings = []string{"A=1"} })
		},
		"setting twice": func(a *contracts.NewApp) {
			a.Repositories = run(func(r *contracts.FoundRun) { r.Database = &contracts.RunDatabase{Kind: "postgres", Setting: "API_URL"} })
		},
		"rules of another": func(a *contracts.NewApp) { a.AddRules = &[]string{"bare"} },
	}
	events := e.latest()
	for name, change := range cases {
		body := good
		change(&body)
		if r := e.send("POST", "/apps", body); r.status != 400 {
			t.Errorf("%s: %d %s", name, r.status, r.body)
		}
	}
	if e.latest() != events || len(testkit.List[contracts.App](t, e.store)) != 1 || len(testkit.List[contracts.Repository](t, e.store)) != 1 {
		t.Fatal("a refused app left something")
	}
	refused(t, e.send("POST", "/apps", newApp("none", web)), 404, contracts.ErrorCodeNotFound)
	// Without a start first, nothing is known of the tests.
	made := want[contracts.AppShort](t, e.send("POST", "/apps", good), 200)
	repository := testkit.Get[contracts.Repository](t, e.store, made.Repositories[0].Id)
	if repository.FailingTests != nil || *repository.LastGoodCommit != "c0ffee-web" {
		t.Fatalf("%+v", repository)
	}
	if len(testkit.List[contracts.Ticket](t, e.store)) != 0 {
		t.Fatal("a ticket that nobody asked for")
	}
	// Nothing was started, so there is nothing to stop.
	e.nothingToDo()
}

func TestTooMuchIsFound(t *testing.T) {
	e := newEnv(t)
	c := e.connect("/work")
	e.nextStep()
	many := []contracts.FoundRepository{}
	for i := range 51 {
		many = append(many, foundRepository(strings.Repeat("a", i+1), "/work/x"))
	}
	for _, found := range [][]contracts.FoundRepository{many, {many[0], many[0]}} {
		refused(t, e.send("PUT", "/connections/"+c.Id+"/report", contracts.ConnectionReport{Found: &found}), 400, contracts.ErrorCodeInvalid)
	}
	got := e.reports(c.Id, contracts.ConnectionReport{Problem: ptr("password=hunter2hunter2 " + strings.Repeat("x", 900))})
	if got.State != "failed" || len(*got.Reason) > 300 || strings.Contains(*got.Reason, "hunter2") {
		t.Fatalf("%+v", got)
	}
}

func TestAConnectionIsOnePersons(t *testing.T) {
	e := newTeam(t)
	web := foundRepository("web", "/work/web")
	c := e.looked(web)
	for _, r := range []response{
		e.as("admin", "GET", "/connections/"+c.Id, nil),
		e.as("admin", "POST", "/connections/"+c.Id, contracts.ConnectionStep{Do: "look"}),
		e.as("admin", "DELETE", "/connections/"+c.Id, nil),
		e.as("admin", "PUT", "/connections/"+c.Id+"/report", contracts.ConnectionReport{Problem: ptr("no")}),
		e.as("admin", "POST", "/apps", newApp(c.Id, web)),
	} {
		refused(t, r, 404, contracts.ErrorCodeNotFound)
	}
	want[contracts.Connection](t, e.goOn(c.Id, contracts.ConnectionStep{Do: "look"}), 200)
	if r := e.as("admin", "POST", "/connections/take", nil); r.status != 204 {
		t.Fatalf("%d %s", r.status, r.body)
	}
	e.nextStep()
}

func TestForgettingAConnection(t *testing.T) {
	e := newEnv(t)
	web := foundRepository("web", "/work/web")
	start := contracts.ConnectionStep{Do: "start", Run: ptr(picked(web))}
	c := e.looked(web)
	want[contracts.Connection](t, e.goOn(c.Id, start), 200)
	e.nextStep()
	events := e.latest()
	if r := e.send("DELETE", "/connections/"+c.Id, nil); r.status != 204 {
		t.Fatalf("%d %s", r.status, r.body)
	}
	if work := e.nextStep(); work.Do != "stop" || work.Id != c.Id {
		t.Fatalf("%+v", work)
	}
	refused(t, e.send("GET", "/connections/"+c.Id, nil), 404, contracts.ErrorCodeNotFound)
	if e.latest() != events {
		t.Fatal("a cancelled connection left something")
	}

	// A new one takes the place of the old, and stops what that one started.
	old := e.looked(web)
	want[contracts.Connection](t, e.goOn(old.Id, start), 200)
	e.nextStep()
	next := e.connect("/work/other")
	refused(t, e.send("GET", "/connections/"+old.Id, nil), 404, contracts.ErrorCodeNotFound)
	if first, second := e.nextStep(), e.nextStep(); first.Do != "stop" || first.Id != old.Id || second.Do != "look" || second.Id != next.Id {
		t.Fatalf("%+v %+v", first, second)
	}

	// Stopping leaves what was found.
	c = e.looked(web)
	want[contracts.Connection](t, e.goOn(c.Id, start), 200)
	e.nextStep()
	if got := want[contracts.Connection](t, e.goOn(c.Id, contracts.ConnectionStep{Do: "stop"}), 200); got.State != "found" || len(got.Repositories) != 1 {
		t.Fatalf("%+v", got)
	}
	if work := e.nextStep(); work.Do != "stop" {
		t.Fatalf("%+v", work)
	}
	refused(t, e.send("PUT", "/connections/"+c.Id+"/report", contracts.ConnectionReport{Start: &contracts.StartReport{Done: true, Parts: []contracts.StartedPart{}}}), 409, contracts.ErrorCodeWrongStep)

	e.restart()
	refused(t, e.send("GET", "/connections/"+c.Id, nil), 404, contracts.ErrorCodeNotFound)
}

func TestALateRunner(t *testing.T) {
	e := newEnv(t)
	web := foundRepository("web", "/work/web")
	after := func(d time.Duration) { e.offset.Add(int64(d)) }
	failed := func(c contracts.Connection, reason string) {
		t.Helper()
		if c.State != "failed" || c.Reason == nil || !strings.Contains(*c.Reason, reason) {
			t.Fatalf("%+v", c)
		}
	}
	c := e.connect("/work/web")
	after(3 * time.Minute)
	failed(e.connection(c.Id), "does not reach")
	e.nothingToDo()

	c = e.connect("/work/web")
	e.nextStep()
	after(time.Minute)
	if got := e.connection(c.Id); got.State != "looking" {
		t.Fatalf("%+v", got)
	}
	after(2 * time.Minute)
	failed(e.connection(c.Id), "in time")

	c = e.looked(web)
	want[contracts.Connection](t, e.goOn(c.Id, contracts.ConnectionStep{Do: "start", Run: ptr(picked(web))}), 200)
	e.nextStep()
	for range 2 {
		after(20 * time.Minute)
		if got := e.reports(c.Id, contracts.ConnectionReport{Start: &contracts.StartReport{Parts: []contracts.StartedPart{}}}); got.State != "starting" {
			t.Fatalf("%+v", got)
		}
	}
	after(26 * time.Minute)
	failed(e.connection(c.Id), "in time")
	if got := e.connection(c.Id); len(got.Repositories) != 1 {
		t.Fatalf("what was found stays: %+v", got)
	}
}

func TestWhatAFolderCanHold(t *testing.T) {
	e := newEnv(t)
	services := []contracts.FoundRepository{}
	for i := range 12 {
		name := "service-" + string(rune('a'+i))
		services = append(services, foundRepository(name, "/work/"+name))
	}
	services[0].Missing = []contracts.MissingTool{{Name: "Java", Command: ptr("brew install openjdk")}}
	c := e.looked(services...)
	if len(c.Repositories) != 12 || len(c.Repositories[0].Missing) != 1 || *c.Repositories[0].Missing[0].Command != "brew install openjdk" {
		t.Fatalf("%+v", c)
	}
	c = e.connect("https://example.com/private.git")
	e.nextStep()
	got := e.reports(c.Id, contracts.ConnectionReport{Problem: ptr("You have no access to this repository.")})
	if got.State != "failed" || *got.Reason != "You have no access to this repository." {
		t.Fatalf("%+v", got)
	}
}

func TestAPasswordInAnAddress(t *testing.T) {
	e := newEnv(t)
	refused(t, e.send("POST", "/connections", contracts.ConnectCode{From: "https://me:made-up@example.com/a.git"}), 400, contracts.ErrorCodeInvalid)
	e.nothingToDo()
	e.connect("ssh://git@example.com/a.git")
}

// The rules come after the app is made. Work begins with them, unless main has
// moved on by itself.
func TestWorkBeginsWithTheNewRules(t *testing.T) {
	e := newEnv(t)
	server, web := foundRepository("server", "/work/shop/server"), foundRepository("web", "/work/shop/web")
	for _, one := range []*contracts.FoundRepository{&server, &web} {
		one.HasRules, one.Rules = false, ptr("# Rules")
	}
	c := e.looked(server, web)
	body := newApp(c.Id, server, web)
	body.AddRules = &[]string{"server", "web"}
	made := want[contracts.AppShort](t, e.send("POST", "/apps", body), 200)
	if work := e.nextStep(); work.Do != contracts.ConnectionWorkDoAddRules || len(work.Repositories) != 2 {
		t.Fatalf("%+v", work)
	}
	moved := testkit.Get[contracts.Repository](t, e.store, made.Repositories[1].Id)
	moved.LastGoodCommit = ptr("merged")
	testkit.Save(t, e.store, &moved)
	server.HasRules, server.Commit = true, ptr("with-rules")
	web.HasRules, web.Commit = true, ptr("with-rules")
	report := contracts.ConnectionReport{Found: &[]contracts.FoundRepository{server, web}}
	e.reports(c.Id, report)
	for i, commit := range []string{"with-rules", "merged"} {
		if got := testkit.Get[contracts.Repository](t, e.store, made.Repositories[i].Id); *got.LastGoodCommit != commit {
			t.Errorf("%s begins at %s", got.Name, *got.LastGoodCommit)
		}
	}
	// Nobody asked a second time.
	refused(t, e.send("PUT", "/connections/"+c.Id+"/report", report), 404, contracts.ErrorCodeNotFound)
}

// Which repository calls which is found by code. Only what a person confirmed
// belongs to the app, and agents are told about it.
func TestWhoCallsWhom(t *testing.T) {
	e := newEnv(t)
	web, server, jobs := foundRepository("web", "/work/shop/web"), foundRepository("server", "/work/shop/server"), foundRepository("jobs", "/work/shop/jobs")
	c := e.connect("/work/shop")
	e.nextStep()
	address := contracts.FoundCall{Caller: "web", Called: "server", Kind: "openapi", File: "openapi.yaml", Names: []string{}}
	events := contracts.FoundCall{Caller: "jobs", Called: "server", Kind: "events", File: "bus.go", Names: []string{"order.paid"}}
	itself, unknown := address, address
	itself.Called, unknown.Called = "web", "none"
	refused(t, e.send("PUT", "/connections/"+c.Id+"/report", contracts.ConnectionReport{Calls: &[]contracts.FoundCall{address}}), 400, contracts.ErrorCodeInvalid)
	c = e.reports(c.Id, contracts.ConnectionReport{Found: &[]contracts.FoundRepository{web, server, jobs},
		Calls: &[]contracts.FoundCall{address, events, itself, unknown, address}})
	if c.Calls == nil || !reflect.DeepEqual(*c.Calls, []contracts.FoundCall{address, events}) {
		t.Fatalf("%+v", c.Calls)
	}

	body := newApp(c.Id, web, server)
	made := address
	made.File = "made-up.yaml"
	for _, wrong := range [][]contracts.FoundCall{{made}, {address, address}, {events}} {
		body.Calls = &wrong
		refused(t, e.send("POST", "/apps", body), 400, contracts.ErrorCodeInvalid)
	}
	if len(testkit.List[contracts.Agreement](t, e.store)) != 0 {
		t.Fatal("something was kept of what was refused")
	}
	body = newApp(c.Id, web, server, jobs)
	body.Calls = &[]contracts.FoundCall{events}
	app := want[contracts.AppShort](t, e.send("POST", "/apps", body), 200)
	all := testkit.List[contracts.Agreement](t, e.store)
	if len(all) != 1 || all[0].FromRepositoryId != app.Repositories[2].Id || all[0].ToRepositoryId != app.Repositories[1].Id ||
		all[0].Kind != "events" || all[0].File != "bus.go" || all[0].Version != 1 || !slices.Equal(*all[0].Names, []string{"order.paid"}) {
		t.Fatalf("%+v", all)
	}
}

// A service learns where the ones are that it calls, and they start first.
func TestServicesKnowEachOther(t *testing.T) {
	e := newEnv(t)
	web, billing, tax := foundRepository("web", "/work/shop/web"), foundRepository("shop-billing", "/work/shop/billing"), foundRepository("tax", "/work/shop/tax")
	for _, one := range []struct {
		r        *contracts.FoundRepository
		settings []string
	}{{&web, []string{"API_URL", "STRIPE_URL"}}, {&billing, []string{"TAX_URL", "TAX_KEY"}}, {&tax, []string{"API_URL"}}} {
		one.r.Run.Kind, one.r.Run.Start, one.r.Run.Settings = contracts.RunKindOpens, ptr("run"), one.settings
	}
	c := e.connect("/work/shop")
	e.nextStep()
	calls := []contracts.FoundCall{
		{Caller: "web", Called: "shop-billing", Kind: "openapi", File: "openapi.yaml", Names: []string{}},
		{Caller: "shop-billing", Called: "tax", Kind: "openapi", File: "openapi.yaml", Names: []string{}},
	}
	c = e.reports(c.Id, contracts.ConnectionReport{Found: &[]contracts.FoundRepository{web, billing, tax}, Calls: &calls})
	body := newApp(c.Id, web, billing, tax)
	body.Calls = &calls
	app := want[contracts.AppShort](t, e.send("POST", "/apps", body), 200)
	names := map[string]string{}
	for _, r := range app.Repositories {
		names[r.Id] = r.Name
	}
	var got []string
	for _, part := range testkit.Get[contracts.App](t, e.store, app.Id).RunRecipe.Parts {
		line := names[part.RepositoryId]
		if part.Needs != nil {
			for _, need := range *part.Needs {
				line += " " + need.Setting + "=" + names[need.RepositoryId]
			}
		}
		got = append(got, line)
	}
	if !slices.Equal(got, []string{"tax", "shop-billing TAX_URL=tax", "web API_URL=shop-billing"}) {
		t.Fatal(got)
	}
}
