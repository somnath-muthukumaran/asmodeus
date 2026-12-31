package work

import (
	"context"
	"fmt"
	"math"
	"net/url"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Notice is one thing that a person may hear of. Its key stays the same for as
// long as it is the same thing.
type Notice struct {
	Key   string
	Event contracts.NotificationKey
	// From is when it became new again. Whoever was told before that is told anew.
	From time.Time
	contracts.Notice
}

// eventOf says which of the seven events a piece of news is. The others are
// only read in the Inbox.
var eventOf = map[contracts.InboxNewsKind]contracts.NotificationKey{
	contracts.InboxNewsKindAsked:          contracts.NotificationKeyDecision,
	contracts.InboxNewsKindAgentAsked:     contracts.NotificationKeyDecision,
	contracts.InboxNewsKindCostsAsked:     contracts.NotificationKeyDecision,
	contracts.InboxNewsKindPageAsked:      contracts.NotificationKeyDecision,
	contracts.InboxNewsKindOwnerOffered:   contracts.NotificationKeyDecision,
	contracts.InboxNewsKindMerged:         contracts.NotificationKeyDone,
	contracts.InboxNewsKindFinished:       contracts.NotificationKeyDone,
	contracts.InboxNewsKindDeclined:       contracts.NotificationKeyDone,
	contracts.InboxNewsKindAppAgreed:      contracts.NotificationKeyDone,
	contracts.InboxNewsKindAppDeclined:    contracts.NotificationKeyDone,
	contracts.InboxNewsKindWrote:          contracts.NotificationKeyMention,
	contracts.InboxNewsKindInviteDeclined: contracts.NotificationKeyDone,
	contracts.InboxNewsKindHanded:         contracts.NotificationKeyMention,
	contracts.InboxNewsKindPageComment:    contracts.NotificationKeyMention,
	contracts.InboxNewsKindStandsIn:       contracts.NotificationKeyMention,
	contracts.InboxNewsKindTookOver:       contracts.NotificationKeyMention,
	contracts.InboxNewsKindUsage:          contracts.NotificationKeyUsage,
	contracts.InboxNewsKindSignedOut:      contracts.NotificationKeySignin,
	contracts.InboxNewsKindSignIn:         contracts.NotificationKeySignin,
}

// NotificationsOf fills what a person did not choose with the defaults.
func (s *Service) NotificationsOf(person contracts.Person) contracts.NotificationView {
	defaults := s.defaults.Notifications
	view := contracts.NotificationView{Events: slices.Clone(defaults.Events), Email: defaults.Email, Quiet: defaults.Quiet}
	chosen := person.Notifications
	if chosen == nil {
		return view
	}
	view.Email, view.Quiet = chosen.Email, chosen.Quiet
	for i := range view.Events {
		e := &view.Events[i]
		at := slices.IndexFunc(chosen.Events, func(c contracts.NotificationChoice) bool { return c.Key == e.Key })
		if at < 0 {
			continue
		}
		c := chosen.Events[at]
		e.Inbox = way(e, "inbox", c.Inbox)
		e.Desktop = way(e, "desktop", c.Desktop)
		e.Email = way(e, "email", c.Email)
	}
	return view
}

// way is a choice, unless it is no choice.
func way(e *contracts.NotificationEvent, name string, chosen bool) bool {
	if e.Always != nil && slices.Contains(*e.Always, contracts.NotificationEventAlways(name)) {
		return true
	}
	return chosen && (e.Never == nil || !slices.Contains(*e.Never, contracts.NotificationEventNever(name)))
}

// SetNotifications keeps what a person chose.
func (s *Service) SetNotifications(ctx context.Context, person contracts.Person, body contracts.NotificationSettings) (contracts.NotificationView, error) {
	hour := func(h int) bool { return h >= 0 && h < 24 }
	if !body.Email.Valid() || !hour(body.Quiet.From) || !hour(body.Quiet.Until) {
		return contracts.NotificationView{}, invalid("Choose from what is offered.")
	}
	known := map[contracts.NotificationKey]bool{}
	for _, c := range body.Events {
		if !c.Key.Valid() || known[c.Key] {
			return contracts.NotificationView{}, invalid("Name each event once.")
		}
		known[c.Key] = true
	}
	err := s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		p, err := store.Get[contracts.Person](st, person.Id)
		if err != nil {
			return err
		}
		p.Notifications = &body
		person = p
		return st.save(&p)
	})
	return s.NotificationsOf(person), err
}

// inboxOn says whether news of an event stands in the Inbox of a person. What
// somebody asks of them always does.
func (s *Service) inboxOn(person contracts.Person) func(contracts.InboxNewsKind) bool {
	view := s.NotificationsOf(person)
	return func(kind contracts.InboxNewsKind) bool {
		event, known := eventOf[kind]
		if !known || kind == contracts.InboxNewsKindSignIn {
			return true
		}
		i := slices.IndexFunc(view.Events, func(e contracts.NotificationEvent) bool { return e.Key == event })
		return i < 0 || view.Events[i].Inbox
	}
}

// aboutTools adds the plans that near their limit and the sign-ins that ran out.
func (s *Service) aboutTools(person contracts.Person, inbox *contracts.Inbox) error {
	item := func(tool string) contracts.InboxItem {
		return contracts.InboxItem{Kind: contracts.ObjectKindPerson, Id: tool, Title: s.toolName(tool), OwnerId: &person.Id}
	}
	for _, c := range orNone(person.Connections) {
		if c.State == contracts.ToolConnectionStateExpired {
			at := person.UpdatedAt
			if c.Since != nil {
				at = *c.Since
			}
			inbox.News = append(inbox.News, contracts.InboxNews{Kind: contracts.InboxNewsKindSignedOut, Item: item(c.Tool), At: at})
		}
	}
	panel, err := s.UsagePanel(person, "")
	if err != nil {
		return err
	}
	for _, tool := range panel.Tools {
		for _, w := range tool.Windows {
			if w.Used < panel.WarnAt || tool.SeenAt == nil {
				continue
			}
			inbox.News = append(inbox.News, contracts.InboxNews{Kind: contracts.InboxNewsKindUsage, Item: item(tool.Provider), At: periodOf(w, *tool.SeenAt), Why: &w.Name, Used: &w.Used})
		}
	}
	return nil
}

// Notices lists what a person may hear of now: what waits for them, and what is
// new about their own things. What is done meanwhile is not in it any more.
func (s *Service) Notices(who access.Asker) ([]Notice, error) {
	inbox, err := s.everything(who)
	if err != nil {
		return nil, err
	}
	me := who.Person.Id
	var all []Notice
	add := func(key string, event contracts.NotificationKey, from time.Time, title, text, path string) {
		all = append(all, Notice{Key: key, Event: event, From: from, Notice: contracts.Notice{Title: title, Text: text, Path: path}})
	}
	for _, c := range inbox.Cards {
		if !slices.Contains(c.WaitsForIds, me) {
			continue
		}
		event, key := contracts.NotificationKeyDecision, "card:"+c.Decision.Id
		if c.Decision.Kind == contracts.DecisionKindStuck {
			event = contracts.NotificationKeyBlocked
		}
		// Being reminded is something new.
		mine := slices.ContainsFunc(orNone(c.Decision.Reminders), func(r contracts.CardReminder) bool { return r.PersonId == me && isTrue(r.Due) })
		if c.Decision.RemindedAt != nil || mine {
			key += ":again"
		}
		add(key, event, time.Time{}, s.decisionName(c.Decision.Kind), c.Decision.Question, inboxPath(c.Item.Id))
	}
	for _, n := range inbox.News {
		event, known := eventOf[n.Kind]
		asks := event == contracts.NotificationKeyDecision
		if !known || !asks && n.Kind != contracts.InboxNewsKindHanded && !who.Alone && text(n.Item.OwnerId) != me {
			continue
		}
		title, words := noticeWords(n)
		path, from := inboxPath(n.Item.Id), time.Time{}
		key := fmt.Sprintf("%s:%s:%s", n.Kind, n.Item.Id, n.At.UTC().Format(time.RFC3339))
		switch n.Kind {
		case contracts.InboxNewsKindUsage:
			// Once in each period, however often the tool names it.
			key, path, from = "usage:"+n.Item.Id+":"+text(n.Why), "/settings/your-providers", n.At
		case contracts.InboxNewsKindSignedOut:
			path = "/settings/your-providers"
		case contracts.InboxNewsKindMerged, contracts.InboxNewsKindFinished:
			cost, err := s.costOf(who, n.Item)
			if err != nil {
				return nil, err
			}
			words += cost
		}
		add(key, event, from, title, words, path)
	}
	return all, nil
}

func inboxPath(id string) string { return "/inbox?" + url.Values{"item": {id}}.Encode() }

// periodOf is when the period of a plan began.
func periodOf(w contracts.PlanWindow, now time.Time) time.Time {
	if w.ResetsAt == nil || w.Minutes == nil {
		return now.Add(-24 * time.Hour)
	}
	return w.ResetsAt.Add(-time.Duration(*w.Minutes) * time.Minute)
}

func (s *Service) decisionName(kind contracts.DecisionKind) string {
	for _, d := range s.defaults.Decisions.Decisions {
		if string(d.Key) == string(kind) {
			return d.Name
		}
	}
	return "A decision"
}

// costOf says what an item cost, to those who may see it.
func (s *Service) costOf(who access.Asker, item contracts.InboxItem) (string, error) {
	if !who.May(contracts.FeatureCosts, contracts.LevelView, false) {
		return "", nil
	}
	lines, err := store.List[contracts.CostLine](s.Store, store.Of{})
	if err != nil {
		return "", err
	}
	sum := costs.Sum(slices.DeleteFunc(lines, func(l contracts.CostLine) bool { return text(l.TicketId) != item.Id && text(l.IdeaId) != item.Id }))
	switch {
	case sum.Usd > 0 && sum.NotKnown > 0:
		return " It cost at least " + money(sum.Usd) + ".", nil
	case sum.Usd > 0:
		return " It cost " + money(sum.Usd) + ".", nil
	}
	return "", nil
}

// noticeWords are short: the Inbox has the rest.
func noticeWords(n contracts.InboxNews) (title, words string) {
	by, thing := text(n.By), "“"+n.Item.Title+"”"
	if n.Asks != nil {
		by = *n.Asks
	}
	if by == "" {
		by = "Somebody"
	}
	switch n.Kind {
	case contracts.InboxNewsKindAsked:
		return "Question", by + " asks if the work on " + thing + " is still needed."
	case contracts.InboxNewsKindAgentAsked:
		return "New agent", by + " asks to have the agent " + thing + " added."
	case contracts.InboxNewsKindCostsAsked:
		return "Costs", by + " asks to see what the AI work costs."
	case contracts.InboxNewsKindOwnerOffered:
		return "Ownership", by + " asks you to become the Owner of " + n.Item.Title + "."
	case contracts.InboxNewsKindPageAsked:
		return "A page to write", by + " asks you to write " + thing + "."
	case contracts.InboxNewsKindMerged:
		return "In main", thing + " was accepted and is in main."
	case contracts.InboxNewsKindFinished:
		return "Finished", "The idea " + thing + " is done."
	case contracts.InboxNewsKindDeclined:
		return "Not going ahead", by + " declined your idea " + thing + "."
	case contracts.InboxNewsKindAppAgreed:
		return "New app", by + " agreed to the app you asked for."
	case contracts.InboxNewsKindAppDeclined:
		return "No new app", by + " declined the app you asked for."
	case contracts.InboxNewsKindWrote:
		return "Message", by + " wrote to you about " + thing + "."
	case contracts.InboxNewsKindHanded:
		return "Comment for you", by + " gave you a comment on " + thing + "."
	case contracts.InboxNewsKindPageComment:
		return "Comment on your page", by + " wrote below " + thing + "."
	case contracts.InboxNewsKindInviteDeclined:
		return "Invitation declined", by + " declined your invitation."
	case contracts.InboxNewsKindStandsIn:
		return "You stand in for " + by, by + " is away until " + text(n.Why) + ". Their decisions also come to your Inbox."
	case contracts.InboxNewsKindTookOver:
		return "You take over from " + by, "What " + by + " held is yours now."
	case contracts.InboxNewsKindSignIn:
		return "Sign in", by + " asks you to sign in to " + n.Item.Title + "."
	case contracts.InboxNewsKindSignedOut:
		return "Sign in again", "Your sign-in to " + n.Item.Title + " ran out. Until you sign in, your tasks use another provider."
	case contracts.InboxNewsKindUsage:
		used := 0.0
		if n.Used != nil {
			used = *n.Used
		}
		return "Plan nearly used", fmt.Sprintf("%s: %d%% of “%s” is used.", n.Item.Title, int(math.Floor(used*100)), text(n.Why))
	}
	return "News", thing
}

// Zone is the time zone in which the organisation reads a clock.
func (s *Service) Zone() (*time.Location, error) {
	org, _, err := organisation(s.Store)
	return zoneOf(org), err
}

// OrganisationName is what the organisation is called.
func (s *Service) OrganisationName() (string, error) {
	org, found, err := organisation(s.Store)
	if !found {
		return "a team", err
	}
	return org.Name, err
}

// Week says what was finished in the last seven days, what waits and what it cost.
func (s *Service) Week(who access.Asker) (string, error) {
	since, err := s.SinceLastVisit(who, s.Now().AddDate(0, 0, -7))
	if err != nil {
		return "", err
	}
	notices, err := s.Notices(who)
	if err != nil {
		return "", err
	}
	waits := 0
	for _, n := range notices {
		if n.Event == contracts.NotificationKeyDecision || n.Event == contracts.NotificationKeyBlocked {
			waits++
		}
	}
	said := func(count int, none, one, many string) string {
		switch count {
		case 0:
			return none + "\n"
		case 1:
			return one + "\n"
		}
		return fmt.Sprintf(many, count) + "\n"
	}
	words := said(since.Done, "Nothing of yours was finished.", "One thing of yours was finished.", "%d things of yours were finished.") +
		said(waits, "Nothing waits for you.", "One thing waits for you.", "%d things wait for you.")
	if since.Usd != nil {
		least := ""
		if isTrue(since.NotKnown) {
			least = "at least "
		}
		words += "The AI work cost " + least + money(*since.Usd) + ".\n"
	}
	return words, nil
}
