package work

import (
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// noteDocument is the note of a fix or a clear change, with numbered points.
func noteDocument(note contracts.NoteText) contracts.HandedDocument {
	var texts []string
	if note.Points != nil {
		texts = *note.Points
	}
	if len(texts) == 0 {
		texts = []string{note.Text}
	}
	points := make([]contracts.Point, len(texts))
	for i, t := range texts {
		points[i] = contracts.Point{Number: i + 1, Text: t}
	}
	content := note.Text + "\n\nWhere: " + note.Where + "\n\nHow to check: " + note.HowToCheck
	return contracts.HandedDocument{Type: contracts.DocumentTypeNote, Content: content, Points: &points}
}

func checkNote(note *contracts.NoteText) error {
	if note == nil || strings.TrimSpace(note.Text) == "" {
		return invalid("Write the note: what is wrong or wanted, where, and how to check it.")
	}
	return nil
}

// noteIfNone writes the note of an idea that has none, from what was said.
func (s *step) noteIfNone(it item) error {
	documents, err := store.List[contracts.Document](s, of(it.kind, it.id()))
	if err != nil || slices.ContainsFunc(documents, func(d contracts.Document) bool { return d.Type == contracts.DocumentTypeNote }) {
		return err
	}
	said := it.idea.Title
	if problem := text(it.idea.Problem); problem != "" {
		said += ": " + problem
	}
	_, err = s.writeDocument(it.kind, it.id(), noteDocument(contracts.NoteText{Text: said}))
	return err
}
