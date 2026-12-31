package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const emptyFile = "refunds/refund-form/empty.html"

func page(words string) string { return "<h1>" + words + "</h1><button>Send &amp; close</button>" }

func (a *agents) chat(idea contracts.Idea) contracts.DesignChat {
	a.t.Helper()
	return want[contracts.DesignChat](a.t, a.send("GET", "/ideas/"+idea.Id+"/design-chat", nil), 200)
}

// asksDesigner writes a message and takes it as the runner does.
func (a *agents) asksDesigner(idea contracts.Idea, words string) contracts.MessageWork {
	a.t.Helper()
	form := a.screen("Refund form").Screen
	a.command("ask-designer", contracts.AskDesignerCommand{CommandId: id(), IdeaId: idea.Id, Text: words, PointsAt: &[]contracts.ScreenPart{
		{ScreenId: form.Id, FileState: "main", Text: ptr("one")},
	}})
	return a.takesDrawing()
}

func (a *agents) takesDrawing() contracts.MessageWork {
	a.t.Helper()
	work := want[contracts.MessageWork](a.t, a.send("POST", "/messages/take", takeBody()), 200)
	if work.Step != contracts.MessageStepDrawing || work.Drawing == nil {
		a.t.Fatalf("%+v", work)
	}
	return work
}

func (a *agents) draws(work contracts.MessageWork, files ...contracts.DrawnFile) response {
	a.t.Helper()
	return a.send("POST", "/messages/"+work.MessageId+"/answer",
		contracts.MessageAnswer{Text: ptr("It is calmer now."), Drawn: &files, Usage: []contracts.Usage{}}, "Job-Token", work.Token)
}

func (a *agents) writes() (files []string) {
	a.t.Helper()
	for _, one := range want[[]contracts.DesignWrite](a.t, a.send("GET", "/designs/writes", nil), 200) {
		files = append(files, one.File)
	}
	return files
}

func (a *agents) lastDrawing(idea contracts.Idea) contracts.Drawing {
	a.t.Helper()
	all := a.chat(idea).Drawings
	if len(all) == 0 {
		a.t.Fatal("nothing was drawn")
	}
	return all[len(all)-1]
}

func undo(one contracts.Drawing) contracts.UndoDrawingCommand {
	return contracts.UndoDrawingCommand{CommandId: id(), DrawingId: one.Id}
}

func TestTheDesignerChangesAScreenAndItIsUndoneInOneStep(t *testing.T) {
	a, idea := toLook(t)
	before := a.isAt("Refund form", contracts.ScreenStateInReview, 1).Screen
	old := seen(a.card(contracts.DecisionKindLook))
	work := a.asksDesigner(idea, "Make it calmer")
	if len(work.Drawing.Files) != 2 || !strings.Contains(work.Text, "“Refund form” (main), the part “one”") || len(work.Repositories) == 0 {
		t.Fatalf("%+v", work)
	}
	form := contracts.DrawnFile{Name: "Refund form", FileState: "main", Text: page("Calm"), Before: &before.Files.Main.Fingerprint}
	want[contracts.Message](t, a.draws(work, form, contracts.DrawnFile{Name: "refund form", FileState: "error", Text: page("It failed")}), 200)

	now := a.isAt("Refund form", contracts.ScreenStateInReview, 2)
	if now.Screen.Files.Error == nil || now.Screen.AuthorId != nil {
		t.Fatalf("%+v", now)
	}
	// The card was about other screens.
	refused(t, a.send("POST", "/commands/decide", old), 409, contracts.ErrorCodeOutOfDate)
	chat := a.chat(idea)
	answer := chat.Messages[len(chat.Messages)-1]
	if len(chat.Messages) != 2 || answer.DrawingId == nil || *answer.DrawingId != a.lastDrawing(idea).Id || answer.PersonId != nil {
		t.Fatalf("%+v", chat)
	}
	if got := a.writes(); !slices.Equal(got, []string{formFile, "refunds/refund-form/error.html"}) {
		t.Fatal(got)
	}
	// Who saved it in Git did not draw it.
	a.folder(a.token, map[string]string{formFile: page("Calm"), "refunds/refund-form/error.html": page("It failed"), listFile: "one"}, formFile)
	if got := a.writes(); got != nil {
		t.Fatal(got)
	}
	if one := a.isAt("Refund form", contracts.ScreenStateInReview, 2); one.Screen.AuthorId != nil {
		t.Fatalf("%+v", one.Screen)
	}

	first := a.lastDrawing(idea)
	a.command("undo-drawing", undo(first))
	back := a.isAt("Refund form", contracts.ScreenStateInReview, 3).Screen
	if a.screen("Refund form").Changed != nil || back.Files.Error != nil || back.Files.Main.Fingerprint != before.Files.Main.Fingerprint {
		t.Fatalf("%+v", back)
	}
	writes := want[[]contracts.DesignWrite](t, a.send("GET", "/designs/writes", nil), 200)
	if len(writes) != 2 || writes[1].Text != nil || *writes[0].Text != "one" || writes[0].Before == nil {
		t.Fatalf("%+v", writes)
	}
	if got := a.command("undo-drawing", undo(first)); got.Effect != contracts.EffectNothing {
		t.Fatal(got)
	}
}

func TestWhatSomebodyChangedMeanwhileStays(t *testing.T) {
	a, idea := toLook(t)
	work := a.asksDesigner(idea, "Make it calmer")
	files := work.Drawing.Files
	a.folder(a.token, map[string]string{formFile: "by hand", listFile: "one"})
	files[0].Text, files[1].Text = page("Calm"), page("Calm list")
	want[contracts.Message](t, a.draws(work, files...), 200)
	last := a.lastDrawing(idea)
	if len(last.Files) != 1 || last.Files[0].File != listFile {
		t.Fatalf("%+v", last)
	}
	chat := a.chat(idea)
	if !strings.Contains(chat.Messages[1].Text, "Somebody changed Refund form in the meantime") {
		t.Fatalf("%+v", chat.Messages[1])
	}
	// The file on disk was changed before it was written there.
	a.folder(a.token, map[string]string{formFile: "by hand", listFile: "by hand too"})
	if got := a.lastDrawing(idea).Files[0].State; got != contracts.DrawingStateDropped || a.writes() != nil {
		t.Fatal(got)
	}
	refused(t, a.send("POST", "/commands/undo-drawing", undo(last)), 409, contracts.ErrorCodeWrongStep)
}

func TestOnlyScreensOfTheMapAreDrawn(t *testing.T) {
	a, idea := toLook(t)
	work := a.asksDesigner(idea, "Draw more")
	for name, one := range map[string]contracts.DrawnFile{
		"another screen": {Name: "Admin", FileState: "main", Text: page("x")},
		"a way out":      {Name: "../../x", FileState: "main", Text: page("x")},
		"a key":          {Name: "Refund form", FileState: "empty", Text: page("ghp_" + strings.Repeat("a1B2", 9))},
		"another state":  {Name: "Refund form", FileState: "gone", Text: page("x")},
	} {
		if got := a.draws(work, one); got.status != 400 {
			t.Errorf("%s: status %d: %s", name, got.status, got.body)
		}
	}
	if len(a.chat(idea).Drawings) != 0 {
		t.Fatal("something was drawn")
	}
}

func TestTheOtherStatesFollowAfterTheYesAndKeepIt(t *testing.T) {
	a, idea := toLook(t)
	a.yes(contracts.DecisionKindLook)
	asked := a.chat(idea).Messages
	if len(asked) != 1 || asked[0].ByApp == nil || len(*asked[0].PointsAt) != 2 {
		t.Fatalf("%+v", asked)
	}
	work := a.takesDrawing()
	if !strings.Contains(work.Drawing.About, "“Refund form” is signed.") {
		t.Fatal(work.Drawing.About)
	}
	want[contracts.Message](t, a.draws(work, contracts.DrawnFile{Name: "Refund form", FileState: "empty", Text: page("Nothing yet")}), 200)
	got := a.isAt("Refund form", contracts.ScreenStateSigned, 1).Screen
	if got.Files.Empty == nil || got.Later == nil || !slices.Equal(*got.Later, []contracts.ScreenFileState{"empty"}) || got.Signature == nil {
		t.Fatalf("%+v", got)
	}
	if cards := a.cards(contracts.DecisionKindLook); len(cards) != 0 {
		t.Fatalf("%+v", cards)
	}
	// The same once it stands on disk, and when it is taken back.
	a.folder(a.token, map[string]string{formFile: "one", emptyFile: page("Nothing yet"), listFile: "one"})
	a.isAt("Refund form", contracts.ScreenStateSigned, 1)
	a.command("undo-drawing", undo(a.lastDrawing(idea)))
	if got := a.isAt("Refund form", contracts.ScreenStateSigned, 1).Screen; got.Files.Empty != nil || got.Later != nil {
		t.Fatalf("%+v", got)
	}
	// What the yes was for is something else.
	a.asksDesigner(idea, "Change it")
	form := a.screen("Refund form").Screen
	a.command("change-screen-text", contracts.ChangeScreenTextCommand{
		CommandId: id(), ScreenId: form.Id, FileState: "main", Fingerprint: form.Files.Main.Fingerprint, Before: "one", After: "two",
	})
	a.isAt("Refund form", contracts.ScreenStateInReview, 2)
}

func TestATextIsChangedByHand(t *testing.T) {
	a, _ := toLook(t)
	ishaan := a.joins("ishaan", contracts.RoleDesign)
	a.joins("kavya", contracts.RoleDeveloper)
	html := "<title>Save</title><script>Save</script><p class=\"a\"> Save </p><b>Save</b><i>Fish &amp; chips</i>"
	a.folder(a.token, map[string]string{formFile: html, listFile: "one"})
	form := a.screen("Refund form").Screen
	cmd := contracts.ChangeScreenTextCommand{
		CommandId: id(), ScreenId: form.Id, FileState: "main", Fingerprint: form.Files.Main.Fingerprint, Before: "Save", Nth: 1, After: "<Keep>",
	}
	refused(t, a.as("kavya", "POST", "/commands/change-screen-text", cmd), 403, contracts.ErrorCodeNotAllowed)
	want[contracts.CommandAnswer](t, a.as("ishaan", "POST", "/commands/change-screen-text", cmd), 200)
	writes := want[[]contracts.DesignWrite](t, a.send("GET", "/designs/writes", nil), 200)
	if got := a.screen("Refund form").Changed; got == nil || len(*got) != 1 || (*got)[0].Text != "<Keep>" || (*got)[0].Nth != 0 {
		t.Fatalf("%+v", got)
	}
	if now := strings.Replace(html, "<b>Save</b>", "<b>&lt;Keep&gt;</b>", 1); len(writes) != 1 || *writes[0].Text != now {
		t.Fatalf("%+v", writes)
	}
	cmd.CommandId = id()
	refused(t, a.as("ishaan", "POST", "/commands/change-screen-text", cmd), 409, contracts.ErrorCodeOutOfDate)
	// Who changed it has made it, so somebody else says yes.
	if got := a.screen("Refund form").Screen; got.AuthorId == nil || *got.AuthorId != ishaan.Id {
		t.Fatalf("%+v", got)
	}
	refused(t, a.as("ishaan", "POST", "/commands/decide", seen(a.card(contracts.DecisionKindLook))), 403, contracts.ErrorCodeNotAllowed)
	cmd.Fingerprint, cmd.Before = a.screen("Refund form").Screen.Files.Main.Fingerprint, "Fish & chips"
	cmd.Nth, cmd.CommandId = 0, id()
	want[contracts.CommandAnswer](t, a.as("ishaan", "POST", "/commands/change-screen-text", cmd), 200)
}

func TestAFileThatShowsNothingIsBroken(t *testing.T) {
	a, _ := toLook(t)
	for text, broken := range map[string]bool{
		"<style>p{}</style><div>  </div>": true, "<div id=root></div><script>run()</script>": true, "<p>Hello</p>": false,
		"<svg></svg>": false,
	} {
		a.folder(a.token, map[string]string{formFile: text, listFile: "one"})
		if got := a.screen("Refund form").Screen.Files.Main; (got.Broken != nil) != broken {
			t.Errorf("%s: %+v", text, got)
		}
	}
}

func TestTheStageDrawsTheKeyScreens(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{
		{Id: "S1", Name: "Refund form", Change: contracts.MapRowChangeNew, Why: "Asked for", Under: ptr("M1")},
	}
	a.maps(&rows, &[]contracts.MenuScreen{{Id: "M1", Name: "Refunds"}})
	idea := a.started("Money back")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	d := a.until(contracts.StageKeyScreens)
	result := a.result(d)
	result.Drawn = &[]contracts.DrawnFile{{Name: "Refund form", FileState: "main", Text: page("Refund")}}
	a.handIn(d, result)
	a.work()
	form := a.isAt("Refund form", contracts.ScreenStateInReview, 1).Screen
	if form.Files.Main.File != formFile || form.AuthorId != nil || !slices.Equal(a.writes(), []string{formFile}) {
		t.Fatalf("%+v", form)
	}
	card := a.card(contracts.DecisionKindLook)
	if !slices.ContainsFunc(card.Versions, func(v contracts.DocumentRef) bool { return v.DocumentId == form.Id }) {
		t.Fatalf("%+v", card)
	}
	if one := a.lastDrawing(idea); one.JobId == nil || *one.JobId != d.Job.Id {
		t.Fatalf("%+v", one)
	}
}

func TestOnlyWhoMayEditDesignsAsksTheDesigner(t *testing.T) {
	a, idea := toLook(t)
	a.joins("kavya", contracts.RoleDeveloper)
	refused(t, a.as("kavya", "POST", "/commands/ask-designer", contracts.AskDesignerCommand{CommandId: id(), IdeaId: idea.Id, Text: "Red"}),
		403, contracts.ErrorCodeNotAllowed)
	// This role does not see ideas before they are split.
	refused(t, a.as("kavya", "GET", "/ideas/"+idea.Id+"/design-chat", nil), 403, contracts.ErrorCodeNotAllowed)
	refused(t, a.as("kavya", "GET", "/designs/writes", nil), 403, contracts.ErrorCodeNotAllowed)
}
