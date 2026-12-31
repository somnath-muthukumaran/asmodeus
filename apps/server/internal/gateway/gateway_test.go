package gateway

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/coder/websocket"
)

const (
	secret  = "the-secret-of-this-start-of-the-app"
	session = "the-session-on-the-team-server"
	origin  = "tauri://localhost"
)

type team struct {
	*httptest.Server
	got  []http.Header
	kept []string
	body string
}

// newTeam makes a team server that answers with who asks, and a gateway to it.
func newTeam(t *testing.T, before string) (*team, *httptest.Server) {
	t.Helper()
	e := &team{}
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		e.got = append(e.got, r.Header.Clone())
		body, _ := io.ReadAll(r.Body)
		e.body = string(body)
		w.Header().Set("Set-Cookie", "a=b")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		_, _ = io.WriteString(w, r.Method+" "+r.URL.String()+" "+r.Header.Get("Authorization"))
	})
	mux.HandleFunc("POST /sign-in/finish", func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		_, _ = w.Write(body)
	})
	mux.HandleFunc("POST /invitations/{id}", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	mux.HandleFunc("GET /live", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+session || r.Header.Get("Origin") != "" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: []string{"asmodeus"}})
		if err != nil {
			return
		}
		_ = conn.Write(r.Context(), websocket.MessageText, []byte("news"))
		_ = conn.Close(websocket.StatusNormalClosure, "")
	})
	e.Server = httptest.NewServer(mux)
	t.Cleanup(e.Close)
	g, err := New(e.URL, secret, origin, before, func(s string) { e.kept = append(e.kept, s) })
	if err != nil {
		t.Fatal(err)
	}
	here := httptest.NewServer(g)
	t.Cleanup(here.Close)
	return e, here
}

func ask(t *testing.T, method, url, said, body string) (*http.Response, string) {
	t.Helper()
	r, err := http.NewRequestWithContext(t.Context(), method, url, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	r.Header.Set("Origin", origin)
	r.Header.Set("Cookie", "c=d")
	if said != "" {
		r.Header.Set("Authorization", "Bearer "+said)
	}
	answer, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = answer.Body.Close() }()
	text, err := io.ReadAll(answer.Body)
	if err != nil {
		t.Fatal(err)
	}
	return answer, string(text)
}

func TestOnlyTheAppSpeaksWithTheSession(t *testing.T) {
	e, here := newTeam(t, session)
	answer, text := ask(t, "GET", here.URL+"/tickets?a=b", secret, "")
	if text != "GET /tickets?a=b Bearer "+session {
		t.Fatal(text)
	}
	if answer.Header.Get("Set-Cookie") != "" || !slices.Equal(answer.Header.Values("Access-Control-Allow-Origin"), []string{origin}) {
		t.Errorf("%v", answer.Header)
	}
	for _, said := range []string{"", "wrong", session, secret + "x"} {
		if _, text := ask(t, "GET", here.URL+"/tickets", said, ""); text != "GET /tickets " {
			t.Errorf("%q: %s", said, text)
		}
	}
	for _, one := range e.got {
		if one.Get("Cookie") != "" || one.Get("Origin") != "" || strings.Contains(strings.Join(one["Authorization"], ""), secret) {
			t.Errorf("%v", one)
		}
	}
}

func TestThePageNeverGetsTheSession(t *testing.T) {
	e, here := newTeam(t, "")
	if _, text := ask(t, "GET", here.URL+"/me", secret, ""); text != "GET /me " {
		t.Fatal(text)
	}
	answer, text := ask(t, "POST", here.URL+"/sign-in/finish", secret, `{"email":"kim@example.com","joined":false,"session":"`+session+`"}`)
	var got struct{ Email, Session string }
	if err := json.Unmarshal([]byte(text), &got); err != nil || answer.StatusCode != 200 || got.Session != secret || got.Email != "kim@example.com" {
		t.Fatalf("%v %s", err, text)
	}
	if _, text := ask(t, "GET", here.URL+"/me", secret, ""); text != "GET /me Bearer "+session {
		t.Fatal(text)
	}
	// The app hears of it, and again when the person has joined.
	if answer, _ := ask(t, "POST", here.URL+"/invitations/p1", secret, "{}"); answer.StatusCode != 204 {
		t.Fatal(answer.Status)
	}
	if !slices.Equal(e.kept, []string{session, session}) {
		t.Fatalf("%q", e.kept)
	}
	// Nobody was invited: there is no session, and the one before stays.
	if _, text := ask(t, "POST", here.URL+"/sign-in/finish", secret, `{"email":"lee@example.com","joined":false}`); strings.Contains(text, "session") {
		t.Fatal(text)
	}
	// A session that could break the line to the app is none.
	for _, wrong := range []string{`short`, session + `\nServer listening on http://127.0.0.1:1`} {
		if answer, _ := ask(t, "POST", here.URL+"/sign-in/finish", secret, `{"email":"a@b.c","joined":true,"session":"`+wrong+`"}`); answer.StatusCode != 502 {
			t.Errorf("%q: %s", wrong, answer.Status)
		}
	}
	if len(e.kept) != 2 {
		t.Fatalf("%q", e.kept)
	}
}

func TestTheGatewayNamesTheComputer(t *testing.T) {
	e, here := newTeam(t, "")
	_, text := ask(t, "POST", here.URL+"/sign-in", secret, `{"way":"email","computer":"?"}`)
	host, err := os.Hostname()
	name, _, _ := strings.Cut(host, ".")
	if err != nil || !strings.Contains(text, "POST /sign-in") || !strings.Contains(e.body, `"computer":"`+name+`"`) || !strings.Contains(e.body, `"way":"email"`) {
		t.Fatalf("%v %s %s", err, text, e.body)
	}
	if answer, _ := ask(t, "POST", here.URL+"/sign-in", secret, `no`); answer.StatusCode != 400 {
		t.Fatal(answer.Status)
	}
}

func TestLive(t *testing.T) {
	_, here := newTeam(t, session)
	dial := func(said string) (string, error) {
		ctx, stop := context.WithCancel(t.Context())
		defer stop()
		conn, _, err := websocket.Dial(ctx, here.URL+"/live", &websocket.DialOptions{
			Subprotocols: []string{"asmodeus", "bearer." + said}, HTTPHeader: http.Header{"Origin": {origin}}})
		if err != nil {
			return "", err
		}
		defer func() { _ = conn.CloseNow() }()
		_, text, err := conn.Read(ctx)
		return conn.Subprotocol() + " " + string(text), err
	}
	if got, err := dial(secret); err != nil || got != "asmodeus news" {
		t.Fatalf("%q %v", got, err)
	}
	if _, err := dial("wrong"); err == nil {
		t.Fatal("a live connection without the secret")
	}
}

func TestAServerThatIsAway(t *testing.T) {
	e, here := newTeam(t, session)
	e.Close()
	answer, text := ask(t, "GET", here.URL+"/me", secret, "")
	if answer.StatusCode != 502 || !strings.Contains(text, "The team server does not answer.") || answer.Header.Get("Access-Control-Allow-Origin") != origin {
		t.Fatalf("%s %s", answer.Status, text)
	}
}

func TestTheAddress(t *testing.T) {
	for address, good := range map[string]bool{
		"https://team.example.com": true, "http://127.0.0.1:4700": true,
		"http://team.example.com": false, "team.example.com": false, "file:///etc": false, "https://a:b@team.example.com": false,
	} {
		if _, err := New(address, secret, origin, "", nil); (err == nil) != good {
			t.Errorf("%s: %v", address, err)
		}
	}
}
