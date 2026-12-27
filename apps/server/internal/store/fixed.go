package store

import "time"

// Fix makes ids and times the ones it is given, so that sample data is the same
// every time. Only the program that fills sample data calls it.
func Fix(clock func() time.Time, ids func() string) (undo func()) {
	oldClock, oldIDs := now, newID
	now, newID = clock, ids
	return func() { now, newID = oldClock, oldIDs }
}
