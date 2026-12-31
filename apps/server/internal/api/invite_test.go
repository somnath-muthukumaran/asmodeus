package api

import (
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestInvitePeople(t *testing.T) {
	e := newEnv(t)
	invite := func(all ...contracts.Invite) response {
		return e.send("POST", "/people/invites", contracts.InvitePeople{Invites: all})
	}
	kim := contracts.Invite{Email: " Kim@Example.com ", Role: "design"}
	refused(t, invite(), 400, contracts.ErrorCodeInvalid)
	// One that is wrong, and nobody is invited.
	for _, wrong := range []string{"", "kim", "kim@example", "Kim <kim@example.com>", "a@b.c\nx"} {
		refused(t, invite(kim, contracts.Invite{Email: wrong, Role: "qa"}), 400, contracts.ErrorCodeInvalid)
	}
	for _, role := range []contracts.InviteRole{"owner", "admin", "", "boss"} {
		refused(t, invite(contracts.Invite{Email: "kim@example.com", Role: role}), 400, contracts.ErrorCodeInvalid)
	}
	people := func() []contracts.Person {
		all, err := store.List[contracts.Person](e.store, store.Of{})
		if err != nil {
			t.Fatal(err)
		}
		return all
	}
	if got := people(); len(got) != 1 {
		t.Fatalf("%+v", got)
	}

	first := want[[]contracts.PersonShort](t, invite(kim, contracts.Invite{Email: "lee@example.com", Role: "qa"}), 200)
	if len(first) != 2 || first[0].Name != "kim" || first[0].Status != "invited" {
		t.Fatalf("%+v", first)
	}
	// Once more changes nothing.
	if again := want[[]contracts.PersonShort](t, invite(kim), 200); len(again) != 1 || again[0].Id != first[0].Id || len(people()) != 3 {
		t.Fatalf("%+v", again)
	}
	refused(t, invite(contracts.Invite{Email: "kim@example.com", Role: "lead"}), 409, contracts.ErrorCodeWrongStep)
	if p := testkit.Get[contracts.Person](t, e.store, first[0].Id); p.Email != "kim@example.com" || len(p.AppIds) != 1 {
		t.Fatalf("%+v", p)
	}
	// Nobody has joined, so the person still works alone.
	if !want[contracts.Me](t, e.send("GET", "/me", nil), 200).Alone {
		t.Error("an invitation ends working alone")
	}
}
