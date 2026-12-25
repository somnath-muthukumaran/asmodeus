package contracts

import (
	"encoding/json"
	"os"
	"testing"
)

func readCases(t *testing.T, path string, into any) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, into); err != nil {
		t.Fatal(err)
	}
}

func TestCheckStep(t *testing.T) {
	var cases []struct {
		Step
		Error string `json:"error"`
	}
	readCases(t, "testdata/steps.json", &cases)
	if len(cases) == 0 {
		t.Fatal("no cases")
	}
	for _, c := range cases {
		got := ""
		if err := CheckStep(c.Step); err != nil {
			got = err.Error()
		}
		if got != c.Error {
			t.Errorf("CheckStep(%+v) = %q, want %q", c.Step, got, c.Error)
		}
	}
}

func TestEveryStateHasAGeneratedValue(t *testing.T) {
	if len(machines) != 12 {
		t.Fatalf("%d objects, want 12", len(machines))
	}
	for object, m := range machines {
		if !object.Valid() {
			t.Errorf("%s is not a StateObject", object)
		}
		for _, key := range m.Start {
			if _, ok := m.States[key]; !ok {
				t.Errorf("%s: unknown start state %s", object, key)
			}
		}
		for from, s := range m.States {
			for _, next := range s.Next {
				if _, ok := m.States[next]; !ok {
					t.Errorf("%s: %s leads to unknown state %s", object, from, next)
				}
			}
		}
	}
}
