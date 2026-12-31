package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (a *agents) command(path string, body any) contracts.CommandAnswer {
	a.t.Helper()
	return want[contracts.CommandAnswer](a.t, a.send("POST", "/commands/"+path, body), 200)
}

// builtWithCode is a quick fix that waits for a person, with lines that were saved.
func builtWithCode(t *testing.T, change func(d contracts.JobDelivery, cmd *contracts.HandInCommand)) (*agents, string) {
	t.Helper()
	a := newAgents(t, "production")
	a.change = change
	ticket := a.quick(contracts.TicketPathQuickFix).Id
	d := a.until(contracts.StageKeyBuild)
	cmd := a.result(d)
	a.saved(d, *cmd.Commit, file("src/pay.ts", "@@ -1 +1,2 @@\n one\n+two\n"),
		file("package.json", "@@ -4,3 +4,4 @@\n   \"dependencies\": {\n-    \"react\": \"^18.0.0\"\n+    \"react\": \"^19.0.0\",\n+    \"left-pad\": \"^1.3.0\"\n   }\n"))
	a.handIn(d, cmd)
	a.work()
	a.card(contracts.DecisionKindAccept)
	return a, ticket
}

func withFindings(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
	if d.StageRun.Stage == contracts.StageKeyReview {
		cmd.Findings = &[]contracts.Finding{{Text: "The name is unclear", Place: ptr("src/pay.ts:2")}, {Text: "A comment is missing"}}
	}
}

func TestFindingsAreGivenOrDismissed(t *testing.T) {
	a, ticket := builtWithCode(t, withFindings)
	got := a.changes(ticket)
	if len(got.Findings) != 2 || got.Findings[0].Remark != nil || !got.MayRemark {
		t.Fatalf("%+v", got)
	}
	settle := func(i int, how contracts.SettleFindingCommandHow) contracts.SettleFindingCommand {
		return contracts.SettleFindingCommand{CommandId: id(), TicketId: ticket, FindingId: got.Findings[i].Id, How: how, Note: ptr("The name is a word of ours, " + madeUpKey)}
	}
	a.twice("/commands/settle-finding", settle(0, "give"))
	if again := a.command("settle-finding", settle(0, "give")); again.Effect != contracts.EffectNothing {
		t.Fatalf("%+v", again)
	}
	refused(t, a.send("POST", "/commands/settle-finding", settle(0, "dismiss")), 409, contracts.ErrorCodeWrongStep)
	silent := settle(1, "dismiss")
	silent.Note = ptr("  ")
	refused(t, a.send("POST", "/commands/settle-finding", silent), 400, contracts.ErrorCodeInvalid)
	a.command("settle-finding", settle(1, "dismiss"))
	one, two := a.changes(ticket).Findings[0].Remark, a.changes(ticket).Findings[1].Remark
	if one.Kind != contracts.RemarkKindGiven || one.SentAt != nil || two.Kind != contracts.RemarkKindDismissed || two.PersonId != a.me.Id ||
		one.Note != nil || two.Note == nil || *two.Note != "The name is a word of ours, [covered]" {
		t.Fatalf("%+v %+v", one, two)
	}
	// Both can be undone, and answered in the other way.
	for i, remark := range []*contracts.Remark{one, two} {
		a.twice("/commands/take-back", contracts.TakeBackCommand{CommandId: id(), RemarkId: &remark.Id})
		if a.changes(ticket).Findings[i].Remark != nil {
			t.Fatal("still there")
		}
	}
	a.command("settle-finding", settle(0, "dismiss"))
	a.command("settle-finding", settle(1, "give"))
	a.restart()

	a.sendBack(contracts.DecisionKindAccept, "Not yet", "")
	d := a.until(contracts.StageKeyBuild)
	var told []string
	for _, one := range *a.material(d).Asked {
		told = append(told, string(one.Kind)+" "+one.Text)
	}
	slices.Sort(told)
	if !slices.Equal(told, []string{"change Not yet", "finding A comment is missing"}) || len(d.Job.Failures) != 0 {
		t.Fatal(told)
	}
	// What the reviewer hears is not to be raised again.
	if m := a.material(d); m.Settled == nil || len(*m.Settled) != 1 || !strings.HasPrefix((*m.Settled)[0], "The name is unclear") {
		t.Fatalf("%+v", m.Settled)
	}
	given := a.changes(ticket).Findings[1].Remark
	if given.SentAt == nil {
		t.Fatal("not sent")
	}
	refused(t, a.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), RemarkId: &given.Id}), 409, contracts.ErrorCodeWrongStep)
}

// A finding that blocks and that a person dismissed does not come back.
func TestADismissedFindingIsNotRaisedAgain(t *testing.T) {
	blocks := false
	a, ticket := builtWithCode(t, func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyReview {
			cmd.Findings = &[]contracts.Finding{{Text: "Too slow", Place: ptr("src/pay.ts:2"), HowToSee: ptr("Count"), Blocks: blocks}}
		}
	})
	a.command("settle-finding", contracts.SettleFindingCommand{CommandId: id(), TicketId: ticket, FindingId: a.changes(ticket).Findings[0].Id, How: "dismiss", Note: ptr("Fast enough")})
	blocks = true
	a.sendBack(contracts.DecisionKindAccept, "Another colour", "")
	builds := count(a, "build")
	a.work()
	if count(a, "build") != builds+1 {
		t.Fatal(stages(a))
	}
	a.card(contracts.DecisionKindAccept)
}

func TestACommentOnALine(t *testing.T) {
	a, ticket := builtWithCode(t, nil)
	got := a.changes(ticket)
	last := got.Jobs[0].Checkpoints[0]
	comment := func(line int, text string) contracts.CommentCommand {
		return contracts.CommentCommand{CommandId: id(), TicketId: ticket, RepositoryId: a.repo.Id, Path: "src/pay.ts", Line: line, Commit: last.Commit, Text: text}
	}
	refused(t, a.send("POST", "/commands/comment", comment(2, "  ")), 400, contracts.ErrorCodeInvalid)
	other := comment(2, "x")
	other.Path = "src/other.ts"
	refused(t, a.send("POST", "/commands/comment", other), 404, contracts.ErrorCodeNotFound)
	a.twice("/commands/comment", comment(2, "Call it three, not "+madeUpKey))
	a.command("comment", comment(1, "Gone again"))
	said := a.changes(ticket).Comments
	if len(said) != 2 || *said[0].Line != 2 || strings.Contains(said[0].Text, madeUpKey[:8]) || said[0].SentAt != nil {
		t.Fatalf("%+v", said)
	}
	a.command("take-back", contracts.TakeBackCommand{CommandId: id(), RemarkId: &said[1].Id})

	// It waits until the ticket is sent back. Then an agent that works reads it.
	a.sendBack(contracts.DecisionKindAccept, "See my comment", "")
	d := a.until(contracts.StageKeyBuild)
	asked := *a.material(d).Asked
	i := slices.IndexFunc(asked, func(one contracts.AskedChange) bool { return one.Kind == contracts.AskedChangeKindComment })
	if one := a.changes(ticket).Asked; one == nil || one.Text != "See my comment" || len(one.Along) != 1 || !strings.HasPrefix(one.Along[0].Text, "Call it three") {
		t.Fatalf("%+v", one)
	}
	if len(asked) != 2 || i < 0 || !strings.HasPrefix(asked[i].Text, "Call it three") || *asked[i].Place != "src/pay.ts:2" {
		t.Fatalf("%+v", asked)
	}
	a.command("comment", comment(1, "And this one"))
	job := testkit.Get[contracts.Job](t, a.store, d.Job.Id)
	if job.Messages == nil || (*job.Messages)[0].Text != "About src/pay.ts:1: And this one" {
		t.Fatalf("%+v", job.Messages)
	}
	for _, one := range a.changes(ticket).Comments {
		if one.SentAt == nil {
			t.Fatalf("%+v", one)
		}
	}
	a.handIn(d, a.result(d))
	a.work()
	a.acceptAll()
	a.work()
	refused(t, a.send("POST", "/commands/comment", comment(1, "Too late")), 409, contracts.ErrorCodeWrongStep)
	if a.changes(ticket).MayRemark {
		t.Fatal("it is in main")
	}
}

func TestSomethingWasMissed(t *testing.T) {
	a, ticket := builtWithCode(t, nil)
	card := a.card(contracts.DecisionKindAccept)
	a.sendBack(contracts.DecisionKindAccept, "The sum is wrong", "")
	if back := testkit.Get[contracts.Decision](t, a.store, card.Id); back.SentBackWhy == nil || *back.SentBackWhy != contracts.SentBackWhyMissed {
		t.Fatalf("%+v", back)
	}
	// Three tries of its own before a person is asked again.
	fail := 0
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyBuild {
			fail++
			run := &(*cmd.TestRuns)[0]
			run.Outcome = contracts.CheckOutcomeFailed
			run.Failure = &contracts.Failure{Check: "Tests", Expected: "It passes", Happened: strings.Repeat("x", fail), Tried: []string{}}
		}
	}
	a.work()
	if fail != 4 || a.openKinds() != "stuck" {
		t.Fatal(fail, a.openKinds())
	}
	if states := a.checkStates(ticket); !strings.Contains(states, "AC2 not_written") {
		t.Fatal(states)
	}
}

// What a person asked for stays with the work until it is accepted, whatever a
// review finds meanwhile, and each review says if it is done.
func TestAChangeThatWasAskedFor(t *testing.T) {
	a, ticket := builtWithCode(t, nil)
	tried := a.card(contracts.DecisionKindAccept).Commits
	a.sendBack(contracts.DecisionKindAccept, "Make the button blue", "")
	said := contracts.CheckOutcomeFailed
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyReview {
			cmd.Checks = a.asked(ticket, said)
		}
		if d.StageRun.Stage == contracts.StageKeyBuild {
			cmd.Handover.Done = []string{"The button is blue"}
		}
	}
	check := func(d contracts.JobDelivery) {
		t.Helper()
		asked := a.material(d).Asked
		if asked == nil || len(*asked) != 1 || (*asked)[0].Text != "Make the button blue" || (*asked)[0].PersonId != a.me.Id ||
			(*asked)[0].Check == nil || *(*asked)[0].Check != "AC2" {
			t.Fatalf("%+v", asked)
		}
		// New tests are compared with what the person had tried, also after
		// the work came back once more.
		if got := a.material(d).Tried; got == nil || !slices.Equal(*got, tried) {
			t.Fatalf("%+v", got)
		}
	}
	d := a.until(contracts.StageKeyBuild)
	check(d)
	if len(d.Job.Failures) != 0 {
		t.Fatalf("told as a failure: %+v", d.Job.Failures)
	}
	a.handIn(d, a.result(d))
	d = a.until(contracts.StageKeyReview)
	check(d)
	silent := a.result(d)
	silent.Checks = []contracts.CheckResult{}
	refused(t, a.send("POST", "/commands/hand-in", silent, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	a.handIn(d, a.result(d))
	a.restart()

	// The review sent it back. The words of the person are still there.
	d = a.until(contracts.StageKeyBuild)
	check(d)
	if len(d.Job.Failures) != 1 || d.Job.Failures[0].Check != "AC2" {
		t.Fatalf("%+v", d.Job.Failures)
	}
	a.handIn(d, a.result(d))
	said = contracts.CheckOutcomePassed
	a.work()
	a.card(contracts.DecisionKindAccept)
	if states := a.checkStates(ticket); !strings.HasSuffix(states, "AC2 passed") {
		t.Fatal(states)
	}
	// The card says what became of it, and the talk has it as it was written.
	got := a.changes(ticket).Asked
	if got == nil || got.Text != "Make the button blue" || got.State == nil || *got.State != contracts.CheckStatePassed || len(got.Done) == 0 {
		t.Fatalf("%+v", got)
	}
	talk := want[contracts.ItemConversation](t, a.send("GET", "/tickets/"+ticket+"/conversation", nil), 200)
	i := slices.IndexFunc(talk.Entries, func(e contracts.ItemEntry) bool { return e.Asked != nil })
	if i < 0 || talk.Entries[i].Asked.Text != "Make the button blue" || talk.Entries[i].Asked.PersonId != a.me.Id ||
		*talk.Entries[i].Asked.Stage != contracts.StageKeyBuild {
		t.Fatalf("%+v", talk.Entries)
	}
	// So does why the review sent it back, once and after what was asked.
	backs := []contracts.ItemEntry{}
	for _, e := range talk.Entries[i:] {
		if e.Back != nil {
			backs = append(backs, e)
		}
	}
	if len(backs) != 1 || backs[0].Back.Stage != contracts.StageKeyBuild || len(backs[0].Back.Reasons) != 1 || !strings.HasPrefix(backs[0].Back.Reasons[0], "AC2: ") {
		t.Fatalf("%+v", backs)
	}
	// The same words again are the same check, and stand in the talk again.
	a.sendBack(contracts.DecisionKindAccept, "Make the button blue", "")
	talk = want[contracts.ItemConversation](t, a.send("GET", "/tickets/"+ticket+"/conversation", nil), 200)
	requests := 0
	for _, e := range talk.Entries {
		if e.Asked != nil {
			requests++
		}
	}
	if requests != 2 {
		t.Fatal(requests)
	}
	if all := a.checks(ticket).Checks; len(all) != 2 {
		t.Fatalf("%+v", all)
	}
}

// The same code is no answer to a change: it goes back once, then a person hears.
func TestNothingWasChanged(t *testing.T) {
	a, ticket := builtWithCode(t, nil)
	before := *a.ticketNow(ticket).Repositories[0].Commit
	a.sendBack(contracts.DecisionKindAccept, "Make the button blue", "")
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyBuild {
			cmd.Commit, (*cmd.TestRuns)[0].Commit = &before, before
		}
	}
	builds, reviews := count(a, "build"), count(a, "review")
	a.work()
	card := a.card(contracts.DecisionKindStuck)
	if count(a, "build") != builds+2 || count(a, "review") != reviews || !strings.HasPrefix(card.Question, "Nothing was changed") {
		t.Fatal(stages(a), card.Question)
	}
	// Tried again with a change, it is done.
	a.change = nil
	a.answer(card, "try_again")
	a.startNow(card.Id)
	a.work()
	a.card(contracts.DecisionKindAccept)
}

func TestANewWish(t *testing.T) {
	a, ticket := builtWithCode(t, nil)
	estimate := func(again string) contracts.CostEstimate {
		return want[contracts.CostEstimate](t, a.send("GET", "/costs/estimate?itemKind=ticket&itemId="+ticket+again, nil), 200)
	}
	if now, later := estimate(""), estimate("&again=true"); later.Range.High <= now.Range.High {
		t.Fatalf("%+v %+v", now, later)
	}
	card := a.card(contracts.DecisionKindAccept)
	why := contracts.SentBackWhyNewWish
	wish := contracts.SendBackCommand{CommandId: id(), DecisionId: card.Id, Note: "Also show\nthe total", Versions: card.Versions, Commits: card.Commits, Why: &why}
	a.command("send-back", wish)
	before := a.documents(ticket)[contracts.DocumentTypeNote]
	// Taken back in time, nothing is written.
	a.command("take-back", contracts.TakeBackCommand{CommandId: id(), DecisionId: &card.Id})
	if now := testkit.Get[contracts.Decision](t, a.store, card.Id); now.SentBackWhy != nil || a.documents(ticket)[contracts.DocumentTypeNote].Version != before.Version {
		t.Fatalf("%+v", now)
	}
	wish.CommandId = id()
	a.command("send-back", wish)
	a.startNow(card.Id)
	note := a.documents(ticket)[contracts.DocumentTypeNote]
	points := *note.Points
	if !strings.Contains(*note.Content, "Also wanted: Also show the total") || points[len(points)-1].Text != "Also show\nthe total" {
		t.Fatalf("%s %+v", *note.Content, points)
	}
	d := a.until(contracts.StageKeyBuild)
	if m := a.material(d); len(m.Checks) != 2 || m.Checks[1].Wish == nil || m.Checks[0].Text != "Open an invoice" {
		t.Fatalf("%+v", m.Checks)
	}
	cmd := a.result(d)
	second := "AC2"
	cmd.NewTests = &[]contracts.NewTest{{File: "total.test.ts", FailsWith: "1 is not 2", Check: &second}}
	a.handIn(d, cmd)
	a.work()
	if states := a.checkStates(ticket); !strings.Contains(states, "AC2 passed") {
		t.Fatal(states)
	}
	// The reviewer agrees to a merge like before.
	a.acceptAll()
	a.work()
	wantState(t, a.ticketNow(ticket).State, contracts.TicketStateReadyToRelease)
}

// madeUpKey looks like a key and is none.
var madeUpKey = "ghp_" + strings.Repeat("aB3", 12)

const newRules = "# Rules\n\nAlways test the sum.\n"

func proposes(texts ...contracts.RuleChange) func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
	return func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyBuild && d.Job.RulesOnly == nil {
			cmd.RuleChanges = &texts
		}
	}
}

func TestNewRulesNeedAYes(t *testing.T) {
	a, ticket := builtWithCode(t, proposes(contracts.RuleChange{Path: "AGENTS.md", Text: newRules, Why: "The sum was wrong twice"}))
	card := a.card(contracts.DecisionKindAccept)
	got := a.changes(ticket)
	if len(got.RuleChanges) != 1 || got.RuleChanges[0].State != contracts.ProposedRuleChangeStateProposed || !got.MayChangeRules {
		t.Fatalf("%+v", got.RuleChanges)
	}
	yes := contracts.ChangeRulesCommand{CommandId: id(), TicketId: ticket, ChangeIds: []string{got.RuleChanges[0].Id}, Commits: card.Commits}
	wrong := yes
	wrong.CommandId, wrong.ChangeIds = id(), []string{strings.Repeat("0", 64)}
	refused(t, a.send("POST", "/commands/change-rules", wrong), 409, contracts.ErrorCodeOutOfDate)
	wrong = yes
	wrong.CommandId, wrong.Commits = id(), []contracts.RepositoryCommit{{RepositoryId: a.repo.Id, Commit: "old"}}
	refused(t, a.send("POST", "/commands/change-rules", wrong), 409, contracts.ErrorCodeOutOfDate)
	a.twice("/commands/change-rules", yes)

	// Nobody accepts the ticket meanwhile, and no agent puts the text in.
	refused(t, a.send("POST", "/commands/decide", seen(card)), 409, contracts.ErrorCodeOutOfDate)
	d := a.take("mac")
	if d.Job.RulesOnly == nil || !*d.Job.RulesOnly || len(d.Job.Failures) != 0 || !slices.Contains(d.Job.StartCommits, card.Commits[0]) {
		t.Fatalf("%+v", d.Job)
	}
	m := want[contracts.JobMaterial](t, a.send("POST", "/jobs/"+d.Job.Id+"/material", contracts.ToolsHere{Tools: []contracts.ToolHere{}}, "Job-Token", d.Token), 200)
	if m.Instructions != "" || m.Waits != nil || m.RuleChanges == nil || len(*m.RuleChanges) != 1 || (*m.RuleChanges)[0].Text != newRules {
		t.Fatalf("%+v", m)
	}
	refused(t, a.send("POST", "/commands/take-over", contracts.TakeOverCommand{CommandId: id(), JobId: d.Job.Id, Where: "folder"}), 409, contracts.ErrorCodeWrongStep)
	if a.changes(ticket).RuleChanges[0].State != contracts.ProposedRuleChangeStateAccepted {
		t.Fatal("not accepted")
	}
	reviews := count(a, "review")
	a.handIn(d, a.result(d))
	a.work()
	next := a.card(contracts.DecisionKindAccept)
	if next.Id == card.Id || slices.Equal(next.Commits, card.Commits) || count(a, "review") != reviews+1 {
		t.Fatal(stages(a))
	}
	got = a.changes(ticket)
	if got.RuleChanges[0].State != contracts.ProposedRuleChangeStateInCode || *got.RuleChanges[0].PersonId != a.me.Id {
		t.Fatalf("%+v", got.RuleChanges)
	}
	if !slices.Contains(next.Facts, "All tests passed on this code.") {
		t.Fatal(next.Facts)
	}
	yes.CommandId, yes.Commits = id(), next.Commits
	if again := a.command("change-rules", yes); again.Effect != contracts.EffectNothing {
		t.Fatalf("%+v", again)
	}
}

// The reviewer hears of a text that waits, so that it is not missed in the code.
func TestAReviewHearsOfNewRules(t *testing.T) {
	a := newAgents(t, "production")
	a.change = proposes(contracts.RuleChange{Path: "AGENTS.md", Text: newRules, Why: "Why"})
	a.quick(contracts.TicketPathQuickFix)
	d := a.until(contracts.StageKeyReview)
	if m := a.material(d); m.ProposedRules == nil || len(*m.ProposedRules) != 1 || (*m.ProposedRules)[0].Text != newRules || m.RuleChanges != nil {
		t.Fatalf("%+v", m.ProposedRules)
	}
}

func TestRulesThatNobodyCanAccept(t *testing.T) {
	for name, one := range map[string]contracts.RuleChange{
		"another file":   {Path: "src/pay.ts", Text: "x"},
		"outside":        {Path: "../AGENTS.md", Text: "x"},
		"not clean":      {Path: "a/../AGENTS.md", Text: "x"},
		"git itself":     {Path: ".git/.husky/pre-commit", Text: "x"},
		"a closed file":  {Path: ".husky/key.pem", Text: "x"},
		"holds a secret": {Path: "AGENTS.md", Text: madeUpKey},
	} {
		t.Run(name, func(t *testing.T) {
			a := newAgents(t, "production")
			a.quick(contracts.TicketPathQuickFix)
			d := a.until(contracts.StageKeyBuild)
			cmd := a.result(d)
			one.Why = "Because"
			cmd.RuleChanges = &[]contracts.RuleChange{one}
			refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
		})
	}
	// Only a build proposes any.
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	d := a.until(contracts.StageKeyReview)
	cmd := a.result(d)
	cmd.RuleChanges = &[]contracts.RuleChange{{Path: "AGENTS.md", Text: "x", Why: "y"}}
	refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
}

// Who wrote the code decides neither about it nor about its rules, also not with
// a direct request. Alone they do both.
func TestNobodyAcceptsTheirOwnWork(t *testing.T) {
	a, ticket := builtWithCode(t, proposes(contracts.RuleChange{Path: "AGENTS.md", Text: newRules, Why: "Why"}))
	stored := a.ticketNow(ticket)
	stored.CodeAuthorIds = []string{a.me.Id}
	testkit.Save(t, a.store, &stored)
	if !a.changes(ticket).MayChangeRules {
		t.Fatal("somebody alone may")
	}
	testkit.Person(t, a.store, "Ann", contracts.RoleQa, contracts.RoleDeveloper, contracts.RoleLead)
	card, got := a.card(contracts.DecisionKindAccept), a.changes(ticket)
	if got.MayChangeRules {
		t.Fatal("the author may not")
	}
	rules := contracts.ChangeRulesCommand{CommandId: id(), TicketId: ticket, ChangeIds: []string{got.RuleChanges[0].Id}, Commits: card.Commits}
	refused(t, a.send("POST", "/commands/change-rules", rules), 403, contracts.ErrorCodeNotAllowed)
	refused(t, a.send("POST", "/commands/decide", seen(card)), 403, contracts.ErrorCodeNotAllowed)
}

func TestWhatIsShownApart(t *testing.T) {
	a, ticket := builtWithCode(t, nil)
	got := a.changes(ticket)
	if len(got.NewPackages) != 1 || got.NewPackages[0].Name != "left-pad" || got.NewPackages[0].Path != "package.json" {
		t.Fatalf("%+v", got.NewPackages)
	}
	if !slices.Contains(got.NotChecked, "No agent used the result. You are the first.") {
		t.Fatal(got.NotChecked)
	}
}

// The tests of a build may have run without a real service. The card names it.
func TestTheCardNamesWhatWasNotReal(t *testing.T) {
	a, ticket := builtWithCode(t, func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyBuild {
			(*cmd.TestRuns)[0].StandIns = &[]string{*d.Job.RepositoryId, "another"}
		}
	})
	want := "The tests ran without the real " + a.repo.Name + ". It could not run there, so its description answered."
	if got := a.changes(ticket).NotChecked; !slices.Contains(got, want) || strings.Contains(strings.Join(got, " "), "another") {
		t.Fatal(got)
	}
}

func TestOpenTheResult(t *testing.T) {
	a, ticket := builtWithCode(t, nil)
	place := "/tickets/" + ticket + "/open"
	now := func() contracts.Opening { return want[contracts.Opening](t, a.send("GET", place, nil), 200) }
	refused(t, a.send("POST", place, nil), 409, contracts.ErrorCodeWrongStep)
	app := testkit.Get[contracts.App](t, a.store, a.app.Id)
	app.RunRecipe = &contracts.RunRecipe{Parts: []contracts.RunPart{{RepositoryId: a.repo.Id, Kind: "opens", Settings: []string{"PAY_KEY"}, Start: ptr("npm start")}}}
	testkit.Save(t, a.store, &app)
	if got := now(); got.State != contracts.OpeningStateClosed {
		t.Fatalf("%+v", got)
	}
	if r := a.send("POST", "/openings/take", nil); r.status != 204 {
		t.Fatal(r.status)
	}
	want[contracts.Opening](t, a.send("POST", place, nil), 200)
	first := want[contracts.OpeningWork](t, a.send("POST", "/openings/take", nil), 200)
	if first.Do != "open" || first.Recipe == nil || !slices.Equal(first.Commits, a.card(contracts.DecisionKindAccept).Commits) {
		t.Fatalf("%+v", first)
	}
	report := func(id string, body contracts.OpeningReport) response {
		return a.send("PUT", "/openings/"+id+"/report", body)
	}
	for _, address := range []string{"http://example.com:80/", "http://localhost:3000@example.com/", "javascript:alert(1)", "http://localhost.example.com:1/", ""} {
		refused(t, report(first.Id, contracts.OpeningReport{Reached: "open", Address: &address}), 400, contracts.ErrorCodeInvalid)
	}
	address := "http://localhost:3101/shop"
	open := contracts.OpeningReport{Reached: "open", Address: &address, Missing: &[]string{"PAY_KEY", "PAY_KEY=secret"}}
	if r := report(first.Id, open); r.status != 204 {
		t.Fatal(r.status, string(r.body))
	}
	if !slices.Equal(*first.Changed, []string{a.repo.Id}) || first.Agreements == nil {
		t.Fatalf("%+v", first)
	}
	if got := now(); got.State != "open" || *got.Address != address || !slices.Equal(got.Missing, []string{"PAY_KEY"}) || got.OutOfDate != nil || got.StandIns != nil {
		t.Fatalf("%+v", got)
	}

	// A service that could not run is named, and only one of this app.
	described := open
	described.StandIns = &[]string{a.repo.Id, "another"}
	if r := report(first.Id, described); r.status != 204 {
		t.Fatal(r.status)
	}
	if got := now(); got.StandIns == nil || !slices.Equal(*got.StandIns, []string{a.repo.Name}) {
		t.Fatalf("%+v", got)
	}

	// What the app sent and what can be played to it is shown as it is.
	play := func(sample, path string) response {
		return a.send("POST", place+"/message", contracts.PlayMessage{Sample: sample, Path: path})
	}
	refused(t, play("paid", "/webhooks/stripe"), 400, contracts.ErrorCodeInvalid)
	full := open
	link := "Log in: http://localhost:3101/in?token=" + strings.Repeat("ab1", 8)
	full.Emails = &[]contracts.CaughtEmail{{Id: "1", At: time.Now(), From: "app@example.test", SentTo: []string{"ada@example.com"}, Subject: "Hello", Text: link}}
	full.Messages = &contracts.PaymentMessages{Path: "/webhooks/stripe"}
	full.Messages.Samples = append(full.Messages.Samples, struct {
		Key  string `json:"key"`
		Name string `json:"name"`
	}{"paid", "A payment went through"})
	if r := report(first.Id, full); r.status != 204 {
		t.Fatal(r.status, string(r.body))
	}
	if got := now(); got.Emails == nil || (*got.Emails)[0].Text != link || got.Messages == nil {
		t.Fatalf("%+v", got)
	}
	for _, path := range []string{"", "webhooks", "//example.com/a", "/a b", "/\\example.com", "http://example.com"} {
		refused(t, play("paid", path), 400, contracts.ErrorCodeInvalid)
	}
	refused(t, play("other", "/webhooks/stripe"), 400, contracts.ErrorCodeInvalid)
	want[contracts.Opening](t, play("paid", "/api/paid"), 200)
	if played := want[contracts.OpeningWork](t, a.send("POST", "/openings/take", nil), 200); played.Do != "play" || played.Id != first.Id || played.Play.Path != "/api/paid" {
		t.Fatalf("%+v", played)
	}
	// It does not end what is open.
	if got := now(); got.State != "open" || got.Messages.Path != "/api/paid" {
		t.Fatalf("%+v", got)
	}

	// Another start ends the one before, and its reports count no more.
	want[contracts.Opening](t, a.send("POST", place, nil), 200)
	if shut := want[contracts.OpeningWork](t, a.send("POST", "/openings/take", nil), 200); shut.Do != "close" || shut.Id != first.Id {
		t.Fatalf("%+v", shut)
	}
	second := want[contracts.OpeningWork](t, a.send("POST", "/openings/take", nil), 200)
	refused(t, report(first.Id, open), 404, contracts.ErrorCodeNotFound)
	if r := report(second.Id, open); r.status != 204 {
		t.Fatal(r.status)
	}
	// A runner that says nothing any more has nothing open.
	a.later(3 * time.Minute)
	if got := now(); got.State != "failed" || got.Address != nil {
		t.Fatalf("%+v", got)
	}
	refused(t, play("paid", "/webhooks/stripe"), 409, contracts.ErrorCodeWrongStep)
	if r := a.send("DELETE", place, nil); r.status != 204 || now().State != "closed" {
		t.Fatal(r.status)
	}
}

// What one person tries is not there for anybody else.
func TestOnlyThePersonSeesWhatTheyOpened(t *testing.T) {
	e := newTeam(t)
	ticket := e.ticketOf("developer")
	stored := testkit.Get[contracts.Ticket](t, e.store, ticket.Id)
	commit := "c1"
	stored.Repositories = []contracts.TicketRepository{{RepositoryId: e.repo.Id, Commit: &commit}}
	testkit.Save(t, e.store, &stored)
	app := testkit.Get[contracts.App](t, e.store, e.app.Id)
	app.RunRecipe = &contracts.RunRecipe{Parts: []contracts.RunPart{{RepositoryId: e.repo.Id, Kind: "opens", Settings: []string{}}}}
	testkit.Save(t, e.store, &app)
	place := "/tickets/" + ticket.Id + "/open"
	want[contracts.Opening](t, e.as("qa", "POST", place, nil), 200)
	if got := want[contracts.Opening](t, e.as("lead", "GET", place, nil), 200); got.State != "closed" {
		t.Fatalf("%+v", got)
	}
	if r := e.as("lead", "POST", "/openings/take", nil); r.status != 204 {
		t.Fatal(r.status)
	}
	work := want[contracts.OpeningWork](t, e.as("qa", "POST", "/openings/take", nil), 200)
	refused(t, e.as("lead", "PUT", "/openings/"+work.Id+"/report", contracts.OpeningReport{Reached: "failed"}), 404, contracts.ErrorCodeNotFound)
	refused(t, e.as("lead", "POST", place+"/message", contracts.PlayMessage{Sample: "paid", Path: "/a"}), 409, contracts.ErrorCodeWrongStep)
	// Who may not change a ticket takes nothing back either.
	other := e.ticketOf("qa").Id + ".none"
	refused(t, e.as("developer", "POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), RemarkId: &other}), 403, contracts.ErrorCodeNotAllowed)
}
