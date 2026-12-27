package work

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// weight is which state of its tasks a part shows: what needs a person first.
var weight = []contracts.TaskState{
	contracts.TaskStateStuck, contracts.TaskStateWorking, contracts.TaskStateWaiting, contracts.TaskStateNotStarted,
	contracts.TaskStateStopped, contracts.TaskStateDone,
}

// Progress says how far the tickets are, for those that have something to say.
func (s *Service) Progress() ([]contracts.TicketProgress, error) {
	r, list := s.Store, []contracts.TicketProgress{}
	tickets, err := store.List[contracts.Ticket](r, store.Of{})
	if err != nil {
		return nil, err
	}
	tasks, err := store.List[contracts.Task](r, store.Of{})
	if err != nil {
		return nil, err
	}
	runs, err := store.List[contracts.StageRun](r, store.Of{})
	if err != nil {
		return nil, err
	}
	atWork, err := working(r, s.Now())
	if err != nil {
		return nil, err
	}
	tasksOf, tests, agents := map[string][]contracts.Task{}, map[string][]contracts.StageRun{}, map[string]int{}
	for _, t := range tasks {
		tasksOf[t.TicketId] = append(tasksOf[t.TicketId], t)
	}
	for _, run := range runs {
		if run.ItemKind == contracts.ItemKindTicket && run.Stage == contracts.StageKeyTesting {
			tests[run.ItemId] = append(tests[run.ItemId], run)
		}
	}
	for _, w := range atWork {
		if w.run.ItemKind == contracts.ItemKindTicket {
			agents[w.run.ItemId]++
		}
	}
	for _, ticket := range tickets {
		one := contracts.TicketProgress{TicketId: ticket.Id, Parts: partsOf(tasksOf[ticket.Id]), Working: agents[ticket.Id]}
		if one.Checks, err = s.checksOf(ticket, tests[ticket.Id]); err != nil {
			return nil, err
		}
		if len(one.Parts) > 0 || one.Checks != nil || one.Working > 0 {
			list = append(list, one)
		}
	}
	return list, nil
}

func partsOf(tasks []contracts.Task) []contracts.PartOfTicket {
	parts := []contracts.PartOfTicket{}
	for _, task := range tasks {
		i := slices.IndexFunc(parts, func(p contracts.PartOfTicket) bool { return p.Part == task.Part })
		if i < 0 {
			i = len(parts)
			parts = append(parts, contracts.PartOfTicket{Part: task.Part, State: task.State})
		}
		p := &parts[i]
		p.Tasks++
		if task.State == contracts.TaskStateDone {
			p.Done++
		}
		if slices.Index(weight, task.State) < slices.Index(weight, p.State) {
			p.State = task.State
		}
	}
	return parts
}

// checksOf counts the checks of the last test of a ticket. Before it, there are
// as many as the ticket has points.
func (s *Service) checksOf(ticket contracts.Ticket, tests []contracts.StageRun) (*contracts.CheckCount, error) {
	sum := &contracts.CheckCount{Total: len(ticket.Covers.Points)}
	if run, ok := latestRun(tests, contracts.StageKeyTesting); ok {
		jobs, err := jobsOf(s.Store, run.Id)
		if err != nil {
			return nil, err
		}
		reports, err := reportsOf(s.Store, jobs)
		if err != nil {
			return nil, err
		}
		seen := map[string]contracts.CheckOutcome{}
		for _, r := range reports {
			for _, c := range r.Checks {
				// One that failed for somebody has not passed.
				if seen[c.Check] != contracts.CheckOutcomeFailed {
					seen[c.Check] = c.Outcome
				}
			}
		}
		for _, outcome := range seen {
			switch outcome {
			case contracts.CheckOutcomePassed:
				sum.Passed++
			case contracts.CheckOutcomeFailed:
				sum.Failed++
			}
		}
		sum.Total = max(sum.Total, len(seen))
	}
	if sum.Total == 0 {
		return nil, nil
	}
	return sum, nil
}
