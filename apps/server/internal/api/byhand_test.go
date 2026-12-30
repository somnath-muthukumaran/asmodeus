package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) byHand(jobID string, report contracts.ByHandReport) contracts.ByHandAnswer {
	e.t.Helper()
	return want[contracts.ByHandAnswer](e.t, e.send("POST", "/jobs/"+jobID+"/by-hand", report), 200)
}

func takeOver(jobID string) contracts.TakeOverCommand {
	return contracts.TakeOverCommand{CommandId: id(), JobId: jobID, Where: contracts.ByHandPlaceEditor}
}

func handBack(jobID string, next contracts.AfterHandBack) contracts.HandBackCommand {
	return contracts.HandBackCommand{CommandId: id(), JobId: jobID, Next: next}
}

func changed(path string, protected bool) *[]contracts.ByHandFile {
	return &[]contracts.ByHandFile{{Path: path, How: "changed", Protected: protected}}
}

// open lets a person take over a job, as the app and the runner do it.
func (e *env) open(d contracts.JobDelivery) {
	e.t.Helper()
	want[contracts.CommandAnswer](e.t, e.send("POST", "/commands/take-over", takeOver(d.Job.Id)), 200)
	e.breakOff(d, contracts.BreakReasonTakenOver)
	if answer := e.byHand(d.Job.Id, contracts.ByHandReport{Opened: ptr(1)}); answer.Token == nil {
		e.t.Fatal("no token for the tests")
	}
}

func (e *env) runs() contracts.RunList {
	e.t.Helper()
	return want[contracts.RunList](e.t, e.send("GET", "/runs", nil), 200)
}

func (e *env) runOf(jobID string) contracts.RunRow {
	e.t.Helper()
	list := e.runs().Runs
	i := slices.IndexFunc(list, func(r contracts.RunRow) bool { return r.JobId == jobID })
	if i < 0 {
		e.t.Fatalf("not on the list: %+v", list)
	}
	return list[i]
}

func TestTakeOverAndGoOn(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	e := a.env
	e.twice("/commands/take-over", takeOver(d.Job.Id))
	kept := want[contracts.JobKept](t, e.send("POST", "/jobs/"+d.Job.Id+"/renew", contracts.RenewJob{Delivery: 1, Versions: versions}, "Job-Token", d.Token), 200)
	if kept.Job.ByHand == nil || kept.Job.ByHand.State != "stopping" {
		t.Fatalf("the runner does not hear of it: %+v", kept.Job.ByHand)
	}
	// The folder is only opened when the agent has saved its work.
	refused(t, e.send("POST", "/jobs/"+d.Job.Id+"/by-hand", contracts.ByHandReport{Opened: ptr(1)}), 409, "wrong_step")
	e.breakOff(d, contracts.BreakReasonTakenOver)
	refused(t, e.send("POST", "/commands/hand-back", handBack(d.Job.Id, "go_on")), 409, "wrong_step")
	list := want[contracts.JobsByHand](t, e.send("POST", "/jobs/by-hand", contracts.JobsByHandQuestion{Computer: "mac"}), 200)
	if len(list.Jobs) != 1 || list.Jobs[0].StageRun.ItemId != ticket.Id {
		t.Fatalf("%+v", list)
	}
	if other := want[contracts.JobsByHand](t, e.send("POST", "/jobs/by-hand", contracts.JobsByHandQuestion{Computer: "other"}), 200); len(other.Jobs) != 0 {
		t.Fatal("another computer opens the folder")
	}
	e.byHand(d.Job.Id, contracts.ByHandReport{Opened: ptr(1), Files: changed("a.go", false)})
	// Nobody gets the job while the person has it, and it is no crash.
	if r := e.send("POST", "/jobs/take", takeCommand("mac")); r.status != 204 {
		t.Fatal("an agent got the job of a person", string(r.body))
	}
	if row := e.runOf(d.Job.Id); row.State != contracts.RunStateWithPerson || !row.MayTakeOver || len(row.ByHand.Files) != 1 {
		t.Fatalf("%+v", row)
	}
	refused(t, e.send("POST", "/jobs/"+d.Job.Id+"/by-hand", contracts.ByHandReport{Saved: ptr(true)}), 409, "wrong_step")
	cmd := handBack(d.Job.Id, "go_on")
	cmd.Note = ptr("I moved the check into a.go")
	e.twice("/commands/hand-back", cmd)
	if r := e.send("POST", "/jobs/take", takeCommand("mac")); r.status != 204 {
		t.Fatal("given out before the work was saved")
	}
	e.byHand(d.Job.Id, contracts.ByHandReport{Saved: ptr(true)})
	again := e.take("mac")
	if again.Job.Id != d.Job.Id || again.Job.ByHand != nil || again.Job.Crashes != 0 {
		t.Fatalf("%+v", again.Job)
	}
	if m := again.Job.Messages; m == nil || (*m)[0].Text != *cmd.Note {
		t.Fatal("the agent does not get the note")
	}
	if authors := a.ticketNow(ticket.Id).CodeAuthorIds; !slices.Equal(authors, []string{e.me.Id}) {
		t.Fatal("who changed the code", authors)
	}
}

func TestFinishedByAPerson(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	a.open(d)
	path := "/jobs/" + d.Job.Id + "/by-hand"
	refused(t, a.send("POST", "/commands/hand-back", handBack(d.Job.Id, "finished")), 409, "wrong_step")
	a.twice("/commands/test-by-hand", contracts.ByHandCommand{CommandId: id(), JobId: d.Job.Id})
	if tests := a.runOf(d.Job.Id).ByHand.Tests; tests == nil || tests.Outcome != "wanted" {
		t.Fatalf("%+v", tests)
	}
	failed := contracts.ByHandReport{Tests: &contracts.ByHandTests{Outcome: "failed", Failed: &[]string{"pays in parts"}}}
	want[contracts.ByHandAnswer](t, a.send("POST", path, failed), 200)
	refused(t, a.send("POST", "/commands/hand-back", handBack(d.Job.Id, "finished")), 400, "invalid")
	// What the tests said counts only for what they ran on.
	a.byHand(d.Job.Id, contracts.ByHandReport{Files: changed("a.go", false)})
	refused(t, a.send("POST", "/commands/hand-back", handBack(d.Job.Id, "finished")), 409, "wrong_step")
	a.byHand(d.Job.Id, failed)
	cmd := handBack(d.Job.Id, "finished")
	cmd.Reason = ptr("That test is wrong since March")
	a.twice("/commands/hand-back", cmd)
	a.byHand(d.Job.Id, contracts.ByHandReport{Saved: ptr(true)})
	again := a.take("mac")
	if b := again.Job.ByHand; b == nil || b.State != "finished" || *b.Reason != *cmd.Reason {
		t.Fatalf("%+v", b)
	}
	result := a.result(again)
	tested(again, &result, contracts.CheckOutcomeFailed)
	a.handIn(again, result)
	// The failing test does not send it back, because the person said why.
	if now := a.ticketNow(ticket.Id); now.State != contracts.TicketStateInReview {
		t.Fatal(now.State)
	}
	if row := a.runOf(d.Job.Id); row.State != contracts.RunStateFinished || row.ByHand == nil {
		t.Fatalf("%+v", row)
	}
}

func TestAProtectedFileWaitsForSomebodyElse(t *testing.T) {
	e := newTeam(t)
	a := &agents{env: e.env}
	a.quick(contracts.TicketPathQuickFix)
	e.token = "developer"
	d := e.take("dev")
	a.open(d)
	e.byHand(d.Job.Id, contracts.ByHandReport{Files: changed("AGENTS.md", true)})
	back := func() {
		want[contracts.CommandAnswer](t, e.send("POST", "/commands/hand-back", handBack(d.Job.Id, "go_on")), 200)
		e.byHand(d.Job.Id, contracts.ByHandReport{Saved: ptr(true)})
		if r := e.send("POST", "/jobs/take", takeCommand("dev")); r.status != 204 {
			t.Fatal("it went on without the yes")
		}
	}
	back()
	card := a.card(contracts.DecisionKindFile)
	if !slices.Equal(card.Facts, []string{"AGENTS.md"}) {
		t.Fatal(card.Facts)
	}
	cmd := seen(card)
	cmd.Answer = "yes"
	refused(t, e.send("POST", "/commands/decide", cmd), 403, "not_allowed")
	e.token = "lead"
	a.sendBack(contracts.DecisionKindFile, "Not this one.", "")
	e.token = "developer"
	if b := e.jobNow(d.Job.Id).ByHand; b.State != "open" || b.Problem == nil || !strings.Contains(*b.Problem, "Not this one.") {
		t.Fatalf("it is not with the person again: %+v", b)
	}
	back()
	e.token = "lead"
	a.yes(contracts.DecisionKindFile)
	e.token = "developer"
	if again := e.take("dev"); again.Job.Id != d.Job.Id {
		t.Fatal(again.Job.Id)
	}
}

func TestWhoMayTakeOver(t *testing.T) {
	e := newTeam(t)
	a := &agents{env: e.env}
	a.quick(contracts.TicketPathQuickFix)
	jobID := testkit.List[contracts.Job](t, e.store)[0].Id
	refused(t, e.as("developer", "POST", "/commands/take-over", takeOver(jobID)), 409, "wrong_step")
	e.token = "developer"
	d := e.take("dev")
	for _, role := range []contracts.Role{"admin", "product", "design", "qa"} {
		refused(t, e.as(role, "POST", "/commands/take-over", takeOver(d.Job.Id)), 403, "not_allowed")
		if row := want[contracts.RunList](t, e.as(role, "GET", "/runs", nil), 200).Runs[0]; row.MayTakeOver {
			t.Error(role, "sees the button")
		}
	}
	// It has the right, but the folder is on the computer of somebody else.
	refused(t, e.as("lead", "POST", "/commands/take-over", takeOver(d.Job.Id)), 403, "not_allowed")
	a.open(d)
	e.byHand(d.Job.Id, contracts.ByHandReport{Files: changed("a.go", false), Problem: ptr("No editor")})
	refused(t, e.as("lead", "POST", "/jobs/"+d.Job.Id+"/by-hand", contracts.ByHandReport{Files: changed("b.go", false)}), 403, "not_allowed")
	refused(t, e.as("lead", "POST", "/commands/hand-back", handBack(d.Job.Id, "go_on")), 403, "not_allowed")
	refused(t, e.as("lead", "POST", "/commands/test-by-hand", contracts.ByHandCommand{CommandId: id(), JobId: d.Job.Id}), 403, "not_allowed")
	if list := want[contracts.JobsByHand](t, e.as("lead", "POST", "/jobs/by-hand", contracts.JobsByHandQuestion{Computer: "dev"}), 200); len(list.Jobs) != 0 {
		t.Error("the folder of somebody else is opened")
	}
	if b := want[contracts.RunList](t, e.as("qa", "GET", "/runs", nil), 200).Runs[0].ByHand; b == nil || len(b.Files) != 0 || b.Problem != nil {
		t.Errorf("others see the files: %+v", b)
	}
}

func TestTheCardOfTheAgentIsOver(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/blocked", contracts.BlockedCommand{
		CommandId: id(), JobId: d.Job.Id, Delivery: 1, Reason: "Two changes collide", Tried: []string{},
	}, "Job-Token", d.Token), 200)
	if row := a.runOf(d.Job.Id); row.State != contracts.RunStateStuck || row.DecisionId == nil {
		t.Fatalf("%+v", row)
	}
	a.open(d)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/hand-back", handBack(d.Job.Id, "go_on")), 200)
	a.byHand(d.Job.Id, contracts.ByHandReport{Saved: ptr(true)})
	if again := a.take("mac"); again.Job.Id != d.Job.Id {
		t.Fatal(again.Job.Id)
	}
}

func TestPauseAll(t *testing.T) {
	e := newTeam(t)
	a := &agents{env: e.env}
	a.quick(contracts.TicketPathQuickFix)
	a.quick(contracts.TicketPathQuickFix)
	e.token = "developer"
	d := e.take("dev")
	pause := contracts.PauseAllCommand{CommandId: id()}
	for _, role := range []contracts.Role{"product", "design", "developer", "qa"} {
		refused(t, e.as(role, "POST", "/commands/pause-all", pause), 403, "not_allowed")
	}
	want[contracts.CommandAnswer](t, e.as("admin", "POST", "/commands/pause-all", pause), 200)
	renew := func() contracts.JobKept {
		return want[contracts.JobKept](t, e.send("POST", "/jobs/"+d.Job.Id+"/renew", contracts.RenewJob{Delivery: d.Job.Delivery, Versions: versions}, "Job-Token", d.Token), 200)
	}
	if !renew().Paused {
		t.Fatal("the agent on another computer goes on")
	}
	e.breakOff(d, contracts.BreakReasonPaused)
	e.begun("What is this?", false)
	e.nothingWaits()
	for _, computer := range []string{"dev", "other"} {
		if r := e.send("POST", "/jobs/take", takeCommand(computer)); r.status != 204 {
			t.Fatal("something started", string(r.body))
		}
	}
	list := e.runs()
	if list.AllPaused == nil || list.AllPaused.PersonId != e.people["admin"].Id || list.Working != 0 || list.Runs[0].State != contracts.RunStatePaused {
		t.Fatalf("%+v", list)
	}
	refused(t, e.as("qa", "POST", "/commands/continue-all", contracts.PauseAllCommand{CommandId: id()}), 403, "not_allowed")
	want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/continue-all", contracts.PauseAllCommand{CommandId: id()}), 200)
	if e.take("dev").Job.Id != d.Job.Id {
		t.Fatal("it does not go on with what was begun")
	}
}

func TestPausingATicketPausesItsRuns(t *testing.T) {
	a := newAgents(t, "production")
	_, d := a.buildingATask()
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/pause", contracts.PauseCommand{CommandId: id(), ItemKind: "ticket", ItemId: d.StageRun.ItemId}), 200)
	found := 0
	for _, row := range want[contracts.RunList](t, a.send("GET", "/runs?itemKind=ticket&itemId="+d.StageRun.ItemId, nil), 200).Runs {
		if row.State == contracts.RunStateFinished {
			continue
		}
		if found++; row.State != contracts.RunStatePaused || row.Because == nil {
			t.Errorf("%+v", row)
		}
	}
	if found == 0 {
		t.Fatal("no run")
	}
}

func TestWhatARunShows(t *testing.T) {
	e := newTeam(t)
	a := &agents{env: e.env}
	ticket := a.quick(contracts.TicketPathQuickFix)
	if row := e.runs().Runs[0]; row.State != contracts.RunStateWaitingToStart || row.PersonId != nil {
		t.Fatalf("%+v", row)
	}
	e.token = "developer"
	d := e.take("dev")
	renew := contracts.RenewJob{Delivery: 1, Versions: versions, Doing: ptr("Runs the tests with key sk-ant-api03-" + strings.Repeat("a", 40)), Usage: &[]contracts.Usage{{
		Provider: "opencode", Model: "flash", Size: "standard", Input: 900, Output: 100, HowKnown: "reported", Usd: ptr(0.02),
	}}}
	want[contracts.JobKept](t, e.send("POST", "/jobs/"+d.Job.Id+"/renew", renew, "Job-Token", d.Token), 200)
	latest := e.latest()
	want[contracts.JobKept](t, e.send("POST", "/jobs/"+d.Job.Id+"/renew", renew, "Job-Token", d.Token), 200)
	if e.latest() != latest {
		t.Error("what an agent does now is written down")
	}
	list := want[contracts.RunList](t, e.as("lead", "GET", "/runs", nil), 200)
	row := list.Runs[0]
	if row.State != contracts.RunStateWorking || row.Number != string(ticket.Number) || *row.Computer != "dev" || row.Tokens != 1000 ||
		*row.Usd != 0.02 || *row.Model != "flash" || !row.MaySteer || *list.LastHour.Usd != 0.02 || list.Working != 1 {
		t.Fatalf("%+v", list)
	}
	if row.Doing == nil || strings.Contains(*row.Doing, "sk-ant") {
		t.Fatal("a key is shown", row.Doing)
	}
	for _, app := range list.Apps {
		if app.AppId == e.app.Id && (app.Working != 1 || app.Most < 1) {
			t.Errorf("%+v", app)
		}
	}
	// Whoever may not see costs sees none, and may not steer either.
	if seen := want[contracts.RunList](t, e.as("qa", "GET", "/runs", nil), 200); seen.Runs[0].Usd != nil || seen.LastHour.Usd != nil || seen.Runs[0].MaySteer {
		t.Errorf("%+v", seen)
	}
	e.later(3 * time.Minute)
	if row := e.runs().Runs[0]; row.State != contracts.RunStateInterrupted || row.Because == nil {
		t.Errorf("%+v", row)
	}
	a.handIn(d, a.result(d))
	if row := e.runOf(d.Job.Id); row.State != contracts.RunStateFinished {
		t.Errorf("%+v", row)
	}
	e.later(2 * time.Hour)
	if list := e.runs(); slices.ContainsFunc(list.Runs, func(r contracts.RunRow) bool { return r.JobId == d.Job.Id }) {
		t.Error("it stays on the list")
	}
}

func (e *env) later(by time.Duration) { e.offset.Add(int64(by)) }

func TestRunsOfHiddenIdeas(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("lead", contracts.IdeaStateDiscovery)
	run := contracts.StageRun{ItemKind: "idea", ItemId: idea.Id, Stage: "discovery", Attempt: 1, State: "waiting"}
	testkit.Save(t, e.store, &run)
	testkit.Save(t, e.store, &contracts.Job{StageRunId: run.Id, Size: "standard", Attempt: 1})
	if list := want[contracts.RunList](t, e.as("lead", "GET", "/runs", nil), 200); len(list.Runs) != 1 {
		t.Fatal(list.Runs)
	}
	if list := want[contracts.RunList](t, e.as("developer", "GET", "/runs", nil), 200); len(list.Runs) != 0 {
		t.Error("a developer sees the run of an early idea")
	}
	refused(t, e.as("developer", "GET", "/runs?itemKind=idea&itemId="+idea.Id, nil), 403, "not_allowed")
}

func TestAskingWhoHasARun(t *testing.T) {
	e := newTeam(t)
	a := &agents{env: e.env}
	a.quick(contracts.TicketPathQuickFix)
	job := e.runs().Runs[0].JobId
	ask := func(role contracts.Role) response {
		return e.as(role, "POST", "/commands/ask-owner", contracts.AskOwnerCommand{CommandId: id(), JobId: job})
	}
	asked := func(role contracts.Role) []contracts.InboxNews {
		all := want[contracts.Inbox](t, e.as(role, "GET", "/inbox", nil), 200).News
		return slices.DeleteFunc(all, func(n contracts.InboxNews) bool { return n.Kind != contracts.InboxNewsKindAsked })
	}
	refused(t, ask("qa"), 409, "wrong_step")
	e.token = "developer"
	d := e.take("dev")
	job = d.Job.Id
	refused(t, ask("developer"), 409, "wrong_step")
	refused(t, e.as("qa", "POST", "/commands/ask-owner", contracts.AskOwnerCommand{CommandId: id(), JobId: "none"}), 404, "not_found")
	since := e.runs().Runs[0].Since
	e.later(time.Minute)
	want[contracts.CommandAnswer](t, ask("qa"), 200)
	if now := e.runs().Runs[0].Since; !now.Equal(since) {
		t.Error("a question begins the run anew", since, now)
	}
	if again := want[contracts.CommandAnswer](t, ask("qa"), 200); again.Effect != contracts.EffectNothing {
		t.Error("asked twice", again.Effect)
	}
	news := asked("developer")
	if len(news) != 1 || *news[0].Asks != "The qa" || *news[0].JobId != job || *news[0].ByHand {
		t.Fatalf("%+v", news)
	}
	// Only the person who has the run hears of it, and only who asked sees that.
	if len(asked("lead")) != 0 || len(asked("qa")) != 0 {
		t.Error("others get the question")
	}
	row := func(role contracts.Role) contracts.RunRow {
		return want[contracts.RunList](t, e.as(role, "GET", "/runs", nil), 200).Runs[0]
	}
	if r := row("qa"); r.Asked == nil || !*r.Asked {
		t.Error("the one who asked does not see it")
	}
	if row("lead").Asked != nil {
		t.Error("another person has not asked")
	}
	// The runner goes on as before.
	want[contracts.JobKept](t, e.send("POST", "/jobs/"+job+"/renew", contracts.RenewJob{Delivery: d.Job.Delivery, Versions: versions}, "Job-Token", d.Token), 200)
}
