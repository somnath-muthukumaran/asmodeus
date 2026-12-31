// Package store keeps all objects and the events about them.
package store

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// ErrNotFound says that there is no such object.
var ErrNotFound = errors.New("there is no such object")

// Of narrows a list to what belongs to one item. The zero value lists all.
type Of struct {
	Kind string
	ID   string
}

// Reader reads what is stored.
type Reader interface {
	// Object returns the JSON of one object, or ErrNotFound.
	Object(kind contracts.ObjectKind, id string) ([]byte, error)
	// Objects lists them, the oldest first.
	Objects(kind contracts.ObjectKind, of Of) ([][]byte, error)
	// Events lists up to limit events after a number.
	Events(after int64, limit int) ([]contracts.Event, error)
	// Activity lists up to limit events before a number, the newest first: the
	// answers of people, the settings they changed and whom they invited.
	Activity(before int64, limit int) ([]contracts.Event, error)
	// Latest is the number of the last event.
	Latest() (int64, error)
	// History lists the events about one object.
	History(kind contracts.ObjectKind, id string) ([]contracts.Event, error)
	Command(actorID, commandID string) (contracts.Received, bool, error)
	Session(tokenHash []byte) (Session, bool, error)
	// Sessions lists the sessions of a person, the oldest first.
	Sessions(personID string) ([]Session, error)
	SignIn(id string) (SignIn, bool, error)
	// SignInsOf counts the sign-ins with an address that began after a time.
	SignInsOf(email string, since time.Time) (int, error)
	// Told lists what a person was told on one way, and when.
	Told(personID, way string) (map[string]time.Time, error)
	// JobToken returns the hash of the current token of a job, or nothing.
	JobToken(jobID string) ([]byte, error)
	// Report returns what was handed in for a delivery of a job, or nothing.
	Report(jobID string, delivery int) ([]byte, error)
	// OldDocuments lists the versions of a document before the current one, the
	// newest first.
	OldDocuments(id string) ([][]byte, error)
	// HasTimer says whether a timer is waiting.
	HasTimer(kind, id string) (bool, error)
	// DueTimers lists up to limit timers that are due at a time, the earliest first.
	DueTimers(at time.Time, limit int) ([]Timer, error)
}

// Tx is one step: all of it is saved, or nothing.
type Tx interface {
	Reader
	Save(Change) error
	NextNumber(counter string) (int, error)
	KeepCommand(commandID string, received contracts.Received) error
	// KeepSession and KeepSignIn replace what has the same id.
	KeepSession(Session) error
	EndSession(id string) error
	KeepSignIn(SignIn) error
	// ForgetSignIns removes what began before a time.
	ForgetSignIns(before time.Time) error
	Tell(personID, way, key string, at time.Time) error
	Untell(personID, way, key string) error
	SetJobToken(jobID string, tokenHash []byte) error
	KeepReport(jobID string, delivery int, body []byte) error
	// AddTimer replaces a timer of the same kind and id.
	AddTimer(Timer) error
	RemoveTimer(kind, id string) error
}

// Store is the database.
type Store interface {
	Reader
	// Step is the only way to write. An error of the function rolls everything back.
	Step(ctx context.Context, do func(Tx) error) error
	// Changed is closed after the next step that was saved.
	Changed() <-chan struct{}
	// Copy goes through all that is kept, as it stands at one moment.
	Copy(ctx context.Context, each func(Record) error) error
	// Fill puts a copy into an empty database: all of it, or nothing. next says
	// false after the last entry.
	Fill(ctx context.Context, next func() (Record, bool, error)) error
	// Empty says that there is no object and no event.
	Empty() (bool, error)
	// Clear removes everything, also who is signed in.
	Clear(ctx context.Context) error
	Close() error
}

// Timer is something that has to happen at a time.
type Timer struct {
	Kind, ID string
	Due      time.Time
}

// Change is a new or changed object, with what its event says.
type Change struct {
	// Object is a pointer to a type of the contracts.
	Object  any
	Actor   contracts.Actor
	Command contracts.EventCommand
	// Before and After are taken from the state when left empty.
	Before, After string
	Note          string
	Settings      []contracts.SettingChange
	StandingInFor string
	// Skipped and Previous are needed to judge some changes of state.
	Skipped  []string
	Previous string
}

var (
	now   = time.Now
	newID = func() string {
		b := make([]byte, 16)
		_, _ = rand.Read(b)
		return hex.EncodeToString(b)
	}
)

// Get reads one object.
func Get[T any](r Reader, id string) (T, error) {
	var object T
	meta, err := describe(&object)
	if err != nil {
		return object, err
	}
	body, err := r.Object(meta.kind, id)
	if err != nil {
		return object, err
	}
	return object, json.Unmarshal(body, &object)
}

// List reads all objects of one type.
func List[T any](r Reader, of Of) ([]T, error) {
	meta, err := describe(new(T))
	if err != nil {
		return nil, err
	}
	bodies, err := r.Objects(meta.kind, of)
	if err != nil {
		return nil, err
	}
	list := make([]T, len(bodies))
	for i, body := range bodies {
		if err := json.Unmarshal(body, &list[i]); err != nil {
			return nil, err
		}
	}
	return list, nil
}
