package api

import (
	"slices"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) changes(ticket string) contracts.TicketChanges {
	e.t.Helper()
	return want[contracts.TicketChanges](e.t, e.send("GET", "/tickets/"+ticket+"/changes", nil), 200)
}

func TestTheCodeOfATicket(t *testing.T) {
	a, d := buildingCode(t)
	ticket := d.StageRun.ItemId
	if got := a.changes(ticket); got.State != contracts.TicketChangesStateWriting || len(got.Jobs) != 0 || got.Summary != nil {
		t.Fatalf("%+v", got)
	}
	repository := testkit.Get[contracts.Repository](t, a.store, a.repo.Id)
	repository.ProtectedFiles = []string{"config/prod.yml"}
	testkit.Save(t, a.store, &repository)

	first := a.saved(d, "c1", file("a.go", "@@ -0,0 +1 @@\n+one\n"))
	second := a.saved(d, "c2", file("a.go", "@@ -0,0 +1,2 @@\n+one\n+two\n", "@@ -1 +1,2 @@\n one\n+two\n"),
		file("AGENTS.md"), file("config/prod.yml"), file(".env"))
	got := a.changes(ticket)
	if len(got.Jobs) != 1 || len(got.Jobs[0].Checkpoints) != 2 || got.Jobs[0].Part == nil || got.Jobs[0].NotReachable != nil ||
		got.Jobs[0].State != contracts.RunStateWorking {
		t.Fatalf("%+v", got.Jobs)
	}
	var protected []string
	for _, p := range got.Protected {
		protected = append(protected, p.Path)
		if !slices.Equal(p.MayApprove, []contracts.Role{contracts.RoleLead}) {
			t.Fatal(p.MayApprove)
		}
	}
	if !slices.Equal(protected, []string{"AGENTS.md", "config/prod.yml", ".env"}) {
		t.Fatal(protected)
	}
	// The rule of the app says who approves.
	app := testkit.Get[contracts.App](t, a.store, a.app.Id)
	app.DecisionRules = &map[string]contracts.RoleRule{"file": {Roles: []contracts.Role{contracts.RoleQa}, Rule: "one is enough"}}
	testkit.Save(t, a.store, &app)
	if got := a.changes(ticket); !slices.Equal(got.Protected[0].MayApprove, []contracts.Role{contracts.RoleQa}) {
		t.Fatal(got.Protected[0].MayApprove)
	}

	address := "/tickets/" + ticket + "/changes/file?path=a.go&checkpoint="
	lines := func(query string) *string {
		return want[contracts.FileChange](t, a.send("GET", address+query, nil), 200).Patch
	}
	if got := lines(second.Id); *got != "@@ -0,0 +1,2 @@\n+one\n+two\n" {
		t.Fatal(*got)
	}
	if got := lines(second.Id + "&since=" + first.Id); *got != "@@ -1 +1,2 @@\n one\n+two\n" {
		t.Fatal(*got)
	}
	if got := lines(first.Id); *got != "@@ -0,0 +1 @@\n+one\n" {
		t.Fatal(*got)
	}
	third := a.saved(d, "c3", file("a.go", "@@ -0,0 +1 @@\n+one\n"))
	if got := lines(third.Id + "&since=" + second.Id); got != nil {
		t.Fatal(*got)
	}
	for _, query := range []string{third.Id + "&since=" + first.Id, second.Id + "&since=" + second.Id} {
		refused(t, a.send("GET", address+query, nil), 400, contracts.ErrorCodeInvalid)
	}
	for _, query := range []string{"none", d.Job.Id + ".9", d.Job.Id + ".01", second.Id + "&since=" + d.Job.Id + ".9"} {
		refused(t, a.send("GET", address+query, nil), 404, contracts.ErrorCodeNotFound)
	}
	refused(t, a.send("GET", "/tickets/"+ticket+"/changes/file?checkpoint="+third.Id, nil), 400, contracts.ErrorCodeInvalid)
	refused(t, a.send("GET", "/tickets/"+ticket+"/changes/file?path=b.go&checkpoint="+third.Id, nil), 404, contracts.ErrorCodeNotFound)
	refused(t, a.send("GET", "/tickets/none/changes", nil), 404, contracts.ErrorCodeNotFound)

	// A checkpoint of one ticket is not read through another one.
	other := a.ticket("")
	refused(t, a.send("GET", "/tickets/"+other.Id+"/changes/file?path=a.go&checkpoint="+second.Id, nil), 404, contracts.ErrorCodeNotFound)

	// Its computer is gone, unless the work is only paused.
	a.offset.Store(int64(time.Hour))
	if got := a.changes(ticket); got.Jobs[0].NotReachable == nil || !*got.Jobs[0].NotReachable {
		t.Fatalf("%+v", got.Jobs[0])
	}
	pause := contracts.PauseCommand{CommandId: id(), ItemKind: "ticket", ItemId: ticket}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/pause", pause), 200)
	if got := a.changes(ticket); got.Jobs[0].NotReachable != nil {
		t.Fatal("paused")
	}
}

func TestWhatTheReviewSaysAboutTheCode(t *testing.T) {
	a := newAgents(t, "production")
	a.split()
	line := 12
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		switch d.StageRun.Stage {
		case contracts.StageKeyBuild:
			cmd.Handover.Done = []string{"Added paying in parts"}
		case contracts.StageKeyReview:
			cmd.Handover.Done = []string{"Read the change"}
			place, gone := "a.go:12", "old.go:3"
			cmd.Findings = &[]contracts.Finding{{Text: "A name is unclear", Place: &place}, {Text: "Elsewhere", Place: &gone}}
		}
	}
	var ticket string
	for range 200 {
		d := a.take("mac")
		if d.StageRun.Stage == contracts.StageKeyBuild {
			a.saved(d, "c-"+d.Job.Id, file("a.go"))
			ticket = d.StageRun.ItemId
		}
		a.handIn(d, a.result(d))
		if d.StageRun.Stage == contracts.StageKeyTesting {
			break
		}
	}
	got := a.changes(ticket)
	if got.Summary == nil || got.Summary.OutOfDate || len(got.Summary.Lines) == 0 || got.Summary.Lines[0] != "Read the change" {
		t.Fatalf("%+v", got.Summary)
	}
	if len(got.Findings) < 2 || *got.Findings[0].Path != "a.go" || *got.Findings[0].Line != line || got.Findings[1].Path != nil {
		t.Fatalf("%+v", got.Findings)
	}
	if got.State != contracts.TicketChangesStateReady || got.DecisionId == nil || len(got.Jobs) == 0 ||
		!slices.Equal(got.Jobs[0].Done, []string{"Added paying in parts"}) {
		t.Fatalf("%s %+v", got.State, got.Jobs)
	}

	stored := testkit.Get[contracts.Ticket](t, a.store, ticket)
	newer := "newer"
	stored.Repositories[0].Commit = &newer
	testkit.Save(t, a.store, &stored)
	if got := a.changes(ticket); !got.Summary.OutOfDate {
		t.Fatal("the code changed")
	}

	card := testkit.Get[contracts.Decision](t, a.store, *got.DecisionId)
	conflict := testkit.Card(t, a.store, contracts.DecisionKindConflict, contracts.ItemKindTicket, ticket, card.MayDecide)
	if got := a.changes(ticket); got.State != contracts.TicketChangesStateConflict || *got.DecisionId != conflict.Id {
		t.Fatal(got.State)
	}
	conflict.State = contracts.DecisionStateVoid
	testkit.Save(t, a.store, &conflict)
	// The latest answer about the code counts.
	next := card
	for _, one := range []struct {
		state    contracts.TicketChangesState
		answered contracts.DecisionState
	}{
		{contracts.TicketChangesStateChangesAsked, contracts.DecisionStateSentBack},
		{contracts.TicketChangesStateAccepted, contracts.DecisionStateDone},
	} {
		next = testkit.Card(t, a.store, contracts.DecisionKindAccept, contracts.ItemKindTicket, ticket, card.MayDecide)
		if card.State != contracts.DecisionStateVoid {
			card.State = contracts.DecisionStateVoid
			testkit.Save(t, a.store, &card)
		}
		next.State = one.answered
		next.Commits = []contracts.RepositoryCommit{{RepositoryId: stored.Repositories[0].RepositoryId, Commit: newer}}
		testkit.Save(t, a.store, &next)
		if got := a.changes(ticket); got.State != one.state {
			t.Fatal(got.State, "not", one.state)
		}
	}
}

// Work of another task is not shown as that of this one, and what an earlier
// round saved stays until the next one saves.
func TestTheCodeOfSeveralRounds(t *testing.T) {
	a, d := buildingCode(t)
	ticket := d.StageRun.ItemId
	names := func() (all []string) {
		for _, job := range a.changes(ticket).Jobs {
			for _, f := range job.Checkpoints[len(job.Checkpoints)-1].Files {
				all = append(all, f.Path)
			}
		}
		return all
	}
	before := file("before.go")
	before.Own = false
	a.saved(d, "c1", file("a.go"), before)
	if got := names(); !slices.Equal(got, []string{"a.go"}) {
		t.Fatal(got)
	}

	run := testkit.Get[contracts.StageRun](t, a.store, d.StageRun.Id)
	run.Id, run.Revision, run.Attempt = "", 0, run.Attempt+1
	state := run.State
	run.State = contracts.StageRunStateWaiting
	testkit.Save(t, a.store, &run)
	run.State = state
	testkit.Save(t, a.store, &run)
	job := testkit.Get[contracts.Job](t, a.store, d.Job.Id)
	job.Id, job.Revision, job.StageRunId = "", 0, run.Id
	testkit.Save(t, a.store, &job)
	if got := names(); !slices.Equal(got, []string{"a.go"}) {
		t.Fatalf("a new round begins with %v", got)
	}

	// The second round changed only b.go, on top of the first.
	d.Job.Id = job.Id
	err := a.store.Step(t.Context(), func(tx store.Tx) error { return tx.SetJobToken(job.Id, work.Hash(d.Token)) })
	if err != nil {
		t.Fatal(err)
	}
	earlier := file("a.go")
	earlier.Own = false
	a.saved(d, "c2", earlier, file("b.go"), before)
	got := a.changes(ticket)
	if len(got.Jobs) != 1 || got.Jobs[0].JobId != job.Id || !slices.Equal(names(), []string{"a.go", "b.go"}) {
		t.Fatalf("%+v", got.Jobs)
	}
}
