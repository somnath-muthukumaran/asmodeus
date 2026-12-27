package api

import (
	"bytes"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func newChat(text string) contracts.NewChat { return contracts.NewChat{CommandId: id(), Text: &text} }

func (e *env) messages(chat string) []contracts.Message {
	e.t.Helper()
	return want[[]contracts.Message](e.t, e.send("GET", "/chats/"+chat+"/messages", nil), 200)
}

func (e *env) chats() []contracts.Chat {
	e.t.Helper()
	return want[[]contracts.Chat](e.t, e.send("GET", "/chats", nil), 200)
}

func TestAChatIsKeptOnce(t *testing.T) {
	e := newEnv(t)
	body := newChat("  Why is the refund\nlate?  ")
	mode := contracts.AgentModeAskFirst
	body.Way = &contracts.MessageWay{Mode: &mode}
	first := want[contracts.Chat](t, e.send("POST", "/chats", body), 201)
	again := want[contracts.Chat](t, e.send("POST", "/chats", body), 201)
	if first.Id != again.Id || len(e.chats()) != 1 || first.Title != "Why is the refund late?" || !first.Private {
		t.Errorf("%+v\n%+v", first, again)
	}
	other := body
	other.Text = new("Something else")
	if r := e.send("POST", "/chats", other); r.status == 201 {
		t.Error("the same id with other content made something")
	}

	reply := contracts.NewMessage{CommandId: id(), Text: new("And the second one?")}
	one := want[contracts.Message](t, e.send("POST", "/chats/"+first.Id+"/messages", reply), 201)
	e.restart()
	two := want[contracts.Message](t, e.send("POST", "/chats/"+first.Id+"/messages", reply), 201)
	all := e.messages(first.Id)
	if one.Id != two.Id || len(all) != 2 || all[1].Id != one.Id || *all[0].Way.Mode != mode || e.chats()[0].Last != *reply.Text {
		t.Errorf("%+v", all)
	}
	for _, empty := range []contracts.NewMessage{{CommandId: id(), Text: new(" \n")}, {CommandId: id()}, {CommandId: id(), Text: new(strings.Repeat("a", 20_001))}} {
		refused(t, e.send("POST", "/chats/"+first.Id+"/messages", empty), 400, "invalid")
	}
	model := "x"
	refused(t, e.send("POST", "/chats/"+first.Id+"/messages",
		contracts.NewMessage{CommandId: id(), Text: new("a"), Way: &contracts.MessageWay{Model: &model}}), 400, "invalid")
	if len(e.messages(first.Id)) != 2 {
		t.Error("a refused message was kept")
	}
}

func TestAKeyInAMessageIsNeverKept(t *testing.T) {
	e := newEnv(t)
	key := "ghp_" + strings.Repeat("aB3", 12)
	chat := want[contracts.Chat](t, e.send("POST", "/chats", newChat(key+" does not work")), 201)
	one := e.messages(chat.Id)[0]
	r := e.send("PATCH", "/messages/"+one.Id, contracts.MessageChange{Revision: one.Revision, Text: "Now " + key})
	changed := want[contracts.Message](t, r, 200)
	chat = e.chats()[0]
	named := e.send("PATCH", "/chats/"+chat.Id, contracts.ChatChange{Revision: chat.Revision, Title: &key})
	for _, body := range [][]byte{
		r.body, named.body, e.send("GET", "/chats", nil).body, e.send("GET", "/events?after=0", nil).body,
	} {
		if bytes.Contains(body, []byte("aB3aB3")) {
			t.Errorf("%s", body)
		}
	}
	if changed.Text != "Now [covered]" || changed.EditedAt == nil || chat.Last != "Now [covered]" {
		t.Errorf("%+v %+v", changed, chat)
	}
}

func TestOnlyTheOwnLastMessageIsChanged(t *testing.T) {
	e := newEnv(t)
	chat := want[contracts.Chat](t, e.send("POST", "/chats", newChat("One")), 201)
	want[contracts.Message](t, e.send("POST", "/chats/"+chat.Id+"/messages", contracts.NewMessage{CommandId: id(), Text: new("Two")}), 201)
	all := e.messages(chat.Id)
	refused(t, e.send("PATCH", "/messages/"+all[0].Id, contracts.MessageChange{Revision: all[0].Revision, Text: "1"}), 409, "wrong_step")
	refused(t, e.send("PATCH", "/messages/"+all[1].Id, contracts.MessageChange{Revision: all[1].Revision, Text: " "}), 400, "invalid")
	want[contracts.Message](t, e.send("PATCH", "/messages/"+all[1].Id, contracts.MessageChange{Revision: all[1].Revision, Text: "2"}), 200)
	if r := e.send("PATCH", "/messages/"+all[1].Id, contracts.MessageChange{Revision: all[1].Revision, Text: "3"}); r.status != 409 {
		t.Errorf("an old revision: %d", r.status)
	}
}

// Hidden is off the list and still there. Deleted is gone, with its files.
func TestHideAndDeleteAChat(t *testing.T) {
	e := newEnv(t)
	file := e.attach("person", e.me.Id, "bill.txt", "the bill", true)
	body := contracts.NewChat{CommandId: id()}
	body.AttachmentIds = &[]string{file.Id}
	chat := want[contracts.Chat](t, e.send("POST", "/chats", body), 201)
	if m := e.messages(chat.Id)[0]; chat.Title != "bill.txt" || m.Files == nil || (*m.Files)[0] != "bill.txt" {
		t.Errorf("%+v %+v", chat, m)
	}
	if kept := e.attached("chat", chat.Id); len(kept) != 1 || len(e.attached("person", e.me.Id)) != 0 {
		t.Errorf("%+v", kept)
	}
	yes := true
	chat = want[contracts.Chat](t, e.send("PATCH", "/chats/"+chat.Id, contracts.ChatChange{Revision: chat.Revision, Hidden: &yes}), 200)
	if len(e.chats()) != 0 {
		t.Error("still on the list")
	}
	want[contracts.Message](t, e.send("POST", "/chats/"+chat.Id+"/messages", contracts.NewMessage{CommandId: id(), Text: new("Again")}), 201)
	if len(e.chats()) != 1 {
		t.Error("a new message brings it back")
	}

	if r := e.send("DELETE", "/chats/"+chat.Id, nil); r.status != 204 {
		t.Fatal(r.status, string(r.body))
	}
	for _, path := range []string{"/chats/" + chat.Id, "/chats/" + chat.Id + "/messages", "/attachments/" + file.Id + "/file"} {
		refused(t, e.send("GET", path, nil), 404, "not_found")
	}
	if len(e.chats()) != 0 || e.onDisk() != 0 {
		t.Error("something is left")
	}

	inApp := newChat("About the app")
	inApp.AppId = &e.app.Id
	chat = want[contracts.Chat](t, e.send("POST", "/chats", inApp), 201)
	if chat.Private {
		t.Error("private in an app")
	}
	refused(t, e.send("DELETE", "/chats/"+chat.Id, nil), 409, "wrong_step")
}

// Nobody reads, changes or even hears of the chat of another person. That holds
// for an Owner too.
func TestAChatIsOnlyForItsPerson(t *testing.T) {
	e := newTeam(t)
	file := want[contracts.Attachment](t, e.as("developer", "POST", "/attachments/link", contracts.NewLink{
		ItemKind: "person", ItemId: e.people["developer"].Id, Link: "a.com", ForAgent: true}), 201)
	body := newChat("My salary")
	body.AttachmentIds = &[]string{file.Id}
	// Something kept by another person cannot be taken into the own chat.
	refused(t, e.as("qa", "POST", "/chats", body), 403, "not_allowed")
	chat := want[contracts.Chat](t, e.as("developer", "POST", "/chats", body), 201)
	message := want[[]contracts.Message](t, e.as("developer", "GET", "/chats/"+chat.Id+"/messages", nil), 200)[0]
	yes := true
	for _, role := range []contracts.Role{"owner", "admin", "lead", "qa"} {
		if list := want[[]contracts.Chat](t, e.as(role, "GET", "/chats", nil), 200); len(list) != 0 {
			t.Errorf("%s: %+v", role, list)
		}
		for _, r := range []response{
			e.as(role, "GET", "/chats/"+chat.Id, nil),
			e.as(role, "GET", "/chats/"+chat.Id+"/messages", nil),
			e.as(role, "POST", "/chats/"+chat.Id+"/messages", contracts.NewMessage{CommandId: id(), Text: new("Hi")}),
			e.as(role, "PATCH", "/chats/"+chat.Id, contracts.ChatChange{Revision: chat.Revision, Hidden: &yes}),
			e.as(role, "DELETE", "/chats/"+chat.Id, nil),
			e.as(role, "PATCH", "/messages/"+message.Id, contracts.MessageChange{Revision: message.Revision, Text: "x"}),
			e.as(role, "GET", listPath("chat", chat.Id), nil),
			e.as(role, "GET", "/attachments/"+file.Id+"/file", nil),
			e.as(role, "POST", "/attachments/link", contracts.NewLink{ItemKind: "chat", ItemId: chat.Id, Link: "b.com", ForAgent: true}),
		} {
			refused(t, r, 404, "not_found")
		}
		events := e.as(role, "GET", "/events?after=0", nil)
		for _, hidden := range []string{chat.Id, message.Id, file.Id} {
			if events.status != 200 || bytes.Contains(events.body, []byte(hidden)) {
				t.Errorf("%s hears of it: %d", role, events.status)
			}
		}
	}
	if own := e.as("developer", "GET", "/events?after=0", nil); !bytes.Contains(own.body, []byte(chat.Id)) {
		t.Error("the person does not hear of the own chat")
	}
}

// The runner reads a file only with the token of a running job of its item, and
// only one that is for the agent.
func TestTheFileOfAJob(t *testing.T) {
	e := newEnv(t)
	idea, other := e.idea("Refunds"), e.idea("Others")
	file := e.attach("idea", idea.Id, "wishes.txt", "red", true)
	private := e.attach("idea", idea.Id, "salaries.txt", "b", false)
	foreign := e.attach("idea", other.Id, "other.txt", "c", true)
	e.begin("idea", idea.Id)
	taken := e.take("mac")
	get := func(file, token string) response {
		return e.send("GET", "/jobs/"+taken.Job.Id+"/file?attachmentId="+file, nil, "Job-Token", token)
	}
	if r := get(file.Id, taken.Token); r.status != 200 || string(r.body) != "red" {
		t.Fatal(r.status, string(r.body))
	}
	for _, id := range []string{private.Id, foreign.Id, "nothing"} {
		refused(t, get(id, taken.Token), 404, "not_found")
	}
	refused(t, get("", taken.Token), 400, "invalid")
	if r := get(file.Id, "wrong"); r.status < 400 || bytes.Contains(r.body, []byte("red")) {
		t.Error(r.status, string(r.body))
	}
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/hand-in", handInCommand(taken), "Job-Token", taken.Token), 200)
	if r := get(file.Id, taken.Token); r.status < 400 {
		t.Error("the job has ended", r.status)
	}
}
