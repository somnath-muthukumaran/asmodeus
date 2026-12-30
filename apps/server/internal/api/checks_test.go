package api

import (
	"bytes"
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) checks(ticket string) contracts.TicketChecks {
	e.t.Helper()
	return want[contracts.TicketChecks](e.t, e.send("GET", "/tickets/"+ticket+"/checks", nil), 200)
}

// states of the checks, such as "AC1 passed, AC2 written".
func (e *env) checkStates(ticket string) string {
	e.t.Helper()
	var all []string
	for _, c := range e.checks(ticket).Checks {
		all = append(all, c.Check.Number+" "+string(c.Check.State))
	}
	return strings.Join(all, ", ")
}

func (e *env) runChecks(ticket string) contracts.RunChecksCommand {
	e.t.Helper()
	return contracts.RunChecksCommand{CommandId: id(), TicketId: ticket, Commits: e.checks(ticket).Commits}
}

// builtFix is a quick fix that is built with a test, reviewed, and waits for a yes.
func builtFix(t *testing.T) (*agents, string) {
	t.Helper()
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix)
	d := a.until(contracts.StageKeyBuild)
	cmd := a.result(d)
	cmd.NewTests = &[]contracts.NewTest{{File: "src/pay.test.ts", FailsWith: "expected 2"}}
	log := "2 passed. token=ghp_0123456789abcdefghijklmnopqrstuvwxyz"
	(*cmd.TestRuns)[0].Log = &log
	a.handIn(d, cmd)
	a.work()
	return a, ticket.Id
}

func TestTheCheckOfAFix(t *testing.T) {
	a := newAgents(t, "production")
	waiting := a.ticket("")
	if got := a.checks(waiting.Id); len(got.Checks) != 0 || got.MayRunAgain || got.MayCheckByHand || got.WhyNotAgain == nil || got.WhyNotByHand == nil {
		t.Fatalf("%+v", got)
	}

	a, ticket := builtFix(t)
	got := a.checks(ticket)
	if len(got.Checks) != 1 || !got.MayRunAgain || !got.MayCheckByHand || got.Running || len(got.Commits) != 1 || len(got.ByHandRoles) == 0 {
		t.Fatalf("%+v", got)
	}
	one := got.Checks[0]
	if one.Check.Text != "Open an invoice" || one.Check.Number != "AC1" || one.Check.State != contracts.CheckStatePassed || one.Check.Point != nil ||
		one.From == nil || one.From.Type != contracts.DocumentTypeNote || one.From.ItemId != ticket ||
		!slices.Equal(one.Tests, []string{"src/pay.test.ts"}) || one.WhyNoTest != nil {
		t.Fatalf("%+v", one)
	}
	if len(one.Proof) != 1 || one.Proof[0].From != contracts.CheckProofFromTests || one.Proof[0].JobId == nil ||
		!strings.HasPrefix(*one.Proof[0].Log, "2 passed.") || strings.Contains(*one.Proof[0].Log, "ghp_0123") {
		t.Fatalf("%+v", one.Proof)
	}
	if card := a.card(contracts.DecisionKindAccept); card.NotReadyBecause != nil {
		t.Fatal(*card.NotReadyBecause)
	}
	a.restart()
	if states := a.checkStates(ticket); states != "AC1 passed" {
		t.Fatal(states)
	}
}

func TestNewCodeTakesTheProofBack(t *testing.T) {
	a, ticket := builtFix(t)
	before := a.checks(ticket)
	a.sendBack(contracts.DecisionKindAccept, "The button is too small", "")
	d := a.until(contracts.StageKeyBuild)
	cmd := a.result(d)
	reason := "The computer has no browser"
	(*cmd.TestRuns)[0].Outcome, (*cmd.TestRuns)[0].Reason = contracts.CheckOutcomeNotRun, &reason
	a.repo.Commands.Test = nil
	testkit.Save(t, a.store, &a.repo)
	a.handIn(d, cmd)
	if states := a.checkStates(ticket); states != "AC1 written, AC2 written" && states != "AC1 written, AC2 not_written" {
		t.Fatal(states)
	}
	a.work()
	if card := a.card(contracts.DecisionKindAccept); card.NotReadyBecause == nil || !strings.Contains(*card.NotReadyBecause, "1 of 2 checks has no proof: AC1") {
		t.Fatalf("%+v", card.NotReadyBecause)
	}
	// Nobody checks code by hand that they have not seen.
	old := contracts.CheckByHandCommand{CommandId: id(), CheckId: before.Checks[0].Check.Id, Note: "It works", Commits: before.Commits}
	refused(t, a.send("POST", "/commands/check-by-hand", old), 409, contracts.ErrorCodeOutOfDate)
}

func TestACheckByHand(t *testing.T) {
	a := newAgents(t, "production")
	a.withoutTests()
	ticket := a.quick(contracts.TicketPathQuickFix).Id
	a.work()
	card := a.card(contracts.DecisionKindAccept)
	if card.NotReadyBecause == nil {
		t.Fatal("a yes without proof needs no reason")
	}
	cmd := seen(card)
	refused(t, a.send("POST", "/commands/decide", cmd), 400, contracts.ErrorCodeInvalid)

	got := a.checks(ticket)
	if got.MayRunAgain || got.WhyNotAgain == nil || got.Checks[0].WhyNoTest == nil {
		t.Fatalf("%+v", got)
	}
	refused(t, a.send("POST", "/commands/run-checks", a.runChecks(ticket)), 409, contracts.ErrorCodeWrongStep)
	byHand := contracts.CheckByHandCommand{CommandId: id(), CheckId: got.Checks[0].Check.Id, Note: "  ", Commits: got.Commits}
	refused(t, a.send("POST", "/commands/check-by-hand", byHand), 400, contracts.ErrorCodeInvalid)
	byHand.CommandId, byHand.Note = id(), "I opened an invoice"
	a.twice("/commands/check-by-hand", byHand)

	one := a.checks(ticket).Checks[0]
	if one.Check.State != contracts.CheckStatePassedByHand || len(one.Proof) != 1 || one.Proof[0].From != contracts.CheckProofFromPerson ||
		*one.Proof[0].Note != "I opened an invoice" || *one.Proof[0].PersonId != a.me.Id {
		t.Fatalf("%+v", one)
	}
	if card = a.card(contracts.DecisionKindAccept); card.NotReadyBecause != nil {
		t.Fatal(*card.NotReadyBecause)
	}

	back := contracts.TakeBackCommand{CommandId: id(), CheckId: &one.Check.Id}
	a.twice("/commands/take-back", back)
	if states := a.checkStates(ticket); states != "AC1 written" {
		t.Fatal(states)
	}
	if card = a.card(contracts.DecisionKindAccept); card.NotReadyBecause == nil {
		t.Fatal("the proof is gone")
	}
	back = contracts.TakeBackCommand{CommandId: id(), CheckId: &one.Check.Id, TicketId: &ticket}
	refused(t, a.send("POST", "/commands/take-back", back), 400, contracts.ErrorCodeInvalid)
}

func TestTheTestsRunAgain(t *testing.T) {
	a, ticket := builtFix(t)
	accept := a.card(contracts.DecisionKindAccept)
	stale := contracts.RunChecksCommand{CommandId: id(), TicketId: ticket, Commits: []contracts.RepositoryCommit{{RepositoryId: a.repo.Id, Commit: "old"}}}
	refused(t, a.send("POST", "/commands/run-checks", stale), 409, contracts.ErrorCodeOutOfDate)
	cmd := a.runChecks(ticket)
	a.twice("/commands/run-checks", cmd)
	cmd.CommandId = id()
	if again := want[contracts.CommandAnswer](t, a.send("POST", "/commands/run-checks", cmd), 200); again.Effect != contracts.EffectNothing {
		t.Fatalf("%+v", again)
	}
	if got := a.checks(ticket); !got.Running || got.MayRunAgain {
		t.Fatalf("%+v", got)
	}
	// Nobody says yes while they run.
	if cards := a.cards(contracts.DecisionKindAccept); len(cards) != 0 {
		t.Fatalf("%+v", cards)
	}
	refused(t, a.send("POST", "/commands/decide", seen(accept)), 409, contracts.ErrorCodeOutOfDate)

	d := a.take("mac")
	if d.Job.TestsOnly == nil || !*d.Job.TestsOnly || len(d.Job.Failures) != 0 ||
		!slices.Contains(d.Job.StartCommits, a.checks(ticket).Commits[0]) {
		t.Fatalf("%+v", d.Job)
	}
	// It needs no tool, and has no text for an agent.
	material := want[contracts.JobMaterial](t, a.send("POST", "/jobs/"+d.Job.Id+"/material", contracts.ToolsHere{Tools: []contracts.ToolHere{}}, "Job-Token", d.Token), 200)
	if material.Waits != nil || material.Instructions != "" || material.TestsOnly == nil || len(material.Checks) != 1 {
		t.Fatalf("%+v", material)
	}
	takeOver := contracts.TakeOverCommand{CommandId: id(), JobId: d.Job.Id, Where: "folder"}
	refused(t, a.send("POST", "/commands/take-over", takeOver), 409, contracts.ErrorCodeWrongStep)

	result := func(outcome contracts.CheckOutcome) contracts.HandInCommand {
		in := handInCommand(d)
		in.Documents, in.Commit = []contracts.HandedDocument{}, &a.checks(ticket).Commits[0].Commit
		run := contracts.TestRun{RepositoryId: a.repo.Id, Commit: *in.Commit, Outcome: outcome, Known: []string{}, Unreliable: []string{}}
		if outcome == contracts.CheckOutcomeFailed {
			run.Failure = &contracts.Failure{Check: "Tests", Expected: "Every test passes.", Happened: "These tests fail: pays in parts.", Log: "src/pay.test.ts", Tried: []string{}}
		}
		in.TestRuns = &[]contracts.TestRun{run}
		return in
	}
	nothing := result(contracts.CheckOutcomePassed)
	nothing.TestRuns = nil
	refused(t, a.send("POST", "/commands/hand-in", nothing, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	a.handIn(d, result(contracts.CheckOutcomePassed))
	if states := a.checkStates(ticket); states != "AC1 passed" || a.checks(ticket).Running {
		t.Fatal(states)
	}
	a.card(contracts.DecisionKindAccept)

	// One that fails goes back to the build with what failed.
	a.twice("/commands/run-checks", a.runChecks(ticket))
	d = a.take("mac")
	a.handIn(d, result(contracts.CheckOutcomeFailed))
	if states := a.checkStates(ticket); states != "AC1 failing" {
		t.Fatal(states)
	}
	if d = a.take("mac"); d.StageRun.Stage != contracts.StageKeyBuild || len(d.Job.Failures) != 1 || d.Job.TestsOnly != nil {
		t.Fatalf("%+v", d)
	}
	refused(t, a.send("POST", "/commands/run-checks", a.runChecks(ticket)), 409, contracts.ErrorCodeWrongStep)
}

func TestTheChecksOfRequirements(t *testing.T) {
	a := newAgents(t, "production")
	a.oneTicket()
	d := a.until(contracts.StageKeyTests)
	ticket := d.StageRun.ItemId
	if states := a.checkStates(ticket); states != "AC1 not_written, AC2 not_written" {
		t.Fatal(states)
	}
	material := want[contracts.JobMaterial](t, a.send("POST", "/jobs/"+d.Job.Id+"/material", contracts.ToolsHere{Tools: []contracts.ToolHere{}}, "Job-Token", d.Token), 200)
	if len(material.Checks) != 2 || material.Checks[1].Text != "See what is left" || *material.Checks[1].Point != 2 {
		t.Fatalf("%+v", material.Checks)
	}
	cmd := a.result(d)
	first := "AC1"
	cmd.NewTests = &[]contracts.NewTest{{File: "a_test.go", FailsWith: "1 is not 2", Check: &first}}
	a.handIn(d, cmd)
	if states := a.checkStates(ticket); states != "AC1 written, AC2 not_written" {
		t.Fatal(states)
	}
	d = a.until(contracts.StageKeyTesting)
	if states := a.checkStates(ticket); states != "AC1 passed, AC2 not_written" {
		t.Fatal(states)
	}
	cmd = a.result(d)
	cmd.Checks = []contracts.CheckResult{{Check: "AC2", Outcome: contracts.CheckOutcomePassed}}
	a.handIn(d, cmd)
	a.work()
	if states := a.checkStates(ticket); states != "AC1 passed, AC2 passed" {
		t.Fatal(states)
	}
	if proof := a.checks(ticket).Checks[1].Proof; len(proof) != 1 || proof[0].From != contracts.CheckProofFromAgent {
		t.Fatalf("%+v", proof)
	}
}

func TestPicturesOfTests(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.quick(contracts.TicketPathQuickFix).Id
	d := a.until(contracts.StageKeyBuild)
	png := append([]byte("\x89PNG\x0D\x0A\x1A\x0A"), bytes.Repeat([]byte{1}, 100)...)
	send := func(name string, body []byte, token string) response {
		return a.send("POST", "/jobs/"+d.Job.Id+"/pictures?delivery=1&name="+name, string(body),
			"Job-Token", token, "Content-Type", "application/octet-stream")
	}
	kept := want[contracts.TestPicture](t, send("shots%2Fpay.png", png, d.Token), 200)
	if again := want[contracts.TestPicture](t, send("shots%2Fpay.png", png, d.Token), 200); again != kept || kept.Name != "shots/pay.png" {
		t.Fatalf("%+v %+v", kept, again)
	}
	refused(t, send("a.png", []byte("<html><script>alert(1)</script>"), d.Token), 400, contracts.ErrorCodeInvalid)
	refused(t, send("a.png", append(slices.Clone(png), make([]byte, 5<<20)...), d.Token), 400, contracts.ErrorCodeInvalid)
	if r := send("a.png", png, "wrong"); r.status == 200 {
		t.Fatal("kept without the token")
	}
	for i := range 25 {
		r := send("n"+string(rune('a'+i))+".png", png, d.Token)
		if (r.status == 200) != (i < 19) {
			t.Fatal(i, r.status)
		}
	}
	cmd := a.result(d)
	cmd.NewTests = &[]contracts.NewTest{{File: "src/pay.test.ts", FailsWith: "expected 2"}}
	(*cmd.TestRuns)[0].Pictures = &[]contracts.TestPicture{kept, {Id: "other.1", Name: "made up"}}
	a.handIn(d, cmd)
	proof := a.checks(ticket).Checks[0].Proof
	if len(proof) != 1 || !slices.Equal(proof[0].Pictures, []contracts.TestPicture{kept}) {
		t.Fatalf("%+v", proof)
	}
	got := a.send("GET", "/tickets/"+ticket+"/checks/pictures/"+kept.Id, nil)
	if got.status != 200 || !bytes.Equal(got.body, png) {
		t.Fatal(got.status)
	}
	other := a.ticket("")
	refused(t, a.send("GET", "/tickets/"+other.Id+"/checks/pictures/"+kept.Id, nil), 404, contracts.ErrorCodeNotFound)
	refused(t, a.send("GET", "/tickets/"+ticket+"/checks/pictures/none", nil), 404, contracts.ErrorCodeNotFound)
}

// The owner of the ticket and the roles that decide Try and accept check by hand.
func TestWhoChecksByHand(t *testing.T) {
	e := newTeam(t)
	ticket := e.ticketOf("product")
	commit := "c1"
	ticket.Repositories = []contracts.TicketRepository{{RepositoryId: e.repo.Id, Commit: &commit}}
	testkit.Save(t, e.store, &ticket)
	check := contracts.Check{Number: "AC1", TicketId: ticket.Id, Text: "It opens", State: contracts.CheckStateNotWritten}
	testkit.Save(t, e.store, &check)
	app := testkit.Get[contracts.App](t, e.store, e.app.Id)
	app.DecisionRules = &map[string]contracts.RoleRule{"accept": {Roles: []contracts.Role{contracts.RoleQa}, Rule: "one is enough"}}
	testkit.Save(t, e.store, &app)
	for _, role := range sevenRoles {
		may := role == contracts.RoleOwner || role == contracts.RoleProduct || role == contracts.RoleQa
		cmd := contracts.CheckByHandCommand{
			CommandId: id(), CheckId: check.Id, Note: "I opened it", Commits: []contracts.RepositoryCommit{{RepositoryId: e.repo.Id, Commit: commit}},
		}
		got := e.as(role, "POST", "/commands/check-by-hand", cmd)
		if (got.status == 200) != may || !may && got.status != 403 {
			t.Errorf("%s: %d %s", role, got.status, got.body)
		}
		back := e.as(role, "POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), CheckId: &check.Id})
		if (back.status == 200) != may || !may && back.status != 403 {
			t.Errorf("%s takes back: %d %s", role, back.status, back.body)
		}
	}
}
