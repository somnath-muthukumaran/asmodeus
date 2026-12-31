package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	formFile = "refunds/refund-form/default.html"
	listFile = "refunds/refunds-list/default.html"
)

// joins adds a person whose session is their name.
func (a *agents) joins(name string, roles ...contracts.Role) contracts.Person {
	a.t.Helper()
	person := testkit.Person(a.t, a.store, name, roles...)
	if err := setSession(a.env, name, person.Id); err != nil {
		a.t.Fatal(err)
	}
	return person
}

func (a *agents) as(name, method, path string, body any) response {
	a.t.Helper()
	before := a.token
	defer func() { a.token = before }()
	a.token = name
	return a.send(method, path, body)
}

// folder reports the files from the computer of a person, who changed those in
// mine last.
func (a *agents) folder(name string, files map[string]string, mine ...string) {
	a.t.Helper()
	path := "/repositories/" + a.repo.Id + "/designs"
	body := contracts.DesignFolder{Files: []contracts.DesignFile{}}
	for file, text := range files {
		one := designFile(file, text)
		if slices.Contains(mine, file) {
			one.Mine = ptr(true)
		}
		body.Files = append(body.Files, one)
		if got := a.as(name, "POST", path+"/texts", contracts.DesignText{Text: text}); got.status != 204 {
			a.t.Fatalf("status %d: %s", got.status, got.body)
		}
	}
	want[contracts.DesignsWanted](a.t, a.as(name, "PUT", path, body), 200)
}

func (a *agents) screen(name string) contracts.ScreenDetail {
	a.t.Helper()
	for _, one := range designsOf(a).Screens {
		if one.Name == name {
			return want[contracts.ScreenDetail](a.t, a.send("GET", "/screens/"+one.Id, nil), 200)
		}
	}
	a.t.Fatalf("no screen %q", name)
	return contracts.ScreenDetail{}
}

func (a *agents) isAt(name string, state contracts.ScreenState, version int) contracts.ScreenDetail {
	a.t.Helper()
	got := a.screen(name)
	if got.Screen.State != state || got.Screen.Version != version {
		a.t.Fatalf("%s is %s at version %d, not %s at %d", name, got.Screen.State, got.Screen.Version, state, version)
	}
	return got
}

// toLook brings an idea with two drawn screens to its card.
func toLook(t *testing.T) (*agents, contracts.Idea) {
	t.Helper()
	a := newAgents(t, "production")
	rows := []contracts.MapRow{
		{Id: "S1", Name: "Refund form", Change: contracts.MapRowChangeNew, Why: "It is asked for"},
		{Id: "S2", Name: "Refunds list", Change: contracts.MapRowChangeNew, Why: "It is asked for"},
	}
	a.maps(&rows, &[]contracts.MenuScreen{{Id: "M1", Name: "Start"}})
	idea := a.started("Refunds")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.folder(a.token, map[string]string{formFile: "one", listFile: "one"})
	a.work()
	return a, idea
}

func TestScreensAreSignedTogether(t *testing.T) {
	a, idea := toLook(t)
	got := a.isAt("Refund form", contracts.ScreenStateInReview, 1)
	if got.Look == nil || len(got.Together) != 2 || got.IdeaId == nil || *got.IdeaId != idea.Id || got.MayAskChange {
		t.Fatalf("%+v", got)
	}
	a.yes(contracts.DecisionKindLook)
	for _, name := range []string{"Refund form", "Refunds list"} {
		got := a.isAt(name, contracts.ScreenStateSigned, 1)
		if got.Screen.Signature == nil || got.Screen.Signature.PersonId != a.me.Id || got.Look != nil || !got.MayAskChange {
			t.Fatalf("%+v", got)
		}
	}
}

func TestAFileThatChangedAfterTheYesIsNotSigned(t *testing.T) {
	a, _ := toLook(t)
	a.yes(contracts.DecisionKindLook)
	a.folder(a.token, map[string]string{formFile: "two", listFile: "one"})

	got := a.isAt("Refund form", contracts.ScreenStateInReview, 2)
	if got.Screen.Signature != nil || len(got.Versions) != 2 || got.Versions[1].State != contracts.ScreenStateSigned ||
		got.Versions[1].Files.Main.Fingerprint == got.Screen.Files.Main.Fingerprint || got.Versions[1].Files.Main.Address == nil {
		t.Fatalf("%+v", got)
	}
	// The other one keeps its yes. The one that changed asks again.
	a.isAt("Refunds list", contracts.ScreenStateSigned, 1)
	for _, one := range designsOf(a).Items {
		for _, row := range one.Screens {
			if row.Name == "Refund form" && row.State == contracts.ScreenStateSigned {
				t.Fatalf("%+v", one)
			}
		}
	}
	a.yes(contracts.DecisionKindLook)
	a.isAt("Refund form", contracts.ScreenStateSigned, 2)
	a.isAt("Refunds list", contracts.ScreenStateSigned, 1)
}

func TestAChangeDuringTheReviewNeedsAnotherLook(t *testing.T) {
	a, _ := toLook(t)
	old := seen(a.card(contracts.DecisionKindLook))
	a.folder(a.token, map[string]string{formFile: "two", listFile: "one"})
	refused(t, a.send("POST", "/commands/decide", old), 409, contracts.ErrorCodeOutOfDate)
	a.isAt("Refund form", contracts.ScreenStateInReview, 2)
	a.yes(contracts.DecisionKindLook)
	a.isAt("Refund form", contracts.ScreenStateSigned, 2)
}

func TestNobodySignsAScreenOfTheirOwn(t *testing.T) {
	a, _ := toLook(t)
	ishaan := a.joins("ishaan", contracts.RoleDesign)
	a.joins("maya", contracts.RoleDesign)
	// Another file of the screen that comes from somewhere else takes nothing away.
	a.folder("ishaan", map[string]string{formFile: "by hand", listFile: "one"}, formFile)
	a.folder("maya", map[string]string{formFile: "by hand", "refunds/refund-form/empty.html": "x", listFile: "one"})
	if got := a.screen("Refund form"); got.Screen.AuthorId == nil || *got.Screen.AuthorId != ishaan.Id {
		t.Fatalf("%+v", got.Screen)
	}
	card := a.card(contracts.DecisionKindLook)
	refused(t, a.as("ishaan", "POST", "/commands/decide", seen(card)), 403, contracts.ErrorCodeNotAllowed)
	want[contracts.CommandAnswer](t, a.as("maya", "POST", "/commands/decide", seen(card)), 200)
	a.due(time.Minute)
	a.isAt("Refund form", contracts.ScreenStateSigned, a.screen("Refund form").Screen.Version)
}

func TestSendingScreensBackStartsTheNextVersion(t *testing.T) {
	a, _ := toLook(t)
	// A comment that was given to the agent goes along, another one does not.
	form := a.screen("Refund form").Screen
	for _, words := range []string{"Move it up", "Only a thought"} {
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/comment-on-screen", contracts.CommentOnScreenCommand{
			CommandId: id(), ScreenId: form.Id, FileState: "main", X: 1, Y: 2, Text: words,
		}), 200)
	}
	a.joins("kavya", contracts.RoleDeveloper)
	give := contracts.ChangeScreenCommentCommand{CommandId: id(), CommentId: a.screen("Refund form").Comments[0].Id, ForAgent: ptr(true)}
	refused(t, a.as("kavya", "POST", "/commands/change-screen-comment", give), 403, contracts.ErrorCodeNotAllowed)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/change-screen-comment", give), 200)
	a.sendBack(contracts.DecisionKindLook, "Bigger button", contracts.StageKeyScreens)
	told := false
	for _, run := range testkit.List[contracts.StageRun](t, a.store) {
		if run.Reason != nil && strings.Contains(*run.Reason, "Bigger button") {
			told = strings.Contains(*run.Reason, "Move it up") && !strings.Contains(*run.Reason, "Only a thought")
		}
	}
	if !told {
		t.Fatal("the Designer does not hear of the comment")
	}
	got := a.isAt("Refund form", contracts.ScreenStateChangesAsked, 1)
	if got.Screen.Asked == nil || got.Screen.Asked.Note != "Bigger button" {
		t.Fatalf("%+v", got.Screen)
	}
	a.folder(a.token, map[string]string{formFile: "two", listFile: "one"})
	if got := a.isAt("Refund form", contracts.ScreenStateDrawing, 2); got.Screen.Asked != nil || got.Versions[1].State != contracts.ScreenStateChangesAsked {
		t.Fatalf("%+v", got)
	}
	a.work()
	a.yes(contracts.DecisionKindLook)
	a.isAt("Refund form", contracts.ScreenStateSigned, 2)
}

func TestAChangeOfASignedScreenStartsANewVersion(t *testing.T) {
	a, _ := toLook(t)
	form := a.screen("Refund form").Screen
	ask := func(version int) contracts.RequestScreenChangeCommand {
		return contracts.RequestScreenChangeCommand{CommandId: id(), ScreenId: form.Id, Version: version, Note: "Bigger button"}
	}
	// While a card is open, that card is sent back.
	refused(t, a.send("POST", "/commands/request-screen-change", ask(1)), 409, contracts.ErrorCodeWrongStep)
	a.yes(contracts.DecisionKindLook)
	a.joins("kavya", contracts.RoleDeveloper)
	refused(t, a.as("kavya", "POST", "/commands/request-screen-change", ask(1)), 403, contracts.ErrorCodeNotAllowed)
	refused(t, a.send("POST", "/commands/request-screen-change", ask(3)), 409, contracts.ErrorCodeOutOfDate)

	a.ran = nil
	cmd := ask(1)
	a.twice("/commands/request-screen-change", cmd)
	got := a.isAt("Refund form", contracts.ScreenStateDrawing, 2)
	if got.Screen.Asked == nil || got.Screen.Asked.Note != "Bigger button" || got.Versions[1].State != contracts.ScreenStateSigned || got.MayAskChange {
		t.Fatalf("%+v", got)
	}
	a.isAt("Refunds list", contracts.ScreenStateSigned, 1)
	a.work()
	if !slices.ContainsFunc(a.ran, func(s string) bool { return s == string(contracts.StageKeyScreens) }) {
		t.Fatalf("the Designer did not work: %v", a.ran)
	}
	a.yes(contracts.DecisionKindLook)
	a.isAt("Refund form", contracts.ScreenStateSigned, 2)
}

func TestCommentsOnAScreen(t *testing.T) {
	a, _ := toLook(t)
	kavya, sana := a.joins("kavya", contracts.RoleDeveloper), a.joins("sana", contracts.RoleQa)
	form := a.screen("Refund form").Screen
	pin := contracts.CommentOnScreenCommand{CommandId: id(), ScreenId: form.Id, FileState: "main", X: 300, Y: 120, Text: "Too small"}
	want[contracts.CommandAnswer](t, a.as("kavya", "POST", "/commands/comment-on-screen", pin), 200)
	nowhere := pin
	nowhere.CommandId, nowhere.FileState = id(), "empty"
	refused(t, a.send("POST", "/commands/comment-on-screen", nowhere), 409, contracts.ErrorCodeWrongStep)
	outside := pin
	outside.CommandId, outside.X = id(), 5000
	refused(t, a.send("POST", "/commands/comment-on-screen", outside), 400, contracts.ErrorCodeInvalid)

	read := func() contracts.ScreenComment {
		t.Helper()
		all := a.screen("Refund form").Comments
		if len(all) != 1 {
			t.Fatalf("%+v", all)
		}
		return all[0]
	}
	if one := read(); one.X != 300 || one.Version != 1 || one.PersonId != kavya.Id || one.Text != "Too small" {
		t.Fatalf("%+v", one)
	}
	change := func(c contracts.ChangeScreenCommentCommand) contracts.ChangeScreenCommentCommand {
		c.CommandId, c.CommentId = id(), read().Id
		return c
	}
	const path = "/commands/change-screen-comment"
	refused(t, a.send("POST", path, change(contracts.ChangeScreenCommentCommand{})), 400, contracts.ErrorCodeInvalid)
	want[contracts.CommandAnswer](t, a.as("sana", "POST", path, change(contracts.ChangeScreenCommentCommand{Answer: ptr("I agree")})), 200)
	want[contracts.CommandAnswer](t, a.as("kavya", "POST", path, change(contracts.ChangeScreenCommentCommand{Text: ptr("Much too small")})), 200)
	refused(t, a.as("sana", "POST", path, change(contracts.ChangeScreenCommentCommand{Text: ptr("Fine")})), 403, contracts.ErrorCodeNotAllowed)
	refused(t, a.as("sana", "POST", path, change(contracts.ChangeScreenCommentCommand{Delete: ptr(true)})), 403, contracts.ErrorCodeNotAllowed)
	refused(t, a.as("sana", "POST", path, change(contracts.ChangeScreenCommentCommand{Resolved: ptr(true)})), 403, contracts.ErrorCodeNotAllowed)

	// Who gets it hears of it, until it is resolved.
	handed := func() (all []contracts.InboxNews) {
		for _, one := range want[contracts.Inbox](t, a.as("sana", "GET", "/inbox", nil), 200).News {
			if one.Kind == contracts.InboxNewsKindHanded {
				all = append(all, one)
			}
		}
		return all
	}
	want[contracts.CommandAnswer](t, a.as("kavya", "POST", path, change(contracts.ChangeScreenCommentCommand{ForId: &sana.Id})), 200)
	if news := handed(); len(news) != 1 || news[0].Item.Id != form.Id || *news[0].By != "kavya" || *news[0].Why != "Much too small" {
		t.Fatalf("%+v", news)
	}
	want[contracts.CommandAnswer](t, a.as("sana", "POST", path, change(contracts.ChangeScreenCommentCommand{Resolved: ptr(true)})), 200)
	if one := read(); one.ResolvedById == nil || *one.ResolvedById != sana.Id || len(one.Replies) != 1 || len(handed()) != 0 {
		t.Fatalf("%+v", one)
	}
	gone := change(contracts.ChangeScreenCommentCommand{Delete: ptr(true)})
	want[contracts.CommandAnswer](t, a.as("kavya", "POST", path, gone), 200)
	if all := a.screen("Refund form").Comments; len(all) != 0 {
		t.Fatalf("%+v", all)
	}
	gone.CommandId = id()
	refused(t, a.as("kavya", "POST", path, gone), 404, contracts.ErrorCodeNotFound)
}
