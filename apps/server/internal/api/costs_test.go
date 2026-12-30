package api

import (
	"context"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func paid(model string, usd float64) contracts.Usage {
	return contracts.Usage{Provider: "claude", Model: model, Size: "standard", Input: 100, Output: 100, Usd: &usd, HowKnown: "reported"}
}

func tokens(provider, model string) contracts.Usage {
	return contracts.Usage{Provider: provider, Model: model, Size: "standard", Input: 1_000_000, Output: 100_000, HowKnown: "not_known"}
}

func (e *env) costs(query string) contracts.Costs {
	e.t.Helper()
	return want[contracts.Costs](e.t, e.send("GET", "/costs"+query, nil), 200)
}

func (e *env) lines() []contracts.CostLine { return testkit.List[contracts.CostLine](e.t, e.store) }

// takes says whether a computer gets a job.
func (e *env) takes(computer string, working ...string) (contracts.JobDelivery, bool) {
	e.t.Helper()
	r := e.send("POST", "/jobs/take", takeCommand(computer, working...))
	if r.status == 204 {
		return contracts.JobDelivery{}, false
	}
	return want[contracts.JobDelivery](e.t, r, 200), true
}

func (e *env) limits(limits contracts.Limits) {
	e.t.Helper()
	app := testkit.Get[contracts.App](e.t, e.store, e.app.Id)
	app.Limits = &limits
	testkit.Save(e.t, e.store, &app)
}

func (a *agents) budgetCards() []contracts.Decision { return a.cards(contracts.DecisionKindBudget) }

func (e *env) started() contracts.Ticket {
	e.t.Helper()
	ticket := e.ticket("")
	e.begin(contracts.ItemKindTicket, ticket.Id)
	return ticket
}

func TestWhatADeliveryUsedIsKept(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	e.begin(contracts.ItemKindIdea, idea.Id)

	// A delivery that broke off keeps its cost, once, also when said again.
	first := e.take("mac")
	broke := brokeOffCommand(first, contracts.BreakReasonCrashed)
	broke.Usage = []contracts.Usage{paid("claude-sonnet-5-6", 0.4), tokens("codex", "gpt-6.2-sol"), tokens("opencode", "made-up")}
	e.twice("/commands/broke-off", broke, "Job-Token", first.Token)
	if lines := e.lines(); len(lines) != 3 || !lines[0].Stopped || lines[1].HowKnown != "worked_out" || *lines[1].Usd != 3 ||
		lines[2].HowKnown != "not_known" || lines[2].Usd != nil || *lines[2].CountsAs <= 0 || lines[2].IdeaId == nil ||
		lines[0].PersonId != e.me.Id || *lines[0].Stage != "discovery" || lines[0].Delivery != 1 {
		t.Fatalf("%+v", lines)
	}

	// A result with two entries for one model makes one line.
	second := e.take("mac")
	cmd := handInCommand(second)
	cmd.Usage = []contracts.Usage{paid("claude-sonnet-5-6", 0.25), paid("claude-sonnet-5-6", 0.5)}
	e.twice("/commands/hand-in", cmd, "Job-Token", second.Token)
	if lines := e.lines(); len(lines) != 4 || lines[3].Stopped || *lines[3].Usd != 0.75 || lines[3].Input != 200 {
		t.Fatalf("%+v", lines)
	}
	sum := e.costs("?appId=" + e.app.Id + "&by=job")
	if sum.Sum.Usd != 4.15 || sum.Sum.NotKnown != 1 || sum.Sum.CountsAs <= sum.Sum.Usd || len(sum.Groups) != 1 {
		t.Fatalf("%+v", sum)
	}
	if got := want[contracts.Idea](t, e.send("GET", "/ideas/"+idea.Id, nil), 200); got.Cost == nil || *got.Cost != 4.15 || got.PriceNotKnown == nil {
		t.Fatal(got.Cost, got.PriceNotKnown)
	}
}

func TestAResultCorrectsWhatBrokeOff(t *testing.T) {
	e := newEnv(t)
	ticket := e.started()
	d := e.take("mac")
	broke := brokeOffCommand(d, contracts.BreakReasonPaused)
	broke.Usage = []contracts.Usage{paid("claude-sonnet-5-6", 0.4)}
	e.send("POST", "/commands/broke-off", broke, "Job-Token", d.Token)
	cmd := handInCommand(d)
	cmd.Documents = []contracts.HandedDocument{document(contracts.DocumentTypeTicketPlan)}
	cmd.Tasks = &[]contracts.HandedTask{part("one", e.repo.Id, nil, "a.go")}
	cmd.Commit = nil
	if d.Job.RepositoryId != nil {
		commit := "def456"
		cmd.Commit = &commit
	}
	cmd.Usage = []contracts.Usage{paid("claude-sonnet-5-6", 0.9)}
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 200)
	if lines := e.lines(); len(lines) != 1 || lines[0].Stopped || *lines[0].Usd != 0.9 {
		t.Fatalf("%+v", lines)
	}
	if got := want[contracts.Ticket](t, e.send("GET", "/tickets/"+ticket.Id, nil), 200); *got.Spend != 0.9 || got.PriceNotKnown != nil {
		t.Fatal(*got.Spend, got.PriceNotKnown)
	}
}

func TestACancelledJobKeepsWhatItUsed(t *testing.T) {
	e := newEnv(t)
	ticket := e.started()
	d := e.take("mac")
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/cancel",
		contracts.CancelCommand{CommandId: id(), ItemKind: "ticket", ItemId: ticket.Id}), 200)
	broke := brokeOffCommand(d, contracts.BreakReasonStopped)
	broke.Usage = []contracts.Usage{paid("claude-sonnet-5-6", 0.4)}
	for range 2 {
		broke.CommandId = id()
		want[contracts.CommandAnswer](t, e.send("POST", "/commands/broke-off", broke, "Job-Token", d.Token), 200)
	}
	if lines := e.lines(); len(lines) != 1 || e.costs("?ticketId="+ticket.Id).Sum.CountsAs != 0.4 {
		t.Fatalf("%+v", lines)
	}
}

func TestTicketsAddUpToTheApp(t *testing.T) {
	e := newEnv(t)
	random := rand.New(rand.NewPCG(3, 4))
	var objects []any
	var all []float64
	for i := range 3000 {
		amount := float64(random.Int64N(5_000_000_000)) / 1e9
		line := contracts.CostLine{
			JobId: fmt.Sprint(i), Delivery: 1, AppId: e.app.Id, PersonId: e.me.Id, Stage: new(contracts.StageKey("build")), Provider: "claude",
			Model: "claude-sonnet-5-6", Size: "standard", HowKnown: "reported", Usd: &amount, CountsAs: &amount, Time: time.Now().UTC(),
		}
		if n := random.IntN(1001); n > 0 {
			ticket := fmt.Sprint("ticket", n)
			line.TicketId = &ticket
		}
		objects, all = append(objects, &line), append(all, amount)
	}
	testkit.Save(t, e.store, objects...)
	got := e.costs("?appId=" + e.app.Id + "&by=ticket")
	var groups []float64
	for _, g := range got.Groups {
		groups = append(groups, g.Sum.Usd)
	}
	if got.Sum.Usd != costs.Add(all...) || costs.Add(groups...) != got.Sum.Usd || len(got.Groups) < 900 || got.Groups[0].Key != "" {
		t.Fatal(got.Sum.Usd, costs.Add(all...), costs.Add(groups...), len(got.Groups))
	}
}

func TestCostQueries(t *testing.T) {
	e := newEnv(t)
	ticket := e.started()
	d := e.take("mac")
	broke := brokeOffCommand(d, contracts.BreakReasonCrashed)
	broke.Usage = []contracts.Usage{paid("claude-sonnet-5-6", 0.4)}
	e.send("POST", "/commands/broke-off", broke, "Job-Token", d.Token)
	release := want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: e.app.Id, Name: "One"}), 201)
	if e.costs("?releaseId="+release.Id).Sum.Lines != 0 || e.costs("?jobId="+d.Job.Id).Sum.Lines != 1 {
		t.Fatal("wrong lines")
	}
	testkit.Save(t, e.store, func() any {
		r := testkit.Get[contracts.Release](t, e.store, release.Id)
		r.TicketIds = []string{ticket.Id}
		return &r
	}())
	if e.costs("?releaseId="+release.Id).Sum.Lines != 1 ||
		e.costs("?from=2030-01-01T00:00:00Z").Sum.Lines != 0 || e.costs("?to=2030-01-01T00:00:00Z").Sum.Lines != 1 {
		t.Fatal("wrong lines")
	}
	refused(t, e.send("GET", "/costs?by=week", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("GET", "/costs?from=today", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("GET", "/costs?appId=none", nil), 404, contracts.ErrorCodeNotFound)
	refused(t, e.send("GET", "/costs/estimate", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("GET", "/costs/estimate?itemKind=ticket&itemId=none", nil), 404, contracts.ErrorCodeNotFound)
}

// The money that the person accepted is a limit: one card, once. A yes raises it
// to what the card names, and a running job is never stopped.
func TestMoneyLimitReached(t *testing.T) {
	a := newAgents(t, "production")
	a.limits(contracts.Limits{TicketUSD: new(5.0)})
	ticket := a.env.started()
	for range 3 {
		if _, ok := a.takes("mac"); ok {
			t.Fatal("work that does not fit was given out")
		}
	}
	cards := a.budgetCards()
	if len(cards) != 1 || cards[0].ItemId != ticket.Id || cards[0].MayDecide[0] != contracts.RoleOwner {
		t.Fatalf("%+v", cards)
	}
	facts := strings.Join(cards[0].Facts, " ")
	for _, words := range []string{"limit for this ticket is $5.00", "Spent so far: nothing.", "raises the limit to $6.00", "not an invoice"} {
		if !strings.Contains(facts, words) {
			t.Error(words, "is missing:", facts)
		}
	}
	a.yes(contracts.DecisionKindBudget)
	if got := testkit.Get[contracts.Ticket](t, a.store, ticket.Id); got.Limit == nil || *got.Limit != 6 {
		t.Fatal(got.Limit)
	}
	d, ok := a.takes("mac")
	if !ok {
		t.Fatal("no work after the yes")
	}
	// The money runs out while the job runs: it is not stopped.
	broke := brokeOffCommand(d, contracts.BreakReasonTooManyRequests)
	broke.Usage = []contracts.Usage{paid("claude-opus-5-6", 20)}
	if kept := a.send("POST", "/jobs/"+d.Job.Id+"/renew", contracts.RenewJob{Delivery: 1, Versions: versions}, "Job-Token", d.Token); kept.status != 200 {
		t.Fatal(string(kept.body))
	}
	a.send("POST", "/commands/broke-off", broke, "Job-Token", d.Token)
	if _, ok := a.takes("mac"); ok {
		t.Fatal("work beyond the limit was given out")
	}
	// The first card is answered, so the open one is the second.
	cards = a.budgetCards()
	if len(cards) != 1 || !strings.Contains(strings.Join(cards[0].Facts, " "), "Spent so far: $20.00") {
		t.Fatalf("%+v", cards)
	}
}

func TestANoLeavesTheWorkWaiting(t *testing.T) {
	a := newAgents(t, "production")
	a.limits(contracts.Limits{TicketUSD: new(5.0)})
	ticket := a.env.started()
	a.takes("mac")
	a.sendBack(contracts.DecisionKindBudget, "Not now", "")
	for range 3 {
		if _, ok := a.takes("mac"); ok {
			t.Fatal("work was given out after a no")
		}
	}
	if len(testkit.List[contracts.Decision](t, a.store)) != 1 || a.ticketNow(ticket.Id).Limit != nil {
		t.Fatal(a.budgetCards())
	}
	// Another limit is another question.
	a.limits(contracts.Limits{TicketUSD: new(100.0)})
	if _, ok := a.takes("mac"); !ok {
		t.Fatal("no work within the new limit")
	}
}

func TestLimitsOfIdeaAndMonth(t *testing.T) {
	for name, c := range map[string]struct {
		limits contracts.Limits
		org    bool
		words  string
		raised func(a *agents, ideaID string) float64
	}{
		"idea": {contracts.Limits{IdeaUSD: new(0.5)}, false, "for this idea", func(a *agents, ideaID string) float64 {
			return *testkit.Get[contracts.Idea](t, a.store, ideaID).Limit
		}},
		"app month": {contracts.Limits{MonthUSD: new(0.5)}, false, "for this app this month", func(a *agents, _ string) float64 {
			return *testkit.Get[contracts.App](t, a.store, a.app.Id).Limits.MonthUSD + 0.5
		}},
		"organisation month": {contracts.Limits{}, true, "for the organisation this month", func(a *agents, _ string) float64 {
			return *testkit.List[contracts.Organisation](t, a.store)[0].Limits.MonthUSD + 0.5
		}},
	} {
		t.Run(name, func(t *testing.T) {
			a := newAgents(t, "production")
			// No gate that goes on by itself lets work go past a limit.
			a.strategy(func(s *contracts.Strategy) {
				s.Gates = contracts.StrategyGates{What: contracts.GateModeAuto, Look: contracts.GateModeAuto, PlanPrice: contracts.GateModeAuto}
			})
			a.limits(c.limits)
			if c.org {
				testkit.Save(t, a.store, &contracts.Organisation{
					Name: "Us", TimeZone: "Europe/Berlin", OwnerIds: []string{a.me.Id}, Limits: &contracts.Limits{MonthUSD: new(0.5)},
				})
			}
			idea := a.idea("Pay later")
			a.begin(contracts.ItemKindIdea, idea.Id)
			a.takes("mac")
			a.takes("mac")
			cards := a.budgetCards()
			if len(cards) != 1 || !strings.Contains(cards[0].Facts[0], c.words) {
				t.Fatalf("%+v", cards)
			}
			a.yes(contracts.DecisionKindBudget)
			// A yes for a month leaves the limit of the other months as it is.
			if got := c.raised(a, idea.Id); got != 1 {
				t.Fatal(got)
			}
			if _, ok := a.takes("mac"); !ok {
				t.Fatal("no work after the yes")
			}
		})
	}
}

// The checks of a started ticket are set aside, so a new ticket waits and the
// checks go on.
func TestChecksAreSetAside(t *testing.T) {
	a := newAgents(t, "production")
	a.limits(contracts.Limits{MonthUSD: new(16.0)})
	first := a.quick(contracts.TicketPathQuickFix)
	d, ok := a.takes("mac")
	if !ok || d.StageRun.Stage != "build" {
		t.Fatal("no build")
	}
	cmd := a.result(d)
	cmd.Usage = []contracts.Usage{paid("claude-sonnet-5-6", 1)}
	a.handIn(d, cmd)
	reserved := want[contracts.CostEstimate](t, a.send("GET", "/costs/estimate?itemKind=ticket&itemId="+first.Id, nil), 200)
	if reserved.Spent != 1 || reserved.Reserved < 1 || reserved.Left == nil || *reserved.Left != 16-1-reserved.Reserved {
		t.Fatalf("%+v", reserved)
	}
	// What is left is not enough for a second ticket and its checks.
	a.limits(contracts.Limits{MonthUSD: new(reserved.Reserved + 2)})
	a.quick(contracts.TicketPathQuickFix)
	for {
		d, ok := a.takes("mac")
		if !ok {
			break
		}
		if d.StageRun.ItemId != first.Id {
			t.Fatal("a new build ate what was set aside")
		}
		a.handIn(d, a.result(d))
	}
	if !slices.Contains(a.ran, "review") || len(a.budgetCards()) != 1 {
		t.Fatal(a.ran, a.budgetCards())
	}
}

func TestTheAlertComesOnceAMonth(t *testing.T) {
	e := newEnv(t)
	e.limits(contracts.Limits{MonthUSD: new(1000.0)})
	alerts := func() (n int) {
		events, err := e.store.Events(0, 10000)
		if err != nil {
			t.Fatal(err)
		}
		for _, event := range events {
			if event.Note != nil && *event.Note == "Most of the monthly budget is used." {
				if event.Object != "app" || event.Id != e.app.Id {
					t.Fatalf("%+v", event)
				}
				n++
			}
		}
		return n
	}
	use := func(usd float64) {
		e.started()
		d := e.take("mac", e.busy()...)
		broke := brokeOffCommand(d, contracts.BreakReasonCrashed)
		broke.Usage = []contracts.Usage{paid("claude-sonnet-5-6", usd)}
		e.send("POST", "/commands/broke-off", broke, "Job-Token", d.Token)
	}
	use(700)
	if alerts() != 0 {
		t.Fatal("too early")
	}
	use(120)
	use(10)
	if alerts() != 1 {
		t.Fatal(alerts())
	}
}

// busy are the jobs that a computer has, so that it gets a new one.
func (e *env) busy() (ids []string) {
	for _, job := range testkit.List[contracts.Job](e.t, e.store) {
		if job.Computer != nil {
			ids = append(ids, job.Id)
		}
	}
	return ids
}

func TestCopiesAndAgentsOfAPerson(t *testing.T) {
	for name, limits := range map[string]contracts.Limits{
		"copies of the app": {CopiesAtOnce: new(1)}, "agents of a person": {AgentsPerPerson: new(1)},
	} {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			e.limits(limits)
			e.started()
			e.started()
			first := e.take("mac")
			if _, ok := e.takes("mac", first.Job.Id); ok {
				t.Fatal("more than one at once")
			}
			// The job that the computer has is given to it again.
			if again := e.take("mac"); again.Job.Id != first.Job.Id {
				t.Fatal("another job")
			}
		})
	}
}

// A person without the right to costs sees no amount in any answer.
func TestNoAmountForWhoMayNotSeeCosts(t *testing.T) {
	a := newAgents(t, "production")
	a.limits(contracts.Limits{TicketUSD: new(5.0), IdeaUSD: new(400.0)})
	dev := testkit.Person(t, a.store, "Dev", contracts.RoleDeveloper)
	if err := setSession(a.env, "dev-session", dev.Id); err != nil {
		t.Fatal(err)
	}
	idea := a.idea("Pay later")
	ticket := a.env.started()
	a.takes("mac")
	a.yes(contracts.DecisionKindBudget)
	d := a.take("mac")
	broke := brokeOffCommand(d, contracts.BreakReasonCrashed)
	broke.Usage = []contracts.Usage{paid("claude-sonnet-5-6", 30)}
	a.send("POST", "/commands/broke-off", broke, "Job-Token", d.Token)
	stored := testkit.Get[contracts.Idea](t, a.store, idea.Id)
	stored.Limit, stored.Range = new(50.0), &contracts.PriceRange{Low: 1, High: 2}
	stored.OwnerId = dev.Id
	ownTicket := testkit.Get[contracts.Ticket](t, a.store, ticket.Id)
	ownTicket.OwnerId = dev.Id
	testkit.Save(t, a.store, &stored, &ownTicket)
	a.takes("mac")
	cards := a.budgetCards()
	card := cards[len(cards)-1]

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	a.token = "dev-session"
	bodies := map[string]string{}
	for _, path := range []string{
		"/ideas", "/ideas/" + idea.Id, "/tickets", "/tickets/" + ticket.Id, "/decisions/" + card.Id,
		"/decisions?itemKind=ticket&itemId=" + ticket.Id, "/stage-runs?itemKind=ticket&itemId=" + ticket.Id, "/events",
		"/inbox", "/usage", "/usage?appId=" + a.app.Id,
	} {
		r := a.send("GET", path, nil)
		want[any](t, r, 200)
		bodies[path] = string(r.body)
	}
	take := a.send("POST", "/jobs/take", takeCommand("linux"))
	bodies["take"] = string(take.body)
	// A conflict repeats what is saved.
	bodies["conflict"] = string(a.send("PATCH", "/tickets/"+ticket.Id, contracts.TicketChange{Revision: 1}).body)
	bodies["change"] = string(a.send("PATCH", "/tickets/"+ticket.Id,
		contracts.TicketChange{Revision: a.ticketNow(ticket.Id).Revision}).body)
	say := seen(card)
	say.Answer = "yes"
	bodies["command"] = string(a.send("POST", "/commands/decide", say).body)
	bodies["rule"] = string(a.send("PUT", "/apps/"+a.app.Id+"/decision-rules/what",
		contracts.DecisionRuleChange{Revision: testkit.Get[contracts.App](t, a.store, a.app.Id).Revision,
			Roles: []contracts.Role{"product"}, Rule: "one is enough"}).body)
	conn := a.dial(ctx, "?after=0", &websocket.DialOptions{Subprotocols: []string{"asmodeus", "bearer.dev-session"}})
	for range want[contracts.EventList](t, a.send("GET", "/events", nil), 200).Events {
		event, err := json.Marshal(read(t, ctx, conn))
		if err != nil {
			t.Fatal(err)
		}
		bodies["live"] += string(event)
	}
	for where, body := range bodies {
		for _, money := range []string{"$", `"usd"`, `"countsAs"`, `"cost":`, `"spend"`, `"limit":`, `"range"`, `"money"`, `USD":`} {
			if strings.Contains(body, money) {
				t.Errorf("%s shows %s: %s", where, money, body)
			}
		}
	}
	refused(t, a.send("GET", "/costs", nil), 403, contracts.ErrorCodeNotAllowed)
	refused(t, a.send("GET", "/costs/estimate?itemKind=ticket&itemId="+ticket.Id, nil), 403, contracts.ErrorCodeNotAllowed)
}

func TestEstimate(t *testing.T) {
	e := newEnv(t)
	ask := func(kind contracts.ItemKind, id string) contracts.CostEstimate {
		return want[contracts.CostEstimate](t, e.send("GET", "/costs/estimate?itemKind="+string(kind)+"&itemId="+id, nil), 200)
	}
	idea := e.idea("Pay later")
	before := ask("idea", idea.Id)
	ticket := e.started()
	one := ask("ticket", ticket.Id)
	if before.From != "comparison" || before.Range.Low <= 0 || before.Range.High <= before.Range.Low || one.Range.High >= before.Range.High ||
		one.Left == nil || one.Reached != nil {
		t.Fatalf("%+v %+v", before, one)
	}
}

// Work that does not fit holds nothing back from other work.
func TestWorkThatDoesNotFitSetsNothingAside(t *testing.T) {
	a := newAgents(t, "production")
	// A ticket with a plan needs more than one with only a quick fix.
	a.limits(contracts.Limits{MonthUSD: new(8.0)})
	a.env.started()
	quick := a.quick(contracts.TicketPathQuickFix)
	d, ok := a.takes("mac")
	if !ok || d.StageRun.ItemId != quick.Id {
		t.Fatal("the work that fits waits", ok)
	}
}

func modelsHere(tool, model string, prices ...contracts.ModelPrice) contracts.ToolsHere {
	here := contracts.ToolsHere{Tools: []contracts.ToolHere{{Tool: tool, Ready: true, Prices: &prices}}}
	here.Tools[0].Models = &struct {
		Small    *string `json:"small,omitempty"`
		Standard *string `json:"standard,omitempty"`
		Strong   *string `json:"strong,omitempty"`
	}{&model, &model, &model}
	return here
}

// Estimates, limits and lines use the list price of the model that does the work.
func TestEstimateWithTheChosenModel(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.env.started()
	ask := func() contracts.CostEstimate {
		return want[contracts.CostEstimate](t, a.send("GET", "/costs/estimate?itemKind=ticket&itemId="+ticket.Id, nil), 200)
	}
	before := ask()
	d, ok := a.takes("mac")
	if !ok {
		t.Fatal("no work")
	}
	uses := func(here contracts.ToolsHere) contracts.CostEstimate {
		want[contracts.JobMaterial](t, a.send("POST", "/jobs/"+d.Job.Id+"/material", here, "Job-Token", d.Token), 200)
		return ask()
	}
	flash := contracts.ModelPrice{Model: "go/flash", Input: 0.15, Output: 0.6, CacheRead: new(0.003)}
	cheap := uses(modelsHere("opencode", "go/flash", flash))
	if cheap.Range.Low <= 0 || cheap.Range.High > before.Range.High/10 || cheap.NoPrice != nil {
		t.Fatalf("%+v %+v", before, cheap)
	}
	unknown := uses(modelsHere("opencode", "go/free", contracts.ModelPrice{Model: "go/free"}))
	if unknown.Range.High <= cheap.Range.High || unknown.Range.High >= before.Range.High || unknown.NoPrice == nil ||
		!slices.Equal(*unknown.NoPrice, []string{"go/free"}) {
		t.Fatalf("%+v", unknown)
	}
	// Tools that are not ready change nothing.
	if kept := uses(contracts.ToolsHere{Tools: []contracts.ToolHere{{Tool: "claude"}}}); kept.NoPrice == nil {
		t.Fatalf("%+v", kept)
	}

	uses(modelsHere("opencode", "go/flash", flash))
	broke := brokeOffCommand(d, contracts.BreakReasonTooManyRequests)
	broke.Usage = []contracts.Usage{tokens("opencode", "go/flash"), tokens("opencode", "go/free")}
	a.send("POST", "/commands/broke-off", broke, "Job-Token", d.Token)
	lines := a.lines()
	if len(lines) != 2 || lines[0].HowKnown != "worked_out" || *lines[0].Usd <= 0 || lines[1].Usd != nil || *lines[1].CountsAs <= 0 {
		t.Fatalf("%+v", lines)
	}
}

func TestTheCardSaysThatAPriceIsNotKnown(t *testing.T) {
	a := newAgents(t, "production")
	ticket := a.env.started()
	d, _ := a.takes("mac")
	want[contracts.JobMaterial](t, a.send("POST", "/jobs/"+d.Job.Id+"/material", modelsHere("opencode", "go/free"), "Job-Token", d.Token), 200)
	broke := brokeOffCommand(d, contracts.BreakReasonTooManyRequests)
	broke.Usage = []contracts.Usage{tokens("opencode", "go/free")}
	a.send("POST", "/commands/broke-off", broke, "Job-Token", d.Token)
	a.limits(contracts.Limits{TicketUSD: new(0.5)})
	if _, ok := a.takes("mac"); ok {
		t.Fatal("work that does not fit was given out")
	}
	cards := a.budgetCards()
	if len(cards) != 1 || cards[0].ItemId != ticket.Id {
		t.Fatalf("%+v", cards)
	}
	facts := strings.Join(cards[0].Facts, " ")
	if !strings.Contains(facts, "Price not known for go/free") || !strings.Contains(facts, "without a known price: ") || strings.Contains(facts, "$0.00") {
		t.Fatal(facts)
	}
}
