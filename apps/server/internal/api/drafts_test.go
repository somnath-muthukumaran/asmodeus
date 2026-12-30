package api

import (
	"slices"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *team) draft(role contracts.Role, begin bool) contracts.Idea {
	e.t.Helper()
	return want[contracts.Idea](e.t, e.as(role, "POST", "/ideas", contracts.IdeaNew{
		AppId: e.app.Id, Title: "Store credit", Problem: new("Refunds take days."), Begin: &begin,
	}), 201)
}

func (e *team) sendIdea(role contracts.Role, ideaID string) response {
	return e.as(role, "POST", "/commands/send-idea", contracts.SendIdeaCommand{CommandId: id(), IdeaId: ideaID})
}

func TestADraftIsOnlySeenByItsWriter(t *testing.T) {
	e := newTeam(t)
	draft := e.draft("developer", false)
	if draft.State != contracts.IdeaStateDraft || !slices.Contains(e.seen("developer"), draft.Id) {
		t.Fatal(draft.State, "the writer does not see it")
	}
	for role := range e.people {
		if role == "developer" {
			continue
		}
		if slices.Contains(e.seen(role), draft.Id) {
			t.Errorf("%s sees it in the list", role)
		}
		for _, r := range []response{
			e.as(role, "GET", "/ideas/"+draft.Id, nil),
			e.as(role, "GET", "/attachments?itemKind=idea&itemId="+draft.Id, nil),
			e.as(role, "PATCH", "/ideas/"+draft.Id, contracts.IdeaChange{Revision: draft.Revision, Title: new("Mine")}),
			e.as(role, "DELETE", "/ideas/"+draft.Id, nil),
			e.sendIdea(role, draft.Id),
		} {
			refused(t, r, 404, contracts.ErrorCodeNotFound)
		}
	}
}

func TestSendingADraft(t *testing.T) {
	e := newTeam(t)
	state := func(id string) contracts.IdeaState { return testkit.Get[contracts.Idea](t, e.store, id).State }
	cards := func(id string) int {
		return len(slices.DeleteFunc(testkit.List[contracts.Decision](t, e.store), func(c contracts.Decision) bool {
			return c.ItemId != id || c.Kind != contracts.DecisionKindIdea
		}))
	}

	// Who may start work starts it, in one step or in two.
	if idea := e.draft("product", true); idea.State != contracts.IdeaStateDiscovery || cards(idea.Id) != 0 {
		t.Error(idea.State)
	}
	own := e.draft("product", false)
	want[contracts.CommandAnswer](t, e.sendIdea("product", own.Id), 200)
	if state(own.Id) != contracts.IdeaStateDiscovery {
		t.Error(state(own.Id))
	}
	refused(t, e.sendIdea("product", own.Id), 409, contracts.ErrorCodeWrongStep)

	// For everybody else it becomes a suggestion, and nothing runs.
	for _, begin := range []bool{true, false} {
		idea := e.draft("developer", begin)
		if !begin {
			want[contracts.CommandAnswer](t, e.sendIdea("developer", idea.Id), 200)
		}
		if state(idea.Id) != contracts.IdeaStateNew || cards(idea.Id) != 1 || len(e.stageRuns("idea", idea.Id)) != 0 {
			t.Errorf("%s, %d cards, %d runs", state(idea.Id), cards(idea.Id), len(e.stageRuns("idea", idea.Id)))
		}
		if !slices.Contains(e.seen("product"), idea.Id) {
			t.Error("who decides does not see it")
		}
	}
}

func TestSendingNeedsAProblem(t *testing.T) {
	e := newTeam(t)
	yes := true
	refused(t, e.as("product", "POST", "/ideas", contracts.IdeaNew{AppId: e.app.Id, Title: "Store credit", Begin: &yes}), 400, contracts.ErrorCodeInvalid)
	if len(testkit.List[contracts.Idea](t, e.store)) != 0 {
		t.Fatal("a refused idea was made")
	}
	idea := want[contracts.Idea](t, e.as("product", "POST", "/ideas", contracts.IdeaNew{AppId: e.app.Id, Title: "Store credit", Problem: new(" ")}), 201)
	refused(t, e.sendIdea("product", idea.Id), 400, contracts.ErrorCodeInvalid)
}

func TestANewIdeaTakesTheFilesThatWereKept(t *testing.T) {
	e := newTeam(t)
	me := e.me
	kept := e.attach("person", me.Id, "sketch.png", "x", false)
	idea := want[contracts.Idea](t, e.send("POST", "/ideas", contracts.IdeaNew{
		AppId: e.app.Id, Title: "Store credit", AttachmentIds: &[]string{kept.Id},
	}), 201)
	if got := e.attached("idea", idea.Id); len(got) != 1 || got[0].Id != kept.Id || got[0].ForAgent {
		t.Fatalf("%+v", got)
	}
	if got := e.attached("person", me.Id); len(got) != 0 {
		t.Fatalf("kept twice: %+v", got)
	}
	// Files of somebody else stay where they are.
	other := e.attach("person", me.Id, "mine.txt", "mine", true)
	refused(t, e.as("lead", "POST", "/ideas", contracts.IdeaNew{AppId: e.app.Id, Title: "x", AttachmentIds: &[]string{other.Id}}), 403, contracts.ErrorCodeNotAllowed)
}

func TestDeletingADraft(t *testing.T) {
	e := newTeam(t)
	write := func(begin bool) contracts.Idea {
		return want[contracts.Idea](t, e.send("POST", "/ideas", contracts.IdeaNew{
			AppId: e.app.Id, Title: "Store credit", Problem: new("Refunds take days."), Begin: &begin,
		}), 201)
	}
	idea := write(false)
	file := e.attach("idea", idea.Id, "sketch.png", "x", true)
	if r := e.send("DELETE", "/ideas/"+idea.Id, nil); r.status != 204 {
		t.Fatal(r.status)
	}
	refused(t, e.send("GET", "/ideas/"+idea.Id, nil), 404, contracts.ErrorCodeNotFound)
	refused(t, e.send("GET", "/attachments/"+file.Id+"/file", nil), 404, contracts.ErrorCodeNotFound)
	refused(t, e.send("POST", "/commands/send-idea", contracts.SendIdeaCommand{CommandId: id(), IdeaId: idea.Id}), 404, contracts.ErrorCodeNotFound)
	if len(want[[]contracts.Idea](t, e.send("GET", "/ideas", nil), 200)) != 0 {
		t.Error("it is still in the list")
	}
	if e.onDisk() != 0 {
		t.Error("the file is still there")
	}
	if left := testkit.Get[contracts.Idea](t, e.store, idea.Id); left.Title != "" || left.Problem != nil {
		t.Errorf("the text is still there: %+v", left)
	}

	sent := write(true)
	refused(t, e.send("DELETE", "/ideas/"+sent.Id, nil), 409, contracts.ErrorCodeWrongStep)
}

func TestThePriceOfTheFirstStep(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.idea("Pay later")
	whole := want[contracts.CostEstimate](t, a.send("GET", "/costs/estimate?itemKind=idea&itemId="+idea.Id, nil), 200)
	first := want[contracts.CostEstimate](t, a.send("GET", "/costs/estimate?firstStepIn="+a.app.Id, nil), 200)
	if first.Range.High <= 0 || first.Range.Low > first.Range.High || first.Range.High >= whole.Range.High {
		t.Fatalf("first step %+v, whole idea %+v", first.Range, whole.Range)
	}
	refused(t, a.send("GET", "/costs/estimate?firstStepIn=none", nil), 404, contracts.ErrorCodeNotFound)
}
