package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

var toolsHere = contracts.ToolsHere{Tools: []contracts.ToolHere{{Tool: "claude", Ready: true}}}

func (e *env) material(d contracts.JobDelivery) contracts.JobMaterial {
	e.t.Helper()
	return want[contracts.JobMaterial](e.t, e.send("POST", "/jobs/"+d.Job.Id+"/material", toolsHere, "Job-Token", d.Token), 200)
}

func TestMaterialOfAJob(t *testing.T) {
	a := newAgents(t, "production")
	a.split()
	d := a.until(contracts.StageKeyBuild)
	m := a.material(d)
	if m.Agent != "builder" || m.Tool != "claude" || m.Model == "" || m.Waits != nil || m.Ticket == nil || m.Idea == nil ||
		m.Mode != contracts.AgentModeAskFirst || len(m.Repositories) == 0 || len(m.ToolRules.Commands.Never) == 0 {
		t.Fatalf("%+v", m)
	}
	if len(m.Documents) != len(d.StageRun.Reads) || len(m.Documents) == 0 || m.Documents[0].Content == nil {
		t.Fatalf("documents %+v", m.Documents)
	}
	if !strings.Contains(m.Instructions, "Base instructions") {
		t.Fatal("no instructions")
	}

	// The model is the one that the tool itself names for the size.
	own := "own-standard"
	here := contracts.ToolsHere{Tools: []contracts.ToolHere{{Tool: "codex", Ready: true}}}
	here.Tools[0].Models = &struct {
		Small    *string `json:"small,omitempty"`
		Standard *string `json:"standard,omitempty"`
		Strong   *string `json:"strong,omitempty"`
	}{Standard: &own}
	named := want[contracts.JobMaterial](t, a.send("POST", "/jobs/"+d.Job.Id+"/material", here, "Job-Token", d.Token), 200)
	if named.Tool != "codex" || named.Model != own {
		t.Fatalf("%s %s", named.Tool, named.Model)
	}

	// Without a ready tool the job waits, and says why.
	none := want[contracts.JobMaterial](t, a.send("POST", "/jobs/"+d.Job.Id+"/material",
		contracts.ToolsHere{Tools: []contracts.ToolHere{{Tool: "claude"}}}, "Job-Token", d.Token), 200)
	if none.Waits == nil || *none.Waits == "" {
		t.Fatalf("%+v", none.Waits)
	}
}

// The instructions of an agent are only for the runner that has the job.
func TestWhoGetsTheMaterial(t *testing.T) {
	a := newAgents(t, "production")
	a.started("Pay later")
	d := a.take("mac")
	path := "/jobs/" + d.Job.Id + "/material"
	refused(t, a.send("POST", path, toolsHere), 403, contracts.ErrorCodeNotAllowed)
	refused(t, a.send("POST", path, toolsHere, "Job-Token", "wrong"), 403, contracts.ErrorCodeNotAllowed)
	secret := a.material(d).Instructions
	secret = secret[strings.Index(secret, "Base instructions"):][:200]

	briefing := contracts.NewBriefing{Delivery: 1, Entries: []contracts.BriefingEntry{{Key: "goal", Title: "Goal", Source: "Idea", Text: "Pay later"}}}
	keep := "/jobs/" + d.Job.Id + "/briefings"
	refused(t, a.send("POST", keep, briefing), 403, contracts.ErrorCodeNotAllowed)
	want[contracts.Briefing](t, a.send("POST", keep, briefing, "Job-Token", d.Token), 200)
	// Sent twice, the first one stays.
	again := briefing
	again.Entries = []contracts.BriefingEntry{}
	if kept := want[contracts.Briefing](t, a.send("POST", keep, again, "Job-Token", d.Token), 200); len(kept.Entries) != 1 {
		t.Fatalf("%+v", kept)
	}
	a.restart()
	list := want[[]contracts.Briefing](t, a.send("GET", keep, nil), 200)
	if len(list) != 1 || list[0].Entries[0].Text != "Pay later" || list[0].Delivery != 1 {
		t.Fatalf("%+v", list)
	}
	for _, other := range []string{"/events", keep, "/ideas", "/stage-runs?itemKind=idea&itemId=" + d.StageRun.ItemId} {
		if strings.Contains(string(a.send("GET", other, nil).body), secret) {
			t.Error(other, "shows the instructions")
		}
	}

	// After the result the token opens nothing any more.
	a.handIn(d, a.result(d))
	refused(t, a.send("POST", path, toolsHere, "Job-Token", d.Token), 409, contracts.ErrorCodeWrongStep)
	refused(t, a.send("POST", keep, briefing, "Job-Token", d.Token), 409, contracts.ErrorCodeWrongStep)
	refused(t, a.send("GET", "/jobs/none/briefings", nil), 404, contracts.ErrorCodeNotFound)
}

// A yes to a wish holds for exactly this wish, and a no is told too.
func TestWishesAndAnswers(t *testing.T) {
	a := newAgents(t, "production")
	a.started("Pay later")
	d := a.take("mac")
	ask := func(what string, yes bool) {
		cmd := contracts.AskCommand{CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Question: "May I add " + what + "?",
			Reason: "It reads dates", Access: &contracts.AccessWish{Kind: "package", What: what}}
		card := a.twice("/commands/ask", cmd, "Job-Token", d.Token).Decision
		if card.Kind != contracts.DecisionKindAccess {
			t.Fatalf("%+v", card)
		}
		if m := a.material(d); slices.ContainsFunc(m.Wishes, func(w contracts.AnsweredWish) bool { return w.Wish.What == what }) {
			t.Fatal("answered before a person did")
		}
		if yes {
			a.yes(contracts.DecisionKindAccess)
		} else {
			a.sendBack(contracts.DecisionKindAccess, "Use what is there", "")
		}
		a.due(time.Minute)
	}
	ask("dates@2.1.0", true)
	ask("moment@2.0.0", false)
	wishes := a.material(d).Wishes
	if len(wishes) != 2 || !wishes[0].Allowed || wishes[0].Wish.What != "dates@2.1.0" || wishes[1].Allowed {
		t.Fatalf("%+v", wishes)
	}
	file := contracts.AskCommand{CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Question: "Change .env?",
		Reason: "It needs a new name", Access: &contracts.AccessWish{Kind: "file", What: ".env"}}
	closed := a.twice("/commands/ask", file, "Job-Token", d.Token).Decision
	if closed.Kind != contracts.DecisionKindFile || closed.Question != "Will you change “.env” yourself?" ||
		!strings.Contains(closed.AfterYes, "You make this change yourself") {
		t.Fatalf("%+v", closed)
	}
	a.yes(contracts.DecisionKindFile)
	a.due(time.Minute)
	if m := a.material(d); len(m.Wishes) != 3 || !m.Wishes[2].Allowed || m.Wishes[2].Wish.What != ".env" {
		t.Fatalf("%+v", m.Wishes)
	}
	question := contracts.AskCommand{CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Question: "Which bank?", Reason: "Two are named"}
	card := a.twice("/commands/ask", question, "Job-Token", d.Token).Decision
	a.answer(*card, "The first one")
	a.due(time.Minute)
	if answers := a.material(d).Answers; len(answers) != 1 || answers[0].Answer != "The first one" {
		t.Fatalf("%+v", answers)
	}
}

// A yes for a month does not raise the budget of the next one.
func TestAYesHoldsForOneMonth(t *testing.T) {
	a := newAgents(t, "production")
	a.limits(contracts.Limits{MonthUSD: new(0.5)})
	a.started("Pay later")
	if _, ok := a.takes("mac"); ok {
		t.Fatal("over the budget")
	}
	a.yes(contracts.DecisionKindBudget)
	if _, ok := a.takes("mac"); !ok {
		t.Fatal("the yes changed nothing")
	}
	a.offset.Store(int64(40 * 24 * time.Hour))
	a.started("Pay sooner")
	if _, ok := a.takes("linux"); ok {
		t.Fatal("the yes was only for the month before")
	}
	if got := *testkit.Get[contracts.App](t, a.store, a.app.Id).Limits.MonthUSD; got != 0.5 {
		t.Fatal(got)
	}
}
