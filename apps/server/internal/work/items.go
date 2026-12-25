package work

import (
	"context"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// CreateIdea writes a new idea as a draft.
func (s *Service) CreateIdea(ctx context.Context, person contracts.Person, body contracts.IdeaNew) (idea contracts.Idea, err error) {
	err = s.do(ctx, person, contracts.EventCommandCreate, func(st *step) error {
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
			WantedByIds: []string{}, Flags: []contracts.Flag{}, State: contracts.IdeaStateDraft,
		}
		return st.save(&idea)
	})
	return idea, err
}

// CreateTicket writes a new ticket that is ready for its plan.
func (s *Service) CreateTicket(ctx context.Context, person contracts.Person, body contracts.TicketNew) (ticket contracts.Ticket, err error) {
	err = s.do(ctx, person, contracts.EventCommandCreate, func(st *step) error {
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
		n, err := st.NextNumber("ticket:" + app.Id)
		if err != nil {
			return err
		}
		number, err := contracts.NewTicketNumber(app.Key, n)
		if err != nil {
			return err
		}
		ticket = contracts.Ticket{
			Number: number, AppId: app.Id, IdeaId: body.IdeaId, OwnerId: person.Id, Title: body.Title, Kind: body.Kind,
			State: contracts.TicketStateReadyForPlan, Parts: []contracts.PartName{}, CodeAuthorIds: []string{},
			Covers: contracts.TicketCovers{Points: []int{}, ScreenIds: []string{}}, NeedsIds: []string{},
			Repositories: []contracts.TicketRepository{}, Risks: []contracts.RiskKind{}, Links: []string{}, Flags: []contracts.Flag{},
		}
		return st.save(&ticket)
	})
	return ticket, err
}

// CreateRelease writes a new release.
func (s *Service) CreateRelease(ctx context.Context, person contracts.Person, body contracts.ReleaseNew) (release contracts.Release, err error) {
	if err := checkDate(body.Date); err != nil {
		return release, err
	}
	err = s.do(ctx, person, contracts.EventCommandCreate, func(st *step) error {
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
	})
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
		if err := st.setOwner(&idea.OwnerId, c.OwnerId); err != nil {
			return err
		}
		return st.save(&idea)
	})
	return idea, err
}

// ChangeTask changes the given fields.
func (s *Service) ChangeTask(ctx context.Context, person contracts.Person, id string, c contracts.TaskChange) (task contracts.Task, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if task, err = store.Get[contracts.Task](st, id); err != nil {
			return err
		}
		if err := checkRevision(c.Revision, task.Revision, c, task); err != nil {
			return err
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
		set(&task.Files, c.Files)
		return st.save(&task)
	})
	return task, err
}

func closed(release contracts.Release) bool {
	return release.State == contracts.ReleaseStateReleased || release.State == contracts.ReleaseStateCancelled
}

func (s *step) openRelease(id string) (contracts.Release, error) {
	release, err := store.Get[contracts.Release](s, id)
	if err == nil && closed(release) {
		err = refuse(contracts.ErrorCodeWrongStep, "This release is over. Its tickets stay as they are.")
	}
	return release, err
}

// takeOut removes a ticket from the list of the release it is in.
func (s *step) takeOut(releaseID, ticketID string) error {
	release, err := s.openRelease(releaseID)
	if err != nil {
		return err
	}
	release.TicketIds = slices.DeleteFunc(release.TicketIds, func(id string) bool { return id == ticketID })
	return s.save(&release)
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
		if err := st.setOwner(&ticket.OwnerId, c.OwnerId); err != nil {
			return err
		}
		if c.ReleaseId != nil {
			if err := st.moveTicket(&ticket, strings.TrimSpace(*c.ReleaseId)); err != nil {
				return err
			}
		}
		return st.save(&ticket)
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
		if err := s.takeOut(old, ticket.Id); err != nil {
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
	release.TicketIds = append(release.TicketIds, ticket.Id)
	ticket.ReleaseId = &releaseID
	return s.save(&release)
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
		set(&release.Name, c.Name)
		setOptional(&release.Date, c.Date)
		setOptional(&release.Note, c.Note)
		if err := st.setOwner(&release.OwnerId, c.OwnerId); err != nil {
			return err
		}
		if c.TicketIds != nil && !slices.Equal(*c.TicketIds, release.TicketIds) {
			if err := st.setTickets(&release, *c.TicketIds); err != nil {
				return err
			}
		}
		return st.save(&release)
	})
	return release, err
}

func (s *step) setTickets(release *contracts.Release, ids []string) error {
	if closed(*release) {
		return refuse(contracts.ErrorCodeWrongStep, "This release is over. Its tickets stay as they are.")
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
		ticket.ReleaseId = nil
		if err := s.save(&ticket); err != nil {
			return err
		}
	}
	for _, ticket := range added {
		if ticket.ReleaseId != nil {
			if err := s.takeOut(*ticket.ReleaseId, ticket.Id); err != nil {
				return err
			}
		}
		ticket.ReleaseId = &release.Id
		if err := s.save(&ticket); err != nil {
			return err
		}
	}
	release.TicketIds = slices.Clone(ids)
	return nil
}
