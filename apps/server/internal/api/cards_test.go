package api

import (
	"slices"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *team) pass(from, to contracts.Role, card string) response {
	e.t.Helper()
	return e.as(from, "POST", "/commands/pass-on", contracts.PassOnCommand{CommandId: id(), DecisionId: card, PersonId: e.people[to].Id})
}

func (e *team) remind(who contracts.Role, card string, at time.Time) response {
	e.t.Helper()
	return e.as(who, "POST", "/commands/remind", contracts.RemindCommand{CommandId: id(), DecisionId: card, At: at})
}

// waits lists the roles of the people that a card waits for.
func (e *team) waits(card string) []contracts.Role {
	e.t.Helper()
	found := cardOf(e.inbox("owner"), card)
	roles := []contracts.Role{}
	for _, role := range sevenRoles {
		if found != nil && slices.Contains(found.WaitsForIds, e.people[role].Id) {
			roles = append(roles, role)
		}
	}
	return roles
}

func TestPassOn(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("product", "requirements")
	card := testkit.Card(t, e.store, contracts.DecisionKindStuck, contracts.ItemKindIdea, idea.Id, []contracts.Role{"developer", "lead"})
	waits := func(want ...contracts.Role) {
		t.Helper()
		if got := e.waits(card.Id); !slices.Equal(got, want) {
			t.Fatalf("waits for %v, not %v", got, want)
		}
	}
	waits("lead", "developer")

	// Only between people who may decide it anyway.
	refused(t, e.pass("qa", "lead", card.Id), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.pass("lead", "qa", card.Id), 400, contracts.ErrorCodeInvalid)
	refused(t, e.pass("lead", "lead", card.Id), 400, contracts.ErrorCodeInvalid)
	refused(t, e.as("lead", "POST", "/commands/pass-on",
		contracts.PassOnCommand{CommandId: id(), DecisionId: card.Id, PersonId: "nobody"}), 400, contracts.ErrorCodeInvalid)
	refused(t, e.pass("lead", "developer", "nothing"), 404, contracts.ErrorCodeNotFound)
	waits("lead", "developer")

	want[contracts.CommandAnswer](t, e.pass("lead", "developer", card.Id), 200)
	waits("developer")
	// The Owner stands in for everybody, so it can wait for them too.
	want[contracts.CommandAnswer](t, e.pass("developer", "owner", card.Id), 200)
	waits("owner")
	// And back: it never goes around in a circle.
	want[contracts.CommandAnswer](t, e.pass("owner", "lead", card.Id), 200)
	waits("lead")
	passed := *testkit.Get[contracts.Decision](t, e.store, card.Id).PassedOn
	if len(passed) != 2 || passed[1].ById != e.people["owner"].Id {
		t.Fatalf("%+v", passed)
	}

	// Whoever has it leaves, and it waits for the one before again.
	lead := testkit.Get[contracts.Person](t, e.store, e.people["lead"].Id)
	lead.Status = contracts.PersonStatusDeactivated
	testkit.Save(t, e.store, &lead)
	waits("owner")

	// Who passed it on may still decide.
	want[contracts.CommandAnswer](t, e.as("developer", "POST", "/commands/decide", seen(card)), 200)
	refused(t, e.pass("developer", "owner", card.Id), 409, contracts.ErrorCodeWrongStep)
}

func TestPassOnSkipsWhoCannotDecideAnyMore(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("product", "requirements")
	card := testkit.Card(t, e.store, contracts.DecisionKindPlanPrice, contracts.ItemKindIdea, idea.Id, []contracts.Role{"product", "lead"})
	card.Rule = contracts.DecisionRuleEachRoleSigns
	testkit.Save(t, e.store, &card)
	want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/decide", seen(card)), 200)
	// The Lead has signed: there is nothing left that they could decide.
	refused(t, e.pass("product", "lead", card.Id), 400, contracts.ErrorCodeInvalid)
	refused(t, e.pass("lead", "owner", card.Id), 409, contracts.ErrorCodeWrongStep)
	want[contracts.CommandAnswer](t, e.pass("product", "owner", card.Id), 200)
	if got := e.waits(card.Id); !slices.Equal(got, []contracts.Role{"owner"}) {
		t.Fatal(got)
	}
}

func TestRemindMe(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("product", "requirements")
	card := testkit.Card(t, e.store, contracts.DecisionKindStuck, contracts.ItemKindIdea, idea.Id, []contracts.Role{"developer", "lead"})
	now := time.Now()
	refused(t, e.remind("qa", card.Id, now.Add(time.Hour)), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.remind("lead", card.Id, now.Add(-time.Hour)), 400, contracts.ErrorCodeInvalid)
	refused(t, e.remind("lead", card.Id, now.Add(32*24*time.Hour)), 400, contracts.ErrorCodeInvalid)

	want[contracts.CommandAnswer](t, e.remind("lead", card.Id, now.Add(time.Hour)), 200)
	want[contracts.CommandAnswer](t, e.remind("developer", card.Id, now.Add(2*time.Hour)), 200)
	// A new time takes the place of the old one.
	want[contracts.CommandAnswer](t, e.remind("lead", card.Id, now.Add(20*time.Hour)), 200)
	due := func() (names []string) {
		for _, r := range *testkit.Get[contracts.Decision](t, e.store, card.Id).Reminders {
			if r.Due != nil {
				names = append(names, r.PersonId)
			}
		}
		return names
	}
	fire := func(after time.Duration) {
		t.Helper()
		e.offset.Store(int64(after))
		if err := e.service.Due(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	fire(3 * time.Hour)
	if got := due(); !slices.Equal(got, []string{e.people["developer"].Id}) {
		t.Fatal(got)
	}
	if len(e.waits(card.Id)) != 2 {
		t.Fatal("a reminder changes who decides")
	}
	fire(21 * time.Hour)
	if len(due()) != 2 {
		t.Fatal(due())
	}
}

func TestThePriceComesWithTheAnswer(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("product", "split")
	idea.Limit = new(45.0)
	testkit.Save(t, e.store, &idea)
	card := testkit.Card(t, e.store, contracts.DecisionKindPlanPrice, contracts.ItemKindIdea, idea.Id, []contracts.Role{"product", "lead"})
	card.Rule = contracts.DecisionRuleEachRoleSigns
	testkit.Save(t, e.store, &card)
	say := func(limit *float64, tries *contracts.TriesChoice) contracts.DecideCommand {
		cmd := seen(card)
		cmd.Limit, cmd.Tries = limit, tries
		return cmd
	}
	decide := func(role contracts.Role, cmd contracts.DecideCommand) response {
		return e.as(role, "POST", "/commands/decide", cmd)
	}
	refused(t, decide("lead", say(new(0.0), nil)), 400, contracts.ErrorCodeInvalid)
	refused(t, decide("lead", say(nil, new(contracts.TriesChoice("none")))), 400, contracts.ErrorCodeInvalid)

	// Who may not see costs cannot set a limit, and does not see the one that is set.
	want[contracts.AccessTable](t, e.change("owner", "costs", "product", "off"), 200)
	refused(t, decide("product", say(new(50.0), nil)), 403, contracts.ErrorCodeNotAllowed)

	first := want[contracts.CommandAnswer](t, decide("lead", say(new(60.0), new(contracts.TriesChoiceRisky))), 200).Decision
	if *first.Limit != 60 || *first.Tries != contracts.TriesChoiceRisky || first.State != contracts.DecisionStateSignedByOne {
		t.Fatalf("%+v", first)
	}
	if got := cardOf(e.inbox("product"), card.Id).Decision; got.Limit != nil || got.Tries == nil {
		t.Fatalf("%+v", got)
	}
	// Both sign the same price.
	refused(t, decide("owner", say(new(70.0), nil)), 409, contracts.ErrorCodeWrongStep)
	refused(t, decide("product", say(nil, new(contracts.TriesChoiceEvery))), 409, contracts.ErrorCodeWrongStep)
	want[contracts.CommandAnswer](t, decide("product", say(nil, new(contracts.TriesChoiceRisky))), 200)

	// The one who set it takes it back, and the next one starts with a clean card.
	other := testkit.Card(t, e.store, contracts.DecisionKindPlanPrice, contracts.ItemKindIdea, idea.Id, []contracts.Role{"lead"})
	card = other
	want[contracts.CommandAnswer](t, decide("lead", say(new(60.0), nil)), 200)
	back := want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/take-back",
		contracts.TakeBackCommand{CommandId: id(), DecisionId: &other.Id}), 200)
	if back.Decision.Limit != nil {
		t.Fatalf("%+v", back.Decision)
	}

	// Other cards have no price.
	card = testkit.Card(t, e.store, contracts.DecisionKindStuck, contracts.ItemKindIdea, idea.Id, []contracts.Role{"lead"})
	refused(t, decide("lead", say(new(60.0), nil)), 400, contracts.ErrorCodeInvalid)
	refused(t, decide("lead", say(nil, new(contracts.TriesChoiceEvery))), 400, contracts.ErrorCodeInvalid)
}

func TestThePriceIsThatOfTheIdeaAfterTheYes(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	idea := a.started("Pay later")
	a.work()
	what := a.card(contracts.DecisionKindWhat)
	if what.BackTo == nil || !slices.Equal(*what.BackTo, []contracts.StageKey{"discovery", "prd"}) {
		t.Fatal(what.BackTo)
	}
	a.yes(contracts.DecisionKindWhat)
	a.work()
	cmd := seen(a.card(contracts.DecisionKindPlanPrice))
	cmd.Limit, cmd.Tries = new(80.0), new(contracts.TriesChoiceRiskyAndLast)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", cmd), 200)
	if got := testkit.Get[contracts.Idea](t, a.store, idea.Id); got.Tries != nil {
		t.Fatal("before it took effect")
	}
	a.due(11 * time.Second)
	got := testkit.Get[contracts.Idea](t, a.store, idea.Id)
	if got.Limit == nil || *got.Limit != 80 || got.Tries == nil || *got.Tries != contracts.TriesChoiceRiskyAndLast {
		t.Fatalf("%+v", got)
	}
}

func TestAnotherLimitThanTheProposedOne(t *testing.T) {
	a := newAgents(t, "production")
	a.limits(contracts.Limits{TicketUSD: new(5.0)})
	ticket := a.env.started()
	a.takes("mac")
	card := a.budgetCards()[0]
	if card.Money == nil || card.Money.Limit != 5 || card.Money.Proposed != 6 {
		t.Fatalf("%+v", card.Money)
	}
	cmd := seen(card)
	cmd.Limit = new(5.0)
	refused(t, a.send("POST", "/commands/decide", cmd), 400, contracts.ErrorCodeInvalid)
	cmd.Limit = new(12.0)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", cmd), 200)
	a.due(11 * time.Second)
	if got := a.ticketNow(ticket.Id).Limit; got == nil || *got != 12 {
		t.Fatal(got)
	}
}
