package store_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"sync"
	"syscall"
	"testing"
	"testing/fstest"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// input is what a child process needs to carry out one scenario.
type input struct {
	Person contracts.Person
	ItemID string
	Token  string
	HandIn contracts.HandInCommand
	Change contracts.ChangeDocumentCommand
	Broke  contracts.BrokeOffCommand
	Text   contracts.ChangeScreenTextCommand
	// At is what the clock shows when the scenario is carried out.
	At time.Time
}

const commandID = "00000000-0000-0000-0000-000000000001"

type scenario struct {
	prepare func(t *testing.T, s store.Store, service *work.Service, in *input)
	do      func(ctx context.Context, service *work.Service, in input) error
	// shows is a pattern that only the database after it matches.
	shows string
}

var scenarios = map[string]scenario{
	"start": {
		prepare: func(t *testing.T, s store.Store, service *work.Service, in *input) {
			in.ItemID = newIdea(t, s, service, in.Person).Id
		},
		do: func(ctx context.Context, service *work.Service, in input) error {
			_, err := service.Start(ctx, in.Person, contracts.StartCommand{CommandId: commandID, ItemKind: contracts.ItemKindIdea, ItemId: in.ItemID})
			return err
		},
	},
	"cancel": {
		prepare: func(t *testing.T, s store.Store, service *work.Service, in *input) {
			idea := newIdea(t, s, service, in.Person)
			in.ItemID = idea.Id
			start(t, service, in.Person, contracts.ItemKindIdea, idea.Id)
			for range 2 {
				ticket, err := service.CreateTicket(context.Background(), in.Person,
					contracts.TicketNew{AppId: idea.AppId, IdeaId: &idea.Id, Title: "A ticket", Kind: contracts.TicketKindFeature})
				if err != nil {
					t.Fatal(err)
				}
				start(t, service, in.Person, contracts.ItemKindTicket, ticket.Id)
			}
			testkit.Card(t, s, contracts.DecisionKindWhat, contracts.ItemKindIdea, idea.Id, []contracts.Role{contracts.RoleProduct})
		},
		do: func(ctx context.Context, service *work.Service, in input) error {
			_, err := service.Cancel(ctx, in.Person, contracts.CancelCommand{CommandId: commandID, ItemKind: contracts.ItemKindIdea, ItemId: in.ItemID})
			return err
		},
	},
	"change_document": {
		prepare: func(t *testing.T, s store.Store, service *work.Service, in *input) {
			idea := newIdea(t, s, service, in.Person)
			start(t, service, in.Person, contracts.ItemKindIdea, idea.Id)
			take(t, service, in.Person)
			document := testkit.Document(t, s, contracts.ItemKindIdea, idea.Id, "old")
			for _, state := range []contracts.DocumentState{contracts.DocumentStateInReview, contracts.DocumentStateSigned} {
				document.State = state
				testkit.Save(t, s, &document)
			}
			testkit.Card(t, s, contracts.DecisionKindWhat, contracts.ItemKindIdea, idea.Id, []contracts.Role{contracts.RoleProduct}, document)
			run := testkit.List[contracts.StageRun](t, s)[0]
			run.Reads = []contracts.DocumentRef{{DocumentId: document.Id, Version: 1, Fingerprint: document.Fingerprint}}
			testkit.Save(t, s, &run)
			in.Change = contracts.ChangeDocumentCommand{CommandId: commandID, DocumentId: document.Id, Revision: document.Revision, Content: "new"}
		},
		do: func(ctx context.Context, service *work.Service, in input) error {
			_, err := service.ChangeDocument(ctx, in.Person, in.Change)
			return err
		},
	},
	"hand_in": {
		prepare: func(t *testing.T, s store.Store, service *work.Service, in *input) {
			idea := newIdea(t, s, service, in.Person)
			start(t, service, in.Person, contracts.ItemKindIdea, idea.Id)
			delivery := take(t, service, in.Person)
			in.Token = delivery.Token
			in.HandIn = contracts.HandInCommand{
				CommandId: commandID, JobId: delivery.Job.Id, Delivery: 1, Versions: delivery.Job.Versions,
				Documents: []contracts.HandedDocument{{Type: contracts.DocumentTypeBrief, Content: "The brief"}},
			}
		},
		do: func(ctx context.Context, service *work.Service, in input) error {
			_, err := service.HandIn(ctx, in.Person, in.Token, in.HandIn)
			return err
		},
	},
}

func newIdea(t *testing.T, s store.Store, service *work.Service, person contracts.Person) contracts.Idea {
	t.Helper()
	app, _ := testkit.App(t, s, "PAY", "production")
	idea, err := service.CreateIdea(context.Background(), person, contracts.IdeaNew{AppId: app.Id, Title: "Pay later"})
	if err != nil {
		t.Fatal(err)
	}
	return idea
}

func start(t *testing.T, service *work.Service, person contracts.Person, kind contracts.ItemKind, id string) {
	t.Helper()
	cmd := contracts.StartCommand{CommandId: kind2id(id), ItemKind: kind, ItemId: id}
	if _, err := service.Start(context.Background(), person, cmd); err != nil {
		t.Fatal(err)
	}
}

// kind2id makes a commandId of its own for each item that is prepared.
func kind2id(id string) string { return "prepare-" + id }

func take(t *testing.T, service *work.Service, person contracts.Person) contracts.JobDelivery {
	t.Helper()
	delivery, err := service.TakeJob(context.Background(), person,
		contracts.TakeJob{Computer: "mac", Versions: contracts.RuleVersions{Base: "1", Skills: "1", Rules: "1"}})
	if err != nil || delivery == nil {
		t.Fatal(delivery, err)
	}
	return *delivery
}

// twoMigrations are the built-in files and one more.
func twoMigrations(t *testing.T) fs.FS {
	t.Helper()
	files := fstest.MapFS{"migrations/9999_test.sql": {Data: []byte(
		"CREATE TABLE added (name TEXT); INSERT INTO added VALUES ('one'); INSERT INTO counters VALUES ('test', 1);")}}
	names, err := fs.Glob(store.Embedded, "migrations/*.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range names {
		content, err := fs.ReadFile(store.Embedded, name)
		if err != nil {
			t.Fatal(err)
		}
		files[name] = &fstest.MapFile{Data: content}
	}
	return files
}

// TestKillChild is the process that gets killed.
func TestKillChild(t *testing.T) {
	scenario, folder := os.Getenv("KILL_SCENARIO"), os.Getenv("KILL_FOLDER")
	if scenario == "" {
		t.Skip("only runs as a child of TestKilled")
	}
	at, err := strconv.Atoi(os.Getenv("KILL_AT"))
	if err != nil {
		t.Fatal(err)
	}
	ids := 0
	clock := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	store.SetNames(func() string { ids++; return fmt.Sprintf("child-%d", ids) }, func() time.Time { return clock })
	calls := 0
	kill := func() {
		if calls++; calls == at {
			_ = syscall.Kill(os.Getpid(), syscall.SIGKILL)
			// The kill may come a moment later. Waiting without a clock would
			// look like a deadlock to Go, which then ends the process itself.
			time.Sleep(time.Minute)
		}
	}
	if scenario == "migrate" {
		store.SetMigrations(twoMigrations(t))
		store.SetHook(kill)
	}
	database, err := store.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	if scenario == "migrate" {
		return
	}
	content, err := os.ReadFile(filepath.Join(folder, "input.json"))
	if err != nil {
		t.Fatal(err)
	}
	var in input
	if err := json.Unmarshal(content, &in); err != nil {
		t.Fatal(err)
	}
	service, err := work.New(database)
	if err != nil {
		t.Fatal(err)
	}
	service.Now = func() time.Time { return clock }
	if !in.At.IsZero() {
		service.Now = func() time.Time { return in.At }
	}
	store.SetHook(kill)
	if err := scenarios[scenario].do(context.Background(), service, in); err != nil {
		t.Fatal(err)
	}
}

func TestKilled(t *testing.T) {
	for _, name := range []string{
		"start", "cancel", "change_document", "hand_in", "decision_takes_effect", "split", "second_of_three_merges", "failed_tests", "timer",
		"broke_off", "result_with_cost", "broke_off_with_cost", "budget_card", "migrate",
	} {
		t.Run(name, func(t *testing.T) {
			base := prepare(t, name)
			before := picture(t, base)

			whole := copyFolder(t, base)
			if killed, err := child(name, whole, 0); killed || err != nil {
				t.Fatal(killed, err)
			}
			after := picture(t, whole)
			if before == after {
				t.Fatal("the scenario changes nothing")
			}
			if shows := regexp.MustCompile(scenarios[name].shows); shows.String() != "" && (shows.MatchString(before) || !shows.MatchString(after)) {
				t.Fatalf("expected %q:\n%s", shows, after)
			}

			var mu sync.Mutex
			last, seenBefore, seenAfter := 0, 0, 0
			const atOnce = 4
			for first := 1; last == 0; first += atOnce {
				var group sync.WaitGroup
				for at := first; at < first+atOnce; at++ {
					folder := copyFolder(t, base)
					group.Go(func() {
						killed, err := child(name, folder, at)
						mu.Lock()
						defer mu.Unlock()
						if err != nil {
							t.Errorf("call %d: %v", at, err)
							last = at
							return
						}
						if !killed {
							last = at
						}
						switch got := picture(t, folder); got {
						case before:
							seenBefore++
						case after:
							seenAfter++
						default:
							t.Errorf("killed at call %d, the database is half changed:\n%s", at, got)
						}
						if name == "migrate" {
							checkCopy(t, folder, before)
							return
						}
						// After the restart the work goes on, with nothing lost and nothing twice.
						if _, err := child(name, folder, 0); err != nil {
							t.Errorf("call %d, again: %v", at, err)
						} else if got := picture(t, folder); got != after {
							t.Errorf("killed at call %d and done again:\n%s\nwant:\n%s", at, got, after)
						}
					})
				}
				group.Wait()
				if first > 500 {
					t.Fatal("the scenario does not end")
				}
			}
			if seenBefore < 3 || seenAfter < 1 {
				t.Fatalf("%d times before and %d times after", seenBefore, seenAfter)
			}
		})
	}
}

// checkCopy opens the database again after a kill in a migration.
func checkCopy(t *testing.T, folder, before string) {
	copied := filepath.Join(folder, store.FileName+".before-3")
	if _, err := os.Stat(copied); err != nil {
		return
	}
	other := t.TempDir()
	content, err := os.ReadFile(copied)
	if err == nil {
		err = os.WriteFile(filepath.Join(other, store.FileName), content, 0o600)
	}
	if err != nil {
		t.Error(err)
		return
	}
	if picture(t, other) != before {
		t.Error("the copy is not the database from before")
	}
}

func prepare(t *testing.T, name string) string {
	t.Helper()
	folder := t.TempDir()
	database, err := store.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	service, err := work.New(database)
	if err != nil {
		t.Fatal(err)
	}
	in := input{Person: testkit.Person(t, database, "Ana", contracts.RoleOwner)}
	if scenario, ok := scenarios[name]; ok {
		scenario.prepare(t, database, service, &in)
	}
	content, err := json.Marshal(in)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "input.json"), content, 0o600); err != nil {
		t.Fatal(err)
	}
	return folder
}

func child(scenario, folder string, at int) (killed bool, err error) {
	command := exec.Command(os.Args[0], "-test.run=^TestKillChild$")
	// A child of a test with the race detector would otherwise wait a second
	// before it ends.
	command.Env = append(os.Environ(), "KILL_SCENARIO="+scenario, "KILL_FOLDER="+folder, "KILL_AT="+strconv.Itoa(at),
		"GORACE=atexit_sleep_ms=0")
	var output bytes.Buffer
	command.Stdout, command.Stderr = &output, &output
	err = command.Run()
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		if status, ok := exit.Sys().(syscall.WaitStatus); ok && status.Signaled() && status.Signal() == syscall.SIGKILL {
			return true, nil
		}
		return false, fmt.Errorf("%w: %s", err, output.String())
	}
	return false, err
}

func copyFolder(t *testing.T, from string) string {
	t.Helper()
	to := t.TempDir()
	if err := os.CopyFS(to, os.DirFS(from)); err != nil {
		t.Fatal(err)
	}
	return to
}
