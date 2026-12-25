package contracts

import (
	"slices"
	"testing"
)

func TestNumbers(t *testing.T) {
	var cases map[string]struct{ Good, Bad []string }
	readCases(t, "testdata/numbers.json", &cases)

	made := map[string]func() (string, error){
		"IdeaNumber":    func() (string, error) { return NewIdeaNumber(7) },
		"TicketNumber":  func() (string, error) { return NewTicketNumber("PAY", 131) },
		"ReleaseNumber": func() (string, error) { return NewReleaseNumber("PAY", 4) },
		"TaskNumber":    func() (string, error) { return NewTaskNumber("PAY", 131, "BE", 3) },
		"CheckNumber":   func() (string, error) { return NewCheckNumber(3) },
	}
	for schema, make := range made {
		got, err := make()
		if err != nil || !slices.Contains(cases[schema].Good, got) {
			t.Errorf("%s: made %q (%v), not among the good cases", schema, got, err)
		}
	}

	for _, key := range cases["AppKey"].Good {
		if err := CheckAppKey(key); err != nil {
			t.Errorf("CheckAppKey(%q) = %v", key, err)
		}
	}
	for _, key := range cases["AppKey"].Bad {
		if CheckAppKey(key) == nil {
			t.Errorf("CheckAppKey(%q) passed", key)
		}
	}
}

func TestNumbersRefuseBadInput(t *testing.T) {
	bad := map[string]func() (string, error){
		"idea 0":          func() (string, error) { return NewIdeaNumber(0) },
		"ticket 0":        func() (string, error) { return NewTicketNumber("PAY", 0) },
		"ticket IDEA":     func() (string, error) { return NewTicketNumber("IDEA", 1) },
		"release -1":      func() (string, error) { return NewReleaseNumber("PAY", -1) },
		"release bad key": func() (string, error) { return NewReleaseNumber("pay", 1) },
		"task ticket 0":   func() (string, error) { return NewTaskNumber("PAY", 0, "BE", 1) },
		"task 0":          func() (string, error) { return NewTaskNumber("PAY", 1, "BE", 0) },
		"task part":       func() (string, error) { return NewTaskNumber("PAY", 1, "docs", 1) },
		"task long part":  func() (string, error) { return NewTaskNumber("PAY", 1, "ABCDE", 1) },
		"task short part": func() (string, error) { return NewTaskNumber("PAY", 1, "A", 1) },
		"check 0":         func() (string, error) { return NewCheckNumber(0) },
	}
	for name, make := range bad {
		if got, err := make(); err == nil {
			t.Errorf("%s: made %q", name, got)
		}
	}
}
