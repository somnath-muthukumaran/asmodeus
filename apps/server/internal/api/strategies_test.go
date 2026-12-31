package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) strategies() contracts.StrategyList {
	e.t.Helper()
	return want[contracts.StrategyList](e.t, e.send("GET", "/strategies", nil), 200)
}

func rowOf(t *testing.T, list contracts.StrategyList, key string) contracts.StrategyRow {
	t.Helper()
	i := slices.IndexFunc(list.Strategies, func(r contracts.StrategyRow) bool { return r.Key == key })
	if i < 0 {
		t.Fatalf("no %s in %+v", key, list)
	}
	return list.Strategies[i]
}

func (e *env) copyOf(key, name string) contracts.StrategyRow {
	e.t.Helper()
	list := want[contracts.StrategyList](e.t, e.send("POST", "/strategies", contracts.StrategyCopy{CopyOf: key, Name: name}), 200)
	return list.Strategies[len(list.Strategies)-1]
}

func (e *env) setStrategy(key string, change func(*contracts.Strategy)) response {
	e.t.Helper()
	now := rowOf(e.t, e.strategies(), key).Strategy
	change(&now)
	return e.send("PUT", "/strategies/"+key, now)
}

func saysIn(t *testing.T, r response, status int, words string) {
	t.Helper()
	if got := want[contracts.Error](t, r, status); !strings.Contains(got.Message, words) {
		t.Fatalf("%q does not say %q", got.Message, words)
	}
}

func TestStrategiesAsTheyCome(t *testing.T) {
	e := newTeam(t)
	list := e.strategies()
	keys := []string{}
	for _, row := range list.Strategies {
		keys = append(keys, row.Key)
		if row.Edited || row.Strategy.Custom || row.Base != row.Key || row.Apps == nil {
			t.Errorf("%+v", row)
		}
	}
	if !slices.Equal(keys, []string{"production", "mvp", "prototype", "spike"}) || list.DefaultKey != "production" || list.DefaultChosen {
		t.Fatalf("%v, %+v", keys, list)
	}
	if apps := *list.Strategies[0].Apps; len(apps) != 1 || apps[0].Id != e.app.Id {
		t.Fatalf("%+v", apps)
	}
}

func TestOwnStrategy(t *testing.T) {
	e := newTeam(t)
	own := e.copyOf("mvp", "  Internal   tool ")
	if own.Strategy.Name != "Internal tool" || !own.Strategy.Custom || own.Base != "mvp" || text(own.MadeBy) != e.me.Id || own.Edited {
		t.Fatalf("%+v", own)
	}
	saysIn(t, e.send("POST", "/strategies", contracts.StrategyCopy{CopyOf: "mvp", Name: "internal TOOL"}), 400, "has this name")
	saysIn(t, e.send("POST", "/strategies", contracts.StrategyCopy{CopyOf: "mvp", Name: strings.Repeat("a", 61)}), 400, "needs a name")
	saysIn(t, e.send("POST", "/strategies", contracts.StrategyCopy{CopyOf: "none", Name: "One"}), 400, "does not exist")

	want[contracts.StrategyList](t, e.setStrategy(own.Key, func(s *contracts.Strategy) {
		s.Stages.Ux, s.Gates.Look = "off", "none"
		s.Name, s.Custom, s.About = "Our tools", false, "Free of charge"
	}), 200)
	now := rowOf(t, e.strategies(), own.Key).Strategy
	if now.Name != "Our tools" || !now.Custom || now.About != own.Strategy.About || now.Stages.Ux != "off" {
		t.Fatalf("%+v", now)
	}
	if mvp := rowOf(t, e.strategies(), "mvp"); mvp.Edited || mvp.Strategy.Stages.Ux == "off" {
		t.Fatal("the copy changed what it was made from")
	}

	// A copy of a copy still knows the built-in one. The keys never meet.
	second := e.copyOf(own.Key, "Second")
	if second.Base != "mvp" || second.Key == own.Key || second.Strategy.Stages.Ux != "off" {
		t.Fatalf("%+v", second)
	}
	refused(t, e.send("POST", "/strategies/"+own.Key+"/reset", nil), 409, contracts.ErrorCodeWrongStep)
	want[contracts.StrategyList](t, e.send("DELETE", "/strategies/"+own.Key, nil), 200)
	refused(t, e.send("DELETE", "/strategies/"+own.Key, nil), 404, contracts.ErrorCodeNotFound)
	refused(t, e.send("PUT", "/strategies/"+own.Key, now), 404, contracts.ErrorCodeNotFound)
}

func TestWhatDoesNotFitIsRefused(t *testing.T) {
	e := newTeam(t)
	saysIn(t, e.setStrategy("mvp", func(s *contracts.Strategy) { s.Reviewers.Normal = 0 }), 400, "at least one Reviewer")
	// What holds for risky tickets cannot be set, whatever is sent.
	saysIn(t, e.setStrategy("mvp", func(s *contracts.Strategy) { s.Reviewers.Risky = 1 }), 400, "do not fit together")
	if rowOf(t, e.strategies(), "mvp").Edited {
		t.Fatal("it was saved")
	}
}

func TestBuiltInStrategyGoesBackToItsFirstForm(t *testing.T) {
	e := newTeam(t)
	first := rowOf(t, e.strategies(), "mvp").Strategy
	raise := func(s *contracts.Strategy) { s.TicketBudgetUSD, s.Name = 12, "Fast" }
	list := want[contracts.StrategyList](t, e.setStrategy("mvp", raise), 200)
	if row := rowOf(t, list, "mvp"); !row.Edited || row.Strategy.TicketBudgetUSD != 12 || row.Strategy.Name != "MVP" || len(list.Strategies) != 4 {
		t.Fatalf("%+v", row)
	}
	list = want[contracts.StrategyList](t, e.send("POST", "/strategies/mvp/reset", nil), 200)
	if row := rowOf(t, list, "mvp"); row.Edited || row.Strategy != first {
		t.Fatalf("%+v", row)
	}
	// Setting it back by hand is the same.
	want[contracts.StrategyList](t, e.setStrategy("mvp", raise), 200)
	list = want[contracts.StrategyList](t, e.send("PUT", "/strategies/mvp", first), 200)
	if rowOf(t, list, "mvp").Edited {
		t.Fatal("still counts as edited")
	}
	refused(t, e.send("DELETE", "/strategies/mvp", nil), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.send("POST", "/strategies/none/reset", nil), 404, contracts.ErrorCodeNotFound)
}

func TestDefaultStrategyAndMovedApps(t *testing.T) {
	e := newTeam(t)
	own := e.copyOf("mvp", "Ours")
	choice := contracts.StrategyChoice{Strategy: own.Key}
	list := want[contracts.StrategyList](t, e.send("PUT", "/default-strategy", choice), 200)
	if list.DefaultKey != own.Key || !list.DefaultChosen {
		t.Fatalf("%+v", list)
	}
	saysIn(t, e.send("DELETE", "/strategies/"+own.Key, nil), 409, "default for new apps")
	want[contracts.StrategyList](t, e.send("PUT", "/default-strategy", contracts.StrategyChoice{Strategy: "production"}), 200)

	list = want[contracts.StrategyList](t, e.send("PUT", "/apps/"+e.app.Id+"/strategy", choice), 200)
	if apps := *rowOf(t, list, own.Key).Apps; len(apps) != 1 || apps[0].Id != e.app.Id {
		t.Fatalf("%+v", apps)
	}
	saysIn(t, e.send("DELETE", "/strategies/"+own.Key, nil), 409, "Move "+e.app.Name+" to another strategy first")

	for _, path := range []string{"/default-strategy", "/apps/" + e.app.Id + "/strategy"} {
		saysIn(t, e.send("PUT", path, contracts.StrategyChoice{Strategy: "none"}), 400, "does not exist")
	}
	refused(t, e.send("PUT", "/apps/none/strategy", choice), 404, contracts.ErrorCodeNotFound)
	app := testkit.Get[contracts.App](t, e.store, e.app.Id)
	app.Archived = true
	testkit.Save(t, e.store, &app)
	refused(t, e.send("PUT", "/apps/"+e.app.Id+"/strategy", choice), 409, contracts.ErrorCodeWrongStep)
}

func TestWhichAppsFollowIsForSettings(t *testing.T) {
	e := newTeam(t)
	for role, sees := range map[contracts.Role]bool{"owner": true, "admin": true, "developer": false} {
		list := want[contracts.StrategyList](t, e.as(role, "GET", "/strategies", nil), 200)
		if (list.Strategies[0].Apps != nil) != sees {
			t.Errorf("%s: %+v", role, list.Strategies[0].Apps)
		}
	}
}

// The engine works by what the organisation set: a ticket that was started
// keeps its lines, and the next one gets the new ones.
func TestEngineFollowsAnOwnStrategy(t *testing.T) {
	a := newAgents(t, "mvp")
	testkit.Save(t, a.store, &contracts.Organisation{Name: "Us", TimeZone: "UTC", OwnerIds: []string{a.me.Id}})
	a.screens = false
	own := a.copyOf("mvp", "Ours")
	want[contracts.StrategyList](t, a.send("PUT", "/apps/"+a.app.Id+"/strategy", contracts.StrategyChoice{Strategy: own.Key}), 200)
	a.quick(contracts.TicketPathQuickFix)
	want[contracts.StrategyList](t, a.setStrategy(own.Key, func(s *contracts.Strategy) {
		s.Reviewers.Normal, s.Gates.What, s.TicketBudgetUSD = 3, "auto", 9
	}), 200)
	a.work()
	if n := count(a, "review"); n != 1 {
		t.Fatalf("%d reviews in the ticket that was started", n)
	}
	for _, run := range testkit.List[contracts.StageRun](t, a.store) {
		if run.StrategyKey != own.Key || run.Strategy.TicketBudgetUSD != 20 {
			t.Fatalf("%s: %+v", run.StrategyKey, run.Strategy)
		}
	}
	a.ran = nil
	a.quick(contracts.TicketPathQuickFix)
	a.work()
	if n := count(a, "review"); n != 3 {
		t.Fatalf("%d reviews in the next ticket", n)
	}
	// The gate What goes on by itself now, after a second reader.
	a.started("Pay later")
	a.work()
	if len(a.cards(contracts.DecisionKindWhat)) != 0 || len(a.cards(contracts.DecisionKindPlanPrice)) != 1 {
		t.Fatal(a.openKinds())
	}
}

func TestDeletedStrategyWhileAnIdeaGoesOnWithIt(t *testing.T) {
	e := newTeam(t)
	own := e.copyOf("production", "Ours")
	idea := e.idea("Promoted")
	stored := testkit.Get[contracts.Idea](t, e.store, idea.Id)
	stored.Promotes = &contracts.Promotes{Strategy: own.Key, TicketIds: []string{}, Code: []contracts.RepositoryCommit{}}
	testkit.Save(t, e.store, &stored)
	saysIn(t, e.send("DELETE", "/strategies/"+own.Key, nil), 409, idea.Number)
}
