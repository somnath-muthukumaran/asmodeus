package api

import (
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func file(name string, patches ...string) contracts.FilePatch {
	f := contracts.FilePatch{Own: true, File: contracts.ChangedFile{Path: name, How: "changed", Added: 1}}
	if len(patches) > 0 {
		f.Patch = &patches[0]
	}
	if len(patches) > 1 {
		f.SinceLast = &patches[1]
	}
	return f
}

func checkpointOf(d contracts.JobDelivery, commit string, files ...contracts.FilePatch) contracts.NewCheckpoint {
	return contracts.NewCheckpoint{
		Delivery: d.Job.Delivery, RepositoryId: *d.Job.RepositoryId, From: "abc123", Commit: commit,
		Files: append([]contracts.FilePatch{}, files...),
	}
}

func (e *env) saved(d contracts.JobDelivery, commit string, files ...contracts.FilePatch) contracts.Checkpoint {
	e.t.Helper()
	r := e.send("POST", "/jobs/"+d.Job.Id+"/checkpoints", checkpointOf(d, commit, files...), "Job-Token", d.Token)
	return want[contracts.Checkpoint](e.t, r, 200)
}

func (e *env) runDetail(job string) contracts.RunDetail {
	e.t.Helper()
	return want[contracts.RunDetail](e.t, e.send("GET", "/runs/"+job, nil), 200)
}

func stepsFrom(d contracts.JobDelivery, first, last int) contracts.NewRunSteps {
	body := contracts.NewRunSteps{Delivery: d.Job.Delivery, Steps: []contracts.RunStep{}}
	for n := first; n <= last; n++ {
		body.Steps = append(body.Steps, contracts.RunStep{
			Number: n, Delivery: d.Job.Delivery, At: time.Now().UTC(), Kind: "command", Text: fmt.Sprint("step ", n),
		})
	}
	return body
}

func (e *env) keepSteps(d contracts.JobDelivery, body contracts.NewRunSteps) int {
	e.t.Helper()
	r := e.send("POST", "/jobs/"+d.Job.Id+"/steps", body, "Job-Token", d.Token)
	return want[contracts.RunStepsKept](e.t, r, 200).UpTo
}

func (e *env) steps(job string, after int) contracts.RunSteps {
	e.t.Helper()
	return want[contracts.RunSteps](e.t, e.send("GET", fmt.Sprintf("/jobs/%s/steps?after=%d", job, after), nil), 200)
}

// buildingCode is a build job of a task, which is taken and open.
func buildingCode(t *testing.T) (*agents, contracts.JobDelivery) {
	t.Helper()
	a := newAgents(t, "production")
	a.split()
	return a, a.until(contracts.StageKeyBuild)
}

func TestCheckpointsAreKeptOnce(t *testing.T) {
	a, d := buildingCode(t)
	first := a.saved(d, "c1", file("a.go", "@@ -1 +1 @@\n+one\n"))
	if first.Number != 1 || first.JobId != d.Job.Id || len(first.Files) != 1 || first.Commit != "c1" {
		t.Fatalf("%+v", first)
	}
	events := a.latest()
	if again := a.saved(d, "c1", file("b.go")); again.Id != first.Id || again.Files[0].Path != "a.go" || a.latest() != events {
		t.Fatalf("sent again: %+v", again)
	}
	a.restart()
	if second := a.saved(d, "c2"); second.Number != 2 || a.latest() == events {
		t.Fatalf("%+v", second)
	}
	if run := a.runDetail(d.Job.Id); len(run.Checkpoints) != 2 || run.Run.State != contracts.RunStateWorking {
		t.Fatalf("%+v", run)
	}

	// Sent at the same time, each commit has one number of its own.
	var wait sync.WaitGroup
	for i := range 20 {
		wait.Go(func() {
			a.send("POST", "/jobs/"+d.Job.Id+"/checkpoints", checkpointOf(d, fmt.Sprint("same", i%5)), "Job-Token", d.Token)
		})
	}
	wait.Wait()
	all := a.runDetail(d.Job.Id).Checkpoints
	commits := map[string]bool{}
	for i, one := range all {
		commits[one.Commit] = true
		if one.Number != i+1 {
			t.Fatalf("numbers %+v", all)
		}
	}
	if len(all) != 7 || len(commits) != 7 {
		t.Fatalf("%d checkpoints, %d commits", len(all), len(commits))
	}
}

func TestWhoMayNotSendWhatAJobDid(t *testing.T) {
	a, d := buildingCode(t)
	checkpoints, steps := "/jobs/"+d.Job.Id+"/checkpoints", "/jobs/"+d.Job.Id+"/steps"
	good, log := checkpointOf(d, "c1", file("a.go")), stepsFrom(d, 1, 1)
	for path, body := range map[string]any{checkpoints: good, steps: log} {
		refused(t, a.send("POST", path, body), 403, contracts.ErrorCodeNotAllowed)
		refused(t, a.send("POST", path, body, "Job-Token", "wrong"), 403, contracts.ErrorCodeNotAllowed)
	}
	refused(t, a.send("POST", "/jobs/none/checkpoints", good, "Job-Token", d.Token), 404, contracts.ErrorCodeNotFound)

	other := good
	other.RepositoryId = "elsewhere"
	refused(t, a.send("POST", checkpoints, other, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	for _, names := range [][]string{{""}, {"/etc/passwd"}, {"../a"}, {"a/../../b"}, {"a//b"}, {"./a"}, {"a", "a"}} {
		bad := checkpointOf(d, "c1")
		for _, name := range names {
			bad.Files = append(bad.Files, file(name))
		}
		refused(t, a.send("POST", checkpoints, bad, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	}

	// The job is given out again, so the delivery before is old.
	again := a.take("mac")
	if again.Job.Id != d.Job.Id {
		t.Fatal("another job")
	}
	refused(t, a.send("POST", checkpoints, good, "Job-Token", again.Token), 409, contracts.ErrorCodeOldDelivery)
	refused(t, a.send("POST", steps, log, "Job-Token", again.Token), 409, contracts.ErrorCodeOldDelivery)
	zero := stepsFrom(again, 1, 1)
	zero.Delivery = 0
	refused(t, a.send("POST", steps, zero, "Job-Token", again.Token), 400, contracts.ErrorCodeInvalid)

	a.handIn(again, a.result(again))
	refused(t, a.send("POST", checkpoints, checkpointOf(again, "c9"), "Job-Token", again.Token), 409, contracts.ErrorCodeWrongStep)
	refused(t, a.send("POST", steps, stepsFrom(again, 1, 1), "Job-Token", again.Token), 409, contracts.ErrorCodeWrongStep)
	if a.runDetail(d.Job.Id).Checkpoints == nil || len(a.steps(d.Job.Id, 0).Steps) != 0 {
		t.Fatal("something was kept")
	}
}

func TestSecretsInWhatAJobDidAreCovered(t *testing.T) {
	a, d := buildingCode(t)
	secret := "sk-ant-api03-" + strings.Repeat("aB3", 12)
	diff := "@@ -0,0 +1,3 @@\n+-----BEGIN PRIVATE KEY-----\n+" + secret + "\n+-----END PRIVATE KEY-----\n"
	kept := a.saved(d, "c1", file("key.go", diff, diff))
	body := a.send("GET", "/tickets/"+d.StageRun.ItemId+"/changes/file?checkpoint="+kept.Id+"&path=key.go", nil)
	got := want[contracts.FileChange](t, body, 200)
	if strings.Contains(*got.Patch, secret) || strings.Count(*got.Patch, "\n") != strings.Count(diff, "\n") {
		t.Fatalf("%q", *got.Patch)
	}
	log := stepsFrom(d, 1, 1)
	log.Steps[0].Text, log.Steps[0].Output = "export KEY="+secret, &secret
	a.keepSteps(d, log)
	if read := a.send("GET", "/jobs/"+d.Job.Id+"/steps", nil); strings.Contains(string(read.body), secret) {
		t.Fatalf("%s", read.body)
	}
}

func TestStepsOfALog(t *testing.T) {
	a, d := buildingCode(t)
	if got := a.steps(d.Job.Id, 0); len(got.Steps) != 0 || got.More {
		t.Fatalf("%+v", got)
	}
	events := a.latest()
	if up := a.keepSteps(d, stepsFrom(d, 1, 3)); up != 3 || a.latest() != events {
		t.Fatal("up to", up, "with an event", a.latest() != events)
	}
	// Sent again with one more, only that one is new.
	if up := a.keepSteps(d, stepsFrom(d, 2, 4)); up != 4 {
		t.Fatal(up)
	}
	for _, body := range []contracts.NewRunSteps{stepsFrom(d, 6, 7), stepsFrom(d, 5, 205)} {
		refused(t, a.send("POST", "/jobs/"+d.Job.Id+"/steps", body, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	}
	gap := stepsFrom(d, 5, 7)
	gap.Steps[1].Number = 9
	refused(t, a.send("POST", "/jobs/"+d.Job.Id+"/steps", gap, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	if got := a.steps(d.Job.Id, 2); len(got.Steps) != 2 || got.Steps[0].Number != 3 || got.More {
		t.Fatalf("%+v", got)
	}
	refused(t, a.send("GET", "/jobs/"+d.Job.Id+"/steps?after=-1", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, a.send("GET", "/jobs/none/steps", nil), 404, contracts.ErrorCodeNotFound)
}

func TestALongLogIsReadInPages(t *testing.T) {
	a, d := buildingCode(t)
	const all = 20000
	for first := 1; first <= all; first += 200 {
		a.keepSteps(d, stepsFrom(d, first, first+199))
	}
	start := time.Now()
	read := 0
	for {
		page := a.steps(d.Job.Id, read)
		for _, one := range page.Steps {
			if one.Number != read+1 {
				t.Fatal("step", one.Number, "after", read)
			}
			read++
		}
		if !page.More {
			break
		}
		if len(page.Steps) != 1000 {
			t.Fatal(len(page.Steps))
		}
	}
	if read != all || time.Since(start) > 10*time.Second {
		t.Fatal(read, time.Since(start))
	}
	// Also from the middle of a batch.
	if page := a.steps(d.Job.Id, 12345); page.Steps[0].Number != 12346 || !page.More {
		t.Fatal(page.Steps[0].Number)
	}
}

func TestOldLogsAreNotShown(t *testing.T) {
	a, d := buildingCode(t)
	a.keepSteps(d, stepsFrom(d, 1, 2))
	a.offset.Store(int64(91 * 24 * time.Hour))
	if got := a.steps(d.Job.Id, 0); got.Deleted == nil || !*got.Deleted || len(got.Steps) != 0 || got.More {
		t.Fatalf("%+v", got)
	}
	orgs := testkit.List[contracts.Organisation](t, a.store)
	if len(orgs) == 0 {
		orgs = append(orgs, contracts.Organisation{Name: "Us", TimeZone: "UTC", OwnerIds: []string{a.me.Id}})
	}
	orgs[0].LogTime = "1 year"
	testkit.Save(t, a.store, &orgs[0])
	if got := a.steps(d.Job.Id, 0); got.Deleted != nil || len(got.Steps) != 2 {
		t.Fatalf("%+v", got)
	}
}

func TestARunWithItsMoments(t *testing.T) {
	a, d := buildingCode(t)
	a.material(d)
	briefing := contracts.NewBriefing{Delivery: d.Job.Delivery, Entries: []contracts.BriefingEntry{{Key: "goal", Title: "Goal", Source: "Idea", Text: "Pay"}}}
	want[contracts.Briefing](t, a.send("POST", "/jobs/"+d.Job.Id+"/briefings", briefing, "Job-Token", d.Token), 200)
	a.saved(d, "c1", file("secret-name.go"))
	want[contracts.Job](t, a.send("POST", "/jobs/"+d.Job.Id+"/messages", contracts.NewJobMessage{Text: "Look at main.go"}), 200)
	ask := contracts.AskCommand{CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Question: "Change main.go?", Reason: "It is old"}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/ask", ask, "Job-Token", d.Token), 200)
	a.breakOff(d, contracts.BreakReasonCrashed)

	got := a.runDetail(d.Job.Id)
	var kinds []string
	for _, m := range got.Moments {
		kinds = append(kinds, string(m.Kind))
		if strings.Contains(m.Text, ".go") || m.Text == "" {
			t.Error("moment", m.Text)
		}
	}
	if !slices.Equal(kinds, []string{"started", "checkpoint", "message", "card", "broke_off"}) {
		t.Fatal(kinds)
	}
	if got.StartedAt == nil || !slices.Equal(got.Told, []string{"Goal"}) || len(got.Earlier) != 0 || got.Run.JobId != d.Job.Id {
		t.Fatalf("%+v", got)
	}

	// Long after its end it is still there, with the run that came after.
	a.yesTo(ask)
	next := a.take("mac")
	a.handIn(next, a.result(next))
	a.offset.Store(int64(48 * time.Hour))
	got = a.runDetail(d.Job.Id)
	if got.Run.State != contracts.RunStateFinished || got.Moments[len(got.Moments)-1].Kind != contracts.RunMomentKindEnded {
		t.Fatalf("%+v", got)
	}
	refused(t, a.send("GET", "/runs/none", nil), 404, contracts.ErrorCodeNotFound)
}

// yesTo answers the question of an agent, so that its job goes on.
func (a *agents) yesTo(ask contracts.AskCommand) {
	a.t.Helper()
	a.answer(a.card(contracts.DecisionKindQuestions), "Yes")
	a.due(time.Minute)
}

func TestATriedAgainRunNamesTheEarlierOne(t *testing.T) {
	a, d := buildingCode(t)
	a.saved(d, "c1", file("a.go"))
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyBuild && d.StageRun.Attempt == 1 {
			tested(d, cmd, contracts.CheckOutcomeFailed)
		}
	}
	a.handIn(d, a.result(d))
	for range 10 {
		next := a.until(contracts.StageKeyBuild)
		if *next.Job.TaskId == *d.Job.TaskId {
			if got := a.runDetail(next.Job.Id); !slices.Equal(got.Earlier, []string{d.Job.Id}) {
				t.Fatal(got.Earlier)
			}
			return
		}
		a.handIn(next, a.result(next))
	}
	t.Fatal("the task was not tried again")
}

func TestOthersDoNotSeeCostsOrEarlyWork(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf(contracts.RoleOwner, contracts.IdeaStateDiscovery)
	run := contracts.StageRun{ItemKind: "idea", ItemId: idea.Id, Stage: "discovery", Attempt: 1, State: "waiting"}
	testkit.Save(t, e.store, &run)
	job := contracts.Job{StageRunId: run.Id, Size: "standard", Attempt: 1}
	testkit.Save(t, e.store, &job)
	usd := 2.5
	testkit.Save(t, e.store, &contracts.CostLine{
		JobId: job.Id, Provider: "claude", Model: "m", Size: "standard", Input: 1, Usd: &usd, HowKnown: "reported", Time: time.Now(),
	})
	path := "/runs/" + job.Id
	if got := want[contracts.RunDetail](t, e.as(contracts.RoleOwner, "GET", path, nil), 200); got.Run.Usd == nil || *got.Run.Usd != usd {
		t.Fatalf("%+v", got.Run)
	}
	if r := e.change(contracts.RoleOwner, contracts.FeatureCosts, contracts.RoleDeveloper, contracts.LevelOff); r.status != 200 {
		t.Fatal(string(r.body))
	}
	if r := e.change(contracts.RoleOwner, contracts.FeatureEarly, contracts.RoleDeveloper, contracts.LevelView); r.status != 200 {
		t.Fatal(string(r.body))
	}
	seen := e.as(contracts.RoleDeveloper, "GET", path, nil)
	if got := want[contracts.RunDetail](t, seen, 200); got.Run.Usd != nil {
		t.Fatalf("%s", seen.body)
	}
	if r := e.change(contracts.RoleOwner, contracts.FeatureEarly, contracts.RoleDeveloper, contracts.LevelOff); r.status != 200 {
		t.Fatal(string(r.body))
	}
	for _, address := range []string{path, "/jobs/" + job.Id + "/steps"} {
		refused(t, e.as(contracts.RoleDeveloper, "GET", address, nil), 403, contracts.ErrorCodeNotAllowed)
	}
}
