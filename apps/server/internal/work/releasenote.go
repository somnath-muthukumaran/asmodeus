package work

import (
	"context"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	wordNoteText   = "Word the release note."
	emptyNoteText  = "This release has no tickets yet."
	noLineText     = "The release note has no line for this ticket."
	notWordedText  = "I could not read what the agent wrote. Try it again."
	nobodyTookText = "No agent took it. Try it again."
	mostNoteSigns  = 500
	// aboutTickets is what an agent reads about all tickets together.
	aboutTickets = 60_000
	aboutTicket  = 2_000
)

func linesIn(release contracts.Release) []contracts.NoteLine {
	if release.NoteLines == nil {
		return nil
	}
	return *release.NoteLines
}

// draftLine is what code says about a ticket before anybody words it.
func draftLine(t contracts.Ticket) contracts.NoteLine {
	line := contracts.NoteLine{TicketId: t.Id, Kind: contracts.NoteKindNew, WrittenBy: contracts.NoteLineWrittenByApp}
	switch {
	case slices.Contains(t.Risks, contracts.RiskKindBreaksAgreement) || slices.Contains(t.Risks, contracts.RiskKindMigration):
		line.Kind = contracts.NoteKindCare
	case t.Kind == contracts.TicketKindBug:
		line.Kind = contracts.NoteKindFixed
	}
	line.Text = short(t.Title, mostNoteSigns-1)
	if !strings.HasSuffix(line.Text, "…") {
		line.Text = strings.TrimRight(line.Text, ".") + "."
	}
	return line
}

// noteOf has one line for each ticket of the release and for no other.
func noteOf(r store.Reader, release contracts.Release) ([]contracts.NoteLine, []contracts.Ticket, error) {
	tickets, err := ticketsIn(r, release)
	if err != nil {
		return nil, nil, err
	}
	kept, lines := linesIn(release), []contracts.NoteLine{}
	for _, t := range tickets {
		line := draftLine(t)
		if i := slices.IndexFunc(kept, func(l contracts.NoteLine) bool { return l.TicketId == t.Id }); i >= 0 {
			line = kept[i]
		}
		lines = append(lines, line)
	}
	return lines, tickets, nil
}

// ReleaseNote reads the note of a release, and how far an agent is with it.
func (s *Service) ReleaseNote(id string) (note contracts.ReleaseNote, err error) {
	release, err := store.Get[contracts.Release](s.Store, id)
	if err != nil {
		return note, err
	}
	if note.Lines, _, err = noteOf(s.Store, release); err != nil || release.NoteMessageId == nil {
		return note, err
	}
	asked, err := store.Get[contracts.Message](s.Store, *release.NoteMessageId)
	if err != nil {
		return note, err
	}
	failed := func(because string) {
		note.Wording, note.FailedBecause = new(contracts.ReleaseNoteWordingFailed), &because
	}
	switch stepOf(asked) {
	case contracts.MessageStepWaiting:
		if s.Now().Sub(asked.UpdatedAt) > answersFor {
			failed(nobodyTookText)
		} else {
			note.Wording = new(contracts.ReleaseNoteWordingWaiting)
		}
	case contracts.MessageStepWording:
		note.Wording = new(contracts.ReleaseNoteWordingWorking)
	case contracts.MessageStepFailed, contracts.MessageStepStopped:
		failed(text(asked.NoAnswerBecause))
	}
	return note, nil
}

// putLines keeps lines, and forgets those of tickets that have left.
func (s *step) putLines(release *contracts.Release, lines []contracts.NoteLine) {
	kept := slices.DeleteFunc(slices.Clone(linesIn(*release)), func(l contracts.NoteLine) bool {
		return !slices.Contains(release.TicketIds, l.TicketId) ||
			slices.ContainsFunc(lines, func(n contracts.NoteLine) bool { return n.TicketId == l.TicketId })
	})
	kept = append(kept, lines...)
	release.NoteLines = &kept
}

// writeLines takes the words of a person. Only what is new counts as theirs.
func (s *step) writeLines(release *contracts.Release, texts []contracts.NoteLineText) error {
	if closed(*release) {
		return refuse(contracts.ErrorCodeWrongStep, releaseOverText)
	}
	now, _, err := noteOf(s, *release)
	if err != nil {
		return err
	}
	lines := []contracts.NoteLine{}
	for _, one := range texts {
		i := slices.IndexFunc(now, func(l contracts.NoteLine) bool { return l.TicketId == one.TicketId })
		if i < 0 {
			return invalid(noLineText)
		}
		words := cover(strings.Join(strings.Fields(one.Text), " "))
		if words == "" || utf8.RuneCountInString(words) > mostNoteSigns {
			return invalid("A line of the release note has 1 to 500 signs.")
		}
		if words == now[i].Text {
			continue
		}
		now[i].Text, now[i].WrittenBy = words, contracts.NoteLineWrittenByPerson
		lines = append(lines, now[i])
	}
	if len(lines) > 0 {
		s.putLines(release, lines)
	}
	return nil
}

// WordNote lets a small model word the lines that no person wrote.
func (s *Service) WordNote(ctx context.Context, person contracts.Person, cmd contracts.WordNoteCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameWordNote, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		release, err := store.Get[contracts.Release](st, cmd.ReleaseId)
		if err != nil {
			return none, err
		}
		app, err := store.Get[contracts.App](st, release.AppId)
		if err != nil {
			return none, err
		}
		lines, _, err := noteOf(st, release)
		switch {
		case err != nil:
			return none, err
		case closed(release):
			return none, refuse(contracts.ErrorCodeWrongStep, releaseOverText)
		case isTrue(app.AskBeforeWork):
			return none, refuse(contracts.ErrorCodeWrongStep, yesFirstText)
		case len(lines) == 0:
			return none, refuse(contracts.ErrorCodeWrongStep, emptyNoteText)
		}
		effect := contracts.EffectNothing
		if slices.ContainsFunc(lines, func(l contracts.NoteLine) bool { return l.WrittenBy != contracts.NoteLineWrittenByPerson }) {
			asked, err := st.askForWords(&release, person.Id)
			if err != nil {
				return none, err
			}
			if asked {
				effect = contracts.EffectDone
			}
		}
		return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKindRelease, Id: release.Id, Revision: release.Revision}, nil
	})
}

// wordByItself asks for the words when the release is about to be decided, and
// some lines are still drafts. The computer of its owner does it.
func (s *step) wordByItself(id string) error {
	release, err := store.Get[contracts.Release](s, id)
	if err != nil {
		return err
	}
	app, err := store.Get[contracts.App](s, release.AppId)
	if err != nil || isTrue(app.AskBeforeWork) {
		return err
	}
	lines, _, err := noteOf(s, release)
	if err != nil || !slices.ContainsFunc(lines, func(l contracts.NoteLine) bool { return l.WrittenBy == contracts.NoteLineWrittenByApp }) {
		return err
	}
	_, err = s.askForWords(&release, release.OwnerId)
	return err
}

// askForWords leaves a message for the agents of a person, in a chat of its own.
func (s *step) askForWords(release *contracts.Release, personID string) (bool, error) {
	if release.NoteMessageId != nil {
		before, err := store.Get[contracts.Message](s, *release.NoteMessageId)
		if err != nil {
			return false, err
		}
		at := stepOf(before)
		lost := readTimes[at] > 0 && s.Now().Sub(before.UpdatedAt) > readTimes[at] ||
			at == contracts.MessageStepWaiting && text(before.PersonId) != personID
		if (at == contracts.MessageStepWaiting || at == contracts.MessageStepWording) && !lost {
			// What waits reads the tickets when it is taken.
			if at == contracts.MessageStepWording {
				return false, nil
			}
			return false, s.waitAgain(&before)
		}
		if lost {
			if err := s.forget(before); err != nil {
				return false, err
			}
			if err := s.setStep(&before, contracts.MessageStepStopped, ""); err != nil {
				return false, err
			}
		}
	}
	in := contracts.Chat{PersonId: personID, AppId: &release.AppId, ReleaseId: &release.Id, LastAt: s.Now().UTC()}
	if err := s.save(&in); err != nil {
		return false, err
	}
	asked := contracts.Message{ChatId: in.Id, PersonId: &personID, Text: wordNoteText, Step: new(contracts.MessageStepWaiting)}
	if err := s.save(&asked); err != nil {
		return false, err
	}
	release.NoteMessageId = &asked.Id
	return true, s.save(release)
}

// toWord are the tickets whose lines a person did not write, with what was
// written about them.
func (s *step) toWord(releaseID string) (*[]contracts.NoteTicket, error) {
	release, err := store.Get[contracts.Release](s, releaseID)
	if err != nil || closed(release) {
		return nil, err
	}
	lines, tickets, err := noteOf(s, release)
	if err != nil {
		return nil, err
	}
	var all []contracts.NoteTicket
	for i, t := range tickets {
		if lines[i].WrittenBy == contracts.NoteLineWrittenByPerson {
			continue
		}
		documents, err := store.List[contracts.Document](s, of(contracts.ItemKindTicket, t.Id))
		if err != nil {
			return nil, err
		}
		var about []string
		for _, d := range documents {
			if d.Content != nil && (d.Type == contracts.DocumentTypeNote || d.Type == contracts.DocumentTypeTicketPlan) {
				about = append(about, *d.Content)
			}
		}
		words := []rune(strings.Join(about, "\n\n"))
		all = append(all, contracts.NoteTicket{
			Number: string(t.Number), Title: t.Title, Kind: draftLine(t).Kind,
			About: string(words[:min(len(words), aboutTicket, aboutTickets/len(tickets))]),
		})
	}
	if all == nil {
		return nil, nil
	}
	return &all, nil
}

// takeWords keeps the lines of an agent. A line stands for a ticket of the
// release, or it is left out. What a person wrote meanwhile stays.
func (s *step) takeWords(releaseID string, asked *contracts.Message, body contracts.MessageAnswer) error {
	release, err := store.Get[contracts.Release](s, releaseID)
	if err != nil {
		return err
	}
	if closed(release) || text(release.NoteMessageId) != asked.Id {
		return s.setStep(asked, contracts.MessageStepDone, "")
	}
	now, tickets, err := noteOf(s, release)
	if err != nil {
		return err
	}
	var worded []contracts.WordedLine
	if body.Note != nil {
		worded = *body.Note
	}
	lines, open := []contracts.NoteLine{}, false
	for i, t := range tickets {
		if now[i].WrittenBy == contracts.NoteLineWrittenByPerson {
			continue
		}
		open = true
		at := slices.IndexFunc(worded, func(w contracts.WordedLine) bool { return w.Number == string(t.Number) })
		if at < 0 || !worded[at].Kind.Valid() {
			continue
		}
		words := cover(strings.Join(strings.Fields(worded[at].Text), " "))
		if words == "" || utf8.RuneCountInString(words) > mostNoteSigns {
			continue
		}
		lines = append(lines, contracts.NoteLine{TicketId: t.Id, Kind: worded[at].Kind, Text: words, WrittenBy: contracts.NoteLineWrittenByAgent})
	}
	if open && len(lines) == 0 {
		return s.setStep(asked, contracts.MessageStepFailed, notWordedText)
	}
	if err := s.setStep(asked, contracts.MessageStepDone, ""); err != nil {
		return err
	}
	s.putLines(&release, lines)
	return s.change(store.Change{Object: &release, Note: "The release note is worded."})
}
