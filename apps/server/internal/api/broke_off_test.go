package api

import (
	"encoding/json"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func brokeOffCommand(d contracts.JobDelivery, why contracts.BreakReason) contracts.BrokeOffCommand {
	return contracts.BrokeOffCommand{
		CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Why: why, Reason: "It stopped", Usage: []contracts.Usage{},
	}
}

func (e *env) breakOff(d contracts.JobDelivery, why contracts.BreakReason) contracts.CommandAnswer {
	e.t.Helper()
	r := e.send("POST", "/commands/broke-off", brokeOffCommand(d, why), "Job-Token", d.Token)
	return want[contracts.CommandAnswer](e.t, r, 200)
}

func (e *env) jobNow(id string) contracts.Job {
	e.t.Helper()
	return testkit.Get[contracts.Job](e.t, e.store, id)
}

// kept reads what was kept about a delivery that broke off.
func (e *env) kept(d contracts.JobDelivery) (cmd contracts.BrokeOffCommand) {
	e.t.Helper()
	body, err := e.store.Report(d.Job.Id, -d.Job.Delivery)
	if err != nil || json.Unmarshal(body, &cmd) != nil {
		e.t.Fatalf("no report: %s %v", body, err)
	}
	return cmd
}

func building(t *testing.T) (*env, contracts.Idea, contracts.JobDelivery) {
	t.Helper()
	e := newEnv(t)
	idea := e.idea("Pay later")
	e.begin(contracts.ItemKindIdea, idea.Id)
	return e, idea, e.take("mac")
}

func TestBrokeOff(t *testing.T) {
	for _, why := range []contracts.BreakReason{"crashed", "paused", "stopped", "asked", "too_many_requests"} {
		t.Run(string(why), func(t *testing.T) {
			e, _, taken := building(t)
			cmd := brokeOffCommand(taken, why)
			cmd.Usage = []contracts.Usage{
				{Size: contracts.ModelSizeStandard, Input: 10, Output: 5, HowKnown: contracts.HowKnownNotKnown}}
			answer := e.twice("/commands/broke-off", cmd, "Job-Token", taken.Token)
			job := e.jobNow(taken.Job.Id)
			crashes := 0
			if why == contracts.BreakReasonCrashed {
				crashes = 1
			}
			if answer.Effect != contracts.EffectDone || job.BrokeOff == nil || *job.BrokeOff != why || job.LeaseUntil != nil ||
				job.Computer == nil || job.Delivery != 1 || job.Crashes != crashes || job.End != nil {
				t.Fatalf("%+v %+v", answer, job)
			}
			if kept := e.kept(taken); len(kept.Usage) != 1 || kept.Why != why {
				t.Fatalf("%+v", kept)
			}
			if again := e.breakOff(taken, why); again.Effect != contracts.EffectNothing || e.jobNow(job.Id).Crashes != crashes {
				t.Fatalf("%+v", again)
			}
			next := e.take("mac")
			if next.Job.Id != job.Id || next.Job.Delivery != 2 || next.Job.BrokeOff != nil || next.Job.Crashes != crashes {
				t.Fatalf("%+v", next.Job)
			}
			refused(t, e.send("POST", "/commands/broke-off", brokeOffCommand(taken, why), "Job-Token", taken.Token),
				409, contracts.ErrorCodeOldDelivery)
			refused(t, e.send("POST", "/commands/broke-off", brokeOffCommand(next, why), "Job-Token", "wrong"),
				403, contracts.ErrorCodeNotAllowed)
		})
	}
}

// A result can still arrive for a delivery that was said to have broken off.
func TestHandInAfterBrokeOff(t *testing.T) {
	e, _, taken := building(t)
	e.breakOff(taken, contracts.BreakReasonCrashed)
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/hand-in", handInCommand(taken), "Job-Token", taken.Token), 200)
	if job := e.jobNow(taken.Job.Id); job.BrokeOff != nil || job.End == nil {
		t.Fatalf("%+v", job)
	}
}

func TestOnlyCrashesAskAPerson(t *testing.T) {
	for _, why := range []contracts.BreakReason{"paused", "asked", "too_many_requests"} {
		e, _, d := building(t)
		for range 10 {
			e.breakOff(d, why)
			d = e.take("mac")
		}
		if cards := testkit.List[contracts.Decision](t, e.store); len(cards) != 0 || d.Job.Crashes != 0 {
			t.Fatalf("%s: %d %+v", why, d.Job.Crashes, cards)
		}
	}
}

// buildingATask takes an idea to the first job that builds a task.
func (a *agents) buildingATask() (contracts.Idea, contracts.JobDelivery) {
	a.t.Helper()
	idea := a.idea("Pay later")
	a.begin(contracts.ItemKindIdea, idea.Id)
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	a.yes(contracts.DecisionKindLook)
	a.work()
	a.yes(contracts.DecisionKindPlanPrice)
	d := a.until(contracts.StageKeyBuild)
	if d.Job.TaskId == nil {
		a.t.Fatal("no task")
	}
	return idea, d
}

func TestTheFourthCrashAsksAPerson(t *testing.T) {
	a := newAgents(t, "production")
	_, d := a.buildingATask()
	e := a.env
	runs := len(e.stageRuns(contracts.ItemKindTicket, d.StageRun.ItemId))
	crash := func() {
		for range contracts.CrashesAllowed {
			e.breakOff(d, contracts.BreakReasonCrashed)
			d = e.take("mac")
		}
		if cards := a.cards(contracts.DecisionKindStuck); len(cards) != 0 {
			t.Fatal("asked too early", cards)
		}
		e.breakOff(d, contracts.BreakReasonCrashed)
	}
	for _, choice := range []string{"try_again", "simpler"} {
		crash()
		card := a.card(contracts.DecisionKindStuck)
		job := e.jobNow(d.Job.Id)
		if card.Question != "The agent broke off four times. What now?" || *card.JobId != job.Id || len(card.Facts) != 0 ||
			!slices.Equal(said(card), slices.Repeat([]string{"crashed | An agent was started on this work | It stopped"}, 4)) ||
			len(*card.Options) != 4 || job.End != nil || job.Crashes != 4 {
			t.Fatalf("%+v %+v", card, job)
		}
		if state := testkit.Get[contracts.Task](t, e.store, *job.TaskId).State; state != contracts.TaskStateStuck {
			t.Fatal("task", state)
		}
		if r := e.send("POST", "/jobs/take", takeCommand("mac")); r.status != 204 {
			t.Fatalf("a job that waits was given out: %s", r.body)
		}
		a.answer(card, choice)
		// The agent still gets the list with its job.
		if job = e.jobNow(job.Id); choice == "simpler" && !slices.Equal(job.Failures[len(job.Failures)-1].Tried, slices.Repeat([]string{"It stopped"}, 4)) {
			t.Fatalf("%+v", job.Failures)
		}
		if job.Crashes != 0 {
			t.Fatal("crashes", job.Crashes)
		}
		next := e.take("mac")
		if next.Job.Id != job.Id || *next.Job.Computer != "mac" {
			t.Fatalf("%+v", next.Job)
		}
		d = next
	}
	// Crashes use up no tries.
	if now := len(e.stageRuns(contracts.ItemKindTicket, d.StageRun.ItemId)); now != runs {
		t.Fatal("stage runs", runs, now)
	}
}

func TestACancelledJobStillSaysWhatItUsed(t *testing.T) {
	e, idea, taken := building(t)
	cancel := contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/cancel", cancel), 200)
	events := e.latest()
	e.breakOff(taken, contracts.BreakReasonCrashed)
	e.breakOff(taken, contracts.BreakReasonStopped)
	job := e.jobNow(taken.Job.Id)
	if *job.End != contracts.JobEndCancelled || job.Crashes != 0 || job.BrokeOff != nil || e.latest() != events {
		t.Fatalf("%+v", job)
	}
	if kept := e.kept(taken); kept.Why != contracts.BreakReasonCrashed {
		t.Fatalf("%+v", kept)
	}
}

func TestBrokeOffAndTakeAtOnce(t *testing.T) {
	for range 5 {
		e, _, taken := building(t)
		cmd := brokeOffCommand(taken, contracts.BreakReasonCrashed)
		var group sync.WaitGroup
		var broke response
		var takes [2]response
		group.Go(func() { broke = e.send("POST", "/commands/broke-off", cmd, "Job-Token", taken.Token) })
		for i, computer := range []string{"mac", "linux"} {
			group.Go(func() { takes[i] = e.send("POST", "/jobs/take", takeCommand(computer, taken.Job.Id)) })
		}
		group.Wait()
		job := e.jobNow(taken.Job.Id)
		if broke.status != 200 || takes[0].status != 204 || takes[1].status != 204 || job.Crashes != 1 || job.Delivery != 1 {
			t.Fatalf("%d %d %d %+v", broke.status, takes[0].status, takes[1].status, job)
		}
		// Asked for at the same time, the job that broke off goes out once.
		var again [2]response
		for i := range again {
			group.Go(func() { again[i] = e.send("POST", "/jobs/take", takeCommand([]string{"mac", "linux"}[i])) })
		}
		group.Wait()
		if statuses := []int{again[0].status, again[1].status}; statuses[0] != 200 || statuses[1] != 204 {
			t.Fatal(statuses)
		}
	}
}

func TestRenew(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	e := a.env
	d := a.until(contracts.StageKeyBuild)
	renew := func() contracts.JobKept {
		t.Helper()
		body := contracts.RenewJob{Delivery: d.Job.Delivery, Versions: versions}
		return want[contracts.JobKept](t, e.send("POST", "/jobs/"+d.Job.Id+"/renew", body, "Job-Token", d.Token), 200)
	}
	events := e.latest()
	if kept := renew(); kept.Paused || !kept.Job.LeaseUntil.Equal(*d.Job.LeaseUntil) || e.latest() != events {
		t.Fatalf("written too early: %+v", kept)
	}
	e.offset.Store(int64(70 * time.Second))
	if kept := renew(); !kept.Job.LeaseUntil.After(*d.Job.LeaseUntil) || e.latest() == events {
		t.Fatalf("not written: %+v", kept)
	}
	cancel := contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: d.StageRun.ItemId}
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/cancel", cancel), 200)
	e.offset.Store(int64(time.Hour))
	events = e.latest()
	if kept := renew(); kept.Job.End == nil || *kept.Job.End != contracts.JobEndCancelled || e.latest() != events {
		t.Fatalf("%+v", kept)
	}
}

func TestRenewOfPausedWork(t *testing.T) {
	for _, level := range []contracts.ItemKind{contracts.ItemKindTask, contracts.ItemKindTicket, contracts.ItemKindIdea} {
		t.Run(string(level), func(t *testing.T) {
			a := newAgents(t, "production")
			idea, d := a.buildingATask()
			paused := map[contracts.ItemKind]string{
				contracts.ItemKindTask: *d.Job.TaskId, contracts.ItemKindTicket: d.StageRun.ItemId, contracts.ItemKindIdea: idea.Id,
			}[level]
			pause := contracts.PauseCommand{CommandId: id(), ItemKind: level, ItemId: paused}
			want[contracts.CommandAnswer](t, a.send("POST", "/commands/pause", pause), 200)
			a.offset.Store(int64(100 * time.Second))
			events := a.latest()
			body := contracts.RenewJob{Delivery: d.Job.Delivery, Versions: versions}
			r := a.send("POST", "/jobs/"+d.Job.Id+"/renew", body, "Job-Token", d.Token)
			if kept := want[contracts.JobKept](t, r, 200); !kept.Paused || a.latest() != events {
				t.Fatalf("%+v", kept)
			}
		})
	}
}

func TestPlaces(t *testing.T) {
	for name, c := range map[string]struct {
		do   func(e *env, d contracts.JobDelivery)
		room bool
	}{
		"paused": {func(e *env, d contracts.JobDelivery) {
			pause := contracts.PauseCommand{CommandId: id(), ItemKind: d.StageRun.ItemKind, ItemId: d.StageRun.ItemId}
			want[contracts.CommandAnswer](e.t, e.send("POST", "/commands/pause", pause), 200)
		}, true},
		"card": {func(e *env, d contracts.JobDelivery) {
			ask := contracts.AskCommand{CommandId: id(), JobId: d.Job.Id, Delivery: 1, Question: "Which?", Reason: "Two"}
			want[contracts.CommandAnswer](e.t, e.send("POST", "/commands/ask", ask, "Job-Token", d.Token), 200)
		}, true},
		"broke off": {func(e *env, d contracts.JobDelivery) { e.breakOff(d, contracts.BreakReasonCrashed) }, false},
	} {
		t.Run(name, func(t *testing.T) {
			a := newAgents(t, "production")
			a.strategy(func(s *contracts.Strategy) { s.CopiesAtOnce = 2 })
			e := a.env
			var all []string
			for range 4 {
				ticket := e.ticket("")
				e.begin(contracts.ItemKindTicket, ticket.Id)
				all = append(all, ticket.Id)
			}
			// Fill every place.
			var taken []contracts.JobDelivery
			var working []string
			for len(taken) < len(all) {
				r := e.send("POST", "/jobs/take", takeCommand("linux", working...))
				if r.status == 204 {
					break
				}
				d := want[contracts.JobDelivery](t, r, 200)
				taken, working = append(taken, d), append(working, d.Job.Id)
			}
			if len(taken) != 2 {
				t.Fatal("places", len(taken))
			}
			c.do(e, taken[0])
			r := e.send("POST", "/jobs/take", takeCommand("mac"))
			if c.room != (r.status == 200) {
				t.Fatalf("%d %s", r.status, r.body)
			}
			if c.room && slices.Contains(working, want[contracts.JobDelivery](t, r, 200).Job.Id) {
				t.Fatal("given out twice")
			}
		})
	}
}
