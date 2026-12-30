package api

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// due lets the clock run on and carries out what is due.
func (e *env) due(after time.Duration) {
	e.t.Helper()
	e.offset.Add(int64(after))
	if err := e.service.Due(context.Background()); err != nil {
		e.t.Fatal(err)
	}
}

func (a *agents) documents(itemID string) map[contracts.DocumentType]contracts.Document {
	a.t.Helper()
	all := map[contracts.DocumentType]contracts.Document{}
	for _, d := range testkit.List[contracts.Document](a.t, a.store) {
		if d.ItemId == itemID {
			all[d.Type] = d
		}
	}
	return all
}

func (a *agents) strategy(change func(*contracts.Strategy)) {
	a.t.Helper()
	strategy := a.service.Defaults().Strategies.Strategies[a.app.Strategy]
	change(&strategy)
	a.service.Defaults().Strategies.Strategies[a.app.Strategy] = strategy
}

func TestGatesThatGoOnByThemselves(t *testing.T) {
	a := newAgents(t, "production")
	a.strategy(func(s *contracts.Strategy) {
		s.Gates = contracts.StrategyGates{What: contracts.GateModeAuto, Look: contracts.GateModeAuto, PlanPrice: contracts.GateModeAuto}
	})
	before := a.latest()
	idea := a.started("Pay later")
	a.work()
	if len(a.cards(contracts.DecisionKindAccept)) != 1 || len(a.cards("")) != 1 {
		t.Fatal(a.openKinds(), stages(a))
	}
	for kind, d := range a.documents(idea.Id) {
		if (kind == "requirements" || kind == "screen" || kind == "split") && d.State != contracts.DocumentStateSigned {
			t.Fatal(kind, d.State)
		}
	}
	events, err := a.store.Events(before, 10000)
	if err != nil {
		t.Fatal(err)
	}
	signed := 0
	for _, event := range events {
		if event.Object == contracts.ObjectKindDocument && event.After != nil && *event.After == "signed" {
			signed++
			if event.Actor.Kind != contracts.ActorKindEngine || event.Command != contracts.EventCommandNextStep {
				t.Fatalf("%+v", event)
			}
		}
	}
	if signed != 5 {
		t.Fatal(signed)
	}
}

func TestStagesThatAreOff(t *testing.T) {
	a := newAgents(t, "production")
	a.strategy(func(s *contracts.Strategy) {
		s.Stages.Discovery, s.Stages.Slicing, s.Stages.Plan = contracts.StageDepthOff, contracts.StageDepthOff, contracts.StageDepthOff
	})
	a.screens = false
	idea := a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	documents := a.documents(idea.Id)
	for _, kind := range []contracts.DocumentType{"brief", "screen_map", "screen"} {
		if !strings.Contains(*documents[kind].Content, "left out on purpose") {
			t.Fatal(kind, documents[kind])
		}
	}
	// Split off: the engine makes one ticket for all points.
	tickets := a.tickets()
	if len(tickets) != 1 || !slices.Equal(tickets[0].Covers.Points, []int{1, 2}) {
		t.Fatalf("%+v", tickets)
	}
	a.work()
	if count(a, "plan") != 0 || count(a, "slicing") != 0 || count(a, "discovery") != 0 {
		t.Fatal(stages(a))
	}
	if a.documents(tickets[0].Id)["ticket_plan"].Content == nil {
		t.Fatal("no text in place of the ticket plan")
	}
}

func TestAPrototypeIsOneNoteAndOneBuild(t *testing.T) {
	a := newAgents(t, "prototype")
	idea := a.started("Try a new home")
	a.work()
	if stages(a) != "build" || len(a.tickets()) != 1 || a.documents(idea.Id)["note"].Points == nil {
		t.Fatal(stages(a), a.openKinds())
	}
	a.yes(contracts.DecisionKindAccept)
	ticket := a.tickets()[0]
	wantState(t, ticket.State, contracts.TicketStateReadyToRelease)
	if mergedTicket(ticket) {
		t.Fatal("a prototype reached main")
	}
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDone)
}

func TestASmallAndSafeTicket(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			ticket := draft("a", []int{1, 2}, []string{}, a.repo.Id)
			ticket.Size = contracts.ModelSizeSmall
			cmd.Tickets = &[]contracts.HandedTicket{ticket}
		}
	}
	a.split()
	a.work()
	if count(a, "plan")+count(a, "tests")+count(a, "testing") != 0 || count(a, "review") != 1 || count(a, "build") != 1 {
		t.Fatal(stages(a))
	}
}

// refusedResult hands in a split or a plan that is wrong and returns what comes
// back to the agent.
func refusedResult(t *testing.T, stage contracts.StageKey, change func(a *agents, cmd *contracts.HandInCommand)) string {
	t.Helper()
	a := newAgents(t, "production")
	a.screens = false
	a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	if stage == contracts.StageKeyPlan {
		a.work()
		a.yes(contracts.DecisionKindPlanPrice)
	}
	d := a.until(stage)
	cmd := a.result(d)
	change(a, &cmd)
	a.handIn(d, cmd)
	again := a.take("mac")
	if again.StageRun.Stage != stage || again.StageRun.Attempt != 2 || len(again.Job.Failures) == 0 {
		t.Fatalf("%+v", again)
	}
	var all []string
	for _, f := range again.Job.Failures {
		all = append(all, f.Happened)
	}
	return strings.Join(all, " ")
}

func TestSplitAndPlanThatAreRefused(t *testing.T) {
	split := func(tickets func(a *agents) []contracts.HandedTicket) string {
		return refusedResult(t, contracts.StageKeySlicing, func(a *agents, cmd *contracts.HandInCommand) {
			all := tickets(a)
			cmd.Tickets = &all
		})
	}
	circle := split(func(a *agents) []contracts.HandedTicket {
		return []contracts.HandedTicket{draft("a", []int{1}, []string{"b"}, a.repo.Id), draft("b", []int{2}, []string{"a"}, a.repo.Id)}
	})
	unknown := split(func(a *agents) []contracts.HandedTicket {
		return []contracts.HandedTicket{draft("a", []int{1, 2, 7}, []string{"z"}, "nowhere")}
	})
	if !strings.Contains(circle, "waits for itself") {
		t.Fatal(circle)
	}
	for _, part := range []string{"“z”, which does not exist", "point 7", "repository"} {
		if !strings.Contains(unknown, part) {
			t.Fatal(part, unknown)
		}
	}

	plan := func(tasks func(a *agents) []contracts.HandedTask) string {
		return refusedResult(t, contracts.StageKeyPlan, func(a *agents, cmd *contracts.HandInCommand) {
			all := tasks(a)
			cmd.Tasks = &all
		})
	}
	same := plan(func(a *agents) []contracts.HandedTask {
		return []contracts.HandedTask{part("one", a.repo.Id, nil, "shared.go"), part("two", a.repo.Id, nil, "shared.go")}
	})
	if !strings.Contains(same, "shared.go") {
		t.Fatal(same)
	}
	wrong := plan(func(a *agents) []contracts.HandedTask {
		return []contracts.HandedTask{part("one", a.repo.Id, []string{"two"}), part("two", a.repo.Id, []string{"one"})}
	})
	if !strings.Contains(wrong, "waits for itself") {
		t.Fatal(wrong)
	}
}

func TestTasksSideBySide(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tasks != nil {
			cmd.Tasks = &[]contracts.HandedTask{
				part("a", a.repo.Id, nil, "a"), part("b", a.repo.Id, nil, "b"), part("c", a.repo.Id, nil, "c"),
				part("d", a.repo.Id, nil, "d"), part("e", a.repo.Id, []string{"a"}, "e"),
			}
		}
	}
	a.split()
	first := a.until(contracts.StageKeyBuild)
	second, third := a.take("mac", first.Job.Id), contracts.JobDelivery{}
	third = a.take("mac", first.Job.Id, second.Job.Id)
	if r := a.send("POST", "/jobs/take", takeCommand("mac", first.Job.Id, second.Job.Id, third.Job.Id)); r.status != 204 {
		t.Fatal("more than three side by side")
	}
	task := testkit.Get[contracts.Task](t, a.store, *first.Job.TaskId)
	if task.State != contracts.TaskStateWorking || task.Number != "PAY-1-BE.T1" || *first.Job.RepositoryId != a.repo.Id {
		t.Fatalf("%+v", task)
	}
	a.handIn(first, a.result(first))
	if got := testkit.Get[contracts.Task](t, a.store, task.Id); got.State != contracts.TaskStateDone {
		t.Fatal(got.State)
	}
	a.handIn(second, a.result(second))
	a.handIn(third, a.result(third))
	a.work()
	if count(a, "build") != 5 || count(a, "review") != 1 {
		t.Fatal(stages(a))
	}
}

func TestScreensHoldTickets(t *testing.T) {
	a := newAgents(t, "production")
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			ticket := draft("a", []int{1, 2}, []string{}, a.repo.Id)
			ticket.ScreenIds = []string{"invoice"}
			cmd.Tickets = &[]contracts.HandedTicket{ticket}
		}
	}
	a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	a.yes(contracts.DecisionKindPlanPrice)
	a.work()
	ticket := a.tickets()[0]
	wantState(t, ticket.State, contracts.TicketStateWaitingForScreens)
	refused(t, a.send("POST", "/commands/start", startCommand(contracts.ItemKindTicket, ticket.Id)), 409, contracts.ErrorCodeWrongStep)
	a.yes(contracts.DecisionKindLook)
	wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateDevPlan)
}

func TestSecondReaderThatBlocks(t *testing.T) {
	a := newAgents(t, "production")
	place, how := "Section 2", "Read it"
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.Job.Copy != nil && d.StageRun.Stage == contracts.StageKeyPrd {
			cmd.Findings = &[]contracts.Finding{{Text: "The total is missing in version " + id(), Place: &place, HowToSee: &how, Blocks: true}}
		}
	}
	a.started("Pay later")
	a.work()
	// Three extra tries, then a person.
	if count(a, "prd") != 4+4 || len(a.cards(contracts.DecisionKindWhat)) != 0 {
		t.Fatal(stages(a))
	}
	card := a.card(contracts.DecisionKindStuck)
	if got := said(card); len(got) != 4 || !strings.Contains(got[3], "The total is missing") {
		t.Fatal(got)
	}
	a.answer(card, "try_again")
	a.change = nil
	a.work()
	a.card(contracts.DecisionKindWhat)
}

func TestFindings(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	// A risk was named, so three look at it.
	stored := a.ticketNow(ticket.Id)
	stored.Risks = []contracts.RiskKind{"money"}
	testkit.Save(t, a.store, &stored)
	place, how := "a.go:3", "Run it"
	blocking := true
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage != contracts.StageKeyReview {
			return
		}
		cmd.Findings = &[]contracts.Finding{{Text: "No place", Blocks: true}}
		if blocking {
			cmd.Findings = &[]contracts.Finding{
				{Text: "No place", Blocks: true}, {Text: "Crashes", Place: &place, HowToSee: &how, Blocks: true},
			}
		}
		if d.Job.Copy != nil && *d.Job.Copy == "Is it well built?" {
			blocking = false
		}
	}
	a.one()
	for range 3 {
		a.one()
	}
	d := a.take("mac")
	// Three reviewers found the same: it comes back once.
	if d.StageRun.Stage != contracts.StageKeyBuild || len(d.Job.Failures) != 1 || !strings.Contains(d.Job.Failures[0].Happened, "Crashes") {
		t.Fatalf("%+v", d.Job.Failures)
	}
	a.handIn(d, a.result(d))
	a.work()
	// A finding without a place does not block.
	a.card(contracts.DecisionKindAccept)
	if count(a, "review") != 6 {
		t.Fatal(stages(a))
	}
	wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateInTest)
}

func TestARiskFoundInTheReview(t *testing.T) {
	a := newAgents(t, "mvp")
	a.screens = false
	risks := []contracts.RiskKind{"money"}
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1, 2}, []string{}, a.repo.Id)}
		}
		if d.StageRun.Stage == contracts.StageKeyReview {
			cmd.Risks = &risks
		}
	}
	a.split()
	a.work()
	// One reviewer found it, then three looked, and the Tester walked through.
	if count(a, "review") != 4 || count(a, "testing") != 1 {
		t.Fatal(stages(a))
	}
	a.card(contracts.DecisionKindAccept)
}

// The runner saw that another repository still uses what a build takes away.
func TestABrokenAgreementHasThreeReviewers(t *testing.T) {
	a := newAgents(t, "mvp")
	a.screens = false
	other := contracts.Repository{AppId: a.app.Id, Name: "shop", Place: "/work/shop", MainBranch: "main",
		Languages: []string{}, ProtectedFiles: []string{}}
	testkit.Save(t, a.store, &other)
	agreement := contracts.Agreement{FromRepositoryId: other.Id, ToRepositoryId: a.repo.Id,
		Kind: contracts.AgreementKindOpenapi, File: "openapi.yaml", Version: 1, Tests: []string{}}
	testkit.Save(t, a.store, &agreement)
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1, 2}, []string{}, a.repo.Id)}
		}
		if d.StageRun.Stage == contracts.StageKeyBuild {
			cmd.Risks = &[]contracts.RiskKind{contracts.RiskKindBreaksAgreement}
		}
	}
	a.split()
	d := a.until(contracts.StageKeyBuild)
	if m := a.material(d); len(m.Agreements) != 1 || m.Agreements[0].Id != agreement.Id {
		t.Fatalf("%+v", m.Agreements)
	}
	a.handIn(d, a.result(d))
	a.work()
	if count(a, "review") != 3 {
		t.Fatal(stages(a))
	}
	a.card(contracts.DecisionKindAccept)
}

func TestASmallJobThatFailedMovesUp(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			ticket := draft("a", []int{1, 2}, []string{}, a.repo.Id)
			ticket.Size = contracts.ModelSizeSmall
			cmd.Tickets = &[]contracts.HandedTicket{ticket}
		}
	}
	a.split()
	first := a.until(contracts.StageKeyBuild)
	cmd := a.result(first)
	cmd.Checks = []contracts.CheckResult{{Check: "Tests", Outcome: contracts.CheckOutcomeFailed,
		Failure: &contracts.Failure{Check: "Tests", Expected: "1", Happened: "2", Tried: []string{}}}}
	a.handIn(first, cmd)
	second := a.until(contracts.StageKeyBuild)
	if first.Job.Size != contracts.ModelSizeSmall || second.Job.Size != contracts.ModelSizeStandard {
		t.Fatal(first.Job.Size, second.Job.Size)
	}
}
