package work

import (
	"context"
	"fmt"
	"path"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func isOfRow(screen contracts.Screen, idea contracts.Idea, row contracts.MapRow) bool {
	return screen.AppId == idea.AppId && slug(path.Base(screen.Folder)) == slug(row.Name)
}

func refOfScreen(screen contracts.Screen) contracts.DocumentRef {
	return contracts.DocumentRef{DocumentId: screen.Id, Version: screen.Version, Fingerprint: text(screen.Fingerprint)}
}

// nextVersion begins a new version. The one before it stays as it was.
func nextVersion(screen *contracts.Screen) {
	screen.Version++
	screen.State, screen.Signature, screen.Asked = contracts.ScreenStateDrawing, nil, nil
	screen.Later, screen.Fingerprint = nil, sumOf(screen.Files, nil)
}

// ideaOfScreen is the newest idea that is going on and adds or changes a screen.
// Only its yes counts for the screen.
func ideaOfScreen(r store.Reader, screen contracts.Screen) (*contracts.Idea, error) {
	ideas, err := store.List[contracts.Idea](r, store.Of{})
	if err != nil {
		return nil, err
	}
	st := &step{Tx: onlyReads{r}}
	var newest *contracts.Idea
	for _, idea := range ideas {
		if idea.AppId != screen.AppId || !isTrue(idea.ScreensChange) || closedState(string(idea.State)) ||
			newest != nil && !idea.CreatedAt.After(newest.CreatedAt) {
			continue
		}
		rows, err := st.rowsOf(idea.Id)
		if err != nil {
			return nil, err
		}
		if slices.ContainsFunc(rows, func(row contracts.MapRow) bool { return isOfRow(screen, idea, row) }) {
			newest = &idea
		}
	}
	return newest, nil
}

// screensOf are the drawn screens that the yes to an idea is for.
func (s *step) screensOf(idea contracts.Idea) ([]contracts.Screen, error) {
	all, err := store.List[contracts.Screen](s, store.Of{})
	if err != nil {
		return nil, err
	}
	mine := []contracts.Screen{}
	for _, screen := range all {
		if screen.AppId != idea.AppId || screen.Fingerprint == nil {
			continue
		}
		of, err := ideaOfScreen(s, screen)
		if err != nil {
			return nil, err
		}
		if of != nil && of.Id == idea.Id {
			mine = append(mine, screen)
		}
	}
	return mine, nil
}

// screensAt are the drawn screens that a gate covers.
func (s *step) screensAt(it item, gate contracts.GateKey) ([]contracts.Screen, error) {
	if gate != contracts.GateKeyLook || it.idea == nil {
		return nil, nil
	}
	return s.screensOf(*it.idea)
}

// showScreens puts the screens on the card of a gate.
func (s *step) showScreens(it item, gate contracts.GateKey, card *contracts.Decision) error {
	screens, err := s.screensAt(it, gate)
	if err != nil {
		return err
	}
	for _, screen := range screens {
		if screen.State == contracts.ScreenStateChangesAsked {
			nextVersion(&screen)
			if err := s.save(&screen); err != nil {
				return err
			}
		}
		if screen.State == contracts.ScreenStateDrawing {
			screen.State = contracts.ScreenStateInReview
			if err := s.save(&screen); err != nil {
				return err
			}
		}
		card.Versions = append(card.Versions, refOfScreen(screen))
	}
	return nil
}

// signScreens signs the screens of a gate. card is empty when it went on by itself.
func (s *step) signScreens(it item, gate contracts.GateKey, card *contracts.Decision, why string) (err error) {
	screens, err := s.screensAt(it, gate)
	if err != nil {
		return err
	}
	defer func() {
		if err == nil && len(screens) > 0 {
			err = s.askForStates(*it.idea, card)
		}
	}()
	for _, screen := range screens {
		// Only what stood on the card has the yes.
		if screen.State == contracts.ScreenStateSigned || card != nil && !slices.Contains(card.Versions, refOfScreen(screen)) {
			continue
		}
		if screen.State == contracts.ScreenStateChangesAsked {
			nextVersion(&screen)
		}
		if screen.State == contracts.ScreenStateDrawing {
			screen.State = contracts.ScreenStateInReview
			if err := s.save(&screen); err != nil {
				return err
			}
		}
		screen.State, screen.Asked = contracts.ScreenStateSigned, nil
		if card != nil && len(card.Signatures) > 0 {
			screen.Signature = &card.Signatures[len(card.Signatures)-1]
		}
		if err := s.change(store.Change{Object: &screen, Note: why}); err != nil {
			return err
		}
	}
	return nil
}

// askScreens marks the screens of a card that was sent back.
func (s *step) askScreens(card contracts.Decision) error {
	if card.Kind != contracts.DecisionKindLook {
		return nil
	}
	for _, v := range card.Versions {
		screen, err := store.Get[contracts.Screen](s, v.DocumentId)
		if notFound(err) {
			continue
		}
		if err != nil {
			return err
		}
		if screen.State != contracts.ScreenStateInReview || screen.Version != v.Version {
			continue
		}
		screen.State = contracts.ScreenStateChangesAsked
		if len(card.Signatures) > 0 {
			last := card.Signatures[len(card.Signatures)-1]
			screen.Asked = &contracts.ScreenAsked{PersonId: last.PersonId, At: last.At, Note: lastNote(card)}
		}
		if err := s.save(&screen); err != nil {
			return err
		}
	}
	return nil
}

// screensChanged voids every yes to the screens as they were, and lets their
// ideas go on, which asks again.
func (s *step) screensChanged(changed []contracts.Screen) error {
	if _, err := s.voidScreens(changed); err != nil {
		return err
	}
	ideas := []string{}
	for _, screen := range changed {
		idea, err := ideaOfScreen(s, screen)
		if err != nil {
			return err
		}
		if idea != nil && !slices.Contains(ideas, idea.Id) {
			ideas = append(ideas, idea.Id)
		}
	}
	for _, id := range ideas {
		if err := s.advance(contracts.ItemKindIdea, id); err != nil {
			return err
		}
	}
	return nil
}

// voidScreens voids every yes to screens as they were.
func (s *step) voidScreens(changed []contracts.Screen) ([]string, error) {
	var all []string
	for _, screen := range changed {
		cards, err := store.List[contracts.Decision](s, store.Of{})
		if err != nil {
			return nil, err
		}
		voided, err := s.void(contracts.VoidedBy(cards, refOfScreen(screen)))
		if err != nil {
			return nil, err
		}
		all = append(all, voided...)
	}
	return all, nil
}

// RequestScreenChange asks for a change of a screen that is through its gate.
func (s *Service) RequestScreenChange(ctx context.Context, person contracts.Person, cmd contracts.RequestScreenChangeCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameRequestScreenChange, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		screen, err := store.Get[contracts.Screen](st, cmd.ScreenId)
		if err != nil {
			return none, err
		}
		note, err := said(cmd.Note, 5000, "Say what should change.")
		if err != nil {
			return none, err
		}
		if screen.Version != cmd.Version {
			return none, refuse(contracts.ErrorCodeOutOfDate, "This has changed since you opened it. Look at it again.")
		}
		idea, err := ideaOfScreen(st, screen)
		if err != nil {
			return none, err
		}
		if idea == nil {
			return none, refuse(contracts.ErrorCodeWrongStep, "No idea is changing this screen. Start one with what should be different.")
		}
		if who, err := st.asker(); err != nil {
			return none, err
		} else if err := who.SeeIdea(*idea); err != nil {
			return none, err
		}
		yes, err := st.lookThrough(*idea)
		if err != nil {
			return none, err
		}
		if yes == nil {
			return none, refuse(contracts.ErrorCodeWrongStep, "These screens have no yes yet. Ask for changes on their card, or wait for it.")
		}
		it := item{kind: contracts.ItemKindIdea, idea: idea}
		nextVersion(&screen)
		screen.Asked = &contracts.ScreenAsked{PersonId: person.Id, At: st.Now().UTC(), Note: note}
		if err := st.save(&screen); err != nil {
			return none, err
		}
		voided, err := st.void(yes)
		if err != nil {
			return none, err
		}
		more, err := st.forDesigner(*idea)
		if err != nil {
			return none, err
		}
		if err := st.sendBackStages(it, sentBack+screen.Name+": "+note+more, contracts.StageKeyScreens); err != nil {
			return none, err
		}
		if err := st.advance(contracts.ItemKindIdea, idea.Id); err != nil {
			return none, err
		}
		answer := done(contracts.ObjectKindScreen, screen.Id, screen.Revision, contracts.EffectDone)
		answer.VoidedDecisionIds = voided
		return answer, nil
	})
}

// lookThrough gives the yes to the screens of an idea, or nil as long as they
// are being drawn or wait for one. A gate that went on by itself has no card.
func (s *step) lookThrough(idea contracts.Idea) ([]contracts.Decision, error) {
	runs, err := runsOf(s, contracts.ItemKindIdea, idea.Id)
	if err != nil {
		return nil, err
	}
	run, ok := latestRun(runs, contracts.StageKeyScreens)
	if !ok || run.SentBack || run.State != contracts.StageRunStateDone {
		return nil, nil
	}
	cards, err := decisionsOf(s, contracts.ItemKindIdea, idea.Id)
	if err != nil {
		return nil, err
	}
	yes := []contracts.Decision{}
	for _, card := range cards {
		if card.Kind != contracts.DecisionKindLook {
			continue
		}
		if wait, err := unsettled(s, card); err != nil || wait {
			return nil, err
		}
		if card.State == contracts.DecisionStateDone {
			yes = append(yes, card)
		}
	}
	return yes, nil
}

// Screen is a screen with its earlier versions, its comments and its card.
func (s *Service) Screen(who access.Asker, id string) (contracts.ScreenDetail, error) {
	none := contracts.ScreenDetail{}
	screen, err := store.Get[contracts.Screen](s.Store, id)
	if err != nil {
		return none, err
	}
	old, err := oldScreens(s.Store, id)
	if err != nil {
		return none, err
	}
	detail := contracts.ScreenDetail{
		Screen: screen, Versions: append([]contracts.Screen{screen}, old...), Together: []string{id}, Comments: []contracts.ScreenComment{},
	}
	for i := range detail.Versions {
		s.addresses(&detail.Versions[i])
	}
	detail.Screen = detail.Versions[0]
	comments, err := store.List[contracts.ScreenComment](s.Store, store.Of{Kind: string(contracts.ObjectKindScreen), ID: id})
	if err != nil {
		return none, err
	}
	for _, one := range comments {
		if one.DeletedAt == nil {
			detail.Comments = append(detail.Comments, one)
		}
	}
	idea, err := ideaOfScreen(s.Store, screen)
	if err != nil || idea == nil {
		return detail, err
	}
	if err := who.SeeIdea(*idea); access.Refused(err) || notFound(err) {
		return detail, nil
	} else if err != nil {
		return none, err
	}
	detail.IdeaId = &idea.Id
	if detail.Changed, err = s.changedTexts(screen); err != nil {
		return none, err
	}
	st := &step{Tx: onlyReads{s.Store}, Service: s}
	screens, err := st.screensOf(*idea)
	if err != nil {
		return none, err
	}
	detail.Together = []string{}
	for _, one := range screens {
		detail.Together = append(detail.Together, one.Id)
	}
	yes, err := st.lookThrough(*idea)
	if err != nil {
		return none, err
	}
	detail.MayAskChange = yes != nil && who.Need(contracts.FeatureDesigns, contracts.LevelEdit, false) == nil
	cards, err := decisionsOf(s.Store, contracts.ItemKindIdea, idea.Id)
	if err != nil {
		return none, err
	}
	for _, card := range cards {
		if card.Kind != contracts.DecisionKindLook {
			continue
		}
		wait, err := unsettled(s.Store, card)
		if err != nil {
			return none, err
		}
		if !wait {
			continue
		}
		if err := who.SeeCard(card); access.Refused(err) {
			continue
		} else if err != nil {
			return none, err
		}
		detail.Look = &card
	}
	return detail, nil
}

func (s *Service) addresses(screen *contracts.Screen) {
	files := contracts.ScreenFiles{}
	for state := range map[string]bool{"main": true, "empty": true, "loading": true, "error": true} {
		if one := *fileIn(&screen.Files, state); one != nil {
			shown := *one
			shown.Address = new(s.shownAt(one.Fingerprint))
			*fileIn(&files, state) = &shown
		}
	}
	screen.Files = files
}

func commentDone(one contracts.ScreenComment, effect contracts.Effect) contracts.CommandAnswer {
	return done(contracts.ObjectKindScreenComment, one.Id, one.Revision, effect)
}

// CommentOnScreen pins a comment to a place on a screen.
func (s *Service) CommentOnScreen(ctx context.Context, person contracts.Person, cmd contracts.CommentOnScreenCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameCommentOnScreen, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		screen, err := store.Get[contracts.Screen](st, cmd.ScreenId)
		if err != nil {
			return none, err
		}
		words, err := said(cmd.Text, 5000, "Write a comment first.")
		if err != nil {
			return none, err
		}
		if !cmd.FileState.Valid() || cmd.X < 0 || cmd.X > 1280 || cmd.Y < 0 || cmd.Y > 20000 {
			return none, invalid("Choose a place on the screen.")
		}
		if *fileIn(&screen.Files, string(cmd.FileState)) == nil {
			return none, refuse(contracts.ErrorCodeWrongStep, "This state of the screen has no file any more.")
		}
		one := contracts.ScreenComment{
			ScreenId: screen.Id, FileState: cmd.FileState, X: cmd.X, Y: cmd.Y, Version: screen.Version,
			PersonId: person.Id, Text: words, Replies: []contracts.DocumentReply{},
		}
		if err := st.save(&one); err != nil {
			return none, err
		}
		return commentDone(one, contracts.EffectDone), nil
	})
}

// ChangeScreenComment does one thing with a comment on a screen.
func (s *Service) ChangeScreenComment(ctx context.Context, person contracts.Person, cmd contracts.ChangeScreenCommentCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameChangeScreenComment, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		one, err := store.Get[contracts.ScreenComment](st, cmd.CommentId)
		if err == nil && one.DeletedAt != nil {
			err = store.ErrNotFound
		}
		if err != nil {
			return none, err
		}
		asked := 0
		for _, there := range []bool{cmd.Answer != nil, cmd.Text != nil, cmd.ForId != nil, cmd.ForAgent != nil, cmd.Resolved != nil, isTrue(cmd.Delete)} {
			if there {
				asked++
			}
		}
		if asked != 1 {
			return none, invalid("Ask for one change of the comment.")
		}
		at, mine := st.Now().UTC(), one.PersonId == person.Id
		switch {
		case cmd.Answer != nil:
			words, err := said(*cmd.Answer, 5000, "Write an answer first.")
			if err != nil {
				return none, err
			}
			one.Replies = append(one.Replies, contracts.DocumentReply{PersonId: person.Id, At: at, Text: words})
		case cmd.ForId != nil:
			if err := st.hand(&one, *cmd.ForId, person.Id); err != nil {
				return none, err
			}
		case cmd.ForAgent != nil:
			who, err := st.asker()
			if err != nil {
				return none, err
			}
			if err := who.Need(contracts.FeatureDesigns, contracts.LevelEdit, false); err != nil {
				return none, err
			}
			one.ForAgent = nil
			if *cmd.ForAgent {
				one.ForAgent = cmd.ForAgent
			}
		case cmd.Resolved != nil:
			if *cmd.Resolved == (one.ResolvedById != nil) {
				return commentDone(one, contracts.EffectNothing), nil
			}
			who, err := st.asker()
			if err != nil {
				return none, err
			}
			if err := who.Need(contracts.FeatureDesigns, contracts.LevelEdit, false); err != nil && !mine && text(one.ForId) != person.Id {
				return none, err
			}
			one.ResolvedById, one.ResolvedAt = nil, nil
			if *cmd.Resolved {
				one.ResolvedById, one.ResolvedAt = &person.Id, &at
			}
		case !mine:
			return none, refuse(contracts.ErrorCodeNotAllowed, "Only who wrote a comment changes or deletes it.")
		case cmd.Text != nil:
			if one.Text, err = said(*cmd.Text, 5000, "Write a comment first."); err != nil {
				return none, err
			}
		default:
			one.Text, one.Replies, one.DeletedAt = "", []contracts.DocumentReply{}, &at
		}
		if err := st.save(&one); err != nil {
			return none, err
		}
		return commentDone(one, contracts.EffectDone), nil
	})
}

// hand gives a comment to somebody who can see it.
func (s *step) hand(one *contracts.ScreenComment, to, by string) error {
	one.ForId, one.HandedById = nil, nil
	if to == "" {
		return nil
	}
	person, err := store.Get[contracts.Person](s, to)
	if err != nil {
		return err
	}
	if person.Status != contracts.PersonStatusActive {
		return refuse(contracts.ErrorCodeWrongStep, "This person is not active.")
	}
	who, err := access.Of(s, person, s.defaults.Access)
	if err != nil {
		return err
	}
	if who.Need(contracts.FeatureDesigns, contracts.LevelView, false) != nil {
		return refuse(contracts.ErrorCodeWrongStep, "This person does not see designs.")
	}
	one.ForId, one.HandedById = &to, &by
	return nil
}

// forDesigner are the open comments that were given to the agent, as lines that
// follow what was said about the whole.
func (s *step) forDesigner(idea contracts.Idea) (string, error) {
	screens, err := s.screensOf(idea)
	if err != nil {
		return "", err
	}
	var lines strings.Builder
	for _, screen := range screens {
		comments, err := store.List[contracts.ScreenComment](s, store.Of{Kind: string(contracts.ObjectKindScreen), ID: screen.Id})
		if err != nil {
			return "", err
		}
		for _, one := range comments {
			if isTrue(one.ForAgent) && one.ResolvedAt == nil && one.DeletedAt == nil {
				fmt.Fprintf(&lines, "\nComment on “%s” (%s, %d from the left and %d from the top of 1280): %s", screen.Name, one.FileState, one.X, one.Y, one.Text)
			}
		}
	}
	return lines.String(), nil
}

// handed adds the comments on screens that wait for this person.
func (s *Service) handed(who access.Asker, add func(contracts.InboxNews) error) error {
	comments, err := store.List[contracts.ScreenComment](s.Store, store.Of{})
	if err != nil {
		return err
	}
	for _, one := range comments {
		if text(one.ForId) != who.Person.Id || text(one.HandedById) == who.Person.Id || one.ResolvedAt != nil || one.DeletedAt != nil {
			continue
		}
		screen, err := store.Get[contracts.Screen](s.Store, one.ScreenId)
		if err != nil {
			return err
		}
		by, err := store.Get[contracts.Person](s.Store, text(one.HandedById))
		if err != nil {
			return err
		}
		if err := add(contracts.InboxNews{
			Kind: contracts.InboxNewsKindHanded, At: one.UpdatedAt, By: &by.Name, Why: &one.Text,
			Item: contracts.InboxItem{Kind: contracts.ObjectKindScreen, Id: screen.Id, Title: screen.Name, AppId: &screen.AppId},
		}); err != nil {
			return err
		}
	}
	return nil
}
