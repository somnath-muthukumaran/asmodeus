package api

import (
	"slices"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) teamPath() string { return "/apps/" + e.app.Id + "/ai-team" }

func agentIn(t *testing.T, team contracts.AiTeam, key string) contracts.TeamAgent {
	t.Helper()
	i := slices.IndexFunc(team.Agents, func(a contracts.TeamAgent) bool { return a.Key == key })
	if i < 0 {
		t.Fatal("no agent " + key)
	}
	return team.Agents[i]
}

func oneAgent(key string, revision int, setup contracts.AgentSetup) contracts.AiTeamChange {
	return contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{{Key: key, Revision: revision, Setup: setup}}}
}

var fable = contracts.ModelChoice{Provider: "codex", Model: "gpt-6"}

func models(before, after contracts.ModelChoices) *contracts.TeamModelsChange {
	return &contracts.TeamModelsChange{Before: before, After: after}
}

// A role with models on Edit and tools on View changes only models, also past
// the page.
func TestEachPartOfAnAgentNeedsItsOwnRight(t *testing.T) {
	e := newTeam(t)
	first := want[contracts.AiTeam](t, e.as("product", "GET", e.teamPath(), nil), 200)
	if len(first.Agents) != 6 || first.ToolsOff == nil || first.Models == nil || first.Agents[0].Versions == nil || *first.Agents[0].Instructions == "" {
		t.Fatalf("%+v", first)
	}
	low := contracts.EffortLow
	put := func(role contracts.Role, change contracts.AiTeamChange) response {
		return e.as(role, "PUT", e.teamPath(), change)
	}

	all := contracts.AgentSetup{Effort: &low, Tools: &[]string{}}
	refused(t, put("product", oneAgent("builder", 0, all)), 403, contracts.ErrorCodeNotAllowed)
	mixed := oneAgent("builder", 0, contracts.AgentSetup{Tools: &[]string{}})
	mixed.Models = models(contracts.ModelChoices{}, contracts.ModelChoices{Strong: &fable})
	refused(t, put("product", mixed), 403, contracts.ErrorCodeNotAllowed)
	if now := want[contracts.AiTeam](t, e.as("product", "GET", e.teamPath(), nil), 200); now.Models.Strong != nil || agentIn(t, now, "builder").Revision != 0 {
		t.Fatal("a part of a refused change holds")
	}
	refused(t, put("developer", oneAgent("builder", 0, contracts.AgentSetup{Effort: &low})), 403, contracts.ErrorCodeNotAllowed)

	mixed.Agents[0].Setup = contracts.AgentSetup{Effort: &low}
	now := want[contracts.AiTeam](t, put("product", mixed), 200)
	if got := agentIn(t, now, "builder"); *got.Setup.Effort != low || got.Setup.Tools != nil || *now.Models.Strong != fable {
		t.Fatalf("%+v", now)
	}
}

func TestPartsThatAreHiddenAreLeftOutAndStay(t *testing.T) {
	e := newTeam(t)
	low, high := contracts.EffortLow, contracts.EffortHigh
	set := contracts.AgentSetup{Effort: &low, Skills: &[]string{"write-migration"}, Tools: &[]string{}}
	want[contracts.AiTeam](t, e.send("PUT", e.teamPath(), oneAgent("builder", 0, set)), 200)
	for _, feature := range []contracts.Feature{"tools", "instr", "skills"} {
		if got := e.change("owner", feature, "product", "off"); got.status != 200 {
			t.Fatal(string(got.body))
		}
	}
	seen := want[contracts.AiTeam](t, e.as("product", "GET", e.teamPath(), nil), 200)
	got := agentIn(t, seen, "builder")
	if got.Setup.Tools != nil || got.Setup.Skills != nil || got.Instructions != nil || got.Versions != nil || *got.Setup.Effort != low {
		t.Fatalf("%+v", got)
	}
	want[contracts.AiTeam](t, e.as("product", "PUT", e.teamPath(), oneAgent("builder", 1, contracts.AgentSetup{Effort: &high})), 200)
	kept := agentIn(t, want[contracts.AiTeam](t, e.send("GET", e.teamPath(), nil), 200), "builder")
	if *kept.Setup.Effort != high || !slices.Equal(*kept.Setup.Skills, *set.Skills) || kept.Setup.Tools == nil {
		t.Fatalf("%+v", kept.Setup)
	}

	e.change("owner", "models", "product", "off")
	refused(t, e.as("product", "GET", e.teamPath(), nil), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.as("product", "PUT", e.teamPath(), oneAgent("builder", 2, set)), 403, contracts.ErrorCodeNotAllowed)
}

func TestTheNextJobWorksAsItWasSetUp(t *testing.T) {
	a := newAgents(t, "production")
	a.split()
	d := a.until(contracts.StageKeyBuild)
	usual := a.material(d)
	if usual.Effort != "medium" || usual.ToolRules.ToolsOff != nil {
		t.Fatalf("%s %v", usual.Effort, usual.ToolRules.ToolsOff)
	}
	strong, low := contracts.AgentSizeStrong, contracts.EffortLow
	change := oneAgent("builder", 0, contracts.AgentSetup{Size: &strong, Effort: &low, Tools: &[]string{}})
	if price := want[contracts.TeamPrice](t, a.send("POST", a.teamPath()+"/price", change), 200); price.After.High <= price.Now.High {
		t.Fatalf("%+v", price)
	}
	if same := a.material(d); same.Effort != "medium" {
		t.Fatal("a look at the price sets something")
	}
	want[contracts.AiTeam](t, a.send("PUT", a.teamPath(), change), 200)
	m := a.material(d)
	if m.Effort != low || m.ToolRules.ToolsOff == nil || !slices.Contains(*m.ToolRules.ToolsOff, "Package manager") {
		t.Fatalf("%s %v", m.Effort, m.ToolRules.ToolsOff)
	}
	// The job that was there keeps its size. The next one has the new one.
	if d.Job.Size == contracts.ModelSizeStrong {
		t.Fatal("it was strong before")
	}
	a.quick(contracts.TicketPathQuickFix)
	if next := a.until(contracts.StageKeyBuild); next.Job.Id != d.Job.Id && next.Job.Size != contracts.ModelSizeStrong {
		t.Fatal(next.Job.Size)
	}
}

func TestAReviewerAddsNoParts(t *testing.T) {
	a := newAgents(t, "production")
	a.split()
	d := a.until(contracts.StageKeyReview)
	if off := a.material(d).ToolRules.ToolsOff; off == nil || !slices.Equal(*off, []string{"Package manager"}) {
		t.Fatal(off)
	}
	want[contracts.AiTeam](t, a.send("PUT", a.teamPath(), oneAgent("reviewer", 0, contracts.AgentSetup{Tools: &[]string{"Package manager"}})), 200)
	if off := a.material(d).ToolRules.ToolsOff; off != nil {
		t.Fatal(*off)
	}
}

func TestAiTeamChangesThatAreRefused(t *testing.T) {
	e := newTeam(t)
	size := func(s contracts.AgentSize) contracts.AgentSetup { return contracts.AgentSetup{Size: &s} }
	twice := oneAgent("builder", 0, size("strong"))
	twice.Agents = append(twice.Agents, twice.Agents[0])
	for name, one := range map[string]struct {
		change contracts.AiTeamChange
		status int
	}{
		"a reviewer below the writer":    {oneAgent("reviewer", 0, size("small")), 400},
		"a size that only a builder has": {oneAgent("shaper", 0, size("by_ticket")), 400},
		"no size":                        {oneAgent("shaper", 0, size("huge")), 400},
		"no effort":                      {oneAgent("shaper", 0, contracts.AgentSetup{Effort: new(contracts.Effort("huge"))}), 400},
		"no such skill":                  {oneAgent("shaper", 0, contracts.AgentSetup{Skills: &[]string{"magic"}}), 400},
		"a skill of the built-in one":    {oneAgent("shaper", 0, contracts.AgentSetup{Skills: &[]string{"steering-replies"}}), 400},
		"a tool that is not connected":   {oneAgent("shaper", 0, contracts.AgentSetup{Tools: &[]string{"Sentry"}}), 400},
		"no such agent":                  {oneAgent("somebody", 0, contracts.AgentSetup{}), 404},
		"one that is seen as older":      {oneAgent("shaper", 3, size("strong")), 409},
		"the same agent twice":           {twice, 400},
		"one of the six turned off": {contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{
			{Key: "tester", TurnedOff: new(true)}}}, 400},
		"no such tool for a size": {contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{}, Models: models(contracts.ModelChoices{},
			contracts.ModelChoices{Small: &contracts.ModelChoice{Provider: "nobody", Model: "x"}})}, 400},
		"other models than seen": {contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{},
			Models: models(contracts.ModelChoices{Small: &fable}, contracts.ModelChoices{})}, 409},
	} {
		if got := e.send("PUT", e.teamPath(), one.change); got.status != one.status {
			t.Errorf("%s: %d %s", name, got.status, got.body)
		}
	}

	path := "/apps/" + e.app.Id + "/tool-rules"
	rules := want[contracts.ToolRules](t, e.send("GET", path, nil), 200)
	want[contracts.ToolRules](t, e.send("PUT", path, otherRules(rules, func(r *contracts.ToolRules) { r.ToolsOff = &[]string{"Package manager"} })), 200)
	saysIn(t, e.send("PUT", e.teamPath(), oneAgent("reviewer", 0, contracts.AgentSetup{Tools: &[]string{"Package manager"}})), 403, "off for this app")

	provider := want[contracts.ProviderRules](t, e.send("GET", "/provider-rules", nil), 200)
	provider.ModelsOff = append(provider.ModelsOff, fable)
	if got := e.send("PUT", "/provider-rules", provider); got.status != 200 {
		t.Fatal(string(got.body))
	}
	saysIn(t, e.send("PUT", e.teamPath(), contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{},
		Models: models(contracts.ModelChoices{}, contracts.ModelChoices{Small: &fable})}), 403, "turned off")
	e.archiveApp(e.app.Id, true)
	saysIn(t, e.send("PUT", e.teamPath(), oneAgent("builder", 0, size("strong"))), 409, "archived")
}

func TestAnAgentGoesBackToAnEarlierSetup(t *testing.T) {
	e := newTeam(t)
	put := func(change contracts.AiTeamChange) contracts.TeamAgent {
		t.Helper()
		return agentIn(t, want[contracts.AiTeam](t, e.send("PUT", e.teamPath(), change), 200), "tester")
	}
	low, high, usual := contracts.EffortLow, contracts.EffortHigh, contracts.EffortMedium
	put(oneAgent("tester", 0, contracts.AgentSetup{Effort: &low}))
	put(oneAgent("tester", 1, contracts.AgentSetup{Effort: &high}))
	if same := put(oneAgent("tester", 2, contracts.AgentSetup{Effort: &high})); same.Revision != 2 || len(*same.Versions) != 2 {
		t.Fatalf("%+v", same)
	}
	back := oneAgent("tester", 2, contracts.AgentSetup{Effort: &high, Tools: &[]string{}})
	back.Agents[0].Restored = new(1)
	if got := e.send("PUT", e.teamPath(), back); got.status != 400 {
		t.Fatal(got.status, string(got.body))
	}
	back.Agents[0].Setup = contracts.AgentSetup{Effort: &low}
	if now := put(back); *now.Setup.Effort != low || *(*now.Versions)[2].Restored != 1 || (*now.Versions)[2].ById != e.me.Id {
		t.Fatalf("%+v", now)
	}
	// As it was built in, however that is said.
	if now := put(oneAgent("tester", 3, contracts.AgentSetup{Effort: &usual, Tools: &[]string{"Package manager"}})); now.Setup != (contracts.AgentSetup{}) {
		t.Fatalf("%+v", now.Setup)
	}
}

func TestAnOwnAgentCanBeTurnedOffAndStays(t *testing.T) {
	e := newTeam(t)
	kind := contracts.AgentKeyBuilder
	mine := contracts.Agent{AppId: e.app.Id, Key: "mine", Name: "Mine", CopyOf: &kind, State: contracts.AgentStateInUse, Versions: []contracts.AgentVersion{}}
	testkit.Save(t, e.store, &mine)
	hidden := contracts.Agent{AppId: e.app.Id, Key: "draft", Name: "Draft", CopyOf: &kind, State: contracts.AgentStateDraft, Versions: []contracts.AgentVersion{}}
	testkit.Save(t, e.store, &hidden)
	off := contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{{Key: "mine", Revision: mine.Revision, TurnedOff: new(true)}}}
	refused(t, e.as("developer", "PUT", e.teamPath(), off), 403, contracts.ErrorCodeNotAllowed)
	now := want[contracts.AiTeam](t, e.send("PUT", e.teamPath(), off), 200)
	if got := agentIn(t, now, "mine"); got.State != contracts.AgentStateOff || len(now.Agents) != 7 {
		t.Fatalf("%+v", now.Agents)
	}
}

func TestChangesOfAgentsStandInTheActivity(t *testing.T) {
	e := newTeam(t)
	low := contracts.EffortLow
	change := oneAgent("builder", 0, contracts.AgentSetup{Effort: &low, Skills: &[]string{}, Tools: &[]string{}, Size: new(contracts.AgentSizeStrong)})
	change.Models = models(contracts.ModelChoices{}, contracts.ModelChoices{Strong: &fable})
	want[contracts.AiTeam](t, e.send("PUT", e.teamPath(), change), 200)
	made := e.activity("owner", "?kind=agents")
	if len(made) != 5 {
		t.Fatalf("%+v", made)
	}
	for _, entry := range made {
		if *entry.AppId != e.app.Id || entry.Setting.Setting == "agent" && *entry.Agent != "Builder" {
			t.Errorf("%+v", entry)
		}
		if got := e.restore("owner", entry); got.status != 204 {
			t.Errorf("%+v: %d %s", entry.Setting, got.status, got.body)
		}
	}
	now := want[contracts.AiTeam](t, e.send("GET", e.teamPath(), nil), 200)
	if got := agentIn(t, now, "builder"); got.Setup != (contracts.AgentSetup{}) || now.Models.Strong != nil {
		t.Fatalf("%+v %+v", got.Setup, now.Models)
	}
	// Whoever may not see the tools of agents does not read about them there.
	e.change("owner", "tools", "admin", "off")
	for _, entry := range e.activity("admin", "?kind=agents") {
		if entry.Setting.Part != nil && *entry.Setting.Part == "tools" {
			t.Error("an admin reads about the tools")
		}
	}
}
