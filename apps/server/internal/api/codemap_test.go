package api

import (
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func codeMap(area string) *contracts.CodeMap {
	return &contracts.CodeMap{
		Parts:   []contracts.MapPart{{Name: "Shop", About: "Sells pots.", Place: ptr("apps/shop")}},
		Areas:   []contracts.MapPart{{Name: area, About: "Buying and sending."}},
		Screens: []contracts.MenuScreen{{Id: "M7", Name: "Pots"}, {Id: "M8", Name: "One pot", Under: ptr("M7")}},
	}
}

func (e *env) reading() contracts.CodeReading {
	e.t.Helper()
	return want[contracts.CodeReading](e.t, e.send("GET", "/apps/"+e.app.Id+"/map", nil), 200)
}

func TestTheCodeIsReadForAFirstMap(t *testing.T) {
	e := newTeam(t)
	place := "/apps/" + e.app.Id + "/map"
	app := testkit.Get[contracts.App](t, e.store, e.app.Id)
	app.AskBeforeWork = ptr(true)
	testkit.Save(t, e.store, &app)
	if now := e.reading(); now.Waits == nil || !now.Needed {
		t.Fatalf("without a tool: %+v", now)
	}
	e.toolsHere(readyTool("claude", "claude-sonnet-5", "claude-sonnet-5"))
	now := e.reading()
	if now.Waits != nil || now.Work == nil || now.Work.Model != "claude-sonnet-5" || now.ReadPrice == nil || now.ReadPrice.High <= 0 || now.ChatId != nil {
		t.Fatalf("%+v", now)
	}
	read := func() response { return e.send("POST", place+"/read", contracts.ReadCode{CommandId: id()}) }
	// Nothing is read before the yes to tool and model.
	refused(t, read(), 409, contracts.ErrorCodeWrongStep)
	app = testkit.Get[contracts.App](t, e.store, e.app.Id)
	app.AskBeforeWork = nil
	testkit.Save(t, e.store, &app)

	c := want[contracts.Chat](t, read(), 200)
	if again := want[contracts.Chat](t, read(), 200); again.Id != c.Id {
		t.Fatal("a second reading began")
	}
	for _, one := range want[[]contracts.Chat](t, e.send("GET", "/chats", nil), 200) {
		if one.Id == c.Id {
			t.Fatal("it is in the list of chats")
		}
	}
	w := e.taken()
	if w.Step != "mapping" || len(w.Repositories) == 0 || w.Map != nil || !strings.Contains(w.Instructions, "Reading existing code") {
		t.Fatalf("%+v", w)
	}
	progress := func(token string) response {
		return e.send("PUT", "/messages/"+w.MessageId+"/progress", contracts.ReadSoFar{Files: ptr(12)}, "Job-Token", token)
	}
	refused(t, progress("wrong"), 403, contracts.ErrorCodeNotAllowed)
	if r := progress(w.Token); r.status != 204 {
		t.Fatal(r.status, string(r.body))
	}
	if m := e.messages(c.Id)[0]; m.ReadSoFar == nil || *m.ReadSoFar.Files != 12 || m.ReadSoFar.Agreements == nil {
		t.Fatalf("%+v", m.ReadSoFar)
	}

	// Stopped, nothing is left of it.
	want[contracts.Message](t, e.send("POST", "/messages/"+w.MessageId+"/stop", nil), 200)
	if now := e.reading(); now.ChatId != nil || now.Map != nil {
		t.Fatalf("%+v", now)
	}
	refused(t, progress(w.Token), 403, contracts.ErrorCodeNotAllowed)

	c = want[contracts.Chat](t, read(), 200)
	questions := []contracts.AgentQuestion{{Text: "Order or purchase?", Answers: []string{"Order", "Purchase"}}}
	want[contracts.Message](t, e.handIn(e.taken(), contracts.MessageAnswer{Map: codeMap("Orders"), Questions: &questions}), 200)
	all := e.messages(c.Id)
	first := all[len(all)-1]
	if first.Map == nil || first.Questions == nil || len(*first.Questions) != 1 || *first.Map.Found.Screens != 2 {
		t.Fatalf("%+v", first)
	}
	if app := testkit.Get[contracts.App](t, e.store, e.app.Id); app.Map != nil || app.Menu != nil {
		t.Fatal("kept before the yes")
	}
	keep := func(m contracts.Message) response {
		return e.send("POST", place, contracts.KeepCodeMap{MessageId: m.Id, Answers: []contracts.AnsweredQuestion{{Question: "Order or purchase?", Answer: "Order"}}})
	}

	// The person wants something changed.
	want[contracts.Message](t, e.send("POST", "/chats/"+c.Id+"/messages", contracts.NewMessage{CommandId: id(), Text: ptr("Call it Sales")}), 201)
	refused(t, keep(first), 409, contracts.ErrorCodeOutOfDate)
	w = e.taken()
	if w.Text != "Call it Sales" || w.Map == nil || w.Map.Areas[0].Name != "Orders" || len(w.Earlier) != 0 {
		t.Fatalf("%+v", w)
	}
	want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Map: codeMap("Sales")}), 200)
	all = e.messages(c.Id)
	last := all[len(all)-1]
	refused(t, e.as("lead", "POST", place, contracts.KeepCodeMap{MessageId: last.Id, Answers: []contracts.AnsweredQuestion{}}), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.send("POST", place, contracts.KeepCodeMap{MessageId: all[0].Id, Answers: []contracts.AnsweredQuestion{}}), 400, contracts.ErrorCodeInvalid)
	// A change that is stopped leaves the map as it was.
	want[contracts.Message](t, e.send("POST", "/chats/"+c.Id+"/messages", contracts.NewMessage{CommandId: id(), Text: ptr("Call it Shop")}), 201)
	want[contracts.Message](t, e.send("POST", "/messages/"+e.taken().MessageId+"/stop", nil), 200)
	if now := e.reading(); now.ChatId == nil || *now.ChatId != c.Id {
		t.Fatalf("%+v", now)
	}
	if now := want[contracts.CodeReading](t, keep(last), 200); now.ChatId != nil || now.Map == nil || now.Map.Areas[0].Name != "Sales" {
		t.Fatalf("%+v", now)
	}
	app = testkit.Get[contracts.App](t, e.store, e.app.Id)
	if menu := *app.Menu; len(menu) != 2 || menu[1].Name != "One pot" || *menu[1].Under != menu[0].Id {
		t.Fatalf("%+v", menu)
	}
}

// Every agent reads it from then on.
func TestAgentsReadTheMap(t *testing.T) {
	a := newAgents(t, "production")
	a.split()
	d := a.until(contracts.StageKeyBuild)
	if got := a.material(d).Knowledge; len(got) != 0 {
		t.Fatalf("%+v", got)
	}
	app := testkit.Get[contracts.App](t, a.store, a.app.Id)
	one := codeMap("Sales")
	app.Map = &contracts.AppMap{Parts: one.Parts, Areas: one.Areas, Answers: []contracts.AnsweredQuestion{{Question: "Order or purchase?", Answer: "Order"}}}
	testkit.Save(t, a.store, &app)
	got := a.material(d).Knowledge
	if len(got) != 1 {
		t.Fatalf("%+v", got)
	}
	for _, words := range []string{"Order or purchase? Order", "Sales", "Shop (apps/shop): Sells pots."} {
		if !strings.Contains(got[0].Text, words) {
			t.Error(words, "is missing in", got[0].Text)
		}
	}
}

func TestAMapThatMakesNoSense(t *testing.T) {
	loop := codeMap("Orders")
	loop.Screens[0].Under = ptr("M8")
	empty := codeMap("Orders")
	empty.Areas = []contracts.MapPart{}
	for name, one := range map[string]*contracts.CodeMap{"none": nil, "a circle": loop, "no area": empty} {
		e := newEnv(t)
		e.toolsHere(readyTool("claude", "claude-sonnet-5", "claude-sonnet-5"))
		c := want[contracts.Chat](t, e.send("POST", "/apps/"+e.app.Id+"/map/read", contracts.ReadCode{CommandId: id()}), 200)
		want[contracts.Message](t, e.handIn(e.taken(), contracts.MessageAnswer{Map: one}), 200)
		all := e.messages(c.Id)
		if len(all) != 1 || *all[0].Step != contracts.MessageStepFailed {
			t.Errorf("%s: %+v", name, all)
		}
		if now := e.reading(); now.ChatId == nil {
			t.Errorf("%s: the reading is gone", name)
		}
	}
}
