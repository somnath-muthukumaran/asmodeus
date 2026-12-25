package api

import (
	"bytes"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestStart(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	if idea.State != contracts.IdeaStateDraft || idea.Number != "IDEA-1" || idea.OwnerId != e.me.Id {
		t.Fatalf("new idea: %+v", idea)
	}

	answer := e.twice("/commands/start", startCommand(contracts.ItemKindIdea, idea.Id))
	if answer.Effect != contracts.EffectDone {
		t.Fatalf("effect %s", answer.Effect)
	}
	runs := e.stageRuns(contracts.ItemKindIdea, idea.Id)
	if len(runs) != 1 || runs[0].Stage != contracts.StageKeyDiscovery || runs[0].State != contracts.StageRunStateWaiting {
		t.Fatalf("runs %+v", runs)
	}
	jobs := testkit.List[contracts.Job](t, e.store)
	if len(jobs) != 1 || jobs[0].StartCommits[0].Commit != "abc123" || jobs[0].RepositoryId != nil {
		t.Fatalf("jobs %+v", jobs)
	}
	if got := testkit.Get[contracts.Idea](t, e.store, idea.Id); got.State != contracts.IdeaStateDiscovery {
		t.Fatalf("state %s", got.State)
	}
	// Another command for work that already runs.
	if again := e.begin(contracts.ItemKindIdea, idea.Id); again.Effect != contracts.EffectNothing || e.count() != 3 {
		t.Fatalf("again %+v", again)
	}
	// The same commandId with other content.
	cmd := startCommand(contracts.ItemKindIdea, idea.Id)
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/start", cmd), 200)
	cmd.ItemId = e.idea("Other").Id
	refused(t, e.send("POST", "/commands/start", cmd), 400, contracts.ErrorCodeInvalid)

	refused(t, e.send("POST", "/commands/start", startCommand(contracts.ItemKindIdea, "missing")), 404, contracts.ErrorCodeNotFound)
	done := e.idea("Done")
	stored := testkit.Get[contracts.Idea](t, e.store, done.Id)
	stored.State = contracts.IdeaStateNew
	testkit.Save(t, e.store, &stored)
	for _, state := range []contracts.IdeaState{contracts.IdeaStateDiscovery, contracts.IdeaStateArchived} {
		stored.State = state
		testkit.Save(t, e.store, &stored)
	}
	refused(t, e.send("POST", "/commands/start", startCommand(contracts.ItemKindIdea, done.Id)), 409, contracts.ErrorCodeWrongStep)
}

func TestStartStages(t *testing.T) {
	e := newEnv(t)
	ticket := e.ticket("")
	if ticket.Number != "PAY-1" || ticket.State != contracts.TicketStateReadyForPlan {
		t.Fatalf("ticket %+v", ticket)
	}
	e.begin(contracts.ItemKindTicket, ticket.Id)
	if got := testkit.Get[contracts.Ticket](t, e.store, ticket.Id); got.State != contracts.TicketStateDevPlan {
		t.Fatalf("state %s", got.State)
	}

	// Stages that the strategy switches off are kept as skipped.
	e.app, _ = testkit.App(t, e.store, "PRO", "prototype")
	quick := e.ticket("")
	e.begin(contracts.ItemKindTicket, quick.Id)
	runs := e.stageRuns(contracts.ItemKindTicket, quick.Id)
	if len(runs) != 3 || runs[0].Stage != contracts.StageKeyPlan || runs[0].State != contracts.StageRunStateSkipped ||
		runs[1].Stage != contracts.StageKeyTests || runs[1].State != contracts.StageRunStateSkipped ||
		runs[2].Stage != contracts.StageKeyBuild || runs[2].State != contracts.StageRunStateWaiting {
		t.Fatalf("runs %+v", runs)
	}
	if got := testkit.Get[contracts.Ticket](t, e.store, quick.Id); got.State != contracts.TicketStateInDev {
		t.Fatalf("state %s", got.State)
	}
	// Without documents, an idea becomes a note and one ticket at once.
	idea := e.idea("No stages")
	e.begin(contracts.ItemKindIdea, idea.Id)
	if got := testkit.Get[contracts.Idea](t, e.store, idea.Id); got.State != contracts.IdeaStateInBuild {
		t.Fatalf("state %s", got.State)
	}
}

func TestStartOnAfterPartOfTheWay(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Only what")
	until := contracts.IdeaUntilWhat
	cmd := startCommand(contracts.ItemKindIdea, idea.Id)
	cmd.Until = &until
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/start", cmd), 200)

	// The engine ends the two stages.
	finish := func(run contracts.StageRun) {
		for _, state := range []contracts.StageRunState{contracts.StageRunStateRunning, contracts.StageRunStateChecking, contracts.StageRunStateDone} {
			run.State = state
			testkit.Save(t, e.store, &run)
		}
	}
	finish(e.stageRuns(contracts.ItemKindIdea, idea.Id)[0])
	prd := e.stageRuns(contracts.ItemKindIdea, idea.Id)[0]
	prd.Id, prd.Revision, prd.Stage, prd.State = "", 0, contracts.StageKeyPrd, contracts.StageRunStateWaiting
	testkit.Save(t, e.store, &prd)
	finish(prd)
	stored := testkit.Get[contracts.Idea](t, e.store, idea.Id)
	for _, state := range []contracts.IdeaState{contracts.IdeaStateRequirements, contracts.IdeaStateScreenMap, contracts.IdeaStateScreens, contracts.IdeaStateSplit, contracts.IdeaStateInBuild, contracts.IdeaStateDone} {
		stored.State = state
		testkit.Save(t, e.store, &stored)
	}

	screens := true
	stored = testkit.Get[contracts.Idea](t, e.store, idea.Id)
	stored.ScreensChange = &screens
	testkit.Save(t, e.store, &stored)

	same := startCommand(contracts.ItemKindIdea, idea.Id)
	same.Until = &until
	refused(t, e.send("POST", "/commands/start", same), 409, contracts.ErrorCodeWrongStep)

	e.begin(contracts.ItemKindIdea, idea.Id)
	got := testkit.Get[contracts.Idea](t, e.store, idea.Id)
	runs := e.stageRuns(contracts.ItemKindIdea, idea.Id)
	if got.Until != nil || got.State != contracts.IdeaStateScreenMap || runs[len(runs)-1].Stage != contracts.StageKeyMap {
		t.Fatalf("%+v %+v", got, runs)
	}
}

func TestCancelAndStartAgain(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	ticket := e.ticket(idea.Id)
	inMain := e.ticket(idea.Id)
	stored := testkit.Get[contracts.Ticket](t, e.store, inMain.Id)
	stored.Repositories = []contracts.TicketRepository{{RepositoryId: e.repo.Id, Branch: "b", Merged: true}}
	testkit.Save(t, e.store, &stored)
	task := contracts.Task{
		Number: "PAY-1-BE.T1", TicketId: ticket.Id, Part: "BE", RepositoryId: e.repo.Id, State: contracts.TaskStateNotStarted,
		Files: []string{}, DependsOnIds: []string{}, AgreementIds: []string{}, Flags: []contracts.Flag{},
	}
	testkit.Save(t, e.store, &task)
	e.begin(contracts.ItemKindIdea, idea.Id)
	e.begin(contracts.ItemKindTicket, ticket.Id)
	card := testkit.Card(t, e.store, contracts.DecisionKindWhat, contracts.ItemKindIdea, idea.Id, []contracts.Role{contracts.RoleProduct})

	cmd := contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}
	answer := e.twice("/commands/cancel", cmd)
	if answer.Effect != contracts.EffectDone || len(answer.VoidedDecisionIds) != 1 || answer.VoidedDecisionIds[0] != card.Id {
		t.Fatalf("answer %+v", answer)
	}
	if testkit.Get[contracts.Idea](t, e.store, idea.Id).State != contracts.IdeaStateCancelled ||
		testkit.Get[contracts.Ticket](t, e.store, ticket.Id).State != contracts.TicketStateCancelled ||
		testkit.Get[contracts.Ticket](t, e.store, inMain.Id).State != contracts.TicketStateReadyForPlan ||
		testkit.Get[contracts.Task](t, e.store, task.Id).State != contracts.TaskStateStopped {
		t.Fatal("not everything below was cancelled")
	}
	for _, job := range testkit.List[contracts.Job](t, e.store) {
		if job.End == nil || *job.End != contracts.JobEndCancelled {
			t.Fatalf("job %+v", job)
		}
	}
	for _, run := range testkit.List[contracts.StageRun](t, e.store) {
		if run.State != contracts.StageRunStateDone || !run.SentBack || *run.Reason != "Cancelled" {
			t.Fatalf("run %+v", run)
		}
	}
	cmd.CommandId = id()
	if again := want[contracts.CommandAnswer](t, e.send("POST", "/commands/cancel", cmd), 200); again.Effect != contracts.EffectNothing {
		t.Fatalf("again %+v", again)
	}
	draft := contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: e.idea("Draft").Id}
	refused(t, e.send("POST", "/commands/cancel", draft), 409, contracts.ErrorCodeWrongStep)
	main := contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: inMain.Id}
	refused(t, e.send("POST", "/commands/cancel", main), 409, contracts.ErrorCodeWrongStep)

	// Starting again takes a new attempt of the stage that was cancelled.
	e.begin(contracts.ItemKindIdea, idea.Id)
	e.begin(contracts.ItemKindTicket, ticket.Id)
	if testkit.Get[contracts.Idea](t, e.store, idea.Id).State != contracts.IdeaStateDiscovery ||
		testkit.Get[contracts.Ticket](t, e.store, ticket.Id).State != contracts.TicketStateDevPlan {
		t.Fatal("did not go on")
	}
	runs := e.stageRuns(contracts.ItemKindTicket, ticket.Id)
	if len(runs) != 2 || runs[1].Attempt != 2 || runs[1].State != contracts.StageRunStateWaiting {
		t.Fatalf("runs %+v", runs)
	}
}

func TestStartAgainFromAnotherState(t *testing.T) {
	e := newEnv(t)
	// Declined goes over new.
	idea := e.idea("Declined")
	stored := testkit.Get[contracts.Idea](t, e.store, idea.Id)
	for _, state := range []contracts.IdeaState{contracts.IdeaStateNew, contracts.IdeaStateDeclined} {
		stored.State = state
		testkit.Save(t, e.store, &stored)
	}
	before := e.latest()
	e.begin(contracts.ItemKindIdea, idea.Id)
	events, err := e.store.Events(before, 100)
	if err != nil {
		t.Fatal(err)
	}
	var states []string
	for _, event := range events {
		if event.Object == contracts.ObjectKindIdea {
			states = append(states, *event.After)
		}
	}
	if strings.Join(states, " ") != "new discovery" {
		t.Fatalf("states %v", states)
	}
	// Cancelled before any work goes over the state it came from.
	ticket := e.ticket("")
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/cancel",
		contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}), 200)
	e.begin(contracts.ItemKindTicket, ticket.Id)
	if got := testkit.Get[contracts.Ticket](t, e.store, ticket.Id); got.State != contracts.TicketStateDevPlan {
		t.Fatalf("state %s", got.State)
	}
}

func (e *env) startNow(cardID string) contracts.CommandAnswer {
	e.t.Helper()
	cmd := contracts.StartNowCommand{CommandId: id(), DecisionId: cardID}
	return want[contracts.CommandAnswer](e.t, e.send("POST", "/commands/start-now", cmd), 200)
}

func seen(card contracts.Decision) contracts.DecideCommand {
	return contracts.DecideCommand{
		CommandId: id(), DecisionId: card.Id, Answer: "yes", Versions: card.Versions, Commits: card.Commits,
	}
}

func TestDecideAndTakeBack(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, idea.Id, "old")
	card := testkit.Card(t, e.store, contracts.DecisionKindWhat, contracts.ItemKindIdea, idea.Id, []contracts.Role{contracts.RoleProduct}, document)

	stale := seen(card)
	stale.Versions = []contracts.DocumentRef{}
	refused(t, e.send("POST", "/commands/decide", stale), 409, contracts.ErrorCodeOutOfDate)
	// A refused command is judged again with the same commandId.
	stale.Versions = card.Versions
	answer := e.twice("/commands/decide", stale)
	if answer.Decision.State != contracts.DecisionStateDone || len(answer.Decision.Signatures) != 1 || *answer.Decision.Answer != "yes" {
		t.Fatalf("answer %+v", answer.Decision)
	}
	if again := want[contracts.CommandAnswer](t, e.send("POST", "/commands/decide", seen(card)), 200); again.Effect != contracts.EffectNothing {
		t.Fatalf("again %+v", again)
	}

	takeBack := contracts.TakeBackCommand{CommandId: id(), DecisionId: &card.Id}
	taken := e.twice("/commands/take-back", takeBack)
	if taken.Decision.State != contracts.DecisionStateWaiting || len(taken.Decision.Signatures) != 0 || taken.Decision.Answer != nil {
		t.Fatalf("taken back %+v", taken.Decision)
	}
	refused(t, e.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), DecisionId: &card.Id}), 409, contracts.ErrorCodeWrongStep)

	want[contracts.CommandAnswer](t, e.send("POST", "/commands/decide", seen(card)), 200)
	e.offset.Store(int64(11 * time.Second))
	refused(t, e.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), DecisionId: &card.Id}), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id()}), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), DecisionId: &card.Id, TicketId: &card.Id}), 400, contracts.ErrorCodeInvalid)
}

func TestDecideRefused(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, idea.Id, "old")
	document.AuthorId = &e.me.Id
	testkit.Save(t, e.store, &document)
	testkit.Person(t, e.store, "Pia", contracts.RoleProduct)
	card := testkit.Card(t, e.store, contracts.DecisionKindWhat, contracts.ItemKindIdea, idea.Id, []contracts.Role{contracts.RoleProduct}, document)
	refused(t, e.send("POST", "/commands/decide", seen(card)), 403, contracts.ErrorCodeNotAllowed)
}

func TestSendBack(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	ticket := e.ticket(idea.Id)
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, idea.Id, "old")
	what := testkit.Card(t, e.store, contracts.DecisionKindWhat, contracts.ItemKindIdea, idea.Id, []contracts.Role{contracts.RoleProduct}, document)
	plan := testkit.Card(t, e.store, contracts.DecisionKindPlanPrice, contracts.ItemKindTicket, ticket.Id, []contracts.Role{contracts.RoleLead}, document)

	cmd := contracts.SendBackCommand{CommandId: id(), DecisionId: what.Id, Note: " ", Versions: what.Versions, Commits: what.Commits}
	refused(t, e.send("POST", "/commands/send-back", cmd), 400, contracts.ErrorCodeInvalid)
	cmd.Note = "Say who it is for."
	answer := e.twice("/commands/send-back", cmd)
	if answer.Decision.State != contracts.DecisionStateSentBack || len(answer.Decision.Signatures) != 1 {
		t.Fatalf("answer %+v", answer)
	}
	// Nothing follows until the time to take it back is over.
	if testkit.Get[contracts.Decision](t, e.store, plan.Id).State != contracts.DecisionStateWaiting {
		t.Fatal("voided too early")
	}
	e.startNow(what.Id)
	if testkit.Get[contracts.Decision](t, e.store, plan.Id).State != contracts.DecisionStateVoid {
		t.Fatal("not voided")
	}
	cmd.CommandId, cmd.DecisionId = id(), plan.Id
	refused(t, e.send("POST", "/commands/send-back", cmd), 409, contracts.ErrorCodeOutOfDate)
}

func TestTakeBackTicket(t *testing.T) {
	e := newEnv(t)
	ticket := e.ticket("")
	cmd := contracts.TakeBackCommand{CommandId: id(), TicketId: &ticket.Id}
	refused(t, e.send("POST", "/commands/take-back", cmd), 409, contracts.ErrorCodeWrongStep)

	stored := testkit.Get[contracts.Ticket](t, e.store, ticket.Id)
	stored.Repositories = []contracts.TicketRepository{{RepositoryId: e.repo.Id, Branch: "b", Merged: true}}
	for _, state := range []contracts.TicketState{contracts.TicketStateDevPlan, contracts.TicketStateInDev, contracts.TicketStateInReview, contracts.TicketStateInTest, contracts.TicketStateReadyToRelease} {
		stored.State = state
		testkit.Save(t, e.store, &stored)
	}
	answer := e.twice("/commands/take-back", cmd)
	runs := e.stageRuns(contracts.ItemKindTicket, ticket.Id)
	if answer.Effect != contracts.EffectDone || len(runs) != 1 || runs[0].Stage != contracts.StageKeyRelease ||
		testkit.Get[contracts.Ticket](t, e.store, ticket.Id).State != contracts.TicketStateInTest ||
		len(testkit.List[contracts.Job](t, e.store)) != 1 {
		t.Fatalf("%+v %+v", answer, runs)
	}
	cmd.CommandId = id()
	if again := want[contracts.CommandAnswer](t, e.send("POST", "/commands/take-back", cmd), 200); again.Effect != contracts.EffectNothing {
		t.Fatalf("again %+v", again)
	}
}

func TestPauseAndContinue(t *testing.T) {
	e := newEnv(t)
	ticket := e.ticket("")
	e.begin(contracts.ItemKindTicket, ticket.Id)
	pause := contracts.PauseCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}
	if answer := e.twice("/commands/pause", pause); answer.Effect != contracts.EffectDone {
		t.Fatalf("pause %+v", answer)
	}
	flags := testkit.Get[contracts.Ticket](t, e.store, ticket.Id).Flags
	if len(flags) != 1 || flags[0].Kind != contracts.FlagKindPaused || *flags[0].ClearedBy.PersonId != e.me.Id {
		t.Fatalf("flags %+v", flags)
	}
	if r := e.send("POST", "/jobs/take", takeCommand("mac")); r.status != 204 {
		t.Fatalf("a paused job was taken: %d", r.status)
	}
	cont := contracts.ContinueCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}
	if answer := e.twice("/commands/continue", cont); answer.Effect != contracts.EffectDone {
		t.Fatalf("continue %+v", answer)
	}
	if len(testkit.Get[contracts.Ticket](t, e.store, ticket.Id).Flags) != 0 {
		t.Fatal("still paused")
	}
	cont.CommandId = id()
	if answer := want[contracts.CommandAnswer](t, e.send("POST", "/commands/continue", cont), 200); answer.Effect != contracts.EffectNothing {
		t.Fatalf("continue again %+v", answer)
	}
	e.take("mac")
	idea := e.idea("Draft")
	refused(t, e.send("POST", "/commands/pause", contracts.PauseCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.send("POST", "/commands/continue", contracts.ContinueCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}), 409, contracts.ErrorCodeWrongStep)
}

func TestStopAndContinueATask(t *testing.T) {
	e := newEnv(t)
	ticket := e.ticket("")
	e.begin(contracts.ItemKindTicket, ticket.Id)
	build := e.stageRuns(contracts.ItemKindTicket, ticket.Id)[0]
	build.Id, build.Revision, build.Stage = "", 0, contracts.StageKeyBuild
	testkit.Save(t, e.store, &build)
	task := contracts.Task{
		Number: "PAY-1-BE.T1", TicketId: ticket.Id, Part: "BE", RepositoryId: e.repo.Id, State: contracts.TaskStateNotStarted,
		Files: []string{}, DependsOnIds: []string{}, AgreementIds: []string{}, Flags: []contracts.Flag{},
	}
	testkit.Save(t, e.store, &task)
	stop := contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindTask, ItemId: task.Id}
	e.twice("/commands/cancel", stop)
	cont := contracts.ContinueCommand{CommandId: id(), ItemKind: contracts.ItemKindTask, ItemId: task.Id}
	e.twice("/commands/continue", cont)
	jobs := testkit.List[contracts.Job](t, e.store)
	last := jobs[len(jobs)-1]
	if testkit.Get[contracts.Task](t, e.store, task.Id).State != contracts.TaskStateWorking ||
		last.TaskId == nil || *last.TaskId != task.Id || last.StageRunId != build.Id {
		t.Fatalf("job %+v", last)
	}
}

func TestChangeDocument(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	e.begin(contracts.ItemKindIdea, idea.Id)
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, idea.Id, "old")
	document.Type = contracts.DocumentTypeBrief
	testkit.Save(t, e.store, &document)
	for _, state := range []contracts.DocumentState{contracts.DocumentStateInReview, contracts.DocumentStateSigned} {
		document.State = state
		testkit.Save(t, e.store, &document)
	}
	card := testkit.Card(t, e.store, contracts.DecisionKindWhat, contracts.ItemKindIdea, idea.Id, []contracts.Role{contracts.RoleProduct}, document)

	// A job that runs and a merge that waits have both read the old text.
	reads := []contracts.DocumentRef{{DocumentId: document.Id, Version: 1, Fingerprint: document.Fingerprint}}
	taken := e.take("mac")
	run := e.stageRuns(contracts.ItemKindIdea, idea.Id)[0]
	if !slices.Equal(run.Reads, reads) {
		t.Fatalf("reads %+v", run.Reads)
	}
	release := run
	release.Id, release.Revision, release.Stage, release.State = "", 0, contracts.StageKeyRelease, contracts.StageRunStateWaiting
	testkit.Save(t, e.store, &release)
	merge := contracts.Job{
		StageRunId: release.Id, Attempt: 1, Size: contracts.ModelSizeStandard,
		Failures: []contracts.Failure{}, StartCommits: []contracts.RepositoryCommit{},
	}
	testkit.Save(t, e.store, &merge)

	cmd := contracts.ChangeDocumentCommand{CommandId: id(), DocumentId: document.Id, Revision: document.Revision, Content: "new"}
	answer := e.twice("/commands/change-document", cmd)
	got := want[contracts.Document](t, e.send("GET", "/documents/"+document.Id, nil), 200)
	if got.Version != 2 || got.State != contracts.DocumentStateWriting || *got.Content != "new" || *got.AuthorId != e.me.Id || len(got.Fingerprint) != 64 {
		t.Fatalf("document %+v", got)
	}
	if len(answer.VoidedDecisionIds) != 1 || answer.VoidedDecisionIds[0] != card.Id {
		t.Fatalf("voided %v", answer.VoidedDecisionIds)
	}
	if !testkit.Get[contracts.Job](t, e.store, taken.Job.Id).OutOfDate {
		t.Fatal("the job that runs is not out of date")
	}
	if ended := testkit.Get[contracts.StageRun](t, e.store, release.Id); !ended.SentBack || ended.State != contracts.StageRunStateDone {
		t.Fatalf("merge %+v", ended)
	}
	if end := testkit.Get[contracts.Job](t, e.store, merge.Id).End; end == nil || *end != contracts.JobEndCancelled {
		t.Fatal("the job of the merge goes on")
	}
	// The result of the old reading does not replace the text of the person.
	handed := handInCommand(taken)
	handed.Documents[0].Type = contracts.DocumentTypeBrief
	result := want[contracts.CommandAnswer](t, e.send("POST", "/commands/hand-in", handed, "Job-Token", taken.Token), 200)
	if !*result.OutOfDate || *testkit.Get[contracts.Document](t, e.store, document.Id).Content != "new" {
		t.Fatalf("result %+v", result)
	}

	list := want[[]contracts.Document](t, e.send("GET", "/documents?itemKind=idea&itemId="+idea.Id, nil), 200)
	if len(list) != 1 || list[0].Content != nil {
		t.Fatalf("list %+v", list)
	}
}

func TestSecondSaveOfADocument(t *testing.T) {
	e := newEnv(t)
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, e.idea("x").Id, "old")
	cmd := contracts.ChangeDocumentCommand{CommandId: id(), DocumentId: document.Id, Revision: document.Revision, Content: "first"}
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/change-document", cmd), 200)
	cmd.CommandId, cmd.Content = id(), "second"
	conflict := want[struct {
		Code  contracts.ErrorCode
		Sent  contracts.ChangeDocumentCommand
		Saved contracts.Document
	}](t, e.send("POST", "/commands/change-document", cmd), 409)
	if conflict.Code != contracts.ErrorCodeConflict || conflict.Sent.Content != "second" || *conflict.Saved.Content != "first" {
		t.Fatalf("conflict %+v", conflict)
	}
	if *testkit.Get[contracts.Document](t, e.store, document.Id).Content != "first" {
		t.Fatal("the first text is gone")
	}
}

func TestSameCommandAtOnce(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	cmd := startCommand(contracts.ItemKindIdea, idea.Id)
	answers := make([]response, 20)
	var group sync.WaitGroup
	for i := range answers {
		group.Go(func() { answers[i] = e.send("POST", "/commands/start", cmd) })
	}
	group.Wait()
	for _, a := range answers {
		if a.status != 200 || !bytes.Equal(a.body, answers[0].body) {
			t.Fatalf("%d %s", a.status, a.body)
		}
	}
	if len(testkit.List[contracts.Job](t, e.store)) != 1 || len(e.stageRuns(contracts.ItemKindIdea, idea.Id)) != 1 {
		t.Fatal("done more than once")
	}
}
