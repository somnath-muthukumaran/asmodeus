package api

import (
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// What happens to work that is already going on.
var laterSituations = []struct {
	name     string
	strategy string
	run      func(t *testing.T, a *agents)
}{
	{"changes mind while an agent builds", "production", func(t *testing.T, a *agents) {
		a.screens = false
		idea := a.split()
		d := a.until(contracts.StageKeyBuild)
		var requirements contracts.Document
		for _, doc := range testkit.List[contracts.Document](t, a.store) {
			if doc.ItemId == idea.Id && doc.Type == contracts.DocumentTypeRequirements {
				requirements = doc
			}
		}
		cmd := contracts.ChangeDocumentCommand{
			CommandId: id(), DocumentId: requirements.Id, Revision: requirements.Revision, Content: "Make it blue instead",
		}
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/change-document", cmd), 200)
		// The signed version is in use until the new one is signed.
		if answer := a.handIn(d, a.result(d)); *answer.OutOfDate {
			t.Fatal("held for a version that nobody signed")
		}
		d = a.take("mac")
		a.yes(contracts.DecisionKindWhat)
		ticket := a.ticketNow(d.StageRun.ItemId)
		if !outOfDate(ticket.Flags) || len(a.cards(contracts.DecisionKindStale)) != 1 {
			t.Fatalf("%+v %+v", ticket.Flags, a.cards(contracts.DecisionKindStale))
		}
		// The work of the agent is kept, and nothing is built on it before the answer.
		a.handIn(d, a.result(d))
		if _, more := a.one(); more {
			t.Fatal("went on without an answer")
		}
	}},
	{"says no after trying", "production", func(t *testing.T, a *agents) {
		ticket := a.quick(contracts.TicketPathQuickFix)
		failing := false
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			if failing && d.StageRun.Stage == contracts.StageKeyBuild {
				failed(cmd)
				cmd.Checks[0].Failure.Happened += id()
			}
		}
		a.work()
		a.sendBack(contracts.DecisionKindAccept, "Not what I wanted", "")
		wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateInDev)
		d := a.take("mac")
		if d.StageRun.Stage != contracts.StageKeyBuild || (*a.material(d).Asked)[0].Text != "Not what I wanted" {
			t.Fatalf("%+v", d.Job)
		}
		// Three new tries, then a person.
		failing = true
		cmd := a.result(d)
		a.handIn(d, cmd)
		a.work()
		if count(a, "build") != 1+1+3 {
			t.Fatal(stages(a))
		}
		a.card(contracts.DecisionKindStuck)
	}},
	{"edits a signed document", "production", func(t *testing.T, a *agents) {
		idea := a.started("Pay later")
		a.work()
		a.yes(contracts.DecisionKindWhat)
		var requirements contracts.Document
		for _, doc := range testkit.List[contracts.Document](t, a.store) {
			if doc.Type == contracts.DocumentTypeRequirements {
				requirements = doc
			}
		}
		wantState(t, requirements.State, contracts.DocumentStateSigned)
		what := testkit.List[contracts.Decision](t, a.store)[0]
		cmd := contracts.ChangeDocumentCommand{CommandId: id(), DocumentId: requirements.Id, Revision: requirements.Revision, Content: "new"}
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/change-document", cmd), 200)
		changed := testkit.Get[contracts.Document](t, a.store, requirements.Id)
		card := a.card(contracts.DecisionKindWhat)
		if changed.Version != 2 || changed.State != contracts.DocumentStateInReview || card.Id == what.Id ||
			testkit.Get[contracts.Decision](t, a.store, what.Id).State != contracts.DecisionStateVoid {
			t.Fatalf("%+v %+v", changed, card)
		}
		wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateRequirements)
		a.yes(contracts.DecisionKindWhat)
		a.work()
		a.card(contracts.DecisionKindPlanPrice)
	}},
	{"changes code by hand", "production", func(t *testing.T, a *agents) {
		ticket := a.quick(contracts.TicketPathQuickFix)
		a.work()
		ann := testkit.Person(t, a.store, "Ann", contracts.RoleQa, contracts.RoleDeveloper)
		stored := a.ticketNow(ticket.Id)
		stored.CodeAuthorIds = []string{a.me.Id}
		testkit.Save(t, a.store, &stored)
		if count(a, "review") != 1 || ann.Id == "" {
			t.Fatal("not reviewed")
		}
		refused(t, a.send("POST", "/commands/decide", seen(a.card(contracts.DecisionKindAccept))), 403, contracts.ErrorCodeNotAllowed)
	}},
	{"two tickets touch the same file", "production", func(t *testing.T, a *agents) {
		a.screens = false
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			if cmd.Tickets != nil {
				cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1}, []string{}, a.repo.Id), draft("b", []int{2}, []string{}, a.repo.Id)}
			}
		}
		a.split()
		a.work()
		cards := a.cards(contracts.DecisionKindAccept)
		if len(cards) != 2 {
			t.Fatal(a.openKinds())
		}
		a.answer(cards[0], "yes")
		a.work()
		now := a.cards(contracts.DecisionKindAccept)
		if len(now) != 1 || now[0].Id == cards[1].Id ||
			testkit.Get[contracts.Decision](t, a.store, cards[1].Id).State != contracts.DecisionStateVoid {
			t.Fatal("the other card did not open again")
		}
	}},
	{"cancels half way", "production", func(t *testing.T, a *agents) {
		a.screens = false
		idea := a.split()
		a.work()
		a.yes(contracts.DecisionKindAccept)
		a.work()
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel",
			contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}), 200)
		tickets := a.tickets()
		if !mergedTicket(tickets[0]) || tickets[0].State != contracts.TicketStateReadyToRelease {
			t.Fatalf("%+v", tickets[0])
		}
		wantState(t, tickets[1].State, contracts.TicketStateCancelled)
		if r := a.send("POST", "/jobs/take", takeCommand("mac")); r.status != 204 || len(a.cards("")) != 0 {
			t.Fatal("work goes on")
		}
	}},
	{"changes the strategy half way", "production", func(t *testing.T, a *agents) {
		a.screens = false
		a.split()
		d := a.take("mac")
		app := testkit.Get[contracts.App](t, a.store, a.app.Id)
		app.Strategy = "mvp"
		testkit.Save(t, a.store, &app)
		a.handIn(d, a.result(d))
		a.work()
		a.yes(contracts.DecisionKindAccept)
		a.work()
		// The started ticket kept Production, and so does the one of the same yes.
		if count(a, "review") != 2 || count(a, "testing") != 2 {
			t.Fatal(stages(a))
		}
		for _, run := range testkit.List[contracts.StageRun](t, a.store) {
			if run.StrategyKey != "production" {
				t.Fatalf("%+v", run)
			}
		}
		// After a new yes the next split is made the new way.
		a.ran = nil
		a.unseen(true)
		a.split()
		a.work()
		// The Tester does not walk through a normal ticket there.
		if count(a, "review") != 2 || count(a, "testing") != 0 {
			t.Fatal(stages(a))
		}
	}},
	{"laptop sleeps", "production", func(t *testing.T, a *agents) {
		a.quick(contracts.TicketPathQuickFix)
		d := a.take("mac")
		a.offset.Store(int64(time.Hour))
		if r := a.send("POST", "/jobs/take", takeCommand("linux")); r.status != 204 {
			t.Fatal("the job moved to another computer")
		}
		if again := a.take("mac"); again.Job.Id != d.Job.Id || len(testkit.List[contracts.Job](t, a.store)) != 1 {
			t.Fatal("not the same job")
		}
	}},
	{"agent or app crashes", "production", func(t *testing.T, a *agents) {
		a.quick(contracts.TicketPathQuickFix)
		first := a.take("mac")
		a.restart()
		second := a.take("mac")
		if second.Job.Delivery != 2 {
			t.Fatal("not a new delivery")
		}
		refused(t, a.send("POST", "/commands/hand-in", a.result(first), "Job-Token", first.Token), 409, contracts.ErrorCodeOldDelivery)
		a.handIn(second, a.result(second))
	}},
	{"agent is stuck", "production", func(t *testing.T, a *agents) {
		blocked := func(ticket contracts.Ticket) contracts.Decision {
			d := a.take("mac")
			cmd := contracts.BlockedCommand{CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Reason: "No key", Tried: []string{}}
			answer := want[contracts.CommandAnswer](t, a.send("POST", "/commands/blocked", cmd, "Job-Token", d.Token), 200)
			var keys []string
			for _, o := range *answer.Decision.Options {
				keys = append(keys, o.Key)
			}
			if strings.Join(keys, " ") != "try_again simpler skip help" {
				t.Fatal(keys)
			}
			wrong := seen(*answer.Decision)
			refused(t, a.send("POST", "/commands/decide", wrong), 400, contracts.ErrorCodeInvalid)
			refused(t, a.send("POST", "/commands/send-back", contracts.SendBackCommand{
				CommandId: id(), DecisionId: answer.Id, Note: "no", Versions: wrong.Versions, Commits: wrong.Commits,
			}), 409, contracts.ErrorCodeWrongStep)
			return *answer.Decision
		}
		one := a.quick(contracts.TicketPathQuickFix)
		a.answer(blocked(one), "try_again")
		a.answer(blocked(one), "simpler")
		d := a.take("mac")
		if d.Job.Failures[len(d.Job.Failures)-1].Happened != "Make it simpler" {
			t.Fatalf("%+v", d.Job.Failures)
		}
		a.handIn(d, a.result(d))
		a.work()
		a.yes(contracts.DecisionKindAccept)
		a.work()

		two := a.quick(contracts.TicketPathQuickFix)
		a.answer(blocked(two), "skip")
		wantState(t, a.ticketNow(two.Id).State, contracts.TicketStateCancelled)

		three := a.quick(contracts.TicketPathQuickFix)
		a.answer(blocked(three), "help")
		if flags := a.ticketNow(three.Id).Flags; len(flags) != 1 || flags[0].Kind != contracts.FlagKindPaused {
			t.Fatal(flags)
		}
		if r := a.send("POST", "/jobs/take", takeCommand("mac")); r.status != 204 {
			t.Fatal("work goes on while a person helps")
		}
	}},
	{"quick fix turns out bigger", "production", func(t *testing.T, a *agents) {
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			if d.StageRun.ItemKind == contracts.ItemKindTicket && d.StageRun.Stage == contracts.StageKeyBuild {
				cmd.Risks = &[]contracts.RiskKind{contracts.RiskKindMoney}
			}
		}
		first := a.quick(contracts.TicketPathQuickFix)
		a.work()
		if count(a, "review") != 0 {
			t.Fatal("work did not stop")
		}
		a.yes(contracts.DecisionKindIdea)
		ideas := testkit.List[contracts.Idea](t, a.store)
		if len(ideas) != 1 || *ideas[0].Path != contracts.IdeaPathClearChange {
			t.Fatalf("%+v", ideas)
		}
		wantState(t, a.ticketNow(first.Id).State, contracts.TicketStateCancelled)
		wantState(t, ideas[0].State, contracts.IdeaStateSplit)

		// On a no it goes on, and is not asked again.
		second := a.quick(contracts.TicketPathQuickFix)
		d := a.until(contracts.StageKeyBuild)
		for d.StageRun.ItemId != second.Id {
			d = a.take("mac", d.Job.Id)
		}
		a.handIn(d, a.result(d))
		a.sendBack(contracts.DecisionKindIdea, "Keep it small", "")
		a.work()
		wantState(t, a.ticketNow(second.Id).State, contracts.TicketStateInTest)
		if len(a.cards(contracts.DecisionKindIdea)) != 0 {
			t.Fatal("asked again")
		}
	}},
	{"app cannot be started", "production", func(t *testing.T, a *agents) {
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			reason := "it cannot start"
			if d.StageRun.Stage == contracts.StageKeyBuild {
				cmd.Checks = []contracts.CheckResult{{Check: "open it", Outcome: contracts.CheckOutcomeNotRun, Reason: &reason}}
			}
		}
		a.quick(contracts.TicketPathQuickFix)
		a.work()
		card := a.card(contracts.DecisionKindAccept)
		if card.NotReadyBecause == nil {
			t.Fatal("no reason on the card")
		}
		refused(t, a.send("POST", "/commands/decide", seen(card)), 400, contracts.ErrorCodeInvalid)
		a.answer(card, "yes")
	}},
	{"undo something that is merged", "production", func(t *testing.T, a *agents) {
		web := a.secondRepository("web")
		ticket := a.quick(contracts.TicketPathExact, a.repo.Id, web.Id)
		a.acceptAll()
		cmd := contracts.TakeBackCommand{CommandId: id(), TicketId: &ticket.Id}
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/take-back", cmd), 200)
		for _, repository := range []string{web.Id, a.repo.Id} {
			d := a.take("mac")
			if *d.Job.RepositoryId != repository || *d.Job.Copy != "Take back" {
				t.Fatalf("not in the opposite order: %+v", d.Job)
			}
			a.handIn(d, a.result(d))
		}
		if !mergedTicket(a.ticketNow(ticket.Id)) {
			t.Fatal("out of main before a person tried it")
		}
		a.yes(contracts.DecisionKindAccept)
		got := a.ticketNow(ticket.Id)
		if mergedTicket(got) || got.State != contracts.TicketStateInDev {
			t.Fatalf("%+v", got)
		}
		a.acceptAll()
		wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateReadyToRelease)
	}},
	{"role is empty", "production", func(t *testing.T, a *agents) {
		testkit.Person(t, a.store, "Dev", contracts.RoleDeveloper)
		a.started("Pay later")
		a.work()
		answer := want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", seen(a.card(contracts.DecisionKindWhat))), 200)
		if answer.Decision.State != contracts.DecisionStateDone || answer.Decision.Signatures[0].Role != contracts.RoleProduct {
			t.Fatalf("%+v", answer.Decision)
		}
	}},
	{"two people press at once", "production", func(t *testing.T, a *agents) {
		testkit.Person(t, a.store, "Pia", contracts.RoleProduct)
		a.started("Pay later")
		a.work()
		card := a.card(contracts.DecisionKindWhat)
		results := make(chan contracts.CommandAnswer, 2)
		for _, cmd := range []contracts.DecideCommand{seen(card), seen(card)} {
			go func() { results <- want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", cmd), 200) }()
		}
		one, two := <-results, <-results
		if one.Effect == two.Effect || len(one.Decision.Signatures) != 1 || len(two.Decision.Signatures) != 1 ||
			one.Decision.Signatures[0] != two.Decision.Signatures[0] {
			t.Fatalf("%+v %+v", one.Decision, two.Decision)
		}
	}},
	{"who may approve own work", "production", func(t *testing.T, a *agents) {
		testkit.Person(t, a.store, "Dev", contracts.RoleDeveloper)
		a.started("Pay later")
		a.work()
		card := a.card(contracts.DecisionKindWhat)
		var requirements contracts.Document
		for _, doc := range testkit.List[contracts.Document](t, a.store) {
			if doc.Type == contracts.DocumentTypeRequirements {
				requirements = doc
			}
		}
		cmd := contracts.ChangeDocumentCommand{CommandId: id(), DocumentId: requirements.Id, Revision: requirements.Revision, Content: "mine"}
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/change-document", cmd), 200)
		card = a.card(contracts.DecisionKindWhat)
		refused(t, a.send("POST", "/commands/decide", seen(card)), 400, contracts.ErrorCodeInvalid)
		a.answer(card, "yes")
		signed := testkit.Get[contracts.Decision](t, a.store, card.Id).Signatures[0]
		if signed.OwnWork == nil || !*signed.OwnWork || signed.Note == nil {
			t.Fatalf("%+v", signed)
		}
	}},
	{"person is away", "prototype", func(t *testing.T, a *agents) {
		// Prototype has two places.
		a.quick(contracts.TicketPathQuickFix)
		a.quick(contracts.TicketPathQuickFix)
		a.quick(contracts.TicketPathQuickFix)
		one := a.take("mac")
		two := a.take("mac", one.Job.Id)
		if r := a.send("POST", "/jobs/take", takeCommand("mac", one.Job.Id, two.Job.Id)); r.status != 204 {
			t.Fatal("more than the copies at once")
		}
		ask := contracts.AskCommand{CommandId: id(), JobId: one.Job.Id, Delivery: 1, Question: "Which?", Reason: "Two"}
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/ask", ask, "Job-Token", one.Token), 200)
		a.take("mac", one.Job.Id, two.Job.Id)
	}},
	{"a requirement has no ticket", "production", func(t *testing.T, a *agents) {
		a.screens = false
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			if cmd.Tickets != nil && d.Job.Attempt == 1 {
				cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1}, []string{}, a.repo.Id)}
			}
		}
		a.started("Pay later")
		a.work()
		a.yes(contracts.DecisionKindWhat)
		d := a.until(contracts.StageKeySlicing)
		a.handIn(d, a.result(d))
		again := a.take("mac")
		if again.StageRun.Attempt != 2 || !strings.Contains(again.Job.Failures[0].Happened, "Point 2") || len(a.tickets()) != 0 {
			t.Fatalf("%+v", again.Job.Failures)
		}
	}},
}
