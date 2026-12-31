package work

import (
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// UsagePanel says what the tools of a person used today, what is left of their
// plans, and what the month of an app has cost. Without an app it is the month
// of all of them.
func (s *Service) UsagePanel(person contracts.Person, appID string) (contracts.UsagePanel, error) {
	panel := contracts.UsagePanel{WarnAt: alertAt, Tools: []contracts.UsageOfTool{}, Agents: []contracts.StageKey{}}
	r, now := s.Store, s.Now()
	org, _, err := organisation(r)
	if err != nil {
		return panel, err
	}
	rules := rulesOf(org)
	panel.WarnAt = rules.WarnAt
	limits := org.Limits
	if appID != "" {
		app, err := store.Get[contracts.App](r, appID)
		if err != nil {
			return panel, err
		}
		limits = app.Limits
	}
	lines, err := store.List[contracts.CostLine](r, store.Of{})
	if err != nil {
		return panel, err
	}
	jobs, err := working(r, now)
	if err != nil {
		return panel, err
	}
	for _, w := range jobs {
		if w.taker == person.Id {
			panel.Agents = append(panel.Agents, w.run.Stage)
		}
	}
	zone := zoneOf(org)
	day := func(t time.Time) string { return t.In(zone).Format(time.DateOnly) }

	var month, today []contracts.CostLine
	for _, l := range lines {
		if (appID == "" || l.AppId == appID) && costs.Month(l.Time, zone) == costs.Month(now, zone) {
			month = append(month, l)
		}
		if l.PersonId == person.Id && day(l.Time) == day(now) {
			today = append(today, l)
		}
	}
	panel.Today, panel.Month.Sum = costs.Sum(today), costs.Sum(month)
	if limits != nil && limits.MonthUSD != nil {
		panel.Month.Limit = limits.MonthUSD
		panel.Month.Over = panel.Month.Sum.CountsAs >= *limits.MonthUSD
	}

	for _, provider := range s.defaults.Providers.Providers {
		tool := contracts.UsageOfTool{Provider: provider.Key, Windows: []contracts.PlanWindow{}}
		if person.Tools != nil {
			i := slices.IndexFunc(*person.Tools, func(t contracts.ToolHere) bool { return t.Tool == provider.Key })
			ready := i >= 0 && (*person.Tools)[i].Ready
			usedUp := ready && usedUpNow((*person.Tools)[i], now)
			tool.Ready, tool.UsedUp = &ready, &usedUp
		}
		tool.Today = costs.Sum(slices.DeleteFunc(slices.Clone(today), func(l contracts.CostLine) bool { return l.Provider != provider.Key }))
		var latest *contracts.CostLine
		for i, l := range lines {
			if l.PersonId == person.Id && l.Provider == provider.Key && l.Windows != nil && len(*l.Windows) > 0 &&
				(latest == nil || !l.Time.Before(latest.Time)) {
				latest = &lines[i]
			}
		}
		if latest != nil {
			// What is said of a period that is over says nothing of the new one.
			tool.Windows = slices.DeleteFunc(slices.Clone(*latest.Windows), func(w contracts.PlanWindow) bool {
				return w.ResetsAt != nil && !w.ResetsAt.After(now)
			})
			tool.SeenAt = &latest.Time
		}
		tool.Next = nextTool(rules, person, provider.Key, now)
		panel.Tools = append(panel.Tools, tool)
	}
	return panel, nil
}
