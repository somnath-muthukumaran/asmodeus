// Package notify brings to people what waits for them and what is new: as a
// message that pops up on their computer, and by email. The Inbox is read by
// the app itself.
package notify

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/url"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	desktop = "desktop"
	email   = "email"
	// begun is the mark that a way was used at all.
	begun = "begun"
	// digestAt is the hour of the daily and of the weekly email.
	digestAt = 9
	// lookEvery is how often the emails are looked through, and longer after the
	// mail server did not answer.
	lookEvery, laterAfter = time.Minute, 5 * time.Minute
	// rememberedFor is longer than anything stays new that is not on a list any more.
	rememberedFor = 60 * 24 * time.Hour
	// shownAtMost is how many things one message names.
	shownAtMost = 20
)

// Notify tells people.
type Notify struct {
	work    *work.Service
	address string
	// Send sends an email. It is nil on a server without a mail server.
	Send func(to, subject, text string) error
}

// New makes it. Without settings of a team there are no emails.
func New(service *work.Service, team *identity.Settings) *Notify {
	n := &Notify{work: service}
	if team != nil {
		n.address = strings.TrimSuffix(team.Address, "/")
		if team.Mail != nil {
			n.Send = team.Mail.Send
		}
	}
	return n
}

// View is what a person chose, and whether emails can reach them.
func (n *Notify) View(person contracts.Person) contracts.NotificationView {
	view := n.work.NotificationsOf(person)
	view.SendsEmail = n.Send != nil && person.Email != ""
	return view
}

// quietUntil says when the quiet hours end that are now. It is zero without any.
func quietUntil(quiet contracts.QuietHours, now time.Time) time.Time {
	from, until, hour := quiet.From, quiet.Until, now.Hour()
	inside := from <= hour && hour < until
	if from > until {
		inside = hour >= from || hour < until
	}
	if !quiet.On || !inside {
		return time.Time{}
	}
	end := time.Date(now.Year(), now.Month(), now.Day(), until, 0, 0, 0, now.Location())
	if !end.After(now) {
		end = time.Date(now.Year(), now.Month(), now.Day()+1, until, 0, 0, 0, now.Location())
	}
	return end
}

// fresh keeps what a person was not told yet, of the events they want this way.
func (n *Notify) fresh(who access.Asker, view contracts.NotificationView, told map[string]time.Time, wanted func(contracts.NotificationEvent) bool) (all, tell []work.Notice, err error) {
	if all, err = n.work.Notices(who); err != nil {
		return nil, nil, err
	}
	on := map[contracts.NotificationKey]bool{}
	for _, e := range view.Events {
		on[e.Key] = wanted(e)
	}
	for _, one := range all {
		if at, known := told[one.Key]; on[one.Event] && (!known || at.Before(one.From)) {
			tell = append(tell, one)
		}
	}
	return all, tell, nil
}

// mark writes down what was told, and forgets what has long been over. It says
// no when somebody else told it in the meantime.
func (n *Notify) mark(ctx context.Context, personID, way string, keys []string, told map[string]time.Time, all []work.Notice) (bool, error) {
	ok := true
	err := n.work.Store.Step(ctx, func(tx store.Tx) error {
		ok = true
		since, err := tx.Told(personID, way)
		if err != nil {
			return err
		}
		for _, key := range keys {
			if now, known := since[key]; known && !now.Equal(told[key]) {
				ok = false
				return nil
			}
		}
		now := n.work.Now()
		current := map[string]bool{begun: true}
		for _, one := range all {
			current[one.Key] = true
		}
		for key, at := range since {
			if !current[key] && at.Before(now.Add(-rememberedFor)) {
				if err := tx.Untell(personID, way, key); err != nil {
					return err
				}
			}
		}
		for _, key := range append(keys, begun) {
			if err := tx.Tell(personID, way, key, now); err != nil {
				return err
			}
		}
		return nil
	})
	return ok && err == nil, err
}

func keysOf(list []work.Notice) []string {
	var keys []string
	for _, one := range list {
		keys = append(keys, one.Key)
	}
	return keys
}

// Take gives one computer what is to pop up on it now.
func (n *Notify) Take(ctx context.Context, who access.Asker, front bool) (contracts.NoticesTaken, error) {
	var taken contracts.NoticesTaken
	me := who.Person.Id
	view := n.View(who.Person)
	told, err := n.work.Store.Told(me, desktop)
	if err != nil {
		return taken, err
	}
	_, known := told[begun]
	// What is seen in the app or was there before the first time does not pop up,
	// whatever is switched on. Neither does what comes while an event is off.
	all, unseen, err := n.fresh(who, view, told, func(contracts.NotificationEvent) bool { return true })
	if err != nil {
		return taken, err
	}
	if front || !known {
		if known && len(unseen) == 0 {
			return taken, nil
		}
		_, err := n.mark(ctx, me, desktop, keysOf(unseen), told, all)
		return taken, err
	}
	if len(unseen) == 0 {
		return taken, nil
	}
	zone, err := n.work.Zone()
	if err != nil {
		return taken, err
	}
	if end := quietUntil(view.Quiet, n.work.Now().In(zone)); !end.IsZero() {
		taken.AgainAt = &end
		return taken, nil
	}
	ok, err := n.mark(ctx, me, desktop, keysOf(unseen), told, all)
	if err != nil || !ok {
		return taken, err
	}
	on := map[contracts.NotificationKey]bool{}
	for _, e := range view.Events {
		on[e.Key] = e.Desktop
	}
	var show []work.Notice
	for _, one := range unseen {
		if on[one.Event] {
			show = append(show, one)
		}
	}
	switch len(show) {
	case 0:
	case 1:
		taken.Notice = &show[0].Notice
	default:
		var titles []string
		for _, one := range show[:min(3, len(show))] {
			titles = append(titles, one.Text)
		}
		text := strings.Join(titles, "\n")
		if more := len(show) - len(titles); more > 0 {
			text += fmt.Sprintf("\nAnd %d more.", more)
		}
		taken.Notice = &contracts.Notice{Title: fmt.Sprintf("%d things are new", len(show)), Text: text, Path: "/inbox"}
	}
	return taken, nil
}

// Run sends the emails that are due, until the context ends.
func (n *Notify) Run(ctx context.Context) {
	if n.Send == nil {
		return
	}
	wait := time.Duration(0)
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = lookEvery
		if n.work.Stopped() != nil {
			continue
		}
		if err := n.Emails(ctx); err != nil && ctx.Err() == nil {
			log.Printf("could not send the emails that are due: %v", err)
			wait = laterAfter
		}
	}
}

// Emails sends what is due now. It stops when the mail server is away. When it
// only does not take an email for one person, the others still get theirs.
func (n *Notify) Emails(ctx context.Context) error {
	people, err := store.List[contracts.Person](n.work.Store, store.Of{})
	if err != nil {
		return err
	}
	zone, err := n.work.Zone()
	if err != nil {
		return err
	}
	now := n.work.Now().In(zone)
	var later error
	for _, person := range people {
		if person.Status == contracts.PersonStatusInvited {
			if err := n.invite(ctx, person, people, now); err != nil {
				var one *identity.NotTaken
				if !errors.As(err, &one) {
					return err
				}
				later = err
			}
			continue
		}
		view := n.View(person)
		if person.Status != contracts.PersonStatusActive || !view.SendsEmail || view.Email == contracts.EmailWhenOff ||
			!quietUntil(view.Quiet, now).IsZero() {
			continue
		}
		who, err := access.Of(n.work.Store, person, n.work.Defaults().Access)
		if err != nil {
			return err
		}
		if err := n.emailsTo(ctx, who, view, now); err != nil {
			var one *identity.NotTaken
			if !errors.As(err, &one) {
				return err
			}
			later = err
		}
	}
	return later
}

// inviteFor is how long an invitation still goes out, for example after a mail
// server was set up. Later it is sent again by hand.
const inviteFor = 7 * 24 * time.Hour

// invitation is the way of these emails. It is apart from that of the others, so
// that those begin when the person has joined.
const invitation = "invitation"

// invite sends an invitation once, and once more when somebody sends it again.
func (n *Notify) invite(ctx context.Context, person contracts.Person, people []contracts.Person, now time.Time) error {
	by := person.Invitation
	if by == nil || by.DeclinedAt != nil || person.Email == "" || now.Sub(by.At) > inviteFor {
		return nil
	}
	told, err := n.work.Store.Told(person.Id, invitation)
	if err != nil {
		return err
	}
	key := "invite:" + by.At.UTC().Format(time.RFC3339Nano)
	if _, sent := told[key]; sent {
		return nil
	}
	who := "Somebody"
	for _, one := range people {
		if one.Id == by.PersonId {
			who = short(one.Name)
		}
	}
	name, err := n.work.OrganisationName()
	if err != nil {
		return err
	}
	subject := short(who + " invites you to " + name)
	text := subject + " in Asmodeus.\n\nOpen the app, choose “My team already uses Asmodeus” and enter this address of the team server:\n" +
		n.address + "\n\nThen sign in as " + person.Email + ". Nobody asks you for a password.\n"
	return n.once(ctx, person, invitation, []string{key}, told, nil, true, subject, text)
}

func (n *Notify) emailsTo(ctx context.Context, who access.Asker, view contracts.NotificationView, now time.Time) error {
	me := who.Person.Id
	told, err := n.work.Store.Told(me, email)
	if err != nil {
		return err
	}
	today := "day:" + now.Format(time.DateOnly)
	year, week := now.ISOWeek()
	thisWeek := fmt.Sprintf("week:%d-%02d", year, week)
	_, known := told[begun]
	_, hadToday := told[today]
	_, hadWeek := told[thisWeek]
	if !known {
		// The first daily and weekly emails come at their hour, not in between.
		marks := []string{thisWeek}
		if now.Hour() >= digestAt {
			marks = append(marks, today)
		}
		_, err := n.mark(ctx, me, email, marks, told, nil)
		return err
	}

	works, err := n.work.IsWorkDay(now)
	if err != nil {
		return err
	}
	if view.Email == contracts.EmailWhenNow || !hadToday && now.Hour() >= digestAt && works {
		all, tell, err := n.fresh(who, view, told, func(e contracts.NotificationEvent) bool { return e.Email })
		if err != nil {
			return err
		}
		keys := keysOf(tell)
		if view.Email == contracts.EmailWhenDigest {
			keys = append(keys, today)
		}
		if len(keys) > 0 {
			subject, text := n.words(tell)
			if err := n.once(ctx, who.Person, email, keys, told, all, len(tell) > 0, subject, text); err != nil {
				return err
			}
		}
	}

	wanted := false
	for _, e := range view.Events {
		wanted = wanted || e.Key == contracts.NotificationKeyWeekly && e.Email
	}
	if hadWeek || now.Weekday() == time.Monday && now.Hour() < digestAt {
		return nil
	}
	if told, err = n.work.Store.Told(me, email); err != nil {
		return err
	}
	text, err := n.work.Week(who)
	if err != nil {
		return err
	}
	return n.once(ctx, who.Person, email, []string{thisWeek}, told, nil, wanted, "Your week in Asmodeus", text+"\n"+n.link("/"))
}

// once writes down first and sends then, so that nothing goes out twice, also
// when the server ends in between. What did not go out is tried again.
func (n *Notify) once(ctx context.Context, person contracts.Person, way string, keys []string, told map[string]time.Time, all []work.Notice, send bool, subject, text string) error {
	ok, err := n.mark(ctx, person.Id, way, keys, told, all)
	if err != nil || !ok || !send {
		return err
	}
	if person.Status == contracts.PersonStatusActive {
		text += "\n\nWhat reaches you is chosen in Settings, Notifications.\n"
	}
	err = n.Send(person.Email, subject, text)
	if err == nil {
		return nil
	}
	var refused *identity.NotTaken
	if errors.As(err, &refused) && refused.ForGood {
		log.Print("the mail server refused an email for good")
		return nil
	}
	back := n.work.Store.Step(ctx, func(tx store.Tx) error {
		for _, key := range keys {
			at, before := told[key]
			err := error(nil)
			if before {
				err = tx.Tell(person.Id, way, key, at)
			} else {
				err = tx.Untell(person.Id, way, key)
			}
			if err != nil {
				return err
			}
		}
		return nil
	})
	return errors.Join(err, back)
}

// link leads over a page of the server to the app, because programs that read
// emails open only links to the web.
func (n *Notify) link(page string) string {
	return n.address + "/open?" + url.Values{"page": {page}}.Encode()
}

// short keeps a subject on one line that can be read in a list.
func short(text string) string {
	runes := []rune(strings.Join(strings.Fields(text), " "))
	if len(runes) > 120 {
		return string(runes[:119]) + "…"
	}
	return string(runes)
}

// words is plain text with one link.
func (n *Notify) words(list []work.Notice) (subject, text string) {
	switch len(list) {
	case 0:
		return "", ""
	case 1:
		return short(list[0].Title + ": " + list[0].Text), list[0].Text + "\n\n" + n.link(list[0].Path)
	}
	var lines strings.Builder
	for i, one := range list {
		if i == shownAtMost {
			fmt.Fprintf(&lines, "\nAnd %d more.\n", len(list)-i)
			break
		}
		fmt.Fprintf(&lines, "- %s: %s\n", one.Title, strings.Join(strings.Fields(one.Text), " "))
	}
	return fmt.Sprintf("%d things are new in Asmodeus", len(list)), lines.String() + "\n" + n.link("/inbox")
}
