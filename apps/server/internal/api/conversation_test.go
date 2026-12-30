package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestAskAboutATicket(t *testing.T) {
	e := newTeam(t)
	a := &agents{env: e.env}
	ticket := a.quick(contracts.TicketPathQuickFix)
	path := "/tickets/" + ticket.Id
	ask := func(text string, kind contracts.NewTicketMessageKind) contracts.NewTicketMessage {
		return contracts.NewTicketMessage{CommandId: id(), Text: text, Kind: kind}
	}
	e.token = "qa"
	question := ask("Is it only in the totals?", "question")
	want[contracts.TicketConversation](t, e.send("POST", path+"/messages", question), 200)
	want[contracts.TicketConversation](t, e.send("POST", path+"/messages", question), 200)
	// It is no chat of the person, and nobody but their runner gets it.
	if chats := e.chats(); len(chats) != 0 {
		t.Error("the question is on Home", chats)
	}
	e.token = "lead"
	e.nothingWaits()
	e.token = "qa"
	work := e.taken()
	if work.Step != contracts.MessageStepAnswering || !strings.Contains(work.Text, ticket.Title) || !strings.Contains(work.Text, "The total is wrong") ||
		!strings.HasSuffix(work.Text, question.Text) {
		t.Fatalf("the agent does not know what it is about: %s %s", work.Step, work.Text)
	}
	e.handIn(work, contracts.MessageAnswer{Text: ptr("Yes, in one function."), Usage: []contracts.Usage{}})

	refused(t, e.send("POST", path+"/messages", ask("Use the shared button", "instruction")), 403, "not_allowed")
	e.token = "lead"
	told := want[contracts.TicketConversation](t, e.send("POST", path+"/messages", ask("Use the shared button", "instruction")), 200)
	d := e.take("mac")
	if m := d.Job.Messages; m == nil || len(*m) != 1 || (*m)[0].Text != "Use the shared button" {
		t.Fatal("the agent does not get the instruction")
	}
	cmd := a.result(d)
	cmd.Handover.Done = []string{"The totals are right now"}
	a.handIn(d, cmd)
	all := want[contracts.TicketConversation](t, e.as("design", "GET", path+"/conversation", nil), 200)
	var kinds []string
	for i, entry := range all.Entries {
		if i > 0 && entry.At.Before(all.Entries[i-1].At) {
			t.Error("not in the order of time")
		}
		switch {
		case entry.Message != nil && entry.Message.PersonId != nil:
			kinds = append(kinds, "question")
		case entry.Message != nil:
			kinds = append(kinds, "answer")
		case entry.Instruction != nil:
			kinds = append(kinds, "instruction")
		case entry.Report != nil:
			kinds = append(kinds, "report")
			if entry.Report.JobId != d.Job.Id {
				t.Error("its steps cannot be found")
			}
		}
	}
	if !slices.Equal(kinds, []string{"question", "answer", "instruction", "report"}) {
		t.Errorf("%v", kinds)
	}
	if len(all.Entries) <= len(told.Entries) || all.Entries[0].Event == nil {
		t.Error("no events")
	}
	// An instruction that nobody would read is refused.
	other := want[contracts.Ticket](t, e.send("POST", "/tickets", contracts.TicketNew{AppId: e.app.Id, Title: "x", Kind: "bug"}), 201)
	refused(t, e.send("POST", "/tickets/"+other.Id+"/messages", ask("Hurry", "instruction")), 409, "wrong_step")
	refused(t, e.send("POST", path+"/messages", ask("  ", "question")), 400, "invalid")
	want[contracts.AccessTable](t, e.change("owner", "tickets", "design", "off"), 200)
	refused(t, e.as("design", "GET", path+"/conversation", nil), 403, "not_allowed")
}

func TestTheLimitOfATicket(t *testing.T) {
	e := newTeam(t)
	ticket := e.ticketOf("developer")
	change := func() contracts.TicketChange {
		return contracts.TicketChange{Revision: testkit.Get[contracts.Ticket](t, e.store, ticket.Id).Revision, Limit: ptr(30.0)}
	}
	// Owning a ticket does not let anybody spend more on it.
	refused(t, e.as("developer", "PATCH", "/tickets/"+ticket.Id, change()), 403, "not_allowed")
	refused(t, e.as("lead", "PATCH", "/tickets/"+ticket.Id, change()), 403, "not_allowed")
	if got := e.as("owner", "PATCH", "/tickets/"+ticket.Id, change()); got.status != 200 {
		t.Fatal(string(got.body))
	}
	if now := testkit.Get[contracts.Ticket](t, e.store, ticket.Id); now.Limit == nil || *now.Limit != 30 {
		t.Error(now.Limit)
	}
}
