package store_test

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

const mongoVariable = "ASMODEUS_TEST_MONGO"

// onEveryStore runs a test against both databases. open opens the same database
// again each time it is called.
func onEveryStore(t *testing.T, test func(t *testing.T, open func() store.Store)) {
	t.Helper()
	opened := func(t *testing.T, open func() (store.Store, error)) func() store.Store {
		return func() store.Store {
			t.Helper()
			s, err := open()
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = s.Close() })
			return s
		}
	}
	t.Run("sqlite", func(t *testing.T) {
		folder := t.TempDir()
		test(t, opened(t, func() (store.Store, error) { return store.Open(folder) }))
	})
	t.Run("mongo", func(t *testing.T) {
		address := os.Getenv(mongoVariable)
		if address == "" {
			t.Skip(mongoVariable + " holds no address of a database to test against")
		}
		name := "asmodeus_test_" + strings.ToLower(rand.Text())
		client, err := mongo.Connect(options.Client().ApplyURI(address))
		if err != nil {
			t.Fatal(err)
		}
		// Cleanups run in the opposite order: this one after the stores are closed.
		t.Cleanup(func() {
			if err := client.Database(name).Drop(context.Background()); err != nil {
				t.Error(err)
			}
			_ = client.Disconnect(context.Background())
		})
		test(t, opened(t, func() (store.Store, error) { return store.OpenMongo(context.Background(), address, name) }))
	})
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func inStep(t *testing.T, s store.Store, do func(store.Tx) error) {
	t.Helper()
	must(t, s.Step(context.Background(), do))
}

func TestObjectsAndEvents(t *testing.T) {
	onEveryStore(t, func(t *testing.T, open func() store.Store) {
		s := open()
		changed := s.Changed()
		first := testkit.Document(t, s, contracts.ItemKindIdea, "idea", "first")
		second := testkit.Document(t, s, contracts.ItemKindIdea, "idea", "other")
		testkit.Document(t, s, contracts.ItemKindTicket, "idea", "of a ticket")
		select {
		case <-changed:
		default:
			t.Fatal("nobody is told")
		}
		if _, err := store.Get[contracts.Document](s, "none"); !errors.Is(err, store.ErrNotFound) {
			t.Fatal(err)
		}
		listed, err := store.List[contracts.Document](s, store.Of{Kind: "idea", ID: "idea"})
		if err != nil || len(listed) != 2 || listed[0].Id != first.Id || listed[1].Id != second.Id {
			t.Fatal(listed, err)
		}

		save := func(object any) error {
			return s.Step(context.Background(), func(tx store.Tx) error {
				return tx.Save(store.Change{Object: object, Actor: testkit.Engine, Command: contracts.EventCommandChange})
			})
		}
		stale := first
		stale.Revision = 7
		if err := save(&stale); err == nil || !strings.Contains(err.Error(), "has revision 1, not 7") {
			t.Fatal(err)
		}
		jump := first
		jump.State = contracts.DocumentStateSigned
		if save(&jump) == nil || save(&contracts.NewChat{}) == nil || save(first) == nil {
			t.Fatal("something was saved that may not be")
		}

		// An error takes back everything of the step.
		broken := errors.New("broken")
		err = s.Step(context.Background(), func(tx store.Tx) error {
			other := first
			other.Id, other.Revision = "", 0
			must(t, tx.Save(store.Change{Object: &other, Actor: testkit.Engine, Command: contracts.EventCommandCreate}))
			if inside, err := tx.Latest(); err != nil || inside != 4 {
				t.Error("a step does not see its own events", inside, err)
			}
			_, err := tx.NextNumber("idea")
			must(t, err)
			must(t, tx.AddTimer(store.Timer{Kind: "effect", ID: "x", Due: time.Now()}))
			return broken
		})
		if latest, _ := s.Latest(); !errors.Is(err, broken) || latest != 3 {
			t.Fatal(latest, err)
		}
		if found, err := s.HasTimer("effect", "x"); err != nil || found {
			t.Fatal("not rolled back", err)
		}

		content := "second"
		first.Version, first.Content = 2, &content
		must(t, save(&first))

		old, err := s.OldDocuments(first.Id)
		if err != nil || len(old) != 1 || !strings.Contains(string(old[0]), `"first"`) {
			t.Fatal("the version before is not there", old, err)
		}
		if none, err := s.OldDocuments(second.Id); err != nil || len(none) != 0 {
			t.Fatal(none, err)
		}

		// The numbers have no gap, also after what was taken back.
		events, err := s.Events(0, 10)
		must(t, err)
		if len(events) != 4 || events[3].Number != 4 || events[3].Revision != 2 || events[3].Id != first.Id {
			t.Fatal(events)
		}
		if some, err := s.Events(1, 2); err != nil || len(some) != 2 || some[0].Number != 2 {
			t.Fatal(some, err)
		}
		if about, err := s.History(contracts.ObjectKindDocument, first.Id); err != nil || len(about) != 2 {
			t.Fatal(about, err)
		}

		// All of it is there after opening again.
		must(t, s.Close())
		s = open()
		again, err := store.Get[contracts.Document](s, first.Id)
		if latest, _ := s.Latest(); err != nil || *again.Content != "second" || latest != 4 {
			t.Fatal(again, err)
		}
	})
}

func TestTheOtherRecords(t *testing.T) {
	onEveryStore(t, func(t *testing.T, open func() store.Store) {
		s := open()
		kept := contracts.Received{
			ActorId: "ana", Command: contracts.CommandNameStart, Content: "abc",
			Answer: contracts.CommandAnswer{CommandId: "one", Effect: contracts.EffectDone},
		}
		at := time.Date(2026, 3, 4, 5, 6, 7, 8, time.UTC)
		inStep(t, s, func(tx store.Tx) error {
			return errors.Join(
				tx.KeepCommand("one", kept),
				tx.KeepSession(store.Session{ID: "1", PersonID: "ana", TokenHash: []byte("old"), SignedInAt: at}),
				tx.KeepSession(store.Session{ID: "2", PersonID: "ana", TokenHash: []byte("other"), SignedInAt: at.Add(time.Hour)}),
				tx.KeepSession(store.Session{ID: "3", PersonID: "ben", TokenHash: []byte("his"), SignedInAt: at}),
				tx.KeepSession(store.Session{ID: "1", PersonID: "ana", TokenHash: []byte("new"), SignedInAt: at, UsedAt: at.Add(time.Minute)}),
				tx.EndSession("3"), tx.EndSession("none"),
				tx.KeepSignIn(store.SignIn{ID: "a", Email: "ana@example.com", Started: at.Add(-time.Hour)}),
				tx.ForgetSignIns(at.Add(-time.Minute)),
				tx.Tell("ana", "email", "a", at), tx.Tell("ana", "email", "a", at.Add(time.Hour)), tx.Tell("ana", "email", "b", at),
				tx.Tell("ana", "desktop", "c", at), tx.Tell("ben", "email", "d", at), tx.Untell("ana", "email", "b"),
				tx.KeepSignIn(store.SignIn{ID: "b", Email: "ana@example.com", Started: at, SecretHash: []byte("s")}),
				tx.KeepSignIn(store.SignIn{ID: "b", Email: "ana@example.com", Started: at, SecretHash: []byte("s"), Used: true}),
				tx.SetJobToken("job", []byte("a")), tx.SetJobToken("job", []byte("b")),
				tx.KeepReport("job", 1, []byte(`{"n":1}`)),
				tx.AddTimer(store.Timer{Kind: "reminder", ID: "c", Due: at}),
				tx.AddTimer(store.Timer{Kind: "effect", ID: "b", Due: at.Add(time.Hour)}),
				tx.AddTimer(store.Timer{Kind: "effect", ID: "b", Due: at.Add(-time.Second)}),
				tx.AddTimer(store.Timer{Kind: "effect", ID: "later", Due: at.Add(time.Minute)}),
			)
		})
		got, found, err := s.Command("ana", "one")
		if err != nil || !found || got.Content != "abc" || got.Command != kept.Command || got.Answer.Effect != contracts.EffectDone {
			t.Fatal(got, found, err)
		}
		if _, found, err := s.Command("ben", "one"); err != nil || found {
			t.Fatal("the command of another person", err)
		}
		for _, kept := range []func(store.Tx) error{
			func(tx store.Tx) error { return tx.KeepCommand("one", kept) },
			func(tx store.Tx) error { return tx.KeepReport("job", 1, []byte("{}")) },
		} {
			if s.Step(context.Background(), kept) == nil {
				t.Fatal("kept twice")
			}
		}
		if one, found, err := s.Session([]byte("new")); err != nil || !found || one.PersonID != "ana" || !one.UsedAt.Equal(at.Add(time.Minute)) {
			t.Fatal(one, err)
		}
		for _, gone := range []string{"old", "his"} {
			if _, found, err := s.Session([]byte(gone)); err != nil || found {
				t.Fatal("the old session still works", err)
			}
		}
		if list, err := s.Sessions("ana"); err != nil || len(list) != 2 || list[0].ID != "1" || list[1].ID != "2" {
			t.Fatal(list, err)
		}
		if _, found, err := s.SignIn("a"); err != nil || found {
			t.Fatal("an old sign-in is still there", err)
		}
		if one, found, err := s.SignIn("b"); err != nil || !found || !one.Used || string(one.SecretHash) != "s" || !one.Started.Equal(at) {
			t.Fatal(one, found, err)
		}
		if told, err := s.Told("ana", "email"); err != nil || len(told) != 1 || !told["a"].Equal(at.Add(time.Hour)) {
			t.Fatal(told, err)
		}
		before, err := s.SignInsOf("ana@example.com", at.Add(-time.Second))
		after, err2 := s.SignInsOf("ana@example.com", at)
		if errors.Join(err, err2) != nil || before != 1 || after != 0 {
			t.Fatal(before, after, err, err2)
		}
		token, err := s.JobToken("job")
		report, err2 := s.Report("job", 1)
		none, err3 := s.Report("job", 2)
		nobody, err4 := s.JobToken("other")
		if errors.Join(err, err2, err3, err4) != nil || string(token) != "b" || string(report) != `{"n":1}` || none != nil || nobody != nil {
			t.Fatal(token, report, none, nobody)
		}

		due := func(at time.Time, limit int) (ids []string) {
			timers, err := s.DueTimers(at, limit)
			must(t, err)
			for _, timer := range timers {
				ids = append(ids, timer.ID)
			}
			return ids
		}
		if got := due(at, 10); !slices.Equal(got, []string{"b", "c"}) {
			t.Fatal(got)
		}
		if got := due(at.Add(time.Hour), 2); !slices.Equal(got, []string{"b", "c"}) {
			t.Fatal(got)
		}
		inStep(t, s, func(tx store.Tx) error { return tx.RemoveTimer("effect", "b") })
		if got := due(at.Add(time.Hour), 10); !slices.Equal(got, []string{"c", "later"}) {
			t.Fatal(got)
		}
	})
}

func TestStepsAtTheSameTime(t *testing.T) {
	onEveryStore(t, func(t *testing.T, open func() store.Store) {
		// Two connections, as two servers that share one database have.
		stores := []store.Store{open(), open()}
		var group sync.WaitGroup
		var mu sync.Mutex
		numbers := map[int]bool{}
		for i := range 30 {
			group.Go(func() {
				err := stores[i%2].Step(context.Background(), func(tx store.Tx) error {
					n, err := tx.NextNumber("idea")
					if err != nil {
						return err
					}
					mu.Lock()
					numbers[n] = true
					mu.Unlock()
					return tx.Save(store.Change{
						Object: &contracts.Person{Name: fmt.Sprint(i), Roles: []contracts.Role{}},
						Actor:  testkit.Engine, Command: contracts.EventCommandCreate,
					})
				})
				if err != nil {
					t.Error(err)
				}
			})
		}
		group.Wait()
		events, err := stores[0].Events(0, 100)
		must(t, err)
		if len(events) != 30 || len(numbers) != 30 {
			t.Fatal(len(events), len(numbers))
		}
		for i, event := range events {
			if event.Number != int64(i+1) {
				t.Fatal("a gap", i, event.Number)
			}
		}
	})
}

// The steps of the engine give the same on both.
func TestTheEngineOnBoth(t *testing.T) {
	for name, scenario := range scenarios {
		t.Run(name, func(t *testing.T) {
			onEveryStore(t, func(t *testing.T, open func() store.Store) {
				s := open()
				service, err := work.New(s)
				must(t, err)
				in := input{Person: testkit.Person(t, s, "Ana", contracts.RoleOwner)}
				scenario.prepare(t, s, service, &in)
				before, err := s.Latest()
				must(t, err)
				if !in.At.IsZero() {
					service.Now = func() time.Time { return in.At }
				}
				must(t, scenario.do(context.Background(), service, in))
				once, err := s.Latest()
				must(t, err)
				must(t, scenario.do(context.Background(), service, in))
				twice, err := s.Latest()
				must(t, err)
				if once == before || twice != once {
					t.Fatal(before, once, twice)
				}
			})
		})
	}
}

// Cost lines and what a budget card asks for are kept by both databases.
func TestCostsOnBoth(t *testing.T) {
	onEveryStore(t, func(t *testing.T, open func() store.Store) {
		s := open()
		service, err := work.New(s)
		must(t, err)
		person := testkit.Person(t, s, "Ana", contracts.RoleOwner)
		idea := newIdea(t, s, service, person)
		app := testkit.Get[contracts.App](t, s, idea.AppId)
		app.Limits = &contracts.Limits{MonthUSD: new(1.0)}
		testkit.Save(t, s, &app)
		start(t, service, person, contracts.ItemKindIdea, idea.Id)
		d := take(t, service, person)
		cmd := result(d, "")
		usd := 2.5
		cmd.Usage = []contracts.Usage{{
			Provider: "claude", Model: "claude-sonnet-5-6", Size: "standard", Input: 5, Output: 5, Usd: &usd, HowKnown: "reported",
		}}
		_, err = service.HandIn(context.Background(), person, d.Token, cmd)
		must(t, err)
		ask := contracts.TakeJob{Computer: "mac", Versions: d.Job.Versions}
		if job, err := service.TakeJob(context.Background(), person, ask); err != nil || job != nil {
			t.Fatal(job, err)
		}
		in := input{Person: person}
		decide(t, s, service, &in, contracts.DecisionKindBudget, true)
		s = open()
		if lines := testkit.List[contracts.CostLine](t, s); len(lines) != 1 || *lines[0].CountsAs != 2.5 {
			t.Fatalf("%+v", lines)
		}
		// The yes holds for this month, so the work goes on.
		if job, err := service.TakeJob(context.Background(), person, ask); err != nil || job == nil {
			t.Fatal(job, err)
		}
		if found, err := service.Costs(work.CostQuery{AppID: app.Id}); err != nil || found.Sum.Usd != 2.5 {
			t.Fatal(found, err)
		}
	})
}

func TestActivity(t *testing.T) {
	onEveryStore(t, func(t *testing.T, open func() store.Store) {
		s := open()
		person := testkit.Person(t, s, "Ann", contracts.RoleOwner)
		ann := contracts.Actor{Kind: contracts.ActorKindPerson, Id: &person.Id}
		app, _ := testkit.App(t, s, "ONE", "mvp")
		save := func(by contracts.Actor, settings ...contracts.SettingChange) {
			inStep(t, s, func(tx store.Tx) error {
				app.Name += "x"
				return tx.Save(store.Change{Object: &app, Actor: by, Command: contracts.EventCommandChange, Settings: settings})
			})
		}
		name := contracts.SettingChange{Setting: contracts.SettingKeyAppName, Before: false}
		save(ann, name)
		save(ann)
		save(testkit.Engine, name)
		save(ann, name, name)
		found, err := s.Activity(1000, 10)
		if err != nil || len(found) != 2 || found[0].Number <= found[1].Number || len(*found[0].Settings) != 2 || (*found[1].Settings)[0].Before != false {
			t.Fatal(found, err)
		}
		if found, err = s.Activity(found[0].Number, 1); err != nil || len(found) != 1 || len(*found[0].Settings) != 1 {
			t.Fatal(found, err)
		}
	})
}
