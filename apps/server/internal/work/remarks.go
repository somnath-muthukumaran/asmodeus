package work

import (
	"context"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func remarkID(ticketID string) string { return ticketID + "." + newToken() }

// RemarkTicket is the ticket that a remark belongs to.
func RemarkTicket(id string) string {
	ticketID, _, _ := strings.Cut(id, ".")
	return ticketID
}

func remarksKey(ticketID string) string { return "remarks/" + ticketID }

// remarkStep is one line of what happened to the remarks of a ticket. Nothing is
// written over: a remark that was taken back or sent has a second line.
type remarkStep struct {
	Remark *contracts.Remark `json:"remark,omitempty"`
	// Line is what a dismissed finding is known by to the engine.
	Line string `json:"line,omitempty"`
	// TakenBack and Sent are the ids of remarks before.
	TakenBack string    `json:"takenBack,omitempty"`
	Sent      []string  `json:"sent,omitempty"`
	At        time.Time `json:"at"`
}

type remark struct {
	contracts.Remark
	line string
}

// remarksOf lists the remarks of a ticket that count, the oldest first.
func remarksOf(r store.Reader, ticketID string) (all []remark, steps int, err error) {
	for ; ; steps++ {
		one, found, err := keptAs[remarkStep](r, remarksKey(ticketID), steps+1)
		if err != nil || !found {
			return all, steps, err
		}
		if one.Remark != nil {
			all = append(all, remark{Remark: *one.Remark, line: one.Line})
		}
		if one.TakenBack != "" {
			all = slices.DeleteFunc(all, func(m remark) bool { return m.Id == one.TakenBack })
		}
		for i := range all {
			if slices.Contains(one.Sent, all[i].Id) {
				all[i].SentAt = &one.At
			}
		}
	}
}

func (s *step) noteRemark(ticketID string, one remarkStep) error {
	_, steps, err := remarksOf(s, ticketID)
	if err != nil {
		return err
	}
	one.At = s.Now().UTC()
	return s.keepNumber(remarksKey(ticketID), steps+1, one)
}

// mayRemark refuses once the code of a ticket is in main.
func mayRemark(ticket contracts.Ticket) error {
	if beyondTests(ticket) {
		return refuse(contracts.ErrorCodeWrongStep, "This ticket is in main or closed.")
	}
	return nil
}

func (s *step) ticketAnswer(id string, effect contracts.Effect) (contracts.CommandAnswer, error) {
	ticket, err := store.Get[contracts.Ticket](s, id)
	return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKindTicket, Id: id, Revision: ticket.Revision}, err
}

// Comment keeps a comment on a line of the code of a ticket.
func (s *Service) Comment(ctx context.Context, person contracts.Person, cmd contracts.CommentCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameComment, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		ticket, err := store.Get[contracts.Ticket](st, cmd.TicketId)
		if err != nil {
			return none, err
		}
		if err := mayRemark(ticket); err != nil {
			return none, err
		}
		said := cover(strings.TrimSpace(cmd.Text))
		if said == "" || len([]rune(said)) > 5000 || cmd.Line < 1 {
			return none, invalid("Write what has to change on this line.")
		}
		found, err := st.changedAt(ticket.Id, cmd.RepositoryId, cmd.Commit, cmd.Path)
		if err != nil {
			return none, err
		}
		if !found {
			return none, refuse(contracts.ErrorCodeNotFound, "This ticket did not change this file.")
		}
		one := contracts.Remark{
			Id: remarkID(ticket.Id), Kind: contracts.RemarkKindComment, PersonId: person.Id, At: st.Now().UTC(), Text: said,
			RepositoryId: &cmd.RepositoryId, Path: &cmd.Path, Line: &cmd.Line, Commit: &cmd.Commit,
		}
		return st.addRemark(ticket, one, "")
	})
}

// changedAt says whether a job of the ticket changed a file in a commit.
func (s *step) changedAt(ticketID, repository, commit, name string) (bool, error) {
	runs, err := runsOf(s, contracts.ItemKindTicket, ticketID)
	if err != nil {
		return false, err
	}
	for _, run := range runs {
		if !slices.Contains(writesCode, run.Stage) {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return false, err
		}
		for _, job := range jobs {
			if text(job.RepositoryId) != repository {
				continue
			}
			kept, err := checkpointsOf(s, job.Id)
			if err != nil {
				return false, err
			}
			for _, c := range kept {
				if c.Commit == commit && slices.ContainsFunc(c.Files, func(f contracts.ChangedFile) bool { return f.Path == name }) {
					return true, nil
				}
			}
		}
	}
	return false, nil
}

// addRemark keeps a remark. An agent that works on the code reads it at its next
// checkpoint, otherwise it waits for the next round.
func (s *step) addRemark(ticket contracts.Ticket, one contracts.Remark, line string) (contracts.CommandAnswer, error) {
	var none contracts.CommandAnswer
	added := remarkStep{Remark: &one, Line: line}
	if one.Kind != contracts.RemarkKindDismissed {
		told, err := s.tellBuilder(ticket.Id, one)
		if err != nil {
			return none, err
		}
		if told {
			added.Sent = []string{one.Id}
		}
	}
	if err := s.noteRemark(ticket.Id, added); err != nil {
		return none, err
	}
	// What people see of the ticket has changed.
	if err := s.change(store.Change{Object: &ticket, Note: one.Text}); err != nil {
		return none, err
	}
	return s.ticketAnswer(ticket.Id, contracts.EffectDone)
}

func placeOf(one contracts.Remark) string {
	place := text(one.Path)
	if place != "" && one.Line != nil {
		place += ":" + strconv.Itoa(*one.Line)
	}
	return place
}

// tellBuilder gives a remark to an agent that writes the code now.
func (s *step) tellBuilder(ticketID string, one contracts.Remark) (bool, error) {
	runs, err := runsOf(s, contracts.ItemKindTicket, ticketID)
	if err != nil {
		return false, err
	}
	run, ok := latestRun(runs, contracts.StageKeyBuild)
	if !ok || ended(run) {
		return false, nil
	}
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return false, err
	}
	for _, job := range jobs {
		if job.End != nil || isTrue(job.RulesOnly) || withPerson(job) || one.RepositoryId != nil && text(job.RepositoryId) != *one.RepositoryId {
			continue
		}
		said := one.Text
		if place := placeOf(one); place != "" {
			said = "About " + place + ": " + said
		}
		messages := []contracts.JobMessage{}
		if job.Messages != nil {
			messages = *job.Messages
		}
		messages = append(messages, contracts.JobMessage{PersonId: one.PersonId, Text: said, Time: one.At})
		job.Messages = &messages
		return true, s.save(&job)
	}
	return false, nil
}

// personCheck is what a remark is called where an agent reads it.
const personCheck = "A person"

// waitingRemarks are the remarks that go along with a new job of the build, and
// only with one.
func (s *step) waitingRemarks(ticketID, repository string) ([]contracts.Failure, error) {
	all, _, err := remarksOf(s, ticketID)
	if err != nil {
		return nil, err
	}
	var found []contracts.Failure
	var sent []string
	for _, one := range all {
		if one.Kind == contracts.RemarkKindDismissed || one.SentAt != nil || one.RepositoryId != nil && *one.RepositoryId != repository {
			continue
		}
		happened := one.Text
		if place := placeOf(one.Remark); place != "" && one.Kind == contracts.RemarkKindComment {
			happened = "About " + place + ": " + happened
		}
		found, sent = append(found, contracts.Failure{Check: personCheck, Happened: happened, Tried: []string{}}), append(sent, one.Id)
	}
	if len(sent) == 0 {
		return nil, nil
	}
	return found, s.noteRemark(ticketID, remarkStep{Sent: sent})
}

// dismissed are the findings that a person does not want repaired, as the engine
// knows them.
func (s *step) dismissed(ticketID string) ([]string, error) {
	all, _, err := remarksOf(s, ticketID)
	lines := []string{}
	for _, one := range all {
		if one.Kind == contracts.RemarkKindDismissed {
			lines = append(lines, one.line)
		}
	}
	return lines, err
}

func findingID(jobID string, i int) string { return jobID + "." + strconv.Itoa(i+1) }

// findingLine is how a finding is known, also when it does not block.
func findingLine(f contracts.Finding) string {
	return lineOf(findingFailure(f))
}

func findingFailure(f contracts.Finding) contracts.Failure {
	return contracts.Failure{Check: reviewCheck, Happened: f.Text + " (" + text(f.Place) + ": " + text(f.HowToSee) + ")"}
}

// SettleFinding gives a finding to the agent or dismisses it.
func (s *Service) SettleFinding(ctx context.Context, person contracts.Person, cmd contracts.SettleFindingCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameSettleFinding, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		it, err := load(st, contracts.ItemKindTicket, cmd.TicketId)
		if err != nil {
			return none, err
		}
		if err := mayRemark(*it.ticket); err != nil {
			return none, err
		}
		if !cmd.How.Valid() {
			return none, invalid("A finding is given to the agent or dismissed.")
		}
		note := strings.TrimSpace(text(cmd.Note))
		if len([]rune(note)) > 5000 {
			return none, invalid("The reason is too long.")
		}
		if cmd.How == contracts.SettleFindingCommandHowDismiss && note == "" {
			return none, invalid("Say why it is fine as it is.")
		}
		finding, ok, err := st.findingOf(it, cmd.FindingId)
		if err != nil {
			return none, err
		}
		if !ok {
			return none, refuse(contracts.ErrorCodeOutOfDate, "There is a newer review. Look again.")
		}
		kind := contracts.RemarkKindGiven
		if cmd.How == contracts.SettleFindingCommandHowDismiss {
			kind = contracts.RemarkKindDismissed
		}
		all, _, err := remarksOf(st, it.id())
		if err != nil {
			return none, err
		}
		for _, one := range all {
			if text(one.FindingId) != cmd.FindingId {
				continue
			}
			if one.Kind == kind {
				return st.ticketAnswer(it.id(), contracts.EffectNothing)
			}
			return none, refuse(contracts.ErrorCodeWrongStep, "Somebody has answered this finding already. Take that back first.")
		}
		said := finding.Text
		if place := text(finding.Place); place != "" {
			said += " (" + place + ")"
		}
		remark := contracts.Remark{
			Id: remarkID(it.id()), Kind: kind, PersonId: person.Id, At: st.Now().UTC(), Text: cover(said), FindingId: &cmd.FindingId,
		}
		if kind == contracts.RemarkKindDismissed {
			why := cover(note)
			remark.Note = &why
		}
		return st.addRemark(*it.ticket, remark, findingLine(finding))
	})
}

// findingOf is a finding of the latest review that has a result.
func (s *step) findingOf(it item, id string) (contracts.Finding, bool, error) {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return contracts.Finding{}, false, err
	}
	_, reports, err := s.latestReview(runs)
	if err != nil {
		return contracts.Finding{}, false, err
	}
	for _, r := range reports {
		if r.Findings == nil {
			continue
		}
		for i, f := range *r.Findings {
			if findingID(r.job.Id, i) == id {
				return f, true, nil
			}
		}
	}
	return contracts.Finding{}, false, nil
}

// latestReview is the newest review that handed something in.
func (s *step) latestReview(runs []contracts.StageRun) (contracts.StageRun, []report, error) {
	reviews := slices.DeleteFunc(slices.Clone(runs), func(r contracts.StageRun) bool { return r.Stage != contracts.StageKeyReview })
	slices.SortStableFunc(reviews, func(a, b contracts.StageRun) int { return b.Attempt - a.Attempt })
	for _, run := range reviews {
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return run, nil, err
		}
		reports, err := s.reports(slices.DeleteFunc(jobs, contests))
		if err != nil || len(reports) > 0 {
			return run, reports, err
		}
	}
	return contracts.StageRun{}, nil, nil
}

// takeBackRemark takes back a comment or what was done with a finding.
func (s *step) takeBackRemark(id string) (contracts.CommandAnswer, error) {
	var none contracts.CommandAnswer
	ticketID := RemarkTicket(id)
	ticket, err := store.Get[contracts.Ticket](s, ticketID)
	if err != nil {
		return none, err
	}
	all, _, err := remarksOf(s, ticketID)
	if err != nil {
		return none, err
	}
	i := slices.IndexFunc(all, func(one remark) bool { return one.Id == id })
	if i < 0 {
		return s.ticketAnswer(ticketID, contracts.EffectNothing)
	}
	if err := mayRemark(ticket); err != nil {
		return none, err
	}
	switch one := all[i]; {
	case one.PersonId != s.person.Id:
		return none, refuse(contracts.ErrorCodeNotAllowed, "Only the person who said this can take it back.")
	case one.SentAt != nil:
		return none, refuse(contracts.ErrorCodeWrongStep, "An agent has this already.")
	}
	if err := s.noteRemark(ticketID, remarkStep{TakenBack: id}); err != nil {
		return none, err
	}
	if err := s.change(store.Change{Object: &ticket, Note: "Taken back: " + all[i].Text}); err != nil {
		return none, err
	}
	return s.ticketAnswer(ticketID, contracts.EffectDone)
}

// addWish writes a new wish into the note of a ticket, before anything is built.
// It becomes a point with a check of its own.
func (s *step) addWish(it item, wish string) error {
	wish = strings.TrimSpace(wish)
	documents, err := store.List[contracts.Document](s, of(it.kind, it.id()))
	if err != nil {
		return err
	}
	i := slices.IndexFunc(documents, func(d contracts.Document) bool { return d.Type == contracts.DocumentTypeNote })
	note := contracts.HandedDocument{Type: contracts.DocumentTypeNote, Content: it.ticket.Title}
	points, last := []contracts.Point{}, 0
	if i >= 0 {
		note.Content = text(documents[i].Content)
		if documents[i].Points != nil {
			points = slices.Clone(*documents[i].Points)
		}
		if documents[i].LastPoint != nil {
			last = *documents[i].LastPoint
		}
	}
	for _, p := range points {
		last = max(last, p.Number)
	}
	points = append(points, contracts.Point{Number: last + 1, Text: wish})
	added := wishMark + strings.Join(strings.Fields(wish), " ")
	// It stays before the way to check, which is read up to the end.
	if at := strings.LastIndex(note.Content, howToCheck); at >= 0 {
		note.Content = note.Content[:at] + added + note.Content[at:]
	} else {
		note.Content += added
	}
	note.Points = &points
	_, err = s.writeDocument(it.kind, it.id(), note)
	return err
}

const wishMark = "\n\nAlso wanted: "

// wishesOf are the points of a note that came up while the result was tried.
func wishesOf(note contracts.Document) (wanted []wantedCheck) {
	if note.Type != contracts.DocumentTypeNote || note.Points == nil {
		return nil
	}
	content := text(note.Content) + "\n\n"
	for _, p := range *note.Points {
		if strings.Contains(content, wishMark+strings.Join(strings.Fields(p.Text), " ")+"\n\n") {
			wanted = append(wanted, wantedCheck{point: &p.Number, text: p.Text, wish: true})
		}
	}
	return wanted
}

// cleanPath says whether a path stays inside its repository.
func cleanPath(name string) bool {
	return name != "" && name != "." && path.Clean(name) == name && !path.IsAbs(name) && name != ".." && !strings.HasPrefix(name, "../") &&
		!strings.ContainsAny(name, "\\\x00\r\n") &&
		!slices.ContainsFunc(strings.Split(name, "/"), func(part string) bool { return strings.EqualFold(part, ".git") })
}
