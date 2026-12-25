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

func TestAnAnswerIsWrittenDown(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	d := a.take("mac")
	ask := contracts.AskCommand{CommandId: id(), JobId: d.Job.Id, Delivery: 1, Question: "Which bank?", Reason: "Two"}
	card := want[contracts.CommandAnswer](t, a.send("POST", "/commands/ask", ask, "Job-Token", d.Token), 200).Decision
	empty := seen(*card)
	empty.Answer = " "
	refused(t, a.send("POST", "/commands/decide", empty), 400, contracts.ErrorCodeInvalid)
	a.answer(*card, "The first one")
	brief := a.documents(idea.Id)["brief"]
	if !strings.Contains(*brief.Content, "## Answers\n\n- Which bank? The first one") {
		t.Fatal(*brief.Content)
	}
	if again := a.take("mac"); again.Job.Id != d.Job.Id || again.Job.Delivery != 2 {
		t.Fatalf("%+v", again.Job)
	}
}

func TestNothingFollowsBeforeItTakesEffect(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	a.work()
	card := a.card(contracts.DecisionKindWhat)
	answer := want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", seen(card)), 200)
	if answer.Decision.EffectiveAt == nil || len(a.cards("")) != 0 {
		t.Fatalf("%+v", answer.Decision)
	}
	a.due(9 * time.Second)
	if len(a.stageRuns(contracts.ItemKindIdea, idea.Id)) != 2 || a.documents(idea.Id)["requirements"].State != contracts.DocumentStateInReview {
		t.Fatal("something followed")
	}
	// Taken back before, nothing is lost and the timer is gone.
	back := contracts.TakeBackCommand{CommandId: id(), DecisionId: &card.Id}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/take-back", back), 200)
	a.due(time.Minute)
	if a.card(contracts.DecisionKindWhat).Id != card.Id || len(a.stageRuns(contracts.ItemKindIdea, idea.Id)) != 2 {
		t.Fatal("the answer took effect")
	}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", seen(card)), 200)
	a.due(11 * time.Second)
	wantState(t, a.documents(idea.Id)["requirements"].State, contracts.DocumentStateSigned)
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateScreenMap)
	// Start now afterwards changes nothing.
	events := a.latest()
	if again := a.startNow(card.Id); again.Effect != contracts.EffectNothing || a.latest() != events {
		t.Fatalf("%+v", again)
	}
	refused(t, a.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), DecisionId: &card.Id}),
		409, contracts.ErrorCodeWrongStep)
}

func TestAChangeWhileCountingDown(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	a.work()
	card := a.card(contracts.DecisionKindWhat)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", seen(card)), 200)
	d := a.documents(idea.Id)["requirements"]
	cmd := contracts.ChangeDocumentCommand{CommandId: id(), DocumentId: d.Id, Revision: d.Revision, Content: "new"}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/change-document", cmd), 200)
	a.due(time.Minute)
	wantState(t, testkit.Get[contracts.Decision](t, a.store, card.Id).State, contracts.DecisionStateVoid)
	wantState(t, a.documents(idea.Id)["requirements"].State, contracts.DocumentStateInReview)
	if a.card(contracts.DecisionKindWhat).Id == card.Id {
		t.Fatal("no new card")
	}
}

func TestSendBackToAStage(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	a.work()
	card := a.card(contracts.DecisionKindWhat)
	stage := contracts.StageKeyMap
	refused(t, a.send("POST", "/commands/send-back", contracts.SendBackCommand{
		CommandId: id(), DecisionId: card.Id, Note: "no", Stage: &stage, Versions: card.Versions, Commits: card.Commits,
	}), 409, contracts.ErrorCodeWrongStep)
	a.sendBack(contracts.DecisionKindWhat, "Look again", contracts.StageKeyDiscovery)
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDiscovery)
	d := a.take("mac")
	if d.StageRun.Stage != contracts.StageKeyDiscovery || d.StageRun.Attempt != 2 || d.Job.Failures[0].Happened != "Look again" {
		t.Fatalf("%+v", d)
	}
	a.handIn(d, a.result(d))
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	a.sendBack(contracts.DecisionKindLook, "Another map", contracts.StageKeyMap)
	a.work()
	// The split was not through: it is done again with the new map.
	if count(a, "slicing") != 4 || len(a.cards(contracts.DecisionKindPlanPrice)) != 1 {
		t.Fatal(stages(a), a.openKinds())
	}
	a.yes(contracts.DecisionKindPlanPrice)
	// Tickets of the first split that had not started are cancelled.
	open := slices.DeleteFunc(a.tickets(), func(t contracts.Ticket) bool { return t.State == contracts.TicketStateCancelled })
	if len(a.tickets()) != 4 || len(open) != 2 {
		t.Fatalf("%d %d", len(a.tickets()), len(open))
	}
}

func TestAllTicketsCancelled(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	idea := a.split()
	cancelAll := func() {
		for _, ticket := range a.tickets() {
			want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel",
				contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}), 200)
		}
	}
	cancelAll()
	card := a.card(contracts.DecisionKindStuck)
	if (*card.Options)[0].Key != "split_again" || (*card.Options)[1].Key != "cancel_idea" {
		t.Fatal(card.Options)
	}
	a.answer(card, "split_again")
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateSplit)
	a.work()
	a.yes(contracts.DecisionKindPlanPrice)
	cancelAll()
	a.answer(a.card(contracts.DecisionKindStuck), "cancel_idea")
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateCancelled)
}

func TestADoneIdeaOpensAgain(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	idea := a.split()
	a.acceptAll()
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDone)
	ticket := a.tickets()[0]
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/take-back",
		contracts.TakeBackCommand{CommandId: id(), TicketId: &ticket.Id}), 200)
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateInBuild)
	a.work()
	a.yes(contracts.DecisionKindAccept)
	a.acceptAll()
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDone)
	added := a.env.ticket(idea.Id)
	wantState(t, added.State, contracts.TicketStateDevPlan)
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateInBuild)
}

func TestPauseStopsNewSteps(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	d := a.take("mac")
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/pause",
		contracts.PauseCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}), 200)
	a.handIn(d, a.result(d))
	if len(testkit.List[contracts.Job](t, a.store)) != 1 || len(a.stageRuns(contracts.ItemKindIdea, idea.Id)) != 1 {
		t.Fatal("a paused idea went on")
	}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/continue",
		contracts.ContinueCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}), 200)
	if next := a.take("mac"); next.Job.Copy == nil || *next.Job.Copy != "Second reader" {
		t.Fatalf("%+v", next.Job)
	}
}

func TestStartedWorkGoesFirst(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	a.one()
	for range 3 {
		a.one()
	}
	a.yes(contracts.DecisionKindAccept)
	// A newer merge goes before an older build, and that before new work.
	a.screens = false
	idea := a.idea("New work")
	a.begin(contracts.ItemKindIdea, idea.Id)
	ticket := a.env.ticket("")
	a.begin(contracts.ItemKindTicket, ticket.Id)
	fix := a.quick(contracts.TicketPathQuickFix)
	var order []string
	var working []string
	for range 4 {
		d := a.take("mac", working...)
		working = append(working, d.Job.Id)
		order = append(order, string(d.StageRun.Stage))
	}
	if strings.Join(order, " ") != "release build plan discovery" || fix.Id == "" {
		t.Fatal(order)
	}
}

func TestJobSizes(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	sizes := map[string]contracts.ModelSize{}
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		name := string(d.StageRun.Stage)
		if d.Job.Copy != nil && *d.Job.Copy == "Second reader" {
			name = "reader of " + name
		}
		sizes[name] = d.Job.Size
		if cmd.Tickets != nil {
			ticket := draft("a", []int{1, 2}, []string{}, a.repo.Id)
			ticket.Size = contracts.ModelSizeSmall
			ticket.Risks = []contracts.RiskKind{contracts.RiskKindMoney}
			cmd.Tickets = &[]contracts.HandedTicket{ticket}
		}
	}
	a.split()
	a.work()
	wanted := map[string]contracts.ModelSize{
		"prd": "standard", "reader of prd": "strong", "slicing": "strong", "plan": "strong",
		// Risky work is never small.
		"build": "standard", "review": "strong", "tests": "standard",
	}
	for name, size := range wanted {
		if sizes[name] != size {
			t.Fatal(name, sizes[name])
		}
	}
}

func TestReminderAndTheTimerLoop(t *testing.T) {
	a := newAgents(t, "production")
	a.started("Pay later")
	a.work()
	card := a.card(contracts.DecisionKindWhat)
	a.due(23 * time.Hour)
	if testkit.Get[contracts.Decision](t, a.store, card.Id).RemindedAt != nil {
		t.Fatal("reminded too early")
	}
	a.due(2 * time.Hour)
	reminded := testkit.Get[contracts.Decision](t, a.store, card.Id)
	events := a.latest()
	a.due(48 * time.Hour)
	if reminded.RemindedAt == nil || a.latest() != events {
		t.Fatal("not reminded once")
	}

	// What is due when the server starts is carried out at once, and what comes
	// due later when it is time.
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", seen(reminded)), 200)
	a.restart()
	a.offset.Add(int64(9700 * time.Millisecond))
	ctx, cancel := context.WithCancel(context.Background())
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		a.service.Run(ctx)
	}()
	for range 500 {
		if len(testkit.List[contracts.StageRun](t, a.store)) > 2 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	<-stopped
	if len(testkit.List[contracts.StageRun](t, a.store)) <= 2 {
		t.Fatal("the loop did not carry out the answer")
	}
}

func TestDecisionRules(t *testing.T) {
	a := newAgents(t, "production")
	// Four gates and twelve other decisions, each with at least one role.
	kinds := a.service.Defaults().Decisions.Decisions
	if len(kinds) != 16 || len(a.service.Defaults().Decisions.Gates) != 4 {
		t.Fatal(len(kinds))
	}
	a.started("Pay later")
	a.work()
	change := func(kind contracts.DecisionKind, c contracts.DecisionRuleChange) response {
		return a.send("PUT", "/apps/"+a.app.Id+"/decision-rules/"+string(kind), c)
	}
	revision := a.app.Revision
	for _, d := range kinds {
		if len(d.Roles) == 0 {
			t.Fatal(d.Key)
		}
		for _, rule := range []contracts.DecisionRule{contracts.DecisionRuleOneIsEnough, contracts.DecisionRuleEachRoleSigns} {
			app := want[contracts.App](t, change(d.Key, contracts.DecisionRuleChange{Revision: revision, Roles: d.Roles, Rule: rule}), 200)
			revision = app.Revision
		}
	}
	lead := contracts.DecisionRuleChange{Revision: revision, Roles: []contracts.Role{contracts.RoleLead}, Rule: contracts.DecisionRuleOneIsEnough}
	app := want[contracts.App](t, change("what", lead), 200)
	if (*app.DecisionRules)["what"].Roles[0] != contracts.RoleLead || a.card("what").MayDecide[0] != contracts.RoleLead {
		t.Fatal("the open card did not follow")
	}
	refused(t, change("what", lead), 409, contracts.ErrorCodeConflict)
	lead.Revision, lead.Roles = app.Revision, []contracts.Role{}
	refused(t, change("what", lead), 400, contracts.ErrorCodeInvalid)
	lead.Roles = []contracts.Role{"boss"}
	refused(t, change("what", lead), 400, contracts.ErrorCodeInvalid)
	lead.Roles = []contracts.Role{contracts.RoleLead}
	refused(t, change("nothing", lead), 400, contracts.ErrorCodeInvalid)

	// Somebody without the Owner or Admin role may not, unless alone.
	owner := a.me
	dev := testkit.Person(t, a.store, "Dev", contracts.RoleDeveloper)
	a.me.Roles = []contracts.Role{contracts.RoleDeveloper}
	stored := testkit.Get[contracts.Person](t, a.store, owner.Id)
	stored.Roles = []contracts.Role{contracts.RoleDeveloper}
	testkit.Save(t, a.store, &stored)
	refused(t, change("what", lead), 403, contracts.ErrorCodeNotAllowed)
	dev.Status = contracts.PersonStatusDeactivated
	testkit.Save(t, a.store, &dev)
	want[contracts.App](t, change("what", lead), 200)
}

func TestEachRoleSignsAndTakesBack(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	ann := testkit.Person(t, a.store, "Ann", contracts.RoleProduct)
	a.started("Pay later")
	a.work()
	// The Owner stands in for Product here, and the record says for which role.
	a.yes(contracts.DecisionKindWhat)
	what := testkit.List[contracts.Decision](t, a.store)[0]
	if what.Signatures[0].Role != contracts.RoleProduct || what.Signatures[0].PersonId == ann.Id {
		t.Fatalf("%+v", what.Signatures)
	}
	a.work()
	card := a.card(contracts.DecisionKindPlanPrice)
	// One signature for each role: the Owner signs one at a time.
	first := want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", seen(card)), 200).Decision
	if first.State != contracts.DecisionStateSignedByOne || len(first.Signatures) != 1 {
		t.Fatalf("%+v", first)
	}
}

func TestANewOwnerIsInTheEvent(t *testing.T) {
	a := newAgents(t, "production")
	ann := testkit.Person(t, a.store, "Ann", contracts.RoleProduct)
	idea, ticket := a.idea("x"), a.env.ticket("")
	release := want[contracts.Release](t, a.send("POST", "/releases", contracts.ReleaseNew{AppId: a.app.Id, Name: "One"}), 201)
	before := a.latest()
	want[contracts.Idea](t, a.send("PATCH", "/ideas/"+idea.Id, contracts.IdeaChange{Revision: idea.Revision, OwnerId: &ann.Id}), 200)
	want[contracts.Ticket](t, a.send("PATCH", "/tickets/"+ticket.Id, contracts.TicketChange{Revision: ticket.Revision, OwnerId: &ann.Id}), 200)
	want[contracts.Release](t, a.send("PATCH", "/releases/"+release.Id, contracts.ReleaseChange{Revision: release.Revision, OwnerId: &ann.Id}), 200)
	events, err := a.store.Events(before, 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 3 {
		t.Fatal(events)
	}
	for _, event := range events {
		if *event.After != ann.Id || *event.Before != a.me.Id {
			t.Fatalf("%+v", event)
		}
	}
}

func TestARuleThatChangesKeepsTheAnswer(t *testing.T) {
	a := newAgents(t, "production")
	testkit.Person(t, a.store, "Ann", contracts.RoleLead)
	testkit.Person(t, a.store, "Ben", contracts.RoleDeveloper)
	a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	rule := func(revision int, rule contracts.DecisionRule) contracts.App {
		roles := []contracts.Role{contracts.RoleLead, contracts.RoleDeveloper}
		return want[contracts.App](t, a.send("PUT", "/apps/"+a.app.Id+"/decision-rules/stuck",
			contracts.DecisionRuleChange{Revision: revision, Roles: roles, Rule: rule}), 200)
	}
	app := rule(a.app.Revision, contracts.DecisionRuleEachRoleSigns)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/blocked", contracts.BlockedCommand{
		CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Reason: "It does not build", Tried: []string{"Twice"},
	}, "Job-Token", d.Token), 200)
	cmd := seen(a.card(contracts.DecisionKindStuck))
	cmd.Answer = "simpler"
	first := want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", cmd), 200).Decision
	if first.State != contracts.DecisionStateSignedByOne {
		t.Fatal(first.State)
	}
	rule(app.Revision, contracts.DecisionRuleOneIsEnough)
	card := testkit.Get[contracts.Decision](t, a.store, first.Id)
	if card.State != contracts.DecisionStateDone || *card.Answer != "simpler" {
		t.Fatalf("%+v", card)
	}
}
