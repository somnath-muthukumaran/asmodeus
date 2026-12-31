package work

import (
	"cmp"
	"context"
	"math"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// beginOf is when a period began, in the zone of a time.
func beginOf(period contracts.CostPeriod, now time.Time) time.Time {
	year, month, day := now.Date()
	switch period {
	case contracts.CostPeriodToday:
	case contracts.CostPeriodWeek:
		// Sunday is the last day of a week.
		day -= (int(now.Weekday()) + 6) % 7
	default:
		day = 1
	}
	return time.Date(year, month, day, 0, 0, 0, 0, now.Location())
}

// CostOverview adds up the costs of today, the week and the month, and breaks
// one of them down. All of it comes from the same lines, so the rows are always
// the sum.
func (s *Service) CostOverview(who access.Asker, period contracts.CostPeriod, by contracts.CostRowBy, appID string) (contracts.CostOverview, error) {
	period, by = cmp.Or(period, contracts.CostPeriodMonth), cmp.Or(by, contracts.CostRowByApp)
	found := contracts.CostOverview{Rows: []contracts.CostRow{}}
	if !period.Valid() || !by.Valid() {
		return found, invalid("Ask for today, the week or the month, by app, ticket, person or provider.")
	}
	r := s.Store
	org, _, err := organisation(r)
	if err != nil {
		return found, err
	}
	if org.Limits != nil {
		found.Limit = org.Limits.MonthUSD
	}
	if appID != "" {
		if _, err := store.Get[contracts.App](r, appID); err != nil {
			return found, err
		}
	}
	lines, err := store.List[contracts.CostLine](r, store.Of{})
	if err != nil {
		return found, err
	}
	now := s.Now().In(zoneOf(org))
	found.Day = now.Format(time.DateOnly)
	in := func(period contracts.CostPeriod) []contracts.CostLine {
		begin := beginOf(period, now)
		return slices.DeleteFunc(slices.Clone(lines), func(l contracts.CostLine) bool {
			return l.Time.Before(begin)
		})
	}
	found.Today = costs.Sum(in(contracts.CostPeriodToday))
	found.Week = costs.Sum(in(contracts.CostPeriodWeek))
	found.Month = costs.Sum(in(contracts.CostPeriodMonth))

	lines = slices.DeleteFunc(in(period), func(l contracts.CostLine) bool { return appID != "" && l.AppId != appID })
	found.Sum = costs.Sum(lines)
	tickets, workedOut := map[string]map[string]bool{}, map[string]bool{}
	for _, l := range lines {
		key := costs.KeyOf(l, contracts.CostGroupBy(by), now.Location())
		if tickets[key] == nil {
			tickets[key] = map[string]bool{}
		}
		if l.TicketId != nil {
			tickets[key][*l.TicketId] = true
		}
		if l.HowKnown == contracts.HowKnownWorkedOut || l.HowKnown == contracts.HowKnownEstimated {
			workedOut[key] = true
		}
	}
	for _, group := range costs.Costs(lines, contracts.CostGroupBy(by), now.Location()).Groups {
		row := contracts.CostRow{Key: group.Key, Sum: group.Sum, Tickets: len(tickets[group.Key]), WorkedOut: workedOut[group.Key]}
		if err := s.nameRow(who, by, &row); err != nil {
			return found, err
		}
		found.Rows = append(found.Rows, row)
	}
	// Their limits can be set before they cost anything.
	if by == contracts.CostRowByApp && period == contracts.CostPeriodMonth && appID == "" {
		apps, err := store.List[contracts.App](r, store.Of{})
		if err != nil {
			return found, err
		}
		for _, app := range apps {
			if tickets[app.Id] != nil || app.Archived {
				continue
			}
			row := contracts.CostRow{Key: app.Id, Name: &app.Name, Sum: costs.Sum(nil)}
			if app.Limits != nil {
				row.Limit = app.Limits.MonthUSD
			}
			found.Rows = append(found.Rows, row)
		}
	}
	slices.SortStableFunc(found.Rows, func(a, b contracts.CostRow) int {
		return cmp.Or(cmp.Compare(b.Sum.Usd, a.Sum.Usd), cmp.Compare(b.Sum.CountsAs, a.Sum.CountsAs))
	})
	return found, nil
}

// nameRow says what a row is about. What is gone keeps its costs without a name.
func (s *Service) nameRow(who access.Asker, by contracts.CostRowBy, row *contracts.CostRow) error {
	if row.Key == "" {
		return nil
	}
	var err error
	switch by {
	case contracts.CostRowByApp:
		var app contracts.App
		if app, err = store.Get[contracts.App](s.Store, row.Key); err == nil {
			row.Name = &app.Name
			if app.Limits != nil {
				row.Limit = app.Limits.MonthUSD
			}
		}
	case contracts.CostRowByTicket:
		var ticket contracts.Ticket
		if ticket, err = store.Get[contracts.Ticket](s.Store, row.Key); err == nil && who.May(contracts.FeatureTickets, contracts.LevelView, false) {
			row.Name, row.Number = &ticket.Title, &ticket.Number
		}
	case contracts.CostRowByPerson:
		var person contracts.Person
		if person, err = store.Get[contracts.Person](s.Store, row.Key); err == nil {
			row.Name = &person.Name
		}
	case contracts.CostRowByProvider:
		row.Name = new(s.toolName(row.Key))
	}
	if notFound(err) {
		return nil
	}
	return err
}

// SetMonthLimit sets what an app or the organisation may cost in a month, or
// takes the limit away. The other limits stay.
func (s *Service) SetMonthLimit(ctx context.Context, person contracts.Person, body contracts.MonthLimit) (contracts.MonthLimit, error) {
	if m := body.MonthUSD; m != nil && (*m <= 0 || *m > 1_000_000 || math.Round(*m*100)/100 != *m) {
		return body, invalid("A limit is an amount above 0, in whole cents.")
	}
	set := func(limits *contracts.Limits) *contracts.Limits {
		var now contracts.Limits
		if limits != nil {
			now = *limits
		}
		now.MonthUSD = body.MonthUSD
		return &now
	}
	return body, s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		if body.AppId == nil {
			org, there, err := organisation(st)
			if err != nil {
				return err
			}
			if !there {
				return store.ErrNotFound
			}
			org.Limits = set(org.Limits)
			return st.save(&org)
		}
		app, err := store.Get[contracts.App](st, *body.AppId)
		if err != nil {
			return err
		}
		app.Limits = set(app.Limits)
		return st.save(&app)
	})
}

// costsAskedFor is how long the question stands in the inbox. Then it can be
// asked again.
const costsAskedFor = 7 * 24 * time.Hour

// AskForCosts asks to see the costs, or takes that back. It changes no right.
func (s *Service) AskForCosts(ctx context.Context, who access.Asker, asked bool) (now contracts.CostRequest, err error) {
	if asked && who.May(contracts.FeatureCosts, contracts.LevelView, false) {
		return now, refuse(contracts.ErrorCodeWrongStep, "You can see the costs already.")
	}
	err = s.do(ctx, who.Person, contracts.EventCommandChange, func(st *step) error {
		person, err := store.Get[contracts.Person](st, who.Person.Id)
		if err != nil {
			return err
		}
		waits := person.CostsAskedAt != nil && st.Now().Before(person.CostsAskedAt.Add(costsAskedFor))
		if asked == waits {
			now.At = person.CostsAskedAt
			return nil
		}
		person.CostsAskedAt = nil
		if asked {
			person.CostsAskedAt = new(st.Now().UTC())
		}
		now.At = person.CostsAskedAt
		return st.save(&person)
	})
	return now, err
}

// CostsAsked is the question of a person while it still stands.
func (s *Service) CostsAsked(person contracts.Person) (now contracts.CostRequest) {
	if at := person.CostsAskedAt; at != nil && s.Now().Before(at.Add(costsAskedFor)) {
		now.At = at
	}
	return now
}

// askedForCosts tells those who set the permissions who asks to see the costs.
func (s *Service) askedForCosts(who access.Asker, inbox *contracts.Inbox) error {
	if !who.May(contracts.FeaturePeople, contracts.LevelEdit, false) {
		return nil
	}
	people, err := store.List[contracts.Person](s.Store, store.Of{})
	if err != nil {
		return err
	}
	for _, person := range people {
		at := s.CostsAsked(person).At
		if at == nil || person.Id == who.Person.Id || person.Status != contracts.PersonStatusActive {
			continue
		}
		other, err := access.Of(s.Store, person, s.defaults.Access)
		if err != nil {
			return err
		}
		if other.May(contracts.FeatureCosts, contracts.LevelView, false) {
			continue
		}
		inbox.News = append(inbox.News, contracts.InboxNews{
			Kind: contracts.InboxNewsKindCostsAsked, At: *at, By: &person.Name,
			Item: contracts.InboxItem{Kind: contracts.ObjectKindPerson, Id: person.Id, Title: "Costs", OwnerId: &who.Person.Id},
		})
	}
	return nil
}
