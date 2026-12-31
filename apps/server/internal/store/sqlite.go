package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"time"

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

func (r reader) Activity(before int64, limit int) ([]contracts.Event, error) {
	return r.events(`SELECT number, body FROM events WHERE number < ? AND json_extract(body, '$.actor.kind') = 'person'
		AND (json_extract(body, '$.settings') IS NOT NULL
			OR json_extract(body, '$.object') = 'decision' AND json_extract(body, '$.command') IN ('decide', 'send_back', 'take_back')
			OR json_extract(body, '$.object') = 'person' AND json_extract(body, '$.command') = 'create')
		ORDER BY number DESC LIMIT ?`, before, limit)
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

func (r reader) Report(jobID string, delivery int) ([]byte, error) {
	var body []byte
	err := r.q.QueryRow(`SELECT body FROM reports WHERE job_id = ? AND delivery = ?`, jobID, delivery).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return body, err
}

func (r reader) OldDocuments(id string) (bodies [][]byte, err error) {
	rows, err := r.q.Query(`SELECT body FROM old_documents WHERE id = ? ORDER BY version DESC`, id)
	if err != nil {
		return nil, err
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		var body []byte
		if err := rows.Scan(&body); err != nil {
			return nil, err
		}
		bodies = append(bodies, body)
	}
	return bodies, rows.Err()
}

func (r reader) HasTimer(kind, id string) (bool, error) {
	var count int
	err := r.q.QueryRow(`SELECT COUNT(*) FROM timers WHERE kind = ? AND id = ?`, kind, id).Scan(&count)
	return count > 0, err
}

func (r reader) DueTimers(at time.Time, limit int) ([]Timer, error) {
	rows, err := r.q.Query(`SELECT kind, id, due FROM timers WHERE due <= ? ORDER BY due, kind, id LIMIT ?`, at.UnixNano(), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var timers []Timer
	for rows.Next() {
		var timer Timer
		var due int64
		if err := rows.Scan(&timer.Kind, &timer.ID, &due); err != nil {
			return nil, err
		}
		timer.Due = time.Unix(0, due).UTC()
		timers = append(timers, timer)
	}
	return timers, rows.Err()
}

func (t *tx) AddTimer(timer Timer) error {
	return t.exec(`INSERT INTO timers (kind, id, due) VALUES (?, ?, ?)
		ON CONFLICT (kind, id) DO UPDATE SET due = excluded.due`, timer.Kind, timer.ID, timer.Due.UnixNano())
}

func (t *tx) RemoveTimer(kind, id string) error {
	return t.exec(`DELETE FROM timers WHERE kind = ? AND id = ?`, kind, id)
}

func (t *tx) exec(query string, args ...any) error {
	hook()
	_, err := t.q.Exec(query, args...)
	return err
}

func (t *tx) Save(change Change) error {
	s, err := saving(t, change)
	if err != nil {
		return err
	}
	d := s.meta
	if s.old != nil {
		if err := t.exec(`INSERT INTO old_documents (id, version, body) VALUES (?, ?, ?)`, *d.id, s.oldVersion, string(s.old)); err != nil {
			return err
		}
	}
	if s.isNew {
		err = t.exec(`INSERT INTO objects (kind, id, revision, item_kind, item_id, body) VALUES (?, ?, ?, ?, ?, ?)`,
			d.kind, *d.id, *d.revision, d.of.Kind, d.of.ID, string(s.body))
	} else {
		err = t.exec(`UPDATE objects SET revision = ?, item_kind = ?, item_id = ?, body = ? WHERE kind = ? AND id = ?`,
			*d.revision, d.of.Kind, d.of.ID, string(s.body), d.kind, *d.id)
	}
	if err != nil {
		return err
	}
	body, err := json.Marshal(s.event)
	if err != nil {
		return err
	}
	return t.exec(`INSERT INTO events (body) VALUES (?)`, string(body))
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
