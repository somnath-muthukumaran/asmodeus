package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (a *agents) note(release string) contracts.ReleaseNote {
	a.t.Helper()
	return want[contracts.ReleaseNote](a.t, a.send("GET", "/releases/"+release+"/note", nil), 200)
}

func (a *agents) wordNote(release string) response {
	a.t.Helper()
	return a.send("POST", "/commands/word-note", contracts.WordNoteCommand{CommandId: id(), ReleaseId: release})
}

func (a *agents) writeNote(release, ticket, words string) response {
	a.t.Helper()
	return a.send("PATCH", "/releases/"+release, contracts.ReleaseChange{
		Revision: a.releaseNow(release).Revision, NoteTexts: &[]contracts.NoteLineText{{TicketId: ticket, Text: words}},
	})
}

func (a *agents) called(t contracts.Ticket, title string, kind contracts.TicketKind, risks ...contracts.RiskKind) contracts.Ticket {
	a.t.Helper()
	t = testkit.Get[contracts.Ticket](a.t, a.store, t.Id)
	t.Title, t.Kind = title, kind
	t.Risks = append([]contracts.RiskKind{}, risks...)
	testkit.Save(a.t, a.store, &t)
	return t
}

func TestTheReleaseNoteHasOneLineForEachTicket(t *testing.T) {
	a := newAgents(t, "mvp")
	made := func(title string, kind contracts.TicketKind, risks ...contracts.RiskKind) contracts.Ticket {
		return a.called(a.quick(contracts.TicketPathExact, a.repo.Id), title, kind, risks...)
	}
	added, fixed := made("Partial refunds", contracts.TicketKindFeature), made("Two messages.", contracts.TicketKindBug)
	gone := made("Version 1 is gone", contracts.TicketKindFeature, contracts.RiskKindBreaksAgreement)
	release := a.release("Refunds", added, fixed, gone)
	lines := a.note(release.Id).Lines
	draft := func(t contracts.Ticket, kind contracts.NoteKind, words string) contracts.NoteLine {
		return contracts.NoteLine{TicketId: t.Id, Kind: kind, Text: words, WrittenBy: contracts.NoteLineWrittenByApp}
	}
	if len(lines) != 3 || !slices.Contains(lines, draft(added, "new", "Partial refunds.")) ||
		!slices.Contains(lines, draft(fixed, "fixed", "Two messages.")) || !slices.Contains(lines, draft(gone, "care", "Version 1 is gone.")) {
		t.Fatalf("%+v", lines)
	}

	// A person writes a line. What is the same stays the line of the app.
	want[contracts.Release](t, a.writeNote(release.Id, added.Id, "  Refund a\npart. "), 200)
	want[contracts.Release](t, a.writeNote(release.Id, fixed.Id, "Two messages."), 200)
	lines = a.note(release.Id).Lines
	mine := contracts.NoteLine{TicketId: added.Id, Kind: "new", Text: "Refund a part.", WrittenBy: contracts.NoteLineWrittenByPerson}
	if !slices.Contains(lines, mine) || !slices.Contains(lines, draft(fixed, "fixed", "Two messages.")) {
		t.Fatalf("%+v", lines)
	}
	refused(t, a.writeNote(release.Id, added.Id, " "), 400, contracts.ErrorCodeInvalid)
	refused(t, a.writeNote(release.Id, added.Id, strings.Repeat("a", 501)), 400, contracts.ErrorCodeInvalid)
	refused(t, a.writeNote(release.Id, id(), "Something else."), 400, contracts.ErrorCodeInvalid)

	// A ticket that leaves takes its line along.
	want[contracts.Release](t, a.setTickets(release.Id, fixed.Id), 200)
	if lines = a.note(release.Id).Lines; len(lines) != 1 || lines[0].TicketId != fixed.Id {
		t.Fatalf("%+v", lines)
	}
	refused(t, a.writeNote(release.Id, added.Id, "It has left."), 400, contracts.ErrorCodeInvalid)
	if r := a.step(release.Id, contracts.ReleaseStepCancel, ""); r.status != 200 {
		t.Fatal(r.status, string(r.body))
	}
	refused(t, a.writeNote(release.Id, fixed.Id, "Too late."), 409, contracts.ErrorCodeWrongStep)
	refused(t, a.wordNote(release.Id), 409, contracts.ErrorCodeWrongStep)
}

func TestASmallModelWordsTheReleaseNote(t *testing.T) {
	a := newAgents(t, "mvp")
	first := a.called(a.quick(contracts.TicketPathExact, a.repo.Id), "First", contracts.TicketKindFeature)
	second := a.called(a.quick(contracts.TicketPathExact, a.repo.Id), "Second", contracts.TicketKindBug)
	third := a.called(a.quick(contracts.TicketPathExact, a.repo.Id), "Third", contracts.TicketKindFeature)
	release := a.release("Refunds", first, second, third)
	want[contracts.Release](t, a.writeNote(release.Id, first.Id, "My own words."), 200)

	// Not before the yes to the first work.
	a.asksFirst()
	refused(t, a.wordNote(release.Id), 409, contracts.ErrorCodeWrongStep)
	app := testkit.Get[contracts.App](t, a.store, a.app.Id)
	app.AskBeforeWork = nil
	testkit.Save(t, a.store, &app)

	word := func() contracts.MessageWork {
		t.Helper()
		if r := a.wordNote(release.Id); r.status != 200 {
			t.Fatal(r.status, string(r.body))
		}
		if now := a.note(release.Id); now.Wording == nil || *now.Wording != "waiting" {
			t.Fatalf("%+v", now)
		}
		// Asked twice, one agent does it.
		if r := a.wordNote(release.Id); r.status != 200 {
			t.Fatal(r.status, string(r.body))
		}
		w := a.taken()
		a.nothingWaits()
		if now := a.note(release.Id); now.Wording == nil || *now.Wording != "working" {
			t.Fatalf("%+v", now)
		}
		return w
	}
	w := word()
	if w.Step != "wording" || w.Size != contracts.ModelSizeSmall || len(w.Repositories) != 0 || w.Note == nil || len(*w.Note) != 2 ||
		!strings.Contains(w.Instructions, "Wording a release note") {
		t.Fatalf("%+v", w)
	}
	if len(a.chats()) != 0 {
		t.Fatal("it is in the list of chats")
	}
	line := func(t contracts.Ticket, words string) contracts.WordedLine {
		return contracts.WordedLine{Number: string(t.Number), Kind: contracts.NoteKindCare, Text: words}
	}
	// Meanwhile a person writes the third line, and it stays. A line without a
	// ticket of the release is left out.
	want[contracts.Release](t, a.writeNote(release.Id, third.Id, "Also mine."), 200)
	stranger := line(second, "Nobody asked.")
	stranger.Number = "NO-1"
	want[contracts.Message](t, a.handInNote(w, line(second, "It works again."), line(third, "Not this."), line(first, "Nor this."), stranger), 200)
	now := a.note(release.Id)
	texts := map[string]string{}
	for _, l := range now.Lines {
		texts[l.TicketId] = string(l.WrittenBy) + ": " + l.Text
	}
	if now.Wording != nil || len(now.Lines) != 3 || texts[first.Id] != "person: My own words." ||
		texts[second.Id] != "agent: It works again." || texts[third.Id] != "person: Also mine." {
		t.Fatalf("%+v", now)
	}

	// Nothing that can be used is said, and it can be tried again.
	w = word()
	want[contracts.Message](t, a.handInNote(w, stranger), 200)
	if now = a.note(release.Id); now.Wording == nil || *now.Wording != "failed" || now.FailedBecause == nil || len(now.Lines) != 3 {
		t.Fatalf("%+v", now)
	}
	w = word()
	// The ticket leaves while the agent writes.
	want[contracts.Release](t, a.setTickets(release.Id, first.Id), 200)
	want[contracts.Message](t, a.handInNote(w, line(second, "Too late.")), 200)
	if now = a.note(release.Id); now.Wording != nil || len(now.Lines) != 1 || now.Lines[0].TicketId != first.Id {
		t.Fatalf("%+v", now)
	}
}

func (a *agents) handInNote(w contracts.MessageWork, lines ...contracts.WordedLine) response {
	a.t.Helper()
	return a.env.handIn(w, contracts.MessageAnswer{Note: &lines})
}

func TestTheNoteIsWordedByItselfWhenTheReleaseIsAsked(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.accepted(a.repo.Id)
	release := a.release("Refunds", ticket)
	if a.note(release.Id).Wording != nil {
		t.Fatal("too early")
	}
	a.work()
	card := a.card(contracts.DecisionKindRelease)
	w := a.taken()
	if w.Step != "wording" || len(*w.Note) != 1 {
		t.Fatalf("%+v", w)
	}
	want[contracts.Message](t, a.handInNote(w, contracts.WordedLine{Number: string(ticket.Number), Kind: "new", Text: "It is there."}), 200)
	// The words change nothing about what is decided.
	if a.card(contracts.DecisionKindRelease).Id != card.Id || a.note(release.Id).Lines[0].Text != "It is there." {
		t.Fatalf("%+v", a.note(release.Id))
	}
	a.yes(contracts.DecisionKindRelease)
	wantState(t, a.releaseNow(release.Id).State, contracts.ReleaseStateReadyToRelease)
	a.nothingWaits()
}
