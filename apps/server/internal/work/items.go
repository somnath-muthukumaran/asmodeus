package work

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// CreateIdea writes a new idea as a draft.
func (s *Service) CreateIdea(ctx context.Context, person contracts.Person, body contracts.IdeaNew) (idea contracts.Idea, err error) {
	err = s.once(ctx, person, body.CommandId, body, func(id string) (err error) {
		idea, err = store.Get[contracts.Idea](s.Store, id)
		return err
	}, func(st *step) error {
		if _, err := store.Get[contracts.App](st, body.AppId); err != nil {
			return err
		}
		n, err := st.NextNumber("idea")
		if err != nil {
			return err
		}
		number, err := contracts.NewIdeaNumber(n)
		if err != nil {
			return err
		}
		idea = contracts.Idea{
			Number: number, AppId: body.AppId, OwnerId: person.Id, Title: body.Title,
			Problem: body.Problem, WhoFor: body.WhoFor, Horizon: body.Horizon, Goal: body.Goal,
			Path: body.Path, ScreensChange: body.ScreensChange,
			WantedByIds: []string{}, Flags: []contracts.Flag{}, State: contracts.IdeaStateDraft,
		}
		if body.Path != nil && *body.Path == contracts.IdeaPathClearChange {
			if err := checkNote(body.Note); err != nil {
				return err
			}
		}
		if err := st.save(&idea); err != nil {
			return err
		}
		if body.Note != nil {
			if _, err := st.writeDocument(contracts.ItemKindIdea, idea.Id, noteDocument(*body.Note)); err != nil {
				return err
			}
		}
		if body.AttachmentIds != nil {
			for _, id := range *body.AttachmentIds {
				if _, err := st.give(id, contracts.AttachedToIdea, idea.Id); err != nil {
					return err
				}
			}
		}
		if !isTrue(body.Begin) {
			return nil
		}
		if err := st.sendIdea(&idea); err != nil {
			return err
		}
		idea, err = store.Get[contracts.Idea](st, idea.Id)
		return err
	}, func() string { return idea.Id })
	return idea, err
}

// CreateTicket writes a new ticket that is ready for its plan. A quick fix and
// an exact change come with their note and belong to no idea.
func (s *Service) CreateTicket(ctx context.Context, person contracts.Person, body contracts.TicketNew) (ticket contracts.Ticket, err error) {
	err = s.once(ctx, person, body.CommandId, body, func(id string) (err error) {
		ticket, err = store.Get[contracts.Ticket](s.Store, id)
		return err
	}, func(st *step) error {
		app, err := store.Get[contracts.App](st, body.AppId)
		if err != nil {
			return err
		}
		if body.IdeaId != nil {
			idea, err := store.Get[contracts.Idea](st, *body.IdeaId)
			if err != nil {
				return err
			}
			if idea.AppId != app.Id {
				return invalid("The idea belongs to another app.")
			}
		}
		if err := st.guessPlace(&body); err != nil {
			return err
		}
		repositories, err := st.repositoriesFor(app.Id, body)
		if err != nil {
			return err
		}
		ticket = contracts.Ticket{
			AppId: app.Id, IdeaId: body.IdeaId, OwnerId: person.Id, Title: body.Title, Kind: body.Kind, Path: body.Path,
			HowBad: body.HowBad, CameFromId: body.CameFromId,
		}
		if body.CameFromId != nil {
			from, err := store.Get[contracts.Ticket](st, *body.CameFromId)
			if notFound(err) || err == nil && (from.AppId != app.Id || !inMain(from)) {
				return invalid("It can only come from a ticket of this app that is in main.")
			}
			if err != nil {
				return err
			}
		}
		if err := st.newTicket(&ticket, repositories); err != nil {
			return err
		}
		if body.Note != nil {
			if _, err := st.writeDocument(contracts.ItemKindTicket, ticket.Id, noteDocument(*body.Note)); err != nil {
				return err
			}
		}
		if body.AttachmentIds != nil {
			for _, id := range *body.AttachmentIds {
				if _, err := st.give(id, contracts.AttachedToTicket, ticket.Id); err != nil {
					return err
				}
			}
		}
		if body.ReleaseId != nil {
			if err := st.moveTicket(&ticket, *body.ReleaseId); err != nil {
				return err
			}
			if err := st.save(&ticket); err != nil {
				return err
			}
			if err := st.settleRelease(*body.ReleaseId, true); err != nil {
				return err
			}
		}
		if isTrue(body.Begin) {
			if body.IdeaId != nil {
				return invalid("A ticket of an idea starts with its idea.")
			}
			if _, err := st.begin(item{kind: contracts.ItemKindTicket, ticket: &ticket}); err != nil {
				return err
			}
			ticket, err = store.Get[contracts.Ticket](st, ticket.Id)
			return err
		}
		if body.IdeaId == nil {
			return nil
		}
		if err := st.advance(contracts.ItemKindIdea, *body.IdeaId); err != nil {
			return err
		}
		ticket, err = store.Get[contracts.Ticket](st, ticket.Id)
		return err
	}, func() string { return ticket.Id })
	return ticket, err
}

// guessPlace names the repository of a quick fix for somebody who cannot know it:
// one that the text names, or else where the ticket was that the bug came from,
// or else the first. The note says that it is a guess, so that an agent who finds
// the place somewhere else says so and changes nothing.
func (s *step) guessPlace(body *contracts.TicketNew) error {
	if body.Path == nil || *body.Path != contracts.TicketPathQuickFix || body.Note == nil ||
		body.RepositoryIds != nil && len(*body.RepositoryIds) > 0 {
		return nil
	}
	all, err := s.repositoriesOf(body.AppId)
	if err != nil || len(all) < 2 {
		return err
	}
	place := all[0]
	if body.CameFromId != nil {
		from, err := store.Get[contracts.Ticket](s, *body.CameFromId)
		if err != nil && !notFound(err) {
			return err
		}
		if len(from.Repositories) > 0 {
			for _, r := range all {
				if r.Id == from.Repositories[0].RepositoryId {
					place = r
				}
			}
		}
	}
	words, named := strings.ToLower(body.Title+" "+body.Note.Text), false
	for _, r := range all {
		if !named && strings.Contains(words, strings.ToLower(r.Name)) {
			place, named = r, true
		}
	}
	body.RepositoryIds = &[]string{place.Id}
	if !named {
		note := *body.Note
		note.Where = strings.TrimSpace(note.Where + " " + place.Name + " is a guess. If the change belongs into another repository, say so and change nothing.")
		body.Note = &note
	}
	return nil
}

// repositoriesFor are those that a new ticket changes: the ones named, or the
// only one of the app.
func (s *step) repositoriesFor(appID string, body contracts.TicketNew) ([]string, error) {
	all, err := s.repositoriesOf(appID)
	if err != nil {
		return nil, err
	}
	var ids []string
	if body.RepositoryIds != nil {
		ids = *body.RepositoryIds
	}
	for i, id := range ids {
		if !slices.ContainsFunc(all, func(r contracts.Repository) bool { return r.Id == id }) || slices.Contains(ids[:i], id) {
			return nil, invalid("Name repositories of this app, each once.")
		}
	}
	if len(ids) == 0 && len(all) == 1 {
		ids = []string{all[0].Id}
	}
	if body.Path == nil {
		return ids, nil
	}
	switch {
	case body.IdeaId != nil:
		return nil, invalid("A quick fix and an exact change belong to no idea.")
	case len(ids) == 0:
		return nil, invalid("Name the repositories it changes.")
	case *body.Path == contracts.TicketPathQuickFix && len(ids) > 1:
		return nil, invalid("A quick fix changes one repository.")
	}
	return ids, checkNote(body.Note)
}

// CreateRelease writes a new release.
func (s *Service) CreateRelease(ctx context.Context, person contracts.Person, body contracts.ReleaseNew) (release contracts.Release, err error) {
	if err := checkDate(body.Date); err != nil {
		return release, err
	}
	err = s.once(ctx, person, body.CommandId, body, func(id string) (err error) {
		release, err = store.Get[contracts.Release](s.Store, id)
		return err
	}, func(st *step) error {
		app, err := store.Get[contracts.App](st, body.AppId)
		if err != nil {
			return err
		}
		n, err := st.NextNumber("release:" + app.Id)
		if err != nil {
			return err
		}
		number, err := contracts.NewReleaseNumber(app.Key, n)
		if err != nil {
			return err
		}
		release = contracts.Release{
			Number: number, AppId: app.Id, Name: body.Name, Date: body.Date, OwnerId: person.Id,
			TicketIds: []string{}, Commits: []contracts.RepositoryCommit{}, Flags: []contracts.Flag{}, State: contracts.ReleaseStatePlanned,
		}
		return st.save(&release)
	}, func() string { return release.Id })
	return release, err
}

func checkDate(date *string) error {
	if date == nil {
		return nil
	}
	if _, err := time.Parse(time.DateOnly, *date); err != nil {
		return invalid("A date is written as year-month-day, such as 2026-03-09.")
	}
	return nil
}

func checkRevision(sent, saved int, change, object any) error {
	if sent == saved {
		return nil
	}
	return &Conflict{
		Message: "Somebody else saved this first. It is at revision " + strconv.Itoa(saved) + ".",
		Sent:    change, Saved: object,
	}
}

// set replaces a value when the change has one.
func set[T any](value *T, change *T) {
	if change != nil {
		*value = *change
	}
}

func setOptional[T any](value **T, change *T) {
	if change != nil {
		*value = change
	}
}

// saveOwned saves an idea, a ticket or a release, and names a new owner in the
// event.
func (s *step) saveOwned(object any, before, after string) error {
	if before == after {
		return s.save(object)
	}
	return s.change(store.Change{Object: object, Before: before, After: after})
}

func (s *step) setOwner(value *string, change *string) error {
	if change == nil {
		return nil
	}
	person, err := store.Get[contracts.Person](s, *change)
	if notFound(err) || err == nil && person.Status != contracts.PersonStatusActive {
		return invalid("The owner has to be an active person.")
	}
	*value = *change
	return err
}

// ChangeIdea changes the given fields.
func (s *Service) ChangeIdea(ctx context.Context, person contracts.Person, id string, c contracts.IdeaChange) (idea contracts.Idea, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if idea, err = store.Get[contracts.Idea](st, id); err != nil {
			return err
		}
		if err := checkRevision(c.Revision, idea.Revision, c, idea); err != nil {
			return err
		}
		set(&idea.Title, c.Title)
		setOptional(&idea.Problem, c.Problem)
		setOptional(&idea.WhoFor, c.WhoFor)
		setOptional(&idea.Horizon, c.Horizon)
		setOptional(&idea.Goal, c.Goal)
		owner := idea.OwnerId
		if err := st.setOwner(&idea.OwnerId, c.OwnerId); err != nil {
			return err
		}
		return st.saveOwned(&idea, owner, idea.OwnerId)
	})
	return idea, err
}

// ChangeTask changes the plan of a task that no agent has begun.
func (s *Service) ChangeTask(ctx context.Context, person contracts.Person, id string, c contracts.TaskChange) (task contracts.Task, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if task, err = store.Get[contracts.Task](st, id); err != nil {
			return err
		}
		if err := checkRevision(c.Revision, task.Revision, c, task); err != nil {
			return err
		}
		if task.State != contracts.TaskStateNotStarted {
			return refuse(contracts.ErrorCodeWrongStep, "The work on this task has begun, so its plan stays as it is.")
		}
		if isGrouped(task) {
			return refuse(contracts.ErrorCodeWrongStep, "The list of places decides what this group does.")
		}
		if c.DependsOnIds != nil {
			for _, other := range *c.DependsOnIds {
				needed, err := store.Get[contracts.Task](st, other)
				if notFound(err) || err == nil && (needed.TicketId != task.TicketId || needed.Id == task.Id) {
					return invalid("A task can only depend on another task of its ticket.")
				}
				if err != nil {
					return err
				}
			}
		}
		set(&task.DependsOnIds, c.DependsOnIds)
		if c.Files != nil {
			files := []string{}
			for _, file := range *c.Files {
				if file = strings.TrimSpace(file); file != "" && !slices.Contains(files, file) {
					files = append(files, file)
				}
			}
			task.Files = files
		}
		if err := st.checkPlanWith(task); err != nil {
			return err
		}
		if err := st.save(&task); err != nil {
			return err
		}
		// What waited may begin now.
		return st.advance(contracts.ItemKindTicket, task.TicketId)
	})
	return task, err
}

func closed(release contracts.Release) bool {
	return release.State == contracts.ReleaseStateReleased || release.State == contracts.ReleaseStateCancelled
}

// changeable refuses to change the tickets of a release that is ready or over.
func changeable(release contracts.Release) error {
	switch {
	case closed(release):
		return refuse(contracts.ErrorCodeWrongStep, releaseOverText)
	case release.State == contracts.ReleaseStateReadyToRelease:
		return refuse(contracts.ErrorCodeWrongStep, releaseClosedText)
	}
	return nil
}

func (s *step) openRelease(id string) (contracts.Release, error) {
	release, err := store.Get[contracts.Release](s, id)
	if err == nil {
		err = changeable(release)
	}
	return release, err
}

// takeOut removes a ticket from the list of the release it is in.
func (s *step) takeOut(releaseID string, ticket contracts.Ticket) error {
	release, err := s.openRelease(releaseID)
	if err != nil {
		return err
	}
	if err := s.mayLeave(ticket); err != nil {
		return err
	}
	release.TicketIds = slices.DeleteFunc(release.TicketIds, func(id string) bool { return id == ticket.Id })
	return s.change(store.Change{Object: &release, Note: "took out " + ticket.Title + "."})
}

// ChangeTicket changes the given fields.
func (s *Service) ChangeTicket(ctx context.Context, person contracts.Person, id string, c contracts.TicketChange) (ticket contracts.Ticket, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if ticket, err = store.Get[contracts.Ticket](st, id); err != nil {
			return err
		}
		if err := checkRevision(c.Revision, ticket.Revision, c, ticket); err != nil {
			return err
		}
		set(&ticket.Title, c.Title)
		set(&ticket.Kind, c.Kind)
		if c.Limit != nil {
			if err := st.setLimit(&ticket, *c.Limit); err != nil {
				return err
			}
		}
		owner := ticket.OwnerId
		if err := st.setOwner(&ticket.OwnerId, c.OwnerId); err != nil {
			return err
		}
		before := text(ticket.ReleaseId)
		if c.ReleaseId != nil {
			if err := st.moveTicket(&ticket, strings.TrimSpace(*c.ReleaseId)); err != nil {
				return err
			}
		}
		if err := st.saveOwned(&ticket, owner, ticket.OwnerId); err != nil {
			return err
		}
		if after := text(ticket.ReleaseId); after != before {
			return st.settleReleases(before, after)
		}
		return nil
	})
	return ticket, err
}

// moveTicket puts a ticket into a release, or into none, and keeps both sides equal.
func (s *step) moveTicket(ticket *contracts.Ticket, releaseID string) error {
	old := ""
	if ticket.ReleaseId != nil {
		old = *ticket.ReleaseId
	}
	if old == releaseID {
		return nil
	}
	if old != "" {
		if err := s.takeOut(old, *ticket); err != nil {
			return err
		}
	}
	ticket.ReleaseId = nil
	if releaseID == "" {
		return nil
	}
	release, err := s.openRelease(releaseID)
	if err != nil {
		return err
	}
	if release.AppId != ticket.AppId {
		return invalid("The release belongs to another app.")
	}
	if err := s.fitsRelease(*ticket); err != nil {
		return err
	}
	release.TicketIds = append(release.TicketIds, ticket.Id)
	ticket.ReleaseId = &releaseID
	return s.change(store.Change{Object: &release, Note: "added " + ticket.Title + "."})
}

// ChangeRelease changes the given fields.
func (s *Service) ChangeRelease(ctx context.Context, person contracts.Person, id string, c contracts.ReleaseChange) (release contracts.Release, err error) {
	if err := checkDate(c.Date); err != nil {
		return release, err
	}
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if release, err = store.Get[contracts.Release](st, id); err != nil {
			return err
		}
		if err := checkRevision(c.Revision, release.Revision, c, release); err != nil {
			return err
		}
		before := release
		set(&release.Name, c.Name)
		setOptional(&release.Date, c.Date)
		owner := release.OwnerId
		if err := st.setOwner(&release.OwnerId, c.OwnerId); err != nil {
			return err
		}
		if c.TicketIds != nil && !slices.Equal(*c.TicketIds, release.TicketIds) {
			if err := st.setTickets(&release, *c.TicketIds); err != nil {
				return err
			}
		}
		if c.NoteTexts != nil {
			if err := st.writeLines(&release, *c.NoteTexts); err != nil {
				return err
			}
		}
		note, err := st.releaseNote(before, release)
		if err != nil {
			return err
		}
		change := store.Change{Object: &release, Note: note}
		if owner != release.OwnerId {
			change.Before, change.After = owner, release.OwnerId
		}
		if err := st.change(change); err != nil {
			return err
		}
		if slices.Equal(before.TicketIds, release.TicketIds) {
			return nil
		}
		if err := st.settleRelease(id, !sameTickets(before, release)); err != nil {
			return err
		}
		release, err = store.Get[contracts.Release](st, id)
		return err
	})
	return release, err
}

func (s *step) setTickets(release *contracts.Release, ids []string) error {
	if err := changeable(*release); err != nil {
		return err
	}
	var added []contracts.Ticket
	for i, id := range ids {
		if slices.Contains(ids[:i], id) {
			return invalid("A ticket is in the list twice.")
		}
		ticket, err := store.Get[contracts.Ticket](s, id)
		if err != nil {
			return err
		}
		if ticket.AppId != release.AppId {
			return invalid("A ticket belongs to another app.")
		}
		if !slices.Contains(release.TicketIds, id) {
			if err := s.fitsRelease(ticket); err != nil {
				return err
			}
			added = append(added, ticket)
		}
	}
	for _, id := range release.TicketIds {
		if slices.Contains(ids, id) {
			continue
		}
		ticket, err := store.Get[contracts.Ticket](s, id)
		if err != nil {
			return err
		}
		if err := s.mayLeave(ticket); err != nil {
			return err
		}
		ticket.ReleaseId = nil
		if err := s.save(&ticket); err != nil {
			return err
		}
	}
	for _, ticket := range added {
		from := ticket.ReleaseId
		if from != nil {
			if err := s.takeOut(*from, ticket); err != nil {
				return err
			}
		}
		ticket.ReleaseId = &release.Id
		if err := s.save(&ticket); err != nil {
			return err
		}
		if from != nil {
			if err := s.settleRelease(*from, true); err != nil {
				return err
			}
		}
	}
	release.TicketIds = slices.Clone(ids)
	return nil
}

// once creates an object. Sent again with the same commandId, because the answer
// got lost, it reads the one of the first time instead.
func (s *Service) once(ctx context.Context, person contracts.Person, commandID *string, body any,
	read func(id string) error, create func(*step) error, id func() string) error {
	if commandID == nil {
		return s.do(ctx, person, contracts.EventCommandCreate, create)
	}
	// The kind of the body is a part of what was sent.
	content := map[string]any{fmt.Sprintf("%T", body): body}
	answer, err := s.run(ctx, person, contracts.CommandName(contracts.EventCommandCreate), *commandID, content,
		func(st *step) (contracts.CommandAnswer, error) {
			err := create(st)
			return contracts.CommandAnswer{Id: id()}, err
		})
	if err != nil {
		return err
	}
	return read(answer.Id)
}
