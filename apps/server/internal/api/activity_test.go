package api

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *team) activity(role contracts.Role, query string) []contracts.ActivityEntry {
	e.t.Helper()
	return want[contracts.ActivityList](e.t, e.as(role, "GET", "/activity"+query, nil), 200).Entries
}

func (e *team) restore(role contracts.Role, entry contracts.ActivityEntry) response {
	return e.as(role, "POST", fmt.Sprintf("/activity/%d/restore", entry.Number), contracts.RestoreSetting{Change: *entry.Change})
}

func TestRestoringWritesANewEntry(t *testing.T) {
	e := newTeam(t)
	limit := contracts.MonthLimit{AppId: &e.app.Id, MonthUSD: new(40.0)}
	want[contracts.MonthLimit](t, e.send("PUT", "/costs/limits", limit), 200)
	limit.MonthUSD = new(60.0)
	want[contracts.MonthLimit](t, e.send("PUT", "/costs/limits", limit), 200)
	all := e.activity("owner", "?kind=settings")
	if len(all) != 2 || all[0].Setting.Before != 40.0 || all[0].Setting.After != 60.0 || *all[0].Current || text(all[0].AppId) != e.app.Id {
		t.Fatalf("%+v", all)
	}
	refused(t, e.restore("lead", all[0]), 403, contracts.ErrorCodeNotAllowed)
	if got := e.restore("admin", all[0]); got.status != 204 {
		t.Fatal(got.status, string(got.body))
	}
	now := e.activity("owner", "")
	if len(now) != 3 || now[0].PersonId != e.people["admin"].Id || now[0].Setting.After != 40.0 || now[1].Number != all[0].Number || !*now[1].Current {
		t.Fatalf("%+v", now)
	}
	saysIn(t, e.restore("admin", all[0]), 409, "already")
	// The first change had nothing before it.
	if got := e.restore("owner", all[1]); got.status != 204 {
		t.Fatal(string(got.body))
	}
	if app := testkit.Get[contracts.App](t, e.store, e.app.Id); app.Limits.MonthUSD != nil {
		t.Error("the limit stays")
	}
	refused(t, e.as("owner", "POST", "/activity/1/restore", contracts.RestoreSetting{}), 404, contracts.ErrorCodeNotFound)
	refused(t, e.as("owner", "POST", fmt.Sprintf("/activity/%d/restore", all[0].Number), contracts.RestoreSetting{Change: 7}), 404, contracts.ErrorCodeNotFound)
}

func TestEverySettingCanBeRestored(t *testing.T) {
	e := newTeam(t)
	details := e.detailsOf(e.app.Id)
	app := "/apps/" + e.app.Id
	tools := want[contracts.ToolRules](t, e.send("GET", app+"/tool-rules", nil), 200)
	rules := want[contracts.ProviderRules](t, e.send("GET", "/provider-rules", nil), 200)
	rules.WarnAt, rules.ProvidersOff = 0.6, []string{"codex"}
	strategies := want[contracts.StrategyList](t, e.send("GET", "/strategies", nil), 200)
	mvp := strategies.Strategies[0]
	for _, row := range strategies.Strategies {
		if row.Key == "mvp" {
			mvp = row
		}
	}
	other := mvp.Strategy
	other.Tries = "every"
	if mvp.Strategy.Tries == other.Tries {
		other.Tries = "result"
	}
	next := "production"
	if e.app.Strategy == next {
		next = "mvp"
	}
	for _, c := range []struct {
		path string
		body any
		kind contracts.ActivityKind
		what []contracts.SettingKey
	}{
		{"/organisation", contracts.OrganisationSetup{Name: "Another name"}, "settings", []contracts.SettingKey{"organisation_name"}},
		{app, contracts.AppChange{Revision: details.App.Revision, Name: "Other", Key: "OTH", DocsRepositoryId: &e.repo.Id}, "settings",
			[]contracts.SettingKey{"app_name", "app_key", "docs_repository"}},
		{app + "/tool-rules", otherRules(tools, func(r *contracts.ToolRules) {
			r.Internet, r.Commands.Never, r.ToolsOff = "any", []string{}, &[]string{"Package manager"}
			r.ProtectedFiles = append(r.ProtectedFiles, "legal/**")
		}), "settings", []contracts.SettingKey{"tool_rules", "tool_rules", "tool_rules", "tool_rules"}},
		{app + "/strategy", contracts.StrategyChoice{Strategy: next}, "settings", []contracts.SettingKey{"app_strategy"}},
		{app + "/archived", contracts.ArchiveApp{Archived: true}, "settings", []contracts.SettingKey{"archived"}},
		{"/default-strategy", contracts.StrategyChoice{Strategy: "mvp"}, "settings", []contracts.SettingKey{"default_strategy"}},
		{"/strategies/mvp", other, "settings", []contracts.SettingKey{"strategy"}},
		{"/provider-rules", rules, "settings", []contracts.SettingKey{"providers", "providers"}},
		{"/access/costs", contracts.AccessChange{Role: "qa", Level: "view"}, "people", []contracts.SettingKey{"access"}},
		{app + "/decision-rules/what", contracts.DecisionRuleChange{Revision: -1, Roles: []contracts.Role{"lead"}, Rule: "one is enough"}, "people",
			[]contracts.SettingKey{"decision_rule"}},
	} {
		before := e.settingsNow()
		body := c.body
		if rule, ok := body.(contracts.DecisionRuleChange); ok {
			rule.Revision = testkit.Get[contracts.App](t, e.store, e.app.Id).Revision
			body = rule
		}
		if got := e.send("PUT", c.path, body); got.status >= 300 {
			t.Fatalf("%s: %d %s", c.path, got.status, got.body)
		}
		if e.settingsNow() == before {
			t.Fatalf("%s changes nothing", c.path)
		}
		made := e.activity("owner", "")[:len(c.what)]
		for i, entry := range made {
			if entry.Setting.Setting != c.what[i] || entry.Kind != c.kind || entry.Needs == nil {
				t.Errorf("%s: %+v %+v", c.path, entry, entry.Setting)
			}
			if got := e.restore("owner", entry); got.status != 204 {
				t.Fatalf("%s: %d %s", c.path, got.status, got.body)
			}
		}
		if now := e.settingsNow(); now != before {
			t.Errorf("%s is not as before:\n%s\n%s", c.path, before, now)
		}
	}
}

// settingsNow is all that holds for the organisation and the app, as text.
func (e *team) settingsNow() string {
	return string(e.send("GET", "/provider-rules", nil).body) + string(e.send("GET", "/apps/"+e.app.Id+"/tool-rules", nil).body) + fmt.Sprint(want[contracts.Me](e.t, e.send("GET", "/me", nil), 200).Access) +
		strings.Replace(string(e.send("GET", "/strategies", nil).body), `"defaultChosen":true`, `"defaultChosen":false`, 1) + e.organisationName() + e.appNow()
}

func (e *team) organisationName() string {
	return testkit.List[contracts.Organisation](e.t, e.store)[0].Name
}

func (e *team) appNow() string {
	app := testkit.Get[contracts.App](e.t, e.store, e.app.Id)
	rule := "usual"
	if app.DecisionRules != nil {
		// Set back, it stands there as the rule that it was, which is the usual one.
		if own := (*app.DecisionRules)["what"]; !slices.Equal(own.Roles, []contracts.Role{"product"}) {
			rule = fmt.Sprint(own)
		}
	}
	docs := text(app.DocsRepositoryId)
	return strings.Join([]string{app.Name, string(app.Key), app.Strategy, docs, fmt.Sprint(app.Archived), rule}, "|")
}

func TestActivityShowsOnlyWhatOneMaySee(t *testing.T) {
	e := newTeam(t)
	want[contracts.MonthLimit](t, e.send("PUT", "/costs/limits", contracts.MonthLimit{MonthUSD: new(77.5)}), 200)
	invite := contracts.InvitePeople{Invites: []contracts.Invite{{Email: "kim@example.com", Role: "qa"}}}
	want[[]contracts.PersonShort](t, e.send("POST", "/people/invites", invite), 200)
	idea := e.ideaOf("lead", contracts.IdeaStateDiscovery)
	card := testkit.Card(t, e.store, "what", "idea", idea.Id, []contracts.Role{"product"})
	card.AppId = &e.app.Id
	testkit.Save(t, e.store, &card)
	answer := contracts.DecideCommand{CommandId: id(), DecisionId: card.Id, Answer: "yes", Note: new("Right for us"), Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{}}
	want[contracts.CommandAnswer](t, e.as("product", "POST", "/commands/decide", answer), 200)

	all := e.activity("owner", "")
	if len(all) != 3 || all[0].Decision == nil || text(all[0].Note) != "Right for us" || all[0].Decision.Item.Title != idea.Title ||
		all[1].Invited == nil || all[1].Kind != "people" || all[2].Setting.After != 77.5 {
		t.Fatalf("%+v", all)
	}
	// The idea is not split yet, and amounts are for those who see costs.
	seen := e.activity("developer", "")
	if len(seen) != 2 || seen[1].Setting.After != nil || strings.Contains(string(e.as("developer", "GET", "/activity", nil).body), "77.5") {
		t.Fatalf("%+v", seen)
	}
	for _, role := range []contracts.Role{"developer", "owner"} {
		if events := string(e.as(role, "GET", "/events?after=0", nil).body); strings.Contains(events, "month_limit") {
			t.Error("the events tell the settings")
		}
	}
	for query, n := range map[string]int{
		"?kind=decisions": 1, "?kind=people": 1, "?kind=agents": 0, "?appId=organisation": 2, "?appId=" + text(card.AppId): 1,
		"?personId=" + e.people["product"].Id: 1, "?personId=nobody": 0, fmt.Sprintf("?before=%d", all[1].Number): 1,
	} {
		if got := len(e.activity("owner", query)); got != n {
			t.Errorf("%s gives %d", query, got)
		}
	}
	refused(t, e.send("GET", "/activity?kind=all", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("GET", "/activity?before=x", nil), 400, contracts.ErrorCodeInvalid)
}

func TestActivityComesInParts(t *testing.T) {
	e := newTeam(t)
	for i := range 60 {
		want[contracts.MonthLimit](t, e.send("PUT", "/costs/limits", contracts.MonthLimit{MonthUSD: new(float64(i + 1))}), 200)
	}
	first := want[contracts.ActivityList](t, e.send("GET", "/activity", nil), 200)
	if len(first.Entries) != 50 || first.Next == nil {
		t.Fatal(len(first.Entries), first.Next)
	}
	rest := want[contracts.ActivityList](t, e.send("GET", fmt.Sprintf("/activity?before=%d", *first.Next), nil), 200)
	if len(rest.Entries) != 10 || rest.Next != nil || rest.Entries[0].Setting.After != 10.0 {
		t.Fatalf("%+v", rest)
	}
}
