package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func outOfDate(flags []contracts.Flag) bool {
	return slices.ContainsFunc(flags, func(f contracts.Flag) bool { return f.Kind == contracts.FlagKindOutOfDate })
}

func (a *agents) requirements(ideaID, content string) contracts.Document {
	a.t.Helper()
	d := a.documents(ideaID)[contracts.DocumentTypeRequirements]
	want[contracts.CommandAnswer](a.t, a.send("POST", "/commands/change-document", contracts.ChangeDocumentCommand{
		CommandId: id(), DocumentId: d.Id, Revision: d.Revision, Content: content,
	}), 200)
	return a.documents(ideaID)[contracts.DocumentTypeRequirements]
}

func pointsText(points ...string) string {
	return "## What it must do\n\n" + strings.Join(points, "\n") + "\n"
}

// twoPoints splits an idea into one ticket for each of two points.
func twoPoints(t *testing.T, needs ...string) (*agents, contracts.Idea, []contracts.Ticket) {
	a := newAgents(t, "production")
	a.screens = false
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.Job.Copy != nil {
			return
		}
		switch d.StageRun.Stage {
		case contracts.StageKeyPrd:
			cmd.Documents[0].Content = pointsText("1. Pay later", "2. See the rest")
			cmd.Documents[0].Points = &[]contracts.Point{{Number: 1, Text: "Pay later"}, {Number: 2, Text: "See the rest"}}
		case contracts.StageKeySlicing:
			cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1}, []string{}, a.repo.Id), draft("b", []int{2}, append([]string{}, needs...), a.repo.Id)}
		}
	}
	idea := a.split()
	return a, idea, a.tickets()
}

func TestANewVersionAsksOnlyTheTicketsItChanges(t *testing.T) {
	a, idea, tickets := twoPoints(t)
	a.until(contracts.StageKeyBuild)
	a.requirements(idea.Id, pointsText("1. Pay in three parts", "2. See the rest"))
	if outOfDate(a.ticketNow(tickets[0].Id).Flags) || len(a.cards(contracts.DecisionKindStale)) != 0 {
		t.Fatal("asked before the new version is signed")
	}
	document := a.documents(idea.Id)[contracts.DocumentTypeRequirements]
	document = want[contracts.Document](t, a.send("GET", "/documents/"+document.Id, nil), 200)
	if document.Affects == nil || len(*document.Affects) != 1 || (*document.Affects)[0].Id != tickets[0].Id {
		t.Fatalf("%+v", document.Affects)
	}
	a.yes(contracts.DecisionKindWhat)
	cards := a.cards(contracts.DecisionKindStale)
	if len(cards) != 1 || cards[0].ItemId != tickets[0].Id || !slices.Equal(cards[0].Facts, []string{"Point 1 is now: Pay in three parts"}) {
		t.Fatalf("%+v", cards)
	}
	if !outOfDate(a.ticketNow(tickets[0].Id).Flags) || outOfDate(a.ticketNow(tickets[1].Id).Flags) {
		t.Fatal("the wrong ticket is marked")
	}
	a.yes(contracts.DecisionKindStale)
	if outOfDate(a.ticketNow(tickets[0].Id).Flags) {
		t.Fatal("still marked after the answer")
	}
	var text, check string
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if m := a.material(d); d.StageRun.Stage == contracts.StageKeyBuild && d.StageRun.ItemId == tickets[0].Id {
			text, check = reads(m, contracts.DocumentTypeRequirements), m.Checks[0].Text
		}
	}
	a.work()
	if !strings.Contains(text, "three parts") || !strings.Contains(check, "three parts") {
		t.Fatalf("built again with %q and the check %q", text, check)
	}
	// It knows the new version now, so nothing asks again.
	a.requirements(idea.Id, pointsText("1. Pay in three parts", "2. See what is left"))
	a.yes(contracts.DecisionKindWhat)
	if cards := a.cards(contracts.DecisionKindStale); len(cards) != 1 || cards[0].ItemId != tickets[1].Id {
		t.Fatalf("%+v", cards)
	}
}

func TestATicketThatIsKeptGoesOn(t *testing.T) {
	a, idea, tickets := twoPoints(t)
	a.until(contracts.StageKeyBuild)
	a.requirements(idea.Id, pointsText("1. Pay in three parts", "2. See the rest"))
	a.yes(contracts.DecisionKindWhat)
	a.sendBack(contracts.DecisionKindStale, "It does this already", "")
	if outOfDate(a.ticketNow(tickets[0].Id).Flags) {
		t.Fatal("still marked after the answer")
	}
	plans := count(a, "plan")
	a.work()
	if count(a, "plan") > plans+1 {
		t.Fatal(stages(a))
	}
	// Another change of the text asks about that change only.
	a.requirements(idea.Id, pointsText("1. Pay in three parts", "2. See the rest", "3. Stop paying"))
	a.yes(contracts.DecisionKindWhat)
	for _, card := range a.cards(contracts.DecisionKindStale) {
		if card.ItemId == tickets[0].Id {
			t.Fatalf("%+v", card)
		}
	}
}

func TestATicketReadsTheSignedVersion(t *testing.T) {
	a, idea, _ := twoPoints(t)
	d := a.until(contracts.StageKeyPlan)
	a.handIn(d, a.result(d))
	a.requirements(idea.Id, pointsText("1. Pay in three parts", "2. See the rest"))
	d = a.take("mac")
	if text := reads(a.material(d), contracts.DocumentTypeRequirements); !strings.Contains(text, "Pay later") {
		t.Fatalf("%s reads %q", d.StageRun.Stage, text)
	}
}

func TestAChangedPointSplitsOnlyItsWaitingTicketAgain(t *testing.T) {
	a, idea, tickets := twoPoints(t, "a")
	a.until(contracts.StageKeyBuild)
	a.requirements(idea.Id, pointsText("1. Pay later", "2. See what is left", "3. Stop paying"))
	var stays []contracts.Ticket
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeySlicing && d.Job.Copy == nil {
			stays = *a.material(d).Stays
			cmd.Tickets = &[]contracts.HandedTicket{draft("c", []int{2, 3}, []string{}, a.repo.Id)}
		}
	}
	a.yes(contracts.DecisionKindWhat)
	a.work()
	open, cancelled := a.kept()
	if len(stays) != 1 || stays[0].Id != tickets[0].Id || len(cancelled) != 1 || cancelled[0].Id != tickets[1].Id || len(open) != 2 {
		t.Fatalf("stays %d open %d cancelled %d: %s", len(stays), len(open), len(cancelled), stages(a))
	}
	// The one that is being built is not touched by it.
	if len(a.cards(contracts.DecisionKindStale)) != 0 {
		t.Fatal(a.openKinds())
	}
	a.card(contracts.DecisionKindPlanPrice)
}

func TestAChangedPointThatIsInMainGetsANewTicket(t *testing.T) {
	a, idea, tickets := twoPoints(t)
	a.work()
	a.acceptAll()
	a.work()
	if s := a.ticketNow(tickets[0].Id).State; s != contracts.TicketStateReadyToRelease {
		t.Fatal(s)
	}
	a.requirements(idea.Id, pointsText("1. Pay in three parts", "2. See the rest"))
	var stays []contracts.Ticket
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeySlicing && d.Job.Copy == nil {
			stays = *a.material(d).Stays
			cmd.Tickets = &[]contracts.HandedTicket{draft("c", []int{1}, []string{}, a.repo.Id)}
		}
	}
	a.yes(contracts.DecisionKindWhat)
	a.work()
	if len(stays) != 2 || len(stays[0].Covers.Points)+len(stays[1].Covers.Points) != 1 || len(a.tickets()) != 3 {
		t.Fatalf("%d tickets, stays %+v", len(a.tickets()), stays)
	}
	if got := a.ticketNow(tickets[0].Id).Covers.Points; !slices.Equal(got, []int{1}) {
		t.Fatalf("the finished ticket covers %v now", got)
	}
}
