package api

import (
	"fmt"
	"slices"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestChangeFields(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	title, goal := "Pay in parts", "More orders"
	change := contracts.IdeaChange{Revision: idea.Revision, Title: &title, Goal: &goal}
	got := want[contracts.Idea](t, e.send("PATCH", "/ideas/"+idea.Id, change), 200)
	if got.Title != title || *got.Goal != goal || got.Revision != idea.Revision+1 || got.Number != idea.Number {
		t.Fatalf("%+v", got)
	}
	conflict := want[struct {
		Code  contracts.ErrorCode
		Sent  contracts.IdeaChange
		Saved contracts.Idea
	}](t, e.send("PATCH", "/ideas/"+idea.Id, change), 409)
	if conflict.Code != contracts.ErrorCodeConflict || *conflict.Sent.Title != title || conflict.Saved.Revision != got.Revision {
		t.Fatalf("%+v", conflict)
	}

	invited := testkit.Person(t, e.store, "Ida", contracts.RoleProduct)
	invited.Status = contracts.PersonStatusInvited
	testkit.Save(t, e.store, &invited)
	for _, owner := range []string{invited.Id, "nobody"} {
		refused(t, e.send("PATCH", "/ideas/"+idea.Id, contracts.IdeaChange{Revision: got.Revision, OwnerId: &owner}), 400, contracts.ErrorCodeInvalid)
	}
	empty := " "
	refused(t, e.send("PATCH", "/ideas/"+idea.Id, contracts.IdeaChange{Revision: got.Revision, Title: &empty}), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("PATCH", "/ideas/none", contracts.IdeaChange{Revision: 1}), 404, contracts.ErrorCodeNotFound)
}

func TestReleaseAndItsTickets(t *testing.T) {
	e := newEnv(t)
	first, second := e.ticket(""), e.ticket("")
	create := func(name string) contracts.Release {
		return want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: e.app.Id, Name: name}), 201)
	}
	one, two := create("One"), create("Two")
	if one.Number != "PAY-R1" || two.Number != "PAY-R2" || one.State != contracts.ReleaseStatePlanned {
		t.Fatalf("%+v %+v", one, two)
	}
	release := func(id string) contracts.Release { return testkit.Get[contracts.Release](t, e.store, id) }
	ticket := func(id string) contracts.Ticket { return testkit.Get[contracts.Ticket](t, e.store, id) }
	patch := func(path string, body any) response { return e.send("PATCH", path, body) }

	ids := []string{first.Id, second.Id}
	want[contracts.Release](t, patch("/releases/"+one.Id, contracts.ReleaseChange{Revision: 1, TicketIds: &ids}), 200)
	if *ticket(first.Id).ReleaseId != one.Id || *ticket(second.Id).ReleaseId != one.Id {
		t.Fatal("the tickets do not name the release")
	}
	// From the ticket into the other release, and out of it.
	want[contracts.Ticket](t, patch("/tickets/"+first.Id, contracts.TicketChange{Revision: ticket(first.Id).Revision, ReleaseId: &two.Id}), 200)
	if !slices.Equal(release(one.Id).TicketIds, []string{second.Id}) || !slices.Equal(release(two.Id).TicketIds, []string{first.Id}) {
		t.Fatal("the releases do not fit")
	}
	none := ""
	got := want[contracts.Ticket](t, patch("/tickets/"+first.Id, contracts.TicketChange{Revision: ticket(first.Id).Revision, ReleaseId: &none}), 200)
	if got.ReleaseId != nil || len(release(two.Id).TicketIds) != 0 {
		t.Fatal("still in the release")
	}
	// A list takes tickets from other releases.
	want[contracts.Release](t, patch("/releases/"+two.Id, contracts.ReleaseChange{Revision: release(two.Id).Revision, TicketIds: &ids}), 200)
	if len(release(one.Id).TicketIds) != 0 || *ticket(second.Id).ReleaseId != two.Id {
		t.Fatal("still in the first release")
	}
	only := []string{first.Id}
	want[contracts.Release](t, patch("/releases/"+two.Id, contracts.ReleaseChange{Revision: release(two.Id).Revision, TicketIds: &only}), 200)
	if ticket(second.Id).ReleaseId != nil {
		t.Fatal("removed ticket still names the release")
	}

	other, _ := testkit.App(t, e.store, "OTH", "mvp")
	foreign := want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: other.Id, Name: "Else"}), 201)
	refused(t, patch("/tickets/"+first.Id, contracts.TicketChange{Revision: ticket(first.Id).Revision, ReleaseId: &foreign.Id}), 400, contracts.ErrorCodeInvalid)
	refused(t, patch("/releases/"+foreign.Id, contracts.ReleaseChange{Revision: 1, TicketIds: &only}), 400, contracts.ErrorCodeInvalid)
	missing := []string{"none"}
	refused(t, patch("/releases/"+one.Id, contracts.ReleaseChange{Revision: release(one.Id).Revision, TicketIds: &missing}), 404, contracts.ErrorCodeNotFound)

	done := release(two.Id)
	for _, state := range []contracts.ReleaseState{contracts.ReleaseStateMerging, contracts.ReleaseStateReadyToRelease, contracts.ReleaseStateReleased} {
		done.State = state
		testkit.Save(t, e.store, &done)
	}
	name, date := "Renamed", "2026-03-09"
	want[contracts.Release](t, patch("/releases/"+two.Id, contracts.ReleaseChange{Revision: done.Revision, Name: &name, Date: &date}), 200)
	refused(t, patch("/releases/"+two.Id, contracts.ReleaseChange{Revision: release(two.Id).Revision, TicketIds: &ids}), 409, contracts.ErrorCodeWrongStep)
	refused(t, patch("/tickets/"+first.Id, contracts.TicketChange{Revision: ticket(first.Id).Revision, ReleaseId: &none}), 409, contracts.ErrorCodeWrongStep)
	bad := "soon"
	refused(t, patch("/releases/"+one.Id, contracts.ReleaseChange{Revision: release(one.Id).Revision, Date: &bad}), 400, contracts.ErrorCodeInvalid)
}

func TestChangeTask(t *testing.T) {
	e := newEnv(t)
	ticket := e.ticket("")
	task := contracts.Task{
		Number: "PAY-1-BE.T1", TicketId: ticket.Id, Part: "BE", RepositoryId: e.repo.Id, State: contracts.TaskStateNotStarted,
		Files: []string{}, DependsOnIds: []string{}, AgreementIds: []string{}, Flags: []contracts.Flag{},
	}
	testkit.Save(t, e.store, &task)
	files := []string{"a.go"}
	got := want[contracts.Task](t, e.send("PATCH", "/tasks/"+task.Id, contracts.TaskChange{Revision: 1, Files: &files}), 200)
	if !slices.Equal(got.Files, files) {
		t.Fatalf("%+v", got)
	}
	self := []string{task.Id}
	refused(t, e.send("PATCH", "/tasks/"+task.Id, contracts.TaskChange{Revision: 2, DependsOnIds: &self}), 400, contracts.ErrorCodeInvalid)
	list := want[[]contracts.Task](t, e.send("GET", "/tasks?ticketId="+ticket.Id, nil), 200)
	if len(list) != 1 {
		t.Fatalf("%+v", list)
	}
}

// The answer got lost, and the app asks again: there is still one of each.
func TestCreatedOnceForACommand(t *testing.T) {
	e := newEnv(t)
	id := func(n int) *string { return new(fmt.Sprintf("5f0c1b9e-3c1d-4b57-9d0e-0a4c8f1f2a%02x", n)) }
	idea := contracts.IdeaNew{AppId: e.app.Id, Title: "Refunds", CommandId: id(1)}
	ticket := contracts.TicketNew{AppId: e.app.Id, Title: "Refunds", Kind: contracts.TicketKindBug, CommandId: id(2)}
	release := contracts.ReleaseNew{AppId: e.app.Id, Name: "Refunds", CommandId: id(3)}
	for path, body := range map[string]any{"/ideas": idea, "/tickets": ticket, "/releases": release} {
		type made struct{ Id, Number, Title string }
		first := want[made](t, e.send("POST", path, body), 201)
		e.restart()
		again := want[made](t, e.send("POST", path, body), 201)
		all := want[[]made](t, e.send("GET", path, nil), 200)
		if first != again || first.Number == "" || len(all) != 1 {
			t.Errorf("%s: %v %v %v", path, first, again, all)
		}
	}
	idea.Title = "Something else"
	refused(t, e.send("POST", "/ideas", idea), 400, "invalid")
	refused(t, e.send("POST", "/ideas", contracts.IdeaNew{AppId: e.app.Id, Title: "x", CommandId: new("1")}), 400, "invalid")
	// A refused one is not remembered.
	wrong := contracts.IdeaNew{AppId: "nowhere", Title: "x", CommandId: id(4)}
	refused(t, e.send("POST", "/ideas", wrong), 404, "not_found")
	wrong.AppId = e.app.Id
	want[contracts.Idea](t, e.send("POST", "/ideas", wrong), 201)
}
