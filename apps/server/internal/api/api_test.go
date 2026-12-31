package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

var versions = contracts.RuleVersions{Base: "1", Skills: "1", Rules: "1"}

// env is a server on its own data folder, with one person and one app.
type env struct {
	t       *testing.T
	folder  string
	store   store.Store
	service *work.Service
	api     *API
	server  *httptest.Server
	token   string
	me      contracts.Person
	app     contracts.App
	repo    contracts.Repository
	// offset moves the clock of the service.
	offset atomic.Int64
}

func newEnv(t *testing.T) *env {
	t.Helper()
	e := &env{t: t, folder: t.TempDir()}
	e.start()
	t.Cleanup(e.stop)
	e.app, e.repo = testkit.App(t, e.store, "PAY", "production")
	return e
}

func (e *env) start() {
	e.t.Helper()
	var err error
	if e.store, err = store.Open(e.folder); err != nil {
		e.t.Fatal(err)
	}
	if e.service, err = work.New(e.store); err != nil {
		e.t.Fatal(err)
	}
	e.service.Now = func() time.Time { return time.Now().Add(time.Duration(e.offset.Load())) }
	if err := e.service.KeepFiles(filepath.Join(e.folder, "files")); err != nil {
		e.t.Fatal(err)
	}
	if err := e.service.SetUp(context.Background(), e.folder, ""); err != nil {
		e.t.Fatal(err)
	}
	token, err := os.ReadFile(filepath.Join(e.folder, work.SessionFile))
	if err != nil {
		e.t.Fatal(err)
	}
	e.token = string(token)
	e.me, _, _, err = e.service.SignedIn(context.Background(), e.token)
	if err != nil {
		e.t.Fatal(err)
	}
	e.api = New(e.service, "")
	e.server = httptest.NewServer(e.api)
}

func (e *env) stop() {
	e.api.Close()
	e.server.Close()
	if err := e.store.Close(); err != nil {
		e.t.Error(err)
	}
}

func (e *env) restart() {
	e.stop()
	e.start()
}

type response struct {
	status int
	body   []byte
}

func (e *env) send(method, path string, body any, headers ...string) response {
	e.t.Helper()
	var reader io.Reader
	switch b := body.(type) {
	case nil:
	case string:
		reader = strings.NewReader(b)
	default:
		encoded, err := json.Marshal(b)
		if err != nil {
			e.t.Fatal(err)
		}
		reader = bytes.NewReader(encoded)
	}
	request, err := http.NewRequest(method, e.server.URL+path, reader)
	if err != nil {
		e.t.Fatal(err)
	}
	request.Header.Set("Authorization", "Bearer "+e.token)
	request.Header.Set("Content-Type", "application/json")
	for i := 0; i+1 < len(headers); i += 2 {
		request.Header.Set(headers[i], headers[i+1])
	}
	res, err := e.server.Client().Do(request)
	if err != nil {
		e.t.Error(err)
		return response{}
	}
	defer res.Body.Close()
	content, err := io.ReadAll(res.Body)
	if err != nil {
		e.t.Error(err)
	}
	return response{res.StatusCode, content}
}

// want checks the status and reads the body into a value.
func want[T any](t *testing.T, r response, status int) T {
	t.Helper()
	var value T
	if r.status != status {
		t.Fatalf("status %d, want %d: %s", r.status, status, r.body)
	}
	if err := json.Unmarshal(r.body, &value); err != nil {
		t.Fatalf("%v: %s", err, r.body)
	}
	return value
}

func refused(t *testing.T, r response, status int, code contracts.ErrorCode) {
	t.Helper()
	if got := want[contracts.Error](t, r, status); got.Code != code || got.Message == "" {
		t.Fatalf("error %q %q, want %q", got.Code, got.Message, code)
	}
}

var commandNumber atomic.Int64

func id() string { return fmt.Sprintf("00000000-0000-0000-0000-%012x", commandNumber.Add(1)) }

func (e *env) latest() int64 {
	e.t.Helper()
	n, err := e.store.Latest()
	if err != nil {
		e.t.Fatal(err)
	}
	return n
}

// count of all stored objects, to see that nothing is stored twice.
func (e *env) count() (n int) {
	e.t.Helper()
	for _, kind := range []contracts.ObjectKind{
		contracts.ObjectKindIdea, contracts.ObjectKindTicket, contracts.ObjectKindStageRun, contracts.ObjectKindJob,
		contracts.ObjectKindDecision, contracts.ObjectKindDocument,
	} {
		list, err := e.store.Objects(kind, store.Of{})
		if err != nil {
			e.t.Fatal(err)
		}
		n += len(list)
	}
	return n
}

// twice sends a command, then again, then after a restart. Each time the answer
// has to be the same and nothing may change.
func (e *env) twice(path string, body any, headers ...string) contracts.CommandAnswer {
	e.t.Helper()
	first := e.send("POST", path, body, headers...)
	answer := want[contracts.CommandAnswer](e.t, first, 200)
	events, objects := e.latest(), e.count()
	for i := range 2 {
		if i == 1 {
			e.restart()
		}
		again := e.send("POST", path, body, headers...)
		if again.status != 200 || !bytes.Equal(first.body, again.body) {
			e.t.Fatalf("sent again: %d\n%s\nfirst:\n%s", again.status, again.body, first.body)
		}
		if e.latest() != events || e.count() != objects {
			e.t.Fatalf("sent again changed something")
		}
	}
	return answer
}

func (e *env) idea(title string) contracts.Idea {
	e.t.Helper()
	return want[contracts.Idea](e.t, e.send("POST", "/ideas", contracts.IdeaNew{AppId: e.app.Id, Title: title}), 201)
}

func (e *env) ticket(ideaID string) contracts.Ticket {
	e.t.Helper()
	body := contracts.TicketNew{AppId: e.app.Id, Title: "A ticket", Kind: contracts.TicketKindFeature}
	if ideaID != "" {
		body.IdeaId = &ideaID
	}
	return want[contracts.Ticket](e.t, e.send("POST", "/tickets", body), 201)
}

func startCommand(kind contracts.ItemKind, itemID string) contracts.StartCommand {
	return contracts.StartCommand{CommandId: id(), ItemKind: kind, ItemId: itemID}
}

func (e *env) begin(kind contracts.ItemKind, itemID string) contracts.CommandAnswer {
	e.t.Helper()
	return want[contracts.CommandAnswer](e.t, e.send("POST", "/commands/start", startCommand(kind, itemID)), 200)
}

func (e *env) take(computer string, working ...string) contracts.JobDelivery {
	e.t.Helper()
	return want[contracts.JobDelivery](e.t, e.send("POST", "/jobs/take", takeCommand(computer, working...)), 200)
}

func takeCommand(computer string, working ...string) contracts.TakeJob {
	return contracts.TakeJob{Computer: computer, Versions: versions, Working: append([]string{}, working...)}
}

func handInCommand(d contracts.JobDelivery) contracts.HandInCommand {
	cmd := contracts.HandInCommand{
		CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Versions: versions,
		Checks: []contracts.CheckResult{}, Usage: []contracts.Usage{},
		Documents: []contracts.HandedDocument{{Type: contracts.DocumentTypeBrief, Content: "The brief", Facts: []contracts.Fact{}}},
		Handover:  contracts.Handover{Done: []string{}, Open: []string{}, Needs: []string{}},
	}
	if d.Job.RepositoryId != nil {
		commit := "def456"
		cmd.Commit = &commit
		tested(d, &cmd, contracts.CheckOutcomePassed)
	}
	return cmd
}

// tested adds what the runner saw when it ran the tests on the commit.
func tested(d contracts.JobDelivery, cmd *contracts.HandInCommand, outcome contracts.CheckOutcome) {
	if d.StageRun.Stage != contracts.StageKeyTests && d.StageRun.Stage != contracts.StageKeyBuild {
		return
	}
	run := contracts.TestRun{RepositoryId: *d.Job.RepositoryId, Commit: *cmd.Commit, Outcome: outcome, Known: []string{}, Unreliable: []string{}}
	if outcome == contracts.CheckOutcomeFailed {
		run.Failure = &contracts.Failure{Check: "Tests", Expected: "Every test passes.", Happened: "“pays in parts” failed", Log: "1 is not 2", Tried: []string{}}
	}
	cmd.TestRuns = &[]contracts.TestRun{run}
}

func (e *env) stageRuns(kind contracts.ItemKind, itemID string) []contracts.StageRun {
	e.t.Helper()
	return want[[]contracts.StageRun](e.t, e.send("GET", "/stage-runs?itemKind="+string(kind)+"&itemId="+itemID, nil), 200)
}
