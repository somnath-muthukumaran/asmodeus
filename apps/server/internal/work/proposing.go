package work

import (
	"slices"
	"strconv"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	textMoved  = "The text was changed while I read it. Send the message again."
	doesNotFit = "What the agent suggested does not fit the text. Send the message again."
	// rejectedLately is how many rejected suggestions an agent hears of.
	rejectedLately = 20
)

// askForChanges tells the agent that writes a document what should change in it.
// When none does, an agent suggests the changes in the text.
func (s *step) askForChanges(it item, documentID, said string) (string, error) {
	document, err := store.Get[contracts.Document](s, documentID)
	if err != nil {
		return "", err
	}
	if document.ItemKind != it.kind || document.ItemId != it.id() || document.Content == nil {
		return "", invalid("Name a text of this " + string(it.kind) + ".")
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return "", err
	}
	for _, run := range runs {
		if stageDocument[run.Stage] != document.Type {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return "", err
		}
		for _, job := range jobs {
			if job.End == nil && job.Copy == nil {
				return it.id(), s.instruct(it, said)
			}
		}
	}
	return s.writeAbout(it, said, false, &contracts.DocumentRef{
		DocumentId: document.Id, Version: document.Version, Fingerprint: document.Fingerprint,
	})
}

// withDocument gives the agent the text that it suggests changes in, and what
// people did not want in it before.
func (s *step) withDocument(work *contracts.MessageWork, m contracts.Message) error {
	document, err := store.Get[contracts.Document](s, m.Document.DocumentId)
	if err != nil {
		return err
	}
	parts := textParts(document)
	document.Parts = &parts
	work.Document, work.Text = &document, m.Text
	all, err := store.List[contracts.Suggestion](s, ofDocument(document.Id))
	if err != nil {
		return err
	}
	var rejected []string
	for _, one := range all {
		if one.State != suggestionRejected || one.SuggestedBy != contracts.SuggestedByAgent {
			continue
		}
		line := "- " + string(one.Kind) + ": " + strings.Join(strings.Fields(text(one.Text)+" "+text(one.Was)), " ")
		if one.RejectedWhy != nil && *one.RejectedWhy != "" {
			line += " (because: " + *one.RejectedWhy + ")"
		}
		rejected = append(rejected, line)
	}
	if len(rejected) > 0 {
		rejected = rejected[max(0, len(rejected)-rejectedLately):]
		work.Text += "\n\nRejected before. Do not suggest these again unless the message asks for it:\n" + strings.Join(rejected, "\n")
	}
	return nil
}

// takeChanges keeps what an agent suggests for a text. Nothing in the text
// changes before a person accepts it.
func (s *step) takeChanges(in *contracts.Chat, asked *contracts.Message, body contracts.MessageAnswer) error {
	document, err := store.Get[contracts.Document](s, asked.Document.DocumentId)
	if err != nil {
		return err
	}
	if document.Fingerprint != asked.Document.Fingerprint {
		return s.setStep(asked, contracts.MessageStepFailed, textMoved)
	}
	words := ""
	if body.Text != nil {
		if words, err = written(*body.Text); err != nil {
			return err
		}
	}
	var changes []contracts.ProposedChange
	if body.Changes != nil {
		changes = *body.Changes
	}
	var fits []contracts.Suggestion
	for _, change := range changes {
		one, err := suggestionOf(document, contracts.SuggestedChange{Kind: change.Kind, PartId: change.PartId, Text: change.Text},
			contracts.Suggestion{SuggestedBy: contracts.SuggestedByAgent, Why: cover(strings.TrimSpace(change.Why))})
		if err != nil {
			// The agent cannot be asked again here, and the person can.
			return s.setStep(asked, contracts.MessageStepFailed, doesNotFit)
		}
		fits = append(fits, one)
	}
	for _, one := range fits {
		if err := s.save(&one); err != nil {
			return err
		}
	}
	number := len(changes)
	answer := contracts.Message{Document: asked.Document, Suggested: &number}
	switch {
	case number == 0 && words == "":
		return s.setStep(asked, contracts.MessageStepFailed, noSenseText)
	case number == 0:
		answer.NothingChanged = new(true)
	case number == 1:
		answer.Text = "I suggested a change in the text. Accept it or reject it there."
	default:
		answer.Text = "I suggested " + strconv.Itoa(number) + " changes in the text. Accept or reject each one there."
	}
	answer.Text = strings.TrimSpace(strings.Join(slices.DeleteFunc([]string{words, answer.Text}, func(one string) bool { return one == "" }), "\n\n"))
	if err := s.reply(in, *asked, answer); err != nil {
		return err
	}
	return s.setStep(asked, contracts.MessageStepDone, "")
}
