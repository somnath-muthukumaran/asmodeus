package api

import (
	"slices"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestTakeJob(t *testing.T) {
	e := newEnv(t)
	take := takeCommand("mac")
	if r := e.send("POST", "/jobs/take", take); r.status != 204 || len(r.body) != 0 {
		t.Fatalf("%d %s", r.status, r.body)
	}
	old := take
	old.Versions.Rules = "0"
	refused(t, e.send("POST", "/jobs/take", old), 409, contracts.ErrorCodeRunnerOutOfDate)

	first, second := e.ticket(""), e.ticket("")
	e.begin(contracts.ItemKindTicket, first.Id)
	e.begin(contracts.ItemKindTicket, second.Id)
	one := e.take("mac")
	again := e.take("mac")
	other := e.take("linux")
	if one.Job.Id != again.Job.Id || again.Job.Delivery != 2 || one.Token == again.Token || other.Job.Id == one.Job.Id || one.Job.LeaseUntil == nil {
		t.Fatalf("%+v %+v %+v", one, again, other)
	}
	if r := e.send("POST", "/jobs/take", takeCommand("mac", one.Job.Id)); r.status != 204 {
		t.Fatalf("a job that is worked on was given again: %d %s", r.status, r.body)
	}
	third := e.ticket("")
	e.begin(contracts.ItemKindTicket, third.Id)
	if next := e.take("mac", one.Job.Id); next.Job.Id == one.Job.Id || next.Job.Id == other.Job.Id || next.Job.Delivery != 1 {
		t.Fatalf("a second job at once: %+v", next)
	}
	if run := e.stageRuns(contracts.ItemKindTicket, first.Id)[0]; run.State != contracts.StageRunStateRunning {
		t.Fatalf("run %s", run.State)
	}

	renew := contracts.RenewJob{Delivery: 2, Versions: versions}
	path := "/jobs/" + one.Job.Id + "/renew"
	r := e.send("POST", path, renew, "Job-Token", again.Token)
	if kept := want[contracts.JobKept](t, r, 200); kept.Job.Id != one.Job.Id || kept.Paused {
		t.Fatalf("%+v", kept)
	}
	// A wrong token, the token of another job, and an old delivery.
	refused(t, e.send("POST", path, renew, "Job-Token", "wrong"), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.send("POST", path, renew, "Job-Token", other.Token), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.send("POST", path, renew), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.send("POST", path, contracts.RenewJob{Delivery: 1, Versions: versions}, "Job-Token", one.Token), 409, contracts.ErrorCodeOldDelivery)
	refused(t, e.send("POST", path, contracts.RenewJob{Delivery: 2, Versions: old.Versions}, "Job-Token", again.Token), 409, contracts.ErrorCodeRunnerOutOfDate)
	refused(t, e.send("POST", "/jobs/missing/renew", renew, "Job-Token", again.Token), 404, contracts.ErrorCodeNotFound)
}

func TestHandIn(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	e.begin(contracts.ItemKindIdea, idea.Id)
	taken := e.take("mac")
	cmd := handInCommand(taken)

	refused(t, e.send("POST", "/commands/hand-in", cmd, "Job-Token", "wrong"), 403, contracts.ErrorCodeNotAllowed)
	empty := cmd
	empty.Documents = []contracts.HandedDocument{}
	refused(t, e.send("POST", "/commands/hand-in", empty, "Job-Token", taken.Token), 400, contracts.ErrorCodeInvalid)

	answer := e.twice("/commands/hand-in", cmd, "Job-Token", taken.Token)
	run := e.stageRuns(contracts.ItemKindIdea, idea.Id)[0]
	documents := testkit.List[contracts.Document](t, e.store)
	if answer.Effect != contracts.EffectDone || *answer.OutOfDate || run.State != contracts.StageRunStateChecking || len(run.Wrote) != 1 {
		t.Fatalf("%+v %+v", answer, run)
	}
	if len(documents) != 1 || documents[0].File != "IDEA-1/brief.md" || *documents[0].Content != "The brief" || documents[0].AuthorId != nil {
		t.Fatalf("documents %+v", documents)
	}
	end := testkit.Get[contracts.Job](t, e.store, taken.Job.Id).End
	if end == nil || *end != contracts.JobEndHandedIn {
		t.Fatal("the job goes on")
	}
	cmd.CommandId = id()
	if again := want[contracts.CommandAnswer](t, e.send("POST", "/commands/hand-in", cmd, "Job-Token", taken.Token), 200); again.Effect != contracts.EffectNothing {
		t.Fatalf("again %+v", again)
	}
}

func TestARoundOfQuestions(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	e.begin(contracts.ItemKindIdea, idea.Id)
	taken := e.take("mac")
	card := e.twice("/commands/ask", contracts.AskCommand{
		CommandId: id(), JobId: taken.Job.Id, Delivery: 1, Question: "Which bank? How long?", Reason: "It touches money",
		Questions: &[]contracts.AgentQuestion{{Text: "Which\nbank?", Answers: []string{"Blue", "Red"}}, {Text: "How long?", Answers: []string{}}},
	}, "Job-Token", taken.Token).Decision
	if card.Question != "Answer 2 questions about Pay later" || (*card.Questions)[0].Text != "Which bank?" || (*card.Questions)[0].Answers[1] != "Red" {
		t.Fatalf("card %+v", card)
	}
	decide := seen(*card)
	for _, half := range []string{"Blue", "Blue\n ", "Blue\n30 days\nmore"} {
		decide.CommandId, decide.Answer = id(), half
		refused(t, e.send("POST", "/commands/decide", decide), 400, contracts.ErrorCodeInvalid)
	}
	decide.CommandId, decide.Answer = id(), "Blue\n30 days"
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/decide", decide), 200)
	e.startNow(card.Id)
	// The agent reads each answer beside its question.
	got := e.material(e.take("mac")).Answers
	if len(got) != 2 || got[0] != (contracts.AnsweredQuestion{Question: "Which bank?", Answer: "Blue"}) || got[1].Answer != "30 days" {
		t.Fatalf("%+v", got)
	}
}

func TestAskAndBlocked(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	e.begin(contracts.ItemKindIdea, idea.Id)
	taken := e.take("mac")
	ask := contracts.AskCommand{CommandId: id(), JobId: taken.Job.Id, Delivery: 1, Question: "Which bank?", Reason: "Two are named"}
	refused(t, e.send("POST", "/commands/ask", ask, "Job-Token", "wrong"), 403, contracts.ErrorCodeNotAllowed)
	answer := e.twice("/commands/ask", ask, "Job-Token", taken.Token)
	card := answer.Decision
	if card.Kind != contracts.DecisionKindQuestions || card.ItemId != idea.Id || *card.JobId != taken.Job.Id || card.MayDecide[0] != contracts.RoleProduct {
		t.Fatalf("card %+v", card)
	}
	ask.CommandId = id()
	same := want[contracts.CommandAnswer](t, e.send("POST", "/commands/ask", ask, "Job-Token", taken.Token), 200)
	if same.Id != answer.Id || same.Effect != contracts.EffectNothing {
		t.Fatalf("same %+v", same)
	}
	blocked := contracts.BlockedCommand{CommandId: id(), JobId: taken.Job.Id, Delivery: 1, Reason: "No key", Tried: []string{"looked"}}
	stuck := e.twice("/commands/blocked", blocked, "Job-Token", taken.Token).Decision
	if stuck.Kind != contracts.DecisionKindStuck || len(stuck.Facts) != 0 || !slices.Equal(said(*stuck), []string{"blocked | looked"}) {
		t.Fatalf("card %+v", stuck)
	}

	// The job waits for both answers, and holds no place.
	if r := e.send("POST", "/jobs/take", takeCommand("mac")); r.status != 204 {
		t.Fatalf("a job that waits was given out: %d %s", r.status, r.body)
	}
	for _, answered := range []struct {
		card   contracts.Decision
		answer string
	}{{*card, "The second one"}, {*stuck, "try_again"}} {
		decide := seen(answered.card)
		decide.Answer = answered.answer
		want[contracts.CommandAnswer](t, e.send("POST", "/commands/decide", decide), 200)
		e.startNow(answered.card.Id)
	}
	if again := e.take("mac"); again.Job.Id != taken.Job.Id || again.Job.Delivery != 2 {
		t.Fatalf("%+v", again.Job)
	}
	blocked.CommandId = id()
	refused(t, e.send("POST", "/commands/blocked", blocked, "Job-Token", taken.Token), 409, contracts.ErrorCodeOldDelivery)
	cancel := contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/cancel", cancel), 200)
	blocked.CommandId, blocked.Delivery = id(), 2
	refused(t, e.send("POST", "/commands/blocked", blocked, "Job-Token", taken.Token), 403, contracts.ErrorCodeNotAllowed)
}

func TestPausedWorkIsNotGivenAgain(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	e.begin(contracts.ItemKindIdea, idea.Id)
	taken := e.take("mac")
	pause := contracts.PauseCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/pause", pause), 200)
	if r := e.send("POST", "/jobs/take", takeCommand("mac")); r.status != 204 {
		t.Fatalf("%d %s", r.status, r.body)
	}
	// Cancelled and started again, it is not paused any more.
	cancel := contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/cancel", cancel), 200)
	e.begin(contracts.ItemKindIdea, idea.Id)
	if next := e.take("mac"); next.Job.Id == taken.Job.Id {
		t.Fatal("the cancelled job was given again")
	}
}

func TestHandInVoidsWhatCoversTheOldText(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	e.begin(contracts.ItemKindIdea, idea.Id)
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, idea.Id, "old")
	document.Type = contracts.DocumentTypeBrief
	testkit.Save(t, e.store, &document)
	card := testkit.Card(t, e.store, contracts.DecisionKindWhat, contracts.ItemKindIdea, idea.Id, []contracts.Role{contracts.RoleProduct}, document)
	taken := e.take("mac")
	cmd := handInCommand(taken)
	cmd.Documents[0].Type = document.Type
	answer := e.twice("/commands/hand-in", cmd, "Job-Token", taken.Token)
	if *answer.OutOfDate || len(answer.VoidedDecisionIds) != 1 || answer.VoidedDecisionIds[0] != card.Id {
		t.Fatalf("answer %+v", answer)
	}
	decide := contracts.DecideCommand{
		CommandId: id(), DecisionId: card.Id, Answer: "yes", Versions: card.Versions, Commits: card.Commits,
	}
	refused(t, e.send("POST", "/commands/decide", decide), 409, contracts.ErrorCodeOutOfDate)
}
