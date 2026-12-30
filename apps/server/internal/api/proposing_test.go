package api

import (
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (a *agents) asksFor(ideaID, documentID, said string) {
	a.t.Helper()
	want[contracts.ItemConversation](a.t, a.send("POST", "/ideas/"+ideaID+"/messages", contracts.NewItemMessage{
		CommandId: id(), Text: said, Kind: contracts.NewItemMessageKindInstruction, DocumentId: &documentID,
	}), 200)
}

func (a *agents) suggested(documentID string) (open []contracts.Suggestion) {
	a.t.Helper()
	for _, one := range want[[]contracts.Suggestion](a.t, a.send("GET", "/documents/"+documentID+"/suggestions", nil), 200) {
		if one.State == contracts.SuggestionStateOpen {
			open = append(open, one)
		}
	}
	return open
}

func TestAnAgentSuggestsChangesInAText(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	d := a.until(contracts.StageKeyPrd)
	cmd := a.result(d)
	cmd.Documents[0].Content = pointsText("1. Pay later", "2. See the rest")
	cmd.Documents[0].Points = &[]contracts.Point{{Number: 1, Text: "Pay later"}, {Number: 2, Text: "See the rest"}}
	a.handIn(d, cmd)
	a.work()
	document := a.documents(idea.Id)[contracts.DocumentTypeRequirements]

	a.asksFor(idea.Id, document.Id, "In parts, please")
	w := a.taken()
	if w.Step != contracts.MessageStepAnswering || w.Document == nil || len(*w.Document.Parts) != 3 || len(w.Repositories) != 0 ||
		!strings.Contains(w.Instructions, "Suggesting changes") {
		t.Fatalf("%+v", w)
	}
	parts := *w.Document.Parts
	changed, added := "1. Pay in parts", "3. Stop paying"
	want[contracts.Message](t, a.env.handIn(w, contracts.MessageAnswer{Text: ptr("Two things."), Changes: &[]contracts.ProposedChange{
		{Kind: contracts.SuggestionKindChange, PartId: &parts[1].Id, Text: &changed, Why: "Asked for"},
		{Kind: contracts.SuggestionKindAdd, PartId: &parts[2].Id, Text: &added, Why: "It was missing"},
	}}), 200)
	now := a.documents(idea.Id)[contracts.DocumentTypeRequirements]
	if now.Fingerprint != document.Fingerprint {
		t.Fatal("the text changed without a yes")
	}
	open := a.suggested(document.Id)
	if len(open) != 2 || open[0].SuggestedBy != contracts.SuggestedByAgent || open[0].Why != "Asked for" {
		t.Fatalf("%+v", open)
	}
	last := contracts.Message{}
	for _, m := range testkit.List[contracts.Message](t, a.store) {
		if m.AnswersId != nil && *m.AnswersId == w.MessageId {
			last = m
		}
	}
	if !strings.Contains(last.Text, "2 changes") || last.Suggested == nil || *last.Suggested != 2 || last.NothingChanged != nil {
		t.Fatalf("%+v", last)
	}

	for i, accept := range []bool{true, false} {
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/answer-suggestion", contracts.AnswerSuggestionCommand{
			CommandId: id(), SuggestionId: open[i].Id, Accept: accept, Why: ptr("Too early"),
		}), 200)
	}
	if text := *a.documents(idea.Id)[contracts.DocumentTypeRequirements].Content; !strings.Contains(text, changed) || strings.Contains(text, added) {
		t.Fatal(text)
	}

	// What was rejected is told, and a text that moved meanwhile is left alone.
	a.asksFor(idea.Id, document.Id, "Anything else?")
	w = a.taken()
	if !strings.Contains(w.Text, "Stop paying") || !strings.Contains(w.Text, "Too early") {
		t.Fatal(w.Text)
	}
	a.requirements(idea.Id, pointsText("1. Pay in ten parts", "2. See the rest"))
	answer := want[contracts.Message](t, a.env.handIn(w, contracts.MessageAnswer{Changes: &[]contracts.ProposedChange{
		{Kind: contracts.SuggestionKindRemove, PartId: &parts[2].Id, Why: "Not needed"},
	}}), 200)
	if *answer.Step != contracts.MessageStepFailed || len(a.suggested(document.Id)) != 0 {
		t.Fatalf("%s %s %+v", *answer.Step, text(answer.NoAnswerBecause), a.suggested(document.Id))
	}

	// One that does not fit fails as a whole, and says so.
	a.asksFor(idea.Id, document.Id, "Once more")
	w = a.taken()
	parts = *w.Document.Parts
	answer = want[contracts.Message](t, a.env.handIn(w, contracts.MessageAnswer{Changes: &[]contracts.ProposedChange{
		{Kind: contracts.SuggestionKindRemove, PartId: &parts[2].Id, Why: "Not needed"},
		{Kind: contracts.SuggestionKindRemove, PartId: ptr("gone"), Why: "Not needed"},
	}}), 200)
	if *answer.Step != contracts.MessageStepFailed || len(a.suggested(document.Id)) != 0 {
		t.Fatalf("%s %s %+v", *answer.Step, text(answer.NoAnswerBecause), a.suggested(document.Id))
	}
}

func TestAnAgentThatWritesATextIsToldAtOnce(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	d := a.until(contracts.StageKeyPrd)
	a.handIn(d, a.result(d))
	document := a.documents(idea.Id)[contracts.DocumentTypeRequirements]
	// The second reader never changes a text, so it is no use to tell it.
	a.asksFor(idea.Id, document.Id, "In parts, please")
	if w := a.taken(); w.Document == nil {
		t.Fatalf("%+v", w)
	}
	a.work()
	a.sendBack(contracts.DecisionKindWhat, "Too long", "")
	d = a.until(contracts.StageKeyPrd)
	a.asksFor(idea.Id, document.Id, "Shorter")
	a.nothingWaits()
	if job := testkit.Get[contracts.Job](t, a.store, d.Job.Id); job.Messages == nil || (*job.Messages)[len(*job.Messages)-1].Text != "Shorter" {
		t.Fatalf("%+v", job.Messages)
	}
	refused(t, a.send("POST", "/ideas/"+idea.Id+"/messages", contracts.NewItemMessage{
		CommandId: id(), Text: "x", Kind: contracts.NewItemMessageKindInstruction, DocumentId: ptr("missing"),
	}), 404, contracts.ErrorCodeNotFound)
}
