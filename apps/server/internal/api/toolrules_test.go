package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// otherRules is a copy with other rules, so that the lists are not shared.
func otherRules(rules contracts.ToolRules, change func(*contracts.ToolRules)) contracts.ToolRulesChange {
	after := rules
	after.ProtectedFiles = slices.Clone(rules.ProtectedFiles)
	after.Commands.Run, after.Commands.Ask, after.Commands.Never =
		slices.Clone(rules.Commands.Run), slices.Clone(rules.Commands.Ask), slices.Clone(rules.Commands.Never)
	change(&after)
	return contracts.ToolRulesChange{Before: rules, After: after}
}

func TestToolRulesHoldFromTheNextStep(t *testing.T) {
	a := newAgents(t, "production")
	a.split()
	d := a.until(contracts.StageKeyBuild)
	path := "/apps/" + a.app.Id + "/tool-rules"
	usual := want[contracts.ToolRules](t, a.send("GET", path, nil), 200)
	if first := a.material(d); first.ToolRules.Internet != "registry" || !slices.Equal(first.ToolRules.Commands.Run, usual.Commands.Run) {
		t.Fatalf("%+v", first.ToolRules)
	}
	now := want[contracts.ToolRules](t, a.send("PUT", path, otherRules(usual, func(r *contracts.ToolRules) {
		r.Internet = "none"
		r.ProtectedFiles = append(r.ProtectedFiles, "  legal/** ", "legal/**")
		r.Commands.Never = append(r.Commands.Never, "terraform   apply")
		r.ToolsOff = &[]string{"Package manager"}
	})), 200)
	if !slices.Contains(now.ProtectedFiles, "legal/**") || len(now.ProtectedFiles) != len(usual.ProtectedFiles)+1 {
		t.Fatalf("%+v", now)
	}
	m := a.material(d)
	if m.ToolRules.Internet != "none" || !slices.Contains(m.ToolRules.ProtectedFiles, "legal/**") ||
		!slices.Contains(m.ToolRules.Commands.Never, "terraform apply") || len(*m.ToolRules.ToolsOff) != 1 {
		t.Fatalf("%+v", m.ToolRules)
	}
	if !strings.Contains(m.Instructions, "terraform apply") {
		t.Error("the agent is not told")
	}
}

func TestToolRulesThatAreRefused(t *testing.T) {
	e := newTeam(t)
	path := "/apps/" + e.app.Id + "/tool-rules"
	usual := want[contracts.ToolRules](t, e.send("GET", path, nil), 200)
	for name, change := range map[string]func(*contracts.ToolRules){
		"opens a file that is always closed": func(r *contracts.ToolRules) { r.ProtectedFiles = r.ProtectedFiles[1:] },
		"closes every file":                  func(r *contracts.ToolRules) { r.ProtectedFiles = append(r.ProtectedFiles, "**/*") },
		"an empty line":                      func(r *contracts.ToolRules) { r.Commands.Run = append(r.Commands.Run, " ") },
		"a line that is too long":            func(r *contracts.ToolRules) { r.Commands.Run = append(r.Commands.Run, strings.Repeat("x", 201)) },
		"two answers for one command":        func(r *contracts.ToolRules) { r.Commands.Ask = append(r.Commands.Ask, r.Commands.Run[0]) },
		"a tool that is always on":           func(r *contracts.ToolRules) { r.ToolsOff = &[]string{"Git"} },
		"a tool that is not connected":       func(r *contracts.ToolRules) { r.ToolsOff = &[]string{"Sentry"} },
	} {
		if got := e.send("PUT", path, otherRules(usual, change)); got.status != 400 {
			t.Errorf("%s: %d %s", name, got.status, got.body)
		}
	}
	any := otherRules(usual, func(r *contracts.ToolRules) { r.Internet = "any" })
	want[contracts.ToolRules](t, e.send("PUT", path, any), 200)
	// A window that has not heard of it yet sets nothing.
	saysIn(t, e.send("PUT", path, otherRules(usual, func(r *contracts.ToolRules) { r.Commands.Never = []string{} })), 409, "Somebody else")
	refused(t, e.as("lead", "PUT", path, any), 403, contracts.ErrorCodeNotAllowed)
	e.archiveApp(e.app.Id, true)
	saysIn(t, e.send("PUT", path, otherRules(any.After, func(r *contracts.ToolRules) { r.Internet = "none" })), 409, "archived")
}
