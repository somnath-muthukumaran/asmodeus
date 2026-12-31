package store

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
)

// ErrNotEmpty says that there is something in the database already.
var ErrNotEmpty = errors.New("the database is not empty")

// Record is one entry of a copy, the same for every database. A copy leaves out
// who is signed in and the keys of jobs: they belong to one server.
type Record struct {
	Table string   `json:"t"`
	Keys  []string `json:"k,omitempty"`
	Count int64    `json:"n,omitempty"`
	Body  string   `json:"b,omitempty"`
}

const (
	tableObjects      = "objects"
	tableEvents       = "events"
	tableCommands     = "commands"
	tableCounters     = "counters"
	tableOldDocuments = "oldDocuments"
	tableReports      = "reports"
	tableTimers       = "timers"
	tableTold         = "told"
)

// keysOf is how many keys a record of each table has. Other tables do not exist.
var keysOf = map[string]int{
	tableObjects: 4, tableEvents: 0, tableCommands: 4, tableCounters: 1,
	tableOldDocuments: 1, tableReports: 1, tableTimers: 2, tableTold: 3,
}

func (r Record) check() error {
	keys, known := keysOf[r.Table]
	if !known || len(r.Keys) != keys {
		return fmt.Errorf("the copy holds an entry that nobody knows: %q", r.Table)
	}
	switch r.Table {
	case tableCounters, tableTimers, tableTold:
	default:
		if !json.Valid([]byte(r.Body)) {
			return fmt.Errorf("the copy holds an entry of %s that cannot be read", r.Table)
		}
	}
	return nil
}

// Sum says what a copy holds, so that two of them can be compared.
type Sum struct {
	Count int    `json:"count"`
	Hash  string `json:"hash"`
}

// Sums has one for each table.
type Sums map[string]Sum

// Equal says whether two copies hold the same.
func (s Sums) Equal(other Sums) bool {
	for table := range keysOf {
		if s[table] != other[table] {
			return false
		}
	}
	return true
}

// Summing works out the sums of a copy, entry by entry.
type Summing struct{ hashes map[string][][]byte }

// Add takes the next entry. Objects count with their place in the list, because
// it is the order of making. The order of all else depends on the database.
func (s *Summing) Add(r Record) error {
	if s.hashes == nil {
		s.hashes = map[string][][]byte{}
	}
	line, err := json.Marshal(r)
	if err != nil {
		return err
	}
	if r.Table == tableObjects {
		line = binary.BigEndian.AppendUint64(line, uint64(len(s.hashes[r.Table])))
	}
	sum := sha256.Sum256(line)
	s.hashes[r.Table] = append(s.hashes[r.Table], sum[:])
	return nil
}

// Sums ends it.
func (s *Summing) Sums() Sums {
	all := Sums{}
	for table := range keysOf {
		hashes := s.hashes[table]
		slices.SortFunc(hashes, slices.Compare[[]byte])
		whole := sha256.New()
		for _, one := range hashes {
			_, _ = whole.Write(one)
		}
		all[table] = Sum{len(hashes), hex.EncodeToString(whole.Sum(nil))}
	}
	return all
}

// SumsOf reads a whole database.
func SumsOf(ctx context.Context, s Store) (Sums, error) {
	var summing Summing
	err := s.Copy(ctx, summing.Add)
	return summing.Sums(), err
}
