package work

import (
	"context"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	titleSigns  = 60
	lastSigns   = 160
	longestText = 20_000
)

// short is the start of a text, on one line.
func short(text string, signs int) string {
	all := []rune(strings.Join(strings.Fields(text), " "))
	if len(all) <= signs {
		return string(all)
	}
	return strings.TrimSpace(string(all[:signs-1])) + "…"
}

// Chats lists those of a person that are on the list, the newest first.
func (s *Service) Chats(person contracts.Person) ([]contracts.Chat, error) {
	all, err := store.List[contracts.Chat](s.Store, store.Of{Kind: string(contracts.ObjectKindPerson), ID: person.Id})
	all = slices.DeleteFunc(all, func(c contracts.Chat) bool {
		return isTrue(c.Removed) || isTrue(c.Hidden) || c.TicketId != nil || c.IdeaId != nil || isTrue(c.NewProduct) || isTrue(c.ReadsCode) || isTrue(c.AboutAgent) || c.ReleaseId != nil
	})
	slices.SortStableFunc(all, func(a, b contracts.Chat) int { return b.LastAt.Compare(a.LastAt) })
	return all, err
}

func isTrue(value *bool) bool { return value != nil && *value }

// chat reads one that is still there.
func chat(r store.Reader, id string) (contracts.Chat, error) {
	one, err := store.Get[contracts.Chat](r, id)
	if err == nil && isTrue(one.Removed) {
		err = store.ErrNotFound
	}
	return one, err
}

// Chat reads a chat.
func (s *Service) Chat(id string) (contracts.Chat, error) { return chat(s.Store, id) }

// Messages lists those of a chat, the oldest first.
func (s *Service) Messages(chatID string) ([]contracts.Message, error) {
	if _, err := chat(s.Store, chatID); err != nil {
		return nil, err
	}
	return messagesOf(s.Store, chatID)
}

func messagesOf(r store.Reader, chatID string) ([]contracts.Message, error) {
	all, err := store.List[contracts.Message](r, store.Of{Kind: string(contracts.ObjectKindChat), ID: chatID})
	slices.SortStableFunc(all, func(a, b contracts.Message) int { return a.CreatedAt.Compare(b.CreatedAt) })
	return all, err
}

// CreateChat begins a chat with its first message.
func (s *Service) CreateChat(ctx context.Context, person contracts.Person, body contracts.NewChat) (one contracts.Chat, err error) {
	err = s.once(ctx, person, &body.CommandId, body, s.readChat(&one), func(st *step) error {
		if body.AppId != nil && isTrue(body.NewProduct) {
			return invalid("A new product is in no app yet.")
		}
		if body.AppId != nil {
			app, err := store.Get[contracts.App](st, *body.AppId)
			if err != nil {
				return err
			}
			if app.Archived {
				return refuse(contracts.ErrorCodeWrongStep, app.Name+" is archived.")
			}
		}
		one = contracts.Chat{PersonId: person.Id, AppId: body.AppId, Private: body.AppId == nil, NewProduct: body.NewProduct, LastAt: st.Now().UTC()}
		if err := st.save(&one); err != nil {
			return err
		}
		_, err := st.write(&one, text(body.Text), body.Way, body.AttachmentIds)
		return err
	}, func() string { return one.Id })
	return one, err
}

func (s *Service) readChat(into *contracts.Chat) func(string) error {
	return func(id string) (err error) {
		*into, err = chat(s.Store, id)
		return err
	}
}

// Write adds a message of a person to their chat.
func (s *Service) Write(ctx context.Context, person contracts.Person, chatID string, body contracts.NewMessage) (one contracts.Message, err error) {
	err = s.once(ctx, person, &body.CommandId, map[string]any{chatID: body}, func(id string) (err error) {
		one, err = store.Get[contracts.Message](s.Store, id)
		return err
	}, func(st *step) error {
		in, err := chat(st, chatID)
		if err != nil {
			return err
		}
		if isTrue(in.Designs) {
			return refuse(contracts.ErrorCodeWrongStep, "Write to the Designer in the design workspace.")
		}
		one, err = st.write(&in, text(body.Text), body.Way, body.AttachmentIds)
		return err
	}, func() string { return one.Id })
	return one, err
}

// written is a text as it is kept: without keys, and not longer than allowed.
func written(words string) (string, error) {
	if utf8.RuneCountInString(words) > longestText {
		return "", invalid("This is too long for one message. Attach it as a file.")
	}
	return cover(strings.TrimSpace(words)), nil
}

// write saves a message, with the files that the person kept for it.
func (s *step) write(in *contracts.Chat, words string, way *contracts.MessageWay, attachments *[]string) (contracts.Message, error) {
	waiting := contracts.MessageStepWaiting
	one := contracts.Message{ChatId: in.Id, PersonId: &s.person.Id, Way: way, Step: &waiting}
	var err error
	if one.Text, err = written(words); err != nil {
		return one, err
	}
	if way != nil && way.Model != nil && way.Tool == nil {
		return one, invalid("Name the tool of the model.")
	}
	files := []string{}
	if attachments != nil {
		for _, id := range *attachments {
			name, err := s.give(id, contracts.AttachedToChat, in.Id)
			if err != nil {
				return one, err
			}
			files = append(files, name)
		}
	}
	if one.Text == "" && len(files) == 0 {
		return one, invalid("The message is empty.")
	}
	if len(files) > 0 {
		one.Files = &files
	}
	if err := s.save(&one); err != nil {
		return one, err
	}
	said := one.Text
	if said == "" {
		said = strings.Join(files, ", ")
	}
	if in.Title == "" {
		in.Title = short(said, titleSigns)
	}
	// What a person writes again belongs on the list again.
	in.Last, in.LastAt, in.Hidden = short(said, lastSigns), s.Now().UTC(), nil
	return one, s.save(in)
}

// give attaches what this person kept for later, never what is attached somewhere.
func (s *step) give(id string, kind contracts.AttachedTo, to string) (string, error) {
	kept, err := attachment(s, id)
	if err != nil {
		return "", err
	}
	if kept.ItemKind != contracts.AttachedToPerson || kept.ItemId != s.person.Id {
		return "", refuse(contracts.ErrorCodeNotAllowed, "You did not keep this file for later.")
	}
	kept.ItemKind, kept.ItemId = kind, to
	return kept.Name, s.save(&kept)
}

// ChangeChat gives it another name, or takes it off the list.
func (s *Service) ChangeChat(ctx context.Context, person contracts.Person, id string, c contracts.ChatChange) (one contracts.Chat, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if one, err = chat(st, id); err != nil {
			return err
		}
		if err := checkRevision(c.Revision, one.Revision, c, one); err != nil {
			return err
		}
		if c.Title != nil {
			if one.Title = cover(strings.TrimSpace(*c.Title)); one.Title == "" {
				return invalid("The name is empty.")
			}
		}
		setOptional(&one.Hidden, c.Hidden)
		return st.save(&one)
	})
	return one, err
}

// ChangeMessage changes the text of the last message that a person wrote.
func (s *Service) ChangeMessage(ctx context.Context, person contracts.Person, id string, c contracts.MessageChange) (one contracts.Message, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if one, err = store.Get[contracts.Message](st, id); err != nil {
			return err
		}
		in, err := chat(st, one.ChatId)
		if err != nil {
			return err
		}
		if err := checkRevision(c.Revision, one.Revision, c, one); err != nil {
			return err
		}
		all, err := messagesOf(st, one.ChatId)
		if err != nil {
			return err
		}
		own := slices.DeleteFunc(slices.Clone(all), func(m contracts.Message) bool { return text(m.PersonId) != person.Id })
		if len(own) == 0 || own[len(own)-1].Id != one.Id {
			return refuse(contracts.ErrorCodeWrongStep, "Only your last message can be changed.")
		}
		now := st.Now().UTC()
		if one.Text, err = written(c.Text); err != nil {
			return err
		}
		if one.EditedAt = &now; one.Text == "" {
			return invalid("The message is empty.")
		}
		if err := st.readAnew(&one, all); err != nil {
			return err
		}
		if err := st.save(&one); err != nil || all[len(all)-1].Id != one.Id {
			return err
		}
		in.Last = short(one.Text, lastSigns)
		return st.save(&in)
	})
	return one, err
}

// readAnew lets a changed message be read once more. What was understood before
// is over, unless something was made from it.
func (s *step) readAnew(one *contracts.Message, all []contracts.Message) error {
	for _, m := range all {
		if text(m.AnswersId) != one.Id || m.Wishes == nil {
			continue
		}
		wishes := slices.Clone(*m.Wishes)
		for i, w := range wishes {
			if w.ItemId != nil {
				return refuse(contracts.ErrorCodeWrongStep, "Something was made from this message. Write a new one.")
			}
			if w.State == contracts.WishStateOpen {
				wishes[i].State = contracts.WishStateThrown
			}
		}
		m.Wishes = &wishes
		if err := s.save(&m); err != nil {
			return err
		}
	}
	waiting := contracts.MessageStepWaiting
	one.Step, one.Asks, one.NoAnswerBecause = &waiting, nil, nil
	return s.forget(*one)
}

// DeleteChat deletes a private chat: its name, its messages and its files. What
// stays is that there was one.
func (s *Service) DeleteChat(ctx context.Context, person contracts.Person, id string) error {
	var contents []string
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		one, err := chat(st, id)
		if err != nil {
			return err
		}
		if !one.Private {
			return refuse(contracts.ErrorCodeWrongStep, "This chat belongs to an app. It can only be taken off your list.")
		}
		messages, err := messagesOf(st, id)
		if err != nil {
			return err
		}
		for _, m := range messages {
			if err := st.forget(m); err != nil {
				return err
			}
			m.Text, m.Files, m.Way, m.Wishes, m.NoAnswerBecause, m.Step = "", nil, nil, nil, nil, nil
			if err := st.save(&m); err != nil {
				return err
			}
		}
		kept, err := store.List[contracts.Attachment](st, store.Of{Kind: string(contracts.AttachedToChat), ID: id})
		if err != nil {
			return err
		}
		for _, a := range kept {
			if a.Content != nil && !a.Removed {
				contents = append(contents, *a.Content)
			}
			a.Name, a.Address, a.Removed = "", nil, true
			if err := st.save(&a); err != nil {
				return err
			}
		}
		yes := true
		one.Title, one.Last, one.Removed = "", "", &yes
		return st.save(&one)
	})
	if err != nil {
		return err
	}
	// If this fails, the next start does it.
	var failed error
	for _, content := range contents {
		failed = errors.Join(failed, s.files.Remove(content))
	}
	return failed
}
