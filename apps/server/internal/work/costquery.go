package work

import (
	"context"
	"maps"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// CostQuery narrows what is added up. Empty fields do not narrow.
type CostQuery struct {
	AppID, IdeaID, TicketID, ReleaseID, JobID string
	// From is included and To is not.
	From, To time.Time
	By       contracts.CostGroupBy
}

// Costs adds up what work has cost, also work that was stopped.
func (s *Service) Costs(q CostQuery) (contracts.Costs, error) {
	var none contracts.Costs
	r := s.Store
	var released []string
	for _, known := range []struct {
		id  string
		get func() error
	}{
		{q.AppID, func() error { _, err := store.Get[contracts.App](r, q.AppID); return err }},
		{q.IdeaID, func() error { _, err := store.Get[contracts.Idea](r, q.IdeaID); return err }},
		{q.TicketID, func() error { _, err := store.Get[contracts.Ticket](r, q.TicketID); return err }},
		{q.JobID, func() error { _, err := store.Get[contracts.Job](r, q.JobID); return err }},
		{q.ReleaseID, func() error {
			release, err := store.Get[contracts.Release](r, q.ReleaseID)
			released = release.TicketIds
			return err
		}},
	} {
		if known.id == "" {
			continue
		}
		if err := known.get(); err != nil {
			return none, err
		}
	}
	lines, err := store.List[contracts.CostLine](r, store.Of{})
	if err != nil {
		return none, err
	}
	org, _, err := organisation(r)
	if err != nil {
		return none, err
	}
	other := func(wanted, have string) bool { return wanted != "" && wanted != have }
	lines = slices.DeleteFunc(lines, func(l contracts.CostLine) bool {
		return other(q.AppID, l.AppId) || other(q.IdeaID, text(l.IdeaId)) || other(q.TicketID, text(l.TicketId)) ||
			other(q.JobID, l.JobId) || q.ReleaseID != "" && !slices.Contains(released, text(l.TicketId)) ||
			!q.From.IsZero() && l.Time.Before(q.From) || !q.To.IsZero() && !l.Time.Before(q.To)
	})
	return costs.Costs(lines, q.By, zoneOf(org)), nil
}

// Spent fills in what ideas and tickets have cost. It follows from the lines and
// is not stored with them.
func (s *Service) Spent(ideas []*contracts.Idea, tickets []*contracts.Ticket) error {
	lines, err := store.List[contracts.CostLine](s.Store, store.Of{})
	if err != nil {
		return err
	}
	byIdea, byTicket := map[string][]contracts.CostLine{}, map[string][]contracts.CostLine{}
	for _, l := range lines {
		byIdea[text(l.IdeaId)] = append(byIdea[text(l.IdeaId)], l)
		byTicket[text(l.TicketId)] = append(byTicket[text(l.TicketId)], l)
	}
	// Without a known amount there is nothing to show, not even 0.
	of := func(lines []contracts.CostLine) (usd *float64, notKnown *bool) {
		sum := costs.Sum(lines)
		if sum.NotKnown > 0 {
			notKnown = new(true)
		}
		if sum.Lines == sum.NotKnown {
			return nil, notKnown
		}
		return &sum.Usd, notKnown
	}
	for _, i := range ideas {
		i.Cost, i.PriceNotKnown = of(byIdea[i.Id])
	}
	for _, t := range tickets {
		t.Spend, t.PriceNotKnown = of(byTicket[t.Id])
	}
	return nil
}

// Estimate says what an idea or a ticket will probably still cost, and what its
// limits leave.
func (s *Service) Estimate(ctx context.Context, person contracts.Person, kind contracts.ItemKind, id string, again bool) (
	estimate contracts.CostEstimate, err error) {
	err = s.do(ctx, person, contracts.EventCommandNextStep, func(st *step) error {
		estimate, err = st.estimate(kind, id, again)
		return err
	})
	return estimate, err
}

// FirstStep says what the first step of a new idea in an app usually costs.
func (s *Service) FirstStep(ctx context.Context, person contracts.Person, appID string) (estimate contracts.CostEstimate, err error) {
	err = s.do(ctx, person, contracts.EventCommandNextStep, func(st *step) error {
		estimate = contracts.CostEstimate{From: contracts.CostEstimateFromApp}
		if _, err := store.Get[contracts.App](st, appID); err != nil {
			return err
		}
		l, err := st.ledger()
		if err != nil {
			return err
		}
		var first contracts.StageKey
		return st.ideaToCome(l, contracts.Idea{AppId: appID}, 0, func(stage contracts.StageKey, size contracts.ModelSize) error {
			if first == "" {
				first = stage
			}
			if stage != first {
				return nil
			}
			e, err := l.expected(appID, stage, size)
			if err != nil {
				return err
			}
			estimate.Range.Low, estimate.Range.High = costs.Add(estimate.Range.Low, e.Low), costs.Add(estimate.Range.High, e.High)
			if e.from == contracts.CostEstimateFromComparison {
				estimate.From = e.from
			}
			if e.noPrice != "" {
				estimate.NoPrice = &[]string{e.noPrice}
			}
			return nil
		})
	})
	return estimate, err
}

func (s *step) estimate(kind contracts.ItemKind, id string, again bool) (contracts.CostEstimate, error) {
	estimate := contracts.CostEstimate{From: contracts.CostEstimateFromApp}
	if kind == contracts.ItemKindTask {
		return estimate, invalid("Ask for an idea or a ticket.")
	}
	it, err := load(s, kind, id)
	if err != nil {
		return estimate, err
	}
	o, err := s.ownerOf(it)
	if err != nil {
		return estimate, err
	}
	l, err := s.ledger()
	if err != nil {
		return estimate, err
	}
	if err := l.reserve(); err != nil {
		return estimate, err
	}

	var low, high []float64
	noPrice := map[string]bool{}
	// less is what the job has cost so far.
	addJob := func(stage contracts.StageKey, size contracts.ModelSize, less float64) error {
		e, err := l.expected(o.app, stage, size)
		if err != nil {
			return err
		}
		low, high = append(low, max(0, costs.Add(e.Low, -less))), append(high, max(0, costs.Add(e.High, -less)))
		if e.from == contracts.CostEstimateFromComparison {
			estimate.From = e.from
		}
		if e.noPrice != "" {
			noPrice[e.noPrice] = true
		}
		return nil
	}
	add := func(stage contracts.StageKey, size contracts.ModelSize) error { return addJob(stage, size, 0) }
	tickets := []contracts.Ticket{}
	if it.ticket != nil {
		tickets = append(tickets, *it.ticket)
	} else {
		if tickets, err = ticketsOf(s, id); err != nil {
			return estimate, err
		}
		if err := s.ideaToCome(l, *it.idea, len(tickets), add); err != nil {
			return estimate, err
		}
	}
	for _, t := range tickets {
		if over(t) {
			continue
		}
		w, err := s.ticketWork(t.Id)
		if err != nil {
			return estimate, err
		}
		for _, run := range w.runs {
			for _, job := range l.byRun[run.Id] {
				if job.End != nil {
					continue
				}
				if err := addJob(run.Stage, job.Size, l.spentBy[job.Id]); err != nil {
					return estimate, err
				}
			}
		}
		if again && it.ticket != nil {
			// As if it went back to the build now.
			w.runs = slices.DeleteFunc(slices.Clone(w.runs), func(r contracts.StageRun) bool {
				return slices.Contains(downstream[contracts.StageKeyBuild], r.Stage) || r.Stage == contracts.StageKeyTests
			})
		}
		toCome, err := s.toCome(w, ticketStages)
		if err != nil {
			return estimate, err
		}
		for _, next := range toCome {
			if err := add(next.stage, next.size); err != nil {
				return estimate, err
			}
		}
	}
	if len(noPrice) > 0 {
		names := slices.Sorted(maps.Keys(noPrice))
		estimate.NoPrice = &names
	}
	estimate.Range = contracts.PriceRange{Low: costs.Add(low...), High: costs.Add(high...)}

	mine := limit{holds: func(x owner) bool {
		if it.ticket != nil {
			return x.ticket == id
		}
		return x.idea == id
	}}
	estimate.Spent, estimate.Reserved = l.spent(mine), l.held(mine, "")
	limits, err := l.limitsOf(o)
	if err != nil {
		return estimate, err
	}
	for _, m := range limits {
		rest := max(0, costs.Add(m.max, -l.spent(m), -l.held(m, "")))
		if estimate.Left != nil && *estimate.Left <= rest {
			continue
		}
		estimate.Left = &rest
		if rest == 0 {
			estimate.Reached = &m.kind
		}
	}
	return estimate, nil
}

// ticketStages are all stages of a ticket.
var ticketStages = append(slices.Clone(ticketOrder), contracts.StageKeyRelease)

// ideaToCome adds the stages of an idea that are still to do, and before the
// split the tickets that will probably come out of it.
func (s *step) ideaToCome(l *ledger, idea contracts.Idea, tickets int,
	add func(contracts.StageKey, contracts.ModelSize) error) error {
	sizes, err := s.sizesOf(idea.AppId, idea.Agents)
	if err != nil {
		return err
	}
	it := item{kind: contracts.ItemKindIdea, idea: &idea}
	runs, err := runsOf(s, it.kind, idea.Id)
	if err != nil {
		return err
	}
	_, strategy, err := s.strategyFor(it, runs, contracts.StageKeySlicing)
	if err != nil {
		return err
	}
	for _, stage := range ideaOrder {
		if run, ran := latestRun(runs, stage); ran && finishedRun(run) ||
			!ideaStageOn(idea, strategy, stage) || idea.Until != nil && slices.Contains(beyond[*idea.Until], stage) {
			continue
		}
		_, size := s.agents.Work(agents.Job{Stage: stage, Sizes: sizes})
		if err := add(stage, size); err != nil {
			return err
		}
	}
	if tickets > 0 || idea.Until != nil {
		return nil
	}
	for range costs.TicketsPerIdea() {
		for _, stage := range ticketStages {
			jobs := 1
			if stage == contracts.StageKeyReview {
				jobs = strategy.Reviewers.Normal
			}
			// The stages that the strategy leaves out.
			if stage == contracts.StageKeyTesting && strategy.Walk != contracts.WalkScopeEvery ||
				stage == contracts.StageKeyTests && strategy.Tests == contracts.TestScopeNone ||
				stage == contracts.StageKeyPlan && strategy.Stages.Plan == contracts.StageDepthOff ||
				stage == contracts.StageKeyRelease && strategy.Lands != contracts.LandsMain {
				continue
			}
			_, size := s.agents.Work(agents.Job{Stage: stage, Sizes: sizes})
			for range jobs {
				if err := add(stage, size); err != nil {
					return err
				}
			}
		}
	}
	return nil
}
