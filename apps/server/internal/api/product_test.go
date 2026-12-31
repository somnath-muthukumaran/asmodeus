package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func suggestion(starter bool) contracts.ProductSuggestion {
	one := contracts.ProductSuggestion{
		Name: "Notes", Understood: "Keeps short notes in the terminal.", Technology: "Go", Why: "It is one file that runs everywhere.",
		Kind: contracts.RunKindCommand, Missing: []contracts.MissingTool{}, Needs: []string{"go"},
	}
	if starter {
		one.Technology, one.Starter, one.Kind, one.Needs = "Next.js with PostgreSQL", true, contracts.RunKindOpens, []string{"node", "docker"}
	}
	return one
}

func (e *env) newProduct(text string) contracts.Chat {
	e.t.Helper()
	body := newChat(text)
	body.NewProduct = ptr(true)
	return want[contracts.Chat](e.t, e.send("POST", "/chats", body), 201)
}

// planned lets the Planner answer, and gives its message.
func (e *env) planned(one contracts.ProductSuggestion) contracts.Message {
	e.t.Helper()
	w := e.taken()
	if w.Step != contracts.MessageStepChoosing {
		e.t.Fatalf("%+v", w.Step)
	}
	asked := want[contracts.Message](e.t, e.handIn(w, contracts.MessageAnswer{Suggestion: &one}), 200)
	all := e.messages(asked.ChatId)
	return all[len(all)-1]
}

func beginBody(message contracts.Message, strategy string) contracts.BeginProduct {
	return contracts.BeginProduct{MessageId: message.Id, Name: "Notes", Key: "NOT", Strategy: strategy, Place: "~/code/notes",
		Models: choices("opencode", "usual").Models}
}

// madeProduct says yes, and lets the runner make the folder.
func (e *env) madeProduct(one contracts.ProductSuggestion, strategy string, run contracts.FoundRun) contracts.App {
	e.t.Helper()
	e.toolsHere(readyTool("opencode", "usual", "usual"))
	e.newProduct("A program that keeps short notes.")
	body := beginBody(e.planned(one), strategy)
	c := want[contracts.Connection](e.t, e.send("POST", "/new-product", body), 200)
	// A second yes would throw this one away while its folder is being made.
	refused(e.t, e.send("POST", "/new-product", body), 409, contracts.ErrorCodeWrongStep)
	work := e.nextStep()
	if work.Do != "make_product" || work.From != "~/code/notes" || work.Product == nil || work.Product.Starter != one.Starter ||
		!slices.Equal(work.Product.Needs, one.Needs) || work.Product.Name != "Notes" {
		e.t.Fatalf("%+v", work)
	}
	found := foundRepository("notes", "/home/code/notes")
	found.Run = run
	made := e.reports(c.Id, contracts.ConnectionReport{Found: &[]contracts.FoundRepository{found}})
	if made.State != "found" || made.AppId == nil || *e.connection(c.Id).AppId != *made.AppId {
		e.t.Fatalf("%+v", made)
	}
	return testkit.Get[contracts.App](e.t, e.store, *made.AppId)
}

func TestTheTechnologyIsSuggestedAndNothingIsMade(t *testing.T) {
	e := newEnv(t)
	c := e.newProduct("A shop for my pottery.")
	refused(t, e.send("POST", "/chats", contracts.NewChat{CommandId: id(), AppId: &e.app.Id, NewProduct: ptr(true)}), 400, contracts.ErrorCodeInvalid)
	w := e.taken()
	if w.Step != "choosing" || w.Model != "usual" || !strings.Contains(w.Instructions, "What the person named wins") || len(w.Repositories) != 0 {
		t.Fatalf("%s %s", w.Step, w.Model)
	}
	// It may ask first.
	want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Text: ptr("Who buys there?")}), 200)
	want[contracts.Message](t, e.send("POST", "/chats/"+c.Id+"/messages", contracts.NewMessage{CommandId: id(), Text: ptr("Everybody. Use Go.")}), 201)
	w = e.taken()
	if len(w.Earlier) != 2 || w.Earlier[1].FromPerson || w.Text != "Everybody. Use Go." {
		t.Fatalf("%+v", w.Earlier)
	}
	one := suggestion(false)
	one.Why, one.Named, one.Missing = "password = hunter2hunter2", true, []contracts.MissingTool{{Name: "Go", Command: ptr("brew install go")}}
	want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Suggestion: &one}), 200)
	all := e.messages(c.Id)
	last := all[len(all)-1]
	if last.Suggestion == nil || last.Suggestion.Technology != "Go" || !last.Suggestion.Named || last.Suggestion.Missing[0].Name != "Go" ||
		strings.Contains(last.Suggestion.Why, "hunter2") || !strings.Contains(last.Text, "Nothing is made") {
		t.Fatalf("%+v", last)
	}
	if e.made() != 0 || len(testkit.List[contracts.App](t, e.store)) != 1 {
		t.Fatal("something was made before the yes")
	}
	if list := want[[]contracts.Chat](t, e.send("GET", "/chats", nil), 200); slices.ContainsFunc(list, func(one contracts.Chat) bool { return one.Id == c.Id }) {
		t.Fatal("it is in the list of chats")
	}
}

func TestAnAnswerThatSuggestsNothingFails(t *testing.T) {
	e := newEnv(t)
	c := e.newProduct("Something.")
	broken := suggestion(false)
	broken.Technology = " "
	want[contracts.Message](t, e.handIn(e.taken(), contracts.MessageAnswer{Suggestion: &broken}), 200)
	all := e.messages(c.Id)
	if len(all) != 1 || *all[0].Step != "failed" {
		t.Fatalf("%+v", all)
	}
	want[contracts.Message](t, e.send("POST", "/messages/"+all[0].Id+"/again", nil), 200)
	if got := e.planned(suggestion(false)); got.Suggestion == nil {
		t.Fatal("no second try")
	}
}

func TestWhatANewProductCosts(t *testing.T) {
	e := newEnv(t)
	work := func(query string) contracts.FirstWork {
		return want[contracts.FirstWork](t, e.send("GET", "/new-product/work?strategy="+query, nil), 200)
	}
	if first := work("mvp"); first.Waits == nil || first.BasePrice != nil {
		t.Fatalf("%+v", first)
	}
	e.toolsHere(readyTool("opencode", "usual", "usual"))
	first := work("mvp&small=opencode/usual&standard=opencode/usual&strong=opencode/usual")
	if !first.Needed || len(first.Work) != 3 || first.Work[0].Model != "usual" || first.BasePrice == nil || first.BasePrice.High <= 0 {
		t.Fatalf("%+v", first)
	}
	if spike := work("spike"); spike.BasePrice == nil {
		t.Fatalf("%+v", spike)
	}
	refused(t, e.send("GET", "/new-product/work?strategy=none", nil), 400, contracts.ErrorCodeInvalid)
}

func TestTheYesToAProductIsChecked(t *testing.T) {
	e := newEnv(t)
	e.toolsHere(readyTool("opencode", "usual", "usual"))
	c := e.newProduct("Notes")
	first := e.planned(suggestion(false))
	good := beginBody(first, "mvp")
	for name, change := range map[string]func(*contracts.BeginProduct){
		"a relative folder": func(b *contracts.BeginProduct) { b.Place = "code/notes" },
		"a folder in lines": func(b *contracts.BeginProduct) { b.Place = "/code\n/notes" },
		"a taken key":       func(b *contracts.BeginProduct) { b.Key = e.app.Key },
		"a taken name":      func(b *contracts.BeginProduct) { b.Name = strings.ToUpper(e.app.Name) },
		"no strategy":       func(b *contracts.BeginProduct) { b.Strategy = "none" },
		"no models":         func(b *contracts.BeginProduct) { b.Models = contracts.ModelChoices{} },
		"no suggestion":     func(b *contracts.BeginProduct) { b.MessageId = e.messages(c.Id)[0].Id },
	} {
		body := good
		change(&body)
		if r := e.send("POST", "/new-product", body); r.status != 400 {
			t.Errorf("%s: %d %s", name, r.status, r.body)
		}
	}
	other := good
	other.Models = choices("codex", "gpt").Models
	refused(t, e.send("POST", "/new-product", other), 409, contracts.ErrorCodeOutOfDate)

	// Another wish came after it, and this computer cannot run what follows.
	want[contracts.Message](t, e.send("POST", "/chats/"+c.Id+"/messages", contracts.NewMessage{CommandId: id(), Text: ptr("For the phone")}), 201)
	refused(t, e.send("POST", "/new-product", good), 409, contracts.ErrorCodeOutOfDate)
	phone := suggestion(false)
	phone.Cannot = ptr("This computer cannot run a phone app.")
	refused(t, e.send("POST", "/new-product", beginBody(e.planned(phone), "mvp")), 409, contracts.ErrorCodeWrongStep)
	e.nothingToDo()
	if len(testkit.List[contracts.App](t, e.store)) != 1 {
		t.Fatal("an app was made")
	}
}

func TestAProductWithTheStarterBeginsAtOnce(t *testing.T) {
	a := newAgents(t, "production")
	run := foundRepository("notes", "/x").Run
	app := a.madeProduct(suggestion(true), "mvp", run)
	if app.Base == nil || !app.Base.Starter || app.Base.TicketId != nil || app.Base.Technology != "Next.js with PostgreSQL" ||
		app.AskBeforeWork != nil || app.RunRecipe == nil || *app.RunRecipe.Parts[0].Start != "npm start" {
		t.Fatalf("%+v", app)
	}
	ideas := testkit.List[contracts.Idea](t, a.store)
	if len(a.tickets()) != 0 || len(ideas) != 1 || !strings.Contains(*ideas[0].Problem, "A program that keeps short notes.") {
		t.Fatalf("%+v %+v", a.tickets(), ideas)
	}
	// The Shaper has work, without another yes.
	if d := a.take("mac"); d.StageRun.ItemId != ideas[0].Id {
		t.Fatalf("%+v", d.StageRun)
	}
}

func TestNoFeatureBeginsBeforeTheBase(t *testing.T) {
	a := newAgents(t, "production")
	// A prototype stays out of main. Its base does not, or nothing could stand on it.
	app := a.madeProduct(suggestion(false), "prototype", contracts.FoundRun{Kind: "tests_only", Settings: []string{}})
	a.app = app
	base := a.tickets()[0]
	if app.Base == nil || app.Base.Starter || *app.Base.TicketId != base.Id || base.Title != "Build the base" {
		t.Fatalf("%+v", app.Base)
	}
	feature := a.quick(contracts.TicketPathQuickFix)
	recipe := contracts.FoundRun{Kind: "command", Install: ptr("go mod download"), Start: ptr("go run . --help"), Test: ptr("go test ./..."), Settings: []string{}}
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.ItemId != base.Id {
			t.Error("something began before the base")
		}
		if d.StageRun.Stage != "build" {
			return
		}
		m := a.material(d)
		if m.Base == nil || !*m.Base || m.NeedsTest != nil {
			t.Errorf("%v %v", m.Base, m.NeedsTest)
		}
		// Without a way to start it, it is not taken.
		refused(t, a.send("POST", "/commands/hand-in", *cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
		half := recipe
		half.Start = nil
		(*cmd.TestRuns)[0].Recipe = &half
		refused(t, a.send("POST", "/commands/hand-in", *cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
		(*cmd.TestRuns)[0].Recipe, (*cmd.TestRuns)[0].Languages = &recipe, &[]string{"Go"}
		// Code writes this file, so nobody has to say yes to another one.
		cmd.RuleChanges = &[]contracts.RuleChange{{Path: "AGENTS.md", Text: "Mine.", Why: "It is better."}}
	}
	a.work()
	now := testkit.Get[contracts.App](t, a.store, app.Id)
	if part := now.RunRecipe.Parts[0]; part.Kind != "command" || *part.Tests != "go test ./..." || *part.Start != "go run . --help" {
		t.Fatalf("%+v", part)
	}
	repository := testkit.Get[contracts.Repository](t, a.store, base.Repositories[0].RepositoryId)
	if *repository.Commands.Test != "go test ./..." || !slices.Equal(repository.Languages, []string{"Go"}) {
		t.Fatalf("%+v", repository)
	}
	// It is reviewed, and a person tries it before anything stands on it.
	if !slices.Contains(a.ran, "review") {
		t.Fatal(a.ran)
	}
	if changes := want[contracts.TicketChanges](t, a.send("GET", "/tickets/"+base.Id+"/changes", nil), 200); len(changes.RuleChanges) != 0 {
		t.Fatalf("%+v", changes.RuleChanges)
	}
	waits := 0
	for _, row := range a.runs().Runs {
		// A quick fix, and the ticket that a prototype makes of its idea.
		if row.ItemId != base.Id && row.Because != nil && *row.Because == "It begins when the base of the app is there, with "+base.Number+"." {
			waits++
		}
	}
	if waits != 2 {
		t.Fatalf("%d wait for the base: %+v", waits, a.runs().Runs)
	}
	accept := a.card(contracts.DecisionKindAccept)
	if accept.ItemId != base.Id {
		t.Fatalf("%+v", accept)
	}
	a.change = nil
	a.answer(accept, "yes")
	a.work()
	if got := a.ticketNow(base.Id).State; got != contracts.TicketStateReadyToRelease {
		t.Fatal(got)
	}
	if got := a.ticketNow(feature.Id); got.Repositories[0].Commit == nil {
		t.Fatal("the feature did not begin after the base")
	}
}

func TestTheShaperWorksBesideTheBase(t *testing.T) {
	a := newAgents(t, "production")
	a.app = a.madeProduct(suggestion(false), "mvp", contracts.FoundRun{Kind: "tests_only", Settings: []string{}})
	base := a.take("mac")
	beside := a.take("linux")
	if base.StageRun.ItemKind != "ticket" {
		base, beside = beside, base
	}
	if base.StageRun.Stage != "build" || beside.StageRun.ItemKind != "idea" {
		t.Fatalf("%+v %+v", base.StageRun, beside.StageRun)
	}
}

func TestAStoppedBaseIsNamed(t *testing.T) {
	a := newAgents(t, "production")
	a.app = a.madeProduct(suggestion(false), "prototype", contracts.FoundRun{Kind: "tests_only", Settings: []string{}})
	base := a.tickets()[0]
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel", contracts.CancelCommand{CommandId: id(), ItemKind: "ticket", ItemId: base.Id}), 200)
	a.noJob()
	for _, row := range a.runs().Runs {
		if row.ItemId != base.Id && !strings.Contains(*row.Because, "Start that ticket again first") {
			t.Fatalf("%+v", row)
		}
	}
}
