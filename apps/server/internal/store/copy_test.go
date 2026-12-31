package store_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// kept is everything that goes into a copy.
func kept(t *testing.T, s store.Store) []store.Record {
	t.Helper()
	var all []store.Record
	must(t, s.Copy(context.Background(), func(r store.Record) error {
		all = append(all, r)
		return nil
	}))
	return all
}

func from(all []store.Record) func() (store.Record, bool, error) {
	return func() (store.Record, bool, error) {
		if len(all) == 0 {
			return store.Record{}, false, nil
		}
		first := all[0]
		all = all[1:]
		return first, true, nil
	}
}

func sums(t *testing.T, s store.Store) store.Sums {
	t.Helper()
	all, err := store.SumsOf(context.Background(), s)
	must(t, err)
	return all
}

// fillSome writes something into every table.
func fillSome(t *testing.T, s store.Store) (contracts.Document, contracts.Person) {
	t.Helper()
	person := testkit.Person(t, s, "Kim", contracts.RoleOwner)
	app, _ := testkit.App(t, s, "ABC", "balanced")
	doc := testkit.Document(t, s, contracts.ItemKindTicket, app.Id, "first")
	text := "second, with “signs” and 日本"
	doc.Version, doc.Content = 2, &text
	testkit.Save(t, s, &doc)
	at := time.Unix(1_800_000_000, 7)
	inStep(t, s, func(tx store.Tx) error {
		_, err := tx.NextNumber("ABC")
		return errors.Join(err,
			tx.KeepCommand("c1", contracts.Received{ActorId: person.Id, Command: "decide", Content: "x"}),
			tx.KeepReport("job", 2, []byte(`{"a":1}`)), tx.AddTimer(store.Timer{Kind: "reminder", ID: "one", Due: at}),
			tx.Tell(person.Id, "email", "card", at), tx.SetJobToken("job", []byte("secret")),
			tx.KeepSession(store.Session{ID: "s", PersonID: person.Id, TokenHash: []byte("hash"), SignedInAt: at, UsedAt: at}))
	})
	return doc, person
}

func TestACopyIsTheSameInEveryDatabase(t *testing.T) {
	onEveryStore(t, func(t *testing.T, open func() store.Store) {
		first, err := store.Open(t.TempDir())
		must(t, err)
		defer func() { _ = first.Close() }()
		doc, person := fillSome(t, first)
		want := sums(t, first)
		for table, sum := range want {
			if sum.Count == 0 {
				t.Errorf("nothing of %s is in the copy", table)
			}
		}

		second := open()
		must(t, second.Fill(context.Background(), from(kept(t, first))))
		if got := sums(t, second); !got.Equal(want) {
			t.Fatalf("the copy holds %v, not %v", got, want)
		}
		if err := second.Fill(context.Background(), from(kept(t, first))); !errors.Is(err, store.ErrNotEmpty) {
			t.Errorf("a copy went into a database with something in it: %v", err)
		}

		// It can be worked with: old versions, lists and numbers go on.
		old, err := second.OldDocuments(doc.Id)
		must(t, err)
		if len(old) != 1 {
			t.Errorf("%d old versions", len(old))
		}
		if one, err := store.Get[contracts.Person](second, person.Id); err != nil || one.Name != "Kim" {
			t.Errorf("%v, %v", one.Name, err)
		}
		inStep(t, second, func(tx store.Tx) error {
			n, err := tx.NextNumber("ABC")
			if n != 2 {
				t.Errorf("the next number is %d", n)
			}
			return err
		})
		before, err := second.Latest()
		must(t, err)
		testkit.Person(t, second, "Lee")
		if after, err := second.Latest(); err != nil || after != before+1 {
			t.Errorf("the event after %d is %d, %v", before, after, err)
		}

		// Nobody is signed in by a copy, and no job can be handed in with one.
		if list, err := second.Sessions(person.Id); err != nil || len(list) != 0 {
			t.Errorf("sessions: %v, %v", list, err)
		}
		if hash, err := second.JobToken("job"); err != nil || hash != nil {
			t.Errorf("token: %v, %v", hash, err)
		}
	})
}

func TestACopyThatBreaksOffLeavesNothing(t *testing.T) {
	onEveryStore(t, func(t *testing.T, open func() store.Store) {
		first, err := store.Open(t.TempDir())
		must(t, err)
		defer func() { _ = first.Close() }()
		fillSome(t, first)
		all := kept(t, first)
		s := open()
		broken := errors.New("the line broke")
		for at := range all {
			next := from(all[:at])
			err := s.Fill(context.Background(), func() (store.Record, bool, error) {
				r, more, err := next()
				if !more {
					err = broken
				}
				return r, more, err
			})
			if !errors.Is(err, broken) {
				t.Fatalf("after %d: %v", at, err)
			}
			if empty, err := s.Empty(); err != nil || !empty || len(kept(t, s)) != 0 {
				t.Fatalf("after %d something stayed", at)
			}
		}
		for _, bad := range []store.Record{{Table: "sessions", Keys: []string{"x"}}, {Table: "events"}, {Table: "objects", Keys: []string{"a"}, Body: "{}"}} {
			if err := s.Fill(context.Background(), from([]store.Record{bad})); err == nil {
				t.Errorf("%v was taken", bad)
			}
		}
	})
}

func TestClearRemovesEverythingAndKeepsTheGuards(t *testing.T) {
	onEveryStore(t, func(t *testing.T, open func() store.Store) {
		s := open()
		_, person := fillSome(t, s)
		must(t, s.Clear(context.Background()))
		if empty, err := s.Empty(); err != nil || !empty || len(kept(t, s)) != 0 {
			t.Fatal("something stayed")
		}
		if list, err := s.Sessions(person.Id); err != nil || len(list) != 0 {
			t.Errorf("sessions: %v, %v", list, err)
		}
		testkit.Person(t, s, "Lee")
		if last, err := s.Latest(); err != nil || last != 1 {
			t.Errorf("the first event is %d, %v", last, err)
		}
	})
}

func TestNothingIsWrittenWhileAStoreIsStopped(t *testing.T) {
	inner, err := store.Open(t.TempDir())
	must(t, err)
	defer func() { _ = inner.Close() }()
	_, person := fillSome(t, inner)
	s := store.Hold(inner)
	want := sums(t, s)
	moving := errors.New("it is moving")
	s.Stop(func() error { return moving })
	at := time.Now()
	for name, do := range map[string]func(store.Tx) error{
		"save":    func(tx store.Tx) error { return tx.Save(store.Change{Object: &contracts.Person{}}) },
		"number":  func(tx store.Tx) error { _, err := tx.NextNumber("ABC"); return err },
		"command": func(tx store.Tx) error { return tx.KeepCommand("c2", contracts.Received{}) },
		"tell":    func(tx store.Tx) error { return tx.Tell("a", "b", "c", at) },
		"untell":  func(tx store.Tx) error { return tx.Untell(person.Id, "email", "card") },
		"token":   func(tx store.Tx) error { return tx.SetJobToken("job", nil) },
		"report":  func(tx store.Tx) error { return tx.KeepReport("job", 3, nil) },
		"timer":   func(tx store.Tx) error { return tx.AddTimer(store.Timer{}) },
		"remove":  func(tx store.Tx) error { return tx.RemoveTimer("reminder", "one") },
	} {
		if err := s.Step(context.Background(), do); !errors.Is(err, moving) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if !sums(t, s).Equal(want) {
		t.Error("something was written")
	}
	// A person stays signed in.
	inStep(t, s, func(tx store.Tx) error {
		return tx.KeepSession(store.Session{ID: "n", PersonID: person.Id, TokenHash: []byte("n")})
	})
	s.Go()
	testkit.Person(t, s, "Lee")
}
