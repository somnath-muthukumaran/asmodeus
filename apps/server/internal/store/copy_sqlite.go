package store

import (
	"context"
	"database/sql"
	"errors"
)

// Every question has four keys, a number and a body. Of keys a table does not
// have, the empty text stands there.
var copyQueries = []struct {
	table, query string
}{
	{tableObjects, `SELECT kind, id, item_kind, item_id, revision, body FROM objects ORDER BY rowid`},
	{tableEvents, `SELECT '', '', '', '', number, body FROM events ORDER BY number`},
	{tableCommands, `SELECT actor_id, command_id, command, content, 0, answer FROM commands`},
	{tableCounters, `SELECT name, '', '', '', value, '' FROM counters`},
	{tableOldDocuments, `SELECT id, '', '', '', version, body FROM old_documents`},
	{tableReports, `SELECT job_id, '', '', '', delivery, body FROM reports`},
	{tableTimers, `SELECT kind, id, '', '', due, '' FROM timers`},
	{tableTold, `SELECT person_id, way, key, '', at, '' FROM told`},
}

func (d *database) Copy(ctx context.Context, each func(Record) error) error {
	// One transaction, so that all of it is from the same moment.
	transaction, err := d.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = transaction.Rollback() }()
	for _, one := range copyQueries {
		if err := copyTable(ctx, transaction, one.table, one.query, each); err != nil {
			return err
		}
	}
	return nil
}

func copyTable(ctx context.Context, from *sql.Tx, table, query string, each func(Record) error) (err error) {
	rows, err := from.QueryContext(ctx, query)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		keys := make([]string, 4)
		record := Record{Table: table}
		if err := rows.Scan(&keys[0], &keys[1], &keys[2], &keys[3], &record.Count, &record.Body); err != nil {
			return err
		}
		if n := keysOf[table]; n > 0 {
			record.Keys = keys[:n]
		}
		if err := each(record); err != nil {
			return err
		}
	}
	return rows.Err()
}

func (r reader) Empty() (bool, error) {
	var count int
	err := r.q.QueryRow(`SELECT (SELECT COUNT(*) FROM objects) + (SELECT COUNT(*) FROM events)`).Scan(&count)
	return count == 0, err
}

func (d *database) Fill(ctx context.Context, next func() (Record, bool, error)) error {
	return d.Step(ctx, func(t Tx) error {
		into := t.(*tx)
		if empty, err := into.Empty(); err != nil {
			return err
		} else if !empty {
			return ErrNotEmpty
		}
		for {
			r, more, err := next()
			if err != nil || !more {
				return err
			}
			if err := r.check(); err != nil {
				return err
			}
			if err := into.fill(r); err != nil {
				return err
			}
		}
	})
}

func (t *tx) fill(r Record) error {
	switch r.Table {
	case tableObjects:
		return t.exec(`INSERT INTO objects (kind, id, item_kind, item_id, revision, body) VALUES (?, ?, ?, ?, ?, ?)`,
			r.Keys[0], r.Keys[1], r.Keys[2], r.Keys[3], r.Count, r.Body)
	case tableEvents:
		return t.exec(`INSERT INTO events (number, body) VALUES (?, ?)`, r.Count, r.Body)
	case tableCommands:
		return t.exec(`INSERT INTO commands (actor_id, command_id, command, content, answer) VALUES (?, ?, ?, ?, ?)`,
			r.Keys[0], r.Keys[1], r.Keys[2], r.Keys[3], r.Body)
	case tableCounters:
		return t.exec(`INSERT INTO counters (name, value) VALUES (?, ?)`, r.Keys[0], r.Count)
	case tableOldDocuments:
		return t.exec(`INSERT INTO old_documents (id, version, body) VALUES (?, ?, ?)`, r.Keys[0], r.Count, r.Body)
	case tableReports:
		return t.exec(`INSERT INTO reports (job_id, delivery, body) VALUES (?, ?, ?)`, r.Keys[0], r.Count, r.Body)
	case tableTimers:
		return t.exec(`INSERT INTO timers (kind, id, due) VALUES (?, ?, ?)`, r.Keys[0], r.Keys[1], r.Count)
	}
	return t.exec(`INSERT INTO told (person_id, way, key, at) VALUES (?, ?, ?, ?)`, r.Keys[0], r.Keys[1], r.Keys[2], r.Count)
}

func (d *database) Clear(ctx context.Context) error {
	if err := d.clear(ctx); err != nil {
		return err
	}
	// Else the text would still stand in the file.
	_, err := d.db.ExecContext(ctx, `VACUUM; PRAGMA wal_checkpoint(TRUNCATE)`)
	return err
}

func (d *database) clear(ctx context.Context) error {
	return d.Step(ctx, func(t Tx) (err error) {
		into := t.(*tx)
		// What is never removed is guarded by the database itself.
		guards := map[string]string{}
		rows, err := into.q.Query(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name LIKE '%_no_delete'`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var name, text string
			if err := rows.Scan(&name, &text); err != nil {
				return errors.Join(err, rows.Close())
			}
			guards[name] = text
		}
		if err := errors.Join(rows.Err(), rows.Close()); err != nil {
			return err
		}
		for name := range guards {
			if err := into.exec(`DROP TRIGGER ` + name); err != nil {
				return err
			}
		}
		for _, table := range []string{"objects", "events", "commands", "counters", "old_documents", "reports", "timers", "told",
			"sessions", "sign_ins", "job_tokens"} {
			if err := into.exec(`DELETE FROM ` + table); err != nil {
				return err
			}
		}
		if err := into.exec(`DELETE FROM sqlite_sequence`); err != nil {
			return err
		}
		for _, text := range guards {
			if err := into.exec(text); err != nil {
				return err
			}
		}
		return nil
	})
}
