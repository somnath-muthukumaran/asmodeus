package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *team) seen(role contracts.Role) []string {
	e.t.Helper()
	ids := []string{}
	for _, idea := range want[[]contracts.Idea](e.t, e.as(role, "GET", "/ideas", nil), 200) {
		ids = append(ids, idea.Id)
	}
	return ids
}

func (e *team) ideasOf(role contracts.Role) contracts.IdeasProgress {
	e.t.Helper()
	return want[contracts.IdeasProgress](e.t, e.as(role, "GET", "/idea-progress", nil), 200)
}

// passed makes a stage of an idea that is through.
func (e *team) passed(ideaID string, stage contracts.StageKey) {
	run := contracts.StageRun{ItemKind: "idea", ItemId: ideaID, Stage: stage, Attempt: 9}
	for _, one := range e.stageRuns("idea", ideaID) {
		run.StrategyKey, run.Strategy = one.StrategyKey, one.Strategy
	}
	for _, state := range []contracts.StageRunState{"waiting", "running", "done"} {
		run.State = state
		testkit.Save(e.t, e.store, &run)
	}
}

func TestWantingAnIdeaToo(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("qa", contracts.IdeaStateNew)
	wants := func(role contracts.Role, wanted bool) contracts.CommandAnswer {
		return want[contracts.CommandAnswer](t, e.as(role, "POST", "/commands/want", contracts.WantCommand{CommandId: id(), IdeaId: idea.Id, Wanted: wanted}), 200)
	}
	by := func(roles ...contracts.Role) {
		t.Helper()
		got := testkit.Get[contracts.Idea](t, e.store, idea.Id).WantedByIds
		if len(got) != len(roles) || slices.ContainsFunc(roles, func(r contracts.Role) bool { return !slices.Contains(got, e.people[r].Id) }) {
			t.Fatal(got, roles)
		}
	}
	wants("design", true)
	wants("lead", true)
	by("design", "lead")
	if again := wants("design", true); again.Effect != contracts.EffectNothing {
		t.Error("counted twice", again)
	}
	wants("design", false)
	by("lead")
	started := e.ideaOf("qa", contracts.IdeaStateDiscovery)
	refused(t, e.as("lead", "POST", "/commands/want", contracts.WantCommand{CommandId: id(), IdeaId: started.Id, Wanted: true}), 409, contracts.ErrorCodeWrongStep)
}

func TestDecliningAndReopening(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("qa", contracts.IdeaStateNew)
	card := testkit.Card(t, e.store, "idea", "idea", idea.Id, []contracts.Role{"product"})
	decline := func(why string) contracts.DeclineCommand {
		return contracts.DeclineCommand{CommandId: id(), IdeaId: idea.Id, Reason: why}
	}
	state := func() contracts.IdeaState { return testkit.Get[contracts.Idea](t, e.store, idea.Id).State }
	refused(t, e.as("product", "POST", "/commands/decline", decline("  ")), 400, contracts.ErrorCodeInvalid)
	refused(t, e.as("design", "POST", "/commands/decline", decline("No")), 403, contracts.ErrorCodeNotAllowed)
	if state() != "new" {
		t.Fatal(state())
	}
	want[contracts.CommandAnswer](t, e.as("product", "POST", "/commands/decline", decline("Too few people ask for it.")), 200)
	if state() != "declined" || testkit.Get[contracts.Decision](t, e.store, card.Id).State != "void" {
		t.Fatal(state(), "the question stays open")
	}
	news := func(role contracts.Role) []contracts.InboxNews {
		return want[contracts.Inbox](t, e.as(role, "GET", "/inbox", nil), 200).News
	}
	if got := news("qa"); len(got) != 1 || got[0].Kind != "declined" || *got[0].Why != "Too few people ask for it." || *got[0].By != "The product" {
		t.Errorf("%+v", got)
	}
	if got := news("product"); len(got) != 0 {
		t.Errorf("not their idea: %+v", got)
	}
	why := func(role contracts.Role) string {
		for _, one := range e.ideasOf(role).Ideas {
			if one.IdeaId == idea.Id && one.Why != nil {
				return *one.Why
			}
		}
		return ""
	}
	if why("lead") != "Too few people ask for it." || why("qa") == "" {
		t.Error("the reason is not kept")
	}
	// Who does not see early ideas hears nothing of one that ended there.
	if slices.Contains(e.seen("developer"), idea.Id) || why("developer") != "" {
		t.Error("a developer sees it")
	}

	reopen := contracts.ReopenCommand{CommandId: id(), IdeaId: idea.Id}
	refused(t, e.as("qa", "POST", "/commands/reopen", reopen), 403, contracts.ErrorCodeNotAllowed)
	want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/reopen", reopen), 200)
	if state() != "new" || why("lead") != "" || len(news("qa")) != 0 {
		t.Error(state(), why("lead"))
	}
	if len(e.stageRuns("idea", idea.Id)) != 0 {
		t.Error("reopening starts work")
	}
}

// Saying no to the question is the same as declining.
func TestNoToANewIdea(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("qa", contracts.IdeaStateNew)
	card := testkit.Card(t, e.store, "idea", "idea", idea.Id, []contracts.Role{"product"})
	want[contracts.CommandAnswer](t, e.as("product", "POST", "/commands/send-back", contracts.SendBackCommand{
		CommandId: id(), DecisionId: card.Id, Note: "Not now.", Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{},
	}), 200)
	want[contracts.CommandAnswer](t, e.as("product", "POST", "/commands/start-now", contracts.StartNowCommand{CommandId: id(), DecisionId: card.Id}), 200)
	news := want[contracts.Inbox](t, e.as("qa", "GET", "/inbox", nil), 200).News
	if len(news) != 1 || *news[0].Why != "Not now." || news[0].By == nil || *news[0].By != "The product" {
		t.Errorf("%+v", news)
	}
}

func TestWhoSeesWhichIdea(t *testing.T) {
	e := newTeam(t)
	draft := e.idea("Only mine")
	fresh := e.ideaOf("owner", contracts.IdeaStateNew)
	secret := e.ideaOf("owner", contracts.IdeaStateScreens)
	split := e.ideaOf("owner", contracts.IdeaStateInBuild)
	own := e.ideaOf("developer", contracts.IdeaStateDiscovery)
	stop := func(idea contracts.Idea, tickets bool) {
		if tickets {
			e.passed(idea.Id, "slicing")
		}
		idea.State = contracts.IdeaStateCancelled
		testkit.Save(t, e.store, &idea)
	}
	before := e.ideaOf("owner", contracts.IdeaStateRequirements)
	after := e.ideaOf("owner", contracts.IdeaStateInBuild)
	stop(before, false)
	stop(after, true)

	for role, ids := range map[contracts.Role][]string{
		"lead":      {fresh.Id, secret.Id, split.Id, own.Id, before.Id, after.Id},
		"developer": {split.Id, own.Id, after.Id},
	} {
		got := e.seen(role)
		if len(got) != len(ids) || slices.ContainsFunc(ids, func(one string) bool { return !slices.Contains(got, one) }) {
			t.Errorf("%s sees %v, want %v", role, got, ids)
		}
	}
	refused(t, e.as("lead", "GET", "/ideas/"+draft.Id, nil), 404, contracts.ErrorCodeNotFound)
	if want[contracts.Idea](t, e.send("GET", "/ideas/"+draft.Id, nil), 200).Title != "Only mine" {
		t.Error("their own draft")
	}

	// A number, and nothing about which one.
	r := e.as("developer", "GET", "/idea-progress", nil)
	got := want[contracts.IdeasProgress](t, r, 200)
	if len(got.Preparing) != 1 || got.Preparing[0].Ideas != 1 || got.Preparing[0].AppId != e.app.Id {
		t.Errorf("%+v", got.Preparing)
	}
	if strings.Contains(string(r.body), secret.Id) || strings.Contains(string(r.body), fresh.Id) {
		t.Error("it names a hidden idea")
	}
	if all := e.ideasOf("lead"); len(all.Preparing) != 0 {
		t.Errorf("nothing is hidden from a lead: %+v", all.Preparing)
	}
}

func TestYesesOfAnIdea(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("owner", contracts.IdeaStateNew)
	far := func() [2]int {
		t.Helper()
		for _, one := range e.ideasOf("lead").Ideas {
			if one.IdeaId == idea.Id {
				return [2]int{one.Yeses, one.Gates}
			}
		}
		t.Fatal("not there")
		return [2]int{}
	}
	if far() != [2]int{0, 0} {
		t.Error("before it starts", far())
	}
	want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/start", startCommand("idea", idea.Id)), 200)
	if far() != [2]int{0, 3} {
		t.Error("started", far())
	}
	e.passed(idea.Id, "prd")
	if far() != [2]int{1, 3} {
		t.Error("one yes", far())
	}
	stored := testkit.Get[contracts.Idea](t, e.store, idea.Id)
	stored.ScreensChange = ptr(false)
	testkit.Save(t, e.store, &stored)
	if far() != [2]int{1, 2} {
		t.Error("without screens there is no gate for them", far())
	}
}
