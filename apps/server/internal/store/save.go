package store

import (
	"encoding/json"
	"fmt"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// saved is what a change writes, whatever the database.
type saved struct {
	meta  description
	isNew bool
	// old and oldVersion are set when a new version of a document replaces one
	// that has to be kept.
	old        []byte
	oldVersion int
	body       []byte
	event      contracts.Event
}

// saving judges a change against what is stored, gives the object its id,
// revision and times, and makes the event about it.
func saving(r Reader, change Change) (saved, error) {
	var none saved
	d, err := describe(change.Object)
	if err != nil {
		return none, err
	}
	s := saved{meta: d, isNew: *d.revision == 0}
	var old description
	var oldBody []byte
	at := now().UTC()
	if s.isNew {
		*d.id, *d.created = newID(), at
	} else {
		if oldBody, err = r.Object(d.kind, *d.id); err != nil {
			return none, err
		}
		// A fresh value of the same type, read from what is stored.
		stored, err := decodeAs(change.Object, oldBody)
		if err != nil {
			return none, err
		}
		if old, err = describe(stored); err != nil {
			return none, err
		}
		if *old.revision != *d.revision {
			return none, fmt.Errorf("%s %s has revision %d, not %d", d.kind, *d.id, *old.revision, *d.revision)
		}
	}
	// A new version of a document starts over.
	newVersion := !s.isNew && d.version > old.version
	from := old.state
	if newVersion {
		from = ""
		s.old, s.oldVersion = oldBody, old.version
	}
	if d.machine != "" && (s.isNew || newVersion || from != d.state) {
		step := contracts.Step{Object: d.machine, From: from, To: d.state, Previous: change.Previous, Skipped: change.Skipped}
		if err := contracts.CheckStep(step); err != nil {
			return none, fmt.Errorf("%s %s: %w", d.kind, *d.id, err)
		}
	}

	*d.revision, *d.updated = *d.revision+1, at
	if s.body, err = json.Marshal(change.Object); err != nil {
		return none, err
	}
	before, after := change.Before, change.After
	if before == "" && after == "" && old.state != d.state {
		before, after = old.state, d.state
	}
	s.event = contracts.Event{
		Actor: change.Actor, At: at, Command: change.Command, Object: d.kind, Id: *d.id, Revision: *d.revision,
		Before: optional(before), After: optional(after), Note: optional(change.Note), StandingInForId: optional(change.StandingInFor),
	}
	if len(change.Settings) > 0 {
		s.event.Settings = &change.Settings
	}
	return s, nil
}

// isActivity says that people look back at this event. The question to the
// other database says the same.
func isActivity(e contracts.Event) bool {
	if e.Actor.Kind != contracts.ActorKindPerson {
		return false
	}
	switch e.Object {
	case contracts.ObjectKindDecision:
		return slices.Contains([]contracts.EventCommand{contracts.EventCommandDecide, contracts.EventCommandSendBack, contracts.EventCommandTakeBack}, e.Command)
	case contracts.ObjectKindPerson:
		return e.Command == contracts.EventCommandCreate
	}
	return e.Settings != nil
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
