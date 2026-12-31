package api

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (a *agents) release(name string, tickets ...contracts.Ticket) contracts.Release {
	a.t.Helper()
	made := want[contracts.Release](a.t, a.send("POST", "/releases", contracts.ReleaseNew{AppId: a.app.Id, Name: name, Date: ptr("2026-03-09")}), 201)
	ids := []string{}
	for _, t := range tickets {
		ids = append(ids, t.Id)
	}
	if len(ids) == 0 {
		return made
	}
	return want[contracts.Release](a.t, a.setTickets(made.Id, ids...), 200)
}

func (a *agents) setTickets(release string, ids ...string) response {
	a.t.Helper()
	return a.send("PATCH", "/releases/"+release, contracts.ReleaseChange{Revision: a.releaseNow(release).Revision, TicketIds: &ids})
}

func (a *agents) releaseNow(id string) contracts.Release {
	a.t.Helper()
	return testkit.Get[contracts.Release](a.t, a.store, id)
}

func (a *agents) step(release string, step contracts.ReleaseStep, reason string) response {
	a.t.Helper()
	return a.send("POST", "/commands/release-step", contracts.ReleaseStepCommand{CommandId: id(), ReleaseId: release, Step: step, Reason: &reason})
}

func (a *agents) queue() []contracts.MergeEntry {
	a.t.Helper()
	return want[contracts.MergeQueue](a.t, a.send("GET", "/apps/"+a.app.Id+"/merge-queue", nil), 200).Entries
}

func (a *agents) history(release string) (lines []string) {
	a.t.Helper()
	for _, line := range want[[]contracts.HistoryLine](a.t, a.send("GET", "/releases/"+release+"/history", nil), 200) {
		who := "app"
		if line.PersonId != nil {
			who = "person"
		}
		lines = append(lines, who+": "+line.Text)
	}
	return lines
}

func (a *agents) failsMerge(d contracts.JobDelivery) {
	a.t.Helper()
	cmd := a.result(d)
	cmd.Commit = nil
	failed(&cmd)
	a.handIn(d, cmd)
}

func TestARelease(t *testing.T) {
	a := newAgents(t, "production")
	first, second := a.accepted(a.repo.Id), a.quick(contracts.TicketPathExact, a.repo.Id)
	release := a.release("Refunds", first, second)

	d := a.until(contracts.StageKeyRelease)
	wantState(t, a.releaseNow(release.Id).State, contracts.ReleaseStateMerging)
	refused(t, a.setTickets(release.Id, second.Id), 409, contracts.ErrorCodeWrongStep)
	a.handIn(d, a.result(d))
	a.work()
	// One of the two is still to be tried.
	if got := a.releaseNow(release.Id); got.State != contracts.ReleaseStatePlanned || len(got.Commits) != 0 || len(a.cards(contracts.DecisionKindRelease)) != 0 {
		t.Fatalf("%+v", got)
	}
	a.yes(contracts.DecisionKindAccept)
	a.work()

	// Both are in main: the point is the version that was tested, and it stays
	// there when more gets into main.
	point := []contracts.RepositoryCommit{{RepositoryId: a.repo.Id, Commit: a.goodCommit(a.repo.Id)}}
	card := a.card(contracts.DecisionKindRelease)
	if !slices.Equal(card.Commits, point) || !slices.Equal(a.releaseNow(release.Id).Commits, point) ||
		card.Question != "Is Refunds ready to release?" || !slices.Contains(card.Facts, "2 tickets in main") {
		t.Fatalf("%+v", card)
	}
	third := a.accepted(a.repo.Id)
	a.work()
	if a.goodCommit(a.repo.Id) == point[0].Commit || !slices.Equal(a.releaseNow(release.Id).Commits, point) || a.card(contracts.DecisionKindRelease).Id != card.Id {
		t.Fatal("the point moved with main")
	}
	refused(t, a.setTickets(release.Id, first.Id), 409, contracts.ErrorCodeWrongStep)

	// A third ticket is another release: it is asked again.
	want[contracts.Release](t, a.setTickets(release.Id, first.Id, second.Id, third.Id), 200)
	if again := a.card(contracts.DecisionKindRelease); again.Id == card.Id || again.Commits[0].Commit != a.goodCommit(a.repo.Id) {
		t.Fatalf("%+v", again)
	}

	// Held, with the reason, until somebody goes on.
	a.sendBack(contracts.DecisionKindRelease, "The texts are missing", "")
	held := a.releaseNow(release.Id)
	if held.State != contracts.ReleaseStatePlanned || len(held.Flags) != 1 || held.Flags[0].Reason != "The texts are missing" ||
		*held.Flags[0].ClearedBy.PersonId != a.me.Id || a.openKinds() != "" {
		t.Fatalf("%+v %s", held, a.openKinds())
	}
	refused(t, a.step(release.Id, contracts.ReleaseStepReleased, ""), 409, contracts.ErrorCodeWrongStep)
	want[contracts.CommandAnswer](t, a.step(release.Id, contracts.ReleaseStepGoOn, ""), 200)
	a.yes(contracts.DecisionKindRelease)
	wantState(t, a.releaseNow(release.Id).State, contracts.ReleaseStateReadyToRelease)

	// Ready is closed for changes, also for taking a ticket out of main.
	if err := a.service.Advance(t.Context()); err != nil {
		t.Fatal(err)
	}
	wantState(t, a.releaseNow(release.Id).State, contracts.ReleaseStateReadyToRelease)
	refused(t, a.setTickets(release.Id, first.Id), 409, contracts.ErrorCodeWrongStep)
	refused(t, a.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), TicketId: &first.Id}), 409, contracts.ErrorCodeWrongStep)
	refused(t, a.step(release.Id, contracts.ReleaseStepReopen, " "), 400, contracts.ErrorCodeInvalid)
	want[contracts.CommandAnswer](t, a.step(release.Id, contracts.ReleaseStepReopen, "One more fix"), 200)
	wantState(t, a.releaseNow(release.Id).State, contracts.ReleaseStatePlanned)
	a.yes(contracts.DecisionKindRelease)

	want[contracts.CommandAnswer](t, a.step(release.Id, contracts.ReleaseStepReleased, ""), 200)
	if got := a.releaseNow(release.Id); got.State != contracts.ReleaseStateReleased || got.ReleasedAt == nil {
		t.Fatalf("%+v", got)
	}
	for _, one := range []contracts.Ticket{first, second, third} {
		wantState(t, a.ticketNow(one.Id).State, contracts.TicketStateReleased)
	}
	again := want[contracts.CommandAnswer](t, a.step(release.Id, contracts.ReleaseStepReleased, ""), 200)
	if again.Effect != contracts.EffectNothing {
		t.Fatalf("%+v", again)
	}
	refused(t, a.step(release.Id, contracts.ReleaseStepCancel, ""), 409, contracts.ErrorCodeWrongStep)

	lines := strings.Join(a.history(release.Id), "\n")
	for _, line := range []string{
		"person: created the release.", "person: added A fix, A fix.", "app: 2 tickets of the release are in main and work together.",
		"person: put the release on hold: The texts are missing", "person: went on with the release.", "person: decided: ready to release",
		"person: opened the release again: One more fix", "person: marked the release as released.",
	} {
		if !strings.Contains(lines, line) {
			t.Errorf("%q is not in the history:\n%s", line, lines)
		}
	}
}

func TestATicketThatIsTakenBackLeavesTheRelease(t *testing.T) {
	a := newAgents(t, "production")
	first, second := a.accepted(a.repo.Id), a.accepted(a.repo.Id)
	release := a.release("Refunds", first, second)
	a.work()
	a.card(contracts.DecisionKindRelease)

	want[contracts.CommandAnswer](t, a.send("POST", "/commands/take-back", contracts.TakeBackCommand{CommandId: id(), TicketId: &first.Id}), 200)
	if len(a.cards(contracts.DecisionKindRelease)) != 0 || len(a.releaseNow(release.Id).Commits) != 0 {
		t.Fatal("it is still asked while a ticket leaves main")
	}
	a.work()
	a.yes(contracts.DecisionKindAccept)
	want[contracts.Release](t, a.setTickets(release.Id, second.Id), 200)
	if card := a.card(contracts.DecisionKindRelease); !slices.Contains(card.Facts, "1 ticket in main") || card.Commits[0].Commit != a.goodCommit(a.repo.Id) {
		t.Fatalf("%+v", card)
	}
	// A cancelled ticket holds nothing up.
	want[contracts.Release](t, a.setTickets(release.Id, second.Id, first.Id), 200)
	if len(a.cards(contracts.DecisionKindRelease)) != 0 {
		t.Fatal("asked too early")
	}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel", contracts.CancelCommand{CommandId: id(), ItemKind: "ticket", ItemId: first.Id}), 200)
	a.yes(contracts.DecisionKindRelease)
	if got := a.releaseNow(release.Id); !slices.Equal(got.TicketIds, []string{second.Id}) || a.ticketNow(first.Id).ReleaseId != nil {
		t.Fatalf("%+v", got)
	}
}

func TestWhatStaysOutOfMainIsInNoRelease(t *testing.T) {
	a := newAgents(t, "prototype")
	a.prototype()
	own := a.tickets()[0]
	release := a.release("Refunds")
	refused(t, a.setTickets(release.Id, own.Id), 409, contracts.ErrorCodeWrongStep)
	refused(t, a.send("PATCH", "/tickets/"+own.Id, contracts.TicketChange{Revision: a.ticketNow(own.Id).Revision, ReleaseId: &release.Id}), 409, contracts.ErrorCodeWrongStep)
}

func TestACancelledReleaseFreesItsTickets(t *testing.T) {
	a := newAgents(t, "production")
	first, second := a.quick(contracts.TicketPathExact), a.quick(contracts.TicketPathExact)
	release, other := a.release("Refunds", first, second), a.release("Later")
	want[contracts.CommandAnswer](t, a.step(release.Id, contracts.ReleaseStepCancel, ""), 200)
	wantState(t, a.releaseNow(release.Id).State, contracts.ReleaseStateCancelled)
	if a.ticketNow(first.Id).ReleaseId != nil || a.ticketNow(first.Id).State == contracts.TicketStateCancelled {
		t.Fatalf("%+v", a.ticketNow(first.Id))
	}
	want[contracts.Release](t, a.setTickets(other.Id, second.Id), 200)
	want[contracts.CommandAnswer](t, a.step(release.Id, contracts.ReleaseStepReopen, ""), 200)
	if got := a.releaseNow(release.Id); got.State != contracts.ReleaseStatePlanned || !slices.Equal(got.TicketIds, []string{first.Id}) ||
		*a.ticketNow(second.Id).ReleaseId != other.Id {
		t.Fatalf("%+v", got)
	}

	// What is in main cannot be left behind.
	a.work()
	a.yes(contracts.DecisionKindAccept)
	a.yes(contracts.DecisionKindAccept)
	a.work()
	refused(t, a.step(release.Id, contracts.ReleaseStepCancel, ""), 409, contracts.ErrorCodeWrongStep)
}

func TestTheMergeQueueAndItsOrder(t *testing.T) {
	a := newAgents(t, "production")
	first, second, third := a.accepted(), a.quick(contracts.TicketPathExact), a.quick(contracts.TicketPathExact)
	d := a.until(contracts.StageKeyRelease)
	for len(a.queue()) < 3 {
		if other, ok := a.takes("linux"); ok {
			a.handIn(other, a.result(other))
			continue
		}
		a.yes(contracts.DecisionKindAccept)
	}
	ids := func() (all []string) {
		for _, e := range a.queue() {
			all = append(all, string(e.State)+" "+e.TicketId)
		}
		return all
	}
	last := []string{ids()[1], ids()[2]}
	slices.Reverse(last)
	order := []string{strings.TrimPrefix(last[0], "waiting "), strings.TrimPrefix(last[1], "waiting ")}
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/merge-order", contracts.MergeOrderCommand{CommandId: id(), AppId: a.app.Id, TicketIds: order}), 200)
	if !slices.Equal(ids(), append([]string{"merging " + first.Id}, last...)) || !slices.Contains(order, second.Id) || !slices.Contains(order, third.Id) {
		t.Fatal(ids())
	}
	a.handIn(d, a.result(d))
	if next := a.take("mac"); next.StageRun.ItemId != order[0] {
		t.Fatal("the order of a person does not count")
	}
	twice := contracts.MergeOrderCommand{CommandId: id(), AppId: a.app.Id, TicketIds: []string{first.Id, first.Id}}
	refused(t, a.send("POST", "/commands/merge-order", twice), 400, contracts.ErrorCodeInvalid)
}

func TestAFailedMergeIsNamed(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.accepted()
	a.failsMerge(a.take("mac"))
	queue := a.queue()
	if len(queue) != 1 || queue[0].TicketId != ticket.Id || queue[0].State != contracts.MergeEntryStateFailed ||
		*queue[0].Why != "tests: expected pass, got fail" || queue[0].Stops {
		t.Fatalf("%+v", queue)
	}
	// The agents repair it. Then it is accepted and merged again.
	a.work()
	a.yes(contracts.DecisionKindAccept)
	if queue = a.queue(); queue[0].State != contracts.MergeEntryStateWaiting {
		t.Fatalf("%+v", queue)
	}
	a.work()
	if len(a.queue()) != 0 || !mergedTicket(a.ticketNow(ticket.Id)) {
		t.Fatalf("%+v", a.queue())
	}
}

// A part of the ticket is in main and the next part fails there: nothing else is
// merged on top of that before a person settled it.
func TestATestThatFailsAfterAMergeStopsTheQueue(t *testing.T) {
	a := newAgents(t, "production")
	web := a.secondRepository("web")
	half := a.accepted(a.repo.Id, web.Id)
	a.one()
	a.failsMerge(a.take("mac"))
	other := a.quick(contracts.TicketPathExact, a.repo.Id)
	a.work()
	a.yes(contracts.DecisionKindAccept)
	if d, ok := a.takes("mac"); ok {
		t.Fatalf("merged on top of half a ticket: %+v", d.StageRun)
	}
	queue := a.queue()
	if len(queue) != 2 || queue[0].TicketId != half.Id || !queue[0].Stops || queue[1].TicketId != other.Id || queue[1].Why == nil {
		t.Fatalf("%+v", queue)
	}
	a.answer(a.card(contracts.DecisionKindStuck), "try_again")
	a.work()
	if !mergedTicket(a.ticketNow(half.Id)) || !mergedTicket(a.ticketNow(other.Id)) {
		t.Fatal("the queue does not go on")
	}
}

func TestOnlyWhoDecidesGoesOnWithARelease(t *testing.T) {
	e := newTeam(t)
	release := want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: e.app.Id, Name: "1"}), 201)
	release.Flags = []contracts.Flag{{Kind: contracts.FlagKindPaused, Reason: "Wait"}}
	testkit.Save(t, e.store, &release)
	cmd := func() contracts.ReleaseStepCommand {
		return contracts.ReleaseStepCommand{CommandId: id(), ReleaseId: release.Id, Step: contracts.ReleaseStepGoOn}
	}
	refused(t, e.as("product", "POST", "/commands/release-step", cmd()), 403, contracts.ErrorCodeNotAllowed)
	want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/release-step", cmd()), 200)
}

// The app stops at “Ready to release”. There is no address that deploys.
func TestNothingDeploys(t *testing.T) {
	routes, err := os.ReadFile("api.go")
	if err != nil {
		t.Fatal(err)
	}
	if found := regexp.MustCompile(`(?i)handle\("[^"]*(deploy|publish|rollout)[^"]*"`).Find(routes); found != nil {
		t.Fatalf("%s", found)
	}
}

// Nor does a word say so. Only a person puts something live.
func TestNoWordSaysThatItWasDeployed(t *testing.T) {
	says := regexp.MustCompile(`(?i)\b(was|is|has been|have been|been|we|asmodeus|app) (now )?(deployed|put live|published)\b|\bis (now )?live\b|\bdeployed (to|on)\b|\bdeploy now\b`)
	for _, root := range []string{"../../internal", "../../../desktop/src", "../../../runner/src"} {
		err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || strings.Contains(path, "test") || !slices.Contains([]string{".go", ".ts", ".tsx"}, filepath.Ext(path)) {
				return err
			}
			text, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			for _, line := range strings.Split(string(text), "\n") {
				if found := says.FindString(line); found != "" && !strings.Contains(line, "Nothing is deployed") &&
					!strings.Contains(line, "when it is live") && !strings.Contains(line, "Nothing that is live changes") {
					t.Errorf("%s says %q", path, found)
				}
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}
