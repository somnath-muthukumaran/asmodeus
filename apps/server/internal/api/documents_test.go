package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const threeParts = "# Pay later\n\nThe buyer pays after 30 days.\n\nWe send one reminder.\n"

func (e *env) document(id string) contracts.Document {
	return want[contracts.Document](e.t, e.send("GET", "/documents/"+id, nil), 200)
}

func (e *env) rewrite(document string, content string, facts ...contracts.Fact) contracts.Document {
	cmd := contracts.ChangeDocumentCommand{CommandId: id(), DocumentId: document, Revision: e.document(document).Revision, Content: content}
	if facts != nil {
		cmd.Facts = &facts
	}
	want[contracts.CommandAnswer](e.t, e.send("POST", "/commands/change-document", cmd), 200)
	return e.document(document)
}

func (e *env) sign(document *contracts.Document) {
	for _, state := range []contracts.DocumentState{contracts.DocumentStateInReview, contracts.DocumentStateSigned} {
		if *document = testkit.Get[contracts.Document](e.t, e.store, document.Id); document.State == state {
			continue
		}
		document.State = state
		testkit.Save(e.t, e.store, document)
	}
}

func (e *env) suggested(document string) []contracts.Suggestion {
	return want[[]contracts.Suggestion](e.t, e.send("GET", "/documents/"+document+"/suggestions", nil), 200)
}

func TestVersionsOfADocument(t *testing.T) {
	e := newEnv(t)
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, e.idea("x").Id, threeParts)
	first := *e.document(document.Id).Parts
	if len(first) != 3 || first[1].Text != "The buyer pays after 30 days." {
		t.Fatalf("parts %+v", first)
	}
	e.sign(&document)
	now := e.rewrite(document.Id, strings.Replace(threeParts, "30 days", "14 days", 1)+"\nThen it ends.\n")
	parts := *now.Parts
	if now.Version != 2 || len(parts) != 4 || parts[1].Id != first[1].Id || parts[2].Id != first[2].Id || parts[3].Id == "" {
		t.Fatalf("the parts lost their ids: %+v %+v", first, parts)
	}
	versions := want[[]contracts.Document](t, e.send("GET", "/documents/"+document.Id+"/versions", nil), 200)
	if len(versions) != 2 || versions[0].Version != 2 || versions[1].Version != 1 || versions[1].Content != nil {
		t.Fatalf("versions %+v", versions)
	}
	old := want[contracts.Document](t, e.send("GET", "/documents/"+document.Id+"/versions/1", nil), 200)
	if *old.Content != threeParts || (*old.Parts)[1].Id != first[1].Id {
		t.Fatalf("version 1: %+v", old)
	}
	refused(t, e.send("GET", "/documents/"+document.Id+"/versions/3", nil), 404, contracts.ErrorCodeNotFound)
	refused(t, e.send("GET", "/documents/"+document.Id+"/versions/x", nil), 400, contracts.ErrorCodeInvalid)
}

func TestCommentsOnADocument(t *testing.T) {
	e := newEnv(t)
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, e.idea("x").Id, threeParts)
	part := (*e.document(document.Id).Parts)[1].Id
	cmd := contracts.CommentOnDocumentCommand{CommandId: id(), DocumentId: document.Id, PartId: part, Words: "after 30 days", Text: "Is this the law?"}
	comment := e.twice("/commands/comment-on-document", cmd).Id
	cmd.CommandId, cmd.Words = id(), "after 90 days"
	refused(t, e.send("POST", "/commands/comment-on-document", cmd), 409, contracts.ErrorCodeWrongStep)
	cmd.CommandId, cmd.Words, cmd.Text = id(), "after 30 days", " "
	refused(t, e.send("POST", "/commands/comment-on-document", cmd), 400, contracts.ErrorCodeInvalid)

	read := func() contracts.DocumentComment {
		t.Helper()
		all := want[[]contracts.DocumentComment](t, e.send("GET", "/documents/"+document.Id+"/comments", nil), 200)
		if len(all) != 1 {
			t.Fatalf("comments %+v", all)
		}
		return all[0]
	}
	e.twice("/commands/answer-comment", contracts.AnswerCommentCommand{CommandId: id(), CommentId: comment, Text: "Yes"})
	if one := read(); one.Outdated || one.Version != 1 || len(one.Replies) != 1 || one.Replies[0].Text != "Yes" || one.PersonId != e.me.Id {
		t.Fatalf("comment %+v", one)
	}

	// Text in front of it changes: it stays on its words.
	e.rewrite(document.Id, "# Later\n\nNew in front.\n\nIn short: The buyer pays after 30 days.\n\nWe send one reminder.\n")
	if one := read(); one.Outdated || one.PartId != part || !slices.ContainsFunc(*e.document(document.Id).Parts, func(p contracts.DocumentPart) bool {
		return p.Id == part && strings.Contains(p.Text, one.Words)
	}) {
		t.Fatalf("it lost its words: %+v", one)
	}
	// Its words change: it says so, and stays readable.
	e.rewrite(document.Id, "# Later\n\nNew in front.\n\nIn short: The buyer pays after 14 days.\n\nWe send one reminder.\n")
	if one := read(); !one.Outdated || one.Words != "after 30 days" {
		t.Fatalf("not outdated: %+v", one)
	}

	resolve := contracts.ResolveCommentCommand{CommandId: id(), CommentId: comment, Resolved: true}
	e.twice("/commands/resolve-comment", resolve)
	if one := read(); one.ResolvedById == nil || *one.ResolvedById != e.me.Id || one.ResolvedAt == nil {
		t.Fatalf("not resolved %+v", one)
	}
	resolve.CommandId, resolve.Resolved = id(), false
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/resolve-comment", resolve), 200)
	if one := read(); one.ResolvedById != nil || one.ResolvedAt != nil {
		t.Fatalf("still resolved %+v", one)
	}
}

func TestSuggestions(t *testing.T) {
	e := newEnv(t)
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, e.idea("x").Id, threeParts)
	e.sign(&document)
	parts := *e.document(document.Id).Parts
	shorter, more, none := "The buyer pays after 14 days.", "Then it ends.", "none"
	suggest := func(changes ...contracts.SuggestedChange) contracts.SuggestChangeCommand {
		return contracts.SuggestChangeCommand{CommandId: id(), DocumentId: document.Id, Changes: changes, Why: ptr("The bank says so")}
	}
	refused(t, e.send("POST", "/commands/suggest-change", suggest(contracts.SuggestedChange{Kind: "change", PartId: &none, Text: &more})), 409, contracts.ErrorCodeWrongStep)
	refused(t, e.send("POST", "/commands/suggest-change", suggest(contracts.SuggestedChange{Kind: "change", PartId: &parts[1].Id, Text: &parts[1].Text})), 400, contracts.ErrorCodeInvalid)
	e.twice("/commands/suggest-change", suggest(
		contracts.SuggestedChange{Kind: "change", PartId: &parts[1].Id, Text: &shorter},
		contracts.SuggestedChange{Kind: "add", PartId: &parts[2].Id, Text: &more},
		contracts.SuggestedChange{Kind: "remove", PartId: &parts[1].Id},
	))
	open := e.suggested(document.Id)
	if len(open) != 3 || open[0].State != "open" || *open[0].Was != parts[1].Text || open[0].SuggestedBy != "person" || *open[0].PersonId != e.me.Id {
		t.Fatalf("suggestions %+v", open)
	}
	if got := e.document(document.Id); *got.Content != threeParts || got.Version != 1 {
		t.Fatalf("a suggestion changed the text: %+v", got)
	}

	// Accepted, it is a new version by the person who accepted.
	e.twice("/commands/answer-suggestion", contracts.AnswerSuggestionCommand{CommandId: id(), SuggestionId: open[0].Id, Accept: true})
	got := e.document(document.Id)
	if *got.Content != strings.Replace(threeParts, parts[1].Text, shorter, 1) || got.Version != 2 || got.State != "writing" || *got.AuthorId != e.me.Id {
		t.Fatalf("accepted %+v %s", got, *got.Content)
	}
	answer := contracts.AnswerSuggestionCommand{CommandId: id(), SuggestionId: open[0].Id, Accept: true}
	refused(t, e.send("POST", "/commands/answer-suggestion", answer), 409, contracts.ErrorCodeWrongStep)
	// The part of the third one is another now: never written over by it.
	after := e.suggested(document.Id)
	if after[0].State != "accepted" || after[1].Outdated || !after[2].Outdated {
		t.Fatalf("after one %+v", after)
	}
	answer.CommandId, answer.SuggestionId = id(), open[2].Id
	refused(t, e.send("POST", "/commands/answer-suggestion", answer), 409, contracts.ErrorCodeWrongStep)
	why := "It is needed"
	e.twice("/commands/answer-suggestion", contracts.AnswerSuggestionCommand{CommandId: id(), SuggestionId: open[2].Id, Why: &why})
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/answer-suggestion",
		contracts.AnswerSuggestionCommand{CommandId: id(), SuggestionId: open[1].Id, Accept: true}), 200)
	after = e.suggested(document.Id)
	if after[2].State != "rejected" || *after[2].RejectedWhy != why || !strings.HasSuffix(*e.document(document.Id).Content, "reminder.\n\nThen it ends.\n") {
		t.Fatalf("at the end %+v", after)
	}
}

// A fact that changes marks what was written from it, also further below.
func TestAFactChanges(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("x")
	write := func(kind contracts.DocumentType, from ...contracts.Document) contracts.Document {
		document := testkit.Document(t, e.store, contracts.ItemKindIdea, idea.Id, string(kind))
		document.Type = kind
		testkit.Save(t, e.store, &document)
		ref := func(d contracts.Document) contracts.DocumentRef {
			return contracts.DocumentRef{DocumentId: d.Id, Version: d.Version, Fingerprint: d.Fingerprint}
		}
		run := contracts.StageRun{ItemKind: "idea", ItemId: idea.Id, Stage: "discovery", Attempt: 1, State: "waiting", Wrote: []contracts.DocumentRef{ref(document)}}
		for _, d := range from {
			run.Reads = append(run.Reads, ref(d))
		}
		testkit.Save(t, e.store, &run)
		return document
	}
	fact := contracts.Fact{Text: "The bank pays in 2 days", Trust: "assumed"}
	brief := write("brief")
	brief = e.rewrite(brief.Id, "brief", fact)
	requirements := write("requirements", brief)
	screens := write("screen_map", requirements)

	fact.Trust = "confirmed"
	e.rewrite(brief.Id, "brief", fact)
	if e.document(requirements.Id).OutdatedBy != nil {
		t.Fatal("confirming a fact changed what is below it")
	}
	fact.Text = "The bank pays in 5 days"
	e.rewrite(brief.Id, "brief", fact)
	for _, below := range []contracts.Document{requirements, screens} {
		if by := e.document(below.Id).OutdatedBy; by == nil || len(*by) != 1 || (*by)[0].DocumentId != brief.Id {
			t.Fatalf("%s: %+v", below.Type, by)
		}
	}
	if e.document(brief.Id).OutdatedBy != nil {
		t.Fatal("the source is behind itself")
	}
}

func TestDocumentsInTheRepository(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Pay later")
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, idea.Id, threeParts)
	filed := func() []contracts.FiledDocument {
		return want[[]contracts.FiledDocument](t, e.send("GET", "/documents/filed", nil), 200)
	}
	e.sign(&document)
	if len(filed()) != 0 {
		t.Fatal("nobody chose a repository for the documents")
	}
	app := testkit.Get[contracts.App](t, e.store, e.app.Id)
	app.DocsRepositoryId = &e.repo.Id
	testkit.Save(t, e.store, &app)
	all := filed()
	if len(all) != 1 || all[0].RepositoryId != e.repo.Id || !strings.HasPrefix(all[0].File, "docs/ideas/") || all[0].Content != threeParts || all[0].Filed != nil {
		t.Fatalf("filed %+v", all)
	}
	report := func(content string) []contracts.FiledDocument {
		return want[[]contracts.FiledDocument](t, e.send("POST", "/documents/filed",
			contracts.FiledReport{Files: []contracts.FiledFile{{DocumentId: document.Id, Content: content}}}), 200)
	}
	if all = report(threeParts); len(all) != 1 || all[0].Filed == nil || len(e.suggested(document.Id)) != 0 {
		t.Fatalf("after writing %+v", all)
	}

	// Somebody edits the file: nothing changes by itself, and it is not written over.
	outside := strings.Replace(threeParts, "30 days", "14 days", 1)
	if all = report(outside); len(all) != 0 {
		t.Fatalf("it would be written over: %+v", all)
	}
	if len(report(outside)) != 0 || len(e.suggested(document.Id)) != 1 {
		t.Fatal("reported twice, suggested twice")
	}
	one := e.suggested(document.Id)[0]
	if one.SuggestedBy != "outside" || one.PersonId != nil || *one.Text != "The buyer pays after 14 days." || *e.document(document.Id).Content != threeParts {
		t.Fatalf("%+v", one)
	}
	// Edited once more: only the newest counts.
	report(strings.Replace(threeParts, "30 days", "7 days", 1))
	two := e.suggested(document.Id)
	if len(two) != 2 || two[0].State != "replaced" || two[1].State != "open" {
		t.Fatalf("%+v", two)
	}
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/answer-suggestion",
		contracts.AnswerSuggestionCommand{CommandId: id(), SuggestionId: two[1].Id, Accept: true}), 200)
	if len(filed()) != 0 {
		t.Fatal("not signed again yet")
	}
	document = e.document(document.Id)
	e.sign(&document)
	if all = filed(); len(all) != 1 || !strings.Contains(all[0].Content, "7 days") {
		t.Fatalf("%+v", all)
	}
}

func TestPointsOfAPersonKeepTheirNumbers(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("x")
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, idea.Id, "# Pay later\n")
	document.Type = contracts.DocumentTypeRequirements
	testkit.Save(t, e.store, &document)
	text := "# Pay later\n\n## What it must do\n\n1. Pay after 30 days\n2. Send a reminder\n"
	now := e.rewrite(document.Id, text)
	if now.Points == nil || len(*now.Points) != 2 || *now.LastPoint != 2 {
		t.Fatalf("points %+v", now.Points)
	}
	now = e.rewrite(document.Id, strings.Replace(text, "2. Send a reminder", "3. Add a fee", 1))
	if points := *now.Points; len(points) != 2 || points[1] != (contracts.Point{Number: 3, Text: "Add a fee"}) || *now.LastPoint != 3 {
		t.Fatalf("points %+v", points)
	}
	// Number 2 is gone for good.
	refused(t, e.send("POST", "/commands/change-document", contracts.ChangeDocumentCommand{
		CommandId: id(), DocumentId: document.Id, Revision: now.Revision, Content: text,
	}), 400, contracts.ErrorCodeInvalid)
}

func TestACommentCanSayNotLikeThis(t *testing.T) {
	e := newEnv(t)
	document := testkit.Document(t, e.store, contracts.ItemKindIdea, e.idea("x").Id, threeParts)
	part := (*e.document(document.Id).Parts)[1]
	yes := true
	for _, one := range []contracts.CommentOnDocumentCommand{
		{NotRight: &yes, ForClient: &yes},
		{ForClient: &yes},
	} {
		one.CommandId, one.DocumentId, one.PartId, one.Words, one.Text = id(), document.Id, part.Id, "30 days", "14 is enough"
		want[contracts.CommandAnswer](t, e.send("POST", "/commands/comment-on-document", one), 200)
	}
	all := want[[]contracts.DocumentComment](t, e.send("GET", "/documents/"+document.Id+"/comments", nil), 200)
	if len(all) != 2 || all[0].NotRight == nil || all[0].ForClient == nil || all[1].NotRight != nil || all[1].ForClient != nil {
		t.Fatalf("comments %+v", all)
	}
}
