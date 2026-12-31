package api

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"log"
	"os"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

type route struct{ method, path string }

// routes reads the paths and methods of the description of the API.
func routes(t *testing.T) []route {
	t.Helper()
	file, err := os.Open("../../../../packages/contracts/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	var found []route
	path := ""
	for lines := bufio.NewScanner(file); lines.Scan(); {
		line := lines.Text()
		switch {
		case strings.HasPrefix(line, `  "/`):
			path = strings.NewReplacer(`"`, "", ":", "", "{id}", "1", "{feature}", "ideas").Replace(strings.TrimSpace(line))
		case line == "components:":
			path = ""
		case path != "":
			for _, method := range []string{"get", "post", "patch", "put", "delete"} {
				if line == "    "+method+":" {
					found = append(found, route{strings.ToUpper(method), path})
				}
			}
		}
	}
	if len(found) < 30 {
		t.Fatalf("only %d routes found", len(found))
	}
	return found
}

func TestEveryRouteExists(t *testing.T) {
	e := newEnv(t)
	for _, r := range routes(t) {
		response := e.send(r.method, r.path, nil)
		var answer contracts.Error
		if response.status == 404 {
			answer = want[contracts.Error](t, response, 404)
		}
		if response.status == 405 || answer.Message == "There is nothing at this address." {
			t.Errorf("%s %s has no route", r.method, r.path)
		}
	}
}

func TestNothingWithoutASession(t *testing.T) {
	e := newEnv(t)
	gone := testkit.Person(t, e.store, "Gone", contracts.RoleAdmin)
	gone.Status = contracts.PersonStatusDeactivated
	testkit.Save(t, e.store, &gone)
	if err := setSession(e, "gone-session", gone.Id); err != nil {
		t.Fatal(err)
	}
	all := append(routes(t), route{"GET", "/"}, route{"GET", "/missing"}, route{"POST", "/health"}, route{"DELETE", "/ideas"})
	events := e.latest()
	for _, token := range []string{"", "wrong", "gone-session"} {
		e.token = token
		for _, r := range all {
			if r.path == "/health" && r.method == "GET" {
				continue
			}
			// Who signs in has no session yet.
			if strings.HasPrefix(r.path, "/sign-in") || r.path == "/open" {
				continue
			}
			// Nobody has a session on a server that is empty. A key of the move is asked for.
			if r.path == "/arrival" && r.method == "POST" {
				refused(t, e.send(r.method, r.path, contracts.ArrivalStart{Code: "wrong"}), 409, contracts.ErrorCodeCodeOver)
				continue
			}
			if strings.HasPrefix(r.path, "/arrival") {
				refused(t, e.send(r.method, r.path, "{}"), 409, contracts.ErrorCodeMoveOver)
				continue
			}
			// A frame cannot sign in. Its address is the secret, and this is a wrong one.
			if strings.HasPrefix(r.path, "/shown/") {
				refused(t, e.send(r.method, r.path, nil), 404, contracts.ErrorCodeNotFound)
				continue
			}
			refused(t, e.send(r.method, r.path, "{}"), 401, contracts.ErrorCodeNotSignedIn)
		}
		if got := want[contracts.Health](t, e.send("GET", "/health", nil), 200); got.Status != contracts.HealthStatusOk {
			t.Fatalf("health %+v", got)
		}
	}
	// The protocols of a WebSocket sign in for the live connection only.
	e.token = ""
	real, err := os.ReadFile(e.folder + "/session")
	if err != nil {
		t.Fatal(err)
	}
	refused(t, e.send("GET", "/ideas", nil, "Sec-WebSocket-Protocol", "asmodeus, bearer."+string(real)), 401, contracts.ErrorCodeNotSignedIn)
	refused(t, e.send("GET", "/live?session="+string(real), nil), 401, contracts.ErrorCodeNotSignedIn)
	if e.latest() != events {
		t.Fatal("a refused request changed something")
	}
}

func TestBodies(t *testing.T) {
	e := newEnv(t)
	app := e.app.Id
	for name, body := range map[string]string{
		"not JSON":      "title",
		"two values":    `{"appId":"` + app + `","title":"a"} {}`,
		"not an object": `[]`,
		"unknown field": `{"appId":"` + app + `","title":"a","state":"done"}`,
		"missing":       `{"appId":"` + app + `"}`,
		"null":          `{"appId":"` + app + `","title":null}`,
		"empty title":   `{"appId":"` + app + `","title":"  "}`,
		"unknown value": `{"appId":"` + app + `","title":"a","horizon":"never"}`,
		"too large":     `{"appId":"` + app + `","title":"` + strings.Repeat("a", bodyLimit) + `"}`,
	} {
		if r := e.send("POST", "/ideas", body); r.status != 400 {
			t.Errorf("%s: %d %s", name, r.status, r.body)
		}
	}
	refused(t, e.send("POST", "/ideas", `{"appId":"`+app+`","title":"a"}`, "Content-Type", "text/plain"), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("POST", "/ideas", `{"appId":"none","title":"a"}`), 404, contracts.ErrorCodeNotFound)
	refused(t, e.send("POST", "/commands/start", `{"commandId":"1","itemKind":"idea","itemId":"a"}`), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("POST", "/commands/start", `{"commandId":"`+id()+`","itemKind":"app","itemId":"a"}`), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("GET", "/events?after=-1", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("GET", "/documents?itemKind=idea", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("GET", "/decisions?itemKind=idea&itemId=none", nil), 404, contracts.ErrorCodeNotFound)
	refused(t, e.send("GET", "/tasks", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("GET", "/ideas/none", nil), 404, contracts.ErrorCodeNotFound)
	if r := e.send("GET", "/ideas", nil); r.status != 200 || string(r.body) != "[]" {
		t.Errorf("%d %s", r.status, r.body)
	}
}

// setSession gives a person a session that lasts, whatever a test does with the clock.
func setSession(e *env, token, personID string) error {
	return e.store.Step(context.Background(), func(tx store.Tx) error {
		return tx.KeepSession(store.Session{ID: token, PersonID: personID, TokenHash: work.Hash(token), Computer: "MacBook", UsedAt: e.service.Now().AddDate(10, 0, 0)})
	})
}

type brokenStore struct{ store.Store }

func (brokenStore) Latest() (int64, error) { return 0, errors.New("disk /secret/place is full") }

func TestAnInternalErrorSaysNothing(t *testing.T) {
	e := newEnv(t)
	var logged bytes.Buffer
	log.SetOutput(&logged)
	defer log.SetOutput(os.Stderr)
	e.service.Store = brokenStore{e.store}
	r := e.send("GET", "/events", nil)
	refused(t, r, 500, contracts.ErrorCodeInternal)
	if strings.Contains(string(r.body), "secret") || !strings.Contains(logged.String(), "is full") || strings.Contains(logged.String(), e.token) {
		t.Fatalf("answer %s, log %s", r.body, logged.String())
	}
}
