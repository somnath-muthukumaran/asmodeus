package work

import (
	"slices"
	"time"
	// Months and days are those of the organisation, on any computer.
	_ "time/tzdata"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// organisation is the one of this server, if there is one yet.
func organisation(r store.Reader) (contracts.Organisation, bool, error) {
	all, err := store.List[contracts.Organisation](r, store.Of{})
	if err != nil || len(all) == 0 {
		return contracts.Organisation{}, false, err
	}
	return all[0], true, nil
}

// zoneOf is the time zone of the organisation, or UTC when it names none.
func zoneOf(o contracts.Organisation) *time.Location {
	zone, err := time.LoadLocation(o.TimeZone)
	if err != nil {
		return time.UTC
	}
	return zone
}

// owner is who an amount belongs to. idea and ticket may be empty.
type owner struct{ app, idea, ticket string }

func lineOwner(l contracts.CostLine) owner { return owner{l.AppId, text(l.IdeaId), text(l.TicketId)} }

func (s *step) ownerOf(it item) (owner, error) {
	switch {
	case it.idea != nil:
		return owner{app: it.idea.AppId, idea: it.idea.Id}, nil
	case it.ticket != nil:
		return owner{it.ticket.AppId, text(it.ticket.IdeaId), it.ticket.Id}, nil
	}
	ticket, err := load(s, contracts.ItemKindTicket, it.task.TicketId)
	if err != nil {
		return owner{}, err
	}
	return s.ownerOf(ticket)
}

// reservation is money that is set aside and not yet spent.
type reservation struct {
	owner
	jobID string
	usd   float64
}

// ledger is what was spent and what is set aside. It is worked out from the
// lines and the jobs each time, so there is nothing that could disagree.
type ledger struct {
	s       *step
	lines   []contracts.CostLine
	jobs    []contracts.Job
	runs    map[string]contracts.StageRun
	owners  map[string]owner
	byRun   map[string][]contracts.Job
	spentBy map[string]float64
	history map[historyKey][]float64

	org    contracts.Organisation
	hasOrg bool
	zone   *time.Location
	month  string

	reserved []reservation
	// started are the tickets whose checks are set aside.
	started map[string]bool
}

type historyKey struct {
	app   string
	stage contracts.StageKey
	size  contracts.ModelSize
}

func (s *step) ledger() (*ledger, error) {
	l := &ledger{
		s: s, runs: map[string]contracts.StageRun{}, owners: map[string]owner{}, byRun: map[string][]contracts.Job{},
		spentBy: map[string]float64{}, history: map[historyKey][]float64{}, started: map[string]bool{},
	}
	var err error
	if l.org, l.hasOrg, err = organisation(s); err != nil {
		return nil, err
	}
	l.zone = zoneOf(l.org)
	l.month = costs.Month(s.Now(), l.zone)
	if l.lines, err = store.List[contracts.CostLine](s, store.Of{}); err != nil {
		return nil, err
	}
	if l.jobs, err = store.List[contracts.Job](s, store.Of{}); err != nil {
		return nil, err
	}
	// The history holds the jobs whose whole cost is known.
	known, unknown := map[string]float64{}, map[string]bool{}
	apps := map[string]string{}
	for _, line := range l.lines {
		apps[line.JobId] = line.AppId
		if line.CountsAs != nil {
			l.spentBy[line.JobId] = costs.Add(l.spentBy[line.JobId], *line.CountsAs)
		}
		if line.Usd == nil {
			unknown[line.JobId] = true
			continue
		}
		known[line.JobId] = costs.Add(known[line.JobId], *line.Usd)
	}
	for _, job := range l.jobs {
		l.byRun[job.StageRunId] = append(l.byRun[job.StageRunId], job)
		usd, ok := known[job.Id]
		if !ok || unknown[job.Id] || job.End == nil || *job.End != contracts.JobEndHandedIn {
			continue
		}
		run, err := l.run(job.StageRunId)
		if err != nil {
			return nil, err
		}
		key := historyKey{apps[job.Id], run.Stage, job.Size}
		l.history[key] = append(l.history[key], usd)
	}
	return l, nil
}

func (l *ledger) run(id string) (contracts.StageRun, error) {
	if run, ok := l.runs[id]; ok {
		return run, nil
	}
	run, err := store.Get[contracts.StageRun](l.s, id)
	l.runs[id] = run
	return run, err
}

func (l *ledger) ownerOfRun(run contracts.StageRun) (owner, error) {
	if o, ok := l.owners[run.Id]; ok {
		return o, nil
	}
	it, err := load(l.s, run.ItemKind, run.ItemId)
	if err != nil {
		return owner{}, err
	}
	o, err := l.s.ownerOf(it)
	l.owners[run.Id] = o
	return o, err
}

func (l *ledger) expected(app string, stage contracts.StageKey, size contracts.ModelSize) (contracts.PriceRange, contracts.CostEstimateFrom) {
	return costs.Range(l.history[historyKey{app, stage, size}], stage, size)
}

// rest is what a job is still expected to cost.
func (l *ledger) rest(job contracts.Job) (float64, owner, contracts.StageRun, error) {
	run, err := l.run(job.StageRunId)
	if err != nil {
		return 0, owner{}, run, err
	}
	o, err := l.ownerOfRun(run)
	if err != nil {
		return 0, o, run, err
	}
	expected, _ := l.expected(o.app, run.Stage, job.Size)
	return max(0, costs.Add(expected.High, -l.spentBy[job.Id])), o, run, nil
}

// checkStages are what has to follow a build.
var checkStages = []contracts.StageKey{
	contracts.StageKeyTests, contracts.StageKeyReview, contracts.StageKeyTesting, contracts.StageKeyRelease,
}

// remaining is one job that a stage of an item still needs.
type remaining struct {
	stage contracts.StageKey
	size  contracts.ModelSize
}

// toCome lists the jobs of the stages of a ticket that have not begun, or that
// begin again.
func (s *step) toCome(w ticketWork, stages []contracts.StageKey) []remaining {
	var all []remaining
	for _, stage := range stages {
		run, ran := latestRun(w.runs, stage)
		if ran && !run.SentBack || !w.stageOn(stage) {
			continue
		}
		jobs := 1
		switch stage {
		case contracts.StageKeyReview:
			jobs = w.rules.Reviewers
		case contracts.StageKeyTests, contracts.StageKeyBuild, contracts.StageKeyRelease:
			jobs = max(1, len(w.ticket.Repositories))
		}
		_, size := s.agents.Work(agents.Job{Stage: stage, Ticket: w.ticket})
		for range jobs {
			all = append(all, remaining{stage, size})
		}
	}
	return all
}

// setAside reserves what the checks of a started ticket still cost.
func (l *ledger) setAside(ticketID string) error {
	if l.started[ticketID] {
		return nil
	}
	l.started[ticketID] = true
	w, err := l.s.ticketWork(ticketID)
	if err != nil || over(*w.ticket) {
		return err
	}
	o, err := l.s.ownerOf(w.item)
	if err != nil {
		return err
	}
	for _, run := range w.runs {
		if !slices.Contains(checkStages, run.Stage) {
			continue
		}
		for _, job := range l.byRun[run.Id] {
			// The ones that were given out are reserved as running work.
			if job.End != nil || job.Delivery > 0 {
				continue
			}
			usd, _, _, err := l.rest(job)
			if err != nil {
				return err
			}
			l.reserved = append(l.reserved, reservation{o, job.Id, usd})
		}
	}
	for _, next := range l.s.toCome(w, checkStages) {
		expected, _ := l.expected(o.app, next.stage, next.size)
		l.reserved = append(l.reserved, reservation{owner: o, usd: expected.High})
	}
	return nil
}

// reserve finds all that is set aside: for the jobs that were given out and for
// the checks of the started tickets.
func (l *ledger) reserve() error {
	var tickets []string
	for _, job := range l.jobs {
		if job.Delivery == 0 {
			continue
		}
		run, err := l.run(job.StageRunId)
		if err != nil {
			return err
		}
		if run.ItemKind == contracts.ItemKindTicket {
			tickets = append(tickets, run.ItemId)
		}
		if job.End != nil {
			continue
		}
		usd, o, _, err := l.rest(job)
		if err != nil {
			return err
		}
		l.reserved = append(l.reserved, reservation{o, job.Id, usd})
	}
	for _, id := range tickets {
		if err := l.setAside(id); err != nil {
			return err
		}
	}
	return nil
}

// limit is one amount that work has to fit in.
type limit struct {
	kind contracts.LimitKind
	// scope names what the limit is for, and the month when it is one.
	scope string
	id    string
	max   float64
	month bool
	holds func(owner) bool
}

// limitsOf lists the limits that apply to work of an owner, the closest first.
func (l *ledger) limitsOf(o owner) ([]limit, error) {
	app, err := store.Get[contracts.App](l.s, o.app)
	if err != nil {
		return nil, err
	}
	own := contracts.Limits{}
	if app.Limits != nil {
		own = *app.Limits
	}
	var all []limit
	if o.ticket != "" {
		w, err := l.s.ticketWork(o.ticket)
		if err != nil {
			return nil, err
		}
		most := w.ticket.Limit
		if most == nil {
			most = own.TicketUSD
		}
		if most == nil && w.strategy.TicketBudgetUSD > 0 {
			most = &w.strategy.TicketBudgetUSD
		}
		if most != nil {
			all = append(all, limit{contracts.LimitKindTicket, "ticket/" + o.ticket, o.ticket, *most, false,
				func(x owner) bool { return x.ticket == o.ticket }})
		}
	}
	if o.idea != "" {
		idea, err := store.Get[contracts.Idea](l.s, o.idea)
		if err != nil {
			return nil, err
		}
		most := idea.Limit
		if most == nil {
			most = own.IdeaUSD
		}
		if most != nil {
			all = append(all, limit{contracts.LimitKindIdea, "idea/" + o.idea, o.idea, *most, false,
				func(x owner) bool { return x.idea == o.idea }})
		}
	}
	if own.MonthUSD != nil {
		all = append(all, limit{contracts.LimitKindAppMonth, "app/" + o.app + "/" + l.month, o.app, *own.MonthUSD, true,
			func(x owner) bool { return x.app == o.app }})
	}
	if l.hasOrg && l.org.Limits != nil && l.org.Limits.MonthUSD != nil {
		all = append(all, limit{contracts.LimitKindOrganisationMonth, "organisation/" + l.org.Id + "/" + l.month, l.org.Id,
			*l.org.Limits.MonthUSD, true, func(owner) bool { return true }})
	}
	for i, m := range all {
		if !m.month {
			continue
		}
		more, _, err := l.s.allowed(m.scope)
		if err != nil {
			return nil, err
		}
		all[i].max = max(m.max, more)
	}
	return all, nil
}

func (l *ledger) spent(m limit) float64 {
	var amounts []float64
	for _, line := range l.lines {
		if line.CountsAs != nil && m.holds(lineOwner(line)) && (!m.month || costs.Month(line.Time, l.zone) == l.month) {
			amounts = append(amounts, *line.CountsAs)
		}
	}
	return costs.Add(amounts...)
}

// held is what is set aside within a limit, without one job.
func (l *ledger) held(m limit, without string) float64 {
	var amounts []float64
	for _, r := range l.reserved {
		if m.holds(r.owner) && (without == "" || r.jobID != without) {
			amounts = append(amounts, r.usd)
		}
	}
	return costs.Add(amounts...)
}

// shortfall is a limit that a job does not fit in.
type shortfall struct {
	limit
	spent, needed float64
}

// fits finds the first limit that a job does not fit in. The checks of a started
// ticket were set aside before, so they go on until the money is really spent.
func (l *ledger) fits(job contracts.Job) (*shortfall, contracts.StageRun, error) {
	usd, o, run, err := l.rest(job)
	if err != nil {
		return nil, run, err
	}
	limits, err := l.limitsOf(o)
	if err != nil || len(limits) == 0 {
		return nil, run, err
	}
	check := o.ticket != "" && l.started[o.ticket] && slices.Contains(checkStages, run.Stage)
	// The checks of this ticket have to fit too, before it is built. They are not
	// set aside for good while it has not started.
	if o.ticket != "" && !l.started[o.ticket] {
		before := len(l.reserved)
		defer func() {
			l.reserved = l.reserved[:before]
			delete(l.started, o.ticket)
		}()
		if err := l.setAside(o.ticket); err != nil {
			return nil, run, err
		}
	}
	for _, m := range limits {
		spent := l.spent(m)
		if check && spent < m.max {
			continue
		}
		needed := costs.Add(usd, l.held(m, job.Id))
		if check || costs.Add(spent, needed) > m.max {
			return &shortfall{m, spent, needed}, run, nil
		}
	}
	return nil, run, nil
}
