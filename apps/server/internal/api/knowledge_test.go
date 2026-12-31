package api

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) known(path string) string {
	if path != "" && path[0] != '?' {
		path = "/" + path
	}
	return "/apps/" + e.app.Id + "/knowledge" + path
}

func (e *env) tree() contracts.KnowledgeTree {
	e.t.Helper()
	return want[contracts.KnowledgeTree](e.t, e.send("GET", e.known(""), nil), 200)
}

// page saves a page that agents read.
func (e *env) page(title, words string, change ...func(*contracts.Page)) contracts.Page {
	e.t.Helper()
	page := contracts.Page{
		AppId: &e.app.Id, Folder: "product", Title: title, Text: words, OwnerId: e.me.Id, Version: 1, State: contracts.PageStateDraft,
		Versions: []contracts.PageVersion{{Number: 1, At: time.Now(), ById: &e.me.Id, Title: title, Text: words}},
	}
	for _, one := range change {
		one(&page)
	}
	testkit.Save(e.t, e.store, &page)
	for _, state := range []contracts.PageState{contracts.PageStateInReview, contracts.PageStateCurrent} {
		page.State = state
		testkit.Save(e.t, e.store, &page)
	}
	return page
}

func titles(all []contracts.PageLine) string {
	names := []string{}
	for _, one := range all {
		names = append(names, one.Title)
	}
	return strings.Join(names, ", ")
}

func TestTheTreeHoldsWhatIsKnownAboutAnApp(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.split()
	other := a.secondRepository("ledger")
	testkit.Save(t, a.store, &contracts.Agreement{
		FromRepositoryId: a.repo.Id, ToRepositoryId: other.Id, Kind: contracts.AgreementKindOpenapi, File: "api/ledger.yaml",
		Names: &[]string{"refunds"}, Version: 2, Tests: []string{"ledger_test.go"},
	})
	app, err := store.Get[contracts.App](a.store, a.app.Id)
	if err != nil {
		t.Fatal(err)
	}
	app.Map = &contracts.AppMap{
		Areas: []contracts.MapPart{{Name: "Refunds", About: "Money that goes back"}}, Parts: []contracts.MapPart{},
		Answers: []contracts.AnsweredQuestion{{Question: "Who refunds?", Answer: "Support"}}, PersonId: a.me.Id, At: time.Now(),
	}
	testkit.Save(t, a.store, &app)
	a.page("Glossary", "# Words\n\nA payout is money we send to a shop.")
	a.page("How we work", "Shared", func(p *contracts.Page) { p.AppId, p.Folder = nil, "shared" })
	a.page("Of another app", "Secret", func(p *contracts.Page) { p.AppId = new("other") })

	tree := a.tree()
	of := func(folder string) string {
		return titles(slices.DeleteFunc(slices.Clone(tree.Pages), func(p contracts.PageLine) bool { return p.Folder != folder }))
	}
	for folder, want := range map[string]string{
		"product": "Glossary", "shared": "How we work", "architecture": "The map of the app",
		"agreements": a.repo.Name + " and " + other.Name + ", version 2", "idea:" + idea.Id: "Brief, Requirements, Screen map, Tickets",
	} {
		if got := of(folder); got != want {
			t.Errorf("%s: %q, want %q", folder, got, want)
		}
	}
	if strings.Contains(titles(tree.Pages), "another") {
		t.Error("a page of another app is shown")
	}

	// Titles, headings and text are searched.
	found := want[contracts.KnowledgeTree](t, a.send("GET", a.known("?find=Money+we++SEND"), nil), 200).Pages
	if titles(found) != "Glossary" || found[0].Found == nil || !strings.Contains(*found[0].Found, "money we send to a shop") {
		t.Fatalf("%+v", found)
	}
	if found := want[contracts.KnowledgeTree](t, a.send("GET", a.known("?find=gloss"), nil), 200).Pages; len(found) != 1 || found[0].Found != nil {
		t.Fatalf("%+v", found)
	}

	page := want[contracts.PageView](t, a.send("GET", a.known("pages/map"), nil), 200)
	if !strings.Contains(page.Text, "Money that goes back") || !strings.Contains(page.Text, "**Support**") || len(page.Uses) != 0 {
		t.Fatalf("%+v", page)
	}
	for _, one := range tree.Pages {
		view := want[contracts.PageView](t, a.send("GET", a.known("pages/"+one.Id), nil), 200)
		if view.Text == "" || view.Version < 1 {
			t.Errorf("%s says nothing", one.Title)
		}
		if one.Kind == contracts.PageKindDocument && (len(view.Links) != 1 || view.Links[0].Id != idea.Id) {
			t.Errorf("%s does not lead to its idea: %+v", one.Title, view.Links)
		}
		if one.Kind == contracts.PageKindAgreement && (one.State != contracts.PageStateFixed || view.Version != 2) {
			t.Errorf("%+v", view)
		}
	}
	refused(t, a.send("GET", a.known("pages/none"), nil), 404, "not_found")
}

func TestAPageIsOutOfDateAfterItsDay(t *testing.T) {
	e := newEnv(t)
	page := e.page("Glossary", "Words", func(p *contracts.Page) {
		p.ReviewDate = new(time.Now().UTC().Add(24 * time.Hour).Format(time.DateOnly))
	})
	state := func() contracts.PageState { return e.tree().Pages[0].State }
	if state() != contracts.PageStateCurrent {
		t.Fatal(state())
	}
	e.later(72 * time.Hour)
	if state() != contracts.PageStateOutOfDate {
		t.Fatal(state(), page.ReviewDate)
	}
}

func TestIdeasThatAPersonMayNotSeeAreNotInTheTree(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("lead", contracts.IdeaStateRequirements)
	content := "Buy a competitor"
	testkit.Save(t, e.store, &contracts.Document{
		ItemKind: "idea", ItemId: idea.Id, Type: "brief", Version: 1, File: "brief.md", Fingerprint: "f", State: "writing", Facts: []contracts.Fact{}, Content: &content,
	})
	if r := e.change("owner", contracts.FeatureIdeas, "developer", contracts.LevelOff); r.status != 200 {
		t.Fatalf("%+v", r)
	}
	for role, want_ := range map[contracts.Role]int{"lead": 1, "developer": 0} {
		tree := want[contracts.KnowledgeTree](t, e.as(role, "GET", e.known("?find=competitor"), nil), 200)
		if len(tree.Pages) != want_ || slices.ContainsFunc(tree.Folders, func(f contracts.KnowledgeFolderLine) bool { return f.Id == "idea:"+idea.Id }) != (want_ == 1) {
			t.Errorf("%s: %+v", role, tree.Pages)
		}
	}
}

func TestFoldersAreMadeMovedAndRenamed(t *testing.T) {
	e := newTeam(t)
	make := func(name, parent string) contracts.KnowledgeFolderLine {
		t.Helper()
		tree := want[contracts.KnowledgeTree](t, e.as("lead", "POST", e.known("folders"), contracts.NewFolder{Name: name, Parent: parent}), 200)
		i := slices.IndexFunc(tree.Folders, func(f contracts.KnowledgeFolderLine) bool { return f.Name == name })
		return tree.Folders[i]
	}
	change := func(f contracts.KnowledgeFolderLine, name, parent string) response {
		return e.as("lead", "PUT", e.known("folders/"+f.Id), contracts.FolderChange{Revision: *f.Revision, Name: name, Parent: parent})
	}
	runbooks := make("Runbooks", "engineering")
	nights := make("Nights", runbooks.Id)
	shared := make("House rules", "shared")
	if shared.Shared == nil || runbooks.Shared != nil {
		t.Fatalf("%+v %+v", shared, runbooks)
	}
	refused(t, change(runbooks, "Runbooks", nights.Id), 409, "wrong_step")
	refused(t, change(runbooks, "Runbooks", runbooks.Id), 409, "wrong_step")
	refused(t, change(runbooks, "Runbooks", "shared"), 409, "wrong_step")
	refused(t, change(runbooks, "Runbooks", "agreements"), 409, "wrong_step")
	refused(t, change(runbooks, "Runbooks", "ideas"), 409, "wrong_step")
	refused(t, change(runbooks, " ", "product"), 400, "invalid")
	refused(t, e.as("lead", "POST", e.known("folders"), contracts.NewFolder{Name: "runbooks", Parent: "engineering"}), 409, "wrong_step")
	refused(t, e.as("developer", "POST", e.known("folders"), contracts.NewFolder{Name: "Mine", Parent: "engineering"}), 403, "not_allowed")
	want[contracts.KnowledgeTree](t, change(runbooks, "When it fails", "product"), 200)
	refused(t, change(runbooks, "Runbooks", "product"), 409, "wrong_step")
	tree := want[contracts.KnowledgeTree](t, e.as("developer", "GET", e.known(""), nil), 200)
	i := slices.IndexFunc(tree.Folders, func(f contracts.KnowledgeFolderLine) bool { return f.Id == runbooks.Id })
	if f := tree.Folders[i]; f.Name != "When it fails" || *f.Parent != "product" {
		t.Fatalf("%+v", f)
	}
	at := nights.Id
	for _, name := range []string{"Three", "Four", "Five"} {
		at = make(name, at).Id
	}
	refused(t, e.as("lead", "POST", e.known("folders"), contracts.NewFolder{Name: "Six", Parent: at}), 409, "wrong_step")
}

func TestCommentsBelowAPageReachItsOwner(t *testing.T) {
	e := newTeam(t)
	page := e.page("Glossary", "Words")
	path := e.known("pages/" + page.Id + "/comments")
	view := want[contracts.PageView](t, e.as("developer", "POST", path, contracts.NewPageComment{Text: "Is a payout a refund?"}), 200)
	if len(view.Comments) != 1 {
		t.Fatalf("%+v", view.Comments)
	}
	news := want[contracts.Inbox](t, e.send("GET", "/inbox", nil), 200).News
	if i := slices.IndexFunc(news, func(n contracts.InboxNews) bool { return n.Kind == contracts.InboxNewsKindPageComment }); i < 0 ||
		news[i].Item.Id != page.Id || *news[i].Why != "Is a payout a refund?" {
		t.Fatalf("%+v", news)
	}
	refused(t, e.as("qa", "DELETE", path+"/"+view.Comments[0].Id, nil), 403, "not_allowed")
	if view = want[contracts.PageView](t, e.as("developer", "DELETE", path+"/"+view.Comments[0].Id, nil), 200); len(view.Comments) != 0 {
		t.Fatalf("%+v", view.Comments)
	}
	refused(t, e.as("developer", "POST", path, contracts.NewPageComment{Text: "  "}), 400, "invalid")
}

// misses lets the next agent hand in what it did not find.
func (a *agents) misses(stage contracts.StageKey, titles ...string) contracts.JobDelivery {
	a.t.Helper()
	d := a.until(stage)
	cmd := a.result(d)
	cmd.NotFound = &titles
	a.handIn(d, cmd)
	return d
}

func TestWhatAgentsDidNotFindIsCountedTogether(t *testing.T) {
	a := newAgents(t, "production")
	a.page("Personas", "Asha runs a shop.")
	a.split()
	a.misses("plan", "Refund reasons and their codes", "Personas", "How key sk_live_"+strings.Repeat("a1B2", 8)+" is used")
	a.misses("tests", "The codes of refund reasons")
	gaps := a.tree().Gaps
	if len(gaps) != 2 || gaps[0].Title != "Refund reasons and their codes" || gaps[0].Count != 2 || gaps[0].Folder != "architecture" ||
		!slices.Equal(gaps[0].Agents, []contracts.AgentKey{"planner", "tester"}) {
		t.Fatalf("%+v", gaps)
	}
	if strings.Contains(gaps[1].Title, "a1B2") {
		t.Fatal("a key is shown")
	}
	path := a.known("gaps/" + gaps[0].Id)
	if left := want[contracts.KnowledgeTree](t, a.send("PUT", path, contracts.GapChange{Revision: gaps[0].Revision, Dismissed: new(true)}), 200).Gaps; len(left) != 1 {
		t.Fatalf("%+v", left)
	}
	if left := want[contracts.KnowledgeTree](t, a.send("PUT", path, contracts.GapChange{Revision: gaps[0].Revision, Dismissed: new(false)}), 200).Gaps; len(left) != 2 {
		t.Fatalf("%+v", left)
	}
	a.later(31 * 24 * time.Hour)
	if gaps = a.tree().Gaps; len(gaps) != 0 {
		t.Fatalf("old searches still count: %+v", gaps)
	}
}

func (e *team) gap(title string) contracts.KnowledgeGap {
	e.t.Helper()
	idea := e.ideaOf("lead", contracts.IdeaStateDiscovery)
	gap := contracts.KnowledgeGap{AppId: e.app.Id, Title: title, Folder: "product", Searches: []contracts.GapSearch{
		{JobId: "j", At: time.Now(), Agent: "builder", ItemKind: "idea", ItemId: idea.Id},
	}}
	testkit.Save(e.t, e.store, &gap)
	return gap
}

func TestAGapIsGivenToSomebodyWhoMayLetAnAgentWriteIt(t *testing.T) {
	e := newTeam(t)
	gap := e.gap("Refund reasons")
	path := e.known("gaps/" + gap.Id)
	refused(t, e.as("developer", "POST", path+"/draft", nil), 403, "not_allowed")
	refused(t, e.as("developer", "PUT", path, contracts.GapChange{Revision: 1, Dismissed: new(true)}), 403, "not_allowed")
	refused(t, e.as("lead", "PUT", path, contracts.GapChange{Revision: gap.Revision, AssignedId: new("nobody")}), 400, "invalid")
	developer := want[contracts.Me](t, e.as("developer", "GET", "/me", nil), 200).Person.Id
	tree := want[contracts.KnowledgeTree](t, e.as("lead", "PUT", path, contracts.GapChange{Revision: gap.Revision, AssignedId: &developer}), 200)
	if tree.Gaps[0].AssignedId == nil || *tree.Gaps[0].AssignedId != developer {
		t.Fatalf("%+v", tree.Gaps)
	}
	asked := func() bool {
		return slices.ContainsFunc(want[contracts.Inbox](t, e.as("developer", "GET", "/inbox", nil), 200).News,
			func(n contracts.InboxNews) bool {
				return n.Kind == contracts.InboxNewsKindPageAsked && n.Item.Title == "Refund reasons"
			})
	}
	if !asked() {
		t.Fatal("nobody told the developer")
	}
	if tree = want[contracts.KnowledgeTree](t, e.as("developer", "POST", path+"/draft", nil), 200); !tree.Gaps[0].Writing {
		t.Fatalf("%+v", tree.Gaps)
	}
	refused(t, e.as("developer", "POST", path+"/draft", nil), 409, "wrong_step")
}

func TestAnAgentWritesAPageThatNoAgentReadsBeforeAYes(t *testing.T) {
	a := newAgents(t, "production")
	a.split()
	a.misses("plan", "Refund reasons")
	gap := a.tree().Gaps[0]
	draft := func(answer contracts.MessageAnswer) contracts.KnowledgeTree {
		t.Helper()
		want[contracts.KnowledgeTree](t, a.send("POST", a.known("gaps/"+gap.Id+"/draft"), nil), 200)
		work := a.taken()
		if work.Step != contracts.MessageStepAnswering || len(work.Repositories) != 1 || !strings.Contains(work.Text, "“Refund reasons”") ||
			!strings.Contains(work.Instructions, "Still open") {
			t.Fatalf("%+v", work)
		}
		answer.Usage = []contracts.Usage{}
		if r := a.env.handIn(work, answer); r.status != 200 {
			t.Fatalf("%+v", r)
		}
		return a.tree()
	}
	tree := draft(contracts.MessageAnswer{Failed: new("The tool stopped.")})
	if len(tree.Gaps) != 1 || tree.Gaps[0].Failed == nil || tree.Gaps[0].Writing {
		t.Fatalf("%+v", tree.Gaps)
	}
	written := func() contracts.PageLine {
		t.Helper()
		tree = draft(contracts.MessageAnswer{Text: new("# Refund reasons\n\nRefund reasons are ticket words. (a.go)\n\n## Codes\n\n- R1")})
		i := slices.IndexFunc(tree.Pages, func(p contracts.PageLine) bool { return p.Kind == contracts.PageKindWritten })
		if len(tree.Gaps) != 0 || i < 0 || tree.Pages[i].State != contracts.PageStateInReview || tree.Pages[i].Title != "Refund reasons" {
			t.Fatalf("%+v", tree)
		}
		return tree.Pages[i]
	}
	page := written()
	view := want[contracts.PageView](t, a.send("GET", a.known("pages/"+page.Id), nil), 200)
	if strings.HasPrefix(view.Text, "#") || view.Versions[0].ById != nil || len(view.Links) != 1 {
		t.Fatalf("%+v", view)
	}
	// Thrown away, the gap is open again.
	answer := func(revision int, accept bool) response {
		return a.send("PUT", a.known("pages/"+page.Id+"/read"), contracts.PageDraftAnswer{Revision: revision, Accept: accept})
	}
	if tree = want[contracts.KnowledgeTree](t, answer(*view.Revision, false), 200); len(tree.Gaps) != 1 {
		t.Fatalf("%+v", tree.Gaps)
	}
	refused(t, answer(*view.Revision, true), 404, "not_found")

	page = written()
	told := func(d contracts.JobDelivery) bool {
		return slices.ContainsFunc(a.material(d).Knowledge, func(k contracts.KnowledgeExtract) bool { return strings.HasPrefix(k.Title, "Refund reasons") })
	}
	d := a.until("tests")
	// The words of the page fit this ticket only through its own title.
	ticket, err := store.Get[contracts.Ticket](a.store, d.StageRun.ItemId)
	if err != nil {
		t.Fatal(err)
	}
	ticket.Title = "Refund reasons in the list"
	testkit.Save(t, a.store, &ticket)
	if told(d) {
		t.Fatal("an agent reads what nobody accepted")
	}
	view = want[contracts.PageView](t, a.send("GET", a.known("pages/"+page.Id), nil), 200)
	want[contracts.KnowledgeTree](t, answer(*view.Revision, true), 200)
	if !told(d) {
		t.Fatal("no agent reads the page")
	}
	view = want[contracts.PageView](t, a.send("GET", a.known("pages/"+page.Id), nil), 200)
	if len(view.Uses) != 1 || view.Uses[0].Agent != "tester" || view.Uses[0].ItemId != ticket.Id {
		t.Fatalf("%+v", view.Uses)
	}
}
