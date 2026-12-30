package api

import (
	"slices"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (a *agents) goodCommit(id string) string {
	a.t.Helper()
	repository, err := store.Get[contracts.Repository](a.store, id)
	if err != nil {
		a.t.Fatal(err)
	}
	if repository.LastGoodCommit == nil {
		return ""
	}
	return *repository.LastGoodCommit
}

func startOf(job contracts.Job, repository string) string {
	for _, c := range job.StartCommits {
		if c.RepositoryId == repository {
			return c.Commit
		}
	}
	return ""
}

// accepted is a quick fix that waits to be merged.
func (a *agents) accepted(repositories ...string) contracts.Ticket {
	a.t.Helper()
	ticket := a.quick(contracts.TicketPathExact, repositories...)
	a.work()
	a.yes(contracts.DecisionKindAccept)
	return ticket
}

func TestOneMergeAtATime(t *testing.T) {
	a := newAgents(t, "production")
	first := a.quick(contracts.TicketPathExact, a.repo.Id)
	second := a.quick(contracts.TicketPathExact, a.repo.Id)
	a.work()
	a.yes(contracts.DecisionKindAccept)
	a.yes(contracts.DecisionKindAccept)
	d := a.take("mac")
	if d.StageRun.Stage != contracts.StageKeyRelease || d.StageRun.ItemId != first.Id && d.StageRun.ItemId != second.Id {
		t.Fatalf("%+v", d.StageRun)
	}
	if other, ok := a.takes("linux"); ok {
		t.Fatalf("a second merge beside the first one: %+v", other.StageRun)
	}
	a.handIn(d, a.result(d))
	next := a.take("linux")
	if next.StageRun.ItemId == d.StageRun.ItemId || startOf(next.Job, a.repo.Id) != a.goodCommit(a.repo.Id) {
		t.Fatalf("%+v", next)
	}
}

func TestWhatAMergeGets(t *testing.T) {
	a := newAgents(t, "production")
	web := a.secondRepository("web")
	ticket := a.accepted(a.repo.Id, web.Id)
	before := a.goodCommit(web.Id)

	one := a.take("mac")
	m := a.material(one)
	if m.Merge == nil || m.Merge.TakeBack || m.Merge.Commit != *a.ticketNow(ticket.Id).Repositories[0].Commit || m.Waits != nil || m.Instructions != "" {
		t.Fatalf("%+v", m.Merge)
	}
	firstResult := a.result(one)
	a.handIn(one, firstResult)
	// The second is tested with the first as it is in main now.
	two := a.take("mac")
	if startOf(two.Job, a.repo.Id) != *firstResult.Commit || startOf(two.Job, web.Id) != before {
		t.Fatalf("%+v", two.Job.StartCommits)
	}
	if a.goodCommit(a.repo.Id) == *firstResult.Commit {
		t.Fatal("half a ticket counts as good")
	}
	secondResult := a.result(two)
	a.handIn(two, secondResult)
	if a.goodCommit(a.repo.Id) != *firstResult.Commit || a.goodCommit(web.Id) != *secondResult.Commit {
		t.Fatal("the commits that worked together are not kept")
	}

	want[contracts.CommandAnswer](t, a.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), TicketId: &ticket.Id}), 200)
	back := a.take("mac")
	m = a.material(back)
	if *back.Job.RepositoryId != web.Id || m.Merge == nil || !m.Merge.TakeBack || m.Merge.Commit != *secondResult.Commit {
		t.Fatalf("%+v %+v", back.Job, m.Merge)
	}
	result := a.result(back)
	a.handIn(back, result)
	last := a.take("mac")
	if startOf(last.Job, web.Id) != *result.Commit {
		t.Fatalf("%+v", last.Job.StartCommits)
	}
	a.handIn(last, a.result(last))
	if a.goodCommit(web.Id) != *result.Commit {
		t.Fatal("the commits after a take back are not kept")
	}
}

func TestAFailedMergeHasNoCommit(t *testing.T) {
	a := newAgents(t, "production")
	web := a.secondRepository("web")
	ticket := a.accepted(a.repo.Id, web.Id)
	a.one()
	d := a.take("mac")
	cmd := a.result(d)
	cmd.Checks = []contracts.CheckResult{{Check: "Tests on main", Outcome: contracts.CheckOutcomeFailed,
		Failure: &contracts.Failure{Check: "tests", Expected: "pass", Happened: "fail", Tried: []string{}}}}
	refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	cmd.Commit = nil
	a.handIn(d, cmd)
	card := a.card(contracts.DecisionKindStuck)
	if !slices.Equal(card.Facts, []string{"1 of 2 merged"}) ||
		!slices.Equal(said(card), []string{"failed | The merge into main was tried | Tests on main: expected pass, got fail"}) {
		t.Fatal(card.Facts, said(card))
	}
	if got := a.ticketNow(ticket.Id); !got.Repositories[0].Merged || got.Repositories[1].Merged {
		t.Fatalf("%+v", got.Repositories)
	}
}
