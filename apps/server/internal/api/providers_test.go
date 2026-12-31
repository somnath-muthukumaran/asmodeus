package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// northwind is a team with an organisation, where the owner has two tools.
func northwind(t *testing.T) *team {
	t.Helper()
	e := newTeam(t)
	owner := e.people["owner"]
	testkit.Save(t, e.store, &contracts.Organisation{Name: "Northwind", TimeZone: "UTC", OwnerIds: []string{owner.Id}})
	e.reports("owner", claude, tool("codex", "mini", "gpt", "astra"))
	return e
}

func (e *team) reports(role contracts.Role, tools ...contracts.ToolHere) {
	e.t.Helper()
	if r := e.as(role, "PUT", "/tools-here", contracts.ToolsReport{Tools: tools}); r.status >= 300 {
		e.t.Fatal(r.status, r.body)
	}
}

func (e *team) providers() contracts.ProviderList {
	e.t.Helper()
	return want[contracts.ProviderList](e.t, e.as("owner", "GET", "/providers", nil), 200)
}

func (e *team) setRules(change func(*contracts.ProviderRules)) response {
	e.t.Helper()
	now := e.providers().Rules
	change(&now)
	return e.as("owner", "PUT", "/provider-rules", now)
}

// checked asks for a check of a tool and answers it as the runner does.
func (e *team) checked(role contracts.Role, key string, found contracts.ToolCheckResultFound) {
	e.t.Helper()
	want[contracts.ToolChecks](e.t, e.as(role, "POST", "/tool-checks", contracts.CheckTools{Tools: &[]string{key}}), 200)
	want[contracts.ToolsToCheck](e.t, e.as(role, "POST", "/tool-checks/take", nil), 200)
	want[contracts.ToolChecks](e.t, e.as(role, "PUT", "/tool-checks/"+key, contracts.ToolCheckResult{Found: found}), 200)
}

func providerOf(t *testing.T, list contracts.ProviderList, key string) contracts.ProviderRow {
	t.Helper()
	i := slices.IndexFunc(list.Providers, func(r contracts.ProviderRow) bool { return r.Key == key })
	if i < 0 {
		t.Fatalf("no %s in %+v", key, list)
	}
	return list.Providers[i]
}

func movesIn(moves []contracts.AgentMove) string {
	all := []string{}
	for _, m := range moves {
		to := "waits"
		if m.GoesTo != nil {
			to = m.GoesTo.Provider + "/" + m.GoesTo.Model
		}
		all = append(all, string(m.Agent)+" "+to)
	}
	return strings.Join(all, ", ")
}

func TestProvidersWithModelsAgentsAndOrder(t *testing.T) {
	e := northwind(t)
	list := e.providers()
	if len(list.Providers) != 3 || list.Providers[0].Key != "claude" || list.Providers[2].Key != "opencode" {
		t.Fatalf("%+v", list.Providers)
	}
	row := providerOf(t, list, "claude")
	if row.Connected != 1 || row.Off || len(row.Models) != 3 || row.Models[0].Model != "opus" || !slices.Equal(row.Models[0].Sizes, []contracts.ModelSize{"strong"}) {
		t.Fatalf("%+v", row)
	}
	// The hardest work is read by the other tool.
	if got := movesIn(providerOf(t, list, "codex").Moves); got != "reviewer claude/opus" {
		t.Fatal(got)
	}
	if off := providerOf(t, list, "opencode"); off.Connected != 0 || len(off.Models) != 0 || len(off.Moves) != 0 {
		t.Fatalf("%+v", off)
	}

	want[contracts.ProviderRules](t, e.setRules(func(r *contracts.ProviderRules) { r.Order = []string{"codex"} }), 200)
	if list = e.providers(); list.Providers[0].Key != "codex" || list.Providers[1].Key != "claude" {
		t.Fatalf("%+v", list.Providers)
	}
}

func TestWhereAgentsGoWithoutAProviderOrAModel(t *testing.T) {
	e := northwind(t)
	row := providerOf(t, e.providers(), "claude")
	if got := movesIn(row.Moves); got != "shaper codex/gpt, designer codex/gpt, planner codex/astra, builder codex/mini, builder codex/gpt, builder codex/astra, reviewer codex/gpt, tester codex/gpt" {
		t.Fatal(got)
	}
	// Without its strong model the work waits for a yes, or another tool has one.
	strong := row.Models[0]
	if got := movesIn(strong.Moves); got != "planner codex/astra, builder codex/astra" {
		t.Fatal(got)
	}
	// What it says is what happens.
	want[contracts.ProviderRules](t, e.setRules(func(r *contracts.ProviderRules) {
		r.ModelsOff = append(r.ModelsOff, contracts.ModelChoice{Provider: "claude", Model: "opus"})
	}), 200)
	after := providerOf(t, e.providers(), "claude")
	if i := slices.IndexFunc(after.Models, func(m contracts.ProviderModelRow) bool { return m.Model == "opus" }); !after.Models[i].Off || len(after.Models[i].Moves) != 0 {
		t.Fatalf("%+v", after.Models)
	}
	if got := movesIn(providerOf(t, e.providers(), "codex").Moves); !strings.Contains(got, "planner waits") {
		t.Fatal(got)
	}
}

func TestOnlyTheStateOfAPersonIsShown(t *testing.T) {
	e := northwind(t)
	e.checked("developer", "codex", contracts.ToolCheckResultFoundNeedsSignIn)
	e.checked("qa", "codex", contracts.ToolCheckResultFoundWorks)
	e.checked("qa", "codex", contracts.ToolCheckResultFoundNeedsSignIn)
	e.checked("qa", "opencode", contracts.ToolCheckResultFoundNotInstalled)
	e.checked("design", "codex", contracts.ToolCheckResultFoundFailed)
	state := func(role contracts.Role, key string) contracts.ToolConnectionState {
		t.Helper()
		for _, p := range e.providers().People {
			if p.Id != e.people[role].Id {
				continue
			}
			for _, c := range p.Tools {
				if c.Tool == key {
					return c.State
				}
			}
		}
		return ""
	}
	for _, one := range []struct {
		role contracts.Role
		key  string
		is   contracts.ToolConnectionState
	}{
		{"owner", "claude", "connected"}, {"developer", "codex", "not_connected"}, {"qa", "codex", "expired"},
		{"qa", "opencode", "not_installed"}, {"design", "codex", "not_ready"}, {"lead", "codex", "not_connected"},
	} {
		if got := state(one.role, one.key); got != one.is {
			t.Errorf("%s %s: %s", one.role, one.key, got)
		}
	}
	// A tool that worked and is gone from the report is not ready.
	e.reports("owner", claude)
	if got := state("owner", "codex"); got != "not_ready" {
		t.Error(got)
	}
	body := e.as("owner", "GET", "/providers", nil).body
	if strings.Contains(string(body), "@") || strings.Contains(string(body), "email") || strings.Contains(string(body), "usedUp\"") {
		t.Error(string(body))
	}
}

func TestReminderToSignIn(t *testing.T) {
	e := northwind(t)
	dev := e.people["developer"]
	path := "/providers/codex/reminders/" + dev.Id
	asks := func() []contracts.InboxNews {
		t.Helper()
		news := want[contracts.Inbox](t, e.as("developer", "GET", "/inbox", nil), 200).News
		return slices.DeleteFunc(news, func(n contracts.InboxNews) bool { return n.Kind != contracts.InboxNewsKindSignIn })
	}
	want[contracts.ProviderList](t, e.as("owner", "PUT", path, nil), 200)
	want[contracts.ProviderList](t, e.as("owner", "PUT", path, nil), 200)
	if news := asks(); len(news) != 1 || news[0].Item.Id != "codex" || news[0].Item.Title != "Codex" || *news[0].By != e.people["owner"].Name {
		t.Fatalf("%+v", news)
	}
	want[contracts.ProviderList](t, e.as("owner", "DELETE", path, nil), 200)
	if news := asks(); len(news) != 0 {
		t.Fatalf("%+v", news)
	}
	// It is over when they are connected.
	want[contracts.ProviderList](t, e.as("owner", "PUT", path, nil), 200)
	e.reports("developer", codex)
	if news := asks(); len(news) != 0 {
		t.Fatalf("%+v", news)
	}
	refused(t, e.as("owner", "PUT", path, nil), 409, "wrong_step")
	refused(t, e.as("owner", "PUT", "/providers/codex/reminders/"+e.people["owner"].Id, nil), 409, "wrong_step")
	refused(t, e.as("owner", "PUT", "/providers/other/reminders/"+dev.Id, nil), 404, "not_found")
	want[contracts.ProviderRules](t, e.setRules(func(r *contracts.ProviderRules) { r.ProvidersOff = []string{"opencode"} }), 200)
	refused(t, e.as("owner", "PUT", "/providers/opencode/reminders/"+dev.Id, nil), 409, "wrong_step")
}

func TestProfileOfAProvider(t *testing.T) {
	e := northwind(t)
	set := func(p contracts.ProviderProfile) response {
		return e.setRules(func(r *contracts.ProviderRules) {
			r.Profiles = &[]contracts.ProviderProfile{p}
			r.Caps = &contracts.ProfileCaps{PersonUSD: 50, OrganisationUSD: 400}
		})
	}
	to := func(address string) contracts.ProviderProfile {
		return contracts.ProviderProfile{Key: "p1", Name: " Codex · Work ", Base: "codex", Endpoint: &address}
	}
	rules := want[contracts.ProviderRules](t, set(to("https://ai.example.com/v1")), 200)
	if p := (*rules.Profiles)[0]; p.Name != "Codex · Work" || *p.Endpoint != "https://ai.example.com/v1" || rules.Caps.PersonUSD != 50 {
		t.Fatalf("%+v", rules)
	}
	want[contracts.ProviderRules](t, set(to("http://localhost:4000")), 200)
	for _, address := range []string{
		"ai.example.com", "http://ai.example.com", "https://me:word@ai.example.com", "https://ai.example.com?key=1",
		"https://ai.example.com/#a", "file:///etc/hosts",
	} {
		if r := set(to(address)); r.status != 400 {
			t.Errorf("%s: %d", address, r.status)
		}
	}
	for _, wrong := range []contracts.ProviderProfile{
		{Key: "p1", Name: "ab", Base: "codex"}, {Key: "codex", Name: "Work", Base: "codex"}, {Key: "p1", Name: "Work", Base: "other"},
	} {
		if r := set(wrong); r.status != 400 {
			t.Errorf("%+v: %d", wrong, r.status)
		}
	}
	if r := e.setRules(func(r *contracts.ProviderRules) { r.Caps = &contracts.ProfileCaps{} }); r.status != 400 {
		t.Error(r.status)
	}
}
