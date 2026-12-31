package api

import (
	"context"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const commands = 30

type walker struct {
	*agents
	random *rand.Rand
	log    []string
}

func pick[T any](w *walker, all []T) (one T, ok bool) {
	if len(all) == 0 {
		return one, false
	}
	return all[w.random.IntN(len(all))], true
}

func (w *walker) chance(percent int) bool { return w.random.IntN(100) < percent }

// post sends a command, which may be refused but never fail.
func (w *walker) post(path string, body any, headers ...string) {
	r := w.send("POST", path, body, headers...)
	w.log = append(w.log, fmt.Sprintf("%s %d %s", path, r.status, r.body[:min(len(r.body), 100)]))
	if r.status >= 500 {
		w.t.Fatalf("%s: %d %+v", path, r.status, body)
	}
}

func text(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func (w *walker) item() (contracts.ItemKind, string, bool) {
	if w.chance(40) {
		idea, ok := pick(w, testkit.List[contracts.Idea](w.t, w.store))
		return contracts.ItemKindIdea, idea.Id, ok
	}
	if w.chance(10) {
		task, ok := pick(w, testkit.List[contracts.Task](w.t, w.store))
		return contracts.ItemKindTask, task.Id, ok
	}
	ticket, ok := pick(w, w.tickets())
	return contracts.ItemKindTicket, ticket.Id, ok
}

// runJob takes the next job and does one of the things an agent can do.
func (w *walker) runJob() {
	r := w.send("POST", "/jobs/take", takeCommand("mac"))
	if r.status == 204 {
		return
	}
	d := want[contracts.JobDelivery](w.t, r, 200)
	switch {
	case w.chance(4):
		w.post("/commands/ask", contracts.AskCommand{
			CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Question: "Which?", Reason: "Two"}, "Job-Token", d.Token)
	case w.chance(4):
		w.post("/commands/blocked", contracts.BlockedCommand{
			CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Reason: "No", Tried: []string{}}, "Job-Token", d.Token)
	case w.chance(8):
		whys := []contracts.BreakReason{"crashed", "crashed", "crashed", "paused", "stopped", "asked", "too_many_requests"}
		why, _ := pick(w, whys)
		w.post("/commands/broke-off", brokeOffCommand(d, why), "Job-Token", d.Token)
	case w.chance(5):
		// Left open.
	default:
		cmd := w.result(d)
		place, how := "a.go", "Run it"
		if w.chance(5) {
			cmd.Findings = &[]contracts.Finding{{Text: "Wrong", Place: &place, HowToSee: &how, Blocks: true}}
		}
		if w.chance(5) {
			failed(&cmd)
		}
		if w.chance(5) {
			cmd.Risks = &[]contracts.RiskKind{contracts.RiskKindMoney}
		}
		if cmd.Tickets != nil && w.chance(90) {
			for i := range *cmd.Tickets {
				(*cmd.Tickets)[i].FromPrototype, (*cmd.Tickets)[i].Range = ptr(contracts.PrototypePartChange), &contracts.PriceRange{Low: 1, High: 2}
			}
		}
		w.proof(d, &cmd)
		if w.chance(20) {
			w.post("/commands/change-document", w.change())
		}
		w.post("/commands/hand-in", cmd, "Job-Token", d.Token)
	}
}

// proof lets tests fail, once in a while always with the same error, and lets
// builders contest what came back.
func (w *walker) proof(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
	if cmd.TestRuns != nil && w.chance(10) {
		tested(d, cmd, contracts.CheckOutcomeFailed)
		if w.chance(50) {
			(*cmd.TestRuns)[0].Failure.Happened += id()
		}
	}
	if cmd.TestRuns != nil && w.chance(5) {
		(*cmd.TestRuns)[0].Unreliable = []string{"sometimes"}
	}
	switch d.StageRun.Stage {
	case contracts.StageKeyBuild:
		if w.chance(20) {
			cmd.NoTest = ptr("A word")
		}
		if w.chance(40) {
			cmd.LooksTheSame = ptr("A clean-up")
		}
		for i, f := range d.Job.Failures {
			if f.Check == "Review" && f.Final == nil && cmd.Contested == nil && w.chance(60) {
				cmd.Contested = &[]contracts.Contested{{Number: i + 1, Reason: "It is wanted"}}
			}
		}
	case contracts.StageKeyReview:
		cmd.NoTestConfirmed = ptr(w.chance(90))
		cmd.LooksTheSameConfirmed = ptr(w.chance(90))
		if d.Job.Copy != nil && strings.HasPrefix(*d.Job.Copy, "One point") && w.chance(50) {
			cmd.Findings = blocks("It is wrong")
		}
	}
}

func (w *walker) change() contracts.ChangeDocumentCommand {
	d, _ := pick(w, testkit.List[contracts.Document](w.t, w.store))
	return contracts.ChangeDocumentCommand{CommandId: id(), DocumentId: d.Id, Revision: d.Revision, Content: fmt.Sprint(w.random.Int())}
}

func (w *walker) decide() {
	cards := w.cards("")
	if w.chance(10) {
		cards = testkit.List[contracts.Decision](w.t, w.store)
	}
	card, ok := pick(w, cards)
	if !ok {
		return
	}
	if w.chance(15) {
		cmd := contracts.SendBackCommand{CommandId: id(), DecisionId: card.Id, Note: "Again", Versions: card.Versions, Commits: card.Commits}
		if w.chance(40) {
			stage := []contracts.StageKey{"discovery", "prd", "map", "screens", "slicing", "tests", "build", "review"}[w.random.IntN(8)]
			cmd.Stage = &stage
		}
		w.post("/commands/send-back", cmd)
		return
	}
	cmd := seen(card)
	note := "Fine"
	cmd.Note = &note
	if card.Options != nil {
		option, _ := pick(w, *card.Options)
		cmd.Answer = option.Key
	}
	w.post("/commands/decide", cmd)
	if w.chance(60) {
		w.post("/commands/start-now", contracts.StartNowCommand{CommandId: id(), DecisionId: card.Id})
	}
}

func (w *walker) step() {
	switch n := w.random.IntN(100); {
	case n < 45:
		w.runJob()
	case n < 65:
		w.decide()
	case n < 70:
		w.due(time.Duration(w.random.IntN(20)) * time.Second)
	case n < 74:
		if card, ok := pick(w, testkit.List[contracts.Decision](w.t, w.store)); ok {
			w.post("/commands/take-back", contracts.TakeBackCommand{CommandId: id(), DecisionId: &card.Id})
		}
	case n < 77:
		if ticket, ok := pick(w, w.tickets()); ok {
			w.post("/commands/take-back", contracts.TakeBackCommand{CommandId: id(), TicketId: &ticket.Id})
		}
	case n < 81:
		if kind, item, ok := w.item(); ok && w.chance(40) {
			w.post("/commands/promote", promote(kind, item, "mvp"))
			return
		}
		if w.chance(50) {
			idea := w.idea("More")
			cmd := startCommand(contracts.ItemKindIdea, idea.Id)
			if w.chance(20) {
				until := []contracts.IdeaUntil{"what", "look", "plan_price"}[w.random.IntN(3)]
				cmd.Until = &until
			}
			w.post("/commands/start", cmd)
			return
		}
		path := []contracts.TicketPath{"quick_fix", "exact"}[w.random.IntN(2)]
		w.quick(path)
	case n < 86:
		if kind, item, ok := w.item(); ok {
			w.post("/commands/start", startCommand(kind, item))
		}
	case n < 89:
		if kind, item, ok := w.item(); ok {
			w.post("/commands/cancel", contracts.CancelCommand{CommandId: id(), ItemKind: kind, ItemId: item})
		}
	case n < 92:
		if kind, item, ok := w.item(); ok {
			w.post("/commands/pause", contracts.PauseCommand{CommandId: id(), ItemKind: kind, ItemId: item})
		}
	case n < 97:
		if kind, item, ok := w.item(); ok {
			w.post("/commands/continue", contracts.ContinueCommand{CommandId: id(), ItemKind: kind, ItemId: item})
		}
	case n < 99:
		w.plan()
	default:
		if len(testkit.List[contracts.Document](w.t, w.store)) > 0 {
			w.post("/commands/change-document", w.change())
		}
	}
}

// plan does one of the things that a person can do with releases.
func (w *walker) plan() {
	release, ok := pick(w, testkit.List[contracts.Release](w.t, w.store))
	if !ok || w.chance(10) {
		w.post("/releases", contracts.ReleaseNew{AppId: w.app.Id, Name: "Refunds"})
		return
	}
	ids := []string{}
	for _, t := range w.tickets() {
		if w.chance(50) {
			ids = append(ids, t.Id)
		}
	}
	switch {
	case w.chance(60):
		r := w.setTickets(release.Id, ids...)
		if r.status >= 500 {
			w.t.Fatalf("%d %s", r.status, r.body)
		}
	case w.chance(30):
		w.post("/commands/merge-order", contracts.MergeOrderCommand{CommandId: id(), AppId: w.app.Id, TicketIds: ids})
	default:
		step, _ := pick(w, []contracts.ReleaseStep{"go_on", "reopen", "released", "cancel"})
		w.post("/commands/release-step", contracts.ReleaseStepCommand{CommandId: id(), ReleaseId: release.Id, Step: step, Reason: ptr("Why")})
	}
	w.send("GET", "/apps/"+w.app.Id+"/merge-queue", nil)
}

// releases are asked about, ready or out only when all their tickets are in main.
func (w *walker) releases(fail func(string, ...any)) {
	for _, r := range testkit.List[contracts.Release](w.t, w.store) {
		asked := slices.ContainsFunc(w.cards(contracts.DecisionKindRelease), func(c contracts.Decision) bool { return c.ItemId == r.Id })
		ready := r.State == contracts.ReleaseStateReadyToRelease || r.State == contracts.ReleaseStateReleased
		if (asked || ready) && len(r.Commits) == 0 {
			fail("%s has no point of main", r.Number)
		}
		for _, id := range r.TicketIds {
			t := w.ticketNow(id)
			if (asked || ready) && t.State != contracts.TicketStateCancelled && !mergedTicket(t) {
				fail("%s is in %s, which is %s, but not in main", t.Number, r.Number, r.State)
			}
			if in := t.ReleaseId != nil && *t.ReleaseId == r.Id; in == (r.State == contracts.ReleaseStateCancelled) {
				fail("%s and %s do not agree", t.Number, r.Number)
			}
		}
	}
}

// rules are what holds after every command.
func (w *walker) rules() {
	w.t.Helper()
	fail := func(format string, args ...any) {
		for _, line := range w.log[max(0, len(w.log)-12):] {
			w.t.Log(line)
		}
		w.t.Fatalf(format, args...)
	}
	cards := map[string]bool{}
	for _, c := range w.cards("") {
		job := ""
		if c.JobId != nil {
			job = *c.JobId
		}
		key := string(c.Kind) + c.ItemId + job
		if cards[key] {
			fail("two open %q cards for one item", c.Kind)
		}
		cards[key] = true
	}
	runs := testkit.List[contracts.StageRun](w.t, w.store)
	open := map[string]bool{}
	byItem := map[string][]contracts.StageRun{}
	for _, r := range runs {
		open[r.Id] = r.State != contracts.StageRunStateDone && r.State != contracts.StageRunStateSkipped
		byItem[r.ItemId] = append(byItem[r.ItemId], r)
	}
	for _, j := range testkit.List[contracts.Job](w.t, w.store) {
		if j.End == nil && !open[j.StageRunId] {
			fail("a job without an open run: %+v", j)
		}
	}
	w.releases(fail)
	tickets := w.tickets()
	for _, t := range tickets {
		if own := byItem[t.Id]; len(own) > 0 && own[0].Strategy.Lands != contracts.LandsMain && mergedTicket(t) {
			fail("%s reached main, and it is a prototype", t.Number)
		}
		facts := contracts.ItemFacts{
			Kind: contracts.ItemKindTicket, Runs: byItem[t.Id], WaitsForScreens: t.State == contracts.TicketStateWaitingForScreens,
		}
		if got := contracts.StateOf(facts); t.State != contracts.TicketStateCancelled && t.State != contracts.TicketStateReleased && got != string(t.State) {
			fail("ticket is %s, worked out %s: %+v", t.State, got, byItem[t.Id])
		}
	}
	for _, i := range testkit.List[contracts.Idea](w.t, w.store) {
		if i.State == contracts.IdeaStateCancelled || i.State == contracts.IdeaStateDeclined {
			continue
		}
		facts := contracts.ItemFacts{Kind: contracts.ItemKindIdea, Runs: byItem[i.Id], Sent: i.State != contracts.IdeaStateDraft}
		if i.Until != nil {
			facts.Until = *i.Until
		}
		for _, t := range tickets {
			if t.IdeaId != nil && *t.IdeaId == i.Id {
				facts.Tickets = append(facts.Tickets, t.State)
			}
		}
		if got := contracts.StateOf(facts); got != string(i.State) {
			fail("idea is %s, worked out %s: %+v", i.State, got, byItem[i.Id])
		}
	}
	before := w.latest()
	if err := w.service.Advance(context.Background()); err != nil {
		fail("advance: %v", err)
	}
	if after := w.latest(); after != before {
		events, err := w.store.Events(before, 20)
		if err != nil {
			fail("%v", err)
		}
		for _, e := range events {
			w.t.Logf("%s %s %q -> %q", e.Object, e.Id, text(e.Before), text(e.After))
		}
		fail("advance found something to do")
	}
}

func TestRandomWalk(t *testing.T) {
	if testing.Short() {
		t.Skip("takes a while")
	}
	seed := uint64(1)
	strategies := []string{"production", "mvp", "prototype"}
	for n := range sequences {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			t.Parallel()
			w := &walker{agents: newAgents(t, strategies[n%3]), random: rand.New(rand.NewPCG(seed, uint64(n)))}
			w.screens = w.chance(50)
			w.started("Pay later")
			for range commands {
				w.step()
				w.rules()
			}
		})
	}
}
