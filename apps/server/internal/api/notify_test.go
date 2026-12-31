package api

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/notify"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

type sent struct{ to, subject, text string }

// tells is a team of which the product person gets emails, at a set hour.
type tells struct {
	*team
	notify *notify.Notify
	sent   []sent
	fails  error
	idea   contracts.Idea
}

func newTells(t *testing.T, clock string) *tells {
	t.Helper()
	e := &tells{team: newTeam(t)}
	e.at(clock)
	e.notify = notify.New(e.service, &identity.Settings{Address: "https://team.example.com/"})
	e.notify.Send = func(to, subject, text string) error {
		if e.fails != nil {
			return e.fails
		}
		e.sent = append(e.sent, sent{to, subject, text})
		return nil
	}
	e.api.NotifyWith(e.notify)
	p := testkit.Get[contracts.Person](t, e.store, e.people["product"].Id)
	p.Email = "pat@example.com"
	testkit.Save(t, e.store, &p)
	e.idea = e.ideaOf("lead", contracts.IdeaStateDiscovery)
	return e
}

// at sets the clock. All of it lies in one week that begins on a Monday.
func (e *tells) at(clock string) {
	e.t.Helper()
	at, err := time.Parse("2006-01-02 15:04", clock)
	if err != nil {
		e.t.Fatal(err)
	}
	e.offset.Store(int64(time.Until(at)))
}

func (e *tells) card(kind contracts.DecisionKind) contracts.Decision {
	return testkit.Card(e.t, e.store, kind, "idea", e.idea.Id, []contracts.Role{"product"})
}

func (e *tells) take(front bool) contracts.NoticesTaken {
	e.t.Helper()
	return want[contracts.NoticesTaken](e.t, e.as("product", "POST", "/notices/take", contracts.TakeNotices{Front: front}), 200)
}

func (e *tells) emails() []sent {
	e.t.Helper()
	e.sent = nil
	if err := e.notify.Emails(e.t.Context()); err != nil {
		e.t.Fatal(err)
	}
	return e.sent
}

func (e *tells) choose(change func(*contracts.NotificationSettings)) contracts.NotificationView {
	e.t.Helper()
	view := want[contracts.NotificationView](e.t, e.as("product", "GET", "/notifications", nil), 200)
	body := contracts.NotificationSettings{Email: view.Email, Quiet: view.Quiet, Events: []contracts.NotificationChoice{}}
	for _, one := range view.Events {
		body.Events = append(body.Events, contracts.NotificationChoice{Key: one.Key, Inbox: one.Inbox, Desktop: one.Desktop, Email: one.Email})
	}
	change(&body)
	return want[contracts.NotificationView](e.t, e.as("product", "PUT", "/notifications", body), 200)
}

func TestAMessagePopsUpOnce(t *testing.T) {
	e := newTells(t, "2030-05-15 12:00")
	e.card("what")
	// What was there before the first time is not new.
	if got := e.take(false); got.Notice != nil {
		t.Fatalf("%+v", got)
	}
	card := e.card("questions")
	got := e.take(false)
	if got.Notice == nil || got.Notice.Text != card.Question || got.Notice.Path != "/inbox?item="+e.idea.Id {
		t.Fatalf("%+v", got)
	}
	// Not on a second computer either.
	if got := e.take(false); got.Notice != nil {
		t.Fatalf("twice: %+v", got)
	}
	// What came while the app was in front was seen.
	e.card("stuck")
	e.take(true)
	if got := e.take(false); got.Notice != nil {
		t.Fatalf("%+v", got)
	}
	// Several come as one.
	for _, kind := range []contracts.DecisionKind{"what", "look", "stuck", "questions"} {
		e.card(kind)
	}
	if got := e.take(false); got.Notice == nil || got.Notice.Title != "4 things are new" || !strings.HasSuffix(got.Notice.Text, "\nAnd 1 more.") || got.Notice.Path != "/inbox" {
		t.Fatalf("%+v", got.Notice)
	}
	// A reminder is something new.
	now := e.service.Now()
	card.RemindedAt = &now
	testkit.Save(t, e.store, &card)
	if got := e.take(false); got.Notice == nil || got.Notice.Text != card.Question {
		t.Fatalf("%+v", got)
	}
	// Nobody hears what waits for others.
	want[contracts.NoticesTaken](t, e.as("qa", "POST", "/notices/take", contracts.TakeNotices{}), 200)
	e.card("what")
	if got := want[contracts.NoticesTaken](t, e.as("qa", "POST", "/notices/take", contracts.TakeNotices{}), 200); got.Notice != nil {
		t.Fatalf("%+v", got)
	}
}

func TestQuietHoursHoldBack(t *testing.T) {
	e := newTells(t, "2030-05-15 21:30")
	e.choose(func(s *contracts.NotificationSettings) { s.Email = "now" })
	e.take(false)
	e.emails()
	e.at("2030-05-15 22:00")
	e.card("what")
	e.card("questions")
	got := e.take(false)
	if got.Notice != nil || got.AgainAt == nil || got.AgainAt.UTC().Format("02 15:04") != "16 08:00" {
		t.Fatalf("%+v", got)
	}
	e.at("2030-05-16 07:59")
	if got := e.take(false); got.Notice != nil || got.AgainAt == nil {
		t.Fatalf("%+v", got)
	}
	if got := e.emails(); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
	// The Inbox fills all the same.
	if inbox := want[contracts.Inbox](t, e.as("product", "GET", "/inbox", nil), 200); len(inbox.Cards) != 2 {
		t.Fatalf("%+v", inbox)
	}
	e.at("2030-05-16 08:00")
	if got := e.take(false); got.Notice == nil || got.Notice.Title != "2 things are new" {
		t.Fatalf("%+v", got)
	}
	if got := e.emails(); len(got) != 1 || got[0].subject != "2 things are new in Asmodeus" {
		t.Fatalf("%+v", got)
	}
	// Switched off, nothing is held back.
	e.choose(func(s *contracts.NotificationSettings) { s.Quiet.On = false })
	e.at("2030-05-16 23:00")
	e.card("look")
	if got := e.take(false); got.Notice == nil {
		t.Fatalf("%+v", got)
	}
}

func TestEmails(t *testing.T) {
	e := newTells(t, "2030-05-14 12:00")
	card := e.card("what")
	// The first look sends nothing: the daily email comes at nine.
	if got := e.emails(); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
	e.at("2030-05-15 08:59")
	if got := e.emails(); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
	e.at("2030-05-15 09:00")
	got := e.emails()
	if len(got) != 1 || got[0].to != "pat@example.com" || !strings.Contains(got[0].text, card.Question) ||
		!strings.Contains(got[0].text, "https://team.example.com/open?page=%2Finbox%3Fitem%3D"+e.idea.Id) || strings.Count(got[0].text, "https://") != 1 {
		t.Fatalf("%+v", got)
	}
	e.card("look")
	e.at("2030-05-15 17:00")
	if got := e.emails(); len(got) != 0 {
		t.Fatalf("a second digest: %+v", got)
	}
	// What is answered by the next day is not worth an email any more.
	gone := e.card("questions")
	gone.State = contracts.DecisionStateDone
	testkit.Save(t, e.store, &gone)
	e.at("2030-05-16 09:30")
	if got := e.emails(); len(got) != 1 || strings.Contains(got[0].text, gone.Question) && gone.Question != card.Question {
		t.Fatalf("%+v", got)
	}

	// As it happens, and once, also when the mail server was away in between.
	e.choose(func(s *contracts.NotificationSettings) { s.Email = "now" })
	e.card("stuck")
	e.fails = errors.New("the line broke")
	if e.notify.Emails(t.Context()) == nil {
		t.Fatal("a mail server that is away is not said")
	}
	e.fails = nil
	if got := e.emails(); len(got) != 1 {
		t.Fatalf("%+v", got)
	}
	if got := e.emails(); len(got) != 0 {
		t.Fatalf("twice: %+v", got)
	}
	// An address that is refused is not tried again and again.
	e.card("budget")
	e.fails = &identity.NotTaken{ForGood: true}
	e.emails()
	e.fails = nil
	if got := e.emails(); len(got) != 0 {
		t.Fatalf("%+v", got)
	}

	// What is not taken for one person does not hold up the others.
	other := testkit.Get[contracts.Person](t, e.store, e.people["lead"].Id)
	other.Email = "lee@example.com"
	testkit.Save(t, e.store, &other)
	want[contracts.NotificationView](t, e.as("lead", "PUT", "/notifications", contracts.NotificationSettings{Events: []contracts.NotificationChoice{}, Email: "now"}), 200)
	e.emails()
	testkit.Card(t, e.store, "what", "idea", e.idea.Id, []contracts.Role{"product", "lead"})
	tried := []string{}
	send := e.notify.Send
	e.notify.Send = func(to, _, _ string) error {
		tried = append(tried, to)
		return &identity.NotTaken{}
	}
	if e.notify.Emails(t.Context()) == nil || len(tried) != 2 {
		t.Fatalf("%v", tried)
	}
	e.notify.Send = send
	if got := e.emails(); len(got) != 2 {
		t.Fatalf("%+v", got)
	}
	want[contracts.NotificationView](t, e.as("lead", "PUT", "/notifications", contracts.NotificationSettings{Events: []contracts.NotificationChoice{}, Email: "off"}), 200)

	// Monday brings the week.
	e.at("2030-05-20 08:59")
	if got := e.emails(); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
	e.at("2030-05-20 09:00")
	if got := e.emails(); len(got) != 1 || got[0].subject != "Your week in Asmodeus" || !strings.Contains(got[0].text, "things wait for you.") {
		t.Fatalf("%+v", got)
	}
	if got := e.emails(); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
	e.choose(func(s *contracts.NotificationSettings) { s.Email = "off" })
	e.card("what")
	if got := e.emails(); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
}

func TestWhatReachesAPerson(t *testing.T) {
	e := newTells(t, "2030-05-15 12:00")
	view := want[contracts.NotificationView](t, e.as("product", "GET", "/notifications", nil), 200)
	if len(view.Events) != 7 || view.Email != "digest" || !view.Quiet.On || !view.SendsEmail {
		t.Fatalf("%+v", view)
	}
	if want[contracts.NotificationView](t, e.as("qa", "GET", "/notifications", nil), 200).SendsEmail {
		t.Error("a person without an address gets emails")
	}
	e.take(false)
	// Some ways cannot be switched off, and some do not exist.
	view = e.choose(func(s *contracts.NotificationSettings) {
		for i := range s.Events {
			s.Events[i] = contracts.NotificationChoice{Key: s.Events[i].Key, Desktop: s.Events[i].Key != "decision"}
		}
	})
	for _, one := range view.Events {
		always := one.Key == "decision" || one.Key == "blocked"
		if one.Inbox != always || one.Desktop == (one.Key == "decision" || one.Key == "weekly") || one.Email {
			t.Errorf("%+v", one)
		}
	}
	e.card("what")
	if got := e.take(false); got.Notice != nil {
		t.Fatalf("%+v", got)
	}
	e.card("stuck")
	if got := e.take(false); got.Notice == nil {
		t.Fatal("a blocked task does not pop up")
	}

	// A plan that nears its limit and a sign-in that ran out, once each period.
	near := func(used float64, resets time.Time) {
		minutes := 300
		testkit.Save(t, e.store, &contracts.CostLine{PersonId: e.people["product"].Id, AppId: e.app.Id, Provider: "codex", Time: e.service.Now(),
			Windows: &[]contracts.PlanWindow{{Name: "Session", Used: used, Minutes: &minutes, ResetsAt: &resets}}})
	}
	end := e.service.Now().Add(time.Hour)
	near(0.5, end)
	if got := e.take(false); got.Notice != nil {
		t.Fatalf("%+v", got)
	}
	near(0.9, end)
	if got := e.take(false); got.Notice == nil || !strings.Contains(got.Notice.Text, "90% of “Session”") {
		t.Fatalf("%+v", got)
	}
	near(0.95, end.Add(2*time.Second))
	if got := e.take(false); got.Notice != nil {
		t.Fatalf("%+v", got)
	}
	e.later(5 * time.Hour)
	near(0.9, end.Add(5*time.Hour))
	if got := e.take(false); got.Notice == nil {
		t.Fatal("a new period is not told")
	}
	kinds := func() (all []contracts.InboxNewsKind) {
		for _, n := range want[contracts.Inbox](t, e.as("product", "GET", "/inbox", nil), 200).News {
			all = append(all, n.Kind)
		}
		return all
	}
	if slices.Contains(kinds(), contracts.InboxNewsKindUsage) {
		t.Error("the Inbox shows what was switched off")
	}
	e.choose(func(s *contracts.NotificationSettings) {
		for i := range s.Events {
			s.Events[i].Inbox = true
		}
	})
	if !slices.Contains(kinds(), contracts.InboxNewsKindUsage) {
		t.Error("the Inbox does not show what was switched on")
	}
	expired := testkit.Get[contracts.Person](t, e.store, e.people["product"].Id)
	since := e.service.Now()
	expired.Connections = &[]contracts.ToolConnection{{Tool: "codex", State: "expired", Since: &since}}
	testkit.Save(t, e.store, &expired)
	if got := e.take(false); got.Notice == nil || got.Notice.Title != "Sign in again" {
		t.Fatalf("%+v", got)
	}

	for _, wrong := range []contracts.NotificationSettings{
		{Email: "sometimes", Events: []contracts.NotificationChoice{}},
		{Email: "now", Events: []contracts.NotificationChoice{}, Quiet: contracts.QuietHours{From: 24}},
		{Email: "now", Events: []contracts.NotificationChoice{{Key: "decision"}, {Key: "decision"}}},
		{Email: "now", Events: []contracts.NotificationChoice{{Key: "other"}}},
	} {
		refused(t, e.as("product", "PUT", "/notifications", wrong), 400, contracts.ErrorCodeInvalid)
	}
}

// Amounts are for those who may see them, also in a message.
func TestAFinishedThingSaysItsCost(t *testing.T) {
	e := newTells(t, "2030-05-15 12:00")
	// What was finished is told by the clock of the database.
	e.offset.Store(0)
	for role, says := range map[contracts.Role]bool{"owner": true, "developer": false} {
		want[contracts.NoticesTaken](t, e.as(role, "POST", "/notices/take", contracts.TakeNotices{}), 200)
		want[contracts.NotificationView](t, e.as(role, "PUT", "/notifications", contracts.NotificationSettings{Events: []contracts.NotificationChoice{}, Email: "off"}), 200)
		want[contracts.AccessTable](t, e.change("owner", "costs", "developer", "off"), 200)
		idea := e.ideaOf(role, contracts.IdeaStateInBuild)
		usd := 1.5
		testkit.Save(t, e.store, &contracts.CostLine{AppId: e.app.Id, IdeaId: &idea.Id, Usd: &usd, Time: e.service.Now()})
		idea.State = contracts.IdeaStateDone
		testkit.Save(t, e.store, &idea)
		got := want[contracts.NoticesTaken](t, e.as(role, "POST", "/notices/take", contracts.TakeNotices{}), 200)
		if got.Notice == nil || strings.Contains(got.Notice.Text, "It cost $1.50.") != says || strings.Contains(got.Notice.Text, "$") != says {
			t.Errorf("%s: %+v", role, got.Notice)
		}
	}
}

func TestALinkOpensOnlyPagesOfTheApp(t *testing.T) {
	e := newEnv(t)
	e.token = ""
	for page, leads := range map[string]string{
		"/inbox%3Fitem%3Dabc-1": "asmodeus://open/inbox?item=abc-1", "/tickets/T-1": "asmodeus://open/tickets/T-1",
		"https://evil.example": "asmodeus://open/", "//evil.example": "asmodeus://open/", "/a/../b": "asmodeus://open/",
		"/%22%3E%3Cscript%3E": "asmodeus://open/", "": "asmodeus://open/",
	} {
		got := e.send("GET", "/open?page="+page, nil)
		if got.status != 200 || !strings.Contains(string(got.body), `href="`+leads+`"`) || strings.Contains(string(got.body), "evil") {
			t.Errorf("%s: %d %s", page, got.status, got.body)
		}
	}
}
