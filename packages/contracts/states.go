package contracts

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
)

//go:embed states.json
var statesJSON []byte

type state struct {
	Name     string   `json:"name"`
	Next     []string `json:"next"`
	Optional bool     `json:"optional"`
	Returns  bool     `json:"returns"`
}

type machine struct {
	Start  []string         `json:"start"`
	States map[string]state `json:"states"`
}

var machines = func() map[StateObject]machine {
	var m map[StateObject]machine
	if err := json.Unmarshal(statesJSON, &m); err != nil {
		panic(fmt.Sprintf("states.json: %v", err))
	}
	return m
}()

// Step is one change of state to be judged.
type Step struct {
	Object StateObject `json:"object"`
	// From is empty for a new object.
	From string `json:"from,omitempty"`
	To   string `json:"to"`
	// Previous is the state the object had before From.
	Previous string `json:"previous,omitempty"`
	// Skipped holds the states the strategy switched off.
	Skipped []string `json:"skipped,omitempty"`
}

// CheckStep returns nil if the step is allowed, and otherwise the reason.
func CheckStep(s Step) error {
	m, ok := machines[s.Object]
	if !ok {
		return fmt.Errorf("Unknown object “%s”.", s.Object)
	}
	thing := string(s.Object)
	if s.Object == "requirements" {
		thing = "requirements version"
	}
	article := "A"
	if strings.ContainsRune("aeiou", rune(thing[0])) {
		article = "An"
	}

	for _, key := range append([]string{s.From, s.To, s.Previous}, s.Skipped...) {
		if _, known := m.States[key]; key != "" && !known {
			return fmt.Errorf("Unknown state “%s” of %s %s.", key, strings.ToLower(article), thing)
		}
	}
	// An empty target or skipped entry is not a state either.
	if s.To == "" || slices.Contains(s.Skipped, "") {
		return fmt.Errorf("Unknown state “” of %s %s.", strings.ToLower(article), thing)
	}
	for _, key := range s.Skipped {
		if !m.States[key].Optional {
			return fmt.Errorf("“%s” cannot be switched off.", m.States[key].Name)
		}
	}

	name := func(key string) string { return m.States[key].Name }
	names := func(keys []string) string {
		list := make([]string, len(keys))
		for i, key := range keys {
			list[i] = name(key)
		}
		return strings.Join(list, ", ")
	}
	off := func(key string) bool { return slices.Contains(s.Skipped, key) }
	switchedOff := fmt.Sprintf("“%s” is switched off for this %s.", name(s.To), thing)

	if s.From == "" {
		if !slices.Contains(m.Start, s.To) {
			allowed := slices.DeleteFunc(slices.Clone(m.Start), off)
			return fmt.Errorf("%s %s cannot start as “%s”. Allowed: %s.", article, thing, name(s.To), names(allowed))
		}
		if off(s.To) {
			return errors.New(switchedOff)
		}
		return nil
	}
	if s.From == s.To {
		return fmt.Errorf("%s %s is already “%s”.", article, thing, name(s.To))
	}
	if off(s.To) {
		return errors.New(switchedOff)
	}

	allowed := m.after(s.From, off)
	if m.States[s.From].Returns && s.Previous != "" && !off(s.Previous) &&
		slices.Contains(m.States[s.Previous].Next, s.From) && !slices.Contains(allowed, s.Previous) {
		allowed = append(allowed, s.Previous)
	}
	if slices.Contains(allowed, s.To) {
		return nil
	}
	if len(allowed) == 0 {
		return fmt.Errorf("Nothing follows “%s”.", name(s.From))
	}
	return fmt.Errorf("%s %s cannot go from “%s” to “%s”. Allowed: %s.",
		article, thing, name(s.From), name(s.To), names(allowed))
}

// after lists the states that can follow from, passing over those switched off.
// A state that was passed over does not open a way to cancel or archive.
func (m machine) after(from string, off func(string) bool) []string {
	var found []string
	seen := map[string]bool{from: true}
	var walk func(string)
	walk = func(key string) {
		for _, next := range m.States[key].Next {
			if seen[next] || key != from && m.States[next].Returns {
				continue
			}
			seen[next] = true
			if off(next) {
				walk(next)
			} else {
				found = append(found, next)
			}
		}
	}
	walk(from)
	return found
}
