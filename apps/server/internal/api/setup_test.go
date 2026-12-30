package api

import (
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestANewOrganisation(t *testing.T) {
	e := newEnv(t)
	if me := want[contracts.Me](t, e.send("GET", "/me", nil), 200); me.Organisation != nil {
		t.Fatalf("%+v", me.Organisation)
	}
	for _, body := range []contracts.OrganisationSetup{
		{Name: "  "}, {Name: string(make([]byte, 81))}, {Name: "Acme", Mostly: ptr(contracts.OrganisationSetupMostly("owner"))},
	} {
		refused(t, e.send("PUT", "/organisation", body), 400, "invalid")
	}
	mostly, zone := contracts.OrganisationSetupMostly("design"), "Europe/Berlin"
	made := want[contracts.Me](t, e.send("PUT", "/organisation", contracts.OrganisationSetup{Name: " Acme  Works ", Mostly: &mostly, TimeZone: &zone}), 200)
	if made.Organisation == nil || made.Organisation.Name != "Acme Works" || made.Organisation.ShortName != "AW" {
		t.Fatalf("%+v", made.Organisation)
	}
	if (*made.Person.Settings)["mostly"] != "design" || len(made.Person.Roles) != 1 {
		t.Errorf("%+v", made.Person)
	}
	// Sent again, or with another name, it stays the same organisation.
	latest := e.latest()
	want[contracts.Me](t, e.send("PUT", "/organisation", contracts.OrganisationSetup{Name: "Acme Works", Mostly: &mostly}), 200)
	if e.latest() != latest {
		t.Error("nothing changed, and it was written down")
	}
	again := want[contracts.Me](t, e.send("PUT", "/organisation", contracts.OrganisationSetup{Name: "Northwind"}), 200)
	if again.Organisation.Id != made.Organisation.Id || again.Organisation.ShortName != "NO" {
		t.Fatalf("%+v", again.Organisation)
	}
}

func TestWhoNamesTheOrganisation(t *testing.T) {
	e := newTeam(t)
	mostly := contracts.OrganisationSetupMostly("qa")
	for _, role := range []contracts.Role{"product", "design", "developer", "qa"} {
		refused(t, e.as(role, "PUT", "/organisation", contracts.OrganisationSetup{Name: "Mine now"}), 403, "not_allowed")
	}
	// What they mostly do is their own, and nobody else hears of it.
	want[contracts.Me](t, e.as("qa", "PUT", "/organisation", contracts.OrganisationSetup{Name: "Us", Mostly: &mostly}), 200)
	if me := want[contracts.Me](t, e.as("developer", "GET", "/me", nil), 200); me.Person.Settings != nil {
		t.Errorf("%+v", me.Person.Settings)
	}
	want[contracts.Me](t, e.as("admin", "PUT", "/organisation", contracts.OrganisationSetup{Name: "All of us"}), 200)
}

func (e *team) checks(role contracts.Role) []contracts.ToolCheck {
	e.t.Helper()
	return want[contracts.ToolChecks](e.t, e.as(role, "GET", "/tool-checks", nil), 200).Tools
}

func TestCheckingTools(t *testing.T) {
	e := newTeam(t)
	take := func(role contracts.Role) []string {
		return want[contracts.ToolsToCheck](t, e.as(role, "POST", "/tool-checks/take", nil), 200).Tools
	}
	if len(e.checks("developer")) != 0 || len(take("developer")) != 0 {
		t.Fatal("something is checked that nobody asked for")
	}
	refused(t, e.as("developer", "POST", "/tool-checks", contracts.CheckTools{Tools: &[]string{"rm"}}), 400, "invalid")
	refused(t, e.as("developer", "PUT", "/tool-checks/codex", contracts.ToolCheckResult{Found: "works"}), 404, "not_found")
	if all := want[contracts.ToolChecks](t, e.as("developer", "POST", "/tool-checks", contracts.CheckTools{}), 200).Tools; len(all) != 3 || all[0].State != "checking" {
		t.Fatalf("%+v", all)
	}
	// The computer and the tools of one person are nothing to another.
	if len(take("lead")) != 0 || len(e.checks("lead")) != 0 {
		t.Fatal("the lead gets the checks of the developer")
	}
	refused(t, e.as("lead", "PUT", "/tool-checks/codex", contracts.ToolCheckResult{Found: "works"}), 404, "not_found")
	if len(take("developer")) != 3 || len(take("developer")) != 0 {
		t.Fatal("each check is given out once")
	}
	report := func(tool string, body contracts.ToolCheckResult) {
		want[contracts.ToolChecks](t, e.as("developer", "PUT", "/tool-checks/"+tool, body), 200)
	}
	refused(t, e.as("developer", "PUT", "/tool-checks/codex", contracts.ToolCheckResult{Found: "checking"}), 400, "invalid")
	report("claude", contracts.ToolCheckResult{Found: "works", Version: ptr("2.1"), Models: &[]string{"Small"}})
	report("codex", contracts.ToolCheckResult{Found: "failed", Reason: ptr("The key sk-ant-api03-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa is wrong")})
	got := e.checks("developer")
	if got[0].State != "works" || got[1].State != "failed" || got[2].State != "checking" {
		t.Fatalf("%+v", got)
	}
	if text := *got[1].Reason; text != "The key [covered] is wrong" {
		t.Error(text)
	}
	// One that is being checked is not asked twice, the others are.
	want[contracts.ToolChecks](t, e.as("developer", "POST", "/tool-checks", contracts.CheckTools{Tools: &[]string{"codex", "opencode"}}), 200)
	if again := take("developer"); len(again) != 1 || again[0] != "codex" {
		t.Fatal(again)
	}
}

func TestAToolCheckThatNobodyAnswers(t *testing.T) {
	e := newTeam(t)
	e.as("qa", "POST", "/tool-checks", contracts.CheckTools{Tools: &[]string{"codex"}})
	e.offset.Store(int64(31 * time.Second))
	if one := e.checks("qa")[0]; one.State != "failed" || one.Reason == nil {
		t.Fatalf("without a runner: %+v", one)
	}
	e.as("qa", "POST", "/tool-checks", contracts.CheckTools{Tools: &[]string{"codex"}})
	e.as("qa", "POST", "/tool-checks/take", nil)
	e.offset.Store(int64(3 * time.Minute))
	if one := e.checks("qa")[0]; one.State != "checking" {
		t.Fatalf("a slow tool: %+v", one)
	}
	e.offset.Store(int64(5 * time.Minute))
	if one := e.checks("qa")[0]; one.State != "failed" {
		t.Fatalf("much too slow: %+v", one)
	}
}
