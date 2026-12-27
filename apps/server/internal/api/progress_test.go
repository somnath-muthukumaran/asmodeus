package api

import (
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) progress(ticket string) *contracts.TicketProgress {
	e.t.Helper()
	for _, one := range want[[]contracts.TicketProgress](e.t, e.send("GET", "/ticket-progress", nil), 200) {
		if one.TicketId == ticket {
			return &one
		}
	}
	return nil
}

func TestHowFarATicketIs(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.ticket("")
	if got := a.progress(ticket.Id); got != nil {
		t.Errorf("before it starts: %+v", got)
	}
	a.begin("ticket", ticket.Id)
	d := a.until(contracts.StageKeyBuild)
	got := a.progress(ticket.Id)
	if got == nil || got.Working != 1 || len(got.Parts) != 1 || got.Parts[0].Tasks != 2 || got.Parts[0].Done != 0 {
		t.Fatalf("while it is built: %+v", got)
	}
	a.handIn(d, a.result(d))
	d = a.until(contracts.StageKeyTesting)
	cmd := a.result(d)
	cmd.Checks = []contracts.CheckResult{{Check: "CHK-1", Outcome: contracts.CheckOutcomePassed}, {Check: "CHK-2", Outcome: contracts.CheckOutcomePassed}}
	a.handIn(d, cmd)
	got = a.progress(ticket.Id)
	if got == nil || got.Checks == nil || *got.Checks != (contracts.CheckCount{Passed: 2, Total: 2}) {
		t.Fatalf("after the test: %+v", got)
	}
	if p := got.Parts[0]; p.Done != p.Tasks || p.State != contracts.TaskStateDone {
		t.Errorf("%+v", p)
	}
}
