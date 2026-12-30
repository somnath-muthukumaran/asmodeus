package work

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/documents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func fingerprint(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

// write gives a document new text. A signed version is never changed, and a
// review starts over.
func write(document *contracts.Document, version int, content string) {
	if version != document.Version || document.State == contracts.DocumentStateInReview {
		document.State = contracts.DocumentStateWriting
	}
	parts := inParts(*document, content)
	document.Version, document.Content, document.Parts = version, &content, &parts
}

// known adds the facts and the screens to the fingerprint: what was built on a fact that changed
// is out of date, also when the text stayed the same. How sure one is of a fact
// does not count, so confirming it changes nothing below.
func known(document *contracts.Document) {
	all := []string{*document.Content}
	for _, fact := range document.Facts {
		all = append(all, fact.Text, text(fact.Source))
	}
	if document.Screens != nil {
		for _, row := range *document.Screens {
			all = append(all, row.Id, row.Name, string(row.Change), row.Why)
		}
	}
	document.Fingerprint = fingerprint(strings.Join(all, "\x00"))
}

// writeDocument saves the text of an agent or of the engine as the document of
// its type.
func (s *step) writeDocument(kind contracts.ItemKind, id string, handed contracts.HandedDocument) (contracts.DocumentRef, error) {
	var none contracts.DocumentRef
	documents, err := store.List[contracts.Document](s, of(kind, id))
	if err != nil {
		return none, err
	}
	var document contracts.Document
	if i := slices.IndexFunc(documents, func(d contracts.Document) bool { return d.Type == handed.Type }); i >= 0 {
		document = documents[i]
		version, err := contracts.CheckChangeDocument(document, document.Revision)
		if err != nil {
			return none, err
		}
		// The text of a person stays theirs as long as no word of it changes.
		if document.Content == nil || *document.Content != handed.Content {
			document.AuthorId = nil
		}
		write(&document, version, handed.Content)
	} else {
		number, err := s.numberOf(kind, id)
		if err != nil {
			return none, err
		}
		document = contracts.Document{
			ItemKind: kind, ItemId: id, Type: handed.Type, Version: 1, Facts: []contracts.Fact{},
			File: fileOf(kind, number, handed.Type), State: contracts.DocumentStateWriting,
		}
		write(&document, 1, handed.Content)
	}
	if handed.Facts != nil {
		document.Facts = handed.Facts
	}
	if handed.Points != nil {
		if err := setPoints(&document, *handed.Points); err != nil {
			return none, err
		}
	}
	if handed.Screens != nil {
		if err := contracts.CheckMap(*handed.Screens); err != nil {
			return none, invalid(err.Error())
		}
		document.Screens = handed.Screens
	}
	known(&document)
	if err := s.save(&document); err != nil {
		return none, err
	}
	return refOf(document), nil
}

// setPoints keeps the numbering of the points of a document.
func setPoints(document *contracts.Document, points []contracts.Point) error {
	before := contracts.PointList{}
	if document.Points != nil {
		before.Points = *document.Points
	}
	if document.LastPoint != nil {
		before.LastPoint = *document.LastPoint
	}
	after := contracts.PointList{Points: points, LastPoint: before.LastPoint}
	for _, p := range points {
		after.LastPoint = max(after.LastPoint, p.Number)
	}
	if err := contracts.CheckPoints(before, after); err != nil {
		return invalid(err.Error())
	}
	document.Points, document.LastPoint = &after.Points, &after.LastPoint
	return nil
}

func (s *step) numberOf(kind contracts.ItemKind, id string) (string, error) {
	it, err := load(s, kind, id)
	if err != nil {
		return "", err
	}
	switch kind {
	case contracts.ItemKindIdea:
		return it.idea.Number, nil
	case contracts.ItemKindTicket:
		return it.ticket.Number, nil
	}
	return it.task.Number, nil
}

func refOf(d contracts.Document) contracts.DocumentRef {
	return contracts.DocumentRef{DocumentId: d.Id, Version: d.Version, Fingerprint: d.Fingerprint}
}

// reading is what each stage works from. When one of these changes, its result
// is out of date.
var reading = map[contracts.StageKey][]contracts.DocumentType{
	contracts.StageKeyDiscovery: {"brief", "note"},
	contracts.StageKeyPrd:       {"brief", "requirements", "note"},
	contracts.StageKeyMap:       {"requirements", "note", "screen_map"},
	contracts.StageKeyScreens:   {"requirements", "note", "screen_map", "screen"},
	contracts.StageKeySlicing:   {"requirements", "note", "screen_map", "split"},
	contracts.StageKeyPlan:      {"note", "requirements", "screen_map", "screen", "split", "ticket_plan"},
	contracts.StageKeyTests:     {"note", "requirements", "ticket_plan", "tests"},
	contracts.StageKeyBuild:     {"note", "requirements", "screen", "ticket_plan", "tests"},
	contracts.StageKeyReview:    {"note", "requirements", "ticket_plan"},
	contracts.StageKeyTesting:   {"note", "requirements", "ticket_plan"},
	contracts.StageKeyRelease:   {"note", "requirements", "ticket_plan"},
}

// readable lists the documents a stage run works from, for a ticket also those
// of its idea.
func (s *step) readable(run contracts.StageRun) ([]contracts.DocumentRef, error) {
	documents, err := store.List[contracts.Document](s, of(run.ItemKind, run.ItemId))
	if err != nil {
		return nil, err
	}
	if run.ItemKind == contracts.ItemKindTicket {
		ticket, err := store.Get[contracts.Ticket](s, run.ItemId)
		if err != nil {
			return nil, err
		}
		if ticket.IdeaId != nil {
			above, err := store.List[contracts.Document](s, of(contracts.ItemKindIdea, *ticket.IdeaId))
			if err != nil {
				return nil, err
			}
			for _, d := range above {
				if d, err = s.inUse(d); err != nil {
					return nil, err
				}
				documents = append(documents, d)
			}
		}
	}
	refs := []contracts.DocumentRef{}
	for _, d := range documents {
		if slices.Contains(reading[run.Stage], d.Type) {
			refs = append(refs, refOf(d))
		}
	}
	return refs, nil
}

// ChangeDocument saves a document that a person changed.
func (s *Service) ChangeDocument(ctx context.Context, person contracts.Person, cmd contracts.ChangeDocumentCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameChangeDocument, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		document, err := store.Get[contracts.Document](st, cmd.DocumentId)
		if err != nil {
			return none, err
		}
		version, err := contracts.CheckChangeDocument(document, cmd.Revision)
		var refusal *contracts.Refusal
		if errors.As(err, &refusal) && refusal.Code == contracts.ErrorCodeConflict {
			return none, &Conflict{Message: refusal.Message, Sent: cmd, Saved: document}
		}
		if err != nil {
			return none, err
		}
		if cmd.Facts != nil {
			document.Facts = *cmd.Facts
		}
		return st.byPerson(document, version, cmd.Content)
	})
}

// byPerson saves a text that a person wrote or accepted.
func (s *step) byPerson(document contracts.Document, version int, content string) (contracts.CommandAnswer, error) {
	var none contracts.CommandAnswer
	write(&document, version, content)
	if found, there := documents.Points(content); there && document.Type == contracts.DocumentTypeRequirements {
		points := make([]contracts.Point, len(found))
		for i, p := range found {
			points[i] = contracts.Point{Number: p.Number, Text: p.Text}
		}
		if err := setPoints(&document, points); err != nil {
			return none, err
		}
	}
	known(&document)
	document.AuthorId = &s.person.Id
	if err := s.save(&document); err != nil {
		return none, err
	}
	voided, err := s.outdate(document, "")
	if err != nil {
		return none, err
	}
	if err := s.advance(document.ItemKind, document.ItemId); err != nil {
		return none, err
	}
	return contracts.CommandAnswer{
		Effect: contracts.EffectDone, Object: contracts.ObjectKindDocument, Id: document.Id,
		Revision: document.Revision, VoidedDecisionIds: voided,
	}, nil
}

// outdate voids every yes that covers the old text, and marks the work that was
// built on it, except in the stage run that wrote the new text.
func (s *step) outdate(changed contracts.Document, writer string) ([]string, error) {
	ref := refOf(changed)
	cards, err := store.List[contracts.Decision](s, store.Of{})
	if err != nil {
		return nil, err
	}
	// What was answered about an older version stays answered.
	over := []contracts.Decision{}
	for _, c := range contracts.VoidedBy(cards, ref) {
		waits, err := unsettled(s, c)
		if err != nil {
			return nil, err
		}
		if waits || c.Kind != contracts.DecisionKindStale {
			over = append(over, c)
		}
	}
	voided, err := s.void(over)
	if err != nil {
		return nil, err
	}
	runs, err := store.List[contracts.StageRun](s, store.Of{})
	if err != nil {
		return nil, err
	}
	used, err := s.inUse(changed)
	if err != nil {
		return nil, err
	}
	for _, run := range contracts.ReadOld(runs, ref) {
		if run.Id == writer {
			continue
		}
		// A ticket works with the signed version until the next one is signed. Only
		// its merge waits.
		if run.ItemKind == contracts.ItemKindTicket && used.Version != changed.Version && run.Stage != contracts.StageKeyRelease {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return nil, err
		}
		done, _ := jobsDone(jobs)
		waitingMerge := run.Stage == contracts.StageKeyRelease && run.State == contracts.StageRunStateWaiting
		// A run that only waits for a yes keeps its own text, with a new card.
		own := slices.ContainsFunc(run.Wrote, func(r contracts.DocumentRef) bool { return r.DocumentId == ref.DocumentId })
		settled := done && len(jobs) > 0 && !own && run.Stage != contracts.StageKeyRelease &&
			(run.State == contracts.StageRunStateChecking || run.State == contracts.StageRunStateDeciding)
		for _, job := range jobs {
			switch {
			case job.End != nil:
				continue
			case waitingMerge:
				err = s.endJob(job, contracts.JobEndCancelled)
			case job.Computer != nil:
				job.OutOfDate = true
				err = s.save(&job)
			}
			if err != nil {
				return nil, err
			}
		}
		if waitingMerge || settled {
			if err := s.sendBackRun(run, changedSince); err != nil {
				return nil, err
			}
		}
	}
	return voided, nil
}
