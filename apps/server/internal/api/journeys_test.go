package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// withJourneys is an idea with two tickets, a for point 1 and b for point 2. One
// journey needs both, one needs only b.
func withJourneys(t *testing.T, needs ...string) (*agents, contracts.Idea) {
	t.Helper()
	a := newAgents(t, "production")
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		switch {
		case cmd.Documents == nil:
		case d.StageRun.Stage == contracts.StageKeyPrd && cmd.ScreensChange != nil:
			cmd.Documents[0].Content = "## What it must do\n\n1. Pay in parts\n2. See what is left\n\n## Business checks\n\n### Journeys\n\n1. Pay half: pay, then look. (points 1, 2)\n2. Look: open it. (point 2)\n"
		case d.StageRun.Stage == contracts.StageKeySlicing && cmd.Tickets != nil:
			(*cmd.Tickets)[1].Needs = needs
		}
	}
	return a, a.split()
}

func (a *agents) ticketFor(idea contracts.Idea, point int) contracts.Ticket {
	a.t.Helper()
	for _, ticket := range a.ticketsOf(idea.Id) {
		if slices.Contains(ticket.Covers.Points, point) {
			return ticket
		}
	}
	a.t.Fatal("no ticket for the point")
	return contracts.Ticket{}
}

// way is what a job is told of a journey, or empty when it is not told of it.
func (a *agents) way(d contracts.JobDelivery, idea contracts.Idea, number string) string {
	a.t.Helper()
	m := a.material(d)
	if m.Journeys == nil {
		return ""
	}
	for _, j := range *m.Journeys {
		if j.Mark == "Journey "+string(idea.Number)+" J"+number {
			said := "waits"
			if j.Holds {
				said = "holds"
			}
			if j.Writes {
				said += ", writes"
			}
			return said
		}
	}
	return ""
}

// goes does the jobs of the app and says yes to every card, and writes down what
// the jobs of the tickets were told of a journey.
func (a *agents) goes(idea contracts.Idea, number string, until func(contracts.JobDelivery) bool) (told map[string][]string, last contracts.JobDelivery) {
	a.t.Helper()
	told = map[string][]string{}
	for range 200 {
		d, ok := a.takes("mac")
		if !ok {
			cards := a.cards("")
			if len(cards) == 0 {
				return told, last
			}
			a.yes(cards[0].Kind)
			continue
		}
		if d.StageRun.ItemKind == contracts.ItemKindTicket {
			key := string(a.ticketNow(d.StageRun.ItemId).Number) + " " + string(d.StageRun.Stage)
			if said := a.way(d, idea, number); !slices.Contains(told[key], said) {
				told[key] = append(told[key], said)
			}
		}
		if until != nil && until(d) {
			return told, d
		}
		a.handIn(d, a.result(d))
	}
	a.t.Fatal("it does not end")
	return nil, last
}

func TestAJourneyHasToWorkWhenItsLastTicketMerges(t *testing.T) {
	a, idea := withJourneys(t, "a")
	first, second := a.ticketFor(idea, 1), a.ticketFor(idea, 2)
	told, _ := a.goes(idea, "1", nil)
	for key, want := range map[string]string{
		string(first.Number) + " tests": "waits, writes", string(first.Number) + " build": "waits", string(first.Number) + " release": "waits",
		// It began with the first one in main, so its builder sees at once if it breaks.
		string(second.Number) + " tests": "holds", string(second.Number) + " build": "holds", string(second.Number) + " release": "holds",
	} {
		if got := strings.Join(told[key], "|"); got != want {
			t.Errorf("%s: %q, want %q", key, got, want)
		}
	}
}

func TestAJourneyOfOneTicketIsOnlyItsOwn(t *testing.T) {
	a, idea := withJourneys(t, "a")
	first, second := a.ticketFor(idea, 1), a.ticketFor(idea, 2)
	told, _ := a.goes(idea, "2", nil)
	if got := told[string(first.Number)+" tests"]; !slices.Equal(got, []string{""}) {
		t.Error(got)
	}
	if got := told[string(second.Number)+" tests"]; !slices.Equal(got, []string{"holds, writes"}) {
		t.Error(got)
	}
}

func TestWhatFailsOnlyTogetherIsRepairedTogether(t *testing.T) {
	a, idea := withJourneys(t)
	merges := 0
	told, d := a.goes(idea, "1", func(d contracts.JobDelivery) bool {
		if d.StageRun.Stage == contracts.StageKeyRelease {
			merges++
		}
		return merges == 2
	})
	last := a.ticketNow(d.StageRun.ItemId)
	// Both were built side by side, so alone neither could say if it works.
	if got := told[string(last.Number)+" build"]; !slices.Equal(got, []string{"waits"}) {
		t.Fatal(got)
	}
	if got := a.way(d, idea, "1"); got != "holds" {
		t.Fatal(got)
	}
	main := startOf(d.Job, a.repo.Id)
	cmd := a.result(d)
	cmd.Commit = nil
	cmd.TestRuns = nil
	cmd.Checks = []contracts.CheckResult{{Check: "Tests on main", Outcome: contracts.CheckOutcomeFailed,
		Failure: &contracts.Failure{Check: "Tests on main", Expected: "pass", Happened: "These tests fail: the journey.", Tried: []string{}}}}
	a.handIn(d, cmd)
	if a.goodCommit(a.repo.Id) != main || a.ticketNow(last.Id).Repositories[0].Merged {
		t.Fatal("it went into main")
	}
	build := a.until(contracts.StageKeyBuild)
	if build.StageRun.ItemId != last.Id || build.Job.Joins == nil || *build.Job.Joins != main || len(build.Job.Failures) != 1 {
		t.Fatalf("%+v", build.Job)
	}
	if m := a.material(build); m.Settle != nil || m.WrittenTests != nil {
		t.Fatalf("%+v %+v", m.Settle, m.WrittenTests)
	}
	if got := a.way(build, idea, "1"); got != "holds" {
		t.Fatal(got)
	}
	a.handIn(build, a.result(build))
	a.goes(idea, "1", nil)
	if !a.ticketNow(last.Id).Repositories[0].Merged {
		t.Fatal("it did not go into main afterwards")
	}
}

func TestATakeBackMayBreakAJourney(t *testing.T) {
	a, idea := withJourneys(t, "a")
	a.goes(idea, "1", nil)
	second := a.ticketFor(idea, 2)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), TicketId: &second.Id}), 200)
	if d := a.take("mac"); a.way(d, idea, "1") != "waits" {
		t.Fatal(a.way(d, idea, "1"))
	}
}

func TestACancelledTicketHoldsNoJourneyUp(t *testing.T) {
	a, idea := withJourneys(t, "a")
	first, second := a.ticketFor(idea, 1), a.ticketFor(idea, 2)
	d := a.until(contracts.StageKeyTests)
	if d.StageRun.ItemId != first.Id {
		t.Fatalf("%+v", d.StageRun)
	}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel", contracts.CancelCommand{
		CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: first.Id,
	}), 200)
	told, _ := a.goes(idea, "1", nil)
	if got := told[string(second.Number)+" tests"]; !slices.Equal(got, []string{"holds, writes"}) {
		t.Fatal(got, told)
	}
}

func (a *agents) ticketsOf(ideaID string) (tickets []contracts.Ticket) {
	a.t.Helper()
	for _, ticket := range a.tickets() {
		if ticket.IdeaId != nil && *ticket.IdeaId == ideaID {
			tickets = append(tickets, ticket)
		}
	}
	return tickets
}
