package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	mainNow    = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	bothMarked = "one\n<<<<<<< ticket\ntwo\n||||||| before\n0\n=======\nthree\n>>>>>>> main\n"
)

func hit(path string, kind contracts.ConflictKind) contracts.ConflictFile {
	return contracts.ConflictFile{Path: path, Kind: kind, Ticket: ptr("one\ntwo\n"), Main: ptr("one\nthree\n"), Merged: ptr(bothMarked)}
}

// collides hands a merge in that did not fit.
func (a *agents) collides(d contracts.JobDelivery, files ...contracts.ConflictFile) {
	a.t.Helper()
	a.handIn(d, a.collision(d, files...))
}

func (a *agents) collision(d contracts.JobDelivery, files ...contracts.ConflictFile) contracts.HandInCommand {
	a.t.Helper()
	if d.StageRun.Stage != contracts.StageKeyRelease {
		a.t.Fatalf("no merge: %+v", d.StageRun)
	}
	cmd := a.result(d)
	cmd.Commit, cmd.TestRuns = nil, nil
	cmd.Conflict = &contracts.MergeConflict{RepositoryId: *d.Job.RepositoryId, Main: mainNow, Files: files}
	cmd.Checks = []contracts.CheckResult{{Check: "Merge with main", Outcome: contracts.CheckOutcomeFailed,
		Failure: &contracts.Failure{Check: "Merge with main", Expected: "It fits", Happened: "Both changed the same place", Tried: []string{}}}}
	return cmd
}

func (a *agents) conflict(ticket string) contracts.TicketConflict {
	a.t.Helper()
	return want[contracts.TicketConflict](a.t, a.send("GET", "/tickets/"+ticket+"/conflict", nil), 200)
}

func (a *agents) check(ticket string, card contracts.Decision, files ...contracts.SettledFile) response {
	return a.send("POST", "/commands/check-conflict", contracts.CheckConflictCommand{
		CommandId: id(), TicketId: ticket, DecisionId: card.Id, Files: files,
	})
}

func keysOf(card contracts.Decision) (keys []string) {
	for _, o := range *card.Options {
		keys = append(keys, o.Key)
	}
	return keys
}

func TestAConflictWithNothingToDecideGoesBackToTheBuilder(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.accepted(a.repo.Id)
	a.collides(a.take("mac"), hit("a.ts", contracts.ConflictKindImports), hit("go.sum", contracts.ConflictKindLockfile))
	if cards := a.cards(""); len(cards) != 0 {
		t.Fatalf("a person is asked: %+v", cards)
	}
	d := a.take("mac")
	m := a.material(d)
	if d.StageRun.Stage != contracts.StageKeyBuild || d.Job.Joins == nil || *d.Job.Joins != mainNow || d.Job.SettledOnly != nil ||
		m.Settle == nil || !m.Settle.ByItself || !slices.Equal(m.Settle.Paths, []string{"a.ts", "go.sum"}) || m.NeedsTest != nil || m.Instructions == "" {
		t.Fatalf("%+v %+v", d.Job, m.Settle)
	}
	a.handIn(d, a.result(d))
	review := a.take("mac")
	if review.StageRun.Stage != contracts.StageKeyReview {
		t.Fatalf("not reviewed again: %+v", review.StageRun)
	}
	if m := a.material(review); m.Reviewed != nil {
		t.Fatalf("what others did in main looks new: %+v", m.Reviewed)
	}
	a.handIn(review, a.result(review))
	a.work()
	// The yes was for other code.
	a.yes(contracts.DecisionKindAccept)
	a.work()
	if !a.ticketNow(ticket.Id).Repositories[0].Merged {
		t.Fatal("not merged")
	}
}

func TestAConflictInMeaningIsNeverSettledByAnAgentAlone(t *testing.T) {
	for name, files := range map[string][]contracts.ConflictFile{
		"one of two files": {hit("a.ts", contracts.ConflictKindImports), hit("b.ts", contracts.ConflictKindMeaning)},
		"a closed file": {func() contracts.ConflictFile {
			f := hit("AGENTS.md", contracts.ConflictKindFormat)
			f.Reserved = ptr(true)
			return f
		}()},
	} {
		t.Run(name, func(t *testing.T) {
			a := newAgents(t, "production")
			a.accepted(a.repo.Id)
			a.collides(a.take("mac"), files...)
			card := a.card(contracts.DecisionKindConflict)
			if d, ok := a.takes("mac"); ok {
				t.Fatalf("something began without a yes: %+v", d.StageRun)
			}
			wanted := []string{"builder"}
			if files[0].Reserved != nil {
				wanted = []string{"merge_again"}
			}
			if !slices.Equal(keysOf(card), wanted) || !slices.Equal(card.MayDecide, []contracts.Role{"developer", "lead"}) {
				t.Fatalf("%v %v", keysOf(card), card.MayDecide)
			}
			refused(t, a.send("POST", "/commands/decide", func() contracts.DecideCommand {
				cmd := seen(card)
				cmd.Answer = "hand"
				return cmd
			}()), 400, contracts.ErrorCodeInvalid)
		})
	}
}

func TestAPersonLetsTheBuilderSettleAConflict(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.accepted(a.repo.Id)
	a.collides(a.take("mac"), hit("a.ts", contracts.ConflictKindMeaning))
	if got := want[contracts.TicketChanges](t, a.send("GET", "/tickets/"+ticket.Id+"/changes", nil), 200); got.State != contracts.TicketChangesStateConflict {
		t.Fatal(got.State)
	}
	a.answer(a.card(contracts.DecisionKindConflict), "builder")
	d := a.take("mac")
	m := a.material(d)
	if d.StageRun.Stage != contracts.StageKeyBuild || m.Settle == nil || m.Settle.ByItself || m.Settle.Note == nil || *m.Settle.Note != "Checked" {
		t.Fatalf("%+v", m.Settle)
	}
	if got := a.conflict(ticket.Id); got.Conflict != nil {
		t.Fatalf("still shown: %+v", got)
	}
	// Marks that stay behind come back to it.
	cmd := a.result(d)
	cmd.Checks = []contracts.CheckResult{{Check: "Merge with main", Outcome: contracts.CheckOutcomeFailed,
		Failure: &contracts.Failure{Check: "Merge with main", Expected: "No marks", Happened: "Conflict marks are still in a.ts.", Tried: []string{}}}}
	a.handIn(d, cmd)
	if again := a.take("mac"); again.StageRun.Stage != contracts.StageKeyBuild || len(again.Job.Failures) != 1 {
		t.Fatalf("%+v", again)
	}
}

func TestAResultByHandIsCheckedBeforeItIsSaved(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.accepted(a.repo.Id)
	a.collides(a.take("mac"), hit("a.ts", contracts.ConflictKindMeaning))
	card := a.card(contracts.DecisionKindConflict)
	shown := a.conflict(ticket.Id)
	if shown.Conflict == nil || shown.DecisionId == nil || *shown.DecisionId != card.Id || !shown.MayCheck || shown.Check != nil ||
		*shown.Conflict.Files[0].Merged != bothMarked {
		t.Fatalf("%+v", shown)
	}
	good := contracts.SettledFile{Path: "a.ts", Text: "one\ntwo\nthree\n"}
	for name, files := range map[string][]contracts.SettledFile{
		"marks":         {{Path: "a.ts", Text: bothMarked}},
		"another file":  {good, {Path: "b.ts", Text: "x"}},
		"only another":  {{Path: "b.ts", Text: "x"}},
		"twice the one": {good, good},
		"a key":         {{Path: "a.ts", Text: "key = \"sk-" + strings.Repeat("a", 30) + "\"\n"}},
	} {
		if r := a.check(ticket.Id, card, files...); r.status != 400 {
			t.Errorf("%s: %d %s", name, r.status, r.body)
		}
	}
	before := *a.ticketNow(ticket.Id).Repositories[0].Commit

	try := func(outcome contracts.CheckOutcome) contracts.TicketConflict {
		t.Helper()
		want[contracts.CommandAnswer](t, a.check(ticket.Id, a.card(contracts.DecisionKindConflict), good), 200)
		if got := a.conflict(ticket.Id); got.Check == nil || got.Check.State != contracts.ConflictCheckStateRunning || got.MayCheck {
			t.Fatalf("%+v", got.Check)
		}
		refused(t, a.check(ticket.Id, card, good), 409, contracts.ErrorCodeWrongStep)
		d := a.take("mac")
		m := a.material(d)
		if d.Job.SettledOnly == nil || startOf(d.Job, a.repo.Id) != before || m.Settle == nil || !slices.Equal(*m.Settle.Files, []contracts.SettledFile{good}) ||
			m.Merge != nil || m.Instructions != "" || m.Waits != nil {
			t.Fatalf("%+v %+v", d.Job, m)
		}
		cmd := a.result(d)
		run := contracts.TestRun{RepositoryId: a.repo.Id, Commit: "checked", Outcome: outcome, Known: []string{}, Unreliable: []string{}}
		if outcome == contracts.CheckOutcomeFailed {
			run.Failure = &contracts.Failure{Check: "Tests", Expected: "Every test passes.", Happened: "“pays in parts” failed", Tried: []string{}}
		}
		cmd.Commit, cmd.TestRuns = nil, &[]contracts.TestRun{run}
		a.handIn(d, cmd)
		if got := *a.ticketNow(ticket.Id).Repositories[0].Commit; got != before {
			t.Fatal("a check has saved something")
		}
		return a.conflict(ticket.Id)
	}

	if got := try(contracts.CheckOutcomeFailed); got.Check.State != contracts.ConflictCheckStateFailed || got.Check.Run == nil || !got.MayCheck ||
		!slices.Equal(keysOf(a.card(contracts.DecisionKindConflict)), []string{"builder"}) {
		t.Fatalf("%+v", got.Check)
	}
	if got := try(contracts.CheckOutcomePassed); got.Check.State != contracts.ConflictCheckStatePassed {
		t.Fatalf("%+v", got.Check)
	}
	card = a.card(contracts.DecisionKindConflict)
	if !slices.Equal(keysOf(card), []string{"builder", "hand"}) {
		t.Fatal(keysOf(card))
	}
	a.answer(card, "hand")
	d := a.take("mac")
	if d.StageRun.Stage != contracts.StageKeyBuild || d.Job.SettledOnly == nil || a.material(d).Settle.Files == nil {
		t.Fatalf("%+v", d.Job)
	}
	a.handIn(d, a.result(d))
	if next := a.take("mac"); next.StageRun.Stage != contracts.StageKeyReview {
		t.Fatalf("not reviewed: %+v", next.StageRun)
	}
	if got := a.ticketNow(ticket.Id); *got.Repositories[0].Commit == before || !slices.Contains(got.CodeAuthorIds, a.me.Id) {
		t.Fatalf("%+v", got)
	}
}

func TestAConflictIsForgottenWhenMainMovesOn(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.accepted(a.repo.Id)
	a.collides(a.take("mac"), hit("a.ts", contracts.ConflictKindMeaning))
	card := a.card(contracts.DecisionKindConflict)
	card.State = contracts.DecisionStateVoid
	testkit.Save(t, a.store, &card)
	pause := contracts.PauseCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/pause", pause), 200)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/continue",
		contracts.ContinueCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}), 200)
	d := a.take("mac")
	if d.StageRun.Stage != contracts.StageKeyRelease || d.Job.SettledOnly != nil {
		t.Fatalf("%+v", d.Job)
	}
	a.handIn(d, a.result(d))
	if !a.ticketNow(ticket.Id).Repositories[0].Merged {
		t.Fatal("not merged")
	}
}

func TestOnlyAFailedMergeHasAConflict(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathExact, a.repo.Id)
	d := a.take("mac")
	cmd := a.result(d)
	cmd.Conflict = &contracts.MergeConflict{RepositoryId: a.repo.Id, Main: mainNow, Files: []contracts.ConflictFile{hit("a.ts", contracts.ConflictKindImports)}}
	refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	a.handIn(d, a.result(d))
	a.work()
	a.yes(contracts.DecisionKindAccept)
	d = a.take("mac")
	for name, change := range map[string]func(*contracts.MergeConflict){
		"another repository": func(c *contracts.MergeConflict) { c.RepositoryId = "other" },
		"no commit":          func(c *contracts.MergeConflict) { c.Main = "main" },
		"no file":            func(c *contracts.MergeConflict) { c.Files = nil },
		"a file outside":     func(c *contracts.MergeConflict) { c.Files[0].Path = "../a" },
	} {
		cmd := a.collision(d, hit("a.ts", contracts.ConflictKindImports))
		change(cmd.Conflict)
		if r := a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token); r.status != 400 {
			t.Errorf("%s: %d", name, r.status)
		}
	}
}
