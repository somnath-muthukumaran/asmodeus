package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) endIdea(ideaID string) contracts.CommandAnswer {
	e.t.Helper()
	return want[contracts.CommandAnswer](e.t, e.send("POST", "/commands/cancel",
		contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: ideaID}), 200)
}

func (e *env) archive(ideaID string, archived bool) contracts.CommandAnswer {
	e.t.Helper()
	return e.twice("/commands/archive", contracts.ArchiveCommand{CommandId: id(), IdeaId: ideaID, Archived: archived})
}

func TestACancelledIdeaGoesOnWithWhatEndedWithIt(t *testing.T) {
	a := newAgents(t, "production")
	idea, d := a.buildingATask()
	building := testkit.Get[contracts.Task](t, a.store, *d.Job.TaskId)
	// This one was cancelled by a person before, and stays so.
	var alone contracts.Ticket
	for _, ticket := range a.tickets() {
		if ticket.Id != building.TicketId {
			alone = ticket
		}
	}
	if alone.Id != "" {
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel",
			contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: alone.Id}), 200)
	}
	before := map[string]contracts.TaskState{}
	for _, task := range testkit.List[contracts.Task](t, a.store) {
		before[task.Id] = task.State
	}

	a.endIdea(idea.Id)
	if a.jobNow(d.Job.Id).End == nil || a.ticketNow(building.TicketId).State != contracts.TicketStateCancelled {
		t.Fatal("the work did not stop")
	}
	a.twice("/commands/reopen", contracts.ReopenCommand{CommandId: id(), IdeaId: idea.Id})
	if state := a.ideaNow(idea.Id).State; state != contracts.IdeaStateInBuild {
		t.Fatal(state)
	}
	if state := a.ticketNow(building.TicketId).State; state != contracts.TicketStateInDev {
		t.Fatal(state)
	}
	if alone.Id != "" && a.ticketNow(alone.Id).State != contracts.TicketStateCancelled {
		t.Error("a ticket came back that a person had cancelled")
	}
	for _, task := range testkit.List[contracts.Task](t, a.store) {
		if task.TicketId == building.TicketId && task.State != before[task.Id] {
			t.Errorf("task %s is %s, was %s", task.Number, task.State, before[task.Id])
		}
	}
	// The same task gets an agent again.
	again := a.until(contracts.StageKeyBuild)
	if again.Job.TaskId == nil || *again.Job.TaskId != building.Id || again.Job.Id == d.Job.Id {
		t.Fatalf("job %+v", again.Job)
	}
}

func TestACancelledIdeaGoesOnWithItsDocuments(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	a.one()
	a.endIdea(idea.Id)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/reopen", contracts.ReopenCommand{CommandId: id(), IdeaId: idea.Id}), 200)
	if state := a.ideaNow(idea.Id).State; state != contracts.IdeaStateDiscovery {
		t.Fatal(state)
	}
	if _, ok := a.documents(idea.Id)[contracts.DocumentTypeBrief]; !ok {
		t.Error("its text is gone")
	}
	a.work()
	a.yes(contracts.DecisionKindWhat)
}

func TestWorkGoesOnInAnArchivedIdea(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	d := a.take("mac")
	if answer := a.archive(idea.Id, true); answer.Effect != contracts.EffectDone {
		t.Fatal(answer)
	}
	if a.jobNow(d.Job.Id).End != nil {
		t.Fatal("its agent was stopped")
	}
	a.handIn(d, a.result(d))
	a.work()
	// A decision counts too.
	a.yes(contracts.DecisionKindWhat)
	a.work()
	if state := a.ideaNow(idea.Id).State; state != contracts.IdeaStateArchived {
		t.Fatal(state)
	}
	a.archive(idea.Id, false)
	if state := a.ideaNow(idea.Id).State; state != contracts.IdeaStateSplit && state != contracts.IdeaStateScreenMap && state != contracts.IdeaStateScreens {
		t.Fatal(state)
	}
	if again := want[contracts.CommandAnswer](t, a.send("POST", "/commands/archive",
		contracts.ArchiveCommand{CommandId: id(), IdeaId: idea.Id}), 200); again.Effect != contracts.EffectNothing {
		t.Fatal(again)
	}
	refused(t, a.send("POST", "/commands/archive", contracts.ArchiveCommand{CommandId: id(), IdeaId: a.idea("Draft").Id, Archived: true}), 409, "wrong_step")
}

func TestTheConversationOfAnIdea(t *testing.T) {
	e := newTeam(t)
	a := &agents{env: e.env}
	e.token = "owner"
	idea := a.started("Pay later")
	path := "/ideas/" + idea.Id
	write := func(role contracts.Role, text string, kind contracts.NewItemMessageKind) response {
		return e.as(role, "POST", path+"/messages", contracts.NewItemMessage{CommandId: id(), Text: text, Kind: kind})
	}
	want[contracts.ItemConversation](t, write("product", "Which countries come first?", "question"), 200)
	e.token = "product"
	if chats := e.chats(); len(chats) != 0 {
		t.Error("the question is on Home", chats)
	}
	work := e.taken()
	if !strings.Contains(work.Text, "about the idea "+string(idea.Number)) || !strings.HasSuffix(work.Text, "Which countries come first?") {
		t.Fatal(work.Text)
	}
	e.handIn(work, contracts.MessageAnswer{Text: ptr("Germany."), Usage: []contracts.Usage{}})

	want[contracts.ItemConversation](t, write("owner", "Start with Germany", "instruction"), 200)
	e.token = "owner"
	d := e.take("mac")
	if m := d.Job.Messages; m == nil || (*m)[0].Text != "Start with Germany" {
		t.Fatal("the agent does not get it")
	}

	// To the owner: in the Inbox of the owner alone, and no agent answers.
	want[contracts.ItemConversation](t, write("product", "Add France, half of our shops are there", "to_owner"), 200)
	e.token = "product"
	e.nothingWaits()
	news := func(role contracts.Role) (found []contracts.InboxNews) {
		for _, n := range e.inbox(role).News {
			if n.Kind == contracts.InboxNewsKindWrote {
				found = append(found, n)
			}
		}
		return found
	}
	if got := news("owner"); len(got) != 1 || *got[0].Why != "Add France, half of our shops are there" || got[0].By == nil || got[0].Item.Id != idea.Id {
		t.Fatalf("%+v", got)
	}
	if got := news("product"); len(got) != 0 {
		t.Fatalf("%+v", got)
	}

	all := want[contracts.ItemConversation](t, e.as("lead", "GET", path+"/conversation", nil), 200)
	var kinds []string
	for _, entry := range all.Entries {
		switch {
		case entry.Message != nil && entry.Message.ToOwner != nil:
			kinds = append(kinds, "to owner")
		case entry.Message != nil && entry.Message.PersonId != nil:
			kinds = append(kinds, "question")
		case entry.Message != nil:
			kinds = append(kinds, "answer")
		case entry.Instruction != nil:
			kinds = append(kinds, "instruction")
		}
	}
	if !slices.Equal(kinds, []string{"question", "answer", "instruction", "to owner"}) {
		t.Error(kinds)
	}
	refused(t, write("product", "  ", "question"), 400, "invalid")
	refused(t, e.as("developer", "GET", path+"/conversation", nil), 403, "not_allowed")
	ticket := e.ticketOf("developer")
	refused(t, e.as("developer", "POST", "/tickets/"+ticket.Id+"/messages",
		contracts.NewItemMessage{CommandId: id(), Text: "Hi", Kind: "to_owner"}), 400, "invalid")
}
