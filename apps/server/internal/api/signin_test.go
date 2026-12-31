package api

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

type email struct{ to, text string }

// signs is a team server with a made-up GitHub, company account and mail server.
type signs struct {
	*team
	emails chan email
	// github and company are what the accounts say about the person.
	github, company string
	// asked is the last request for a token.
	asked url.Values
}

func newSigns(t *testing.T) *signs {
	t.Helper()
	s := &signs{team: newTeam(t), emails: make(chan email, 20), github: `[]`, company: `{}`}
	accounts := http.NewServeMux()
	outside := httptest.NewServer(accounts)
	t.Cleanup(outside.Close)
	say := func(path string, what func(*http.Request) string) {
		accounts.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) { _, _ = io.WriteString(w, what(r)) })
	}
	token := func(r *http.Request) string {
		_ = r.ParseForm()
		s.asked = r.PostForm
		if s.asked.Get("code") != "good" {
			return `{"error":"bad_code"}`
		}
		return `{"access_token":"outside-token"}`
	}
	with := func(what *string) func(*http.Request) string {
		return func(r *http.Request) string {
			if r.Header.Get("Authorization") != "Bearer outside-token" {
				return `"no"`
			}
			return *what
		}
	}
	say("/login/oauth/access_token", token)
	say("/user/emails", with(&s.github))
	say("/.well-known/openid-configuration", func(*http.Request) string {
		return `{"issuer":"` + outside.URL + `","authorization_endpoint":"` + outside.URL + `/go","token_endpoint":"` + outside.URL +
			`/token","userinfo_endpoint":"` + outside.URL + `/who"}`
	})
	say("/token", token)
	say("/who", with(&s.company))

	client := identity.Client{ID: "asmodeus", Secret: "registered"}
	s.api.SignInWith(identity.ForTests(s.service, identity.Settings{
		Address: "https://team.example.com", Mail: &identity.Mail{Server: "mail:25", From: "a@example.com"}, GitHub: &client,
		Company: &identity.Company{Client: client, Name: "Okta", Issuer: outside.URL, Domains: []string{"corp.example"}},
	}, outside.URL, func(to, _, text string) error { s.emails <- email{to, text}; return nil }))
	return s
}

func (s *signs) invite(address string) contracts.PersonShort {
	s.t.Helper()
	return want[[]contracts.PersonShort](s.t, s.send("POST", "/people/invites", contracts.InvitePeople{
		Invites: []contracts.Invite{{Email: address, Role: "developer"}}}), 200)[0]
}

// open sends a request of somebody without a session.
func (s *signs) out(method, path string, body any) response { return s.with("", method, path, body) }

func (s *signs) with(token, method, path string, body any) response {
	s.t.Helper()
	before := s.token
	defer func() { s.token = before }()
	s.token = token
	return s.send(method, path, body)
}

func (s *signs) start(way contracts.SignInWay, address string) response {
	s.t.Helper()
	body := contracts.SignInStart{Way: way, Computer: "MacBook"}
	if address != "" {
		body.Email = &address
	}
	return s.out("POST", "/sign-in", body)
}

var linkIn = regexp.MustCompile(`https://team\.example\.com(/sign-in/link\?link=([\w.%-]+))`)

// mailed waits for the link that goes to an address.
func (s *signs) mailed(address string) (page, link string) {
	s.t.Helper()
	select {
	case got := <-s.emails:
		found := linkIn.FindStringSubmatch(got.text)
		if got.to != address || found == nil {
			s.t.Fatalf("%+v", got)
		}
		return found[1], found[2]
	case <-time.After(5 * time.Second):
		s.t.Fatal("no email")
		return "", ""
	}
}

func (s *signs) finish(secret, link string) response {
	s.t.Helper()
	return s.out("POST", "/sign-in/finish", contracts.SignInFinish{Secret: secret, Link: link})
}

// session signs an address in by email and returns the session.
func (s *signs) session(address string) string {
	s.t.Helper()
	started := want[contracts.SignInStarted](s.t, s.start("email", address), 201)
	_, link := s.mailed(address)
	return *want[contracts.SignedIn](s.t, s.finish(started.Secret, link), 200).Session
}

func TestALinkByEmail(t *testing.T) {
	s := newSigns(t)
	s.invite("kim@example.com")
	started := want[contracts.SignInStarted](t, s.start("email", " Kim@Example.com"), 201)
	page, link := s.mailed("kim@example.com")

	// Looking at the page, as programs that check emails do, does not use it up.
	for range 2 {
		got := s.out("GET", page, nil)
		if got.status != 200 || !strings.Contains(string(got.body), "asmodeus://open/sign-in?link="+link) || strings.Contains(string(got.body), "<script") {
			t.Fatalf("%d %s", got.status, got.body)
		}
	}
	// Somebody who made another person open a link has only one of the two.
	other := want[contracts.SignInStarted](t, s.start("email", "stranger@example.com"), 201)
	refused(t, s.finish(other.Secret, link), 409, contracts.ErrorCodeLinkOver)
	refused(t, s.finish(started.Secret, link+"x"), 409, contracts.ErrorCodeLinkOver)
	refused(t, s.finish(started.Secret, "none"), 409, contracts.ErrorCodeLinkOver)

	signedIn := want[contracts.SignedIn](t, s.finish(started.Secret, link), 200)
	if signedIn.Session == nil || signedIn.Joined || signedIn.Email != "kim@example.com" {
		t.Fatalf("%+v", signedIn)
	}
	// A used link says so, and that a new one helps.
	again := s.finish(started.Secret, link)
	refused(t, again, 409, contracts.ErrorCodeLinkOver)
	if shown := s.out("GET", page, nil); shown.status != 409 || !strings.Contains(string(shown.body), "used already. Ask for a new one.") ||
		!strings.Contains(string(again.body), "used already. Ask for a new one.") {
		t.Fatalf("%s %s", shown.body, again.body)
	}

	// An old one does the same.
	started = want[contracts.SignInStarted](t, s.start("email", "kim@example.com"), 201)
	page, link = s.mailed("kim@example.com")
	s.later(15 * time.Minute)
	old := s.finish(started.Secret, link)
	refused(t, old, 409, contracts.ErrorCodeLinkOver)
	if shown := s.out("GET", page, nil); shown.status != 409 || !strings.Contains(string(old.body), "older than 15 minutes. Ask for a new one.") {
		t.Fatalf("%d %s", shown.status, old.body)
	}
	if s.session("kim@example.com") == "" {
		t.Fatal("a new link does not work")
	}
}

func TestALinkSaysNothingAboutStrangers(t *testing.T) {
	s := newSigns(t)
	s.invite("kim@example.com")
	gone := testkit.Person(t, s.store, "Gone", "qa")
	gone.Email, gone.Status = "gone@example.com", contracts.PersonStatusDeactivated
	testkit.Save(t, s.store, &gone)
	for _, address := range []string{"stranger@example.com", "gone@example.com"} {
		if got := want[contracts.SignInStarted](t, s.start("email", address), 201); got.Secret == "" || got.Page != nil {
			t.Fatalf("%+v", got)
		}
	}
	for _, wrong := range []string{"", "kim", "kim@example", "a@b.c\nBcc: x@example.com"} {
		refused(t, s.start("email", wrong), 400, contracts.ErrorCodeInvalid)
	}
	for range 5 {
		want[contracts.SignInStarted](t, s.start("email", "kim@example.com"), 201)
		// Only the known address gets an email.
		s.mailed("kim@example.com")
	}
	refused(t, s.start("email", "kim@example.com"), 409, contracts.ErrorCodeWrongStep)
	s.later(16 * time.Minute)
	want[contracts.SignInStarted](t, s.start("email", "kim@example.com"), 201)

	// Without settings there is no way in.
	plain := newEnv(t)
	plain.token = ""
	if ways := want[contracts.SignInWays](t, plain.send("GET", "/sign-in", nil), 200); len(ways.Ways) != 0 || ways.Days != 30 {
		t.Fatalf("%+v", ways)
	}
	refused(t, plain.send("POST", "/sign-in", contracts.SignInStart{Way: "email", Computer: "x", Email: ptr("kim@example.com")}), 409, contracts.ErrorCodeWrongStep)
}

// through goes to an account and comes back with a code.
func (s *signs) through(way contracts.SignInWay, code string) (contracts.SignInStarted, response) {
	s.t.Helper()
	started := want[contracts.SignInStarted](s.t, s.start(way, ""), 201)
	page, err := url.Parse(*started.Page)
	if err != nil {
		s.t.Fatal(err)
	}
	q := page.Query()
	if q.Get("redirect_uri") != "https://team.example.com/sign-in/back" || q.Get("code_challenge_method") != "S256" || q.Get("client_id") != "asmodeus" {
		s.t.Fatal(page)
	}
	if strings.Contains(*started.Page, "registered") || strings.Contains(*started.Page, started.Secret) {
		s.t.Fatal("the page holds a secret")
	}
	return started, s.out("GET", "/sign-in/back?"+url.Values{"state": {q.Get("state")}, "code": {code}}.Encode(), nil)
}

var linkBack = regexp.MustCompile(`asmodeus://open/sign-in\?link=([\w.%-]+)`)

func TestAnAccountElsewhere(t *testing.T) {
	s := newSigns(t)
	s.invite("kim@example.com")
	s.github = `[{"email":"main@home.example","primary":true,"verified":true},{"email":"kim@example.com","verified":true}]`
	started, back := s.through("github", "good")
	link := linkBack.FindSubmatch(back.body)
	if back.status != 200 || link == nil || s.asked.Get("client_secret") != "registered" || s.asked.Get("code_verifier") == "" {
		t.Fatalf("%d %s %v", back.status, back.body, s.asked)
	}
	refused(t, s.finish("another app", string(link[1])), 409, contracts.ErrorCodeLinkOver)
	// The address that was invited counts, also when it is not the main one.
	if got := want[contracts.SignedIn](t, s.finish(started.Secret, string(link[1])), 200); got.Email != "kim@example.com" || got.Session == nil {
		t.Fatalf("%+v", got)
	}
	refused(t, s.finish(started.Secret, string(link[1])), 409, contracts.ErrorCodeLinkOver)

	// Who was not invited is told who they are, and gets no session.
	s.github = `[{"email":"new@home.example","primary":true,"verified":true}]`
	started, back = s.through("github", "good")
	link = linkBack.FindSubmatch(back.body)
	if got := want[contracts.SignedIn](t, s.finish(started.Secret, string(link[1])), 200); got.Email != "new@home.example" || got.Session != nil {
		t.Fatalf("%+v", got)
	}

	s.company = `{"email":"Lee@Corp.example"}`
	s.invite("lee@corp.example")
	started, back = s.through("company", "good")
	link = linkBack.FindSubmatch(back.body)
	if got := want[contracts.SignedIn](t, s.finish(started.Secret, string(link[1])), 200); got.Email != "lee@corp.example" || got.Session == nil {
		t.Fatalf("%+v", got)
	}

	for name, c := range map[string]struct {
		way             contracts.SignInWay
		code            string
		github, company string
		says            string
	}{
		"said no at GitHub":           {"github", "", `[]`, ``, "try again"},
		"a wrong code":                {"github", "bad", `[]`, ``, "did not answer as expected"},
		"an address nobody confirmed": {"github", "good", `[{"email":"kim@example.com","primary":true}]`, ``, "no confirmed email"},
		"past the company account":    {"github", "good", `[{"email":"lee@corp.example","primary":true,"verified":true}]`, ``, "signs in with Okta"},
		"an address of others":        {"company", "good", ``, `{"email":"kim@example.com","email_verified":true}`, "no confirmed address"},
		"not confirmed":               {"company", "good", ``, `{"email":"lee@corp.example","email_verified":false}`, "no confirmed address"},
	} {
		s.github, s.company = c.github, c.company
		_, back := s.through(c.way, c.code)
		if back.status != 409 || !strings.Contains(string(back.body), c.says) || linkBack.Match(back.body) {
			t.Errorf("%s: %d %s", name, back.status, back.body)
		}
	}
	refused(t, s.start("email", "lee@corp.example"), 409, contracts.ErrorCodeWrongStep)
	if got := s.out("GET", "/sign-in/back?state=none&code=good", nil); got.status != 409 {
		t.Errorf("%d", got.status)
	}
}

func TestAnInvitedPersonOnlyAnswers(t *testing.T) {
	s := newSigns(t)
	testkit.Save(t, s.store, func() *contracts.Person { p := s.me; p.Name = "Ann"; return &p }())
	kim := s.invite("kim@example.com")
	token := s.session("kim@example.com")
	for _, r := range routes(t) {
		if strings.HasPrefix(r.path, "/sign-in") || strings.HasPrefix(r.path, "/invitations") || strings.HasPrefix(r.path, "/computers") ||
			strings.HasPrefix(r.path, "/shown/") || strings.HasPrefix(r.path, "/arrival") || r.path == "/open" || r.path == "/health" {
			continue
		}
		refused(t, s.with(token, r.method, r.path, "{}"), 403, contracts.ErrorCodeNotAllowed)
	}
	list := want[[]contracts.Invitation](t, s.with(token, "GET", "/invitations", nil), 200)
	if len(list) != 1 || list[0].Organisation != "Us" || list[0].InvitedBy == nil || *list[0].InvitedBy != "Ann" || list[0].Role != "developer" || list[0].Apps != 1 {
		t.Fatalf("%+v", list)
	}
	path := "/invitations/" + list[0].Id
	// Nobody answers for somebody else.
	refused(t, s.as("owner", "POST", path, contracts.InvitationAnswer{Joins: true}), 404, contracts.ErrorCodeNotFound)
	if got := s.with(token, "POST", path, contracts.InvitationAnswer{Joins: false}); got.status != 204 {
		t.Fatalf("%d %s", got.status, got.body)
	}
	if list := want[[]contracts.Invitation](t, s.with(token, "GET", "/invitations", nil), 200); len(list) != 0 {
		t.Fatalf("%+v", list)
	}
	refused(t, s.with(token, "POST", path, contracts.InvitationAnswer{Joins: true}), 404, contracts.ErrorCodeNotFound)
	refused(t, s.with(token, "GET", "/me", nil), 403, contracts.ErrorCodeNotAllowed)
	// Who invited them hears of it, and nobody else.
	heard := func(inbox response) (by []string) {
		for _, n := range want[contracts.Inbox](t, inbox, 200).News {
			if n.Kind == contracts.InboxNewsKindInviteDeclined {
				by = append(by, *n.By)
			}
		}
		return by
	}
	if got := heard(s.send("GET", "/inbox", nil)); len(got) != 1 || got[0] != "kim@example.com" || len(heard(s.as("owner", "GET", "/inbox", nil))) != 0 {
		t.Fatalf("%v", got)
	}

	// Asked again, they join.
	s.invite("kim@example.com")
	if got := s.with(token, "POST", path, contracts.InvitationAnswer{Joins: true}); got.status != 204 {
		t.Fatalf("%d %s", got.status, got.body)
	}
	me := want[contracts.Me](t, s.with(token, "GET", "/me", nil), 200)
	if me.Person.Id != kim.Id || me.Person.JoinedAt == nil || me.Person.Status != "active" || me.Alone {
		t.Fatalf("%+v", me)
	}
	refused(t, s.with(token, "POST", path, contracts.InvitationAnswer{Joins: false}), 404, contracts.ErrorCodeNotFound)
}

func TestComputers(t *testing.T) {
	s := newSigns(t)
	kim := s.invite("kim@example.com")
	first, second := s.session("kim@example.com"), s.session("kim@example.com")
	third := s.session("kim@example.com")
	person := testkit.Get[contracts.Person](t, s.store, kim.Id)
	person.Status = contracts.PersonStatusActive
	testkit.Save(t, s.store, &person)
	list := func(token string) contracts.Computers {
		return want[contracts.Computers](t, s.with(token, "GET", "/computers", nil), 200)
	}
	got := list(second)
	if len(got.Computers) != 3 || !got.Computers[0].Current || got.Computers[1].Current || got.Email != "kim@example.com" || got.Days != 30 || got.Computers[0].Name != "MacBook" {
		t.Fatalf("%+v", got)
	}
	// The id of somebody else is not found.
	refused(t, s.as("owner", "DELETE", "/computers/"+got.Computers[0].Id, nil), 404, contracts.ErrorCodeNotFound)

	// Signing out ends requests at once, and what is open soon after.
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	conn := s.dial(ctx, "", &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer " + first}}})
	id := list(first).Computers[0].Id
	if out := s.with(second, "DELETE", "/computers/"+id, nil); out.status != 204 {
		t.Fatalf("%d %s", out.status, out.body)
	}
	if _, _, err := conn.Read(ctx); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Fatal(err)
	}
	refused(t, s.with(first, "GET", "/me", nil), 401, contracts.ErrorCodeNotSignedIn)

	if out := s.with(second, "DELETE", "/computers", nil); out.status != 204 {
		t.Fatalf("%d %s", out.status, out.body)
	}
	refused(t, s.with(third, "GET", "/me", nil), 401, contracts.ErrorCodeNotSignedIn)
	if got := list(second); len(got.Computers) != 1 {
		t.Fatalf("%+v", got)
	}

	// Each use counts anew, and the time comes from the organisation.
	s.later(29 * 24 * time.Hour)
	list(second)
	s.later(29 * 24 * time.Hour)
	list(second)
	organisation := testkit.List[contracts.Organisation](t, s.store)[0]
	organisation.SignedInDays = ptr(7)
	testkit.Save(t, s.store, &organisation)
	s.later(6 * 24 * time.Hour)
	list(second)
	s.later(8 * 24 * time.Hour)
	refused(t, s.with(second, "GET", "/me", nil), 401, contracts.ErrorCodeNotSignedIn)

	// The app on the computer of the server has no sign-in to end or to run out.
	own := want[contracts.Computers](t, s.send("GET", "/computers", nil), 200)
	if len(own.Computers) != 1 || !own.Computers[0].Local {
		t.Fatalf("%+v", own)
	}
	refused(t, s.send("DELETE", "/computers/"+own.Computers[0].Id, nil), 409, contracts.ErrorCodeWrongStep)
}

// What it takes to sign in is never kept as it is.
func TestNoSecretIsKept(t *testing.T) {
	s := newSigns(t)
	s.invite("kim@example.com")
	started := want[contracts.SignInStarted](t, s.start("email", "kim@example.com"), 201)
	_, link := s.mailed("kim@example.com")
	id, secret, _ := strings.Cut(link, ".")
	begun, found, err := s.store.SignIn(id)
	if err != nil || !found {
		t.Fatal(err)
	}
	token := *want[contracts.SignedIn](t, s.finish(started.Secret, link), 200).Session
	sessions, err := s.store.Sessions(testkit.List[contracts.Person](t, s.store)[len(testkit.List[contracts.Person](t, s.store))-1].Id)
	if err != nil || len(sessions) != 1 {
		t.Fatal(sessions, err)
	}
	kept, _ := json.Marshal([]any{begun, sessions})
	for _, one := range []string{started.Secret, secret, token} {
		if strings.Contains(string(kept), one) {
			t.Fatalf("kept: %s", kept)
		}
	}
}

// The app may start with a secret that is a session already.
func TestTheAppStartsWithAKnownSecret(t *testing.T) {
	e := newEnv(t)
	secret := strings.Repeat("s", 40)
	if err := setSession(e, secret, e.me.Id); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := e.service.SetUp(context.Background(), e.folder, secret); err != nil {
			t.Fatal(err)
		}
	}
	e.token = secret
	if got := want[contracts.Computers](t, e.send("GET", "/computers", nil), 200); len(got.Computers) != 1 || !got.Computers[0].Local {
		t.Fatalf("%+v", got)
	}
}
