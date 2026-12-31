package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// tool is one on this computer, with a model for each size that is named.
func tool(key string, small, standard, strong string) contracts.ToolHere {
	t := contracts.ToolHere{Tool: key, Ready: true}
	set := func(model string) *string {
		if model == "" {
			return nil
		}
		return &model
	}
	t.Models = &struct {
		Small    *string `json:"small,omitempty"`
		Standard *string `json:"standard,omitempty"`
		Strong   *string `json:"strong,omitempty"`
	}{set(small), set(standard), set(strong)}
	return t
}

func usedUp(t contracts.ToolHere) contracts.ToolHere {
	until := time.Now().Add(time.Hour)
	t.UsedUp, t.UsedUntil = true, &until
	return t
}

func (e *env) with(d contracts.JobDelivery, tools ...contracts.ToolHere) contracts.JobMaterial {
	e.t.Helper()
	return want[contracts.JobMaterial](e.t, e.send("POST", "/jobs/"+d.Job.Id+"/material", contracts.ToolsHere{Tools: tools}, "Job-Token", d.Token), 200)
}

func handOff(jobID, provider, model string) contracts.HandOffCommand {
	return contracts.HandOffCommand{CommandId: id(), JobId: jobID, Choice: contracts.ModelChoice{Provider: provider, Model: model}}
}

func (e *env) rules(change func(*contracts.ProviderRules)) {
	e.t.Helper()
	now := want[contracts.ProviderRules](e.t, e.send("GET", "/provider-rules", nil), 200)
	change(&now)
	want[contracts.ProviderRules](e.t, e.send("PUT", "/provider-rules", now), 200)
}

func (e *env) movesOf(jobID string) []string {
	e.t.Helper()
	run := want[contracts.RunDetail](e.t, e.send("GET", "/runs/"+jobID, nil), 200)
	texts := []string{}
	for _, m := range run.Moments {
		if m.Kind == contracts.RunMomentKindMoved {
			texts = append(texts, m.Text)
		}
	}
	return texts
}

var (
	claude = tool("claude", "haiku", "sonnet", "opus")
	codex  = tool("codex", "mini", "gpt", "")
)

// organised is an app of an organisation, with a build that a computer has.
func organised(t *testing.T) (*agents, contracts.JobDelivery) {
	t.Helper()
	a := newAgents(t, "production")
	testkit.Save(t, a.store, &contracts.Organisation{Name: "Us", TimeZone: "UTC", OwnerIds: []string{a.me.Id}})
	a.quick(contracts.TicketPathQuickFix)
	return a, a.take("mac")
}

func TestMoveByHand(t *testing.T) {
	a, d := organised(t)
	first := a.with(d, claude, codex)
	if first.Tool != "claude" || first.Move != nil {
		t.Fatalf("%+v", first)
	}
	to := want[contracts.HandOffChoices](t, a.send("GET", "/jobs/"+d.Job.Id+"/hand-off", nil), 200)
	if to.Now == nil || to.Now.Model != first.Model || !to.KeepsConversation || len(to.Models) != 5 {
		t.Fatalf("%+v", to)
	}
	if small := to.Models[0]; small.Model != "haiku" || (*small.Smaller != (d.Job.Size != contracts.ModelSizeSmall)) {
		t.Errorf("%+v", small)
	}
	if !a.runOf(d.Job.Id).MayHandOff {
		t.Error("it may be moved")
	}
	refused(t, a.send("POST", "/commands/hand-off", handOff(d.Job.Id, "codex", "unknown")), 409, "wrong_step")
	a.twice("/commands/hand-off", handOff(d.Job.Id, "codex", "gpt"))
	kept := want[contracts.JobKept](t, a.send("POST", "/jobs/"+d.Job.Id+"/renew", contracts.RenewJob{Delivery: 1, Versions: versions}, "Job-Token", d.Token), 200)
	if kept.Job.Wants == nil || kept.Job.Wants.Model != "gpt" {
		t.Fatalf("the runner does not hear of it: %+v", kept.Job)
	}
	// Another tool starts from what the one before left. A key in it is covered.
	broke := brokeOffCommand(d, contracts.BreakReasonMoved)
	left := "Done: the half. Key: ghp_" + strings.Repeat("a1B2", 9)
	broke.Handover = &left
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/broke-off", broke, "Job-Token", d.Token), 200)
	if job := a.jobNow(d.Job.Id); job.Crashes != 0 || job.Handover == nil || strings.Contains(*job.Handover, "ghp_a1B2") {
		t.Fatalf("%+v", job)
	}
	d = a.take("mac")
	second := a.with(d, claude, codex)
	if second.Tool != "codex" || second.Model != "gpt" || second.Handover == nil || !strings.HasPrefix(*second.Handover, "Done: the half.") {
		t.Fatalf("%+v", second)
	}
	if m := second.Move; m == nil || m.Why != contracts.JobMoveWhyByHand || *m.PersonId != a.me.Id {
		t.Fatalf("%+v", m)
	}
	// Asked again, the same move is not written down twice.
	a.with(d, claude, codex)
	if texts := a.movesOf(d.Job.Id); len(texts) != 1 || !strings.Contains(texts[0], "Claude Code · "+first.Model+" to Codex · gpt") ||
		!strings.Contains(texts[0], a.me.Name+" chose this") {
		t.Errorf("%q", texts)
	}
	// A model of the same tool takes the chat along, and the runner says when.
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/hand-off", handOff(d.Job.Id, "codex", "mini")), 200)
	want[contracts.JobKept](t, a.send("POST", "/jobs/"+d.Job.Id+"/renew", contracts.RenewJob{Delivery: d.Job.Delivery, Versions: versions,
		WorksOn: &contracts.ModelChoice{Provider: "codex", Model: "mini"}}, "Job-Token", d.Token), 200)
	moves := *a.jobNow(d.Job.Id).Moves
	if last := moves[len(moves)-1]; len(moves) != 2 || last.KeptConversation == nil || last.Why != contracts.JobMoveWhyByHand {
		t.Errorf("%+v", moves)
	}
}

func TestWhoMayMoveARun(t *testing.T) {
	e := newTeam(t)
	a := &agents{env: e.env, screens: true}
	a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	refused(t, e.as("lead", "POST", "/commands/hand-off", handOff(d.Job.Id, "codex", "gpt")), 403, "not_allowed")
	refused(t, e.as("lead", "GET", "/jobs/"+d.Job.Id+"/hand-off", nil), 403, "not_allowed")
	ended := a.jobNow(d.Job.Id)
	end := contracts.JobEndCancelled
	ended.End = &end
	testkit.Save(t, a.store, &ended)
	refused(t, a.send("POST", "/commands/hand-off", handOff(d.Job.Id, "codex", "gpt")), 409, "wrong_step")
}

// When a plan is used up, the next tool goes on with the same size or a higher
// one, and stays when the plan is back.
func TestPlanUsedUpGoesToTheNextTool(t *testing.T) {
	a, d := organised(t)
	first := a.with(d, claude, codex)
	a.breakOff(d, contracts.BreakReasonTooManyRequests)
	d = a.take("mac")
	m := a.with(d, usedUp(claude), codex)
	if m.Waits != nil || m.Tool != "codex" || m.Move == nil || m.Move.Why != contracts.JobMoveWhyPlanUsedUp {
		t.Fatalf("%+v", m)
	}
	if texts := a.movesOf(d.Job.Id); len(texts) != 1 || !strings.Contains(texts[0], "The plan of Claude Code is used up.") {
		t.Errorf("%q", texts)
	}
	if back := a.with(d, claude, codex); back.Tool != "codex" || back.Move != nil {
		t.Errorf("%s after %s", back.Tool, first.Tool)
	}
	panel := want[contracts.UsagePanel](t, a.send("GET", "/usage", nil), 200)
	if panel.WarnAt != 0.8 {
		t.Error(panel.WarnAt)
	}
}

func TestNeverSmallerWithoutAYes(t *testing.T) {
	a, d := organised(t)
	a.with(d, claude, codex)
	smaller := tool("codex", "mini", "", "")
	job := a.jobNow(d.Job.Id)
	job.Size = contracts.ModelSizeStandard
	testkit.Save(t, a.store, &job)
	m := a.with(d, usedUp(claude), smaller)
	if m.Waits == nil || m.WaitsForAnswer == nil || m.Move != nil {
		t.Fatalf("%+v", m)
	}
	// Asked twice, there is still one card.
	a.with(d, usedUp(claude), smaller)
	card := a.planCard()
	if !strings.Contains(card.Reason, "smaller") || len(*card.Options) != 2 {
		t.Fatalf("%+v", card)
	}
	a.breakOff(d, contracts.BreakReasonAsked)
	a.answers(card, (*card.Options)[0].Key)
	d = a.take("mac")
	if m := a.with(d, usedUp(claude), smaller); m.Waits != nil || m.Model != "mini" || *m.Move.PersonId != a.me.Id {
		t.Fatalf("%+v", m)
	}
}

func (e *env) planCard() contracts.Decision {
	e.t.Helper()
	found := []contracts.Decision{}
	for _, card := range testkit.List[contracts.Decision](e.t, e.store) {
		if card.State == contracts.DecisionStateWaiting && card.Kind == contracts.DecisionKindQuestions {
			found = append(found, card)
		}
	}
	if len(found) != 1 {
		e.t.Fatalf("%d cards", len(found))
	}
	return found[0]
}

func (e *env) answers(card contracts.Decision, answer string) {
	e.t.Helper()
	want[contracts.CommandAnswer](e.t, e.send("POST", "/commands/decide", contracts.DecideCommand{
		CommandId: id(), DecisionId: card.Id, Answer: answer, Versions: card.Versions, Commits: card.Commits}), 200)
	want[contracts.CommandAnswer](e.t, e.send("POST", "/commands/start-now", contracts.StartNowCommand{CommandId: id(), DecisionId: card.Id}), 200)
}

func TestAskBeforeAnotherTool(t *testing.T) {
	a, d := organised(t)
	a.rules(func(r *contracts.ProviderRules) { r.WhenUsedUp = "ask" })
	a.with(d, claude, codex)
	if m := a.with(d, usedUp(claude), codex); m.WaitsForAnswer == nil {
		t.Fatalf("%+v", m)
	}
	card := a.planCard()
	a.breakOff(d, contracts.BreakReasonAsked)
	a.answers(card, "wait_for_plan")
	// It waits without being given out, and without being asked again.
	if r := a.send("POST", "/jobs/take", takeCommand("mac")); r.status != 204 {
		t.Fatalf("%d %s", r.status, r.body)
	}
	if row := a.runOf(d.Job.Id); !strings.Contains(*row.Because, "used up") {
		t.Errorf("%+v", row)
	}
	person := testkit.Get[contracts.Person](t, a.store, a.me.Id)
	for i := range *person.Tools {
		(*person.Tools)[i].UsedUntil = nil
	}
	testkit.Save(t, a.store, &person)
	d = a.take("mac")
	if m := a.with(d, claude, codex); m.Tool != "claude" || m.Waits != nil || m.Move != nil {
		t.Fatalf("%+v", m)
	}
	if a.jobNow(d.Job.Id).WaitsForPlan != nil {
		t.Error("it still waits")
	}
}

func TestWhatIsTurnedOffIsNeverChosen(t *testing.T) {
	a, d := organised(t)
	first := a.with(d, claude, codex)
	a.rules(func(r *contracts.ProviderRules) {
		r.ModelsOff = []contracts.ModelChoice{{Provider: "claude", Model: "sonnet"}, {Provider: "claude", Model: "haiku"}, {Provider: "claude", Model: "opus"}}
	})
	if m := a.with(d, claude, codex); m.Tool != "codex" || m.Move.Why != contracts.JobMoveWhyNotAvailable {
		t.Fatalf("%+v", m)
	}
	refused(t, a.send("POST", "/commands/hand-off", handOff(d.Job.Id, "claude", first.Model)), 409, "wrong_step")
	// Also not when a person had chosen it.
	job := a.jobNow(d.Job.Id)
	job.Wants = &contracts.ModelChoice{Provider: "claude", Model: "opus"}
	testkit.Save(t, a.store, &job)
	if m := a.with(d, claude, codex); m.Tool != "codex" {
		t.Fatalf("%+v", m)
	}
	a.rules(func(r *contracts.ProviderRules) {
		r.ModelsOff, r.ProvidersOff = []contracts.ModelChoice{}, []string{"claude"}
	})
	to := want[contracts.HandOffChoices](t, a.send("GET", "/jobs/"+d.Job.Id+"/hand-off", nil), 200)
	if slices.ContainsFunc(to.Models, func(m contracts.HandOffModel) bool { return m.Provider == "claude" }) {
		t.Errorf("%+v", to.Models)
	}
}

func TestTheOrderOfTheOrganisation(t *testing.T) {
	a, d := organised(t)
	a.rules(func(r *contracts.ProviderRules) { r.Order = []string{"codex", "claude"} })
	if m := a.with(d, claude, codex); m.Tool != "codex" {
		t.Fatalf("%+v", m)
	}
	rules := want[contracts.ProviderRules](t, a.send("GET", "/provider-rules", nil), 200)
	for name, change := range map[string]func(*contracts.ProviderRules){
		"unknown tool": func(r *contracts.ProviderRules) { r.Order = []string{"other"} },
		"twice":        func(r *contracts.ProviderRules) { r.Order = []string{"codex", "codex"} },
		"warning":      func(r *contracts.ProviderRules) { r.WarnAt = 0.99 },
		"when":         func(r *contracts.ProviderRules) { r.WhenUsedUp = "never" },
		"model": func(r *contracts.ProviderRules) {
			r.ModelsOff = []contracts.ModelChoice{{Provider: "other", Model: "x"}}
		},
	} {
		wrong := rules
		change(&wrong)
		if r := a.send("PUT", "/provider-rules", wrong); r.status != 400 {
			t.Errorf("%s: %d %s", name, r.status, r.body)
		}
	}
	all := rules
	all.ProvidersOff = []string{"claude", "codex", "opencode"}
	refused(t, a.send("PUT", "/provider-rules", all), 409, "wrong_step")
}
