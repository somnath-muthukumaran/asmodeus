package store

import (
	"io/fs"
	"time"
)

// SetHook replaces what is called around every write.
func SetHook(h func()) { hook = h }

// SetMigrations replaces the files that bring a database up to date.
func SetMigrations(files fs.FS) { migrations = files }

// Embedded holds the files that are built in.
var Embedded fs.FS = embedded

// SetNames makes ids and times predictable.
func SetNames(id func() string, clock func() time.Time) { newID, now = id, clock }
