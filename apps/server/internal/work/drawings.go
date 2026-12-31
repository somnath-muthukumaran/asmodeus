package work

import (
	"context"
	"fmt"
	"path"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	// longestDrawing is how long the HTML of one state may be when it was made here.
	longestDrawing = 200_000
	statesPlease   = "Draw what people see on these screens when there is nothing yet, while it loads, and when it fails."
	mapFirst       = "The screens come after the screen map. It says which ones there are."
	otherFirst     = "The screens were changed while I drew. They stay as they are now. Send the message again."
	nothingDrawn   = "The Designer drew nothing that can be shown. Say it in other words."
)

func ofApp(appID string) store.Of { return store.Of{Kind: string(contracts.ObjectKindApp), ID: appID} }

// drawingsOf lists the changes of the screens of an app, the oldest first.
func drawingsOf(r store.Reader, appID string) ([]contracts.Drawing, error) {
	all, err := store.List[contracts.Drawing](r, ofApp(appID))
	slices.SortStableFunc(all, func(a, b contracts.Drawing) int { return a.CreatedAt.Compare(b.CreatedAt) })
	return all, err
}

func fileNamed(found map[string]*contracts.ScreenFiles, file string) **contracts.ScreenFile {
	folder, state, _ := screenOf(file)
	if found[folder] == nil {
		found[folder] = &contracts.ScreenFiles{}
	}
	return fileIn(found[folder], state)
}

func put(found map[string]*contracts.ScreenFiles, file string, print *string) {
	at := fileNamed(found, file)
	if *at = nil; print != nil {
		*at = &contracts.ScreenFile{File: file, Fingerprint: *print}
	}
}

// withDrawings puts what was drawn here over the files that a repository has, as
// long as it is not written there. A file that somebody changed there first
// stays as it is.
func (s *step) withDrawings(repository contracts.Repository, found map[string]*contracts.ScreenFiles, by map[string]string) error {
	all, err := drawingsOf(s, repository.AppId)
	if err != nil {
		return err
	}
	type place struct{ drawing, file int }
	waits := map[string][]place{}
	for i, one := range all {
		for j, f := range one.Files {
			if f.RepositoryId != repository.Id {
				continue
			}
			// Git names the person who saved it, and not who made it.
			if f.After != nil {
				if key := byWhom(f.File, *f.After); by[key] != "" {
					by[key] = text(one.PersonId)
				}
			}
			if f.State == contracts.DrawingStateWaiting {
				waits[f.File] = append(waits[f.File], place{i, j})
			}
		}
	}
	touched := map[int]bool{}
	for file, chain := range waits {
		now, written := "", -1
		if at := *fileNamed(found, file); at != nil {
			now = at.Fingerprint
		}
		for n, p := range chain {
			if text(all[p.drawing].Files[p.file].After) == now {
				written = n
			}
		}
		// Written, shown until it is, or left as somebody else has made it.
		holds := written >= 0 || text(all[chain[0].drawing].Files[chain[0].file].Before) == now
		for n, p := range chain {
			one := &all[p.drawing]
			f := &one.Files[p.file]
			switch {
			case n <= written:
				f.State, touched[p.drawing] = contracts.DrawingStateWritten, true
			case !holds:
				f.State, touched[p.drawing] = contracts.DrawingStateDropped, true
			default:
				put(found, file, f.After)
				if f.After != nil {
					by[byWhom(file, *f.After)] = text(one.PersonId)
				}
			}
		}
	}
	for i := range all {
		if touched[i] {
			if err := s.save(&all[i]); err != nil {
				return err
			}
		}
	}
	return nil
}

// DesignWrites are the files that the computer with the repositories has to
// write, in this order.
func (s *Service) DesignWrites() ([]contracts.DesignWrite, error) {
	writes := []contracts.DesignWrite{}
	apps, err := store.List[contracts.App](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	for _, app := range apps {
		all, err := drawingsOf(s.Store, app.Id)
		if err != nil {
			return nil, err
		}
		for _, one := range all {
			for _, f := range one.Files {
				if f.State != contracts.DrawingStateWaiting {
					continue
				}
				write := contracts.DesignWrite{RepositoryId: f.RepositoryId, File: f.File, Before: f.Before}
				if f.After != nil {
					html, found, err := keptAs[string](s.Store, designKey(*f.After), 1)
					if err != nil {
						return nil, err
					}
					if !found {
						continue
					}
					write.Text = &html
				}
				writes = append(writes, write)
			}
		}
	}
	return writes, nil
}

// takeOver makes a change of screens hold at once, and keeps it. It gives the
// screens whose yes no longer holds.
func (s *step) takeOver(one *contracts.Drawing) ([]contracts.Screen, error) {
	var changed []contracts.Screen
	repositories := map[string]bool{}
	for _, f := range one.Files {
		repositories[f.RepositoryId] = true
	}
	for i := range one.Files {
		one.Files[i].State = contracts.DrawingStateWaiting
		id := one.Files[i].RepositoryId
		if !repositories[id] {
			continue
		}
		delete(repositories, id)
		repository, err := store.Get[contracts.Repository](s, id)
		if err != nil {
			return nil, err
		}
		known, err := s.screensIn(id)
		if err != nil {
			return nil, err
		}
		found, by := map[string]*contracts.ScreenFiles{}, map[string]string{}
		for _, screen := range known {
			found[screen.Folder] = new(screen.Files)
		}
		for _, f := range one.Files {
			if f.RepositoryId != id {
				continue
			}
			put(found, f.File, f.After)
			if f.After != nil {
				by[byWhom(f.File, *f.After)] = text(one.PersonId)
			}
		}
		others, err := s.setDesigns(repository, found, by)
		if err != nil {
			return nil, err
		}
		changed = append(changed, others...)
		if known, err = s.screensIn(id); err != nil {
			return nil, err
		}
		for j, f := range one.Files {
			folder, _, _ := screenOf(f.File)
			k := slices.IndexFunc(known, func(screen contracts.Screen) bool { return screen.Folder == folder })
			if f.RepositoryId == id && k >= 0 {
				one.Files[j].ScreenId = known[k].Id
			}
		}
	}
	return changed, s.save(one)
}

// drawnFor are the drawn screens of the rows, as an agent gets them.
func (s *step) drawnFor(idea contracts.Idea, rows []contracts.MapRow) ([]contracts.DrawnFile, error) {
	files := []contracts.DrawnFile{}
	screens, err := s.screensFor(idea, rows)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		screen, found := screens[row.Id]
		if !found {
			continue
		}
		for _, state := range screenStates {
			one := *fileIn(&screen.Files, string(state))
			if one == nil {
				continue
			}
			html, kept, err := keptAs[string](s, designKey(one.Fingerprint), 1)
			if err != nil {
				return nil, err
			}
			if kept && html != "" && len(html) <= longestDrawing {
				files = append(files, contracts.DrawnFile{Name: row.Name, FileState: state, Text: html, Before: &one.Fingerprint})
			}
		}
	}
	return files, nil
}

// screensFor are the screens that stand for rows of the map, by the row.
func (s *step) screensFor(idea contracts.Idea, rows []contracts.MapRow) (map[string]contracts.Screen, error) {
	all, err := store.List[contracts.Screen](s, store.Of{})
	if err != nil {
		return nil, err
	}
	found := map[string]contracts.Screen{}
	for _, row := range rows {
		for _, screen := range all {
			// One whose files are gone is drawn at the same place again.
			if before, has := found[row.Id]; isOfRow(screen, idea, row) && (!has || before.Fingerprint == nil) {
				found[row.Id] = screen
			}
		}
	}
	return found, nil
}

// placeFor is the folder of a screen that is drawn for the first time: that of
// the screen it stands under, or else of the idea.
func (s *step) placeFor(idea contracts.Idea, rows []contracts.MapRow, row contracts.MapRow) (string, string, error) {
	repositories, err := s.repositoriesOf(idea.AppId)
	if err != nil {
		return "", "", err
	}
	if len(repositories) == 0 {
		return "", "", refuse(contracts.ErrorCodeWrongStep, "This app has no repository, so there is no place for its screens.")
	}
	repository := repositories[0].Id
	screens, err := store.List[contracts.Screen](s, store.Of{})
	if err != nil {
		return "", "", err
	}
	for _, screen := range screens {
		if screen.AppId == idea.AppId {
			repository = screen.RepositoryId
			break
		}
	}
	flow := idea.Title
	if row.Under != nil {
		for _, other := range rows {
			if other.Id == *row.Under {
				flow = other.Name
			}
		}
		app, err := store.Get[contracts.App](s, idea.AppId)
		if err != nil {
			return "", "", err
		}
		if app.Menu != nil {
			for _, one := range *app.Menu {
				if one.Id == *row.Under {
					flow = one.Name
				}
			}
		}
	}
	folder := []rune(slug(flow))
	if folder = folder[:min(len(folder), 60)]; len(folder) == 0 {
		folder = []rune(string(idea.Number))
	}
	return repository, strings.Trim(string(folder), "-") + "/" + slug(row.Name), nil
}

// draw takes over the files of the Designer. left names the screens that somebody
// changed in the meantime. They stay as they are.
func (s *step) draw(idea contracts.Idea, files []contracts.DrawnFile, one contracts.Drawing) (drawn *contracts.Drawing, changed []contracts.Screen, left []string, err error) {
	rows, err := s.rowsOf(idea.Id)
	if err != nil {
		return nil, nil, nil, err
	}
	screens, err := s.screensFor(idea, rows)
	if err != nil {
		return nil, nil, nil, err
	}
	one.AppId, one.IdeaId = idea.AppId, &idea.Id
	for _, f := range files {
		i := slices.IndexFunc(rows, func(row contracts.MapRow) bool { return slug(row.Name) == slug(f.Name) })
		if i < 0 {
			return nil, nil, nil, invalid("“" + f.Name + "” is no screen of the map.")
		}
		if !f.FileState.Valid() || strings.TrimSpace(f.Text) == "" || len(f.Text) > longestDrawing {
			return nil, nil, nil, invalid("A drawn screen is one HTML file for each state, of at most 200,000 characters.")
		}
		if cover(f.Text) != f.Text {
			return nil, nil, nil, invalid("“" + f.Name + "” holds something that looks like a key or a password.")
		}
		screen, there := screens[rows[i].Id]
		name := string(f.FileState)
		if f.FileState == contracts.ScreenFileStateMain {
			name = "default"
		}
		file := contracts.DrawingFile{RepositoryId: screen.RepositoryId, Name: rows[i].Name, FileState: f.FileState, After: new(fingerprint(f.Text))}
		if there {
			file.File = path.Join(screen.Folder, name+".html")
			if now := *fileIn(&screen.Files, string(f.FileState)); now != nil {
				file.File, file.Before = now.File, &now.Fingerprint
			}
		} else {
			repository, folder, err := s.placeFor(idea, rows, rows[i])
			if err != nil {
				return nil, nil, nil, err
			}
			file.RepositoryId, file.File = repository, path.Join(folder, name+".html")
		}
		if slices.ContainsFunc(one.Files, func(other contracts.DrawingFile) bool { return other.File == file.File }) || text(file.Before) == *file.After {
			continue
		}
		if text(f.Before) != text(file.Before) {
			if !slices.Contains(left, rows[i].Name) {
				left = append(left, rows[i].Name)
			}
			continue
		}
		if err := s.keep(designKey(*file.After), f.Text); err != nil {
			return nil, nil, nil, err
		}
		one.Files = append(one.Files, file)
	}
	if len(one.Files) == 0 {
		return nil, nil, left, nil
	}
	changed, err = s.takeOver(&one)
	return &one, changed, left, err
}

// ChangeScreenText changes one text on a screen by hand.
func (s *Service) ChangeScreenText(ctx context.Context, person contracts.Person, cmd contracts.ChangeScreenTextCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameChangeScreenText, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		screen, err := store.Get[contracts.Screen](st, cmd.ScreenId)
		if err != nil {
			return none, err
		}
		after, err := said(cmd.After, 5000, "A text cannot be empty. Ask the Designer to take the part away.")
		if err != nil {
			return none, err
		}
		if !cmd.FileState.Valid() || cmd.Nth < 0 {
			return none, invalid("Choose a text on the screen.")
		}
		file := *fileIn(&screen.Files, string(cmd.FileState))
		if file == nil || file.Fingerprint != cmd.Fingerprint {
			return none, refuse(contracts.ErrorCodeOutOfDate, "This has changed since you opened it. Look at it again.")
		}
		html, _, err := keptAs[string](st, designKey(file.Fingerprint), 1)
		if err != nil {
			return none, err
		}
		now, found := changeText(html, cmd.Before, cmd.Nth, after)
		if !found {
			return none, refuse(contracts.ErrorCodeOutOfDate, "This text is not on the screen any more. Look at it again.")
		}
		if now == html {
			return done(contracts.ObjectKindScreen, screen.Id, screen.Revision, contracts.EffectNothing), nil
		}
		if err := st.keep(designKey(fingerprint(now)), now); err != nil {
			return none, err
		}
		one := contracts.Drawing{AppId: screen.AppId, PersonId: &person.Id, Files: []contracts.DrawingFile{{
			RepositoryId: screen.RepositoryId, ScreenId: screen.Id, Name: screen.Name, FileState: cmd.FileState,
			File: file.File, Before: &file.Fingerprint, After: new(fingerprint(now)),
		}}}
		idea, err := ideaOfScreen(st, screen)
		if err != nil {
			return none, err
		}
		if idea != nil {
			one.IdeaId = &idea.Id
		}
		return st.applied(&one)
	})
}

func (s *step) applied(one *contracts.Drawing) (contracts.CommandAnswer, error) {
	changed, err := s.takeOver(one)
	if err == nil {
		err = s.screensChanged(changed)
	}
	return done(contracts.ObjectKindDrawing, one.Id, one.Revision, contracts.EffectDone), err
}

// UndoDrawing takes back one change as a whole.
func (s *Service) UndoDrawing(ctx context.Context, person contracts.Person, cmd contracts.UndoDrawingCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameUndoDrawing, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		one, err := store.Get[contracts.Drawing](st, cmd.DrawingId)
		if err != nil {
			return none, err
		}
		if one.IdeaId != nil {
			idea, err := store.Get[contracts.Idea](st, *one.IdeaId)
			if err != nil {
				return none, err
			}
			if who, err := st.asker(); err != nil {
				return none, err
			} else if err := who.SeeIdea(idea); err != nil {
				return none, err
			}
		}
		if one.UndoneById != nil {
			return done(contracts.ObjectKindDrawing, one.Id, one.Revision, contracts.EffectNothing), nil
		}
		// Whoever takes a change back has made what stands there then, unless it is
		// what the Designer had drawn before.
		back := contracts.Drawing{AppId: one.AppId, IdeaId: one.IdeaId, Undoes: &one.Id}
		for _, f := range one.Files {
			screen, err := store.Get[contracts.Screen](st, f.ScreenId)
			if err != nil {
				return none, err
			}
			now := ""
			if at := *fileIn(&screen.Files, string(f.FileState)); at != nil {
				now = at.Fingerprint
			}
			if now != text(f.After) {
				return none, refuse(contracts.ErrorCodeWrongStep, "A newer change to “"+f.Name+"” stands on this one. Undo that one first.")
			}
			if screen.Signature != nil && !slices.Contains(laterOf(screen), f.FileState) {
				return none, refuse(contracts.ErrorCodeWrongStep, "“"+f.Name+"” was signed after this step. Ask for a change instead.")
			}
			f.Before, f.After = f.After, f.Before
			back.Files = append(back.Files, f)
		}
		one.UndoneById = &person.Id
		if err := st.save(&one); err != nil {
			return none, err
		}
		return st.applied(&back)
	})
}

// designerChat is the chat that a person has with the Designer about an idea.
func (s *step) designerChat(personID string, idea contracts.Idea) (contracts.Chat, error) {
	chats, err := store.List[contracts.Chat](s, store.Of{Kind: string(contracts.ObjectKindPerson), ID: personID})
	if err != nil {
		return contracts.Chat{}, err
	}
	for _, one := range chats {
		if isTrue(one.Designs) && text(one.IdeaId) == idea.Id {
			return one, nil
		}
	}
	one := contracts.Chat{PersonId: personID, AppId: &idea.AppId, IdeaId: &idea.Id, Designs: new(true), LastAt: s.Now().UTC()}
	return one, s.save(&one)
}

func (s *step) tellDesigner(personID string, idea contracts.Idea, one contracts.Message) (contracts.Message, error) {
	in, err := s.designerChat(personID, idea)
	if err != nil {
		return one, err
	}
	one.ChatId, one.PersonId, one.Asks, one.Step = in.Id, &personID, new(true), new(contracts.MessageStepWaiting)
	if err := s.save(&one); err != nil {
		return one, err
	}
	in.Last, in.LastAt = short(one.Text, lastSigns), s.Now().UTC()
	return one, s.save(&in)
}

// AskDesigner asks for a change of the screens of an idea.
func (s *Service) AskDesigner(ctx context.Context, person contracts.Person, cmd contracts.AskDesignerCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameAskDesigner, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		idea, err := store.Get[contracts.Idea](st, cmd.IdeaId)
		if err != nil {
			return none, err
		}
		if who, err := st.asker(); err != nil {
			return none, err
		} else if err := who.SeeIdea(idea); err != nil {
			return none, err
		}
		words, err := said(cmd.Text, 5000, "Say what should be drawn or changed.")
		if err != nil {
			return none, err
		}
		if closedState(string(idea.State)) {
			return none, refuse(contracts.ErrorCodeWrongStep, "This idea is closed. Its screens stay as they are.")
		}
		rows, err := st.rowsOf(idea.Id)
		if err != nil {
			return none, err
		}
		if len(rows) == 0 {
			return none, refuse(contracts.ErrorCodeWrongStep, mapFirst)
		}
		one := contracts.Message{Text: words}
		if cmd.PointsAt != nil && len(*cmd.PointsAt) > 0 {
			for _, part := range *cmd.PointsAt {
				screen, err := store.Get[contracts.Screen](st, part.ScreenId)
				if err != nil {
					return none, err
				}
				if !part.FileState.Valid() || !slices.ContainsFunc(rows, func(row contracts.MapRow) bool { return isOfRow(screen, idea, row) }) {
					return none, invalid("Point at a screen of this idea.")
				}
			}
			one.PointsAt = cmd.PointsAt
		}
		if one, err = st.tellDesigner(person.Id, idea, one); err != nil {
			return none, err
		}
		return done(contracts.ObjectKindMessage, one.Id, one.Revision, contracts.EffectDone), nil
	})
}

// askForStates lets the Designer draw the other states once the main ones have
// their yes, in the name of who gave it.
func (s *step) askForStates(idea contracts.Idea, card *contracts.Decision) error {
	screens, err := s.screensOf(idea)
	if err != nil {
		return err
	}
	points := []contracts.ScreenPart{}
	for _, screen := range screens {
		if screen.State == contracts.ScreenStateSigned && screen.Files.Main != nil &&
			(screen.Files.Empty == nil || screen.Files.Loading == nil || screen.Files.Error == nil) {
			points = append(points, contracts.ScreenPart{ScreenId: screen.Id, FileState: contracts.ScreenFileStateMain})
		}
	}
	if len(points) == 0 {
		return nil
	}
	who := idea.OwnerId
	if card != nil && len(card.Signatures) > 0 {
		who = card.Signatures[len(card.Signatures)-1].PersonId
	}
	in, err := s.designerChat(who, idea)
	if err != nil {
		return err
	}
	before, err := messagesOf(s, in.Id)
	if err != nil {
		return err
	}
	for _, one := range before {
		if at := stepOf(one); isTrue(one.ByApp) && (at == contracts.MessageStepWaiting || at == contracts.MessageStepDrawing) {
			return nil
		}
	}
	_, err = s.tellDesigner(who, idea, contracts.Message{Text: statesPlease, PointsAt: &points, ByApp: new(true)})
	return err
}

// withScreens gives the Designer the screens that a message is about. It says no
// in plain words when nothing can be drawn now.
func (s *step) withScreens(work *contracts.MessageWork, m contracts.Message, in contracts.Chat) (string, error) {
	idea, err := store.Get[contracts.Idea](s, text(in.IdeaId))
	if err != nil {
		return "", err
	}
	if who, err := s.asker(); err != nil {
		return "", err
	} else if who.SeeIdea(idea) != nil || who.Need(contracts.FeatureDesigns, contracts.LevelEdit, false) != nil {
		return "Your role may not change the screens.", nil
	}
	rows, err := s.rowsOf(idea.Id)
	if err != nil {
		return "", err
	}
	if len(rows) == 0 {
		return mapFirst, nil
	}
	drawing := contracts.DrawingWork{Rows: rows}
	if drawing.About, err = s.aboutItem(item{kind: contracts.ItemKindIdea, idea: &idea}); err != nil {
		return "", err
	}
	if drawing.Files, err = s.drawnFor(idea, rows); err != nil {
		return "", err
	}
	screens, err := s.screensOf(idea)
	if err != nil {
		return "", err
	}
	for _, screen := range screens {
		if screen.State == contracts.ScreenStateSigned {
			drawing.About += "\n“" + screen.Name + "” is signed. Change what stands there only when the message asks for exactly that: it then needs a new yes."
		}
	}
	work.Text = m.Text
	if m.PointsAt != nil {
		for _, part := range *m.PointsAt {
			screen, err := store.Get[contracts.Screen](s, part.ScreenId)
			if err != nil {
				return "", err
			}
			work.Text += fmt.Sprintf("\n- It is about “%s” (%s)", screen.Name, part.FileState)
			if part.Text != nil {
				work.Text += ", the part “" + *part.Text + "”"
			}
		}
	}
	more, err := s.forDesigner(idea)
	if err != nil {
		return "", err
	}
	work.Text += more
	work.Drawing = &drawing
	return "", nil
}

// takeDrawing takes what the Designer drew for a message.
func (s *step) takeDrawing(in *contracts.Chat, asked *contracts.Message, body contracts.MessageAnswer) error {
	idea, err := store.Get[contracts.Idea](s, text(in.IdeaId))
	if err != nil {
		return err
	}
	words := ""
	if body.Text != nil {
		if words, err = written(*body.Text); err != nil {
			return err
		}
	}
	answer, changed := contracts.Message{}, []contracts.Screen{}
	if body.Drawn != nil && len(*body.Drawn) > 0 {
		if closedState(string(idea.State)) {
			return s.setStep(asked, contracts.MessageStepFailed, "This idea is closed by now. Its screens stay as they are.")
		}
		drawn, others, left, err := s.draw(idea, *body.Drawn, contracts.Drawing{MessageId: &asked.Id})
		if err != nil {
			return err
		}
		if drawn == nil && len(left) > 0 {
			return s.setStep(asked, contracts.MessageStepFailed, otherFirst)
		}
		if drawn != nil {
			answer.DrawingId, changed = &drawn.Id, others
		}
		if len(left) > 0 {
			words = strings.TrimSpace(words + "\n\nSomebody changed " + strings.Join(left, ", ") + " in the meantime. That stays as it is.")
		}
	}
	if answer.DrawingId == nil {
		answer.NothingChanged = new(true)
		if words == "" {
			return s.setStep(asked, contracts.MessageStepFailed, nothingDrawn)
		}
	} else if words == "" {
		words = "Done."
	}
	answer.Text = words
	if err := s.reply(in, *asked, answer); err != nil {
		return err
	}
	if err := s.setStep(asked, contracts.MessageStepDone, ""); err != nil {
		return err
	}
	return s.screensChanged(changed)
}

// DesignChat is what was said to the Designer about an idea, and what was drawn.
func (s *Service) DesignChat(ideaID string) (contracts.DesignChat, error) {
	all := contracts.DesignChat{Messages: []contracts.Message{}, Drawings: []contracts.Drawing{}}
	idea, err := store.Get[contracts.Idea](s.Store, ideaID)
	if err != nil {
		return all, err
	}
	chats, err := store.List[contracts.Chat](s.Store, store.Of{})
	if err != nil {
		return all, err
	}
	for _, one := range chats {
		if !isTrue(one.Designs) || text(one.IdeaId) != ideaID || isTrue(one.Removed) {
			continue
		}
		messages, err := messagesOf(s.Store, one.Id)
		if err != nil {
			return all, err
		}
		all.Messages = append(all.Messages, messages...)
	}
	slices.SortStableFunc(all.Messages, func(a, b contracts.Message) int { return a.CreatedAt.Compare(b.CreatedAt) })
	drawings, err := drawingsOf(s.Store, idea.AppId)
	if err != nil {
		return all, err
	}
	for _, one := range drawings {
		if text(one.IdeaId) == ideaID {
			all.Drawings = append(all.Drawings, one)
		}
	}
	return all, nil
}

// changedTexts are the texts of a screen that the last change made here has
// brought.
func (s *Service) changedTexts(screen contracts.Screen) (*[]contracts.ChangedText, error) {
	drawings, err := drawingsOf(s.Store, screen.AppId)
	if err != nil {
		return nil, err
	}
	changed := []contracts.ChangedText{}
	for _, state := range screenStates {
		now := *fileIn(&screen.Files, string(state))
		if now == nil {
			continue
		}
		var before *string
		for _, one := range drawings {
			for _, f := range one.Files {
				if f.ScreenId == screen.Id && f.FileState == state && text(f.After) == now.Fingerprint {
					// What was taken back is as it was. It has nothing new.
					if before = f.Before; one.Undoes != nil {
						before = nil
					}
				}
			}
		}
		if before == nil {
			continue
		}
		old, found, err := keptAs[string](s.Store, designKey(*before), 1)
		if err != nil {
			return nil, err
		}
		html, there, err := keptAs[string](s.Store, designKey(now.Fingerprint), 1)
		if err != nil {
			return nil, err
		}
		if found && there {
			for _, one := range newTexts(old, html) {
				one.FileState = state
				changed = append(changed, one)
			}
		}
	}
	if len(changed) == 0 {
		return nil, nil
	}
	return &changed, nil
}
