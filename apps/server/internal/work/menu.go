package work

import (
	"slices"
	"strconv"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// wholeMap is the part of a comment that is about the whole map.
const wholeMap = "map"

// mapPart is the name of a screen that a comment on a map is about.
func mapPart(d contracts.Document, id string) (string, bool) {
	if id == wholeMap {
		return "The whole map", true
	}
	for _, row := range orNone(d.Screens) {
		if row.Id == id {
			return row.Name, true
		}
	}
	for _, screen := range orNone(d.Menu) {
		if screen.Id == id {
			return screen.Name, true
		}
	}
	return "", false
}

// addScreen gives a screen the next number of the app.
func addScreen(app *contracts.App, screen contracts.MenuScreen) string {
	last := 1
	if app.LastScreen != nil {
		last = *app.LastScreen + 1
	}
	screen.Id = "M" + strconv.Itoa(last)
	app.LastScreen, app.Menu = &last, new(append(slices.Clone(orNone(app.Menu)), screen))
	return screen.Id
}

func (s *step) appOf(d contracts.Document) (contracts.App, error) {
	idea, err := store.Get[contracts.Idea](s, d.ItemId)
	if err != nil {
		return contracts.App{}, err
	}
	return store.Get[contracts.App](s, idea.AppId)
}

// setScreens keeps the rows of a screen map beside the screens of today. The
// first map of an app brings those along, read from the code.
func (s *step) setScreens(document *contracts.Document, handed contracts.HandedDocument) error {
	if document.ItemKind != contracts.ItemKindIdea {
		if err := contracts.CheckMap(*handed.Screens, nil); err != nil {
			return invalid(err.Error())
		}
		document.Screens = handed.Screens
		return nil
	}
	app, err := s.appOf(*document)
	if err != nil {
		return err
	}
	rows := slices.Clone(*handed.Screens)
	if handed.Menu != nil {
		if err := contracts.CheckMap(rows, *handed.Menu); err != nil {
			return invalid(err.Error())
		}
		if numbers := learnMenu(&app, *handed.Menu); numbers != nil {
			for i := range rows {
				rows[i].Of, rows[i].Under = renumbered(rows[i].Of, numbers), renumbered(rows[i].Under, numbers)
			}
			if err := s.save(&app); err != nil {
				return err
			}
		}
	}
	// What this idea has added is not there yet for its own map.
	today, _ := withoutAdded(orNone(app.Menu), document.ItemId, nil)
	findChanged(rows, today)
	if err := contracts.CheckMap(rows, today); err != nil {
		return invalid(err.Error())
	}
	document.Screens = &rows
	if app.Menu != nil {
		document.Menu = &today
	}
	return nil
}

// findChanged says which screen of today a row changes when the agent did not:
// the one with the same name, if there is just one.
func findChanged(rows []contracts.MapRow, today []contracts.MenuScreen) {
	for i := range rows {
		if rows[i].Change != contracts.MapRowChangeChanged || rows[i].Of != nil {
			continue
		}
		var same []string
		for _, one := range today {
			if strings.EqualFold(strings.TrimSpace(one.Name), strings.TrimSpace(rows[i].Name)) {
				same = append(same, one.Id)
			}
		}
		if len(same) == 1 && !slices.ContainsFunc(rows, func(r contracts.MapRow) bool { return text(r.Of) == same[0] }) {
			rows[i].Of = &same[0]
		}
	}
}

func renumbered(id *string, numbers map[string]string) *string {
	if id != nil && numbers[*id] != "" {
		return new(numbers[*id])
	}
	return id
}

// learnMenu adds the screens that an agent found to those that the app has. Two
// ideas can find the same ones at once: the same name is the same screen. The
// answer is the number that each of them has now.
func learnMenu(app *contracts.App, found []contracts.MenuScreen) map[string]string {
	if app.Menu == nil {
		app.Menu = &[]contracts.MenuScreen{}
	}
	numbers := map[string]string{}
	for _, one := range found {
		i := slices.IndexFunc(*app.Menu, func(m contracts.MenuScreen) bool { return strings.EqualFold(m.Name, one.Name) })
		if i >= 0 {
			numbers[one.Id] = (*app.Menu)[i].Id
			continue
		}
		numbers[one.Id] = addScreen(app, contracts.MenuScreen{Name: one.Name})
	}
	for _, one := range found {
		i := slices.IndexFunc(*app.Menu, func(m contracts.MenuScreen) bool { return m.Id == numbers[one.Id] })
		if one.Under != nil && (*app.Menu)[i].Under == nil {
			place(*app.Menu, i, numbers[*one.Under])
		}
	}
	return numbers
}

// place puts a screen below another one, unless it would stand under itself.
func place(menu []contracts.MenuScreen, at int, under string) {
	before := menu[at].Under
	menu[at].Under = &under
	if contracts.CheckMenu(menu) != nil {
		menu[at].Under = before
	}
}

// withoutAdded leaves out what an idea has added, except for the rows that
// stay. What stood below moves up.
func withoutAdded(menu []contracts.MenuScreen, ideaID string, stay []contracts.MapRow) (left []contracts.MenuScreen, changed bool) {
	gone := map[string]*string{}
	for _, one := range menu {
		if one.From != nil && one.From.IdeaId == ideaID &&
			!slices.ContainsFunc(stay, func(r contracts.MapRow) bool { return r.Id == one.From.Row && r.Change == contracts.MapRowChangeNew }) {
			gone[one.Id] = one.Under
		}
	}
	left = []contracts.MenuScreen{}
	for _, one := range menu {
		if _, out := gone[one.Id]; out {
			continue
		}
		for one.Under != nil {
			next, out := gone[*one.Under]
			if !out {
				break
			}
			one.Under = next
		}
		left = append(left, one)
	}
	return left, len(gone) > 0
}

// updateMenu writes a signed screen map into the screens of the app.
func (s *step) updateMenu(signed contracts.Document) error {
	if signed.Type != contracts.DocumentTypeScreenMap || signed.Menu == nil {
		return nil
	}
	app, err := s.appOf(signed)
	if err != nil {
		return err
	}
	rows := orNone(signed.Screens)
	menu, _ := withoutAdded(orNone(app.Menu), signed.ItemId, rows)
	app.Menu = &menu
	numbers := map[string]string{}
	for _, row := range rows {
		if row.Of != nil {
			numbers[row.Id] = *row.Of
			continue
		}
		screen := contracts.MenuScreen{Name: row.Name}
		if row.Change == contracts.MapRowChangeNew {
			screen.From = &contracts.MenuOrigin{IdeaId: signed.ItemId, Row: row.Id}
		}
		// It has been there since an earlier yes. One that changes and was not in
		// the list is known by its name.
		i := slices.IndexFunc(*app.Menu, func(m contracts.MenuScreen) bool {
			if screen.From == nil {
				return strings.EqualFold(m.Name, row.Name)
			}
			return m.From != nil && *m.From == *screen.From
		})
		if i >= 0 {
			numbers[row.Id] = (*app.Menu)[i].Id
			continue
		}
		numbers[row.Id] = addScreen(&app, screen)
	}
	for _, row := range rows {
		i := slices.IndexFunc(*app.Menu, func(m contracts.MenuScreen) bool { return m.Id == numbers[row.Id] })
		if i < 0 {
			// Another idea took it out since.
			continue
		}
		(*app.Menu)[i].Name = row.Name
		if row.Under != nil {
			under := *row.Under
			if numbers[under] != "" {
				under = numbers[under]
			}
			place(*app.Menu, i, under)
		}
	}
	return s.save(&app)
}

// sameScreens are the other open ideas that change a screen of this map too.
func (s *Service) sameScreens(who access.Asker, d contracts.Document) (*[]contracts.SameScreen, error) {
	if d.Type != contracts.DocumentTypeScreenMap || d.ItemKind != contracts.ItemKindIdea {
		return nil, nil
	}
	mine := map[string]bool{}
	for _, row := range orNone(d.Screens) {
		mine[text(row.Of)] = row.Of != nil
	}
	idea, err := store.Get[contracts.Idea](s.Store, d.ItemId)
	if err != nil {
		return nil, err
	}
	ideas, err := store.List[contracts.Idea](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	all := []contracts.SameScreen{}
	for _, other := range ideas {
		if other.Id == idea.Id || other.AppId != idea.AppId || other.State == contracts.IdeaStateDone ||
			closedState(string(other.State)) || who.SeeIdea(other) != nil {
			continue
		}
		documents, err := store.List[contracts.Document](s.Store, store.Of{Kind: string(contracts.ObjectKindIdea), ID: other.Id})
		if err != nil {
			return nil, err
		}
		for _, one := range documents {
			for _, row := range orNone(one.Screens) {
				if row.Of == nil || !mine[*row.Of] {
					continue
				}
				all = append(all, contracts.SameScreen{ScreenId: *row.Of, IdeaId: other.Id, Number: other.Number, Title: other.Title})
			}
		}
	}
	if len(all) == 0 {
		return nil, nil
	}
	return &all, nil
}
