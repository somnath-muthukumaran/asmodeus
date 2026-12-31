package api

import (
	"slices"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestFirstSteps(t *testing.T) {
	e := newTeam(t)
	now := func() contracts.FirstSteps {
		t.Helper()
		return want[contracts.FirstSteps](t, e.send("GET", "/first-steps", nil), 200)
	}
	others := now().Others
	if s := now(); s.Joined || len(s.Tools) != 0 || s.Begun || s.Approved || others == 0 || s.Decided {
		t.Fatalf("%+v", s)
	}
	broken := readyTool("codex", "gpt-6", "gpt-6")
	broken.Ready = false
	e.toolsHere(readyTool("claude", "claude-sonnet-5", "claude-sonnet-5"), broken)
	if s := now(); !slices.Equal(s.Tools, []string{"claude"}) {
		t.Fatalf("%+v", s)
	}

	// The base of a new product is nothing that somebody asked for.
	ticket := e.ticketOf("owner")
	app := testkit.Get[contracts.App](t, e.store, e.app.Id)
	app.Base = &contracts.AppBase{Technology: "Go", TicketId: &ticket.Id}
	testkit.Save(t, e.store, &app)
	if s := now(); s.Begun {
		t.Fatalf("%+v", s)
	}
	idea := e.ideaOf("owner", contracts.IdeaStateDiscovery)
	if s := now(); !s.Begun || s.Approved {
		t.Fatalf("%+v", s)
	}

	card := testkit.Card(t, e.store, "what", "idea", idea.Id, []contracts.Role{"product"})
	card.Answer = ptr("no")
	card.Signatures = []contracts.Signature{{PersonId: "somebody", Role: "product", At: card.CreatedAt}}
	testkit.Save(t, e.store, &card)
	if s := now(); s.Approved || s.Decided {
		t.Fatalf("%+v", s)
	}
	card.Answer = ptr("yes")
	card.Signatures[0].PersonId = e.me.Id
	testkit.Save(t, e.store, &card)
	if s := now(); !s.Approved || !s.Decided {
		t.Fatalf("%+v", s)
	}

	want[[]contracts.PersonShort](t, e.send("POST", "/people/invites", contracts.InvitePeople{Invites: []contracts.Invite{{Email: "kim@example.com", Role: "qa"}}}), 200)
	if s := now(); s.Others != others+1 {
		t.Fatalf("%+v", s)
	}
	if s := want[contracts.FirstSteps](t, e.as("developer", "GET", "/first-steps", nil), 200); !s.Joined || s.Decided {
		t.Fatalf("%+v", s)
	}
}
