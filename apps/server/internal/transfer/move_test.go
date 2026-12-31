package transfer_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/api"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/gateway"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/transfer"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const secret = "c0ffeec0ffeec0ffeec0ffeec0ffeec0ffee"

// server is one of the two servers, with a door in front that stays when it
// starts anew, and that can lose a question or an answer.
type server struct {
	t       *testing.T
	folder  string
	team    bool
	ways    identity.Settings
	door    *httptest.Server
	emails  chan string
	offset  atomic.Int64
	session string

	mu      sync.RWMutex
	open    http.Handler
	stop    func()
	held    *store.Held
	service *work.Service
	moves   *transfer.Transfer
	cut     func(r *http.Request) how
	went    []string
	movedTo string
}

// how is what happens to a request at the door.
type how int

const (
	passes how = iota
	// lost never reaches the server, unanswered did and nobody hears of it.
	lost
	unanswered
)

func (s *server) now() time.Time { return time.Now().Add(time.Duration(s.offset.Load())) }

func newServer(t *testing.T, team bool) *server {
	t.Helper()
	s := &server{t: t, folder: t.TempDir(), team: team, emails: make(chan string, 20)}
	s.door = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.RLock()
		to, cut := s.open, passes
		if s.cut != nil {
			cut = s.cut(r)
		}
		s.mu.RUnlock()
		if to == nil || cut == lost {
			panic(http.ErrAbortHandler)
		}
		if cut == unanswered {
			to.ServeHTTP(httptest.NewRecorder(), r)
			panic(http.ErrAbortHandler)
		}
		to.ServeHTTP(w, r)
	}))
	s.door.Config.ErrorLog = nil
	s.ways = identity.Settings{Address: s.door.URL, Mail: &identity.Mail{Server: "mail:25", From: "a@example.com"}}
	s.start()
	t.Cleanup(func() { s.end(); s.door.Close() })
	return s
}

func (s *server) must(err error) {
	s.t.Helper()
	if err != nil {
		s.t.Fatal(err)
	}
}

func (s *server) start() {
	s.t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	back, err := transfer.ComeBack(s.folder)
	s.must(err)
	database, err := store.Open(s.folder)
	s.must(err)
	held := store.Hold(database)
	service, err := work.New(held)
	s.must(err)
	service.Now = s.now
	s.must(service.KeepFiles(filepath.Join(s.folder, "files")))
	signIn := identity.New(service, nil)
	if s.team {
		signIn = identity.ForTests(service, s.ways, "", func(_, _, text string) error { s.emails <- text; return nil })
	}
	begin := func(ctx context.Context) error { return service.SetUp(ctx, s.folder, secret) }
	moves, err := transfer.New(ctx, transfer.Options{Data: s.folder, Store: held, Work: service, Team: s.team,
		Ways: signIn.Ways, Begin: begin, Moved: func(address, session string) { s.movedTo = address + " " + session }})
	s.must(err)
	moves.Quick(s.now)
	if s.team {
		s.must(service.EndLocal(ctx))
	} else {
		if back != nil {
			service.ThisIs(back.OwnerID)
		}
		s.must(begin(ctx))
		s.session = secret
	}
	if back != nil {
		s.must(service.LivesOn(ctx, back.OwnerID, contracts.OrganisationStorageLocal, back.Paused))
		s.must(transfer.CameBack(s.folder))
	}
	s.must(moves.Start(ctx))
	handler := api.New(service, "")
	handler.SignInWith(signIn)
	handler.MoveWith(moves)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.open, s.held, s.service, s.moves = handler, held, service, moves
	s.stop = func() {
		cancel()
		handler.Close()
		// What still asks the other side ends with a database that is closed.
		_ = database.Close()
	}
}

// end is a crash: nothing is said to the other side.
func (s *server) end() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.open != nil {
		s.stop()
		s.open = nil
	}
}

func (s *server) again() { s.t.Helper(); s.end(); s.start() }

func (s *server) cutting(do func(r *http.Request) how) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cut = do
}

// at cuts every request to an address.
func at(method, path string, do how) func(*http.Request) how {
	return func(r *http.Request) how {
		if r.Method == method && strings.HasPrefix(r.URL.Path, path) {
			return do
		}
		return passes
	}
}

type answer struct {
	status int
	body   []byte
}

func (s *server) ask(session, method, path string, body any) answer {
	s.t.Helper()
	return ask(s.t, s.door.URL, session, method, path, body)
}

func ask(t *testing.T, url, session, method, path string, body any) answer {
	t.Helper()
	var from io.Reader
	kind := "application/json"
	if raw, ok := body.([]byte); ok {
		from, kind = bytes.NewReader(raw), "application/octet-stream"
	} else if body != nil {
		content, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		from = bytes.NewReader(content)
	}
	request, err := http.NewRequest(method, url+path, from)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Authorization", "Bearer "+session)
	request.Header.Set("Content-Type", kind)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return answer{}
	}
	defer response.Body.Close()
	content, _ := io.ReadAll(response.Body)
	return answer{response.StatusCode, content}
}

func (s *server) send(method, path string, body any) answer {
	s.t.Helper()
	return s.ask(s.session, method, path, body)
}

func want[T any](t *testing.T, a answer, status int) (value T) {
	t.Helper()
	if a.status != status {
		t.Fatalf("status %d, want %d: %s", a.status, status, a.body)
	}
	if len(a.body) > 0 {
		if err := json.Unmarshal(a.body, &value); err != nil {
			t.Fatalf("%v: %s", err, a.body)
		}
	}
	return value
}

func refused(t *testing.T, a answer, code contracts.ErrorCode, says string) {
	t.Helper()
	var no contracts.Error
	if json.Unmarshal(a.body, &no) != nil || a.status < 400 || no.Code != code || !strings.Contains(no.Message, says) {
		t.Fatalf("%d %s, want %s: %s", a.status, a.body, code, says)
	}
}

const mail = "ada@example.com"

// local is a computer with some work on it.
func local(t *testing.T) *server {
	t.Helper()
	s := newServer(t, false)
	org := contracts.Organisation{Name: "Acme", ShortName: "Acme", TimeZone: "Europe/Berlin", Storage: contracts.OrganisationStorageLocal}
	testkit.Save(t, s.held, &org)
	app, _ := testkit.App(t, s.held, "PAY", "production")
	idea := want[contracts.Idea](t, s.send("POST", "/ideas", contracts.IdeaNew{AppId: app.Id, Title: "Pay later"}), 201)
	testkit.Document(t, s.held, contracts.ItemKindIdea, idea.Id, "# Pay later\n\nText")
	testkit.Person(t, s.held, "Former colleague", "qa")
	attached := s.send("POST", "/attachments?itemKind=idea&itemId="+idea.Id+"&name=notes.txt&forAgent=true", []byte("some notes"))
	if attached.status != 201 {
		t.Fatalf("%d %s", attached.status, attached.body)
	}
	return s
}

func sums(t *testing.T, s store.Store) store.Sums {
	t.Helper()
	found, err := store.SumsOf(t.Context(), s)
	if err != nil {
		t.Fatal(err)
	}
	return found
}

func (s *server) empty() bool {
	s.t.Helper()
	empty, err := s.held.Empty()
	s.must(err)
	left, err := os.ReadDir(filepath.Join(s.folder, "files"))
	s.must(err)
	return empty && len(left) == 0
}

func (s *server) code() string {
	s.t.Helper()
	code, err := transfer.SetupCode(s.folder, s.held, false, s.now())
	s.must(err)
	return code
}

func (s *server) move() contracts.Move {
	s.t.Helper()
	return want[contracts.Move](s.t, s.send("GET", "/move", nil), 200)
}

// reaches waits for a step.
func (s *server) reaches(step contracts.MoveStep) contracts.Move {
	s.t.Helper()
	var now contracts.Move
	eventually(s.t, func() bool { now = s.move(); return now.Step == step }, func() string { return string(now.Step) + ", want " + string(step) + ": " + textOf(now.Problem) })
	return now
}

func textOf(text *string) string {
	if text == nil {
		return ""
	}
	return *text
}

func eventually(t *testing.T, good func() bool, says func() string) {
	t.Helper()
	for until := time.Now().Add(10 * time.Second); !good(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(until) {
			t.Fatal(says())
		}
	}
}

func (s *server) begin(to *server, code string) answer {
	s.t.Helper()
	return s.send("POST", "/move", contracts.MoveStart{Address: to.door.URL, Code: code, Email: mail})
}

var linkIn = regexp.MustCompile(`/sign-in/link\?link=([\w.%-]+)`)

// signIn proves that the Owner can sign in on the team server.
func (s *server) signIn(to *server) {
	s.t.Helper()
	want[contracts.MovePage](s.t, s.send("POST", "/move/sign-in", contracts.MoveSignIn{Way: contracts.SignInWayEmail}), 200)
	select {
	case text := <-to.emails:
		link := linkIn.FindStringSubmatch(text)
		if link == nil {
			s.t.Fatal(text)
		}
		if now := want[contracts.Move](s.t, s.send("POST", "/move/sign-in/finish", contracts.MoveLink{Link: link[1]}), 200); now.Step != contracts.MoveStepReady {
			s.t.Fatalf("%+v", now)
		}
	case <-time.After(5 * time.Second):
		s.t.Fatal("no email")
	}
}

func (s *server) finish() contracts.Move {
	s.t.Helper()
	return want[contracts.Move](s.t, s.send("POST", "/move/finish", nil), 200)
}

func (s *server) name() string {
	s.t.Helper()
	all := testkit.List[contracts.Organisation](s.t, s.held)
	if len(all) != 1 {
		return ""
	}
	return all[0].Name
}

// writes says whether something can be changed here.
func (s *server) writes() bool {
	s.t.Helper()
	apps := testkit.List[contracts.App](s.t, s.held)
	if len(apps) == 0 {
		return false
	}
	return s.send("POST", "/ideas", contracts.IdeaNew{AppId: apps[0].Id, Title: "One more"}).status == 201
}

func (s *server) paused() bool {
	s.t.Helper()
	paused, err := s.service.AllPaused()
	s.must(err)
	return paused
}

func TestAMoveToATeamServer(t *testing.T) {
	from, to := local(t), newServer(t, true)
	code := to.code()
	if code2 := to.code(); code2 == code || len(code) < 50 {
		t.Fatalf("%q %q", code, code2)
	} else {
		// The one before is over with it.
		refused(t, from.begin(to, code), contracts.ErrorCodeCodeOver, "does not work")
		code = code2
	}
	kept, err := os.ReadFile(filepath.Join(to.folder, "setup-code.json"))
	if err != nil || bytes.Contains(kept, []byte(code)) || bytes.Contains(kept, []byte(strings.ReplaceAll(code, "-", ""))) {
		t.Fatalf("the code itself is kept: %s %v", kept, err)
	}
	if about, err := os.Stat(filepath.Join(to.folder, "setup-code.json")); err != nil || about.Mode().Perm() != 0o600 {
		t.Fatal("others can read it")
	}

	// Copied with other letters and blanks, it is the same one.
	want[contracts.Move](t, from.begin(to, " "+strings.ToLower(code)+"\n"), 200)
	from.reaches(contracts.MoveStepSignIn)
	if from.writes() || !from.paused() {
		t.Fatal("something can change while it moves")
	}
	here := sums(t, from.held)
	if there := sums(t, to.held); !there.Equal(here) {
		t.Fatalf("%v\n%v", there, here)
	}
	refused(t, from.send("POST", "/move/finish", nil), contracts.ErrorCodeWrongStep, "not at this point")
	from.signIn(to)
	if now := from.finish(); now.Step != contracts.MoveStepMoved || *now.Address != to.door.URL || now.OldData == nil || now.OldData.Folder != from.folder || len(now.OldData.Names) != 2 {
		t.Fatalf("%+v", now)
	}

	// The team server is in use, and this computer only shows what was.
	to.session = strings.TrimPrefix(from.movedTo, to.door.URL+" ")
	if to.session == "" || to.name() != "Acme" || !to.writes() || to.paused() || from.writes() || from.name() != "Acme" {
		t.Fatalf("%q %q %v", from.movedTo, to.name(), to.paused())
	}
	me := want[contracts.Me](t, from.send("GET", "/me", nil), 200)
	if me.Organisation == nil || me.Organisation.MovedTo == nil || *me.Organisation.MovedTo != to.door.URL {
		t.Fatalf("%+v", me.Organisation)
	}
	refused(t, from.send("POST", "/commands/pause-all", contracts.PauseAllCommand{CommandId: "00000000-0000-4000-8000-000000000001"}), contracts.ErrorCodeMoved, "only be read")
	if general := want[contracts.General](t, to.send("GET", "/organisation", nil), 200); string(general.Storage) != string(contracts.OrganisationStorageTeamServer) {
		t.Fatalf("%+v", general)
	}
	files := testkit.List[contracts.Attachment](t, to.held)
	if got := to.send("GET", "/attachments/"+files[0].Id+"/file", nil); string(got.body) != "some notes" {
		t.Fatalf("%d %s", got.status, got.body)
	}
	from.again()
	if from.writes() || from.move().Step != contracts.MoveStepMoved {
		t.Fatal("after a new start it can be changed")
	}

	// The code is used, and the old data can go.
	refused(t, to.ask("", "POST", "/arrival", contracts.ArrivalStart{Code: code}), contracts.ErrorCodeCodeOver, "")
	if now := want[contracts.Move](t, from.send("DELETE", "/move/old-data", nil), 200); now.Step != contracts.MoveStepNone {
		t.Fatalf("%+v", now)
	}
	if from.name() != "" || len(testkit.List[contracts.Person](t, from.held)) != 1 {
		t.Fatal("the old data is still there")
	}
}

func TestCodesOfAServer(t *testing.T) {
	from, to := local(t), newServer(t, true)
	try := func(code string) answer { return from.begin(to, code) }
	refused(t, try("anything"), contracts.ErrorCodeCodeOver, "does not work")
	code := to.code()
	for range 4 {
		refused(t, try("ABCDE"), contracts.ErrorCodeCodeOver, "does not work")
	}
	// The fifth wrong try ends it, also for who knows it.
	refused(t, try("ABCDE"), contracts.ErrorCodeCodeOver, "does not work")
	refused(t, try(code), contracts.ErrorCodeCodeOver, "does not work")

	code = to.code()
	to.offset.Store(int64(24 * time.Hour))
	refused(t, try(code), contracts.ErrorCodeCodeOver, "does not work")
	to.offset.Store(0)
	if !to.empty() || !from.writes() || from.paused() {
		t.Fatal("a wrong code changed something")
	}
	// A server that is no team server takes nobody in.
	other := newServer(t, false)
	refused(t, from.begin(other, code), contracts.ErrorCodeCodeOver, "does not work")

	// Where an organisation is, no code is made, and an early one does not help.
	early := to.code()
	org := contracts.Organisation{Name: "Other", ShortName: "Other", TimeZone: "UTC"}
	testkit.Save(t, to.held, &org)
	refused(t, try(early), contracts.ErrorCodeWrongStep, "already")
	if _, err := transfer.SetupCode(to.folder, to.held, true, to.now()); err == nil {
		t.Fatal("a code for a server that is in use")
	}
}

func TestOnlyHttpsLeavesThisComputer(t *testing.T) {
	from := local(t)
	for _, address := range []string{"http://team.example.com", "team.example.com", "ftp://team.example.com", "https://me:pw@team.example.com", "http://127.0.0.1.example.com", ""} {
		got := from.send("POST", "/move", contracts.MoveStart{Address: address, Code: "ABCDE", Email: mail})
		refused(t, got, contracts.ErrorCodeInvalid, "")
	}
	// Nobody is led on to somewhere else.
	var asked atomic.Int32
	elsewhere := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { asked.Add(1) }))
	defer elsewhere.Close()
	leads := httptest.NewServer(http.RedirectHandler(elsewhere.URL, http.StatusTemporaryRedirect))
	defer leads.Close()
	refused(t, from.send("POST", "/move", contracts.MoveStart{Address: leads.URL, Code: "ABCDE", Email: mail}), contracts.ErrorCodeWrongStep, "does not answer")
	if asked.Load() != 0 {
		t.Fatal("the code went somewhere else")
	}
	if from.move().Step != contracts.MoveStepNone || !from.writes() {
		t.Fatal("it moves")
	}
}

// oneInUse is what holds whatever breaks off: one side has everything and can be
// changed, the other one cannot.
func oneInUse(t *testing.T, from, to *server, moved bool, before store.Sums) {
	t.Helper()
	eventually(t, func() bool {
		if moved {
			return from.move().Step == contracts.MoveStepMoved && !from.writes()
		}
		return from.writes() && !from.paused() && to.empty() && to.held.Stopped() == nil
	}, func() string {
		return "not one side in use, step " + string(from.move().Step) + ": " + textOf(from.move().Problem)
	})
	if moved {
		if from.move().Step != contracts.MoveStepMoved || to.name() != "Acme" || to.held.Stopped() != nil {
			t.Fatalf("%+v", from.move())
		}
		return
	}
	if from.move().Step != contracts.MoveStepNone || from.name() != "Acme" || to.held.Stopped() != nil {
		t.Fatalf("%+v", from.move())
	}
	if now := sums(t, from.held); now["objects"].Count < before["objects"].Count {
		t.Fatal("something is missing")
	}
}

func TestAMoveThatIsCutOff(t *testing.T) {
	// Each case breaks one step. Then the whole move works with the same code.
	for _, one := range []struct {
		name  string
		moved bool
		do    func(t *testing.T, from, to *server, code string)
	}{
		{"a file does not arrive", false, func(t *testing.T, from, to *server, code string) {
			to.cutting(at("PUT", "/arrival/files/", lost))
			want[contracts.Move](t, from.begin(to, code), 200)
		}},
		{"the entries do not arrive", false, func(t *testing.T, from, to *server, code string) {
			to.cutting(at("PUT", "/arrival/records", lost))
			want[contracts.Move](t, from.begin(to, code), 200)
		}},
		{"the answer to the entries is lost", false, func(t *testing.T, from, to *server, code string) {
			to.cutting(at("PUT", "/arrival/records", unanswered))
			want[contracts.Move](t, from.begin(to, code), 200)
		}},
		{"the entries stop in the middle", false, func(t *testing.T, from, to *server, code string) {
			to.cutting(func(r *http.Request) how {
				if r.URL.Path == "/arrival/records" {
					r.Body = io.NopCloser(io.LimitReader(r.Body, 900))
				}
				return passes
			})
			want[contracts.Move](t, from.begin(to, code), 200)
		}},
		{"an entry is changed on the way", false, func(t *testing.T, from, to *server, code string) {
			to.cutting(func(r *http.Request) how {
				if r.URL.Path == "/arrival/records" {
					all, _ := io.ReadAll(r.Body)
					r.Body = io.NopCloser(bytes.NewReader(bytes.ReplaceAll(all, []byte("Pay later"), []byte("Pay never"))))
				}
				return passes
			})
			want[contracts.Move](t, from.begin(to, code), 200)
		}},
		{"a file is changed on the way", false, func(t *testing.T, from, to *server, code string) {
			to.cutting(func(r *http.Request) how {
				if strings.HasPrefix(r.URL.Path, "/arrival/files/") {
					r.Body = io.NopCloser(strings.NewReader("other notes"))
					r.ContentLength = -1
				}
				return passes
			})
			want[contracts.Move](t, from.begin(to, code), 200)
		}},
		{"the person breaks off", false, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			want[contracts.Move](t, from.send("DELETE", "/move", nil), 200)
		}},
		{"this computer stops after the copy", false, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			from.again()
		}},
		{"the team server stops after the copy", false, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			to.again()
		}},
		{"this computer never comes back", false, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			to.cutting(at("DELETE", "/arrival", lost))
			from.again()
			to.must(to.moves.EndOld(t.Context()))
			if to.empty() {
				t.Fatal("it gave up too early")
			}
			to.offset.Store(int64(16 * time.Minute))
			to.must(to.moves.EndOld(t.Context()))
			to.offset.Store(0)
		}},
		{"the question for the switch is lost", false, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			from.signIn(to)
			to.cutting(at("POST", "/arrival/finish", lost))
			if now := from.finish(); now.Step != contracts.MoveStepFinishing || now.Problem == nil {
				t.Fatalf("%+v", now)
			}
			if from.writes() || to.writes() {
				t.Fatal("nobody knows who has the data, and it can be changed")
			}
			want[contracts.Move](t, from.send("DELETE", "/move", nil), 200)
		}},
		{"the question comes late", true, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			from.signIn(to)
			to.cutting(at("POST", "/arrival/finish", lost))
			from.finish()
			to.cutting(nil)
		}},
		{"the answer to the switch is lost", true, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			from.signIn(to)
			to.cutting(at("POST", "/arrival/finish", unanswered))
			if now := from.finish(); now.Step != contracts.MoveStepFinishing || from.writes() {
				t.Fatalf("%+v", now)
			}
			// Too late to break it off: the team server has it.
			if now := want[contracts.Move](t, from.send("DELETE", "/move", nil), 200); now.Step != contracts.MoveStepMoved {
				t.Fatalf("%+v", now)
			}
		}},
		{"this computer stops while it asks, before the switch", false, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			from.signIn(to)
			to.cutting(at("POST", "/arrival/finish", lost))
			from.finish()
			from.end()
			to.cutting(nil)
			from.start()
		}},
		{"this computer stops while it asks, after the switch", true, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			from.signIn(to)
			to.cutting(func(*http.Request) how { return unanswered })
			from.finish()
			from.end()
			from.start()
			if from.writes() {
				t.Fatal("it can be changed before the answer")
			}
			to.cutting(nil)
		}},
		{"the team server stops right after the switch", true, func(t *testing.T, from, to *server, code string) {
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			from.signIn(to)
			to.cutting(at("POST", "/arrival/finish", unanswered))
			from.finish()
			to.again()
			to.cutting(nil)
		}},
	} {
		t.Run(one.name, func(t *testing.T) {
			t.Parallel()
			from, to := local(t), newServer(t, true)
			before, code := sums(t, from.held), to.code()
			one.do(t, from, to, code)
			oneInUse(t, from, to, one.moved, before)
			if one.moved {
				return
			}
			// The code still works, because nothing has moved.
			to.cutting(nil)
			want[contracts.Move](t, from.begin(to, code), 200)
			from.reaches(contracts.MoveStepSignIn)
			from.signIn(to)
			from.finish()
			oneInUse(t, from, to, true, before)
		})
	}
}

func TestTwoWhoMoveAtTheSameTime(t *testing.T) {
	first, second, to := local(t), local(t), newServer(t, true)
	code := to.code()
	want[contracts.Move](t, first.begin(to, code), 200)
	refused(t, second.begin(to, code), contracts.ErrorCodeWrongStep, "right now")
	first.reaches(contracts.MoveStepSignIn)
	refused(t, second.begin(to, code), contracts.ErrorCodeWrongStep, "right now")
	if !second.writes() || second.paused() || second.move().Step != contracts.MoveStepNone {
		t.Fatal("the second one was changed")
	}
	// Nobody else can use, break off or finish what goes on.
	refused(t, to.ask("", "POST", "/sign-in", contracts.SignInStart{Way: contracts.SignInWayEmail, Email: new(mail), Computer: "Mac"}), contracts.ErrorCodeMoved, "moving in")
	refused(t, to.ask(secret, "GET", "/me", nil), contracts.ErrorCodeMoved, "moving in")
	for _, path := range []string{"DELETE /arrival", "GET /arrival", "POST /arrival/finish", "PUT /arrival/records"} {
		method, path, _ := strings.Cut(path, " ")
		refused(t, to.ask("", method, path, nil), contracts.ErrorCodeMoveOver, "")
	}
	first.signIn(to)
	first.finish()
	refused(t, second.begin(to, code), contracts.ErrorCodeCodeOver, "")

	// Both at once: one of them gets in.
	to = newServer(t, true)
	code = to.code()
	first = local(t)
	got := make(chan answer, 2)
	for _, s := range []*server{first, second} {
		go func() { got <- s.begin(to, code) }()
	}
	if a, b := <-got, <-got; (a.status == 200) == (b.status == 200) {
		t.Fatalf("%s\n%s", a.body, b.body)
	}
}

func TestWithoutAWayToSignInNothingIsSwitched(t *testing.T) {
	from, to := local(t), newServer(t, true)
	to.ways.Mail = nil
	to.again()
	refused(t, from.begin(to, to.code()), contracts.ErrorCodeWrongStep, "sign in")
	if !from.writes() || !to.empty() {
		t.Fatal("something moved")
	}

	// With the wrong person or a wrong link it does not go on either.
	to.ways.Mail = &identity.Mail{Server: "mail:25", From: "a@example.com"}
	to.again()
	want[contracts.Move](t, from.begin(to, to.code()), 200)
	from.reaches(contracts.MoveStepSignIn)
	refused(t, from.send("POST", "/move/sign-in/finish", contracts.MoveLink{Link: "none"}), contracts.ErrorCodeWrongStep, "")
	want[contracts.MovePage](t, from.send("POST", "/move/sign-in", contracts.MoveSignIn{Way: contracts.SignInWayEmail}), 200)
	<-to.emails
	refused(t, from.send("POST", "/move/sign-in/finish", contracts.MoveLink{Link: "wrong"}), contracts.ErrorCodeWrongStep, "")
	refused(t, from.send("POST", "/move/finish", nil), contracts.ErrorCodeWrongStep, "")
	if from.move().Step != contracts.MoveStepSignIn {
		t.Fatal("it went on")
	}
}

func TestTheServerLetsAnOwnerIn(t *testing.T) {
	from, to := local(t), newServer(t, true)
	want[contracts.Move](t, from.begin(to, to.code()), 200)
	from.reaches(contracts.MoveStepSignIn)
	from.signIn(to)
	from.finish()
	for _, address := range []string{"nobody@example.com", ""} {
		if _, err := transfer.OwnerCode(to.folder, to.held, address, to.now()); err == nil {
			t.Fatal("a code for somebody who is no Owner")
		}
	}
	try := func(code string) answer {
		return to.ask("", "POST", "/sign-in/code", contracts.SignInCode{Code: code, Computer: "New Mac"})
	}
	code, err := transfer.OwnerCode(to.folder, to.held, mail, to.now())
	to.must(err)
	refused(t, try("wrong"), contracts.ErrorCodeCodeOver, "")
	signedIn := want[contracts.SignedIn](t, try(code), 200)
	refused(t, try(code), contracts.ErrorCodeCodeOver, "")
	to.session = *signedIn.Session
	if !to.writes() {
		t.Fatal("the Owner is not in")
	}
	activity := to.send("GET", "/activity", nil)
	if activity.status != 200 || !bytes.Contains(activity.body, []byte("sign_in_code")) || !bytes.Contains(activity.body, []byte("New Mac")) {
		t.Fatalf("%d %s", activity.status, activity.body)
	}
	// Somebody who is no Owner any more has nothing from an old code.
	code, err = transfer.OwnerCode(to.folder, to.held, mail, to.now())
	to.must(err)
	owner := testkit.Get[contracts.Person](t, to.held, signedInAs(t, to))
	owner.Roles = []contracts.Role{contracts.RoleDeveloper}
	testkit.Save(t, to.held, &owner)
	refused(t, try(code), contracts.ErrorCodeNotAllowed, "")
}

func signedInAs(t *testing.T, s *server) string {
	t.Helper()
	return want[contracts.Me](t, s.send("GET", "/me", nil), 200).Person.Id
}

// home is a computer whose app uses a team server: a gateway stands on it.
func (s *server) home(to *server, session string) (*httptest.Server, func()) {
	s.t.Helper()
	own := filepath.Join(s.folder, "team")
	s.must(transfer.TakeRunner(s.folder, own, to.door.URL))
	handler, err := gateway.New(to.door.URL, secret, "", session, func(string) {})
	s.must(err)
	ctx, cancel := context.WithCancel(context.Background())
	back := &transfer.Back{Home: s.folder, Own: own, Address: to.door.URL, Session: handler.Session}
	back.Resume(ctx)
	handler.MoveWith(back)
	gate := httptest.NewServer(handler)
	return gate, func() { cancel(); gate.Close() }
}

func moveAt(t *testing.T, url string) contracts.Move {
	t.Helper()
	return want[contracts.Move](t, ask(t, url, secret, "GET", "/move", nil), 200)
}

func moveReaches(t *testing.T, url string, step contracts.MoveStep) contracts.Move {
	t.Helper()
	var now contracts.Move
	eventually(t, func() bool { now = moveAt(t, url); return now.Step == step }, func() string { return string(now.Step) + ": " + textOf(now.Problem) })
	return now
}

func TestThereAndBack(t *testing.T) {
	from, to := local(t), newServer(t, true)
	saved := filepath.Join(from.folder, "runner", "saved.txt")
	from.must(os.MkdirAll(filepath.Dir(saved), 0o700))
	from.must(os.WriteFile(saved, []byte("work of an agent"), 0o600))
	want[contracts.Move](t, from.begin(to, to.code()), 200)
	from.reaches(contracts.MoveStepSignIn)
	from.signIn(to)
	from.finish()
	session := strings.TrimPrefix(from.movedTo, to.door.URL+" ")
	from.end()

	gate, closeGate := from.home(to, session)
	if _, err := os.Stat(filepath.Join(from.folder, "team", "runner", "saved.txt")); err != nil {
		t.Fatal("the saved work of the agents did not come along")
	}
	// The page shows the old data also now.
	if now := moveAt(t, gate.URL); now.Step != contracts.MoveStepNone || now.OldData == nil || now.OldData.Folder != from.folder {
		t.Fatalf("%+v", now)
	}
	refused(t, ask(t, gate.URL, "stranger", "POST", "/move/back", nil), contracts.ErrorCodeNotSignedIn, "")
	to.session = session
	if !to.writes() {
		t.Fatal("the team cannot work")
	}
	colleague := testkit.Person(t, to.held, "Kim", contracts.RoleDeveloper)

	// Cut off, the team goes on.
	for _, path := range []string{"/departure/files/", "/departure/records"} {
		to.cutting(at("GET", path, lost))
		want[contracts.Move](t, ask(t, gate.URL, secret, "POST", "/move/back", nil), 200)
		eventually(t, func() bool {
			now := moveAt(t, gate.URL)
			return now.Step == contracts.MoveStepNone && now.Problem != nil
		}, func() string { return "it goes on" })
		to.cutting(nil)
		eventually(t, func() bool { return to.writes() && !to.paused() }, func() string { return "the team server stays closed" })
	}
	// The computer stops while it asks, and hears the answer after a new start.
	to.cutting(at("POST", "/departure/finish", unanswered))
	want[contracts.Move](t, ask(t, gate.URL, secret, "POST", "/move/back", nil), 200)
	moveReaches(t, gate.URL, contracts.MoveStepFinishing)
	refused(t, ask(t, gate.URL, secret, "DELETE", "/move", nil), contracts.ErrorCodeWrongStep, "Wait")
	eventually(t, func() bool { return to.held.Stopped() != nil && !to.writes() }, func() string { return "both can be changed" })
	closeGate()
	to.cutting(nil)
	gate, closeGate = from.home(to, session)
	moveReaches(t, gate.URL, contracts.MoveStepMoved)
	closeGate()
	there := sums(t, to.held)

	from.start()
	if from.name() != "Acme" || !from.writes() || from.paused() || from.move().Step != contracts.MoveStepNone {
		t.Fatalf("%+v", from.move())
	}
	if now := sums(t, from.held); now["objects"].Count < there["objects"].Count {
		t.Fatalf("%v\n%v", now, there)
	}
	if got := testkit.Get[contracts.Person](t, from.held, colleague.Id); got.Status != contracts.PersonStatusDeactivated {
		t.Fatal("somebody else is still active on one computer")
	}
	if _, err := os.Stat(saved); err != nil {
		t.Fatal("the saved work of the agents did not come back")
	}
	to.again()
	if to.writes() {
		t.Fatal("two copies in use")
	}
	// The next move there needs a code that says what it replaces.
	if _, err := transfer.SetupCode(to.folder, to.held, false, to.now()); err == nil {
		t.Fatal("the old copy would be deleted without a word")
	}
	code, err := transfer.SetupCode(to.folder, to.held, true, to.now())
	to.must(err)
	want[contracts.Move](t, from.begin(to, code), 200)
	from.reaches(contracts.MoveStepSignIn)
	from.signIn(to)
	if now := from.finish(); now.Step != contracts.MoveStepMoved || to.held.Stopped() != nil {
		t.Fatalf("%+v", now)
	}
}

func TestOnlyAnOwnerMoves(t *testing.T) {
	from, to := local(t), newServer(t, true)
	code := to.code()
	me := testkit.Get[contracts.Person](t, from.held, signedInAs(t, from))
	me.Roles = []contracts.Role{contracts.RoleAdmin}
	testkit.Save(t, from.held, &me)
	refused(t, from.begin(to, code), contracts.ErrorCodeNotAllowed, "Owner")
	for _, path := range []string{"DELETE /move", "POST /move/finish", "DELETE /move/old-data", "POST /departure", "POST /departure/finish", "GET /departure/records", "GET /departure/files/1", "DELETE /departure"} {
		method, path, _ := strings.Cut(path, " ")
		refused(t, from.send(method, path, nil), contracts.ErrorCodeNotAllowed, "Owner")
	}
}
