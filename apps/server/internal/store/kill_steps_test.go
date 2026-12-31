package store_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// The scenarios in which the engine takes the next step.
func init() {
	scenarios["decision_takes_effect"] = scenario{prepare: countingDown, do: due, shows: `"state":"signed"`}
	scenarios["timer"] = scenario{prepare: aCardForADay, do: due, shows: `"remindedAt"`}
	// The new file, the screen that shows it, and what can be undone.
	scenarios["drawn_text"] = scenario{prepare: aScreenToChange, do: changeText, shows: `"after":"[0-9a-f]{64}"`}
	scenarios["split"] = scenario{prepare: splitAboutToCome, do: handIn, shows: `"title":"b"`}
	scenarios["second_of_three_merges"] = scenario{
		prepare: secondMergeAboutToCome, do: handIn, shows: `"merged":true[^]]*"merged":true`}
	// The ticket goes back to its agent, and another one is proposed.
	scenarios["failed_tests"] = scenario{prepare: failedTestsAboutToCome, do: handIn, shows: `"title":"Unreliable test: sometimes"`}
	// The fourth crash, which asks a person.
	scenarios["broke_off"] = scenario{prepare: fourthCrashAboutToCome, do: brokeOff, shows: `"crashes":4`}
	// The cost lines and the warning about the month are part of the result.
	scenarios["result_with_cost"] = scenario{prepare: costAboutToCome, do: handIn, shows: `"countsAs":9`}
	scenarios["broke_off_with_cost"] = scenario{prepare: stoppedCostAboutToCome, do: brokeOff, shows: `"stopped":true`}
	// The yes, the card that it voids and the job that puts the text in.
	scenarios["new_rules"] = scenario{prepare: newRulesToAccept, do: acceptRules, shows: `"rulesOnly":true`}
	// The merge that did not fit, and the build that brings main in.
	scenarios["conflict_by_itself"] = scenario{prepare: aConflictAboutToCome(contracts.ConflictKindImports), do: handIn, shows: `"joins":"a{40}"`}
	// The merge that did not fit, and the card that asks.
	scenarios["conflict_card"] = scenario{prepare: aConflictAboutToCome(contracts.ConflictKindMeaning), do: handIn, shows: `"key":"builder"`}
	// The job of the check, and the texts that it checks.
	scenarios["conflict_check"] = scenario{prepare: aConflictToSettle, do: checkConflict, shows: `"settledOnly":true`}
	// The answer, the merge that ends, and the build with the texts.
	scenarios["conflict_by_hand"] = scenario{prepare: aResultByHandCountsDown, do: due, shows: `"codeAuthorIds":\["[^"]+"`}
	// The note with the wish, and the build that it goes back to.
	scenarios["new_wish"] = scenario{prepare: aWishCountsDown, do: due, shows: `Also wanted: More of it`}
	// The words of a person become a check, and the build starts again.
	scenarios["change_asked"] = scenario{prepare: aChangeCountsDown, do: due, shows: `"wish":true`}
	// The same code handed in again: what came back, and the next build.
	scenarios["nothing_changed"] = scenario{prepare: theSameCodeAboutToCome, do: handIn, shows: `Rework: [^"]*Nothing was changed`}
	// The card about money, with what it asks for.
	scenarios["budget_card"] = scenario{prepare: noMoneyLeft, do: takeNothing, shows: `budget/`}
}

func brokeOff(ctx context.Context, service *work.Service, in input) error {
	_, err := service.BrokeOff(ctx, in.Person, in.Token, in.Broke)
	return err
}

func fourthCrashAboutToCome(t *testing.T, s store.Store, service *work.Service, in *input) {
	t.Helper()
	idea := newIdea(t, s, service, in.Person)
	start(t, service, in.Person, contracts.ItemKindIdea, idea.Id)
	for n := 1; ; n++ {
		d := take(t, service, in.Person)
		in.Token, in.Broke = d.Token, contracts.BrokeOffCommand{
			CommandId: fmt.Sprint("crash-", n), JobId: d.Job.Id, Delivery: d.Job.Delivery, Why: contracts.BreakReasonCrashed,
			Reason: "It stopped", Usage: []contracts.Usage{},
		}
		if n > contracts.CrashesAllowed {
			return
		}
		if err := brokeOff(context.Background(), service, *in); err != nil {
			t.Fatal(err)
		}
	}
}

var used = []contracts.Usage{{
	Provider: "claude", Model: "claude-sonnet-5-6", Size: "standard", Input: 5, Output: 5, Usd: new(9.0), HowKnown: "reported",
}}

// monthOf gives the app of an idea a monthly budget, and starts it.
func monthOf(t *testing.T, s store.Store, service *work.Service, in *input, usd float64) {
	t.Helper()
	idea := newIdea(t, s, service, in.Person)
	app := testkit.Get[contracts.App](t, s, idea.AppId)
	app.Limits = &contracts.Limits{MonthUSD: &usd}
	testkit.Save(t, s, &app)
	start(t, service, in.Person, contracts.ItemKindIdea, idea.Id)
}

func costAboutToCome(t *testing.T, s store.Store, service *work.Service, in *input) {
	monthOf(t, s, service, in, 10)
	d := take(t, service, in.Person)
	in.Token, in.HandIn = d.Token, result(d, "")
	in.HandIn.Usage = used
}

func stoppedCostAboutToCome(t *testing.T, s store.Store, service *work.Service, in *input) {
	monthOf(t, s, service, in, 10)
	d := take(t, service, in.Person)
	in.Token, in.Broke = d.Token, contracts.BrokeOffCommand{
		CommandId: "stopped", JobId: d.Job.Id, Delivery: d.Job.Delivery, Why: contracts.BreakReasonCrashed,
		Reason: "It stopped", Usage: used,
	}
}

func noMoneyLeft(t *testing.T, s store.Store, service *work.Service, in *input) {
	monthOf(t, s, service, in, 0)
}

func takeNothing(ctx context.Context, service *work.Service, in input) error {
	_, err := service.TakeJob(ctx, in.Person,
		contracts.TakeJob{Computer: "mac", Versions: contracts.RuleVersions{Base: "1", Skills: "1", Rules: "1"}})
	return err
}

func due(ctx context.Context, service *work.Service, _ input) error { return service.Due(ctx) }

func handIn(ctx context.Context, service *work.Service, in input) error {
	_, err := service.HandIn(ctx, in.Person, in.Token, in.HandIn)
	return err
}

// result is what an agent would hand in for a job.
func result(d contracts.JobDelivery, repositoryID string) contracts.HandInCommand {
	kinds := map[contracts.StageKey]contracts.DocumentType{
		"discovery": "brief", "prd": "requirements", "map": "screen_map", "slicing": "split", "build": "handover",
		"review": "findings", "release": "handover",
	}
	cmd := contracts.HandInCommand{
		CommandId: "job-" + d.Job.Id, JobId: d.Job.Id, Delivery: d.Job.Delivery, Versions: d.Job.Versions,
		Documents: []contracts.HandedDocument{{Type: kinds[d.StageRun.Stage], Content: "Text"}},
	}
	if d.Job.Copy != nil && *d.Job.Copy == "Second reader" {
		cmd.Documents[0].Type = contracts.DocumentTypeFindings
		return cmd
	}
	if d.Job.RepositoryId != nil {
		commit := "commit-" + d.Job.Id
		cmd.Commit = &commit
		cmd.TestRuns = &[]contracts.TestRun{{
			RepositoryId: *d.Job.RepositoryId, Commit: commit, Outcome: contracts.CheckOutcomePassed, Known: []string{}, Unreliable: []string{},
		}}
	}
	switch d.StageRun.Stage {
	case contracts.StageKeyPrd:
		cmd.Documents[0].Points = &[]contracts.Point{{Number: 1, Text: "Pay in parts"}}
		no := false
		cmd.ScreensChange = &no
	case contracts.StageKeySlicing:
		ticket := func(key string, needs ...string) contracts.HandedTicket {
			return contracts.HandedTicket{
				Key: key, Title: key, Kind: contracts.TicketKindFeature, Points: []int{1}, Needs: append([]string{}, needs...),
				ScreenIds: []string{}, RepositoryIds: []string{repositoryID}, Size: contracts.ModelSizeStandard,
				SizeReason: "usual", Risks: []contracts.RiskKind{},
			}
		}
		cmd.Tickets = &[]contracts.HandedTicket{ticket("a"), ticket("b", "a")}
	}
	return cmd
}

// until hands in every job until one of a stage is taken.
func until(t *testing.T, service *work.Service, in *input, stage contracts.StageKey, repositoryID string) contracts.JobDelivery {
	t.Helper()
	for range 50 {
		d := take(t, service, in.Person)
		if d.StageRun.Stage == stage {
			return d
		}
		if _, err := service.HandIn(context.Background(), in.Person, d.Token, result(d, repositoryID)); err != nil {
			t.Fatal(err)
		}
	}
	t.Fatal("no job of " + string(stage))
	return contracts.JobDelivery{}
}

// decide says yes to the open card of a kind, without waiting when now.
func decide(t *testing.T, s store.Store, service *work.Service, in *input, kind contracts.DecisionKind, now bool) {
	t.Helper()
	decideOn(t, s, service, in, kind, "yes", now)
}

func decideOn(t *testing.T, s store.Store, service *work.Service, in *input, kind contracts.DecisionKind, answer string, now bool) {
	t.Helper()
	tried := "I tried it"
	for _, card := range testkit.List[contracts.Decision](t, s) {
		if card.Kind != kind || card.State != contracts.DecisionStateWaiting {
			continue
		}
		_, err := service.Decide(context.Background(), in.Person, contracts.DecideCommand{
			CommandId: "decide-" + card.Id, DecisionId: card.Id, Answer: answer, Versions: card.Versions, Commits: card.Commits, Note: &tried,
		})
		if err == nil && now {
			_, err = service.StartNow(context.Background(), in.Person,
				contracts.StartNowCommand{CommandId: "now-" + card.Id, DecisionId: card.Id})
		}
		if err != nil {
			t.Fatal(err)
		}
		return
	}
	t.Fatal("no open card " + string(kind))
}

// atWhat takes a new idea to the gate What.
func atWhat(t *testing.T, s store.Store, service *work.Service, in *input) {
	t.Helper()
	idea := newIdea(t, s, service, in.Person)
	start(t, service, in.Person, contracts.ItemKindIdea, idea.Id)
	for range 4 {
		d := take(t, service, in.Person)
		if _, err := service.HandIn(context.Background(), in.Person, d.Token, result(d, "")); err != nil {
			t.Fatal(err)
		}
	}
}

func countingDown(t *testing.T, s store.Store, service *work.Service, in *input) {
	atWhat(t, s, service, in)
	decide(t, s, service, in, contracts.DecisionKindWhat, false)
	in.At = time.Now().Add(time.Minute)
}

func aCardForADay(t *testing.T, s store.Store, service *work.Service, in *input) {
	atWhat(t, s, service, in)
	in.At = time.Now().Add(25 * time.Hour)
}

func aScreenToChange(t *testing.T, s store.Store, service *work.Service, in *input) {
	t.Helper()
	_, repository := testkit.App(t, s, "PAY", "production")
	text := "<h1>Pay</h1>"
	sum := sha256.Sum256([]byte(text))
	print := hex.EncodeToString(sum[:])
	folder := contracts.DesignFolder{Files: []contracts.DesignFile{{File: "pay/form/default.html", Fingerprint: print}}}
	if err := service.KeepDesign(context.Background(), in.Person, text); err != nil {
		t.Fatal(err)
	}
	if _, err := service.ReportDesigns(context.Background(), in.Person, repository.Id, folder); err != nil {
		t.Fatal(err)
	}
	in.Text = contracts.ChangeScreenTextCommand{
		CommandId: commandID, ScreenId: testkit.List[contracts.Screen](t, s)[0].Id, FileState: "main", Fingerprint: print,
		Before: "Pay", After: "Pay later",
	}
}

func changeText(ctx context.Context, service *work.Service, in input) error {
	_, err := service.ChangeScreenText(ctx, in.Person, in.Text)
	return err
}

func splitAboutToCome(t *testing.T, s store.Store, service *work.Service, in *input) {
	atWhat(t, s, service, in)
	decide(t, s, service, in, contracts.DecisionKindWhat, true)
	repository := testkit.List[contracts.Repository](t, s)[0].Id
	d := until(t, service, in, contracts.StageKeySlicing, repository)
	in.Token, in.HandIn = d.Token, result(d, repository)
}

func failedTestsAboutToCome(t *testing.T, s store.Store, service *work.Service, in *input) {
	t.Helper()
	app, _ := testkit.App(t, s, "PAY", "production")
	path := contracts.TicketPathQuickFix
	ticket, err := service.CreateTicket(context.Background(), in.Person, contracts.TicketNew{
		AppId: app.Id, Title: "A fix", Kind: contracts.TicketKindBug, Path: &path,
		Note: &contracts.NoteText{Text: "Wrong", Where: "Here", HowToCheck: "Look"},
	})
	if err != nil {
		t.Fatal(err)
	}
	start(t, service, in.Person, contracts.ItemKindTicket, ticket.Id)
	d := take(t, service, in.Person)
	in.Token, in.HandIn = d.Token, result(d, "")
	run := &(*in.HandIn.TestRuns)[0]
	run.Outcome, run.Unreliable = contracts.CheckOutcomeFailed, []string{"sometimes"}
	run.Failure = &contracts.Failure{Check: "Tests", Expected: "Every test passes.", Happened: "“always” failed", Tried: []string{}}
}

func secondMergeAboutToCome(t *testing.T, s store.Store, service *work.Service, in *input) {
	t.Helper()
	app, first := testkit.App(t, s, "PAY", "production")
	ids := []string{first.Id}
	for i := range 2 {
		commit := "abc123"
		repository := contracts.Repository{
			AppId: app.Id, Name: fmt.Sprint("more", i), Place: "/more", MainBranch: "main", Languages: []string{},
			ProtectedFiles: []string{}, LastGoodCommit: &commit,
		}
		testkit.Save(t, s, &repository)
		ids = append(ids, repository.Id)
	}
	path := contracts.TicketPathExact
	ticket, err := service.CreateTicket(context.Background(), in.Person, contracts.TicketNew{
		AppId: app.Id, Title: "A fix", Kind: contracts.TicketKindBug, Path: &path, RepositoryIds: &ids,
		Note: &contracts.NoteText{Text: "Wrong", Where: "Here", HowToCheck: "Look"},
	})
	if err != nil {
		t.Fatal(err)
	}
	start(t, service, in.Person, contracts.ItemKindTicket, ticket.Id)
	// Three builds and one review.
	for range 4 {
		d := take(t, service, in.Person)
		if _, err := service.HandIn(context.Background(), in.Person, d.Token, result(d, "")); err != nil {
			t.Fatal(err)
		}
	}
	decide(t, s, service, in, contracts.DecisionKindAccept, true)
	d := until(t, service, in, contracts.StageKeyRelease, "")
	if _, err := service.HandIn(context.Background(), in.Person, d.Token, result(d, "")); err != nil {
		t.Fatal(err)
	}
	d = take(t, service, in.Person)
	in.Token, in.HandIn = d.Token, result(d, "")
}

// aFixToTry is a quick fix that waits for Try and accept, with new rules proposed.
func aFixToTry(t *testing.T, s store.Store, service *work.Service, in *input) contracts.Decision {
	t.Helper()
	failedTestsAboutToCome(t, s, service, in)
	run := &(*in.HandIn.TestRuns)[0]
	run.Outcome, run.Unreliable, run.Failure = contracts.CheckOutcomePassed, []string{}, nil
	in.HandIn.RuleChanges = &[]contracts.RuleChange{{Path: "AGENTS.md", Text: "New", Why: "It helps"}}
	if err := handIn(context.Background(), service, *in); err != nil {
		t.Fatal(err)
	}
	d := take(t, service, in.Person)
	if _, err := service.HandIn(context.Background(), in.Person, d.Token, result(d, "")); err != nil {
		t.Fatal(err)
	}
	for _, card := range testkit.List[contracts.Decision](t, s) {
		if card.Kind == contracts.DecisionKindAccept && card.State == contracts.DecisionStateWaiting {
			return card
		}
	}
	t.Fatal("nothing to try")
	return contracts.Decision{}
}

func newRulesToAccept(t *testing.T, s store.Store, service *work.Service, in *input) {
	in.ItemID = aFixToTry(t, s, service, in).ItemId
}

func acceptRules(ctx context.Context, service *work.Service, in input) error {
	defaults, err := contracts.LoadDefaults()
	if err != nil {
		return err
	}
	who, err := access.Of(service.Store, in.Person, defaults.Access)
	if err != nil {
		return err
	}
	changes, err := service.Changes(who, in.ItemID)
	if err != nil {
		return err
	}
	ticket, err := store.Get[contracts.Ticket](service.Store, in.ItemID)
	if err != nil {
		return err
	}
	cmd := contracts.ChangeRulesCommand{CommandId: commandID, TicketId: in.ItemID}
	for _, r := range ticket.Repositories {
		cmd.Commits = append(cmd.Commits, contracts.RepositoryCommit{RepositoryId: r.RepositoryId, Commit: *r.Commit})
	}
	for _, one := range changes.RuleChanges {
		cmd.ChangeIds = append(cmd.ChangeIds, one.Id)
	}
	_, err = service.ChangeRules(ctx, in.Person, cmd)
	return err
}

// aConflictAboutToCome is a merge that does not fit.
func aConflictAboutToCome(kind contracts.ConflictKind) func(*testing.T, store.Store, *work.Service, *input) {
	return func(t *testing.T, s store.Store, service *work.Service, in *input) {
		t.Helper()
		in.ItemID = aFixToTry(t, s, service, in).ItemId
		decide(t, s, service, in, contracts.DecisionKindAccept, true)
		d := until(t, service, in, contracts.StageKeyRelease, "")
		in.Token, in.HandIn = d.Token, result(d, "")
		in.HandIn.Commit, in.HandIn.TestRuns = nil, nil
		in.HandIn.Checks = []contracts.CheckResult{{Check: "Merge", Outcome: contracts.CheckOutcomeFailed,
			Failure: &contracts.Failure{Check: "Merge", Expected: "It fits", Happened: "It does not", Tried: []string{}}}}
		marked := "<<<<<<< a\n1\n=======\n2\n>>>>>>> b\n"
		in.HandIn.Conflict = &contracts.MergeConflict{
			RepositoryId: *d.Job.RepositoryId, Main: strings.Repeat("a", 40),
			Files: []contracts.ConflictFile{{Path: "a.ts", Kind: kind, Merged: &marked}},
		}
	}
}

func aConflictToSettle(t *testing.T, s store.Store, service *work.Service, in *input) {
	t.Helper()
	aConflictAboutToCome(contracts.ConflictKindMeaning)(t, s, service, in)
	if err := handIn(context.Background(), service, *in); err != nil {
		t.Fatal(err)
	}
}

func checkConflict(ctx context.Context, service *work.Service, in input) error {
	cards, err := store.List[contracts.Decision](service.Store, store.Of{Kind: string(contracts.ObjectKindTicket), ID: in.ItemID})
	if err != nil {
		return err
	}
	for _, card := range cards {
		if card.Kind == contracts.DecisionKindConflict {
			_, err = service.CheckConflict(ctx, in.Person, contracts.CheckConflictCommand{
				CommandId: commandID, TicketId: in.ItemID, DecisionId: card.Id, Files: []contracts.SettledFile{{Path: "a.ts", Text: "3\n"}},
			})
		}
	}
	return err
}

func aResultByHandCountsDown(t *testing.T, s store.Store, service *work.Service, in *input) {
	t.Helper()
	aConflictToSettle(t, s, service, in)
	if err := checkConflict(context.Background(), service, *in); err != nil {
		t.Fatal(err)
	}
	d := take(t, service, in.Person)
	cmd := result(d, "")
	cmd.Commit = nil
	if _, err := service.HandIn(context.Background(), in.Person, d.Token, cmd); err != nil {
		t.Fatal(err)
	}
	decideOn(t, s, service, in, contracts.DecisionKindConflict, "hand", false)
	in.At = time.Now().Add(time.Minute)
}

func aWishCountsDown(t *testing.T, s store.Store, service *work.Service, in *input) {
	why := contracts.SentBackWhyNewWish
	askForMore(t, s, service, in, &why)
}

func aChangeCountsDown(t *testing.T, s store.Store, service *work.Service, in *input) {
	askForMore(t, s, service, in, nil)
}

// theSameCodeAboutToCome is a build after a person asked for a change.
func theSameCodeAboutToCome(t *testing.T, s store.Store, service *work.Service, in *input) {
	card := askForMore(t, s, service, in, nil)
	if _, err := service.StartNow(context.Background(), in.Person, contracts.StartNowCommand{CommandId: "now", DecisionId: card.Id}); err != nil {
		t.Fatal(err)
	}
	d := take(t, service, in.Person)
	in.Token, in.HandIn = d.Token, result(d, "")
	same := card.Commits[0].Commit
	in.HandIn.Commit, (*in.HandIn.TestRuns)[0].Commit = &same, same
}

func askForMore(t *testing.T, s store.Store, service *work.Service, in *input, why *contracts.SentBackWhy) contracts.Decision {
	t.Helper()
	card := aFixToTry(t, s, service, in)
	if _, err := service.SendBack(context.Background(), in.Person, contracts.SendBackCommand{
		CommandId: "wish", DecisionId: card.Id, Note: "More of it", Versions: card.Versions, Commits: card.Commits, Why: why,
	}); err != nil {
		t.Fatal(err)
	}
	in.At = time.Now().Add(time.Minute)
	return card
}
