package api

import (
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestAWholeIdea(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.split()
	if got := a.ideaNow(idea.Id); got.State != contracts.IdeaStateInBuild {
		t.Fatalf("state %s", got.State)
	}
	a.work()
	a.yes(contracts.DecisionKindAccept)
	a.work()
	a.yes(contracts.DecisionKindAccept)
	a.work()
	for _, ticket := range a.tickets() {
		if ticket.State != contracts.TicketStateReadyToRelease || !ticket.Repositories[0].Merged {
			t.Fatalf("ticket %+v\n%s", ticket, strings.Join(a.ran, " "))
		}
	}
	if got := a.ideaNow(idea.Id); got.State != contracts.IdeaStateDone {
		t.Fatalf("state %s", got.State)
	}
	if len(a.cards("")) != 0 {
		t.Fatalf("cards %s", a.openKinds())
	}
	t.Log(strings.Join(a.ran, " "))
}
