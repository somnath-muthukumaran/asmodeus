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
	st := &step{Tx: onlyReads{r}, Service: s}
	tickets, err := store.List[contracts.Ticket](r, store.Of{})
	if err != nil {
		return nil, err
	}
	tasks, err := store.List[contracts.Task](r, store.Of{})
	if err != nil {
		return nil, err
	}
	atWork, err := working(r, s.Now())
	if err != nil {
		return nil, err
	}
	tasksOf, agents := map[string][]contracts.Task{}, map[string]int{}
	for _, t := range tasks {
		tasksOf[t.TicketId] = append(tasksOf[t.TicketId], t)
	}
	for _, w := range atWork {
		if w.run.ItemKind == contracts.ItemKindTicket {
			agents[w.run.ItemId]++
		}
	}
	for _, ticket := range tickets {
		one := contracts.TicketProgress{TicketId: ticket.Id, Parts: partsOf(tasksOf[ticket.Id]), Working: agents[ticket.Id]}
		if one.Checks, err = st.countChecks(ticket); err != nil {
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

// countChecks says how many checks have their proof. Before work begins, there are
// as many as the ticket has points.
func (s *step) countChecks(ticket contracts.Ticket) (*contracts.CheckCount, error) {
	checks, _, err := s.checksOf(ticket)
	sum := contracts.CheckCount{Total: max(len(checks), len(ticket.Covers.Points))}
	if err != nil || sum.Total == 0 {
		return nil, err
	}
	for _, c := range checks {
		switch {
		case proved(c):
			sum.Passed++
		case c.State == contracts.CheckStateFailing:
			sum.Failed++
		}
	}
	return &sum, nil
}
