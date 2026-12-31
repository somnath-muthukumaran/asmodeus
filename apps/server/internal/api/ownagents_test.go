package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) agentsPath() string { return "/apps/" + e.app.Id + "/agents" }

func copyOf(kind contracts.AgentKey, name string) contracts.NewAgent {
	return contracts.NewAgent{Name: name, CopyOf: kind, When: "Work on the database"}
}

func hasAgent(team contracts.AiTeam, key string) bool {
	return slices.ContainsFunc(team.Agents, func(a contracts.TeamAgent) bool { return a.Key == key })
}

// added makes an own agent that gets work.
func (e *env) added(kind contracts.AgentKey, name string, setup contracts.AgentSetup) contracts.TeamAgent {
	e.t.Helper()
	made := want[contracts.TeamAgent](e.t, e.send("POST", e.agentsPath(), copyOf(kind, name)), 200)
	change := oneAgent(made.Key, made.Revision, setup)
	change.Agents[0].Instructions = new("## Role\n\nYou are " + name + ".")
	draft := agentIn(e.t, want[contracts.AiTeam](e.t, e.send("PUT", e.teamPath(), change), 200), made.Key)
	return agentIn(e.t, want[contracts.AiTeam](e.t, e.send("POST", e.agentsPath()+"/"+made.Key+"/add",
		contracts.DraftAgent{Revision: draft.Revision}), 200), made.Key)
}

func TestADraftIsPrivateUntilSomebodyWithTheRightAddsIt(t *testing.T) {
	e := newTeam(t)
	see := func(role contracts.Role) contracts.AiTeam {
		return want[contracts.AiTeam](t, e.as(role, "GET", e.teamPath(), nil), 200)
	}
	asked := func(role contracts.Role) (n int) {
		for _, news := range want[contracts.Inbox](t, e.as(role, "GET", "/inbox", nil), 200).News {
			if news.Kind == contracts.InboxNewsKindAgentAsked && *news.AppId == e.app.Id {
				n++
			}
		}
		return n
	}
	made := want[contracts.TeamAgent](t, e.as("developer", "POST", e.agentsPath(), copyOf("builder", "Data builder")), 200)
	if made.Key != "own-data-builder" || made.State != contracts.AgentStateDraft || *made.Instructions == "" || made.UsualInstructions != nil {
		t.Fatalf("%+v", made)
	}
	if !hasAgent(see("developer"), made.Key) || hasAgent(see("owner"), made.Key) || hasAgent(see("product"), made.Key) {
		t.Fatal("a draft is not private")
	}
	path := e.agentsPath() + "/" + made.Key
	refused(t, e.send("POST", path+"/add", contracts.DraftAgent{Revision: 1}), 404, contracts.ErrorCodeNotFound)

	// Its maker changes all of it, also what they may not change in the others.
	change := oneAgent(made.Key, 1, contracts.AgentSetup{Effort: new(contracts.EffortHigh), Tools: &[]string{}})
	change.Agents[0].Instructions, change.Agents[0].When = new("Ask before a migration."), new("Migrations")
	refused(t, e.send("PUT", e.teamPath(), change), 404, contracts.ErrorCodeNotFound)
	now := agentIn(t, want[contracts.AiTeam](t, e.as("developer", "PUT", e.teamPath(), change), 200), made.Key)
	if *now.When != "Migrations" || now.UsualInstructions == nil || len(*now.Versions) != 0 {
		t.Fatalf("%+v", now)
	}

	// They may not add it, so this asks for it.
	now = agentIn(t, want[contracts.AiTeam](t, e.as("developer", "POST", path+"/add", contracts.DraftAgent{Revision: 2}), 200), made.Key)
	if now.State != contracts.AgentStateDraft || now.AskedAt == nil || asked("owner") != 1 || asked("developer") != 0 || asked("product") != 0 {
		t.Fatalf("%+v %d", now, asked("owner"))
	}
	if hasAgent(see("product"), made.Key) || !hasAgent(see("lead"), made.Key) {
		t.Fatal("the wrong people see it")
	}
	saysIn(t, e.as("lead", "PUT", e.teamPath(), oneAgent(made.Key, 3, contracts.AgentSetup{})), 409, "Only its maker")
	refused(t, e.as("lead", "DELETE", path, nil), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.as("lead", "POST", path+"/add", contracts.DraftAgent{Revision: 2}), 409, contracts.ErrorCodeWrongStep)
	now = agentIn(t, want[contracts.AiTeam](t, e.as("lead", "POST", path+"/add", contracts.DraftAgent{Revision: 3}), 200), made.Key)
	if now.State != contracts.AgentStateInUse || len(*now.Versions) != 1 || !hasAgent(see("product"), made.Key) || asked("owner") != 0 {
		t.Fatalf("%+v", now)
	}
	refused(t, e.as("developer", "PUT", e.teamPath(), oneAgent(made.Key, now.Revision, contracts.AgentSetup{})), 403, contracts.ErrorCodeNotAllowed)
	saysIn(t, e.as("developer", "DELETE", path, nil), 409, "added already")

	// Only the adding stands in the activity, and nothing makes it a draft again.
	entries := e.activity("owner", "?kind=agents")
	if len(entries) != 1 || *entries[0].Setting.Part != "added" || *entries[0].Agent != "Data builder" || entries[0].Needs != nil {
		t.Fatalf("%+v", entries)
	}
}

func TestAddingNeedsTheRightForEachPartThatDiffers(t *testing.T) {
	e := newTeam(t)
	want[contracts.AccessTable](t, e.change("owner", "tools", "lead", "view"), 200)
	made := want[contracts.TeamAgent](t, e.as("lead", "POST", e.agentsPath(), copyOf("reviewer", "Data reader")), 200)
	want[contracts.AiTeam](t, e.as("lead", "PUT", e.teamPath(), oneAgent(made.Key, 1, contracts.AgentSetup{Tools: &[]string{"Package manager"}})), 200)
	now := want[contracts.AiTeam](t, e.as("lead", "POST", e.agentsPath()+"/"+made.Key+"/add", contracts.DraftAgent{Revision: 2}), 200)
	if got := agentIn(t, now, made.Key); got.State != contracts.AgentStateDraft || got.AskedAt == nil {
		t.Fatalf("%+v", got)
	}
	// Whoever sees no instructions makes no copy of them.
	want[contracts.AccessTable](t, e.change("owner", "instr", "developer", "off"), 200)
	refused(t, e.as("developer", "POST", e.agentsPath(), copyOf("builder", "Mine")), 403, contracts.ErrorCodeNotAllowed)
}

func TestNamesOfAgentsAndDraftsThatAreThrownAway(t *testing.T) {
	e := newTeam(t)
	for _, name := range []string{"builder", "Asmodeus"} {
		saysIn(t, e.send("POST", e.agentsPath(), copyOf("builder", name)), 409, "already an agent")
	}
	for _, body := range []contracts.NewAgent{
		{Name: " ", CopyOf: "builder", When: "x"}, {Name: "Mine", CopyOf: "nobody", When: "x"}, {Name: "Mine", CopyOf: "builder", When: " "},
	} {
		if got := e.send("POST", e.agentsPath(), body); got.status != 400 {
			t.Errorf("%+v: %d %s", body, got.status, got.body)
		}
	}
	// The draft of somebody else is not given away by its name.
	theirs := want[contracts.TeamAgent](t, e.as("developer", "POST", e.agentsPath(), copyOf("tester", "Night tester")), 200)
	mine := want[contracts.TeamAgent](t, e.send("POST", e.agentsPath(), copyOf("tester", "Night tester")), 200)
	if mine.Key == theirs.Key {
		t.Fatal(mine.Key)
	}
	saysIn(t, e.send("POST", e.agentsPath(), copyOf("tester", "night  TESTER")), 409, "already an agent")
	left := want[contracts.AiTeam](t, e.send("DELETE", e.agentsPath()+"/"+mine.Key, nil), 200)
	if hasAgent(left, mine.Key) {
		t.Fatal("it is still there")
	}
	again := want[contracts.TeamAgent](t, e.send("POST", e.agentsPath(), copyOf("tester", "Night tester")), 200)
	if again.Key == mine.Key {
		t.Fatal("a new agent has the key of an old one")
	}
	// Once one of them is added, the other needs another name.
	want[contracts.AiTeam](t, e.send("POST", e.agentsPath()+"/"+again.Key+"/add", contracts.DraftAgent{Revision: 1}), 200)
	saysIn(t, e.as("developer", "POST", e.agentsPath()+"/"+theirs.Key+"/add", contracts.DraftAgent{Revision: 1}), 409, "already an agent")
}

func TestInstructionsAreSavedWithTheirReason(t *testing.T) {
	e := newTeam(t)
	put := func(role contracts.Role, revision int, words, note string) response {
		change := oneAgent("reviewer", revision, contracts.AgentSetup{})
		change.Agents[0].Instructions, change.Agents[0].Note = &words, &note
		return e.as(role, "PUT", e.teamPath(), change)
	}
	first := agentIn(t, want[contracts.AiTeam](t, e.send("GET", e.teamPath(), nil), 200), "reviewer")
	usual := *first.Instructions
	refused(t, put("product", 0, "Be kind.", ""), 403, contracts.ErrorCodeNotAllowed)
	saysIn(t, put("owner", 0, "Use the key AKIA"+"IOSFODNN7EXAMPLE", ""), 400, "key or a password")
	if got := put("owner", 0, strings.Repeat("a", 20001), ""); got.status != 400 {
		t.Fatal(got.status)
	}
	now := agentIn(t, want[contracts.AiTeam](t, put("owner", 0, usual+"\n- Look at the rights first.", "A right was missed"), 200), "reviewer")
	if !strings.HasSuffix(*now.Instructions, "rights first.") || now.UsualInstructions == nil || *(*now.Versions)[0].Note != "A right was missed" {
		t.Fatalf("%+v", now)
	}
	refused(t, put("owner", 0, "Older", ""), 409, contracts.ErrorCodeWrongStep)
	want[contracts.AiTeam](t, put("owner", 1, "Only this.", ""), 200)

	// A version brings its text back, and the built-in one is no own text.
	back := oneAgent("reviewer", 2, contracts.AgentSetup{})
	back.Agents[0].Restored = new(1)
	now = agentIn(t, want[contracts.AiTeam](t, e.send("PUT", e.teamPath(), back), 200), "reviewer")
	if !strings.HasSuffix(*now.Instructions, "rights first.") {
		t.Fatal(*now.Instructions)
	}
	now = agentIn(t, want[contracts.AiTeam](t, put("owner", 3, usual+"\n", ""), 200), "reviewer")
	if now.UsualInstructions != nil || *now.Instructions != usual {
		t.Fatalf("%+v", now)
	}

	entries := e.activity("owner", "?kind=agents")
	if len(entries) != 4 || *entries[1].Setting.Part != "instructions" {
		t.Fatalf("%+v", entries)
	}
	if got := e.restore("owner", entries[1]); got.status != 204 {
		t.Fatal(got.status, string(got.body))
	}
	now = agentIn(t, want[contracts.AiTeam](t, e.send("GET", e.teamPath(), nil), 200), "reviewer")
	if *now.Instructions != "Only this." {
		t.Fatal(*now.Instructions)
	}
	e.change("owner", "instr", "developer", "off")
	if len(e.activity("developer", "?kind=agents")) != 0 {
		t.Error("the words stand in the activity of somebody who may not read them")
	}
	seen := agentIn(t, want[contracts.AiTeam](t, e.as("developer", "GET", e.teamPath(), nil), 200), "reviewer")
	if seen.Instructions != nil || (*seen.Versions)[0].Instructions != nil || (*seen.Versions)[0].Note != nil {
		t.Fatalf("%+v", seen)
	}
}

func TestADraftGetsNoWork(t *testing.T) {
	a := newAgents(t, "production")
	draft := want[contracts.TeamAgent](t, a.send("POST", a.agentsPath(), copyOf("builder", "Data builder")), 200)
	other := a.added("tester", "Night tester", contracts.AgentSetup{})
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyPlan {
			cmd.Agents = &[]string{draft.Key, "made-up"}
		}
	}
	a.split()
	plan := a.until(contracts.StageKeyPlan)
	if offered := a.material(plan).Agents; offered == nil || len(*offered) != 1 || (*offered)[0].Key != other.Key {
		t.Fatalf("%+v", offered)
	}
	d := a.until(contracts.StageKeyBuild)
	if m := a.material(d); m.Agent != "builder" || a.ticketNow(d.StageRun.ItemId).Agents != nil {
		t.Fatal(m.Agent)
	}
}

func TestThePlanSendsWorkToAnOwnAgent(t *testing.T) {
	a := newAgents(t, "production")
	// Without own agents nobody is told about them.
	a.split()
	plan := a.until(contracts.StageKeyPlan)
	if a.material(plan).Agents != nil {
		t.Fatal("it is told about agents that are not there")
	}
	mine := a.added("builder", "Data builder", contracts.AgentSetup{Effort: new(contracts.EffortHigh), Size: new(contracts.AgentSizeStrong)})
	a.added("shaper", "Short shaper", contracts.AgentSetup{})
	if offered := a.material(plan).Agents; offered == nil || len(*offered) != 1 || (*offered)[0].When != "Work on the database" {
		t.Fatalf("%+v", offered)
	}
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyPlan {
			cmd.Agents = &[]string{mine.Key}
		}
	}
	d := a.until(contracts.StageKeyBuild)
	m := a.material(d)
	if m.Agent != mine.Key || m.Effort != contracts.EffortHigh || d.Job.Size != contracts.ModelSizeStrong || !strings.Contains(m.Instructions, "You are Data builder.") {
		t.Fatalf("%s %s %s", m.Agent, m.Effort, d.Job.Size)
	}
	// Turned off, the one that is built in goes on.
	want[contracts.AiTeam](t, a.send("PUT", a.teamPath(), contracts.AiTeamChange{Agents: []contracts.TeamAgentChange{
		{Key: mine.Key, Revision: mine.Revision, Setup: mine.Setup, TurnedOff: new(true)}}}), 200)
	if m := a.material(d); m.Agent != "builder" || strings.Contains(m.Instructions, "Data builder") {
		t.Fatal(m.Agent)
	}
}

func TestAWishGoesToAnOwnAgent(t *testing.T) {
	e := newEnv(t)
	mine := e.added("shaper", "Short shaper", contracts.AgentSetup{})
	e.begun("A list of all orders", false)
	w := e.taken()
	if w.Agents == nil || (*w.Agents)[0].Key != mine.Key {
		t.Fatalf("%+v", w.Agents)
	}
	wish := sorted("idea", "A list of all orders")
	wish.Agents = &[]string{"made-up", mine.Key}
	one := want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Wishes: &[]contracts.SortedWish{wish}}), 200)
	all := e.messages(one.ChatId)
	want[contracts.Message](t, e.send("POST", "/messages/"+all[len(all)-1].Id+"/wish", wishBody(0, "yes")), 200)
	ideas := testkit.List[contracts.Idea](t, e.store)
	if len(ideas) != 1 || ideas[0].Agents == nil || !slices.Equal(*ideas[0].Agents, []string{mine.Key}) {
		t.Fatalf("%+v", ideas)
	}
}

func TestInstructionsAreChangedAndTriedWithoutRunning(t *testing.T) {
	e := newTeam(t)
	about := func(key string, tries bool) contracts.AboutInstructions {
		return contracts.AboutInstructions{Key: key, Instructions: "Build it.", Text: "Never touch a migration.", Tries: tries}
	}
	ask := func(role contracts.Role, key string, tries bool) response {
		return e.as(role, "POST", e.teamPath()+"/words", about(key, tries))
	}
	refused(t, ask("developer", "builder", true), 403, contracts.ErrorCodeNotAllowed)
	refused(t, ask("owner", "nobody", true), 404, contracts.ErrorCodeNotFound)
	draft := want[contracts.TeamAgent](t, e.as("developer", "POST", e.agentsPath(), copyOf("builder", "Mine")), 200)
	want[contracts.Message](t, ask("developer", draft.Key, true), 200)
	refused(t, ask("owner", draft.Key, true), 404, contracts.ErrorCodeNotFound)

	before := e.made()
	for tries, words := range map[bool]string{false: "whole new text of the instructions", true: "Nothing runs"} {
		asked := want[contracts.Message](t, e.send("POST", e.teamPath()+"/words", about("builder", tries)), 200)
		w := e.taken()
		if w.Step != contracts.MessageStepAnswering || *w.AboutInstructions != "Build it." || len(w.Repositories) != 0 || !strings.Contains(w.Instructions, words) {
			t.Fatalf("%+v", w)
		}
		want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Text: new("Build it. Never touch a migration.")}), 200)
		all := e.messages(asked.ChatId)
		if len(all) != 2 || all[1].Text != "Build it. Never touch a migration." || all[1].Wishes != nil {
			t.Fatalf("%+v", all)
		}
	}
	if e.made() != before || len(want[[]contracts.Chat](t, e.send("GET", "/chats", nil), 200)) != 0 {
		t.Error("something was made, or it stands in the list of chats")
	}
	if got := agentIn(t, want[contracts.AiTeam](t, e.send("GET", e.teamPath(), nil), 200), "builder"); got.UsualInstructions != nil {
		t.Error("the instructions were changed")
	}
}
