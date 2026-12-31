package api

import (
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (a *agents) wrote(d contracts.JobDelivery, text, section string) contracts.StageRun {
	a.t.Helper()
	draft := contracts.StageDraft{Text: text}
	if section != "" {
		draft.Section = &section
	}
	want[contracts.JobKept](a.t, a.send("POST", "/jobs/"+d.Job.Id+"/renew",
		contracts.RenewJob{Delivery: d.Job.Delivery, Versions: versions, Draft: &draft}, "Job-Token", d.Token), 200)
	return a.run(d.StageRun.Id)
}

func (a *agents) run(id string) contracts.StageRun {
	a.t.Helper()
	for _, run := range testkit.List[contracts.StageRun](a.t, a.store) {
		if run.Id == id {
			return run
		}
	}
	a.t.Fatal("no such run")
	return contracts.StageRun{}
}

func TestAStopKeepsTheFinishedSections(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	d := a.until(contracts.StageKeyPrd)
	if run := a.wrote(d, "", "Goal"); run.Draft == nil || run.Draft.Text != "" || *run.Draft.Section != "Goal" {
		t.Fatalf("%+v", run.Draft)
	}
	run := a.wrote(d, "## Goal\n\nPay later. token=\"abcdefghij1234567890\"", "What it must do")
	if strings.Contains(run.Draft.Text, "abcdefghij1234567890") {
		t.Fatalf("not covered: %q", run.Draft.Text)
	}
	a.wrote(d, "## Goal\n\nPay later.", "What it must do")
	events := a.latest()
	if a.wrote(d, "## Goal\n\nPay later.", "What it must do"); a.latest() != events {
		t.Fatal("the same draft was saved twice")
	}

	want[contracts.CommandAnswer](t, a.send("POST", "/commands/pause",
		contracts.PauseCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}), 200)
	a.send("POST", "/commands/broke-off", brokeOffCommand(d, contracts.BreakReasonPaused), "Job-Token", d.Token)
	if run := a.run(d.StageRun.Id); run.Draft == nil || run.Draft.Text != "## Goal\n\nPay later." {
		t.Fatalf("lost by the stop: %+v", run.Draft)
	}
	// Late words of a delivery that is over change nothing.
	late := contracts.StageDraft{Text: "late"}
	a.send("POST", "/jobs/"+d.Job.Id+"/renew", contracts.RenewJob{Delivery: d.Job.Delivery, Versions: versions, Draft: &late}, "Job-Token", d.Token)
	if run := a.run(d.StageRun.Id); run.Draft.Text == "late" {
		t.Fatal("a late draft was kept")
	}

	want[contracts.CommandAnswer](t, a.send("POST", "/commands/continue",
		contracts.ContinueCommand{CommandId: id(), ItemKind: contracts.ItemKindIdea, ItemId: idea.Id}), 200)
	again := a.take("mac")
	if again.Job.Id != d.Job.Id {
		t.Fatalf("another job: %s", again.StageRun.Stage)
	}
	if m := a.material(again); m.Draft == nil || *m.Draft != "## Goal\n\nPay later." {
		t.Fatalf("%v", m.Draft)
	}
	a.handIn(again, a.result(again))
	if run := a.run(d.StageRun.Id); run.Draft != nil {
		t.Fatalf("still there after the hand-in: %+v", run.Draft)
	}
	// Who only reads the document has none.
	second := a.take("mac")
	if run := a.wrote(second, "x", ""); second.Job.Copy == nil || run.Draft != nil {
		t.Fatalf("%v %+v", second.Job.Copy, run.Draft)
	}
}

func TestAQuestionBeginsTheTextAnew(t *testing.T) {
	a := newAgents(t, "production")
	a.started("Pay later")
	first := a.take("mac")
	a.wrote(first, "## Problem\n\nToo long.", "")
	if m := a.material(first); first.StageRun.Stage != contracts.StageKeyDiscovery || m.Draft != nil {
		t.Fatalf("a page goes on after %v", m.Draft)
	}
	a.handIn(first, a.result(first))

	d := a.until(contracts.StageKeyPrd)
	a.wrote(d, "## Goal\n\nPay later.", "Checks")
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/ask", contracts.AskCommand{
		CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Question: "In how many parts?", Reason: "Nobody said it",
	}, "Job-Token", d.Token), 200)
	if run := a.run(d.StageRun.Id); run.Draft != nil {
		t.Fatalf("%+v", run.Draft)
	}
}
