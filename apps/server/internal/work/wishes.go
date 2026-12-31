package work

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func wishOf(sorted contracts.SortedWish) contracts.Wish {
	wish := contracts.Wish{
		Kind: sorted.Kind, Understood: cover(strings.TrimSpace(sorted.Understood)), Risks: slices.Compact(slices.Sorted(slices.Values(sorted.Risks))),
		Urgent: sorted.Urgent, State: contracts.WishStateOpen,
	}
	if sorted.Agents != nil && len(*sorted.Agents) > 0 {
		wish.Agents = sorted.Agents
	}
	if wish.Risks == nil {
		wish.Risks = []contracts.RiskKind{}
	}
	if !sorted.Sure && sorted.Question != nil {
		wish.Question = optionalText(cover(strings.TrimSpace(*sorted.Question)))
	}
	// Risky work is never a quick fix, whatever the agent said.
	if len(wish.Risks) > 0 && wish.Kind == contracts.WishKindQuickFix {
		wish.Kind = contracts.WishKindClearChange
	}
	return wish
}

// guess is what a wish would cost and need. It is worked out before the yes.
type guess struct {
	kind    contracts.WishKind
	price   *contracts.PriceRange
	noPrice bool
	yeses   *int
	places  []contracts.WishPlace
	place   string
}

func (g guess) into(w *contracts.Wish) {
	w.Range, w.PriceNotKnown, w.Yeses, w.Places, w.PlaceId = g.price, nil, g.yeses, nil, nil
	if g.noPrice {
		w.PriceNotKnown = &g.noPrice
	}
	if len(g.places) > 1 {
		w.Places, w.PlaceId = &g.places, &g.place
	}
}

// errUndo ends a step whose only purpose was to look what would happen.
var errUndo = errors.New("nothing of this is kept")

// guess makes the item of a wish, looks at it, and takes everything back.
func (s *Service) guess(ctx context.Context, person contracts.Person, in contracts.Chat, from contracts.Message,
	wish contracts.Wish, kind contracts.WishKind) (g guess, err error) {
	wish.Kind = kind
	if kind == contracts.WishKindQuestion || in.AppId == nil {
		return g, nil
	}
	err = s.do(ctx, person, contracts.EventCommandNextStep, func(st *step) error {
		if err := st.places(&g, *in.AppId, kind, from.Text); err != nil {
			return err
		}
		it, err := st.makeWish(*in.AppId, from, wish, g.place, nil)
		if err != nil {
			return err
		}
		estimate, err := st.estimate(it.kind, it.id(), false)
		if err != nil {
			return err
		}
		g.price, g.noPrice = &estimate.Range, estimate.NoPrice != nil
		yeses, err := st.yeses(it)
		if err != nil {
			return err
		}
		g.yeses = &yeses
		return errUndo
	})
	if errors.Is(err, errUndo) {
		err = nil
	}
	return g, err
}

// isTicketWish says whether a wish becomes a ticket at once, and no idea.
func isTicketWish(kind contracts.WishKind) bool {
	return kind == contracts.WishKindQuickFix || kind == contracts.WishKindExact || kind == contracts.WishKindBatch
}

// places are the repositories that a change of one place can be in. The one that
// the message names comes first to mind.
func (s *step) places(g *guess, appID string, kind contracts.WishKind, words string) error {
	if !isTicketWish(kind) {
		return nil
	}
	all, err := s.repositoriesOf(appID)
	if err != nil {
		return err
	}
	words = strings.ToLower(words)
	for _, r := range all {
		g.places = append(g.places, contracts.WishPlace{Id: r.Id, Name: r.Name})
		if g.place == "" || strings.Contains(words, strings.ToLower(r.Name)) {
			g.place = r.Id
		}
	}
	return nil
}

// yeses are the decisions of people that still follow after the start.
func (s *step) yeses(it item) (int, error) {
	_, strategy, err := s.strategyFor(it, nil, contracts.StageKeySlicing)
	if err != nil {
		return 0, err
	}
	small := contracts.ModelSizeSmall
	ticket := contracts.Ticket{Size: &small}
	if it.ticket != nil {
		ticket.Risks, ticket.Repositories = it.ticket.Risks, it.ticket.Repositories
	}
	var tries contracts.TriesChoice
	rules := contracts.RulesFor(strategy, ticket, tries, true)
	count := 0
	for _, gate := range rules.Waits {
		switch {
		case gate == contracts.GateKeyAccept:
			count++
		case it.idea == nil:
		case gate == contracts.GateKeyWhat && !ideaStageOn(*it.idea, strategy, contracts.StageKeyPrd):
		case gate == contracts.GateKeyLook && !ideaStageOn(*it.idea, strategy, contracts.StageKeyMap):
		default:
			count++
		}
	}
	return count, nil
}

// plainTitle takes the marks out of the words of an agent: a title is shown as
// it is written.
func plainTitle(text string) string {
	return strings.NewReplacer("`", "", "**", "").Replace(text)
}

const wishWhere = "Not named. See the text."

// makeWish writes the ticket or the idea of a wish, with its note. Nothing is
// started.
func (s *step) makeWish(appID string, from contracts.Message, wish contracts.Wish, place string, until *contracts.IdeaUntil) (item, error) {
	said := wish.Understood
	if from.Text != "" && from.Text != said {
		said += "\n\nWhat was written: " + from.Text
	}
	chosen, err := s.chosenAgents(appID, wish.Agents)
	if err != nil {
		return item{}, err
	}
	title := strings.TrimRight(short(plainTitle(wish.Understood), titleSigns*2), ".")
	note := contracts.NoteText{Text: said, Where: wishWhere, HowToCheck: "“" + title + "” works as described.", Points: &[]string{wish.Understood}}
	urgent := wish.Urgent
	switch wish.Kind {
	case contracts.WishKindQuickFix, contracts.WishKindExact, contracts.WishKindBatch:
		path := contracts.TicketPathQuickFix
		switch wish.Kind {
		case contracts.WishKindExact:
			path = contracts.TicketPathExact
		case contracts.WishKindBatch:
			path = contracts.TicketPathBatch
		}
		body := contracts.TicketNew{AppId: appID, Title: title, Kind: contracts.TicketKindSmallChange, Path: &path, Note: &note}
		if place != "" {
			body.RepositoryIds = &[]string{place}
		}
		if err := s.guessPlace(&body); err != nil {
			return item{}, err
		}
		note = *body.Note
		repositories, err := s.repositoriesFor(appID, body)
		if err != nil {
			return item{}, err
		}
		ticket := contracts.Ticket{AppId: appID, OwnerId: s.person.Id, Title: title, Kind: body.Kind, Path: &path, Risks: wish.Risks, Urgent: urgent, Agents: chosen}
		if until != nil {
			return item{}, invalid("A ticket goes all the way.")
		}
		if err := s.newTicket(&ticket, repositories); err != nil {
			return item{}, err
		}
		_, err = s.writeDocument(contracts.ItemKindTicket, ticket.Id, noteDocument(note))
		return item{kind: contracts.ItemKindTicket, ticket: &ticket}, err
	}
	n, err := s.NextNumber("idea")
	if err != nil {
		return item{}, err
	}
	number, err := contracts.NewIdeaNumber(n)
	if err != nil {
		return item{}, err
	}
	path := contracts.IdeaPathClearChange
	if wish.Kind == contracts.WishKindIdea {
		path = contracts.IdeaPathIdea
	}
	idea := contracts.Idea{
		Number: number, AppId: appID, OwnerId: s.person.Id, Title: title, Problem: &said, Path: &path, Urgent: urgent, Until: until,
		WantedByIds: []string{}, Flags: []contracts.Flag{}, State: contracts.IdeaStateDraft, Agents: chosen,
	}
	if err := s.save(&idea); err != nil {
		return item{}, err
	}
	if path == contracts.IdeaPathClearChange {
		_, err = s.writeDocument(contracts.ItemKindIdea, idea.Id, noteDocument(note))
	}
	return item{kind: contracts.ItemKindIdea, idea: &idea}, err
}

// begin starts new work, or asks whoever decides when the person may not start
// any. It says whether it was started.
func (s *step) begin(it item) (bool, error) {
	who, err := s.asker()
	if err != nil {
		return false, err
	}
	if who.May(contracts.FeatureStart, contracts.LevelOn, false) {
		if it.ticket != nil {
			if err := s.cannotOpen(*it.ticket, s.person); err != nil {
				return false, err
			}
		}
		return true, s.engine().move(it.kind, it.id(), true)
	}
	kind, words := contracts.DecisionKindBug, newWorkText
	if it.kind == contracts.ItemKindIdea {
		kind, words = contracts.DecisionKindIdea, newIdeaText
		// Others see it from now on.
		if err := s.engine().moveTo(it, string(contracts.IdeaStateNew), nil); err != nil {
			return false, err
		}
	}
	words.question = strings.Replace(words.question, "{title}", it.title(), 1)
	_, err = s.engine().openCard(it, contracts.Decision{Kind: kind}, words)
	return false, err
}

func (it item) title() string {
	if it.idea != nil {
		return it.idea.Title
	}
	return it.ticket.Title
}

// AnswerWish says yes or no to a wish, or reads it another way.
func (s *Service) AnswerWish(ctx context.Context, person contracts.Person, id string, body contracts.WishAnswer) (one contracts.Message, err error) {
	read := func(string) (err error) {
		one, err = store.Get[contracts.Message](s.Store, id)
		return err
	}
	if err := read(""); err != nil {
		return one, err
	}
	in, err := chat(s.Store, one.ChatId)
	if err != nil {
		return one, err
	}
	wish, err := wishAt(one, body.Wish)
	if err != nil {
		return one, err
	}
	kind := wish.Kind
	if body.Kind != nil {
		kind = *body.Kind
	}
	var g guess
	if body.Answer == contracts.WishAnswerAnswerReadAs {
		if body.Kind == nil {
			return one, invalid("Say how it should be read.")
		}
		from, err := store.Get[contracts.Message](s.Store, text(one.AnswersId))
		if err != nil {
			return one, err
		}
		if g, err = s.guess(ctx, person, in, from, wish, kind); err != nil {
			return one, err
		}
	}
	err = s.once(ctx, person, &body.CommandId, map[string]any{id: body}, read, func(st *step) error {
		return st.answerWish(&one, id, kind, g, body)
	}, func() string { return id })
	return one, err
}

func wishAt(m contracts.Message, at int) (contracts.Wish, error) {
	if m.Wishes == nil || at < 0 || at >= len(*m.Wishes) {
		return contracts.Wish{}, invalid("This message has no such wish.")
	}
	return (*m.Wishes)[at], nil
}

func (s *step) answerWish(one *contracts.Message, id string, kind contracts.WishKind, g guess, body contracts.WishAnswer) (err error) {
	if *one, err = store.Get[contracts.Message](s, id); err != nil {
		return err
	}
	in, err := chat(s, one.ChatId)
	if err != nil {
		return err
	}
	wish, err := wishAt(*one, body.Wish)
	if err != nil {
		return err
	}
	from, err := store.Get[contracts.Message](s, text(one.AnswersId))
	if err != nil {
		return err
	}
	readAs := body.Answer == contracts.WishAnswerAnswerReadAs
	if wish.State != contracts.WishStateOpen && !(readAs && wish.State == contracts.WishStateAnswered) {
		return refuse(contracts.ErrorCodeWrongStep, "This is already answered.")
	}
	if kind == contracts.WishKindQuickFix && len(wish.Risks) > 0 && body.Answer != contracts.WishAnswerAnswerNo {
		return refuse(contracts.ErrorCodeWrongStep, "This is risky, so it is not a quick fix.")
	}
	keep := func() error {
		wishes := slices.Clone(*one.Wishes)
		wishes[body.Wish] = wish
		one.Wishes = &wishes
		return s.save(one)
	}
	switch {
	case body.Answer == contracts.WishAnswerAnswerNo:
		wish.State = contracts.WishStateThrown
		return keep()
	case kind == contracts.WishKindQuestion:
		yes := true
		wish.Kind, wish.State, from.Asks = kind, contracts.WishStateAnswered, &yes
		if err := keep(); err != nil {
			return err
		}
		return s.waitAgain(&from)
	case readAs:
		wish.Kind, wish.State = kind, contracts.WishStateOpen
		g.into(&wish)
		return keep()
	case in.AppId == nil:
		return refuse(contracts.ErrorCodeWrongStep, "This chat is in no app. Move it to one first.")
	}
	who, err := s.asker()
	if err != nil {
		return err
	}
	feature := contracts.FeatureTickets
	if !isTicketWish(kind) {
		feature = contracts.FeatureIdeas
	}
	if err := who.Need(feature, contracts.LevelView, false); err != nil {
		return err
	}
	place := text(body.PlaceId)
	if place == "" {
		place = text(wish.PlaceId)
	}
	wish.Kind = kind
	it, err := s.makeWish(*in.AppId, from, wish, place, body.Until)
	if err != nil {
		return err
	}
	started, err := s.begin(it)
	if err != nil {
		return err
	}
	wish.State = contracts.WishStateSent
	if started {
		wish.State = contracts.WishStateStarted
	}
	itemID, number := it.id(), it.number()
	wish.ItemKind, wish.ItemId, wish.ItemNumber = &it.kind, &itemID, &number
	return keep()
}

func (it item) number() string {
	if it.idea != nil {
		return it.idea.Number
	}
	return it.ticket.Number
}

// MoveChat gives a private chat to an app. Everybody there can then read it, so
// it is only done once and never undone.
func (s *Service) MoveChat(ctx context.Context, person contracts.Person, id string, body contracts.MoveChat) (one contracts.Chat, err error) {
	if one, err = chat(s.Store, id); err != nil {
		return one, err
	}
	app, err := store.Get[contracts.App](s.Store, body.AppId)
	if err != nil {
		return one, err
	}
	// What the open wishes cost and where they can go depends on the app.
	all, err := messagesOf(s.Store, id)
	if err != nil {
		return one, err
	}
	there := one
	there.AppId = &app.Id
	guesses := map[string][]guess{}
	for _, m := range all {
		if m.Wishes == nil || one.AppId != nil {
			continue
		}
		from, err := store.Get[contracts.Message](s.Store, text(m.AnswersId))
		if err != nil {
			return one, err
		}
		for _, w := range *m.Wishes {
			var g guess
			if w.State == contracts.WishStateOpen {
				if g, err = s.guess(ctx, person, there, from, w, w.Kind); err != nil {
					return one, err
				}
				g.kind = w.Kind
			}
			guesses[m.Id] = append(guesses[m.Id], g)
		}
	}
	err = s.once(ctx, person, &body.CommandId, map[string]any{id: body}, s.readChat(&one), func(st *step) error {
		if one, err = chat(st, id); err != nil {
			return err
		}
		if app, err = store.Get[contracts.App](st, body.AppId); err != nil {
			return err
		}
		switch {
		case one.AppId != nil:
			return refuse(contracts.ErrorCodeWrongStep, "This chat belongs to an app already.")
		case app.Archived:
			return refuse(contracts.ErrorCodeWrongStep, app.Name+" is archived.")
		}
		yes := true
		one.AppId, one.Private, one.Shared = &app.Id, false, &yes
		if err := st.save(&one); err != nil {
			return err
		}
		for messageID, found := range guesses {
			m, err := store.Get[contracts.Message](st, messageID)
			if err != nil {
				return err
			}
			if m.Wishes == nil || len(*m.Wishes) != len(found) {
				continue
			}
			wishes := slices.Clone(*m.Wishes)
			for i := range wishes {
				if wishes[i].State == contracts.WishStateOpen && wishes[i].Kind == found[i].kind {
					found[i].into(&wishes[i])
				}
			}
			m.Wishes = &wishes
			if err := st.save(&m); err != nil {
				return err
			}
		}
		return nil
	}, func() string { return id })
	return one, err
}
