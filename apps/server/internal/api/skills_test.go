package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) skillsPath(key string) string {
	if key != "" {
		key = "/" + key
	}
	return "/apps/" + e.app.Id + "/skills" + key
}

func aSkill(name string) contracts.NewSkill {
	return contracts.NewSkill{Name: name, When: new("Every email"), Text: new("# What it is for\n\nShort emails.\n\n# Never\n- Promise a day."), Samples: []string{"A refund"}}
}

func changeOf(p contracts.SkillPage) contracts.SkillChange {
	return contracts.SkillChange{Revision: p.Line.Revision, Name: p.Line.Name, When: &p.Line.When, Text: &p.Text, Samples: p.Samples}
}

// skill makes one that agents can have.
func (e *env) skill(name string) contracts.SkillPage {
	e.t.Helper()
	made := want[contracts.SkillPage](e.t, e.send("POST", e.skillsPath(""), aSkill(name)), 200)
	use := changeOf(made)
	use.Use = new(true)
	return want[contracts.SkillPage](e.t, e.send("PUT", e.skillsPath(made.Line.Key), use), 200)
}

func lineOf(all []contracts.SkillLine, key string) *contracts.SkillLine {
	i := slices.IndexFunc(all, func(l contracts.SkillLine) bool { return l.Key == key })
	if i < 0 {
		return nil
	}
	return &all[i]
}

func TestTheLibraryShowsWhatEachSkillReallyDoes(t *testing.T) {
	e := newTeam(t)
	all := want[[]contracts.SkillLine](t, e.as("developer", "GET", e.skillsPath(""), nil), 200)
	if !slices.IsSortedFunc(all, func(a, b contracts.SkillLine) int {
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	}) {
		t.Error("not sorted by name")
	}
	for _, one := range all {
		page := want[contracts.SkillPage](t, e.as("developer", "GET", e.skillsPath(one.Key), nil), 200)
		if page.Text == "" || one.About == "" || one.When == "" || len(page.Samples) == 0 {
			t.Errorf("%s says nothing", one.Key)
		}
		if one.RightFirst != nil || one.Uses != 0 {
			t.Errorf("%s has numbers without work", one.Key)
		}
	}
	if got := lineOf(all, "contract-first-api"); !slices.Equal(got.Always, []string{"builder"}) || !slices.Equal(got.Agents, []string{"builder"}) {
		t.Errorf("%+v", got)
	}
	if got := lineOf(all, "write-migration"); len(got.Always)+len(got.Agents) != 0 {
		t.Errorf("%+v", got)
	}
	if lineOf(all, "steering-replies") != nil {
		t.Error("a skill that no agent of the team can have")
	}
	refused(t, e.send("GET", e.skillsPath("none"), nil), 404, contracts.ErrorCodeNotFound)
}

func TestADraftOfASkillIsPrivateAndReachesNoAgent(t *testing.T) {
	e := newTeam(t)
	body := aSkill("Emails to shops")
	body.When, body.Text = nil, nil
	made := want[contracts.SkillPage](t, e.as("lead", "POST", e.skillsPath(""), body), 200)
	path := e.skillsPath(made.Line.Key)
	if made.Line.State != contracts.SkillStateDraft {
		t.Fatalf("%+v", made)
	}
	refused(t, e.send("GET", path, nil), 404, contracts.ErrorCodeNotFound)
	if lineOf(want[[]contracts.SkillLine](t, e.send("GET", e.skillsPath(""), nil), 200), made.Line.Key) != nil {
		t.Error("others see the draft")
	}
	give := oneAgent("builder", 0, contracts.AgentSetup{Skills: &[]string{made.Line.Key}})
	if got := e.as("lead", "PUT", e.teamPath(), give); got.status != 400 {
		t.Errorf("an agent got a draft: %d %s", got.status, got.body)
	}
	use := changeOf(made)
	use.Use = new(true)
	if got := e.as("lead", "PUT", path, use); got.status != 400 {
		t.Errorf("an empty skill: %d", got.status)
	}
	use.When, use.Text = new("Every email"), new("Be short.")
	now := want[contracts.SkillPage](t, e.as("lead", "PUT", path, use), 200)
	if now.Line.State != contracts.SkillStateInUse || len(now.Versions) != 1 || now.Line.About != "Be short." {
		t.Fatalf("%+v", now)
	}
	want[contracts.SkillPage](t, e.as("developer", "GET", path, nil), 200)
	want[contracts.AiTeam](t, e.as("lead", "PUT", e.teamPath(), give), 200)
	entries := e.activity("owner", "?kind=agents")
	if len(entries) != 2 || *entries[1].Setting.Part != "added" || *entries[1].Skill != "Emails to shops" || (*entries[0].Names)[made.Line.Key] != "Emails to shops" {
		t.Fatalf("%+v", entries)
	}
}

func TestWhoMayChangeSkillsAndWhatIsRefused(t *testing.T) {
	e := newTeam(t)
	one := e.skill("Emails")
	path := e.skillsPath(one.Line.Key)
	refused(t, e.as("developer", "POST", e.skillsPath(""), aSkill("Mine")), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.as("developer", "PUT", path, changeOf(one)), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.as("developer", "PUT", path+"/off", contracts.SkillSwitch{TurnedOff: true}), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.as("developer", "DELETE", path, nil), 403, contracts.ErrorCodeNotAllowed)
	for _, name := range []string{"emails", "Write a safe migration"} {
		saysIn(t, e.send("POST", e.skillsPath(""), aSkill(name)), 409, "already a skill")
	}
	secret := aSkill("Keys")
	secret.Text = new("Use the key AKIA" + "IOSFODNN7EXAMPLE")
	saysIn(t, e.send("POST", e.skillsPath(""), secret), 400, "key or a password")

	built := want[contracts.SkillPage](t, e.send("GET", e.skillsPath("write-migration"), nil), 200)
	saysIn(t, e.send("PUT", e.skillsPath("write-migration"), changeOf(built)), 409, "Make a copy")
	saysIn(t, e.send("DELETE", e.skillsPath("write-migration"), nil), 409, "Turn it off")
	saysIn(t, e.send("PUT", e.skillsPath("security-review/off"), contracts.SkillSwitch{TurnedOff: true}), 409, "need this skill")

	stale := changeOf(one)
	stale.Text = new(*stale.Text + "\n- More.")
	want[contracts.SkillPage](t, e.send("PUT", path, stale), 200)
	saysIn(t, e.send("PUT", path, stale), 409, "in the meantime")
}

func TestVersionsOfASkillAndTheWayBack(t *testing.T) {
	e := newTeam(t)
	one := e.skill("Emails")
	path := e.skillsPath(one.Line.Key)
	change := changeOf(one)
	change.Text, change.Note = new("Be long."), new("Shops asked for it")
	two := want[contracts.SkillPage](t, e.send("PUT", path, change), 200)
	if len(two.Versions) != 2 || *two.Versions[1].Note != "Shops asked for it" {
		t.Fatalf("%+v", two.Versions)
	}
	back := changeOf(two)
	back.Restored = new(1)
	back.Text = new("Something else.")
	if got := e.send("PUT", path, back); got.status != 400 {
		t.Fatalf("a wrong version: %d", got.status)
	}
	back.Text = &one.Text
	three := want[contracts.SkillPage](t, e.send("PUT", path, back), 200)
	if len(three.Versions) != 3 || *three.Versions[2].Restored != 1 || three.Text != one.Text {
		t.Fatalf("%+v", three.Versions)
	}
	// Also from the activity.
	entries := e.activity("owner", "?kind=agents")
	if got := e.restore("owner", entries[0]); got.status/100 != 2 {
		t.Fatalf("%d %s", got.status, got.body)
	}
	if now := want[contracts.SkillPage](t, e.send("GET", path, nil), 200); now.Text != "Be long." {
		t.Fatal(now.Text)
	}
}

func TestADeletedSkillLeavesAllAgentsAndCanComeBack(t *testing.T) {
	e := newTeam(t)
	one := e.skill("Emails")
	given := want[contracts.AiTeam](t, e.send("PUT", e.teamPath(), oneAgent("builder", 0, contracts.AgentSetup{Skills: &[]string{"contract-first-api", one.Line.Key}})), 200)
	if got := agentIn(t, given, "builder"); len(*got.Setup.Skills) != 2 {
		t.Fatalf("%+v", got)
	}
	left := want[[]contracts.SkillLine](t, e.send("DELETE", e.skillsPath(one.Line.Key), nil), 200)
	if lineOf(left, one.Line.Key) != nil {
		t.Fatal("still there")
	}
	now := agentIn(t, want[contracts.AiTeam](t, e.send("GET", e.teamPath(), nil), 200), "builder")
	if now.Setup.Skills != nil || !strings.Contains(*(*now.Versions)[1].Note, "was deleted") {
		t.Fatalf("%+v", now)
	}
	refused(t, e.send("GET", e.skillsPath(one.Line.Key), nil), 404, contracts.ErrorCodeNotFound)
	for _, entry := range e.activity("owner", "?kind=agents") {
		if *entry.Setting.Part == "deleted" {
			if got := e.restore("owner", entry); got.status/100 != 2 {
				t.Fatalf("%d %s", got.status, got.body)
			}
		}
	}
	back := want[contracts.SkillPage](t, e.send("GET", e.skillsPath(one.Line.Key), nil), 200)
	if back.Text != one.Text || len(back.Line.Agents) != 0 {
		t.Fatalf("%+v", back)
	}
}

func TestAnAgentIsToldItsSkillsUntilTheyAreTurnedOff(t *testing.T) {
	a := newAgents(t, "production")
	one := a.skill("Emails")
	want[contracts.AiTeam](t, a.send("PUT", a.teamPath(), oneAgent("builder", 0, contracts.AgentSetup{Skills: &[]string{"write-migration", one.Line.Key}})), 200)
	a.split()
	d := a.until("build")
	told := a.material(d).Instructions
	if !strings.Contains(told, "Promise a day") || !strings.Contains(told, "the way back next to the change") ||
		strings.Contains(told, "Change only the files of your group") {
		t.Fatal(told)
	}
	job, err := store.Get[contracts.Job](a.store, d.Job.Id)
	if err != nil || job.Skills == nil || !slices.Contains(*job.Skills, one.Line.Key) {
		t.Fatalf("%v %+v", err, job.Skills)
	}
	line := want[contracts.SkillPage](t, a.send("GET", a.skillsPath(one.Line.Key), nil), 200).Line
	if line.Uses != 1 || line.Finished != 0 || line.RightFirst != nil {
		t.Fatalf("%+v", line)
	}
	want[contracts.SkillPage](t, a.send("PUT", a.skillsPath(one.Line.Key)+"/off", contracts.SkillSwitch{TurnedOff: true}), 200)
	off := want[contracts.SkillPage](t, a.send("PUT", a.skillsPath("write-migration/off"), contracts.SkillSwitch{TurnedOff: true}), 200)
	if off.Line.State != contracts.SkillStateOff {
		t.Fatalf("%+v", off.Line)
	}
	told = a.material(d).Instructions
	if strings.Contains(told, "Promise a day") || strings.Contains(told, "the way back next to the change") {
		t.Fatal("a skill that is off is still told")
	}
}

func TestRightFirstTimeNeedsEnoughFinishedWork(t *testing.T) {
	e := newTeam(t)
	key := "write-migration"
	// Nine pieces of work are done, one of them only after a check sent it back.
	for n := range 9 {
		idea := e.ideaOf("lead", contracts.IdeaStateDiscovery)
		e.ranWith(idea.Id, 1, n == 0, key)
		if n == 0 {
			e.ranWith(idea.Id, 2, false, key)
		}
	}
	line := func() contracts.SkillLine {
		return want[contracts.SkillPage](t, e.send("GET", e.skillsPath(key), nil), 200).Line
	}
	if got := line(); got.Uses != 9 || got.Finished != 9 || got.RightFirst != nil {
		t.Fatalf("%+v", got)
	}
	e.ranWith(e.ideaOf("lead", contracts.IdeaStateDiscovery).Id, 1, false, key)
	if got := line(); got.Uses != 10 || got.RightFirst == nil || *got.RightFirst != 90 {
		t.Fatalf("%+v", got)
	}
	if got := want[contracts.SkillPage](t, e.send("GET", e.skillsPath("flaky-or-bug"), nil), 200).Line; got.Uses != 0 {
		t.Fatalf("%+v", got)
	}
	e.later(31 * 24 * time.Hour)
	if got := line(); got.Uses != 0 || got.RightFirst != nil {
		t.Fatalf("old work still counts: %+v", got)
	}
}

func (e *env) ranWith(item string, attempt int, sentBack bool, skill string) {
	run := contracts.StageRun{ItemKind: "idea", ItemId: item, Stage: "discovery", Attempt: attempt}
	for _, state := range []contracts.StageRunState{"waiting", "running", "checking", "done"} {
		run.State = state
		if state == "done" && sentBack {
			run.SentBack, run.Reason = true, new("Rework: a check failed")
		}
		testkit.Save(e.t, e.store, &run)
	}
	testkit.Save(e.t, e.store, &contracts.Job{StageRunId: run.Id, Size: "standard", Attempt: attempt, Skills: &[]string{skill}})
}
