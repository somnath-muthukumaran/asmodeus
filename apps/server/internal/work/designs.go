package work

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"maps"
	"path"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const otherScreens = "Other screens"

// fileStates are the names that a file of a screen has for each of its states.
var fileStates = map[string]string{
	"main": "main", "default": "main", "index": "main", "empty": "empty", "loading": "loading", "error": "error",
}

// slug is a name as a folder says it, so that both can be compared.
func slug(name string) string {
	return strings.Join(strings.FieldsFunc(strings.ToLower(name), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	}), "-")
}

// folderName is the name that a folder stands for.
func folderName(folder string) string {
	words := []rune(strings.ReplaceAll(slug(folder), "-", " "))
	if len(words) > 0 {
		words[0] = unicode.ToUpper(words[0])
	}
	return string(words)
}

// screenOf says which screen a file shows, and in which state. A file with
// another name is a screen of its own.
func screenOf(file string) (folder, state string, ok bool) {
	ext := path.Ext(file)
	if path.Clean(file) != file || path.IsAbs(file) || strings.HasPrefix(file, "..") || !strings.EqualFold(ext, ".html") ||
		strings.ContainsFunc(file, unicode.IsControl) {
		return "", "", false
	}
	folder = strings.TrimSuffix(file, ext)
	if known, found := fileStates[strings.ToLower(path.Base(folder))]; found && path.Dir(folder) != "." {
		return path.Dir(folder), known, true
	}
	return folder, "main", slug(path.Base(folder)) != ""
}

func fileIn(files *contracts.ScreenFiles, state string) **contracts.ScreenFile {
	switch state {
	case "empty":
		return &files.Empty
	case "loading":
		return &files.Loading
	case "error":
		return &files.Error
	}
	return &files.Main
}

func filesIn(files contracts.ScreenFiles) (all []*contracts.ScreenFile) {
	for _, one := range []*contracts.ScreenFile{files.Main, files.Empty, files.Loading, files.Error} {
		if one != nil {
			all = append(all, one)
		}
	}
	return all
}

func designKey(fingerprint string) string { return "design/" + fingerprint }

// KeepDesign keeps the text of a file, by its fingerprint.
func (s *Service) KeepDesign(ctx context.Context, person contracts.Person, text string) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		return st.keep(designKey(fingerprint(text)), text)
	})
}

// ReportDesigns brings the screens of a repository in line with its files. As
// long as a text is missing, it asks for that and changes nothing.
func (s *Service) ReportDesigns(ctx context.Context, person contracts.Person, repositoryID string, body contracts.DesignFolder) (contracts.DesignsWanted, error) {
	wanted := contracts.DesignsWanted{Fingerprints: []string{}}
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		repository, err := store.Get[contracts.Repository](st, repositoryID)
		if err != nil {
			return err
		}
		found, by := map[string]*contracts.ScreenFiles{}, map[string]string{}
		slices.SortFunc(body.Files, func(a, b contracts.DesignFile) int { return strings.Compare(a.File, b.File) })
		for _, file := range body.Files {
			folder, state, ok := screenOf(file.File)
			if !ok {
				return invalid("“" + file.File + "” is not an HTML file in the folder.")
			}
			if found[folder] == nil {
				found[folder] = &contracts.ScreenFiles{}
			}
			at := fileIn(found[folder], state)
			if *at != nil {
				continue
			}
			*at = &contracts.ScreenFile{File: file.File, Fingerprint: file.Fingerprint}
			if isTrue(file.Mine) {
				by[byWhom(file.File, file.Fingerprint)] = person.Id
			}
			kept, err := st.Report(designKey(file.Fingerprint), 1)
			if err != nil {
				return err
			}
			if kept == nil && !slices.Contains(wanted.Fingerprints, file.Fingerprint) {
				wanted.Fingerprints = append(wanted.Fingerprints, file.Fingerprint)
			}
		}
		if len(wanted.Fingerprints) > 0 {
			return nil
		}
		if err := st.withDrawings(repository, found, by); err != nil {
			return err
		}
		changed, err := st.setDesigns(repository, found, by)
		if err != nil {
			return err
		}
		return st.screensChanged(changed)
	})
	return wanted, err
}

// byWhom is the key of a file for who changed it last.
func byWhom(file, print string) string { return file + "\x00" + print }

func (s *step) screensIn(repositoryID string) ([]contracts.Screen, error) {
	return store.List[contracts.Screen](s, store.Of{Kind: string(contracts.ObjectKindRepository), ID: repositoryID})
}

// setDesigns takes over the files of a repository, and gives the screens whose
// yes no longer holds. by says who changed a file last: a person, or nobody for
// the Designer.
func (s *step) setDesigns(repository contracts.Repository, found map[string]*contracts.ScreenFiles, by map[string]string) ([]contracts.Screen, error) {
	var changed []contracts.Screen
	known, err := s.screensIn(repository.Id)
	if err != nil {
		return nil, err
	}
	for _, screen := range known {
		files := found[screen.Folder]
		delete(found, screen.Folder)
		if files == nil {
			files = &contracts.ScreenFiles{}
		}
		if other, err := s.redraw(&screen, *files, by); err != nil {
			return nil, err
		} else if other {
			changed = append(changed, screen)
		}
	}
	for _, folder := range slices.Sorted(maps.Keys(found)) {
		flow := otherScreens
		if above := path.Dir(folder); above != "." {
			flow = folderName(path.Base(above))
		}
		screen := contracts.Screen{
			AppId: repository.AppId, RepositoryId: repository.Id, Folder: folder, Flow: flow, Name: folderName(path.Base(folder)),
			Version: 1, State: contracts.ScreenStateDrawing,
		}
		if _, err := s.redraw(&screen, *found[folder], by); err != nil {
			return nil, err
		}
		changed = append(changed, screen)
	}
	return changed, nil
}

// sumOf is the fingerprint of all files that a yes is for.
func sumOf(files contracts.ScreenFiles, later []contracts.ScreenFileState) *string {
	var prints strings.Builder
	for _, state := range screenStates {
		if one := *fileIn(&files, string(state)); one != nil && !slices.Contains(later, state) {
			prints.WriteString(one.File + "\x00" + one.Fingerprint + "\x00")
		}
	}
	if prints.Len() == 0 {
		return nil
	}
	return new(fingerprint(prints.String()))
}

var screenStates = []contracts.ScreenFileState{
	contracts.ScreenFileStateMain, contracts.ScreenFileStateEmpty, contracts.ScreenFileStateLoading, contracts.ScreenFileStateError,
}

func laterOf(screen contracts.Screen) []contracts.ScreenFileState {
	if screen.Later == nil {
		return nil
	}
	return *screen.Later
}

// redraw gives a screen the files that stand there now, if they are others. What
// waits for a yes or has one stays as it is, and the next version begins. Only
// states that follow after the yes leave it as it is.
func (s *step) redraw(screen *contracts.Screen, files contracts.ScreenFiles, by map[string]string) (bool, error) {
	var others, later []contracts.ScreenFileState
	for _, state := range screenStates {
		before, now := *fileIn(&screen.Files, string(state)), *fileIn(&files, string(state))
		follows := slices.Contains(laterOf(*screen), state)
		if before == nil && now == nil || before != nil && now != nil && before.File == now.File && before.Fingerprint == now.Fingerprint {
			if now != nil {
				now.Broken = before.Broken
				if follows {
					later = append(later, state)
				}
			}
			continue
		}
		if now != nil {
			html, _, err := keptAs[string](s, designKey(now.Fingerprint), 1)
			if err != nil {
				return false, err
			}
			now.Broken = optionalText(brokenWhy(html))
			drawer, known := by[byWhom(now.File, now.Fingerprint)]
			if follows = follows || before == nil && known && drawer == ""; follows {
				later = append(later, state)
			}
		}
		if state == contracts.ScreenFileStateMain || !follows {
			others = append(others, state)
		}
	}
	if screen.Id != "" && text(sumOf(files, nil)) == text(sumOf(screen.Files, nil)) {
		return false, nil
	}
	if screen.State == contracts.ScreenStateSigned && len(others) == 0 {
		screen.Files, screen.Later = files, nil
		if len(later) > 0 {
			screen.Later = &later
		}
		return false, s.save(screen)
	}
	before := map[string]bool{}
	for _, one := range filesIn(screen.Files) {
		before[byWhom(one.File, one.Fingerprint)] = true
	}
	// Who drew a part by hand stays its author until somebody else has signed it.
	if screen.State == contracts.ScreenStateSigned {
		screen.AuthorId = nil
	}
	if screen.State != contracts.ScreenStateDrawing {
		nextVersion(screen)
	}
	screen.Asked = nil
	for _, one := range filesIn(files) {
		key := byWhom(one.File, one.Fingerprint)
		if who := by[key]; who != "" && !before[key] {
			screen.AuthorId = &who
		}
	}
	screen.Files, screen.Fingerprint = files, sumOf(files, nil)
	return true, s.save(screen)
}

// Designs lists what needs screens, and the screens that are drawn.
func (s *Service) Designs(who access.Asker) (contracts.Designs, error) {
	all := contracts.Designs{Items: []contracts.DesignedItem{}, Screens: []contracts.Screen{}}
	st := &step{Tx: onlyReads{s.Store}, Service: s}
	screens, err := store.List[contracts.Screen](s.Store, store.Of{})
	if err != nil {
		return all, err
	}
	for _, screen := range screens {
		if screen.Fingerprint == nil {
			continue
		}
		for _, one := range filesIn(screen.Files) {
			one.Address = new(s.shownAt(one.Fingerprint))
		}
		all.Screens = append(all.Screens, screen)
	}
	busy, err := working(s.Store, s.Now())
	if err != nil {
		return all, err
	}
	ideas, err := store.List[contracts.Idea](s.Store, store.Of{})
	if err != nil {
		return all, err
	}
	tickets, err := store.List[contracts.Ticket](s.Store, store.Of{})
	if err != nil {
		return all, err
	}
	rows := map[string][]contracts.DesignedScreen{}
	drawing := map[string]bool{}
	for _, idea := range ideas {
		if err := who.SeeIdea(idea); access.Refused(err) || notFound(err) || !isTrue(idea.ScreensChange) {
			continue
		} else if err != nil {
			return all, err
		}
		drawing[idea.Id] = slices.ContainsFunc(busy, func(w atWork) bool {
			return w.run.ItemKind == contracts.ItemKindIdea && w.run.ItemId == idea.Id &&
				(w.run.Stage == contracts.StageKeyMap || w.run.Stage == contracts.StageKeyScreens)
		})
		if rows[idea.Id], err = st.designedFor(idea, drawing[idea.Id], all.Screens); err != nil {
			return all, err
		}
		if !slices.Contains([]contracts.IdeaState{contracts.IdeaStateScreenMap, contracts.IdeaStateScreens, contracts.IdeaStateSplit}, idea.State) {
			continue
		}
		all.Items = append(all.Items, contracts.DesignedItem{
			ItemKind: contracts.ItemKindIdea, ItemId: idea.Id, Number: idea.Number, Title: idea.Title, AppId: idea.AppId,
			OwnerId: idea.OwnerId, Drawing: drawing[idea.Id], Screens: rows[idea.Id],
		})
	}
	if who.Need(contracts.FeatureTickets, contracts.LevelView, false) != nil {
		return all, nil
	}
	for _, ticket := range tickets {
		// Before the split is decided, its idea stands here.
		i := slices.IndexFunc(ideas, func(one contracts.Idea) bool { return one.Id == text(ticket.IdeaId) })
		if i >= 0 && ideas[i].State != contracts.IdeaStateInBuild || ticket.State == contracts.TicketStateReleased ||
			ticket.State == contracts.TicketStateCancelled ||
			len(ticket.Covers.ScreenIds) == 0 && ticket.State != contracts.TicketStateWaitingForScreens {
			continue
		}
		mine := slices.DeleteFunc(slices.Clone(rows[text(ticket.IdeaId)]), func(one contracts.DesignedScreen) bool {
			return !slices.Contains(ticket.Covers.ScreenIds, one.RowId)
		})
		if mine == nil {
			mine = []contracts.DesignedScreen{}
		}
		all.Items = append(all.Items, contracts.DesignedItem{
			ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id, Number: ticket.Number, Title: ticket.Title, AppId: ticket.AppId,
			OwnerId: ticket.OwnerId, IdeaId: ticket.IdeaId, Drawing: drawing[text(ticket.IdeaId)], Screens: mine,
		})
	}
	return all, nil
}

// designedFor says how far each screen is that an idea adds or changes.
func (s *step) designedFor(idea contracts.Idea, drawing bool, drawn []contracts.Screen) ([]contracts.DesignedScreen, error) {
	list := []contracts.DesignedScreen{}
	rows, err := s.rowsOf(idea.Id)
	if err != nil || len(rows) == 0 {
		return list, err
	}
	state, err := s.lookOf(idea.Id)
	if err != nil {
		return list, err
	}
	for _, row := range rows {
		one := contracts.DesignedScreen{RowId: row.Id, Name: row.Name, State: state}
		i := slices.IndexFunc(drawn, func(screen contracts.Screen) bool {
			return isOfRow(screen, idea, row)
		})
		if i >= 0 {
			one.ScreenId = &drawn[i].Id
		}
		switch {
		case drawing && state != contracts.ScreenStateSigned, i >= 0 && state == contracts.ScreenStateNoFile:
			one.State = contracts.ScreenStateDrawing
		// A signed file that changed is not what the yes was for.
		case i >= 0 && state == contracts.ScreenStateSigned:
			one.State = drawn[i].State
		}
		list = append(list, one)
	}
	return list, nil
}

// lookOf is how far the screens of an idea are, which are signed together.
func (s *step) lookOf(ideaID string) (contracts.ScreenState, error) {
	written, err := store.List[contracts.Document](s, of(contracts.ItemKindIdea, ideaID))
	if err != nil {
		return "", err
	}
	i := slices.IndexFunc(written, func(d contracts.Document) bool { return d.Type == contracts.DocumentTypeScreen })
	if i < 0 {
		return contracts.ScreenStateNoFile, nil
	}
	if isSigned(written[i]) {
		return contracts.ScreenStateSigned, nil
	}
	cards, err := decisionsOf(s, contracts.ItemKindIdea, ideaID)
	if err != nil {
		return "", err
	}
	state := contracts.ScreenStateDrawing
	for _, card := range cards {
		switch {
		case card.Kind != contracts.DecisionKindLook:
		case isOpen(card):
			return contracts.ScreenStateInReview, nil
		case card.State == contracts.DecisionStateSentBack:
			state = contracts.ScreenStateChangesAsked
		}
	}
	return state, nil
}

// shownAt is the address of a file for a frame, which cannot sign in. It holds
// for today and tomorrow, until the server starts again.
func (s *Service) shownAt(fingerprint string) string {
	return "/shown/" + fingerprint + s.seal(fingerprint, s.Now())
}

func (s *Service) seal(fingerprint string, day time.Time) string {
	sum := hmac.New(sha256.New, s.shows)
	sum.Write([]byte(day.UTC().Format(time.DateOnly) + fingerprint))
	return hex.EncodeToString(sum.Sum(nil))
}

// Shown is the file behind such an address.
func (s *Service) Shown(key string) (string, error) {
	const long = sha256.Size * 2
	if len(key) != 2*long {
		return "", store.ErrNotFound
	}
	print, now := key[:long], s.Now()
	if !hmac.Equal([]byte(key[long:]), []byte(s.seal(print, now))) &&
		!hmac.Equal([]byte(key[long:]), []byte(s.seal(print, now.AddDate(0, 0, -1)))) {
		return "", store.ErrNotFound
	}
	text, found, err := keptAs[string](s.Store, designKey(print), 1)
	if err == nil && !found {
		err = store.ErrNotFound
	}
	return text, err
}
