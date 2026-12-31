package api

import (
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// planned takes a ticket to its build, with three tasks that need nothing. The
// first one is being worked on.
func planned(t *testing.T) (a *agents, first contracts.JobDelivery, task func(end string) contracts.Task) {
	t.Helper()
	a = newAgents(t, "production")
	a.screens = false
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tasks != nil {
			one := part("a", a.repo.Id, nil, "a.go")
			one.Title = ptr("Write the **ledger** entries")
			cmd.Tasks = &[]contracts.HandedTask{one, part("b", a.repo.Id, nil, "b.go"), part("c", a.repo.Id, nil, "c.go")}
		}
	}
	a.split()
	first = a.until(contracts.StageKeyBuild)
	return a, first, func(end string) contracts.Task {
		for _, one := range testkit.List[contracts.Task](t, a.store) {
			if one.TicketId == first.StageRun.ItemId && strings.HasSuffix(string(one.Number), end) {
				return one
			}
		}
		t.Fatal("no task", end)
		return contracts.Task{}
	}
}

// nothingFor says that no job is given out to somebody who works on these.
func (a *agents) nothingFor(working ...string) {
	a.t.Helper()
	if r := a.send("POST", "/jobs/take", takeCommand("mac", working...)); r.status != 204 {
		a.t.Fatalf("something was given out: %s", r.body)
	}
}

func TestAPlanIsChangedWhileItWaits(t *testing.T) {
	a, first, task := planned(t)
	if title := task("T1").Title; title == nil || *title != "Write the ledger entries" {
		t.Error(title)
	}
	change := func(end string, files, after []string) response {
		one := task(end)
		return a.send("PATCH", "/tasks/"+one.Id, contracts.TaskChange{Revision: one.Revision, Files: &files, DependsOnIds: &after})
	}
	b := task("T2").Id

	r := change("T3", []string{"c.go", "b.go"}, []string{})
	refused(t, r, 400, contracts.ErrorCodeInvalid)
	if !strings.Contains(string(r.body), "would both change “b.go”") {
		t.Errorf("%s", r.body)
	}
	// A folder holds its files.
	refused(t, change("T3", []string{"./a.go"}, []string{}), 400, contracts.ErrorCodeInvalid)
	refused(t, change("T3", []string{"**"}, []string{}), 400, contracts.ErrorCodeInvalid)
	// The work on the first one has begun.
	refused(t, change("T1", []string{"z.go"}, []string{}), 409, contracts.ErrorCodeWrongStep)

	got := want[contracts.Task](t, change("T3", []string{" c.go ", "b.go", "b.go", ""}, []string{b}), 200)
	if len(got.Files) != 2 || got.Files[0] != "c.go" {
		t.Errorf("%+v", got.Files)
	}
	refused(t, change("T2", []string{"b.go"}, []string{got.Id}), 400, contracts.ErrorCodeInvalid)

	// Its job was there before the change, and still does not begin.
	second := a.take("mac", first.Job.Id)
	if *second.Job.TaskId != b {
		t.Fatal("another task began")
	}
	a.nothingFor(first.Job.Id, second.Job.Id)
	a.handIn(second, a.result(second))
	if third := a.take("mac", first.Job.Id); *third.Job.TaskId != got.Id {
		t.Fatal("it does not begin after the one that it waited for")
	}
}

// However two tasks came to have the same file, they never begin together.
func TestOneFileIsNeverChangedByTwoAtOnce(t *testing.T) {
	a, first, task := planned(t)
	for _, end := range []string{"T2", "T3"} {
		one := task(end)
		one.Files = []string{"a.go"}
		testkit.Save(t, a.store, &one)
	}
	a.nothingFor(first.Job.Id)
	a.handIn(first, a.result(first))
	second := a.take("mac")
	a.nothingFor(second.Job.Id)
	a.handIn(second, a.result(second))
	a.work()
	if state := testkit.Get[contracts.Ticket](t, a.store, first.StageRun.ItemId).State; state == contracts.TicketStateInDev {
		t.Error("the ticket did not go on")
	}
}

func TestAgreementsOfATicket(t *testing.T) {
	a, first, task := planned(t)
	agreement := contracts.Agreement{FromRepositoryId: a.repo.Id, ToRepositoryId: "other", Kind: contracts.AgreementKindOpenapi, File: "api.yaml", Version: 2, Tests: []string{}}
	testkit.Save(t, a.store, &agreement)
	other := agreement
	other.Id, other.Revision = "", 0
	testkit.Save(t, a.store, &other)
	path := "/tickets/" + first.StageRun.ItemId + "/agreements"
	if got := want[[]contracts.Agreement](t, a.send("GET", path, nil), 200); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
	one := task("T2")
	one.AgreementIds = []string{agreement.Id}
	testkit.Save(t, a.store, &one)
	if got := want[[]contracts.Agreement](t, a.send("GET", path, nil), 200); len(got) != 1 || got[0].Id != agreement.Id {
		t.Fatalf("%+v", got)
	}
	refused(t, a.send("GET", "/tickets/none/agreements", nil), 404, contracts.ErrorCodeNotFound)
}
