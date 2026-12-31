package work

import (
	"context"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// AppDetails lists all apps with their code. Those that are archived come last.
func (s *Service) AppDetails() ([]contracts.AppDetails, error) {
	apps, err := store.List[contracts.App](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	all := make([]contracts.AppDetails, 0, len(apps))
	for _, app := range apps {
		one, err := s.reads(contracts.Person{}).detailsOf(app)
		if err != nil {
			return nil, err
		}
		all = append(all, one)
	}
	slices.SortStableFunc(all, func(a, b contracts.AppDetails) int {
		if a.App.Archived != b.App.Archived {
			if a.App.Archived {
				return 1
			}
			return -1
		}
		return 0
	})
	return all, nil
}

func (s *step) detailsOf(app contracts.App) (contracts.AppDetails, error) {
	one := contracts.AppDetails{App: app, LastActiveAt: app.UpdatedAt}
	var err error
	if one.Repositories, err = s.repositoriesOf(app.Id); err != nil {
		return one, err
	}
	if one.Repositories == nil {
		one.Repositories = []contracts.Repository{}
	}
	if one.Agreements, err = s.agreementsOf(one.Repositories); err != nil {
		return one, err
	}
	ideas, err := store.List[contracts.Idea](s, store.Of{})
	if err != nil {
		return one, err
	}
	for _, i := range ideas {
		if i.AppId == app.Id && i.UpdatedAt.After(one.LastActiveAt) {
			one.LastActiveAt = i.UpdatedAt
		}
	}
	tickets, err := store.List[contracts.Ticket](s, store.Of{})
	for _, t := range tickets {
		if t.AppId == app.Id && t.UpdatedAt.After(one.LastActiveAt) {
			one.LastActiveAt = t.UpdatedAt
		}
	}
	return one, err
}

// ChangeApp gives an app another name, key or place for its documents. Tickets
// keep their numbers.
func (s *Service) ChangeApp(ctx context.Context, person contracts.Person, id string, body contracts.AppChange) (one contracts.AppDetails, err error) {
	err = s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		app, err := store.Get[contracts.App](st, id)
		if err != nil {
			return err
		}
		if app.Archived {
			return archivedNow(app)
		}
		if app.Revision != body.Revision {
			return &Conflict{Message: "Somebody else changed this app in the meantime.", Sent: body, Saved: app}
		}
		if app.Name, err = st.checkName(id, body.Name, string(body.Key)); err != nil {
			return err
		}
		app.Key = body.Key
		if app.DocsRepositoryId = optionalText(text(body.DocsRepositoryId)); app.DocsRepositoryId != nil {
			r, err := store.Get[contracts.Repository](st, *app.DocsRepositoryId)
			if err != nil && !notFound(err) {
				return err
			}
			if r.AppId != id {
				return invalid("Choose a repository of this app for the documents.")
			}
		}
		if err := st.save(&app); err != nil {
			return err
		}
		one, err = st.detailsOf(app)
		return err
	})
	return one, err
}

// ArchiveApp ends the work in an app, or lets it go on. A repository that
// another app has taken in the meantime keeps it from coming back.
func (s *Service) ArchiveApp(ctx context.Context, person contracts.Person, id string, body contracts.ArchiveApp) (one contracts.AppDetails, err error) {
	err = s.do(ctx, person, contracts.EventCommandArchive, func(st *step) error {
		app, err := store.Get[contracts.App](st, id)
		if err != nil {
			return err
		}
		if app.Archived != body.Archived {
			if !body.Archived {
				if err := st.placesFree(app); err != nil {
					return err
				}
			}
			app.Archived = body.Archived
			if err := st.save(&app); err != nil {
				return err
			}
		}
		one, err = st.detailsOf(app)
		return err
	})
	return one, err
}

func (s *step) placesFree(app contracts.App) error {
	places, err := takenPlaces(s)
	if err != nil {
		return err
	}
	own, err := s.repositoriesOf(app.Id)
	if err != nil {
		return err
	}
	for _, r := range own {
		if other, taken := places[samePlace(r.Place)]; taken && other != app.Id {
			has, err := store.Get[contracts.App](s, other)
			if err != nil {
				return err
			}
			return refuse(contracts.ErrorCodeWrongStep, r.Name+" belongs to "+has.Name+" now. A repository belongs to one app.")
		}
	}
	return nil
}

// checkName refuses a name or a key that another app has. A key that a ticket of
// another app has in its number is taken too, because numbers never change.
func (s *step) checkName(id, name, key string) (string, error) {
	name = strings.Join(strings.Fields(name), " ")
	if name == "" || len([]rune(name)) > 80 {
		return "", invalid("The app needs a name of 80 signs at most.")
	}
	if contracts.CheckAppKey(key) != nil {
		return "", invalid("The key has 2 to 4 capital letters, and is not IDEA.")
	}
	apps, err := store.List[contracts.App](s, store.Of{})
	if err != nil {
		return "", err
	}
	for _, other := range apps {
		if other.Id == id {
			continue
		}
		if strings.EqualFold(other.Name, name) {
			return "", invalid("Another app has this name.")
		}
		if string(other.Key) == key {
			return "", invalid("Another app has this key.")
		}
	}
	tickets, err := store.List[contracts.Ticket](s, store.Of{})
	if slices.ContainsFunc(tickets, func(t contracts.Ticket) bool {
		return t.AppId != id && strings.HasPrefix(t.Number, key+"-")
	}) {
		return "", invalid("Tickets of another app have this key in their number.")
	}
	return name, err
}

func archivedNow(app contracts.App) error {
	return refuse(contracts.ErrorCodeWrongStep, app.Name+" is archived. Restore it to change something.")
}

// unused are the apps that are archived.
func unused(r store.Reader) (map[string]bool, error) {
	apps, err := store.List[contracts.App](r, store.Of{})
	all := map[string]bool{}
	for _, app := range apps {
		if app.Archived {
			all[app.Id] = true
		}
	}
	return all, err
}

// archived says whether the app of an item is out of use.
func (s *step) archived(it item) (bool, error) {
	id, err := it.appID(s)
	if err != nil {
		return false, err
	}
	app, err := store.Get[contracts.App](s, id)
	if notFound(err) {
		return false, nil
	}
	return app.Archived, err
}

// ofAgents are the commands of a runner and of the engine. They still say how
// work ended when its app is archived.
var ofAgents = []contracts.EventCommand{
	contracts.EventCommandHandIn, contracts.EventCommandAsk, contracts.EventCommandBlocked, contracts.EventCommandBrokeOff,
	contracts.EventCommandTakeJob, contracts.EventCommandByHand, contracts.EventCommandNextStep,
}

// stillInUse refuses what a person changes in an app that is archived. Every
// change passes here, so that no address can be forgotten.
func (s *step) stillInUse(object any) error {
	if slices.Contains(ofAgents, s.command) {
		return nil
	}
	id, err := s.appUnder(object)
	if err != nil || id == "" {
		return err
	}
	app, err := store.Get[contracts.App](s, id)
	if err != nil {
		if notFound(err) {
			return nil
		}
		return err
	}
	if now, is := object.(*contracts.App); is && !now.Archived || !app.Archived {
		return nil
	}
	return archivedNow(app)
}

// appUnder is the app that an object belongs to, or nothing.
func (s *step) appUnder(object any) (string, error) {
	switch o := object.(type) {
	case *contracts.App:
		return o.Id, nil
	case *contracts.Repository:
		return o.AppId, nil
	case *contracts.Agreement:
		return s.appWith(contracts.ObjectKindRepository, o.FromRepositoryId)
	case *contracts.Idea:
		return o.AppId, nil
	case *contracts.Ticket:
		return o.AppId, nil
	case *contracts.Release:
		return o.AppId, nil
	case *contracts.Drawing:
		return o.AppId, nil
	case *contracts.Chat:
		return text(o.AppId), nil
	case *contracts.Message:
		return s.appWith(contracts.ObjectKindChat, o.ChatId)
	case *contracts.Task:
		return s.appWith(contracts.ObjectKindTicket, o.TicketId)
	case *contracts.Check:
		return s.appWith(contracts.ObjectKindTicket, o.TicketId)
	case *contracts.Document:
		return s.appWith(contracts.ObjectKind(o.ItemKind), o.ItemId)
	case *contracts.DocumentComment:
		return s.appWith(contracts.ObjectKindDocument, o.DocumentId)
	case *contracts.Suggestion:
		return s.appWith(contracts.ObjectKindDocument, o.DocumentId)
	case *contracts.Decision:
		return s.appWith(o.ItemKind, o.ItemId)
	case *contracts.StageRun:
		return s.appWith(contracts.ObjectKind(o.ItemKind), o.ItemId)
	case *contracts.Job:
		return s.appWith(contracts.ObjectKindStageRun, o.StageRunId)
	case *contracts.Attachment:
		return s.appWith(contracts.ObjectKind(o.ItemKind), o.ItemId)
	case *contracts.Screen:
		return s.appWith(contracts.ObjectKindRepository, o.RepositoryId)
	case *contracts.ScreenComment:
		return s.appWith(contracts.ObjectKindScreen, o.ScreenId)
	}
	return "", nil
}

// appWith finds the app over an object that is saved already.
func (s *step) appWith(kind contracts.ObjectKind, id string) (string, error) {
	switch kind {
	case contracts.ObjectKindApp:
		return id, nil
	case contracts.ObjectKindRepository:
		return appAbove[contracts.Repository](s, id)
	case contracts.ObjectKindChat:
		return appAbove[contracts.Chat](s, id)
	case contracts.ObjectKindIdea:
		return appAbove[contracts.Idea](s, id)
	case contracts.ObjectKindTicket:
		return appAbove[contracts.Ticket](s, id)
	case contracts.ObjectKindTask:
		return appAbove[contracts.Task](s, id)
	case contracts.ObjectKindRelease:
		return appAbove[contracts.Release](s, id)
	case contracts.ObjectKindDocument:
		return appAbove[contracts.Document](s, id)
	case contracts.ObjectKindStageRun:
		return appAbove[contracts.StageRun](s, id)
	case contracts.ObjectKindScreen:
		return appAbove[contracts.Screen](s, id)
	}
	return "", nil
}

func appAbove[T any](s *step, id string) (string, error) {
	one, err := store.Get[T](s, id)
	if notFound(err) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return s.appUnder(&one)
}
