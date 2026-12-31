package store_test

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func raw(t *testing.T, folder string) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(folder, store.FileName))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

// picture is the version and the content of all tables as text.
func picture(t *testing.T, folder string) string {
	t.Helper()
	db := raw(t, folder)
	defer db.Close()
	var all strings.Builder
	dump := func(query string) {
		rows, err := db.Query(query)
		if err != nil {
			t.Error(err)
			return
		}
		defer rows.Close()
		columns, err := rows.Columns()
		if err != nil {
			t.Error(err)
			return
		}
		for rows.Next() {
			values := make([]any, len(columns))
			for i := range values {
				values[i] = new(any)
			}
			if err := rows.Scan(values...); err != nil {
				t.Error(err)
				return
			}
			for _, value := range values {
				switch v := (*value.(*any)).(type) {
				case []byte:
					fmt.Fprintf(&all, "%x|", v)
				default:
					fmt.Fprintf(&all, "%v|", v)
				}
			}
			all.WriteString("\n")
		}
		if err := rows.Err(); err != nil {
			t.Error(err)
		}
	}
	dump(`PRAGMA user_version`)
	for _, table := range []string{"objects", "events", "commands", "counters", "sessions", "sign_ins", "told", "job_tokens", "old_documents", "reports", "timers"} {
		all.WriteString(table + "\n")
		dump(`SELECT * FROM ` + table + ` ORDER BY rowid`)
	}
	var added int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name = 'added'`).Scan(&added); err != nil {
		t.Error(err)
	}
	if added > 0 {
		dump(`SELECT * FROM added`)
	}
	return all.String()
}

func open(t *testing.T, folder string) store.Store {
	t.Helper()
	database, err := store.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = database.Close() })
	return database
}

func TestStepAndHistory(t *testing.T) {
	folder := t.TempDir()
	s := open(t, folder)
	changed := s.Changed()
	document := testkit.Document(t, s, contracts.ItemKindIdea, "idea", "first")
	select {
	case <-changed:
	default:
		t.Fatal("nobody is told")
	}

	save := func(object any) error {
		return s.Step(context.Background(), func(tx store.Tx) error {
			return tx.Save(store.Change{Object: object, Actor: testkit.Engine, Command: contracts.EventCommandChange})
		})
	}
	stale := document
	stale.Revision = 7
	if save(&stale) == nil {
		t.Fatal("an old revision was saved")
	}
	jump := document
	jump.State = contracts.DocumentStateSigned
	if save(&jump) == nil {
		t.Fatal("a step that is not allowed was saved")
	}
	if save(&contracts.NewChat{}) == nil || save(document) == nil {
		t.Fatal("an object of the wrong kind was saved")
	}

	// An error takes back everything of the step.
	before := picture(t, folder)
	broken := errors.New("broken")
	err := s.Step(context.Background(), func(tx store.Tx) error {
		other := document
		other.Id, other.Revision = "", 0
		if err := tx.Save(store.Change{Object: &other, Actor: testkit.Engine, Command: contracts.EventCommandCreate}); err != nil {
			return err
		}
		return broken
	})
	if !errors.Is(err, broken) || picture(t, folder) != before {
		t.Fatal("not rolled back")
	}

	// A higher version keeps the old one.
	content := "second"
	document.Version, document.Content = 2, &content
	if err := save(&document); err != nil {
		t.Fatal(err)
	}
	db := raw(t, folder)
	var old string
	if err := db.QueryRow(`SELECT body FROM old_documents WHERE id = ? AND version = 1`, document.Id).Scan(&old); err != nil || !strings.Contains(old, "first") {
		t.Fatal(old, err)
	}
	for _, statement := range []string{
		`UPDATE events SET body = ''`, `DELETE FROM events`, `UPDATE old_documents SET body = ''`, `DELETE FROM old_documents`,
	} {
		if _, err := db.Exec(statement); err == nil {
			t.Errorf("%s was allowed", statement)
		}
	}
	events, err := s.Events(0, 10)
	if err != nil || len(events) != 2 || events[1].Number != 2 || events[1].Revision != 2 || events[1].Id != document.Id {
		t.Fatal(events, err)
	}
}

func rights(t *testing.T, path string) os.FileMode {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode().Perm()
}

func TestMigrations(t *testing.T) {
	folder := t.TempDir()
	first, err := store.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	testkit.Person(t, first, "Ana", contracts.RoleOwner)
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	// A new database needs no copy.
	if copies, _ := filepath.Glob(filepath.Join(folder, "*.before-*")); len(copies) != 0 {
		t.Fatal(copies)
	}
	before := picture(t, folder)

	store.SetMigrations(twoMigrations(t))
	defer store.SetMigrations(store.Embedded)
	second := open(t, folder)
	copied := filepath.Join(folder, store.FileName+".before-5")
	for _, path := range []string{copied, filepath.Join(folder, store.FileName), filepath.Join(folder, store.FileName+"-wal")} {
		if got := rights(t, path); got != 0o600 {
			t.Errorf("%s has %o", path, got)
		}
	}
	other := t.TempDir()
	content, err := os.ReadFile(copied)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(other, store.FileName), content, 0o600); err != nil {
		t.Fatal(err)
	}
	if picture(t, other) != before {
		t.Fatal("the copy differs")
	}
	if err := second.Close(); err != nil {
		t.Fatal(err)
	}

	store.SetMigrations(store.Embedded)
	if newer, err := store.Open(folder); err == nil || !strings.Contains(err.Error(), "update the server") {
		t.Fatal(newer, err)
	}
}
