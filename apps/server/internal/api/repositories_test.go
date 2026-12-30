package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// calls says that one repository calls another, by a file of the called one.
func (a *agents) calls(from, to string) contracts.Agreement {
	a.t.Helper()
	one := contracts.Agreement{FromRepositoryId: from, ToRepositoryId: to, Kind: contracts.AgreementKindOpenapi, File: "openapi.yaml", Version: 1, Tests: []string{}}
	testkit.Save(a.t, a.store, &one)
	return one
}

// A change in the repository of another app is a ticket of that app. It comes
// first, and follows the rules there.
func TestATicketInAnotherApp(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	app, other := testkit.App(t, a.store, "OTH", "production")
	a.calls(a.repo.Id, other.Id)
	mixed := true
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets == nil {
			return
		}
		if mixed {
			mixed = false
			cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1, 2}, []string{}, a.repo.Id, other.Id)}
			return
		}
		cmd.Tickets = &[]contracts.HandedTicket{
			draft("theirs", []int{1}, []string{}, other.Id), draft("ours", []int{2}, []string{"theirs"}, a.repo.Id),
		}
	}
	idea := a.started("Shared sign-in")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	if mixed {
		t.Fatal("nothing was split")
	}
	var theirs, ours contracts.Ticket
	for _, ticket := range a.tickets() {
		if ticket.AppId == app.Id {
			theirs = ticket
		} else {
			ours = ticket
		}
	}
	if theirs.IdeaId == nil || *theirs.IdeaId != idea.Id || !strings.HasPrefix(theirs.Number, "OTH-") || len(theirs.Repositories) != 1 {
		t.Fatalf("%+v", theirs)
	}
	if !slices.Equal(ours.NeedsIds, []string{theirs.Id}) || len(ours.Repositories) != 1 {
		t.Fatalf("%+v", ours)
	}
}

// Agents of an app read the repositories of other apps on the other end of a
// call, and no others.
func TestReadingAnotherApp(t *testing.T) {
	a := newAgents(t, "production")
	_, called := testkit.App(t, a.store, "OTH", "production")
	_, caller := testkit.App(t, a.store, "WEB", "production")
	testkit.App(t, a.store, "FAR", "production")
	for _, r := range []*contracts.Repository{&called, &caller} {
		commit := "abc123"
		r.LastGoodCommit = &commit
		testkit.Save(t, a.store, r)
	}
	a.calls(a.repo.Id, called.Id)
	a.calls(caller.Id, a.repo.Id)
	a.quick(contracts.TicketPathQuickFix)
	d := a.until(contracts.StageKeyBuild)
	m := want[contracts.JobMaterial](t, a.send("POST", "/jobs/"+d.Job.Id+"/material", contracts.ToolsHere{Tools: []contracts.ToolHere{}}, "Job-Token", d.Token), 200)
	var ids []string
	for _, r := range m.Repositories {
		ids = append(ids, r.Id)
	}
	if len(ids) != 3 || ids[0] != a.repo.Id || !slices.Contains(ids, called.Id) || !slices.Contains(ids, caller.Id) || len(m.Agreements) != 2 {
		t.Fatal(ids, m.Agreements)
	}
	if *d.Job.RepositoryId != a.repo.Id || len(d.Job.StartCommits) != 3 {
		t.Fatalf("%+v", d.Job)
	}
}

// The task that settles an agreement comes before all others on its two sides,
// and what is called goes into main before what calls it.
func TestTheAgreementComesFirst(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	api := a.secondRepository("api")
	agreement := a.calls(a.repo.Id, api.Id)
	own := testkit.Get[contracts.Repository](t, a.store, a.repo.Id).Name
	asked := 0
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			cmd.Tickets = &[]contracts.HandedTicket{draft("a", []int{1, 2}, []string{}, a.repo.Id, api.Id)}
		}
		if cmd.Tasks != nil {
			// First one task over both, then two at the same time, then in order.
			asked++
			switch asked {
			case 1:
				cmd.Tasks = &[]contracts.HandedTask{part("api", api.Id, nil, "api/openapi.yaml", own+"/page.ts")}
			case 2:
				cmd.Tasks = &[]contracts.HandedTask{part("api", api.Id, nil, "openapi.yaml"), part("web", a.repo.Id, nil, "page.ts")}
			default:
				cmd.Tasks = &[]contracts.HandedTask{part("api", api.Id, nil, "api/openapi.yaml"), part("web", a.repo.Id, []string{"api"}, "page.ts")}
			}
		}
	}
	a.split()
	a.until(contracts.StageKeyTests)
	ticket := a.tickets()[0]
	if ticket.Repositories[0].RepositoryId != api.Id || ticket.Repositories[1].RepositoryId != a.repo.Id {
		t.Fatalf("%+v", ticket.Repositories)
	}
	tasks := want[[]contracts.Task](t, a.send("GET", "/tasks?ticketId="+ticket.Id, nil), 200)
	if asked != 3 || len(tasks) != 2 || len(tasks[1].DependsOnIds) != 1 || !slices.Equal(tasks[0].Files, []string{"openapi.yaml"}) || !slices.Equal(tasks[1].AgreementIds, []string{agreement.Id}) {
		t.Fatalf("%+v", tasks)
	}
}

// Somebody who cannot open a repository sees it, and is told why they cannot
// start the ticket.
func TestNoAccessToARepository(t *testing.T) {
	a := newAgents(t, "production")
	api := a.secondRepository("api")
	report := func(ids ...string) {
		t.Helper()
		ids = append([]string{}, ids...)
		body := contracts.ToolsReport{Tools: []contracts.ToolHere{}, Unreachable: &ids}
		if r := a.send("PUT", "/tools-here", body); r.status != 204 {
			t.Fatal(r.status, string(r.body))
		}
	}
	report(api.Id)
	path := contracts.TicketPathExact
	body := contracts.TicketNew{AppId: a.app.Id, Title: "Rename", Kind: contracts.TicketKindBug, Path: &path, Note: note(), RepositoryIds: &[]string{a.repo.Id, api.Id}}
	ticket := want[contracts.Ticket](t, a.send("POST", "/tickets", body), 201)
	if len(ticket.Repositories) != 2 {
		t.Fatalf("%+v", ticket)
	}
	start := contracts.StartCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}
	r := a.send("POST", "/commands/start", start)
	refused(t, r, 403, contracts.ErrorCodeNotAllowed)
	if !strings.Contains(string(r.body), "This ticket changes api, and you have no access to it") {
		t.Fatal(string(r.body))
	}
	begin := true
	body.Begin = &begin
	refused(t, a.send("POST", "/tickets", body), 403, contracts.ErrorCodeNotAllowed)
	report()
	a.command("start", start)
}
