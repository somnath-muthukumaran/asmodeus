package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"sync"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
	_ "modernc.org/sqlite" // the database driver
)

// FileName is the name of the database in the data folder.
const FileName = "asmodeus.db"

// hook is called around every write, so that tests can end the process there.
var hook = func() {}

type querier interface {
	Query(query string, args ...any) (*sql.Rows, error)
	QueryRow(query string, args ...any) *sql.Row
	Exec(query string, args ...any) (sql.Result, error)
}

type reader struct{ q querier }

type tx struct{ reader }

type database struct {
	reader
	db      *sql.DB
	writing sync.Mutex
	mu      sync.Mutex
	changed chan struct{}
}

// Open opens the database in the folder and brings it up to date.
func Open(folder string) (Store, error) {
	path, err := filepath.Abs(filepath.Join(folder, FileName))
	if err != nil {
		return nil, err
	}
	// The file is made first, so that SQLite and its side files take these rights.
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	if err := errors.Join(file.Chmod(0o600), file.Close()); err != nil {
		return nil, err
	}
	address := url.URL{Scheme: "file", Path: path, RawQuery: url.Values{
		"_pragma": {"busy_timeout(10000)", "journal_mode(WAL)", "synchronous(FULL)", "foreign_keys(ON)"},
		"_txlock": {"immediate"},
	}.Encode()}
	db, err := sql.Open("sqlite", address.String())
	if err != nil {
		return nil, err
	}
	if err := migrate(db, path); err != nil {
		_ = db.Close()
		return nil, err
	}
	return &database{reader: reader{db}, db: db, changed: make(chan struct{})}, nil
}

func (d *database) Close() error { return d.db.Close() }

func (d *database) Changed() <-chan struct{} {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.changed
}

func (d *database) Step(ctx context.Context, do func(Tx) error) error {
	d.writing.Lock()
	defer d.writing.Unlock()
	transaction, err := d.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = transaction.Rollback() }()
	if err := do(&tx{reader{transaction}}); err != nil {
		return err
	}
	hook()
	if err := transaction.Commit(); err != nil {
		return err
	}
	hook()

	d.mu.Lock()
	defer d.mu.Unlock()
	close(d.changed)
	d.changed = make(chan struct{})
	return nil
}

func (r reader) Object(kind contracts.ObjectKind, id string) ([]byte, error) {
	var body []byte
	err := r.q.QueryRow(`SELECT body FROM objects WHERE kind = ? AND id = ?`, kind, id).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return body, err
}

func (r reader) Objects(kind contracts.ObjectKind, of Of) ([][]byte, error) {
	query, args := `SELECT body FROM objects WHERE kind = ?`, []any{kind}
	if of != (Of{}) {
		query, args = query+` AND item_kind = ? AND item_id = ?`, append(args, of.Kind, of.ID)
	}
	rows, err := r.q.Query(query+` ORDER BY rowid`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var bodies [][]byte
	for rows.Next() {
		var body []byte
		if err := rows.Scan(&body); err != nil {
			return nil, err
		}
		bodies = append(bodies, body)
	}
	return bodies, rows.Err()
}

func (r reader) events(query string, args ...any) ([]contracts.Event, error) {
	rows, err := r.q.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := []contracts.Event{}
	for rows.Next() {
		var number int64
		var body []byte
		if err := rows.Scan(&number, &body); err != nil {
			return nil, err
		}
		var event contracts.Event
		if err := json.Unmarshal(body, &event); err != nil {
			return nil, err
		}
		event.Number = number
		events = append(events, event)
	}
	return events, rows.Err()
}

func (r reader) Events(after int64, limit int) ([]contracts.Event, error) {
	return r.events(`SELECT number, body FROM events WHERE number > ? ORDER BY number LIMIT ?`, after, limit)
}

func (r reader) History(kind contracts.ObjectKind, id string) ([]contracts.Event, error) {
	return r.events(`SELECT number, body FROM events
		WHERE json_extract(body, '$.object') = ? AND json_extract(body, '$.id') = ? ORDER BY number`, kind, id)
}

func (r reader) Latest() (int64, error) {
	var number int64
	err := r.q.QueryRow(`SELECT COALESCE(MAX(number), 0) FROM events`).Scan(&number)
	return number, err
}

func (r reader) Command(actorID, commandID string) (contracts.Received, bool, error) {
	received := contracts.Received{ActorId: actorID}
	var answer []byte
	err := r.q.QueryRow(`SELECT command, content, answer FROM commands WHERE actor_id = ? AND command_id = ?`, actorID, commandID).
		Scan(&received.Command, &received.Content, &answer)
	if errors.Is(err, sql.ErrNoRows) {
		return received, false, nil
	}
	if err != nil {
		return received, false, err
	}
	return received, true, json.Unmarshal(answer, &received.Answer)
}

func (r reader) SessionPerson(tokenHash []byte) (string, bool, error) {
	var person string
	err := r.q.QueryRow(`SELECT person_id FROM sessions WHERE token_hash = ?`, tokenHash).Scan(&person)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	return person, err == nil, err
}

func (r reader) JobToken(jobID string) ([]byte, error) {
	var hash []byte
	err := r.q.QueryRow(`SELECT token_hash FROM job_tokens WHERE job_id = ?`, jobID).Scan(&hash)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return hash, err
}

func (t *tx) exec(query string, args ...any) error {
	hook()
	_, err := t.q.Exec(query, args...)
	return err
}

func (t *tx) Save(change Change) error {
	d, err := describe(change.Object)
	if err != nil {
		return err
	}
	var old description
	var oldBody []byte
	isNew := *d.revision == 0
	at := now().UTC()
	if isNew {
		*d.id, *d.created = newID(), at
	} else {
		if oldBody, err = t.Object(d.kind, *d.id); err != nil {
			return err
		}
		// A fresh value of the same type, read from what is stored.
		stored, err := decodeAs(change.Object, oldBody)
		if err != nil {
			return err
		}
		if old, err = describe(stored); err != nil {
			return err
		}
		if *old.revision != *d.revision {
			return fmt.Errorf("%s %s has revision %d, not %d", d.kind, *d.id, *old.revision, *d.revision)
		}
	}
	// A new version of a document starts over.
	newVersion := !isNew && d.version > old.version
	from := old.state
	if newVersion {
		from = ""
	}
	if d.machine != "" && (isNew || newVersion || from != d.state) {
		step := contracts.Step{Object: d.machine, From: from, To: d.state, Previous: change.Previous, Skipped: change.Skipped}
		if err := contracts.CheckStep(step); err != nil {
			return fmt.Errorf("%s %s: %w", d.kind, *d.id, err)
		}
	}
	if newVersion {
		if err := t.exec(`INSERT INTO old_documents (id, version, body) VALUES (?, ?, ?)`, *d.id, old.version, string(oldBody)); err != nil {
			return err
		}
	}

	*d.revision, *d.updated = *d.revision+1, at
	body, err := json.Marshal(change.Object)
	if err != nil {
		return err
	}
	if isNew {
		err = t.exec(`INSERT INTO objects (kind, id, revision, item_kind, item_id, body) VALUES (?, ?, ?, ?, ?, ?)`,
			d.kind, *d.id, *d.revision, d.of.Kind, d.of.ID, string(body))
	} else {
		err = t.exec(`UPDATE objects SET revision = ?, item_kind = ?, item_id = ?, body = ? WHERE kind = ? AND id = ?`,
			*d.revision, d.of.Kind, d.of.ID, string(body), d.kind, *d.id)
	}
	if err != nil {
		return err
	}

	before, after := change.Before, change.After
	if before == "" && after == "" && old.state != d.state {
		before, after = old.state, d.state
	}
	event := contracts.Event{
		Actor: change.Actor, At: at, Command: change.Command, Object: d.kind, Id: *d.id, Revision: *d.revision,
		Before: optional(before), After: optional(after), Note: optional(change.Note), StandingInForId: optional(change.StandingInFor),
	}
	if body, err = json.Marshal(event); err != nil {
		return err
	}
	return t.exec(`INSERT INTO events (body) VALUES (?)`, string(body))
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func (t *tx) NextNumber(counter string) (int, error) {
	hook()
	var value int
	err := t.q.QueryRow(`INSERT INTO counters (name, value) VALUES (?, 1)
		ON CONFLICT (name) DO UPDATE SET value = value + 1 RETURNING value`, counter).Scan(&value)
	return value, err
}

func (t *tx) KeepCommand(commandID string, r contracts.Received) error {
	answer, err := json.Marshal(r.Answer)
	if err != nil {
		return err
	}
	return t.exec(`INSERT INTO commands (actor_id, command_id, command, content, answer) VALUES (?, ?, ?, ?, ?)`,
		r.ActorId, commandID, r.Command, r.Content, string(answer))
}

func (t *tx) SetSession(tokenHash []byte, personID string) error {
	if err := t.exec(`DELETE FROM sessions WHERE person_id = ?`, personID); err != nil {
		return err
	}
	return t.exec(`INSERT INTO sessions (token_hash, person_id) VALUES (?, ?)`, tokenHash, personID)
}

func (t *tx) SetJobToken(jobID string, tokenHash []byte) error {
	return t.exec(`INSERT INTO job_tokens (job_id, token_hash) VALUES (?, ?)
		ON CONFLICT (job_id) DO UPDATE SET token_hash = excluded.token_hash`, jobID, tokenHash)
}

func (t *tx) KeepReport(jobID string, delivery int, body []byte) error {
	return t.exec(`INSERT INTO reports (job_id, delivery, body) VALUES (?, ?, ?)`, jobID, delivery, string(body))
}
