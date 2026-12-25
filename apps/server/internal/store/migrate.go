package store

import (
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"slices"
)

//go:embed migrations/*.sql
var embedded embed.FS

var migrations fs.FS = embedded

// migrate runs the numbered files that the database has not seen. The names
// sort in their order, and the version of a database is how many have run.
func migrate(db *sql.DB, path string) error {
	files, err := fs.Glob(migrations, "migrations/*.sql")
	if err != nil {
		return err
	}
	slices.Sort(files)
	var version int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil {
		return err
	}
	if version > len(files) {
		return fmt.Errorf("the database has version %d, but this server only knows %d: update the server", version, len(files))
	}
	if version > 0 && version < len(files) {
		if err := copyBefore(db, path, version+1); err != nil {
			return fmt.Errorf("could not copy the database before changing it: %w", err)
		}
	}
	for i := version; i < len(files); i++ {
		if err := migrateOne(db, files[i], i+1); err != nil {
			return fmt.Errorf("%s: %w", files[i], err)
		}
	}
	return nil
}

func copyBefore(db *sql.DB, path string, next int) error {
	temporary := path + ".copying"
	if err := os.Remove(temporary); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	hook()
	if _, err := db.Exec(`VACUUM INTO ?`, temporary); err != nil {
		return err
	}
	if err := os.Chmod(temporary, 0o600); err != nil {
		return err
	}
	hook()
	return os.Rename(temporary, fmt.Sprintf("%s.before-%d", path, next))
}

func migrateOne(db *sql.DB, file string, version int) error {
	statements, err := fs.ReadFile(migrations, file)
	if err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	hook()
	// Another process may have run it since the version was read.
	var current int
	if err := tx.QueryRow(`PRAGMA user_version`).Scan(&current); err != nil || current >= version {
		return err
	}
	if _, err := tx.Exec(string(statements)); err != nil {
		return err
	}
	hook()
	if _, err := tx.Exec(fmt.Sprintf(`PRAGMA user_version = %d`, version)); err != nil {
		return err
	}
	hook()
	if err := tx.Commit(); err != nil {
		return err
	}
	hook()
	return nil
}
