package work

import (
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// endedFor is how long a run stays on the list after its end.
const endedFor = time.Hour

// now is what a runner says about a job while it works. It is only shown, so it
// is not kept anywhere else.
type now struct {
	delivery int
	doing    string
	usage    []contracts.Usage
}

// hear keeps what the runner says that an agent does.
func (s *Service) hear(job contracts.Job, body contracts.RenewJob) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if job.End != nil || job.BrokeOff != nil {
		delete(s.now, job.Id)
		return
	}
	one := s.now[job.Id]
	if one.delivery != body.Delivery {
		one = now{delivery: body.Delivery}
	}
	if body.Doing != nil {
		one.doing = short(cover(*body.Doing), lastSigns)
	}
	if body.Usage != nil {
		one.usage = byModel(*body.Usage)
	}
	s.now[job.Id] = one
}

func (s *Service) heard(job contracts.Job) now {
	s.mu.Lock()
	defer s.mu.Unlock()
	if one := s.now[job.Id]; one.delivery == job.Delivery {
		return one
	}
	return now{}
}

// Runs lists what agents do now and what ended in the last hour. With an item, it
// lists all of the latest stages of that one.
func (s *Service) Runs(who access.Asker, kind contracts.ItemKind, id string) (list contracts.RunList, err error) {
	// A step, so that all of it is read at one moment. Nothing is written.
	st := &step{Tx: onlyReads{s.Store}, Service: s, person: who.Person}
	list.Runs = []contracts.RunRow{}
	org, _, err := organisation(st)
	if err != nil {
		return list, err
	}
	list.AllPaused = org.AgentsPaused
	jobs, err := store.List[contracts.Job](st, store.Of{})
	if err != nil {
		return list, err
	}
	lines, err := store.List[contracts.CostLine](st, store.Of{})
	if err != nil {
		return list, err
	}
	var hour []contracts.CostLine
	costOf := map[string][]contracts.CostLine{}
	for _, l := range lines {
		costOf[l.JobId] = append(costOf[l.JobId], l)
		if s.Now().Sub(l.Time) < time.Hour {
			hour = append(hour, l)
		}
	}
	at := map[string]int{}
	latest := map[string]contracts.StageRun{}
	for _, job := range jobs {
		row, app, err := st.row(who, job, costOf[job.Id], kind, id, latest)
		if err != nil {
			return list, err
		}
		if row == nil {
			continue
		}
		if row.State == contracts.RunStateWorking {
			at[app]++
			list.Working++
			hour = append(hour, lastHourOf(row.lines, s.Now().Sub(row.Since))...)
		}
		if err := who.See(contracts.ObjectKind(row.ItemKind), row.ItemId); err != nil {
			if access.Refused(err) {
				continue
			}
			return list, err
		}
		list.Runs = append(list.Runs, row.RunRow)
	}
	slices.SortStableFunc(list.Runs, func(a, b contracts.RunRow) int { return b.Since.Compare(a.Since) })
	sum := costs.Sum(hour)
	list.LastHour.PriceNotKnown = sum.NotKnown > 0
	if sum.Usd > 0 || sum.NotKnown == 0 {
		list.LastHour.Usd = &sum.Usd
	}
	return list, st.mostAtWork(&list, org, at)
}

// lastHourOf is the part of the last hour in what a run used since it began. It
// is not known when it used it, so all hours count the same.
func lastHourOf(lines []contracts.CostLine, ran time.Duration) []contracts.CostLine {
	if ran <= time.Hour {
		return lines
	}
	lines = slices.Clone(lines)
	for i, l := range lines {
		if l.Usd != nil {
			usd := *l.Usd * float64(time.Hour) / float64(ran)
			lines[i].Usd = &usd
		}
	}
	return lines
}

// mostAtWork says for each app how many copies may work at once.
func (s *step) mostAtWork(list *contracts.RunList, org contracts.Organisation, at map[string]int) error {
	apps, err := store.List[contracts.App](s, store.Of{})
	if err != nil {
		return err
	}
	for _, app := range apps {
		if app.Archived {
			continue
		}
		strategy, _, err := s.strategyAt(s, app.Strategy)
		if err != nil {
			return err
		}
		most := strategy.CopiesAtOnce
		copies := func(l contracts.Limits) *int { return l.CopiesAtOnce }
		most = lower(lower(most, org.Limits, copies), app.Limits, copies)
		list.Apps = append(list.Apps, struct {
			AppId   string `json:"appId"`
			Most    int    `json:"most"`
			Working int    `json:"working"`
		}{app.Id, most, at[app.Id]})
	}
	return nil
}

type rowWith struct {
	contracts.RunRow
	// lines are what it used so far, before it is written down.
	lines []contracts.CostLine
}

// row is one job with what a list shows, or nil when it is not on the list.
func (s *step) row(who access.Asker, job contracts.Job, lines []contracts.CostLine, kind contracts.ItemKind, id string,
	latest map[string]contracts.StageRun) (*rowWith, string, error) {
	run, err := store.Get[contracts.StageRun](s, job.StageRunId)
	if err != nil || run.Stage == contracts.StageKeyRelease {
		return nil, "", err
	}
	if id == "" {
		if job.End != nil && s.Now().Sub(job.UpdatedAt) > endedFor {
			return nil, "", nil
		}
	} else {
		if run.ItemKind != kind || run.ItemId != id {
			return nil, "", nil
		}
		newest, known := latest[string(run.Stage)]
		if !known {
			runs, err := runsOf(s, kind, id)
			if err != nil {
				return nil, "", err
			}
			newest, _ = latestRun(runs, run.Stage)
			latest[string(run.Stage)] = newest
		}
		if newest.Id != run.Id {
			return nil, "", nil
		}
	}
	return s.rowOf(who, job, run, lines)
}

// rowOf is what is shown about a job, on the list or not.
func (s *step) rowOf(who access.Asker, job contracts.Job, run contracts.StageRun, lines []contracts.CostLine) (*rowWith, string, error) {
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return nil, "", err
	}
	app, err := it.appID(s)
	if err != nil {
		return nil, "", err
	}
	row := &rowWith{RunRow: contracts.RunRow{
		JobId: job.Id, ItemKind: run.ItemKind, ItemId: run.ItemId, AppId: app, Stage: run.Stage, TaskId: job.TaskId, Copy: job.Copy,
		RepositoryId: job.RepositoryId, PersonId: job.PersonId, Computer: job.Computer, Size: job.Size, Since: job.UpdatedAt,
	}}
	if it.idea != nil {
		row.Number, row.Title = string(it.idea.Number), it.idea.Title
	} else {
		row.Number, row.Title = string(it.ticket.Number), it.ticket.Title
	}
	if job.TaskId != nil {
		task, err := store.Get[contracts.Task](s, *job.TaskId)
		if err != nil {
			return nil, "", err
		}
		row.TaskNumber, row.Part = &task.Number, &task.Part
	}
	if err := s.stateOfRun(row, job, run, it); err != nil {
		return nil, "", err
	}
	if err := s.costOfRun(row, job, lines); err != nil {
		return nil, "", err
	}
	if row.MaySteer, err = yes(who.Steer(contracts.ObjectKindJob, job.Id)); err != nil {
		return nil, "", err
	}
	row.MayTakeOver = who.May(contracts.FeatureCode, contracts.LevelOn, false) &&
		contracts.CheckTakeOver(job, run, who.Person.Id) == nil
	row.MayHandOff = row.MaySteer && contracts.CheckHandOff(job, run, who.Person.Id) == nil &&
		(row.State == contracts.RunStateWorking || row.State == contracts.RunStatePaused || row.State == contracts.RunStateInterrupted)
	if contracts.HasAsked(job, who.Person.Id) {
		asked := true
		row.Asked = &asked
	}
	// The files of a person are for them, and for whoever may steer the work.
	if row.ByHand = job.ByHand; row.ByHand != nil && row.ByHand.PersonId != who.Person.Id && !row.MaySteer {
		others := *row.ByHand
		others.Files, others.Note, others.Problem, others.Tests = []contracts.ByHandFile{}, nil, nil, nil
		row.ByHand = &others
	}
	return row, app, nil
}

func yes(err error) (bool, error) {
	if access.Refused(err) {
		return false, nil
	}
	return err == nil, err
}

// stateOfRun is what a list says about a job, and why it does not work.
func (s *step) stateOfRun(row *rowWith, job contracts.Job, run contracts.StageRun, it item) error {
	say := func(state contracts.RunState, because string) error {
		row.State, row.Because = state, optionalText(because)
		return nil
	}
	switch {
	case job.End != nil && *job.End == contracts.JobEndHandedIn:
		return say(contracts.RunStateFinished, "")
	case job.End != nil && *job.End == contracts.JobEndCancelled:
		return say(contracts.RunStateStopped, "It was stopped.")
	case job.End != nil:
		return say(contracts.RunStateStopped, "It broke off too often.")
	case withPerson(job):
		row.Since = job.ByHand.Since
		return say(contracts.RunStateWithPerson, "")
	}
	paused, err := s.jobPaused(job, it)
	if err != nil {
		return err
	}
	if paused {
		return say(contracts.RunStatePaused, s.whyPaused(job, it))
	}
	card, err := s.waitsFor(job, run, it)
	if err != nil {
		return err
	}
	working := job.Computer != nil && job.BrokeOff == nil && job.LeaseUntil != nil && job.LeaseUntil.After(s.Now())
	if card != nil && !(working && card.JobId == nil) {
		row.DecisionId, row.Since = &card.Id, card.CreatedAt
		state := contracts.RunStateWaiting
		if card.Kind == contracts.DecisionKindStuck || card.Kind == contracts.DecisionKindConflict || card.Kind == contracts.DecisionKindBudget {
			state = contracts.RunStateStuck
		}
		return say(state, card.Question)
	}
	switch {
	case job.Computer == nil:
		asks, err := s.asksFirst(it)
		if err != nil {
			return err
		}
		if asks {
			return say(contracts.RunStateWaitingToStart, askFirstText)
		}
		id, err := it.appID(s)
		if err != nil {
			return err
		}
		app, err := store.Get[contracts.App](s, id)
		if err != nil {
			return err
		}
		because, err := s.waitsForBase(app, it)
		if err != nil {
			return err
		}
		return say(contracts.RunStateWaitingToStart, because)
	case working:
		row.Doing = optionalText(s.heard(job).doing)
		// Other changes of the job, such as a message, do not begin it anew.
		history, err := s.History(contracts.ObjectKindJob, job.Id)
		if err != nil {
			return err
		}
		for _, event := range slices.Backward(history) {
			if event.Command == contracts.EventCommandTakeJob {
				row.Since = event.At
				break
			}
		}
		return say(contracts.RunStateWorking, "")
	case job.BrokeOff != nil && *job.BrokeOff == contracts.BreakReasonTooManyRequests:
		return say(contracts.RunStateInterrupted, "The plan takes no more work at the moment. It goes on by itself.")
	case isTrue(job.WaitsForPlan):
		return say(contracts.RunStateInterrupted, "Its plan is used up. It goes on when the plan takes work again.")
	case job.BrokeOff != nil && *job.BrokeOff == contracts.BreakReasonMoved:
		return say(contracts.RunStateInterrupted, "It moves to another model, and goes on by itself.")
	case job.BrokeOff != nil && *job.BrokeOff == contracts.BreakReasonCrashed:
		return say(contracts.RunStateInterrupted, "It broke off, and starts again by itself.")
	}
	return say(contracts.RunStateInterrupted, "It goes on when its computer is back.")
}

// whyPaused is the reason of the nearest flag.
func (s *step) whyPaused(job contracts.Job, it item) string {
	if org, _, err := organisation(s); err == nil && org.AgentsPaused != nil {
		return "All agents are paused."
	}
	if archived, err := s.archived(it); err == nil && archived {
		return "Its app is archived."
	}
	all := []item{it}
	if job.TaskId != nil {
		if task, err := load(s, contracts.ItemKindTask, *job.TaskId); err == nil {
			all = append([]item{task}, all...)
		}
	}
	if it.ticket != nil && it.ticket.IdeaId != nil {
		if idea, err := load(s, contracts.ItemKindIdea, *it.ticket.IdeaId); err == nil {
			all = append(all, idea)
		}
	}
	for _, one := range all {
		if i := slices.IndexFunc(*one.flags(), isPaused); i >= 0 {
			return (*one.flags())[i].Reason
		}
	}
	return ""
}

// waitsFor is the open card that holds a job up: its own, or one about money.
func (s *step) waitsFor(job contracts.Job, run contracts.StageRun, it item) (*contracts.Decision, error) {
	cards, err := decisionsOf(s, run.ItemKind, run.ItemId)
	if err != nil {
		return nil, err
	}
	var money *contracts.Decision
	for i, c := range cards {
		if c.JobId != nil && *c.JobId == job.Id {
			if wait, err := unsettled(s, c); err != nil || wait {
				return &cards[i], err
			}
		}
		if c.Kind == contracts.DecisionKindBudget && isOpen(c) {
			money = &cards[i]
		}
	}
	return money, nil
}

// costOfRun is what a job has used, also in the delivery that still runs.
func (s *step) costOfRun(row *rowWith, job contracts.Job, lines []contracts.CostLine) error {
	if row.State == contracts.RunStateWorking {
		// The prices are those that the computer of this person knows.
		var tools []contracts.ToolHere
		if job.PersonId != nil {
			person, err := store.Get[contracts.Person](s, *job.PersonId)
			if err != nil && !notFound(err) {
				return err
			}
			if person.Tools != nil {
				tools = *person.Tools
			}
		}
		for _, u := range s.heard(job).usage {
			u, _ := costs.Line(u, tools, 0)
			row.lines = append(row.lines, contracts.CostLine{
				Provider: u.Provider, Model: u.Model, Input: u.Input, Output: u.Output, CacheRead: u.CacheRead, CacheWrite: u.CacheWrite,
				Usd: u.Usd, HowKnown: u.HowKnown,
			})
		}
	}
	all := append(slices.Clone(lines), row.lines...)
	sum := costs.Sum(all)
	row.Tokens = sum.Input + sum.Output + sum.CacheRead + sum.CacheWrite
	row.PriceNotKnown = sum.NotKnown > 0
	if len(all) > sum.NotKnown {
		row.Usd = &sum.Usd
	}
	if len(all) > 0 {
		last := all[len(all)-1]
		row.Provider, row.Model = &last.Provider, &last.Model
	}
	return nil
}
