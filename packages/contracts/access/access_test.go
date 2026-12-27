package access

import (
	"encoding/json"
	"os"
	"slices"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

type answer struct {
	Feature                           contracts.Feature
	Role                              contracts.Role
	View, ChangeOwn, ChangeOthers, Do bool
}

func defaults(t *testing.T) contracts.AccessDefaults {
	t.Helper()
	d, err := contracts.LoadDefaults()
	if err != nil {
		t.Fatal(err)
	}
	return d.Access
}

// Every feature for every role, for the own and for other items. The app is
// tested with the same file.
func TestTheWholeTable(t *testing.T) {
	content, err := os.ReadFile("../testdata/access.json")
	if err != nil {
		t.Fatal(err)
	}
	var answers []answer
	if err := json.Unmarshal(content, &answers); err != nil {
		t.Fatal(err)
	}
	if len(answers) != 19*7 {
		t.Fatal(len(answers))
	}
	rules := New(defaults(t), nil)
	for _, want := range answers {
		who := Who{Roles: []contracts.Role{want.Role}}
		got := answer{want.Feature, want.Role, rules.May(who, want.Feature, "view", false), rules.May(who, want.Feature, "edit", true),
			rules.May(who, want.Feature, "edit", false), rules.May(who, want.Feature, "on", false)}
		if got != want {
			t.Errorf("got %+v, want %+v", got, want)
		}
		if alone := (Who{Roles: []contracts.Role{want.Role}, Alone: true}); !rules.May(alone, want.Feature, "view", false) ||
			rules.Level(alone, want.Feature) != rules.OfRole(contracts.RoleOwner, want.Feature) {
			t.Error("alone may not", want.Feature, want.Role)
		}
	}
	if rules.May(Who{Roles: []contracts.Role{"owner"}}, "unknown", "view", true) || rules.May(Who{}, "ideas", "view", true) ||
		rules.May(Who{Roles: []contracts.Role{"boss"}}, "ideas", "view", true) || rules.May(Who{Roles: []contracts.Role{"owner"}}, "ideas", "off", true) {
		t.Error("what is not known is allowed")
	}
}

func TestSeveralRolesGiveTheHighest(t *testing.T) {
	rules := New(defaults(t), nil)
	who := Who{Roles: []contracts.Role{"qa", "design"}}
	for feature, level := range map[contracts.Feature]contracts.Level{"ideas": "edit", "early": "view", "tickets": "view", "costs": "off", "start": "off"} {
		if got := rules.Level(who, feature); got != level {
			t.Error(feature, got)
		}
	}
}

func TestChange(t *testing.T) {
	d := defaults(t)
	change := func(before *contracts.AccessTable, feature contracts.Feature, role contracts.Role, level contracts.Level) contracts.AccessTable {
		t.Helper()
		changes, ok := New(d, before).Change(d, feature, role, level)
		if !ok {
			t.Fatal(feature, role, level)
		}
		return changes
	}
	lead := Who{Roles: []contracts.Role{"lead"}}

	// Off also turns off what depends on it.
	off := change(nil, "ideas", "lead", "off")
	if off["ideas"]["lead"] != "off" || off["early"]["lead"] != "off" || off["start"]["lead"] != "off" || len(off) != 3 {
		t.Error(off)
	}
	if rules := New(d, &off); rules.May(lead, "start", "on", true) || rules.May(lead, "early", "view", true) {
		t.Error("what depends on it stays on")
	}
	// Turning on an action also gives View of its feature.
	if on := change(&off, "start", "lead", "on"); on["ideas"]["lead"] != "view" || on["start"] != nil || on["early"]["lead"] != "off" {
		t.Error(on)
	}
	// Back to the default leaves no difference.
	one := change(nil, "costs", "qa", "view")
	if len(one) != 1 || len(change(&one, "costs", "qa", "off")) != 0 {
		t.Error(one)
	}
	for _, wrong := range []struct {
		feature contracts.Feature
		role    contracts.Role
		level   contracts.Level
	}{{"ideas", "owner", "off"}, {"ideas", "qa", "on"}, {"costs", "qa", "edit"}, {"other", "qa", "view"}, {"ideas", "boss", "view"}} {
		if _, ok := New(d, nil).Change(d, wrong.feature, wrong.role, wrong.level); ok {
			t.Error("changed", wrong)
		}
	}
	// A table that was made by hand cannot give more than the levels there are,
	// nor something that depends on a feature that is off.
	hand := contracts.AccessTable{"ideas": {"qa": "off"}, "start": {"qa": "on"}, "costs": {"qa": "edit"}, "other": {"qa": "on"}, "tickets": {"owner": "off"}}
	rules := New(d, &hand)
	if qa := (Who{Roles: []contracts.Role{"qa"}}); rules.May(qa, "start", "on", true) || rules.May(qa, "costs", "view", true) ||
		!rules.May(Who{Roles: []contracts.Role{"owner"}}, "tickets", "edit", false) {
		t.Error("a table made by hand gives too much")
	}
}

func TestWhoIsNamed(t *testing.T) {
	rules := New(defaults(t), nil)
	if got := rules.RolesWith("costs", "view"); !slices.Equal(got, []contracts.Role{"owner", "admin", "lead"}) {
		t.Error(got)
	}
	if got := rules.RolesWith("people", "edit"); !slices.Equal(got, []contracts.Role{"owner", "admin"}) {
		t.Error(got)
	}
}
