package api

import (
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func readyTool(tool, model string, listed ...string) contracts.ToolHere {
	here := contracts.ToolHere{Tool: tool, Ready: true, Models: &struct {
		Small    *string `json:"small,omitempty"`
		Standard *string `json:"standard,omitempty"`
		Strong   *string `json:"strong,omitempty"`
	}{Small: &model, Standard: &model, Strong: &model}}
	if len(listed) > 0 {
		here.Listed = &listed
	}
	return here
}

func (e *env) toolsHere(tools ...contracts.ToolHere) {
	e.t.Helper()
	if r := e.send("PUT", "/tools-here", contracts.ToolsReport{Tools: append([]contracts.ToolHere{}, tools...)}); r.status != 204 {
		e.t.Fatalf("%d %s", r.status, r.body)
	}
}

func (e *env) firstWork() contracts.FirstWork {
	e.t.Helper()
	return want[contracts.FirstWork](e.t, e.send("GET", "/apps/"+e.app.Id+"/first-work", nil), 200)
}

func (e *env) asksFirst() {
	e.t.Helper()
	app := testkit.Get[contracts.App](e.t, e.store, e.app.Id)
	app.AskBeforeWork = ptr(true)
	testkit.Save(e.t, e.store, &app)
}

func choices(provider, model string) contracts.AgreeFirstWork {
	one := &contracts.ModelChoice{Provider: provider, Model: model}
	return contracts.AgreeFirstWork{Models: contracts.ModelChoices{Small: one, Standard: one, Strong: one}}
}

func (e *env) quickFix() contracts.Ticket {
	e.t.Helper()
	return want[contracts.Ticket](e.t, e.send("POST", "/tickets", contracts.TicketNew{
		AppId: e.app.Id, Title: "Typo", Kind: "small_change", Path: ptr(contracts.TicketPathQuickFix),
		Note: &contracts.NoteText{Text: "Typo"}, Begin: ptr(true),
	}), 201)
}

func (e *env) noJob(working ...string) {
	e.t.Helper()
	if r := e.send("POST", "/jobs/take", takeCommand("mac", working...)); r.status != 204 {
		e.t.Fatalf("a job was given out: %d %s", r.status, r.body)
	}
}

func TestToolsOnTheComputer(t *testing.T) {
	e := newEnv(t)
	tools := func() []contracts.ToolHere {
		if kept := testkit.Get[contracts.Person](t, e.store, e.me.Id).Tools; kept != nil {
			return *kept
		}
		return nil
	}
	events := e.latest()
	e.toolsHere()
	if e.latest() != events {
		t.Fatal("nothing was found, and it was written down")
	}
	refused(t, e.send("PUT", "/tools-here", contracts.ToolsReport{Tools: []contracts.ToolHere{{Tool: "rm"}}}), 400, contracts.ErrorCodeInvalid)
	twice := readyTool("codex", "gpt")
	refused(t, e.send("PUT", "/tools-here", contracts.ToolsReport{Tools: []contracts.ToolHere{twice, twice}}), 400, contracts.ErrorCodeInvalid)
	both := []contracts.ToolHere{readyTool("codex", "gpt", "gpt", "gpt-mini"), readyTool("opencode", "a/b", "a/b")}
	e.toolsHere(both...)
	events = e.latest()
	e.toolsHere(both...)
	if e.latest() != events || len(tools()) != 2 || len(*tools()[0].Listed) != 2 {
		t.Fatalf("%+v", tools())
	}
	gone := both[0]
	gone.Ready = false
	e.toolsHere(gone, both[1])
	if kept := tools(); len(kept) != 1 || kept[0].Tool != "opencode" {
		t.Fatalf("%+v", kept)
	}
	e.toolsHere()
	if len(tools()) != 0 {
		t.Fatalf("%+v", tools())
	}
}

func TestTheFirstWork(t *testing.T) {
	e := newEnv(t)
	if first := e.firstWork(); first.Needed {
		t.Fatalf("an app that nobody asks for: %+v", first)
	}
	e.asksFirst()
	if first := e.firstWork(); !first.Needed || first.Waits == nil || len(first.Work) != 0 || len(first.Tools) != 0 || first.QuickFix != nil {
		t.Fatalf("%+v", first)
	}
	e.toolsHere(readyTool("claude", "claude-sonnet-5", "claude-sonnet-5", "nobody-knows"))
	first := e.firstWork()
	if first.Waits != nil || len(first.Work) != 3 || !first.Work[0].PriceKnown || first.PriceNotKnown != nil ||
		first.QuickFix == nil || first.QuickFix.High <= 0 || first.QuickFix.Low > first.QuickFix.High || len(first.Tools[0].Models) != 2 {
		t.Fatalf("%+v", first)
	}
	path := "/apps/" + e.app.Id + "/first-work"
	refused(t, e.send("GET", "/apps/none/first-work", nil), 404, contracts.ErrorCodeNotFound)
	refused(t, e.send("POST", "/apps/none/first-work", choices("claude", "claude-sonnet-5")), 404, contracts.ErrorCodeNotFound)
	missing := choices("claude", "claude-sonnet-5")
	missing.Models.Strong = nil
	for _, body := range []contracts.AgreeFirstWork{missing, choices("rm", "x"), choices("claude", "another")} {
		refused(t, e.send("POST", path, body), 400, contracts.ErrorCodeInvalid)
	}
	// The tool that was shown is gone.
	refused(t, e.send("POST", path, choices("codex", "gpt")), 409, contracts.ErrorCodeOutOfDate)
	if !e.firstWork().Needed {
		t.Fatal("a refused yes counted")
	}
	agreed := want[contracts.FirstWork](t, e.send("POST", path, choices("claude", "nobody-knows")), 200)
	if agreed.Needed || agreed.PriceNotKnown == nil || agreed.Work[1].Model != "nobody-knows" {
		t.Fatalf("%+v", agreed)
	}
	app := testkit.Get[contracts.App](t, e.store, e.app.Id)
	if app.AskBeforeWork != nil || app.Models == nil || app.Models.Standard.Model != "nobody-knows" {
		t.Fatalf("%+v", app)
	}
	events, err := e.store.Events(0, 1000)
	if err != nil {
		t.Fatal(err)
	}
	if last := events[len(events)-1]; last.Object != "app" || last.Actor.Id == nil || *last.Actor.Id != e.me.Id {
		t.Fatalf("%+v", last)
	}
	latest := e.latest()
	want[contracts.FirstWork](t, e.send("POST", path, choices("claude", "claude-sonnet-5")), 200)
	if e.latest() != latest {
		t.Fatal("a second yes changed something")
	}
}

func TestWhoSeesThePriceOfTheFirstWork(t *testing.T) {
	e := newTeam(t)
	for _, role := range []contracts.Role{"lead", "product"} {
		if r := e.as(role, "PUT", "/tools-here", contracts.ToolsReport{Tools: []contracts.ToolHere{readyTool("claude", "claude-sonnet-5")}}); r.status != 204 {
			t.Fatalf("%d %s", r.status, r.body)
		}
		first := want[contracts.FirstWork](t, e.as(role, "GET", "/apps/"+e.app.Id+"/first-work", nil), 200)
		if (first.QuickFix != nil) != (role == "lead") || len(first.Work) != 3 {
			t.Fatalf("%s: %+v", role, first)
		}
	}
}

func TestNoJobBeforeAYes(t *testing.T) {
	e := newEnv(t)
	e.asksFirst()
	ticket := e.quickFix()
	jobs := testkit.List[contracts.Job](t, e.store)
	if len(jobs) != 1 {
		t.Fatalf("%+v", jobs)
	}
	e.noJob()
	row := want[contracts.RunList](t, e.send("GET", "/runs", nil), 200).Runs[0]
	if row.State != "waiting_to_start" || row.Because == nil {
		t.Fatalf("%+v", row)
	}
	// Also not what this computer had before.
	had := testkit.Get[contracts.Job](t, e.store, jobs[0].Id)
	had.Computer, had.Delivery = ptr("mac"), 1
	testkit.Save(t, e.store, &had)
	e.noJob()
	had = testkit.Get[contracts.Job](t, e.store, jobs[0].Id)
	had.End = ptr(contracts.JobEnd("cancelled"))
	testkit.Save(t, e.store, &had)

	// Every stage, also a merge and a take back.
	first := testkit.Get[contracts.StageRun](t, e.store, jobs[0].StageRunId)
	for _, stage := range []contracts.StageKey{"plan", "tests", "build", "review", "testing", "release"} {
		run := contracts.StageRun{ItemKind: "ticket", ItemId: ticket.Id, Stage: stage, Attempt: 2, State: "waiting",
			StrategyKey: first.StrategyKey, Strategy: first.Strategy}
		testkit.Save(t, e.store, &run)
		testkit.Save(t, e.store, &contracts.Job{StageRunId: run.Id, Size: "standard", Attempt: 2, RepositoryId: &e.repo.Id})
		e.noJob()
	}
	if after := testkit.Get[contracts.Job](t, e.store, jobs[0].Id); after.Delivery != 1 {
		t.Fatalf("%+v", after)
	}

	// A message in the app is read, and begins no job.
	before := len(testkit.List[contracts.Job](t, e.store))
	e.begun("Make the button red", false)
	e.understood(sorted("quick_fix", "Make the button red"))
	if len(testkit.List[contracts.Job](t, e.store)) != before {
		t.Fatal("reading a message began a job")
	}
	e.noJob()

	e.toolsHere(readyTool("claude", "claude-sonnet-5"))
	want[contracts.FirstWork](t, e.send("POST", "/apps/"+e.app.Id+"/first-work", choices("claude", "claude-sonnet-5")), 200)
	e.take("mac")
}

func TestAJobThatWaitsForAYesHoldsNoPlace(t *testing.T) {
	e := newEnv(t)
	e.asksFirst()
	for range 8 {
		e.quickFix()
	}
	for _, job := range testkit.List[contracts.Job](t, e.store) {
		job.Computer, job.Delivery = ptr("linux"), 1
		testkit.Save(t, e.store, &job)
	}
	other, _ := testkit.App(t, e.store, "WEB", "production")
	e.app = other
	e.quickFix()
	// One person works on as many jobs as allowed, and those that wait count not.
	org := contracts.Organisation{Name: "Us", TimeZone: "UTC", OwnerIds: []string{e.me.Id}, Limits: &contracts.Limits{AgentsPerPerson: ptr(1)}}
	testkit.Save(t, e.store, &org)
	e.take("mac")
}

// An answer reads the code, so it waits for the yes too.
func TestNoModelReadsTheCodeBeforeAYes(t *testing.T) {
	e := newEnv(t)
	e.asksFirst()
	chat := e.begun("Who may see an invoice?", false)
	w := e.taken()
	if len(w.Repositories) != 0 {
		t.Fatalf("sorting got the code: %+v", w.Repositories)
	}
	wishes := []contracts.SortedWish{sorted("question", "Who may see an invoice")}
	want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Wishes: &wishes}), 200)
	e.nothingWaits()
	if one := e.messages(chat.Id)[0]; *one.Step != "failed" || *one.NoAnswerBecause != "Say yes first to what will work in this app." {
		t.Fatalf("%+v", one)
	}
	again := "/messages/" + w.MessageId + "/again"
	want[contracts.Message](t, e.send("POST", again, nil), 200)
	e.nothingWaits()

	e.toolsHere(readyTool("claude", "claude-sonnet-5"))
	want[contracts.FirstWork](t, e.send("POST", "/apps/"+e.app.Id+"/first-work", choices("claude", "claude-sonnet-5")), 200)
	want[contracts.Message](t, e.send("POST", again, nil), 200)
	if next := e.taken(); next.Step != "answering" || len(next.Repositories) != 1 {
		t.Fatalf("%+v", next)
	}
}

func TestTheSecondReaderIsShownAndAgreed(t *testing.T) {
	e := newEnv(t)
	e.asksFirst()
	e.toolsHere(readyTool("claude", "claude-sonnet-5"))
	if reader := e.firstWork().Tools[0].Reader; reader != nil {
		t.Fatalf("a tool alone has another reader: %+v", reader)
	}
	e.toolsHere(readyTool("claude", "claude-sonnet-5"), readyTool("opencode", "nobody/knows"))
	tools := e.firstWork().Tools
	if r := tools[0].Reader; r == nil || r.Provider != "opencode" || r.Model != "nobody/knows" || r.PriceKnown {
		t.Fatalf("%+v", r)
	}
	if r := tools[1].Reader; r == nil || r.Provider != "claude" || r.Model != "claude-sonnet-5" || !r.PriceKnown {
		t.Fatalf("%+v", r)
	}
	path := "/apps/" + e.app.Id + "/first-work"
	body := choices("claude", "claude-sonnet-5")
	refused(t, e.send("POST", path, body), 409, contracts.ErrorCodeOutOfDate)
	body.Reader = &contracts.ModelChoice{Provider: "opencode", Model: "another"}
	refused(t, e.send("POST", path, body), 409, contracts.ErrorCodeOutOfDate)
	if !e.firstWork().Needed {
		t.Fatal("a refused yes counted")
	}
	body.Reader.Model = "nobody/knows"
	if first := want[contracts.FirstWork](t, e.send("POST", path, body), 200); first.Needed {
		t.Fatalf("%+v", first)
	}
}

func TestTheFirstWorkWithAnotherChoice(t *testing.T) {
	e := newEnv(t)
	e.asksFirst()
	e.toolsHere(readyTool("claude", "claude-sonnet-5", "claude-sonnet-5"), readyTool("opencode", "maker/unknown", "maker/unknown"))
	events, before := e.latest(), e.firstWork()
	path := "/apps/" + e.app.Id + "/first-work"
	look := func(query string) contracts.FirstWork {
		return want[contracts.FirstWork](t, e.send("GET", path+query, nil), 200)
	}
	other := look("?small=opencode/maker/unknown&standard=opencode/maker/unknown&strong=claude/claude-sonnet-5")
	if w := other.Work; w[0].Provider != "opencode" || w[0].Model != "maker/unknown" || w[0].PriceKnown || w[2].Provider != "claude" ||
		other.PriceNotKnown == nil || !other.Needed {
		t.Fatalf("%+v", other)
	}
	if same := look("?small=claude/claude-sonnet-5"); *same.QuickFix != *before.QuickFix {
		t.Fatalf("%+v, not %+v", same.QuickFix, before.QuickFix)
	}
	if look("?small=nonsense").Work[0] != before.Work[0] {
		t.Fatal("a choice without a tool changed something")
	}
	if e.latest() != events || e.firstWork().Work[0] != before.Work[0] {
		t.Fatal("looking kept something")
	}
}
