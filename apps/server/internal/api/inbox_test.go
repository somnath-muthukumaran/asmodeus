package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *team) inbox(role contracts.Role) contracts.Inbox {
	e.t.Helper()
	return want[contracts.Inbox](e.t, e.as(role, "GET", "/inbox", nil), 200)
}

func cardOf(inbox contracts.Inbox, id string) *contracts.InboxCard {
	i := slices.IndexFunc(inbox.Cards, func(c contracts.InboxCard) bool { return c.Decision.Id == id })
	if i < 0 {
		return nil
	}
	return &inbox.Cards[i]
}

func TestInboxSaysForWhomACardWaits(t *testing.T) {
	e := newTeam(t)
	idea := e.idea("Refunds")
	card := testkit.Card(t, e.store, "what", "idea", idea.Id, []contracts.Role{"product", "lead"})
	card.Rule = contracts.DecisionRuleEachRoleSigns
	testkit.Save(t, e.store, &card)
	ids := func(roles ...contracts.Role) []string {
		all := []string{}
		for _, r := range roles {
			all = append(all, e.people[r].Id)
		}
		slices.Sort(all)
		return all
	}
	waits := func(role contracts.Role) []string {
		t.Helper()
		found := cardOf(e.inbox(role), card.Id)
		if found == nil {
			t.Fatal(role, "does not see the card")
		}
		if found.Item.Title != "Refunds" || *found.Item.Number != idea.Number || *found.Item.State != "draft" || !found.OpenedAt.Equal(card.CreatedAt) {
			t.Errorf("%+v", found)
		}
		slices.Sort(found.WaitsForIds)
		return found.WaitsForIds
	}
	if got := waits("lead"); !slices.Equal(got, ids("product", "lead")) {
		t.Error(got)
	}
	// One of the two has signed: it waits for the other, and stays in sight.
	want[contracts.CommandAnswer](t, e.as("product", "POST", "/commands/decide", seen(testkit.Get[contracts.Decision](t, e.store, card.Id))), 200)
	if got := waits("product"); !slices.Equal(got, ids("lead")) {
		t.Error(got)
	}
	if e.inbox("lead").Cards[0].Decision.State != contracts.DecisionStateSignedByOne {
		t.Error("the state of the card is missing")
	}
	// Answered: it waits for nobody, and is gone after a day.
	want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/decide", seen(testkit.Get[contracts.Decision](t, e.store, card.Id))), 200)
	if got := waits("product"); len(got) != 0 {
		t.Error(got)
	}
	e.offset.Store(int64(27 * time.Hour))
	if cardOf(e.inbox("product"), card.Id) != nil {
		t.Error("an old answer is still there")
	}
}

// The number in the menu and the cards that wait are the same for everybody.
func TestInboxAndCountsAgree(t *testing.T) {
	e := newTeam(t)
	idea, ticket := e.idea("Refunds"), e.ticket("")
	for _, kind := range []contracts.DecisionKind{"what", "look", "budget"} {
		testkit.Card(t, e.store, kind, "idea", idea.Id, []contracts.Role{"product", "design"})
	}
	testkit.Card(t, e.store, "accept", "ticket", ticket.Id, []contracts.Role{"qa", "developer"})
	for _, role := range sevenRoles {
		waiting := 0
		for _, c := range e.inbox(role).Cards {
			if slices.Contains(c.WaitsForIds, e.people[role].Id) {
				waiting++
			}
		}
		if got := want[contracts.Counts](t, e.as(role, "GET", "/counts", nil), 200).Decisions; got != waiting {
			t.Error(role, got, waiting)
		}
	}
}

// A card of an early idea and its work are not for roles that do not see it.
func TestInboxHidesWhatARoleDoesNotSee(t *testing.T) {
	e := newTeam(t)
	idea := e.idea("A secret plan")
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/start", startCommand("idea", idea.Id)), 200)
	want[contracts.JobDelivery](t, e.as("lead", "POST", "/jobs/take", takeCommand("mac")), 200)
	testkit.Card(t, e.store, "what", "idea", idea.Id, []contracts.Role{"product"})
	if got := e.inbox("product"); len(got.Cards) != 1 || len(got.News) != 1 || got.News[0].Kind != contracts.InboxNewsKindWorking ||
		*got.News[0].Agents != 1 || *got.News[0].Stage != contracts.StageKeyDiscovery {
		t.Errorf("%+v", got)
	}
	r := e.as("qa", "GET", "/inbox", nil)
	if got := want[contracts.Inbox](t, r, 200); len(got.Cards) != 0 || len(got.News) != 0 || strings.Contains(string(r.body), "secret") {
		t.Error(string(r.body))
	}
	// The computer is gone, so nobody works.
	e.offset.Store(int64(time.Hour))
	if got := e.inbox("product").News; len(got) != 0 {
		t.Error(got)
	}
}

func TestInboxTellsWhatIsInMain(t *testing.T) {
	e := newTeam(t)
	ticket := testkit.Get[contracts.Ticket](t, e.store, e.ticket("").Id)
	for _, next := range []contracts.TicketState{"dev_plan", "in_dev", "in_review", "in_test", "ready_to_release"} {
		ticket.State = next
		testkit.Save(t, e.store, &ticket)
	}
	news := e.inbox("qa").News
	if len(news) != 1 || news[0].Kind != contracts.InboxNewsKindMerged || news[0].Item.Id != ticket.Id {
		t.Fatal(news)
	}
	// A later change of the ticket does not make it news again.
	e.offset.Store(int64(27 * time.Hour))
	ticket.Title = "Another title"
	testkit.Save(t, e.store, &ticket)
	if got := e.inbox("qa").News; len(got) != 0 {
		t.Error(got)
	}
}

func TestUsageIsOfThePersonAndTheMonthOfTheApp(t *testing.T) {
	e := newTeam(t)
	app := testkit.Get[contracts.App](t, e.store, e.app.Id)
	app.Limits = &contracts.Limits{MonthUSD: new(10.0)}
	testkit.Save(t, e.store, &app)
	lead := testkit.Get[contracts.Person](t, e.store, e.people["lead"].Id)
	lead.Tools = &[]contracts.ToolHere{{Tool: "claude", Ready: true}, {Tool: "codex", Ready: true, UsedUntil: new(time.Now().Add(time.Hour))}}
	testkit.Save(t, e.store, &lead)
	now := time.Now().UTC()
	soon, past := now.Add(time.Hour), now.Add(-time.Minute)
	line := func(role contracts.Role, provider string, usd float64, at time.Time, windows ...contracts.PlanWindow) {
		l := contracts.CostLine{
			PersonId: e.people[role].Id, AppId: app.Id, JobId: "job", Delivery: 1, Stage: new(contracts.StageKey("build")), Provider: provider, Model: "m",
			Size: "standard", HowKnown: "reported", Usd: &usd, CountsAs: &usd, Time: at,
		}
		if windows != nil {
			l.Windows = &windows
		}
		testkit.Save(t, e.store, &l)
	}
	line("lead", "claude", 2, now, contracts.PlanWindow{Name: "Session", Used: 0.4, ResetsAt: &soon}, contracts.PlanWindow{Name: "Over", Used: 1, ResetsAt: &past})
	line("lead", "claude", 1, now.AddDate(-1, 0, 0))
	line("qa", "claude", 5, now, contracts.PlanWindow{Name: "Of somebody else", Used: 0.9})
	usage := func(role contracts.Role, query string) contracts.UsagePanel {
		t.Helper()
		return want[contracts.UsagePanel](t, e.as(role, "GET", "/usage"+query, nil), 200)
	}

	got := usage("lead", "?appId="+app.Id)
	if got.Today.Usd != 2 || got.Month.Sum.Usd != 7 || *got.Month.Limit != 10 || got.Month.Over {
		t.Errorf("%+v", got)
	}
	claude, codex, open := got.Tools[0], got.Tools[1], got.Tools[2]
	if claude.Provider != "claude" || !*claude.Ready || len(claude.Windows) != 1 || claude.Windows[0].Name != "Session" || claude.Today.Usd != 2 {
		t.Errorf("%+v", claude)
	}
	// Nothing is made up for a tool that said nothing.
	if !*codex.UsedUp || len(codex.Windows) != 0 || codex.SeenAt != nil || *open.Ready {
		t.Errorf("%+v %+v", codex, open)
	}
	if all := usage("lead", ""); all.Month.Limit != nil || all.Month.Sum.Usd != 7 {
		t.Errorf("%+v", all.Month)
	}
	if r := e.as("lead", "GET", "/usage?appId=missing", nil); r.status != 404 {
		t.Error(r.status)
	}

	// Before the first job nobody knows the tools of a person.
	line("qa", "claude", 4, now)
	body := e.as("qa", "GET", "/usage?appId="+app.Id, nil)
	other := want[contracts.UsagePanel](t, body, 200)
	if other.Tools[0].Ready != nil || !other.Month.Over {
		t.Errorf("%+v", other)
	}
	for _, amount := range []string{"usd", "countsAs", "limit", `"coveredByPlan":0`} {
		if strings.Contains(string(body.body), amount) {
			t.Error("QA reads", amount, string(body.body))
		}
	}
}

func TestWhoOnlyReadsIdeasIsNotGivenOne(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("owner", contracts.IdeaStateDiscovery)
	give := func(role contracts.Role) response {
		owner := e.people[role].Id
		return e.as("lead", "PATCH", "/ideas/"+idea.Id, contracts.IdeaChange{
			Revision: testkit.Get[contracts.Idea](t, e.store, idea.Id).Revision, OwnerId: &owner,
		})
	}
	for _, role := range []contracts.Role{"developer", "qa"} {
		if r := give(role); r.status != 400 || !strings.Contains(string(r.body), "cannot own this. Owner, Lead, Product and Design may.") {
			t.Error(role, r.status, string(r.body))
		}
	}
	if r := give("product"); r.status != 200 {
		t.Error(r.status, string(r.body))
	}
	want[map[string]any](t, e.change("owner", contracts.FeatureIdeas, "developer", contracts.LevelEdit), 200)
	if r := give("developer"); r.status != 200 {
		t.Error("the table says yes", r.status, string(r.body))
	}
}
