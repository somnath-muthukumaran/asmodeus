package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

var toolHere = []contracts.ToolHere{{Tool: "opencode", Ready: true, Models: &struct {
	Small    *string `json:"small,omitempty"`
	Standard *string `json:"standard,omitempty"`
	Strong   *string `json:"strong,omitempty"`
}{Small: ptr("tiny"), Standard: ptr("usual")}}}

func takeBody() contracts.TakeMessage {
	return contracts.TakeMessage{Versions: takeCommand("mac").Versions, Tools: toolHere}
}

// begun starts a chat, in the app unless it is loose.
func (e *env) begun(text string, loose bool) contracts.Chat {
	e.t.Helper()
	body := newChat(text)
	if !loose {
		body.AppId = &e.app.Id
	}
	return want[contracts.Chat](e.t, e.send("POST", "/chats", body), 201)
}

func (e *env) taken() contracts.MessageWork {
	e.t.Helper()
	return want[contracts.MessageWork](e.t, e.send("POST", "/messages/take", takeBody()), 200)
}

func (e *env) nothingWaits() {
	e.t.Helper()
	if r := e.send("POST", "/messages/take", takeBody()); r.status != 204 {
		e.t.Fatalf("%d %s", r.status, r.body)
	}
}

func (e *env) handIn(w contracts.MessageWork, body contracts.MessageAnswer) response {
	if body.Usage == nil {
		body.Usage = []contracts.Usage{}
	}
	return e.send("POST", "/messages/"+w.MessageId+"/answer", body, "Job-Token", w.Token)
}

func sorted(kind contracts.WishKind, understood string, risks ...contracts.RiskKind) contracts.SortedWish {
	if risks == nil {
		risks = []contracts.RiskKind{}
	}
	return contracts.SortedWish{Kind: kind, Understood: understood, Risks: risks, Sure: true}
}

// understood lets an agent read the next message, and gives what it answered.
func (e *env) understood(wishes ...contracts.SortedWish) contracts.Message {
	e.t.Helper()
	w := e.taken()
	one := want[contracts.Message](e.t, e.handIn(w, contracts.MessageAnswer{Wishes: &wishes}), 200)
	all := e.messages(one.ChatId)
	return all[len(all)-1]
}

func wishBody(at int, answer contracts.WishAnswerAnswer) contracts.WishAnswer {
	return contracts.WishAnswer{CommandId: id(), Wish: at, Answer: answer}
}

func (e *env) made() int {
	return len(testkit.List[contracts.Ticket](e.t, e.store)) + len(testkit.List[contracts.Idea](e.t, e.store)) +
		len(testkit.List[contracts.Document](e.t, e.store)) + len(testkit.List[contracts.Decision](e.t, e.store)) +
		len(testkit.List[contracts.Job](e.t, e.store))
}

func TestNothingIsMadeBeforeTheYes(t *testing.T) {
	e := newEnv(t)
	chat := e.begun("Fix the typo “Adress”, and add an export of all orders.", false)
	w := e.taken()
	if w.Step != "reading" || w.Tool != "opencode" || w.Model != "tiny" || !strings.Contains(w.Instructions, "quick_fix") || len(w.Repositories) != 0 {
		t.Errorf("%s %s %s %d", w.Step, w.Tool, w.Model, len(w.Repositories))
	}
	e.nothingWaits()
	numbers := e.latest()
	wishes := []contracts.SortedWish{sorted("quick_fix", "Fix the typo “Adress”."), sorted("clear_change", "Add an export of all orders.")}
	answered := want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Wishes: &wishes}), 200)
	// Sent twice, the first one stays.
	want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Wishes: &wishes}), 200)
	all := e.messages(chat.Id)
	if *answered.Step != "done" || len(all) != 2 || all[1].PersonId != nil || !strings.HasPrefix(all[1].Text, "I read two wishes.") {
		t.Fatalf("%+v", all)
	}
	for _, wish := range *all[1].Wishes {
		if wish.State != "open" || wish.Range == nil || wish.Range.High <= 0 || wish.Yeses == nil || *wish.Yeses < 1 || wish.ItemId != nil {
			t.Errorf("%+v", wish)
		}
	}
	if e.made() != 0 || e.latest() == numbers {
		t.Fatal("something exists before the yes")
	}

	yes := wishBody(0, "yes")
	first := want[contracts.Message](t, e.send("POST", "/messages/"+all[1].Id+"/wish", yes), 200)
	want[contracts.Message](t, e.send("POST", "/messages/"+all[1].Id+"/wish", yes), 200)
	tickets := testkit.List[contracts.Ticket](t, e.store)
	wish := (*first.Wishes)[0]
	// What was only looked at did not use up a number.
	if len(tickets) != 1 || wish.State != "started" || *wish.ItemId != tickets[0].Id || *wish.ItemNumber != tickets[0].Number ||
		!strings.HasSuffix(tickets[0].Number, "-1") || *tickets[0].Path != "quick_fix" {
		t.Fatalf("%+v %+v", tickets, wish)
	}
	if len(testkit.List[contracts.Job](t, e.store)) == 0 {
		t.Error("the quick fix did not start")
	}
	refused(t, e.send("POST", "/messages/"+all[1].Id+"/wish", wishBody(0, "yes")), 409, "wrong_step")
	// The message has another wish in it, so it stays in the chat.
	if words := e.firstWords(tickets[0].Id); len(words) != 0 {
		t.Fatal(words)
	}
	part := wishBody(1, "yes")
	part.Until = ptr(contracts.IdeaUntilPlanPrice)
	other := want[contracts.Message](t, e.send("POST", "/messages/"+all[1].Id+"/wish", part), 200)
	ideas := testkit.List[contracts.Idea](t, e.store)
	if len(ideas) != 1 || *ideas[0].Path != "clear_change" || *ideas[0].Until != "plan_price" || (*other.Wishes)[1].State != "started" {
		t.Fatalf("%+v", ideas)
	}
}

// firstWords are the messages of people in the talk of a ticket.
func (e *env) firstWords(ticket string) []string {
	var all []string
	for _, entry := range want[contracts.ItemConversation](e.t, e.send("GET", "/tickets/"+ticket+"/conversation", nil), 200).Entries {
		if entry.Message != nil && entry.Message.PersonId != nil {
			all = append(all, entry.Message.Text)
		}
	}
	return all
}

// The talk of a ticket begins with the words that it was made from.
func TestTheTalkBeginsWithTheWish(t *testing.T) {
	e := newEnv(t)
	e.begun("Add a counter to the page", false)
	m := e.understood(sorted("quick_fix", "Add a **counter** to `page.html`"))
	want[contracts.Message](t, e.send("POST", "/messages/"+m.Id+"/wish", wishBody(0, "yes")), 200)
	ticket := testkit.List[contracts.Ticket](t, e.store)[0]
	if ticket.Title != "Add a counter to page.html" {
		t.Fatal(ticket.Title)
	}
	words := e.firstWords(ticket.Id)
	if len(words) != 1 || words[0] != e.messages(m.ChatId)[0].Text {
		t.Fatal(words)
	}
}

// Each kind of misreading is put right with one press.
func TestAWrongReadingIsCorrected(t *testing.T) {
	e := newEnv(t)
	e.begun("A filter for the list", false)
	m := e.understood(sorted("idea", "A filter for the list"))
	small := wishBody(0, "yes")
	small.Kind = ptr(contracts.WishKindQuickFix)
	m = want[contracts.Message](t, e.send("POST", "/messages/"+m.Id+"/wish", small), 200)
	if w := (*m.Wishes)[0]; w.Kind != "quick_fix" || w.State != "started" {
		t.Errorf("%+v", w)
	}

	e.begun("Change the tax rate", false)
	m = e.understood(sorted("quick_fix", "Change the tax rate", "money"))
	if w := (*m.Wishes)[0]; w.Kind != "clear_change" {
		t.Errorf("risky work as %s", w.Kind)
	}
	small.CommandId = id()
	refused(t, e.send("POST", "/messages/"+m.Id+"/wish", small), 409, "wrong_step")

	// It was a question after all, and the other way round.
	e.begun("Say how the tax works", false)
	m = e.understood(sorted("clear_change", "Say how the tax works"))
	ask := wishBody(0, "read_as")
	ask.Kind = ptr(contracts.WishKindQuestion)
	want[contracts.Message](t, e.send("POST", "/messages/"+m.Id+"/wish", ask), 200)
	w := e.taken()
	if w.Step != "answering" || w.Model != "usual" {
		t.Fatalf("%s %s", w.Step, w.Model)
	}
	one := want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Text: ptr("It is worked out once.")}), 200)
	all := e.messages(one.ChatId)
	last := all[len(all)-1]
	if !*last.NothingChanged || (*last.Wishes)[0].State != "answered" {
		t.Fatalf("%+v", last)
	}
	before := e.made()
	change := wishBody(0, "read_as")
	change.Kind = ptr(contracts.WishKindQuickFix)
	last = want[contracts.Message](t, e.send("POST", "/messages/"+last.Id+"/wish", change), 200)
	if w := (*last.Wishes)[0]; w.State != "open" || w.Range == nil || e.made() != before {
		t.Errorf("%+v", w)
	}
	want[contracts.Message](t, e.send("POST", "/messages/"+last.Id+"/wish", wishBody(0, "no")), 200)
	if e.made() != before {
		t.Error("a no made something")
	}
}

func TestAQuestionChangesNothing(t *testing.T) {
	e := newEnv(t)
	key := "sk-ant-" + strings.Repeat("aB3", 12)
	chat := e.begun("Who may see an invoice?", false)
	wishes := []contracts.SortedWish{sorted("question", "Who may see an invoice")}
	w := e.taken()
	want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Wishes: &wishes}), 200)
	if len(e.messages(chat.Id)) != 1 {
		t.Error("something was said before the answer")
	}
	next := e.taken()
	if next.Step != "answering" || len(next.Repositories) != 1 || next.Token == w.Token {
		t.Fatalf("%+v", next.Repositories)
	}
	refused(t, e.handIn(w, contracts.MessageAnswer{Text: ptr("old")}), 403, "not_allowed")
	usd := 0.25
	usage := []contracts.Usage{{Provider: "opencode", Model: "usual", Size: "standard", Input: 10, Output: 5, HowKnown: "reported", Usd: &usd}}
	want[contracts.Message](t, e.handIn(next, contracts.MessageAnswer{Text: ptr("People with the role. " + key), Usage: usage}), 200)
	all := e.messages(chat.Id)
	if len(all) != 2 || strings.Contains(all[1].Text, key) || !*all[1].NothingChanged || *all[1].AnswersId != all[0].Id || e.made() != 0 {
		t.Fatalf("%+v", all)
	}
	lines := e.lines()
	if len(lines) != 1 || lines[0].Stage != nil || lines[0].AppId != e.app.Id || lines[0].JobId != all[0].Id {
		t.Errorf("%+v", lines)
	}
	for _, by := range []string{"stage", "app", "job", "ticket"} {
		if got := e.costs("?by=" + by); got.Sum.Usd != usd {
			t.Errorf("%s %+v", by, got)
		}
	}
	e.nothingWaits()
}

func TestStopAndTryAgain(t *testing.T) {
	e := newEnv(t)
	chat := e.begun("Hello there", false)
	w := e.taken()
	stop, again := "/messages/"+w.MessageId+"/stop", "/messages/"+w.MessageId+"/again"
	refused(t, e.send("POST", again, nil), 409, "wrong_step")
	want[contracts.Message](t, e.send("POST", stop, nil), 200)
	want[contracts.Message](t, e.send("POST", stop, nil), 200)
	wishes := []contracts.SortedWish{sorted("idea", "Hello")}
	refused(t, e.handIn(w, contracts.MessageAnswer{Wishes: &wishes}), 403, "not_allowed")
	e.nothingWaits()
	want[contracts.Message](t, e.send("POST", again, nil), 200)
	w = e.taken()
	want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Failed: ptr("The tool ended.")}), 200)
	one := e.messages(chat.Id)[0]
	if *one.Step != "failed" || *one.NoAnswerBecause != "The tool ended." {
		t.Errorf("%+v", one)
	}
	refused(t, e.send("POST", stop, nil), 409, "wrong_step")
	want[contracts.Message](t, e.send("POST", again, nil), 200)
	none := takeBody()
	none.Tools = []contracts.ToolHere{}
	if r := e.send("POST", "/messages/take", none); r.status != 204 {
		t.Fatal(r.status)
	}
	if one := e.messages(chat.Id)[0]; *one.Step != "failed" || !strings.Contains(*one.NoAnswerBecause, "Your providers") {
		t.Errorf("%+v", one)
	}

	// An agent that was lost says so by itself.
	want[contracts.Message](t, e.send("POST", again, nil), 200)
	e.taken()
	e.offset.Add(int64(time.Hour))
	e.nothingWaits()
	if one := e.messages(chat.Id)[0]; *one.Step != "failed" || *one.NoAnswerBecause != "The agent stopped before it answered." {
		t.Errorf("%+v", one)
	}
}

func TestAChangedMessageIsReadAnew(t *testing.T) {
	e := newEnv(t)
	chat := e.begun("Fix the typo", false)
	first := e.understood(sorted("quick_fix", "Fix the typo"))
	own := e.messages(chat.Id)[0]
	own = want[contracts.Message](t, e.send("PATCH", "/messages/"+own.Id, contracts.MessageChange{Revision: own.Revision, Text: "Fix both typos"}), 200)
	if *own.Step != "waiting" || (*e.messages(chat.Id)[1].Wishes)[0].State != "thrown" {
		t.Errorf("%+v", own)
	}
	refused(t, e.send("POST", "/messages/"+first.Id+"/wish", wishBody(0, "yes")), 409, "wrong_step")
	second := e.understood(sorted("quick_fix", "Fix both typos"))
	want[contracts.Message](t, e.send("POST", "/messages/"+second.Id+"/wish", wishBody(0, "yes")), 200)
	own = e.messages(chat.Id)[0]
	refused(t, e.send("PATCH", "/messages/"+own.Id, contracts.MessageChange{Revision: own.Revision, Text: "No"}), 409, "wrong_step")
}

func TestABudgetAlsoHoldsForAnswers(t *testing.T) {
	e := newEnv(t)
	nothing := 0.0
	e.limits(contracts.Limits{MonthUSD: &nothing})
	chat := e.begun("Hello there", false)
	e.nothingWaits()
	if one := e.messages(chat.Id)[0]; *one.Step != "failed" || !strings.Contains(*one.NoAnswerBecause, "budget") {
		t.Errorf("%+v", one)
	}
}

func TestUrgentWorkGoesFirst(t *testing.T) {
	e := newEnv(t)
	early := e.ticket("")
	e.begin("ticket", early.Id)
	e.begun("Checkout is down", false)
	wish := sorted("quick_fix", "Checkout is down")
	wish.Urgent = ptr(true)
	m := e.understood(wish)
	m = want[contracts.Message](t, e.send("POST", "/messages/"+m.Id+"/wish", wishBody(0, "yes")), 200)
	urgent := *(*m.Wishes)[0].ItemId
	if d := e.take("mac"); d.StageRun.ItemId != urgent {
		t.Error("other work went first")
	}
	// No check is left out: it has the same way as any quick fix.
	if got := testkit.Get[contracts.Ticket](t, e.store, urgent); !*got.Urgent || *got.Path != "quick_fix" || *(*m.Wishes)[0].Yeses < 1 {
		t.Errorf("%+v", got)
	}
}

// A chat belongs to one person until they move it.
func TestAChatOfSomebodyElse(t *testing.T) {
	e := newTeam(t)
	text := "Fix the typo"
	body := newChat(text)
	chat := want[contracts.Chat](t, e.as("product", "POST", "/chats", body), 201)
	if want[contracts.MessageWaits](t, e.as("lead", "GET", "/messages/waiting", nil), 200).Waiting ||
		!want[contracts.MessageWaits](t, e.as("product", "GET", "/messages/waiting", nil), 200).Waiting {
		t.Error("the wrong person has a message that waits")
	}
	if r := e.as("lead", "POST", "/messages/take", takeBody()); r.status != 204 {
		t.Fatal("took the message of somebody else", string(r.body))
	}
	w := want[contracts.MessageWork](t, e.as("product", "POST", "/messages/take", takeBody()), 200)
	wishes := []contracts.SortedWish{sorted("quick_fix", text)}
	answer := contracts.MessageAnswer{Wishes: &wishes, Usage: []contracts.Usage{}}
	answerAs := func(role contracts.Role) response {
		before := e.token
		defer func() { e.token = before }()
		e.token = string(role)
		return e.send("POST", "/messages/"+w.MessageId+"/answer", answer, "Job-Token", w.Token)
	}
	refused(t, answerAs("lead"), 404, "not_found")
	want[contracts.Message](t, answerAs("product"), 200)
	all := want[[]contracts.Message](t, e.as("product", "GET", "/chats/"+chat.Id+"/messages", nil), 200)
	reply := all[1]
	if !strings.Contains(reply.Text, "in no app") || (*reply.Wishes)[0].Range != nil {
		t.Errorf("%+v", reply)
	}
	refused(t, e.as("product", "POST", "/messages/"+reply.Id+"/wish", wishBody(0, "yes")), 409, "wrong_step")

	move := contracts.MoveChat{CommandId: id(), AppId: e.app.Id}
	foreign := func(status int, code contracts.ErrorCode, role contracts.Role) {
		t.Helper()
		refused(t, e.as(role, "POST", "/chats/"+chat.Id+"/move", contracts.MoveChat{CommandId: id(), AppId: e.app.Id}), status, code)
		refused(t, e.as(role, "POST", "/messages/"+reply.Id+"/wish", wishBody(0, "yes")), status, code)
		refused(t, e.as(role, "POST", "/messages/"+w.MessageId+"/stop", nil), status, code)
		refused(t, e.as(role, "POST", "/messages/"+w.MessageId+"/again", nil), status, code)
		refused(t, e.as(role, "POST", "/chats/"+chat.Id+"/messages", contracts.NewMessage{CommandId: id(), Text: &text}), status, code)
		refused(t, e.as(role, "PATCH", "/chats/"+chat.Id, contracts.ChatChange{Revision: 1, Title: &text}), status, code)
		refused(t, e.as(role, "DELETE", "/chats/"+chat.Id, nil), status, code)
	}
	for _, role := range []contracts.Role{"owner", "admin", "lead", "qa"} {
		refused(t, e.as(role, "GET", "/chats/"+chat.Id, nil), 404, "not_found")
		foreign(404, "not_found", role)
	}
	moved := want[contracts.Chat](t, e.as("product", "POST", "/chats/"+chat.Id+"/move", move), 200)
	want[contracts.Chat](t, e.as("product", "POST", "/chats/"+chat.Id+"/move", move), 200)
	if moved.Private || !*moved.Shared || *moved.AppId != e.app.Id {
		t.Fatalf("%+v", moved)
	}
	refused(t, e.as("product", "POST", "/chats/"+chat.Id+"/move", contracts.MoveChat{CommandId: id(), AppId: e.app.Id}), 409, "wrong_step")
	refused(t, e.as("product", "DELETE", "/chats/"+chat.Id, nil), 409, "wrong_step")
	for _, role := range []contracts.Role{"owner", "admin", "lead", "qa"} {
		read := want[[]contracts.Message](t, e.as(role, "GET", "/chats/"+chat.Id+"/messages", nil), 200)
		// QA does not see costs.
		if priced := (*read[1].Wishes)[0].Range != nil; priced == (role == "qa") {
			t.Errorf("%s sees the price: %v", role, priced)
		}
		foreign(404, "not_found", role)
		if own := want[[]contracts.Chat](t, e.as(role, "GET", "/chats", nil), 200); len(own) != 0 {
			t.Errorf("%s has a chat of somebody else on the list", role)
		}
	}

	// A chat that began in an app stays with its person.
	body = newChat(text)
	body.AppId = &e.app.Id
	inApp := want[contracts.Chat](t, e.as("product", "POST", "/chats", body), 201)
	refused(t, e.as("lead", "GET", "/chats/"+inApp.Id, nil), 404, "not_found")
}

// Whoever may not start work asks the person who decides.
// A sentence of somebody who may not start ideas goes to whoever decides, and
// both go on with the same idea.
func TestASuggestionBecomesTheIdea(t *testing.T) {
	e := newTeam(t)
	owner := e.token
	defer func() { e.token = owner }()
	suggest := func() contracts.Idea {
		e.token = "developer"
		e.begun("Merchants should see why customers send things back", false)
		m := e.understood(sorted("idea", "Show the reasons for refunds"))
		wish := (*m.Wishes)[0]
		if wish.Range != nil || wish.Yeses == nil {
			t.Errorf("a price for somebody who sees none, or no yeses: %+v", wish)
		}
		m = want[contracts.Message](t, e.send("POST", "/messages/"+m.Id+"/wish", wishBody(0, "yes")), 200)
		wish = (*m.Wishes)[0]
		if wish.State != "sent" || *wish.ItemKind != contracts.ItemKindIdea {
			t.Fatalf("%+v", wish)
		}
		return testkit.Get[contracts.Idea](t, e.store, *wish.ItemId)
	}
	// Only who decides new ideas answers the card.
	decide := func(idea contracts.Idea, no string) {
		cards := slices.DeleteFunc(testkit.List[contracts.Decision](t, e.store), func(c contracts.Decision) bool { return c.ItemId != idea.Id })
		if len(cards) != 1 || cards[0].Kind != contracts.DecisionKindIdea || !strings.Contains(cards[0].Question, idea.Title) {
			t.Fatalf("%+v", cards)
		}
		card := cards[0].Id
		path, body := "/commands/decide", any(contracts.DecideCommand{
			CommandId: id(), DecisionId: card, Answer: "yes", Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{},
		})
		if no != "" {
			path, body = "/commands/send-back", contracts.SendBackCommand{
				CommandId: id(), DecisionId: card, Note: no, Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{},
			}
		}
		refused(t, e.as("developer", "POST", path, body), 403, "not_allowed")
		want[contracts.CommandAnswer](t, e.as("product", "POST", path, body), 200)
		want[contracts.CommandAnswer](t, e.as("product", "POST", "/commands/start-now", contracts.StartNowCommand{CommandId: id(), DecisionId: card}), 200)
	}

	idea := suggest()
	if idea.State != contracts.IdeaStateNew || *idea.Path != contracts.IdeaPathIdea || len(e.stageRuns("idea", idea.Id)) != 0 {
		t.Fatalf("%+v", idea)
	}
	decide(idea, "")
	for _, role := range []contracts.Role{"developer", "product"} {
		seen := want[contracts.Idea](t, e.as(role, "GET", "/ideas/"+idea.Id, nil), 200)
		if seen.State != contracts.IdeaStateDiscovery || seen.OwnerId != e.people["developer"].Id {
			t.Errorf("%s: %+v", role, seen)
		}
	}
	if len(e.stageRuns("idea", idea.Id)) == 0 {
		t.Error("nothing started")
	}

	other := suggest()
	decide(other, "We have this already.")
	if state := testkit.Get[contracts.Idea](t, e.store, other.Id).State; state != contracts.IdeaStateDeclined {
		t.Error(state)
	}
	for _, one := range want[contracts.IdeasProgress](t, e.as("developer", "GET", "/idea-progress", nil), 200).Ideas {
		if one.IdeaId == other.Id && (one.Why == nil || *one.Why != "We have this already.") {
			t.Errorf("nobody says why: %+v", one)
		}
	}
}

// Who may start ideas starts discovery with the yes.
func TestAYesStartsDiscovery(t *testing.T) {
	e := newEnv(t)
	e.begun("Merchants should see why customers send things back", false)
	m := e.understood(sorted("idea", "Show the reasons for refunds"))
	if len(testkit.List[contracts.Idea](t, e.store)) != 0 {
		t.Fatal("made before the yes")
	}
	body := wishBody(0, "yes")
	body.Until = ptr(contracts.IdeaUntilWhat)
	want[contracts.Message](t, e.send("POST", "/messages/"+m.Id+"/wish", body), 200)
	want[contracts.Message](t, e.send("POST", "/messages/"+m.Id+"/wish", body), 200)
	ideas := testkit.List[contracts.Idea](t, e.store)
	if len(ideas) != 1 || ideas[0].State != contracts.IdeaStateDiscovery || *ideas[0].Until != contracts.IdeaUntilWhat ||
		!strings.Contains(*ideas[0].Problem, "why customers send things back") {
		t.Fatalf("%+v", ideas)
	}
	if runs := e.stageRuns("idea", ideas[0].Id); len(runs) != 1 || runs[0].Stage != contracts.StageKeyDiscovery {
		t.Errorf("%+v", runs)
	}
}

func TestWorkOfSomebodyWhoMayNotStart(t *testing.T) {
	e := newTeam(t)
	for _, yes := range []bool{true, false} {
		body := contracts.TicketNew{
			CommandId: ptr(id()), AppId: e.app.Id, Title: "Wrong currency", Kind: "bug", Path: ptr(contracts.TicketPathQuickFix),
			Note: &contracts.NoteText{Text: "It shows dollars."}, HowBad: ptr(contracts.HowBadSmall), Begin: &yes,
		}
		body.Begin = ptr(true)
		ticket := want[contracts.Ticket](t, e.as("qa", "POST", "/tickets", body), 201)
		want[contracts.Ticket](t, e.as("qa", "POST", "/tickets", body), 201)
		var cards []contracts.Decision
		for _, c := range testkit.List[contracts.Decision](t, e.store) {
			if c.ItemId == ticket.Id {
				cards = append(cards, c)
			}
		}
		if len(cards) != 1 || cards[0].Kind != "bug" || !strings.Contains(cards[0].Question, "Wrong currency") || *ticket.HowBad != "small" ||
			len(e.stageRuns("ticket", ticket.Id)) != 0 {
			t.Fatalf("%+v %+v", cards, ticket)
		}
		refused(t, e.as("qa", "POST", "/commands/start", startCommand("ticket", ticket.Id)), 403, "not_allowed")
		if yes {
			decide := contracts.DecideCommand{CommandId: id(), DecisionId: cards[0].Id, Answer: "yes", Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{}}
			want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/decide", decide), 200)
			want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/start-now", contracts.StartNowCommand{CommandId: id(), DecisionId: cards[0].Id}), 200)
		} else {
			// A Lead who starts it by hand does not leave the card behind.
			want[contracts.CommandAnswer](t, e.as("lead", "POST", "/commands/start", startCommand("ticket", ticket.Id)), 200)
			if c := testkit.Get[contracts.Decision](t, e.store, cards[0].Id); c.State != "void" {
				t.Error(c.State)
			}
		}
		if len(e.stageRuns("ticket", ticket.Id)) == 0 {
			t.Error("nothing started")
		}
	}
	started := want[contracts.Ticket](t, e.as("lead", "POST", "/tickets", contracts.TicketNew{
		AppId: e.app.Id, Title: "Typo", Kind: "small_change", Path: ptr(contracts.TicketPathQuickFix), Note: &contracts.NoteText{Text: "Typo"}, Begin: ptr(true),
	}), 201)
	if len(e.stageRuns("ticket", started.Id)) == 0 {
		t.Error("the ticket of a lead did not start")
	}
}

func TestAReportedBugKeepsWhatCameWithIt(t *testing.T) {
	e := newTeam(t)
	release := want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: e.app.Id, Name: "1"}), 201)
	body := contracts.TicketNew{AppId: e.app.Id, Title: "Broken", Kind: "bug", ReleaseId: &release.Id}
	refused(t, e.as("qa", "POST", "/tickets", body), 403, "not_allowed")
	file := e.attach("person", e.me.Id, "log.txt", "the log", true)
	body.AttachmentIds = &[]string{file.Id}
	ticket := want[contracts.Ticket](t, e.send("POST", "/tickets", body), 201)
	if kept := e.attached("ticket", ticket.Id); *ticket.ReleaseId != release.Id || len(kept) != 1 || kept[0].Name != "log.txt" {
		t.Errorf("%+v %+v", ticket, kept)
	}
	// Nobody attaches the file that another person kept.
	file = e.attach("person", e.me.Id, "mine.txt", "mine", true)
	refused(t, e.as("lead", "POST", "/tickets", contracts.TicketNew{AppId: e.app.Id, Title: "x", Kind: "bug", AttachmentIds: &[]string{file.Id}}), 403, "not_allowed")

	from := e.ticketOf("lead")
	refused(t, e.send("POST", "/tickets", contracts.TicketNew{AppId: e.app.Id, Title: "x", Kind: "bug", CameFromId: &from.Id}), 400, "invalid")
	testkit.Save(t, e.store, &contracts.Task{
		Number: "1", TicketId: from.Id, Part: "backend", RepositoryId: "r", Files: []string{"src/refund-email.ts"}, DependsOnIds: []string{},
		AgreementIds: []string{}, State: "not_started", Flags: []contracts.Flag{},
	})
	ask := contracts.TicketOriginQuestion{AppId: e.app.Id, Text: "Error in Refund-Email.ts, line 3"}
	if got := want[contracts.TicketOrigin](t, e.as("qa", "POST", "/tickets/origin", ask), 200); got.TicketId != nil {
		t.Errorf("not in main yet: %+v", got)
	}
	from = testkit.Get[contracts.Ticket](t, e.store, from.Id)
	for _, state := range []contracts.TicketState{"dev_plan", "in_dev", "in_review", "in_test", "ready_to_release"} {
		from.State = state
		testkit.Save(t, e.store, &from)
	}
	got := want[contracts.TicketOrigin](t, e.as("qa", "POST", "/tickets/origin", ask), 200)
	if got.TicketId == nil || *got.TicketId != from.Id || len(got.Names) != 1 || got.Names[0] != "refund-email.ts" {
		t.Fatalf("%+v", got)
	}
	bug := want[contracts.Ticket](t, e.as("qa", "POST", "/tickets", contracts.TicketNew{AppId: e.app.Id, Title: "x", Kind: "bug", CameFromId: got.TicketId}), 201)
	if *bug.CameFromId != from.Id {
		t.Errorf("%+v", bug)
	}
}

// Somebody who reports a bug cannot know which repository it is in.
func TestABugNeedsNoRepository(t *testing.T) {
	e := newEnv(t)
	shop := contracts.Repository{AppId: e.app.Id, Name: "web-shop", Place: "/elsewhere", MainBranch: "main", ProtectedFiles: []string{}}
	testkit.Save(t, e.store, &shop)
	where := func(text string, from *string) (string, string) {
		t.Helper()
		ticket := want[contracts.Ticket](t, e.send("POST", "/tickets", contracts.TicketNew{
			AppId: e.app.Id, Title: "Broken", Kind: "bug", Path: ptr(contracts.TicketPathQuickFix), CameFromId: from,
			Note: &contracts.NoteText{Text: text, Where: "Not named.", HowToCheck: "Look."},
		}), 201)
		for _, d := range testkit.List[contracts.Document](t, e.store) {
			if d.ItemId == ticket.Id {
				full := want[contracts.Document](t, e.send("GET", "/documents/"+d.Id, nil), 200)
				return ticket.Repositories[0].RepositoryId, *full.Content
			}
		}
		t.Fatal("no note")
		return "", ""
	}
	if id, note := where("The Web-Shop shows dollars", nil); id != shop.Id || strings.Contains(note, "guess") {
		t.Errorf("named: %s\n%s", id, note)
	}
	if id, note := where("It shows dollars", nil); id == shop.Id || !strings.Contains(note, "is a guess") {
		t.Errorf("not named: %s\n%s", id, note)
	}
	from := e.ticket("")
	stored := testkit.Get[contracts.Ticket](t, e.store, from.Id)
	stored.Repositories = []contracts.TicketRepository{{RepositoryId: shop.Id}}
	for _, state := range []contracts.TicketState{"dev_plan", "in_dev", "in_review", "in_test", "ready_to_release"} {
		stored.State = state
		testkit.Save(t, e.store, &stored)
	}
	if id, note := where("It shows dollars", &from.Id); id != shop.Id || !strings.Contains(note, "web-shop is a guess") {
		t.Errorf("where it came from: %s\n%s", id, note)
	}
}
