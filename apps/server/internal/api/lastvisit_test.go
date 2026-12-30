package api

import (
	"net/url"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) sinceVisit(from time.Time) contracts.SinceLastVisit {
	e.t.Helper()
	return want[contracts.SinceLastVisit](e.t, e.send("GET", "/last-visit?from="+url.QueryEscape(from.UTC().Format(time.RFC3339Nano)), nil), 200)
}

func TestWhatWasDoneSinceTheLastVisit(t *testing.T) {
	a := newAgents(t, "production")
	start := time.Now().Add(-time.Second)
	refused(t, a.send("GET", "/last-visit", nil), 400, contracts.ErrorCodeInvalid)
	if got := a.sinceVisit(start); got.Done != 0 || got.Usd == nil || *got.Usd != 0 || got.NotKnown != nil {
		t.Fatalf("%+v", got)
	}
	a.change = func(_ contracts.JobDelivery, cmd *contracts.HandInCommand) {
		cmd.Usage = []contracts.Usage{{Provider: "claude", Model: "x", Size: "standard", Input: 5, Output: 5, Usd: ptr(0.5), HowKnown: "reported"}}
	}
	ticket := a.quick(contracts.TicketPathQuickFix)
	a.work()
	if got := a.sinceVisit(start); got.Done != 0 || *got.Usd != 1 {
		t.Fatalf("%+v %v", got, *got.Usd)
	}
	a.acceptAll()
	a.work()
	if got := a.sinceVisit(start); got.Done != 1 {
		t.Fatalf("%+v", got)
	}
	// Nothing happened after that.
	if got := a.sinceVisit(time.Now().Add(time.Minute)); got.Done != 0 || *got.Usd != 0 {
		t.Fatalf("%+v", got)
	}
	// In a team it is about the own items, and money is not for everybody.
	ann := testkit.Person(t, a.store, "Ann", contracts.RoleDeveloper)
	if err := setSession(a.env, "ann", ann.Id); err != nil {
		t.Fatal(err)
	}
	me := a.token
	a.token = "ann"
	if got := a.sinceVisit(start); got.Done != 0 || got.Usd != nil {
		t.Fatalf("%+v", got)
	}
	stored := a.ticketNow(ticket.Id)
	stored.OwnerId = ann.Id
	testkit.Save(t, a.store, &stored)
	if got := a.sinceVisit(start); got.Done != 1 {
		t.Fatalf("%+v", got)
	}
	a.token = me
	if got := a.sinceVisit(start); got.Done != 0 || *got.Usd != 0 {
		t.Fatalf("%+v", got)
	}
}
