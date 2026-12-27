package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func ptr[T any](v T) *T { return &v }

func blocks(text string) *[]contracts.Finding {
	return &[]contracts.Finding{{Text: text, Place: ptr("a.go:3"), HowToSee: ptr("Run it"), Blocks: true}}
}

// oneTicket is an idea that is split into one normal ticket.
func (a *agents) oneTicket() {
	before := a.change
	a.screens = false
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1, 2}, []string{}, a.repo.Id)}
		}
		if cmd.Tasks != nil {
			cmd.Tasks = &[]contracts.HandedTask{part("one", a.repo.Id, nil, "a.go")}
		}
		if before != nil {
			before(d, cmd)
		}
	}
	a.split()
}

func (a *agents) withoutTests() {
	a.repo.Commands.Test = nil
	testkit.Save(a.t, a.store, &a.repo)
}

func TestDoneIsWhatTheRunnerSaw(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	cmd := a.result(d)
	runs := cmd.TestRuns
	cmd.TestRuns = nil
	refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	cmd.TestRuns = runs
	cmd.Handover.Done = []string{"All is done and tested"}
	tested(d, &cmd, contracts.CheckOutcomeFailed)
	a.handIn(d, cmd)
	again := a.take("mac")
	back := again.Job.Failures
	if again.StageRun.Stage != contracts.StageKeyBuild || len(back) != 1 {
		t.Fatalf("%+v", again)
	}
	if f := back[0]; f.Check != "Tests" || f.Expected != "Every test passes." || f.Happened != "“pays in parts” failed" ||
		f.Log != "1 is not 2" || !slices.Equal(f.Tried, []string{"All is done and tested"}) {
		t.Fatalf("%+v", f)
	}
	// Tests that did not run prove nothing.
	cmd = a.result(again)
	(*cmd.TestRuns)[0].Outcome, (*cmd.TestRuns)[0].Reason = contracts.CheckOutcomeNotRun, ptr("No space")
	a.handIn(again, cmd)
	if third := a.take("mac"); third.StageRun.Stage != contracts.StageKeyBuild || third.Job.Failures[0].Happened != "No space" {
		t.Fatalf("%+v", third.Job.Failures)
	}
}

func TestOnlyTheWholeBuildIsJudged(t *testing.T) {
	a := newAgents(t, "production")
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1, 2}, []string{}, a.repo.Id)}
		}
		if cmd.Tasks != nil {
			cmd.Tasks = &[]contracts.HandedTask{part("one", a.repo.Id, nil, "a.go"), part("two", a.repo.Id, nil, "b.go")}
		}
	}
	a.screens = false
	a.split()
	one := a.until(contracts.StageKeyBuild)
	two := a.take("mac", one.Job.Id)
	cmd := a.result(one)
	// The tests of the second part cannot pass yet.
	tested(one, &cmd, contracts.CheckOutcomeFailed)
	a.handIn(one, cmd)
	a.handIn(two, a.result(two))
	if next := a.take("mac"); next.StageRun.Stage != contracts.StageKeyReview && next.StageRun.Stage != contracts.StageKeyTesting {
		t.Fatalf("%+v", next.StageRun)
	}
}

func TestTheSameErrorThreeTimes(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	for i := range 3 {
		d := a.take("mac")
		m := a.material(d)
		if fresh := m.NewStart != nil && *m.NewStart; fresh != (i == 2) {
			t.Fatalf("try %d: new start %v", i+1, fresh)
		}
		cmd := a.result(d)
		tested(d, &cmd, contracts.CheckOutcomeFailed)
		a.handIn(d, cmd)
	}
	card := a.card(contracts.DecisionKindStuck)
	var offers []string
	for _, o := range *card.Options {
		offers = append(offers, o.Text)
	}
	if !slices.Equal(offers, []string{"Try again", "Make it simpler", "Skip it", "Get help"}) || !strings.Contains(card.Question, "same error") {
		t.Fatalf("%+v", card)
	}
	if _, more := a.one(); more {
		t.Fatal("went on without a person")
	}
	a.answer(card, "try_again")
	d := a.take("mac")
	if d.Job.Failures[0].Log == "" || d.StageRun.ItemId != ticket.Id {
		t.Fatalf("%+v", d.Job.Failures)
	}
}

func TestATaskThatNeverPasses(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyReview {
			cmd.Findings = blocks("Wrong in a new way " + id())
		}
	}
	a.work()
	if count(a, "build") != 4 || len(*a.card(contracts.DecisionKindStuck).Options) != 4 {
		t.Fatal(stages(a))
	}
	a.answer(a.card(contracts.DecisionKindStuck), "try_again")
	a.change = nil
	a.work()
	a.card(contracts.DecisionKindAccept)
}

func TestNewTestsOfTheBuilder(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	if m := a.material(d); m.NeedsTest == nil || !*m.NeedsTest || m.WrittenTests != nil {
		t.Fatalf("%+v", m)
	}
	cmd := a.result(d)
	cmd.NoTest = ptr("Only a word changes.")
	a.handIn(d, cmd)
	review := a.take("mac")
	if m := a.material(review); m.NoTest == nil || *m.NoTest != "Only a word changes." {
		t.Fatalf("%+v", m.NoTest)
	}
	cmd = a.result(review)
	refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", review.Token), 400, contracts.ErrorCodeInvalid)
	cmd.NoTestConfirmed = ptr(false)
	a.handIn(review, cmd)
	d = a.take("mac")
	if d.StageRun.Stage != contracts.StageKeyBuild || d.Job.Failures[0].Check != "New tests" {
		t.Fatalf("%+v", d.Job)
	}
	a.handIn(d, a.result(d))
	a.work()
	if facts := a.card(contracts.DecisionKindAccept).Facts; !slices.Equal(facts, []string{"All tests passed on this code."}) {
		t.Fatal(facts)
	}
}

func TestTheTestsOfTheTester(t *testing.T) {
	a := newAgents(t, "production")
	a.oneTicket()
	tests := a.until(contracts.StageKeyTests)
	start := startOf(tests.Job, a.repo.Id)
	cmd := a.result(tests)
	first := *cmd.Commit
	// They have to fail before the code is there.
	tested(tests, &cmd, contracts.CheckOutcomeFailed)
	a.handIn(tests, cmd)
	tests = a.take("mac")
	if tests.StageRun.Stage != contracts.StageKeyTests || len(tests.Job.Failures) != 1 {
		t.Fatalf("%+v", tests.Job)
	}
	cmd = a.result(tests)
	a.handIn(tests, cmd)
	d := a.take("mac")
	m := a.material(d)
	want := []contracts.WrittenTests{
		{RepositoryId: a.repo.Id, Start: start, Commit: first}, {RepositoryId: a.repo.Id, Start: first, Commit: *cmd.Commit},
	}
	if d.StageRun.Stage != contracts.StageKeyBuild || m.NeedsTest != nil || m.WrittenTests == nil || !slices.Equal(*m.WrittenTests, want) {
		t.Fatalf("%+v", m.WrittenTests)
	}
}

// contested leads to a review where one more looks at a point that the builder
// contests.
func contested(t *testing.T) (*agents, contracts.Ticket, []contracts.JobDelivery) {
	t.Helper()
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	a.one()
	d := a.take("mac")
	cmd := a.result(d)
	cmd.Findings = blocks("It can be empty")
	a.handIn(d, cmd)
	build := a.take("mac")
	cmd = a.result(build)
	cmd.Contested = &[]contracts.Contested{{Number: 1, Reason: "It was checked before"}}
	a.handIn(build, cmd)
	first := a.take("mac")
	reviews := []contracts.JobDelivery{first, a.take("mac", first.Job.Id)}
	if a.material(reviews[0]).Contested != nil {
		slices.Reverse(reviews)
	}
	usual, alone := a.material(reviews[0]), a.material(reviews[1])
	if usual.Contested != nil || usual.Reviewed == nil || alone.Contested == nil || len(reviews[1].Job.Failures) != 0 ||
		!strings.Contains(alone.Contested.Point, "It can be empty") || alone.Contested.Reason != "It was checked before" {
		t.Fatalf("%+v\n%+v", usual.Contested, alone.Contested)
	}
	if len(reviews[0].Job.Failures) != 1 || !strings.Contains(reviews[0].Job.Failures[0].Happened, "It can be empty") {
		t.Fatalf("the old finding is not named: %+v", reviews[0].Job.Failures)
	}
	return a, ticket, reviews
}

func TestAContestedPointThatIsRight(t *testing.T) {
	a, _, reviews := contested(t)
	// The usual reviewer sees it again. That does not count beside the other one.
	cmd := a.result(reviews[0])
	cmd.Findings = blocks("It can be empty")
	a.handIn(reviews[0], cmd)
	cmd = a.result(reviews[1])
	cmd.Findings = blocks("The check is only in the page")
	a.handIn(reviews[1], cmd)
	d := a.take("mac")
	if d.StageRun.Stage != contracts.StageKeyBuild || len(d.Job.Failures) != 1 || d.Job.Failures[0].Final == nil ||
		!strings.Contains(d.Job.Failures[0].Log, "only in the page") {
		t.Fatalf("%+v", d.Job.Failures)
	}
	cmd = a.result(d)
	cmd.Contested = &[]contracts.Contested{{Number: 1, Reason: "Still wrong"}}
	refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	cmd.Contested = nil
	a.handIn(d, cmd)
	// Found once more, it stays decided. The third time a person is asked.
	review := a.take("mac")
	cmd = a.result(review)
	cmd.Findings = blocks("It can be empty")
	a.handIn(review, cmd)
	if a.openKinds() != "stuck" {
		t.Fatal(a.openKinds())
	}
	a.answer(a.card(contracts.DecisionKindStuck), "try_again")
	if d = a.take("mac"); d.StageRun.Stage != contracts.StageKeyBuild || d.Job.Failures[0].Final == nil {
		t.Fatalf("%+v", d.Job.Failures)
	}
}

func TestTwoWhoDisagree(t *testing.T) {
	a, ticket, reviews := contested(t)
	a.handIn(reviews[0], a.result(reviews[0]))
	cmd := a.result(reviews[1])
	cmd.Handover.Done = []string{"The page before it does not let it through"}
	a.handIn(reviews[1], cmd)
	card := a.card(contracts.DecisionKindConflict)
	if len(card.Facts) != 3 || !strings.Contains(card.Facts[0], "It can be empty") ||
		card.Facts[1] != "The builder: It was checked before" ||
		card.Facts[2] != "The second reviewer: The page before it does not let it through" || len(card.MayDecide) == 0 {
		t.Fatalf("%+v", card)
	}
	if _, more := a.one(); more {
		t.Fatal("went on without a person")
	}
	a.answer(card, "leave")
	a.sendBack(contracts.DecisionKindAccept, "Another word", "")
	a.one()
	review := a.take("mac")
	if m := a.material(review); m.Settled == nil || (*m.Settled)[0] != card.Facts[0] {
		t.Fatalf("%+v", m.Settled)
	}
	cmd = a.result(review)
	cmd.Findings = blocks("It can be empty")
	a.handIn(review, cmd)
	// It was left as it is, so it does not come back.
	a.card(contracts.DecisionKindAccept)
	if count(a, "review") != 4 || len(a.cards(contracts.DecisionKindConflict)) != 0 {
		t.Fatal(stages(a))
	}
	wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateInTest)
}

func TestAPersonWantsItRepaired(t *testing.T) {
	a, _, reviews := contested(t)
	a.handIn(reviews[1], a.result(reviews[1]))
	a.handIn(reviews[0], a.result(reviews[0]))
	a.answer(a.card(contracts.DecisionKindConflict), "repair")
	d := a.take("mac")
	if d.StageRun.Stage != contracts.StageKeyBuild || d.Job.Failures[0].Final == nil || !strings.Contains(d.Job.Failures[0].Happened, "It can be empty") {
		t.Fatalf("%+v", d.Job)
	}
}

func TestOnlyFindingsCanBeContested(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	cmd := a.result(d)
	tested(d, &cmd, contracts.CheckOutcomeFailed)
	a.handIn(d, cmd)
	d = a.take("mac")
	cmd = a.result(d)
	cmd.Contested = &[]contracts.Contested{{Number: 1, Reason: "The test is wrong"}}
	refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
}

func TestNewCodeVoidsAReview(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	a.work()
	card := a.card(contracts.DecisionKindAccept)
	// Somebody changed the code by hand after the review.
	now := a.ticketNow(ticket.Id)
	now.Repositories[0].Commit = ptr("by-hand")
	testkit.Save(t, a.store, &now)
	a.answer(card, "yes")
	d := a.take("mac")
	if d.StageRun.Stage != contracts.StageKeyReview {
		t.Fatalf("%+v", d.StageRun)
	}
	if m := a.material(d); m.Reviewed == nil || (*m.Reviewed)[0].Commit == "by-hand" {
		t.Fatalf("%+v", m.Reviewed)
	}
	a.handIn(d, a.result(d))
	if again := a.card(contracts.DecisionKindAccept); again.Commits[0].Commit != "by-hand" {
		t.Fatalf("%+v", again.Commits)
	}
	if count(a, "release") != 0 {
		t.Fatal(stages(a))
	}
}

// unseen lets every builder say that nothing can be seen, and every reviewer agree
// or not.
func (a *agents) unseen(agree bool) {
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		switch d.StageRun.Stage {
		case contracts.StageKeyBuild:
			cmd.LooksTheSame = ptr("A clean-up")
		case contracts.StageKeyReview:
			cmd.LooksTheSameConfirmed = &agree
		}
	}
}

// Whatever a strategy says, what can be seen gets into main only after a person
// looked at it.
func TestWhatCanBeSeenWaitsForAPerson(t *testing.T) {
	const doubt = "The builder says that nothing can be seen. The review does not confirm it."
	for name, prepare := range map[string]func(a *agents){
		"seen":          func(a *agents) {},
		"not confirmed": func(a *agents) { a.unseen(false) },
	} {
		t.Run(name, func(t *testing.T) {
			a := newAgents(t, "mvp")
			a.screens = false
			prepare(a)
			a.split()
			a.work()
			card := a.card(contracts.DecisionKindAccept)
			if count(a, "release") != 0 || slices.Contains(card.Facts, doubt) != (name == "not confirmed") {
				t.Fatal(stages(a), card.Facts)
			}
		})
	}
	a := newAgents(t, "mvp")
	a.screens = false
	a.unseen(true)
	a.split()
	review := a.until(contracts.StageKeyReview)
	if m := a.material(review); m.LooksTheSame == nil || *m.LooksTheSame != "A clean-up" {
		t.Fatalf("%+v", m.LooksTheSame)
	}
	cmd := a.result(review)
	cmd.LooksTheSameConfirmed = nil
	refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", review.Token), 400, contracts.ErrorCodeInvalid)
	a.handIn(review, a.result(review))
	a.work()
	// It goes on by itself until the last ticket, as this strategy says.
	if count(a, "release") != 1 {
		t.Fatal(stages(a))
	}
}

func TestWithoutTestCommandsAPersonTries(t *testing.T) {
	for _, strategy := range []string{"mvp", "production"} {
		t.Run(strategy, func(t *testing.T) {
			a := newAgents(t, strategy)
			a.withoutTests()
			// Two tickets, and only the last one is tried when the idea says so.
			a.screens = false
			idea := a.split()
			stored := a.ideaNow(idea.Id)
			stored.Tries = ptr(contracts.TriesChoice("last"))
			testkit.Save(t, a.store, &stored)
			a.work()
			card := a.card(contracts.DecisionKindAccept)
			if count(a, "release") != 0 || !slices.Contains(card.Facts, "This app has no tests. Only your try shows that it works.") {
				t.Fatal(stages(a), card.Facts)
			}
			a.answer(card, "yes")
			a.work()
			if count(a, "release") != 1 {
				t.Fatal(stages(a))
			}
		})
	}
	// The same idea with tests goes on by itself until the last ticket.
	a := newAgents(t, "mvp")
	a.screens = false
	a.unseen(true)
	a.split()
	a.work()
	if count(a, "release") != 1 {
		t.Fatal(stages(a))
	}
}

func TestMessagesToAnAgent(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	jobs := testkit.List[contracts.Job](t, a.store)
	path := "/jobs/" + jobs[0].Id + "/messages"
	message := contracts.NewJobMessage{Text: " Use the shared button "}
	refused(t, a.send("POST", path, message), 409, contracts.ErrorCodeWrongStep)
	d := a.take("mac")
	refused(t, a.send("POST", path, contracts.NewJobMessage{Text: "  "}), 400, contracts.ErrorCodeInvalid)
	refused(t, a.send("POST", "/jobs/missing/messages", message), 404, contracts.ErrorCodeNotFound)
	job := want[contracts.Job](t, a.send("POST", path, message), 200)
	if one := (*job.Messages)[0]; one.Text != "Use the shared button" || one.ReadAt != nil || one.PersonId == "" {
		t.Fatalf("%+v", one)
	}
	renew := func(read *int) contracts.Job {
		body := contracts.RenewJob{Delivery: d.Job.Delivery, Versions: versions, Read: read}
		return want[contracts.JobKept](t, a.send("POST", "/jobs/"+d.Job.Id+"/renew", body, "Job-Token", d.Token), 200).Job
	}
	if job = renew(nil); len(*job.Messages) != 1 || (*job.Messages)[0].ReadAt != nil {
		t.Fatalf("%+v", job.Messages)
	}
	if job = renew(ptr(5)); (*job.Messages)[0].ReadAt == nil {
		t.Fatal("not marked as read")
	}
	events := a.latest()
	if renew(ptr(1)); a.latest() != events {
		t.Fatal("read twice")
	}
	pause := contracts.PauseCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/pause", pause), 200)
	refused(t, a.send("POST", path, message), 409, contracts.ErrorCodeWrongStep)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/continue",
		contracts.ContinueCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}), 200)
	a.handIn(d, a.result(d))
	refused(t, a.send("POST", path, message), 409, contracts.ErrorCodeWrongStep)
}

var proofSituations = []struct {
	name     string
	strategy string
	run      func(t *testing.T, a *agents)
}{
	{"text or colour cannot be tested", "production", func(t *testing.T, a *agents) {
		a.quick(contracts.TicketPathQuickFix)
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			switch d.StageRun.Stage {
			case contracts.StageKeyBuild:
				cmd.NoTest = ptr("Only a colour changes.")
			case contracts.StageKeyReview:
				cmd.NoTestConfirmed = ptr(true)
			}
		}
		a.work()
		if facts := a.card(contracts.DecisionKindAccept).Facts; !slices.Contains(facts, "No new test: Only a colour changes.") {
			t.Fatal(facts)
		}
	}},
	{"clean-up, nothing to see", "production", func(t *testing.T, a *agents) {
		a.quick(contracts.TicketPathQuickFix)
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			switch d.StageRun.Stage {
			case contracts.StageKeyBuild:
				cmd.LooksTheSame = ptr("The list opens in 80 ms. Before it took 900 ms.")
			case contracts.StageKeyReview:
				cmd.LooksTheSameConfirmed = ptr(true)
			}
		}
		a.work()
		card := a.card(contracts.DecisionKindAccept)
		if card.Reason != "Everything should look the same as before." ||
			!slices.Equal(card.Facts, []string{"The list opens in 80 ms. Before it took 900 ms.", "All tests passed on this code."}) {
			t.Fatalf("%+v", card)
		}
	}},
	{"repository without tests", "mvp", func(t *testing.T, a *agents) {
		a.withoutTests()
		ticket := a.quick(contracts.TicketPathQuickFix)
		d := a.take("mac")
		if m := a.material(d); m.NeedsTest != nil {
			t.Fatal("asks for a test that nobody can run")
		}
		cmd := a.result(d)
		cmd.TestRuns = nil
		a.handIn(d, cmd)
		a.work()
		wantState(t, a.ticketNow(ticket.Id).State, contracts.TicketStateInTest)
		a.card(contracts.DecisionKindAccept)
	}},
	{"test fails only sometimes", "production", func(t *testing.T, a *agents) {
		first := a.quick(contracts.TicketPathQuickFix)
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			if cmd.TestRuns != nil && d.StageRun.ItemId == first.Id {
				(*cmd.TestRuns)[0].Unreliable = []string{"sends a letter"}
			}
		}
		a.work()
		// It does not block, and the ticket waits for a person to start it.
		a.sendBack(contracts.DecisionKindAccept, "Once more", "")
		a.work()
		a.card(contracts.DecisionKindAccept)
		var proposed []contracts.Ticket
		for _, one := range a.tickets() {
			if one.Title == "Unreliable test: sends a letter" {
				proposed = append(proposed, one)
			}
		}
		if len(proposed) != 1 || len(a.stageRuns(contracts.ItemKindTicket, proposed[0].Id)) != 0 {
			t.Fatalf("%+v", proposed)
		}
		wantState(t, proposed[0].State, contracts.TicketStateReadyForPlan)
		a.begin(contracts.ItemKindTicket, proposed[0].Id)
		if d := a.take("mac"); d.StageRun.ItemId != proposed[0].Id {
			t.Fatalf("%+v", d.StageRun)
		}
	}},
	{"reviewers disagree", "production", func(t *testing.T, a *agents) {
		a.quick(contracts.TicketPathQuickFix)
		found := false
		a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
			switch {
			case d.StageRun.Stage == contracts.StageKeyReview && !found:
				cmd.Findings, found = blocks("It can be empty"), true
			case d.StageRun.Stage == contracts.StageKeyBuild && len(d.Job.Failures) > 0:
				cmd.Contested = &[]contracts.Contested{{Number: 1, Reason: "It cannot"}}
			}
		}
		a.work()
		a.answer(a.card(contracts.DecisionKindConflict), "leave")
		a.work()
		a.card(contracts.DecisionKindAccept)
		if got := stages(a); got != "build review build review review:One point: 1" {
			t.Fatal(got)
		}
	}},
}

func TestProofSituations(t *testing.T) {
	for _, s := range proofSituations {
		t.Run(s.name, func(t *testing.T) { s.run(t, newAgents(t, s.strategy)) })
	}
}
