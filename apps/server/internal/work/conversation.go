package work

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// aboutSigns is how much of each document of an item an agent reads with a
// question about it.
const aboutSigns = 6000

// toldStates are the states of tasks that the conversation tells about.
var toldStates = []string{string(contracts.TaskStateStuck), string(contracts.TaskStateWaiting), string(contracts.TaskStateDone), string(contracts.TaskStateStopped)}

// Conversation is everything that happened to an idea or a ticket, the oldest
// first.
func (s *Service) Conversation(kind contracts.ItemKind, itemID string) (contracts.ItemConversation, error) {
	r, all := s.Store, contracts.ItemConversation{Entries: []contracts.ItemEntry{}}
	add := func(entry contracts.ItemEntry) { all.Entries = append(all.Entries, entry) }
	event := func(e contracts.Event, stage *contracts.StageKey, part *contracts.PartName) {
		entry := contracts.ItemEntry{At: e.At, Event: &struct {
			Event contracts.Event     `json:"event"`
			Part  *contracts.PartName `json:"part,omitempty"`
			Stage *contracts.StageKey `json:"stage,omitempty"`
		}{e, part, stage}}
		add(entry)
	}
	history, err := r.History(contracts.ObjectKind(kind), itemID)
	if err != nil {
		return all, err
	}
	for _, e := range history {
		moved := text(e.Before) != text(e.After)
		if moved || e.Command == contracts.EventCommandCreate || e.Command == contracts.EventCommandPause || e.Command == contracts.EventCommandContinue {
			event(e, nil, nil)
		}
	}
	tasks, err := store.List[contracts.Task](r, of(kind, itemID))
	if err != nil {
		return all, err
	}
	parts := map[string]contracts.PartName{}
	for _, task := range tasks {
		parts[task.Id] = task.Part
		history, err := r.History(contracts.ObjectKindTask, task.Id)
		if err != nil {
			return all, err
		}
		for _, e := range history {
			if text(e.Before) != text(e.After) && slices.Contains(toldStates, text(e.After)) {
				event(e, nil, &task.Part)
			}
		}
	}
	runs, err := runsOf(r, kind, itemID)
	if err != nil {
		return all, err
	}
	backs, err := cameBackIn(r, runs)
	if err != nil {
		return all, err
	}
	for _, run := range runs {
		jobs, err := jobsOf(r, run.Id)
		if err != nil {
			return all, err
		}
		for _, job := range jobs {
			if job.Messages == nil {
				continue
			}
			for _, m := range *job.Messages {
				// One instruction goes to several agents. It was read when the first one did.
				i := slices.IndexFunc(all.Entries, func(e contracts.ItemEntry) bool {
					return e.Instruction != nil && e.Instruction.PersonId == m.PersonId && e.Instruction.Text == m.Text && e.At.Equal(m.Time)
				})
				if i < 0 {
					add(contracts.ItemEntry{At: m.Time, Instruction: &m})
				} else if before := all.Entries[i].Instruction; before.ReadAt == nil {
					before.ReadAt = m.ReadAt
				}
			}
		}
		reports, err := reportsOf(r, jobs)
		if err != nil {
			return all, err
		}
		for _, one := range reports {
			entry := contracts.ItemEntry{At: one.job.UpdatedAt}
			entry.Report = &struct {
				// ByHand A person finished the work
				ByHand *bool    `json:"byHand,omitempty"`
				Done   []string `json:"done"`
				// JobId Its steps can be read, as long as they are kept
				JobId string              `json:"jobId"`
				Open  []string            `json:"open"`
				Part  *contracts.PartName `json:"part,omitempty"`
				Stage contracts.StageKey  `json:"stage"`
			}{JobId: one.job.Id, Done: one.Handover.Done, Open: one.Handover.Open, Stage: run.Stage}
			if one.job.ByHand != nil {
				yes := true
				entry.Report.ByHand = &yes
			}
			if one.job.TaskId != nil {
				if part, ok := parts[*one.job.TaskId]; ok {
					entry.Report.Part = &part
				}
			}
			add(entry)
		}
	}
	// After the reports, because it follows from them.
	all.Entries = append(all.Entries, backs...)
	cards, err := decisionsOf(r, kind, itemID)
	if err != nil {
		return all, err
	}
	for _, card := range cards {
		if card.State != contracts.DecisionStateVoid {
			add(contracts.ItemEntry{At: card.CreatedAt, Decision: &card})
		}
	}
	st := &step{Tx: onlyReads{s.Store}, Service: s}
	it, err := load(st, kind, itemID)
	if err != nil {
		return all, err
	}
	var requests []contracts.ChangeRequest
	if it.ticket != nil {
		if requests, err = st.changeRequests(it); err != nil {
			return all, err
		}
	}
	for _, one := range requests {
		add(contracts.ItemEntry{At: one.At, Asked: &one})
	}
	chats, err := store.List[contracts.Chat](r, store.Of{})
	if err != nil {
		return all, err
	}
	for _, c := range chats {
		about := isAbout(c, kind, itemID)
		// Whoever wrote it down may have wished for it in a chat of their own.
		if !about && (len(history) == 0 || c.PersonId != text(history[0].Actor.Id) || c.CreatedAt.After(history[0].At)) {
			continue
		}
		messages, err := messagesOf(r, c.Id)
		if err != nil {
			return all, err
		}
		if !about {
			if first := wishFor(messages, itemID); first != nil {
				add(contracts.ItemEntry{At: first.CreatedAt, Message: first})
			}
			continue
		}
		for _, m := range messages {
			add(contracts.ItemEntry{At: m.CreatedAt, Message: &m})
		}
	}
	slices.SortStableFunc(all.Entries, func(a, b contracts.ItemEntry) int { return a.At.Compare(b.At) })
	return all, nil
}

// isAbout says whether a chat holds what a person asked about an item.
func isAbout(c contracts.Chat, kind contracts.ItemKind, id string) bool {
	if kind == contracts.ItemKindIdea {
		return text(c.IdeaId) == id
	}
	return text(c.TicketId) == id
}

// wishFor is the message that an item was made from. One with other wishes in
// it is left out: those are nobody else's business.
func wishFor(messages []contracts.Message, itemID string) *contracts.Message {
	for _, answer := range messages {
		if answer.Wishes == nil || len(*answer.Wishes) != 1 || text((*answer.Wishes)[0].ItemId) != itemID {
			continue
		}
		i := slices.IndexFunc(messages, func(m contracts.Message) bool { return m.Id == text(answer.AnswersId) })
		if i >= 0 {
			return &messages[i]
		}
	}
	return nil
}

// cameBackIn says when the work came back to an agent without a person, and why.
func cameBackIn(r store.Reader, runs []contracts.StageRun) ([]contracts.ItemEntry, error) {
	var all []contracts.ItemEntry
	last := map[string]time.Time{}
	for _, run := range runs {
		reason, ok := strings.CutPrefix(text(run.Reason), rework)
		if !ok {
			reason, ok = strings.CutPrefix(text(run.Reason), trialWas)
		}
		if !ok || !run.SentBack {
			continue
		}
		// A review comes back together with the build, for the same reason.
		if at, ok := last[reason]; ok && run.UpdatedAt.Sub(at).Abs() < time.Second {
			continue
		}
		last[reason] = run.UpdatedAt
		var back cameBack
		if body, err := r.Report(cameBackKey(run.Id), 1); err != nil {
			return nil, err
		} else if body != nil {
			if err := json.Unmarshal(body, &back); err != nil {
				return nil, err
			}
		}
		reasons := []string{}
		for _, f := range back.Failures {
			reasons = append(reasons, cover(f.Check+": "+f.Happened))
		}
		if len(reasons) == 0 {
			reasons = strings.Split(cover(reason), "\n")
		}
		all = append(all, contracts.ItemEntry{At: run.UpdatedAt, Back: &struct {
			Reasons []string           `json:"reasons"`
			Stage   contracts.StageKey `json:"stage"`
		}{reasons, run.Stage}})
	}
	return all, nil
}

// WriteAbout asks a question about an idea or a ticket, or tells its agents or
// the owner of the idea something.
func (s *Service) WriteAbout(kind contracts.ItemKind) func(context.Context, contracts.Person, string, contracts.NewItemMessage) (contracts.ItemConversation, error) {
	return func(ctx context.Context, person contracts.Person, itemID string, body contracts.NewItemMessage) (contracts.ItemConversation, error) {
		var none contracts.ItemConversation
		said := cover(strings.TrimSpace(body.Text))
		if said == "" {
			return none, invalid("The message is empty.")
		}
		toOwner := body.Kind == contracts.NewItemMessageKindToOwner
		if toOwner && kind != contracts.ItemKindIdea {
			return none, invalid("Only the owner of an idea can be written to.")
		}
		id := ""
		err := s.once(ctx, person, &body.CommandId, map[string]any{itemID: body}, func(string) error { return nil }, func(st *step) error {
			it, err := load(st, kind, itemID)
			if err != nil {
				return err
			}
			if body.Kind == contracts.NewItemMessageKindInstruction {
				id = itemID
				if body.DocumentId == nil {
					return st.instruct(it, said)
				}
				id, err = st.askForChanges(it, *body.DocumentId, said)
				return err
			}
			id, err = st.writeAbout(it, said, toOwner, nil)
			return err
		}, func() string { return id })
		if err != nil {
			return none, err
		}
		return s.Conversation(kind, itemID)
	}
}

// instruct leaves a message for every agent that works on the item, or that
// will with the work that is planned now.
func (s *step) instruct(it item, said string) error {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	told, at := false, s.Now().UTC()
	for _, run := range runs {
		if run.Stage == contracts.StageKeyRelease {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return err
		}
		for _, job := range jobs {
			if job.End != nil {
				continue
			}
			messages := []contracts.JobMessage{}
			if job.Messages != nil {
				messages = *job.Messages
			}
			messages = append(messages, contracts.JobMessage{PersonId: s.person.Id, Text: said, Time: at})
			job.Messages, told = &messages, true
			if err := s.save(&job); err != nil {
				return err
			}
		}
	}
	if !told {
		return refuse(contracts.ErrorCodeWrongStep, "No agent works on this "+string(it.kind)+" now, so nobody would read it.")
	}
	return nil
}

// writeAbout writes into the chat that this person has with the item.
func (s *step) writeAbout(it item, said string, toOwner bool, about *contracts.DocumentRef) (string, error) {
	chats, err := store.List[contracts.Chat](s, store.Of{Kind: string(contracts.ObjectKindPerson), ID: s.person.Id})
	if err != nil {
		return "", err
	}
	i := slices.IndexFunc(chats, func(c contracts.Chat) bool { return isAbout(c, it.kind, it.id()) && !isTrue(c.Designs) })
	var in contracts.Chat
	if i >= 0 {
		in = chats[i]
	} else {
		in = contracts.Chat{PersonId: s.person.Id, LastAt: s.Now().UTC()}
		if it.idea != nil {
			in.AppId, in.IdeaId = &it.idea.AppId, &it.idea.Id
		} else {
			in.AppId, in.TicketId = &it.ticket.AppId, &it.ticket.Id
		}
		if err := s.save(&in); err != nil {
			return "", err
		}
	}
	one, err := s.write(&in, said, nil, nil)
	if err != nil {
		return "", err
	}
	if toOwner {
		// A person reads it, so no agent waits for it.
		one.ToOwner, one.Step = new(true), nil
	} else {
		one.Asks, one.Document = new(true), about
	}
	return one.Id, s.save(&one)
}

// aboutItem is what an agent has to know before it answers about an item.
func (s *step) aboutItem(it item) (string, error) {
	var b strings.Builder
	about := func(number, title string) {
		b.WriteString("It is about the " + string(it.kind) + " " + number + ", “" + title + "”. State: " + it.state() + ".")
		for _, flag := range *it.flags() {
			b.WriteString(" " + string(flag.Kind) + ": " + flag.Reason + ".")
		}
	}
	if it.idea != nil {
		about(string(it.idea.Number), it.idea.Title)
		if it.idea.Problem != nil {
			b.WriteString("\nThe problem: " + *it.idea.Problem)
		}
		if it.idea.WhoFor != nil {
			b.WriteString("\nWho it is for: " + *it.idea.WhoFor)
		}
		tickets, err := ticketsOf(s, it.idea.Id)
		if err != nil {
			return "", err
		}
		for _, t := range tickets {
			b.WriteString("\nTicket " + string(t.Number) + " (" + t.Title + "): " + string(t.State))
		}
	} else {
		about(string(it.ticket.Number), it.ticket.Title)
		tasks, err := s.tasksOf(it.ticket.Id)
		if err != nil {
			return "", err
		}
		for _, task := range tasks {
			b.WriteString("\nTask " + string(task.Number) + " (" + string(task.Part) + "): " + string(task.State))
		}
	}
	documents, err := store.List[contracts.Document](s, of(it.kind, it.id()))
	if err != nil {
		return "", err
	}
	for _, d := range documents {
		if d.Content == nil {
			continue
		}
		content := []rune(*d.Content)
		b.WriteString("\n\nIts document “" + string(d.Type) + "”:\n" + string(content[:min(len(content), aboutSigns)]))
	}
	return b.String(), nil
}
