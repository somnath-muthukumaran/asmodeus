package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func stages(a *agents) string { return strings.Join(a.ran, " ") }

func count(a *agents, name string) (n int) {
	for _, ran := range a.ran {
		if ran == name || strings.HasPrefix(ran, name+":") {
			n++
		}
	}
	return n
}

func wantState[S ~string](t *testing.T, got, want S) {
	t.Helper()
	if got != want {
		t.Fatalf("state %s, want %s", got, want)
	}
}

// accept says yes to every ticket until nothing asks any more.
func (a *agents) acceptAll() {
	a.t.Helper()
	for range 20 {
		a.work()
		cards := a.cards(contracts.DecisionKindAccept)
		if len(cards) == 0 {
			return
		}
		a.answer(cards[0], "yes")
	}
	a.t.Fatal("the cards do not end")
}

func mergedTicket(t contracts.Ticket) bool {
	return len(t.Repositories) > 0 && !slices.ContainsFunc(t.Repositories, func(r contracts.TicketRepository) bool { return !r.Merged })
}

// risky makes the split of one risky ticket for both points.
func risky(a *agents, kind contracts.RiskKind) {
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			ticket := draft("a", []int{1, 2}, []string{}, a.repo.Id)
			ticket.Risks = []contracts.RiskKind{kind}
			cmd.Tickets = &[]contracts.HandedTicket{ticket}
		}
	}
}

var situations = []struct {
	name     string
	strategy string
	run      func(t *testing.T, a *agents)
}{
	{"one small fix", "production", func(t *testing.T, a *agents) {
		ticket := a.quick(contracts.TicketPathQuickFix)
		a.work()
		if got := stages(a); got != "build review" {
			t.Fatal(got)
		}
		wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateInTest)
		a.yes(contracts.DecisionKindAccept)
		a.work()
		wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateReadyToRelease)
		if count(a, "release") != 1 || len(testkit.List[contracts.Idea](t, a.store)) != 0 {
			t.Fatal(stages(a))
		}
	}},
	{"exact change everywhere", "production", func(t *testing.T, a *agents) {
		web := a.secondRepository("web")
		ticket := a.quick(contracts.TicketPathExact, a.repo.Id, web.Id)
		a.work()
		if count(a, "build") != 2 || count(a, "plan") != 0 || count(a, "testing") != 0 {
			t.Fatal(stages(a))
		}
		a.yes(contracts.DecisionKindAccept)
		a.work()
		wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateReadyToRelease)
	}},
	{"single risky change", "mvp", func(t *testing.T, a *agents) {
		a.screens = false
		risky(a, contracts.RiskKindSignIn)
		a.split()
		a.work()
		if got := stages(a); !strings.Contains(got, "review:Does it do what was asked? review:Is it safe? review:Is it well built?") {
			t.Fatal(got)
		}
		a.yes(contracts.DecisionKindAccept)
	}},
	{"redraw one screen", "production", func(t *testing.T, a *agents) {
		path, screens := contracts.IdeaPathClearChange, true
		idea := want[contracts.Idea](t, a.send("POST", "/ideas", contracts.IdeaNew{
			AppId: a.app.Id, Title: "Redesign the invoice", Path: &path, Note: note(), ScreensChange: &screens,
		}), 201)
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			if cmd.Tickets != nil {
				cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1}, []string{}, a.repo.Id)}
			}
		}
		a.begin(contracts.ItemKindIdea, idea.Id)
		a.work()
		if count(a, "discovery") != 0 || count(a, "prd") != 0 || count(a, "screens") != 2 || len(a.cards(contracts.DecisionKindWhat)) != 0 {
			t.Fatal(stages(a))
		}
		a.yes(contracts.DecisionKindLook)
	}},
	{"new idea", "production", func(t *testing.T, a *agents) {
		idea := a.started("Pay in parts")
		a.work()
		if count(a, "map") != 0 {
			t.Fatal("went past What")
		}
		a.yes(contracts.DecisionKindWhat)
		a.work()
		// Screens and the split go beside each other.
		if len(a.cards("")) != 2 || len(a.tickets()) != 2 {
			t.Fatal(a.openKinds(), stages(a))
		}
		a.yes(contracts.DecisionKindPlanPrice)
		a.work()
		// The ticket without screens does not wait for Look.
		a.yes(contracts.DecisionKindLook)
		a.yes(contracts.DecisionKindAccept)
		a.acceptAll()
		wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDone)
	}},
	{"two wishes in one message", "production", func(t *testing.T, a *agents) {
		a.started("Fix the typo")
		a.started("Add dark mode")
		a.work()
		if len(a.cards(contracts.DecisionKindWhat)) != 2 {
			t.Fatal(a.openKinds())
		}
	}},
	{"only a PRD or only screens", "production", func(t *testing.T, a *agents) {
		for _, until := range []contracts.IdeaUntil{contracts.IdeaUntilWhat, contracts.IdeaUntilLook} {
			idea := a.idea("Only " + string(until))
			a.ran = nil
			before := len(a.tickets())
			cmd := startCommand(contracts.ItemKindIdea, idea.Id)
			cmd.Until = &until
			want[contracts.CommandAnswer](t, a.send("POST", "/commands/start", cmd), 200)
			a.work()
			a.yes(contracts.DecisionKindWhat)
			a.work()
			if until == contracts.IdeaUntilLook {
				a.yes(contracts.DecisionKindLook)
			}
			wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDone)
			if len(a.tickets()) != before || slices.ContainsFunc(testkit.List[contracts.StageRun](t, a.store),
				func(r contracts.StageRun) bool { return r.ItemId == idea.Id && r.Stage == contracts.StageKeySlicing }) {
				t.Fatal(stages(a))
			}
			if until != contracts.IdeaUntilWhat {
				continue
			}
			// It can go on later.
			a.begin(contracts.ItemKindIdea, idea.Id)
			wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateScreenMap)
			a.work()
			a.yes(contracts.DecisionKindLook)
			a.yes(contracts.DecisionKindPlanPrice)
		}
	}},
	{"very big idea", "production", func(t *testing.T, a *agents) {
		a.screens = false
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			if cmd.Tickets == nil {
				return
			}
			var many []contracts.HandedTicket
			for i := range 13 {
				many = append(many, draft(string(rune('a'+i)), []int{1, 2}, []string{}, a.repo.Id))
			}
			cmd.Tickets = &many
		}
		a.started("Build a whole shop")
		a.work()
		a.yes(contracts.DecisionKindWhat)
		a.work()
		card := a.card(contracts.DecisionKindPlanPrice)
		if len(card.Facts) != 1 || !strings.Contains(card.Facts[0], "cut in two") {
			t.Fatal(card.Facts)
		}
	}},
	{"change over several repositories", "production", func(t *testing.T, a *agents) {
		api := a.secondRepository("api")
		ticket := a.quick(contracts.TicketPathExact, api.Id, a.repo.Id)
		a.work()
		a.yes(contracts.DecisionKindAccept)
		merged := map[string]string{}
		for _, repository := range []string{api.Id, a.repo.Id} {
			d := a.take("mac")
			if *d.Job.RepositoryId != repository {
				t.Fatal("merged in the wrong order")
			}
			if r := a.send("POST", "/jobs/take", takeCommand("mac", d.Job.Id)); r.status != 204 {
				t.Fatal("two repositories at once")
			}
			cmd := a.result(d)
			a.handIn(d, cmd)
			merged[repository] = *cmd.Commit
		}
		for repository, commit := range merged {
			if got := testkit.Get[contracts.Repository](t, a.store, repository).LastGoodCommit; *got != commit {
				t.Fatal("the last commit that works is", *got)
			}
		}
		wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateReadyToRelease)
	}},
	{"the second repository fails to merge", "production", func(t *testing.T, a *agents) {
		web, third := a.secondRepository("web"), a.secondRepository("third")
		ticket := a.quick(contracts.TicketPathExact, a.repo.Id, web.Id, third.Id)
		a.work()
		a.yes(contracts.DecisionKindAccept)
		a.one()
		a.one()
		d := a.take("mac")
		cmd := a.result(d)
		cmd.Checks = []contracts.CheckResult{{Check: "tests", Outcome: contracts.CheckOutcomeFailed,
			Failure: &contracts.Failure{Check: "tests", Expected: "pass", Happened: "fail", Tried: []string{}}}}
		cmd.Commit = nil
		a.handIn(d, cmd)
		card := a.card(contracts.DecisionKindStuck)
		got := a.ticketNow(ticket.Id)
		if card.Facts[0] != "2 of 3 merged" || !got.Repositories[0].Merged || got.Repositories[2].Merged || len(*card.Options) != 2 {
			t.Fatal(card.Facts, got.Repositories)
		}
		refused(t, a.send("POST", "/commands/cancel", contracts.CancelCommand{
			CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}), 409, contracts.ErrorCodeWrongStep)
		a.answer(card, "try_again")
		a.work()
		wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateReadyToRelease)
	}},
	{"a service that two apps use", "production", func(t *testing.T, a *agents) {
		a.screens = false
		_, other := testkit.App(t, a.store, "OTH", "production")
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			if cmd.Tickets != nil && d.Job.Attempt == 1 {
				cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1, 2}, []string{}, other.Id)}
			}
		}
		a.started("Shared sign-in")
		a.work()
		a.yes(contracts.DecisionKindWhat)
		a.work()
		// The repository belongs to one app, so the first split was refused.
		for _, ticket := range a.tickets() {
			if ticket.Repositories[0].RepositoryId == other.Id {
				t.Fatal("a repository of another app")
			}
		}
		a.card(contracts.DecisionKindPlanPrice)
	}},
	{"breaking change between services", "mvp", func(t *testing.T, a *agents) {
		a.screens = false
		risky(a, contracts.RiskKindBreaksAgreement)
		a.split()
		a.work()
		if count(a, "review") != 3 {
			t.Fatal(stages(a))
		}
	}},
	{"repository added later", "production", func(t *testing.T, a *agents) {
		a.screens = false
		later := a.secondRepository("later")
		ticket := a.quick(contracts.TicketPathQuickFix, later.Id)
		d := a.take("mac")
		if *d.Job.RepositoryId != later.Id || len(d.Job.StartCommits) != 2 || a.ticketNow(ticket.Id).Repositories[0].RepositoryId != later.Id {
			t.Fatalf("%+v", d.Job)
		}
	}},
	{"rename over all services", "production", func(t *testing.T, a *agents) {
		web, third := a.secondRepository("web"), a.secondRepository("third")
		a.quick(contracts.TicketPathExact, a.repo.Id, web.Id, third.Id)
		a.work()
		if count(a, "build") != 3 {
			t.Fatal(stages(a))
		}
	}},
}

func failed(cmd *contracts.HandInCommand) {
	cmd.Checks = []contracts.CheckResult{{Check: "tests", Outcome: contracts.CheckOutcomeFailed,
		Failure: &contracts.Failure{Check: "tests", Expected: "pass", Happened: "fail", Tried: []string{}}}}
}

func TestSituations(t *testing.T) {
	for _, s := range slices.Concat(situations, laterSituations) {
		t.Run(s.name, func(t *testing.T) { s.run(t, newAgents(t, s.strategy)) })
	}
}
