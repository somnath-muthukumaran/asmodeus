package work

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// byModel joins what was named twice for the same model.
func byModel(usage []contracts.Usage) []contracts.Usage {
	sum := func(a, b *int64) *int64 {
		if a == nil {
			return b
		}
		if b == nil {
			return a
		}
		total := *a + *b
		return &total
	}
	var all []contracts.Usage
	for _, u := range usage {
		i := slices.IndexFunc(all, func(x contracts.Usage) bool { return x.Provider == u.Provider && x.Model == u.Model })
		if i < 0 {
			all = append(all, u)
			continue
		}
		x := &all[i]
		x.Input, x.Output = x.Input+u.Input, x.Output+u.Output
		x.CacheRead, x.CacheWrite = sum(x.CacheRead, u.CacheRead), sum(x.CacheWrite, u.CacheWrite)
		x.CoveredByPlan = x.CoveredByPlan && u.CoveredByPlan
		if u.Windows != nil {
			x.Windows = u.Windows
		}
		// A part without an amount makes the amount of the whole unknown.
		if x.Usd == nil || u.Usd == nil {
			x.Usd, x.HowKnown = nil, contracts.HowKnownNotKnown
			continue
		}
		total := costs.Add(*x.Usd, *u.Usd)
		x.Usd = &total
	}
	return all
}

// spend writes the cost lines of a delivery, in the step that takes its result
// or says that it broke off. What was written before is not written twice, and a
// result corrects what was said when its delivery seemed to have broken off.
func (s *step) spend(job contracts.Job, delivery int, usage []contracts.Usage, stopped bool) error {
	if len(usage) == 0 {
		return nil
	}
	l, err := s.ledger()
	if err != nil {
		return err
	}
	run, err := l.run(job.StageRunId)
	if err != nil {
		return err
	}
	o, err := l.ownerOfRun(run)
	if err != nil {
		return err
	}
	usage = byModel(usage)
	unknown := 0
	for _, u := range usage {
		if _, countsAs := costs.Line(u, l.tools(), -1); countsAs < 0 {
			unknown++
		}
	}
	for _, u := range usage {
		// An amount that is not known counts as much as such a job may cost.
		careful := l.expectedWith(o.app, run.Stage, job.Size, l.named(u.Provider, u.Model)).High
		u, countsAs := costs.Line(u, l.tools(), careful/float64(max(unknown, 1)))
		line := contracts.CostLine{JobId: job.Id, Delivery: delivery}
		i := slices.IndexFunc(l.lines, func(x contracts.CostLine) bool {
			return x.JobId == job.Id && x.Delivery == delivery && x.Provider == u.Provider && x.Model == u.Model
		})
		if i >= 0 {
			if stopped || !l.lines[i].Stopped {
				continue
			}
			line = l.lines[i]
		}
		line.Provider, line.Model, line.Size, line.CoveredByPlan, line.Windows = u.Provider, u.Model, u.Size, u.CoveredByPlan, u.Windows
		line.Input, line.Output, line.CacheRead, line.CacheWrite = u.Input, u.Output, u.CacheRead, u.CacheWrite
		line.HowKnown, line.Usd, line.CountsAs = u.HowKnown, u.Usd, &countsAs
		line.Stage, line.AppId, line.PersonId, line.Time, line.Stopped = &run.Stage, o.app, s.person.Id, s.Now().UTC(), stopped
		line.IdeaId, line.TicketId = optionalText(o.idea), optionalText(o.ticket)
		if err := s.save(&line); err != nil {
			return err
		}
	}
	return s.engine().warn(o.app)
}

func optionalText(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// alertAt is the share of a month that warns when nothing else is set.
const alertAt = 0.8

// warn says once a month that most of a monthly budget is used. It stops nothing.
func (s *step) warn(appID string) error {
	l, err := s.ledger()
	if err != nil {
		return err
	}
	limits, err := l.limitsOf(owner{app: appID})
	if err != nil {
		return err
	}
	for _, m := range limits {
		var object any
		var own *contracts.Limits
		if m.kind == contracts.LimitKindOrganisationMonth {
			object, own = &l.org, l.org.Limits
		} else {
			app, err := store.Get[contracts.App](s, appID)
			if err != nil {
				return err
			}
			object, own = &app, app.Limits
		}
		share := alertAt
		if own.AlertAt != nil {
			share = *own.AlertAt
		}
		if l.spent(m) < share*m.max {
			continue
		}
		key := "alert/" + m.scope
		told, err := s.Report(key, 0)
		if err != nil || told != nil {
			if err != nil {
				return err
			}
			continue
		}
		if err := s.KeepReport(key, 0, []byte("{}")); err != nil {
			return err
		}
		// Events are seen by everybody, so the note names no amount.
		if err := s.change(store.Change{Object: object, Note: "Most of the monthly budget is used."}); err != nil {
			return err
		}
	}
	return nil
}
