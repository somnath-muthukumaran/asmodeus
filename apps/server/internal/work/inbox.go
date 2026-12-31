package work

import (
	"cmp"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// recent is how long an answer and the news stay in the inbox. The app shows
// those of its day, and the longest day has 25 hours.
const recent = 26 * time.Hour

// objects are what cards and news are about, read once for a whole list.
type objects map[contracts.ObjectKind]map[string]contracts.InboxItem

func (o objects) add(kind contracts.ObjectKind, item contracts.InboxItem) {
	item.Kind = kind
	if o[kind] == nil {
		o[kind] = map[string]contracts.InboxItem{}
	}
	o[kind][item.Id] = item
}

// Inbox lists the cards and the news that a person may see. News of their own
// things that they switched off is left out.
func (s *Service) Inbox(who access.Asker) (contracts.Inbox, error) {
	inbox, err := s.everything(who)
	if err != nil {
		return inbox, err
	}
	on := s.inboxOn(who.Person)
	inbox.News = slices.DeleteFunc(inbox.News, func(n contracts.InboxNews) bool {
		return !on(n.Kind) && (who.Alone || text(n.Item.OwnerId) == who.Person.Id)
	})
	return inbox, nil
}

func (s *Service) everything(who access.Asker) (contracts.Inbox, error) {
	inbox := contracts.Inbox{Cards: []contracts.InboxCard{}, News: []contracts.InboxNews{}}
	r, since := s.Store, s.Now().Add(-recent)
	ideas, err := store.List[contracts.Idea](r, store.Of{})
	if err != nil {
		return inbox, err
	}
	tickets, err := store.List[contracts.Ticket](r, store.Of{})
	if err != nil {
		return inbox, err
	}
	releases, err := store.List[contracts.Release](r, store.Of{})
	if err != nil {
		return inbox, err
	}
	about := objects{}
	short := func(id, number, title, state, app, owner string) contracts.InboxItem {
		return contracts.InboxItem{Id: id, Number: &number, Title: title, State: &state, AppId: &app, OwnerId: &owner}
	}
	for _, i := range ideas {
		about.add(contracts.ObjectKindIdea, short(i.Id, i.Number, i.Title, string(i.State), i.AppId, i.OwnerId))
	}
	for _, t := range tickets {
		about.add(contracts.ObjectKindTicket, short(t.Id, t.Number, t.Title, string(t.State), t.AppId, t.OwnerId))
	}
	for _, l := range releases {
		about.add(contracts.ObjectKindRelease, short(l.Id, l.Number, l.Name, string(l.State), l.AppId, l.OwnerId))
	}

	people, err := s.teamNow(r)
	if err != nil {
		return inbox, err
	}
	cards, err := store.List[contracts.Decision](r, store.Of{})
	if err != nil {
		return inbox, err
	}
	apps, err := unused(r)
	if err != nil {
		return inbox, err
	}
	cards = slices.DeleteFunc(cards, func(c contracts.Decision) bool {
		if isOpen(c) && apps[text(c.AppId)] {
			// Nobody can answer it until its app is restored.
			return true
		}
		answered := c.State == contracts.DecisionStateDone || c.State == contracts.DecisionStateSentBack
		return !isOpen(c) && (!answered || c.UpdatedAt.Before(since))
	})
	if cards, err = access.Visible(cards, who.SeeCard); err != nil {
		return inbox, err
	}
	for _, card := range cards {
		item, ok := about[card.ItemKind][card.ItemId]
		if !ok {
			// An item without a page of its own, such as an app: the card says it.
			item = contracts.InboxItem{Kind: card.ItemKind, Id: card.ItemId, Title: card.Question, AppId: card.AppId}
		}
		waits := []string{}
		if isOpen(card) {
			authors, err := authorsOf(r, card)
			if err != nil {
				return inbox, err
			}
			for _, p := range people {
				if p.Status == contracts.PersonStatusActive && contracts.WaitsFor(card, p, people, authors) {
					waits = append(waits, p.Id)
				}
			}
		}
		inbox.Cards = append(inbox.Cards, contracts.InboxCard{Decision: card, Item: item, OpenedAt: card.CreatedAt, WaitsForIds: waits})
	}
	return inbox, s.news(who, about, since, &inbox)
}

// news adds what goes on, and what is finished since a time.
func (s *Service) news(who access.Asker, about objects, since time.Time, inbox *contracts.Inbox) error {
	type place struct {
		kind  contracts.ObjectKind
		id    string
		stage contracts.StageKey
	}
	jobs, err := working(s.Store, s.Now())
	if err != nil {
		return err
	}
	at := map[place]int{}
	add := func(news contracts.InboxNews) error {
		err := who.See(news.Item.Kind, news.Item.Id)
		if access.Refused(err) {
			return nil
		}
		if err == nil {
			inbox.News = append(inbox.News, news)
		}
		return err
	}
	for _, w := range jobs {
		here := place{contracts.ObjectKind(w.run.ItemKind), w.run.ItemId, w.run.Stage}
		if i, ok := at[here]; ok {
			(*inbox.News[i].Agents)++
			continue
		}
		item, ok := about[here.kind][here.id]
		if !ok {
			continue
		}
		one, stage, before := 1, w.run.Stage, len(inbox.News)
		// The run began when it was made, also when its agent is a second one.
		if err := add(contracts.InboxNews{Kind: contracts.InboxNewsKindWorking, Item: item, At: w.run.CreatedAt, Stage: &stage, Agents: &one}); err != nil {
			return err
		}
		if len(inbox.News) > before {
			at[here] = before
		}
	}
	for _, reached := range []struct {
		kind   contracts.ObjectKind
		state  string
		answer contracts.InboxNewsKind
	}{
		{contracts.ObjectKindTicket, string(contracts.TicketStateReadyToRelease), contracts.InboxNewsKindMerged},
		{contracts.ObjectKindIdea, string(contracts.IdeaStateDone), contracts.InboxNewsKindFinished},
	} {
		for _, item := range about[reached.kind] {
			if text(item.State) != reached.state {
				continue
			}
			when, err := s.reached(reached.kind, item.Id, reached.state)
			if err != nil {
				return err
			}
			if when.Before(since) {
				continue
			}
			if err := add(contracts.InboxNews{Kind: reached.answer, Item: item, At: when}); err != nil {
				return err
			}
		}
	}
	if err := s.declined(who, about, since, add); err != nil {
		return err
	}
	if err := s.asked(who, about, add); err != nil {
		return err
	}
	if err := s.wrote(who, about, since, add); err != nil {
		return err
	}
	if err := s.handed(who, add); err != nil {
		return err
	}
	if err := s.askedForPages(who, add); err != nil {
		return err
	}
	if err := s.commentedPages(who, since, add); err != nil {
		return err
	}
	if err := s.toSignIn(who.Person.Id, inbox); err != nil {
		return err
	}
	if err := s.aboutTools(who.Person, inbox); err != nil {
		return err
	}
	if err := saidNo(s.Store, who.Person.Id, since, inbox); err != nil {
		return err
	}
	if err := s.concerns(who.Person.Id, since, inbox); err != nil {
		return err
	}
	if err := s.askedForApps(who.Person.Id, since, inbox); err != nil {
		return err
	}
	if err := s.askedForAgents(who, inbox); err != nil {
		return err
	}
	if err := s.askedForCosts(who, inbox); err != nil {
		return err
	}
	people, err := store.List[contracts.Person](s.Store, store.Of{})
	if err != nil {
		return err
	}
	if err := s.offered(who.Person, people, inbox); err != nil {
		return err
	}
	slices.SortStableFunc(inbox.News, func(a, b contracts.InboxNews) int {
		return cmp.Or(a.At.Compare(b.At), cmp.Compare(a.Item.Id, b.Item.Id))
	})
	return nil
}

// asked adds the questions to this person about the runs that they have.
func (s *Service) asked(who access.Asker, about objects, add func(contracts.InboxNews) error) error {
	jobs, err := store.List[contracts.Job](s.Store, store.Of{})
	if err != nil {
		return err
	}
	for _, job := range jobs {
		if job.End != nil || job.Asked == nil || contracts.HolderOf(job) != who.Person.Id {
			continue
		}
		run, err := store.Get[contracts.StageRun](s.Store, job.StageRunId)
		if err != nil {
			return err
		}
		item, ok := about[contracts.ObjectKind(run.ItemKind)][run.ItemId]
		if !ok {
			continue
		}
		byHand := withPerson(job)
		for _, q := range *job.Asked {
			if q.ToId != who.Person.Id {
				continue
			}
			asks, err := store.Get[contracts.Person](s.Store, q.PersonId)
			if err != nil {
				return err
			}
			if err := add(contracts.InboxNews{
				Kind: contracts.InboxNewsKindAsked, Item: item, At: q.At, Stage: &run.Stage, Asks: &asks.Name, JobId: &job.Id, ByHand: &byHand,
			}); err != nil {
				return err
			}
		}
	}
	return nil
}

// wrote adds what others wrote to this person about their ideas.
func (s *Service) wrote(who access.Asker, about objects, since time.Time, add func(contracts.InboxNews) error) error {
	chats, err := store.List[contracts.Chat](s.Store, store.Of{})
	if err != nil {
		return err
	}
	for _, c := range chats {
		if c.IdeaId == nil || c.PersonId == who.Person.Id || c.LastAt.Before(since) {
			continue
		}
		idea, err := store.Get[contracts.Idea](s.Store, *c.IdeaId)
		if err != nil {
			return err
		}
		item, ok := about[contracts.ObjectKindIdea][idea.Id]
		if !ok || idea.OwnerId != who.Person.Id {
			continue
		}
		messages, err := messagesOf(s.Store, c.Id)
		if err != nil {
			return err
		}
		by, err := store.Get[contracts.Person](s.Store, c.PersonId)
		if err != nil {
			return err
		}
		for _, m := range messages {
			if !isTrue(m.ToOwner) || m.CreatedAt.Before(since) {
				continue
			}
			if err := add(contracts.InboxNews{Kind: contracts.InboxNewsKindWrote, Item: item, At: m.CreatedAt, By: &by.Name, Why: &m.Text}); err != nil {
				return err
			}
		}
	}
	return nil
}

// reached is when an object came into the state that it has.
func (s *Service) reached(kind contracts.ObjectKind, id, state string) (time.Time, error) {
	history, err := s.Store.History(kind, id)
	if err != nil {
		return time.Time{}, err
	}
	for _, event := range slices.Backward(history) {
		if text(event.After) == state {
			return event.At, nil
		}
	}
	return time.Time{}, nil
}
