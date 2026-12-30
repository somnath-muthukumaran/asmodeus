package work

import (
	"slices"
	"strconv"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// The engine moves work from stage to stage. It looks at the stage runs, jobs,
// cards and tickets and does the next step or nothing, so calling it twice
// changes nothing. Its changes are part of the step that caused them.

var engineActor = contracts.Actor{Kind: contracts.ActorKindEngine}

// engine is the same transaction, with changes made by the engine.
func (s *step) engine() *step {
	e := *s
	e.actor, e.command = engineActor, contracts.EventCommandNextStep
	return &e
}

// advance does everything that follows for an item. A ticket of an idea moves
// its idea and the other tickets too.
func (s *step) advance(kind contracts.ItemKind, id string) error {
	return s.engine().move(kind, id, false)
}

func (s *step) move(kind contracts.ItemKind, id string, starting bool) error {
	it, err := load(s, kind, id)
	if err != nil {
		return err
	}
	switch kind {
	case contracts.ItemKindTask:
		return s.move(contracts.ItemKindTicket, it.task.TicketId, false)
	case contracts.ItemKindTicket:
		if err := s.moveTicketOn(id, starting); err != nil {
			return err
		}
		if it.ticket.IdeaId == nil {
			return nil
		}
		return s.moveIdeaOn(*it.ticket.IdeaId, false)
	}
	return s.moveIdeaOn(id, starting)
}

// closedState says that no work goes on. Work on an archived idea does: it is
// only out of the lists.
func closedState(state string) bool {
	return state == string(contracts.IdeaStateCancelled) || state == string(contracts.IdeaStateDeclined) ||
		state == string(contracts.TicketStateReleased)
}

// stateNow works out the state of an idea or a ticket from its stage runs.
func stateNow(r store.Reader, it item) (string, error) {
	runs, err := runsOf(r, it.kind, it.id())
	if err != nil {
		return "", err
	}
	facts := contracts.ItemFacts{Kind: it.kind, Runs: runs}
	if it.kind == contracts.ItemKindIdea {
		facts.Sent = it.idea.State != contracts.IdeaStateDraft
		if it.idea.Until != nil {
			facts.Until = *it.idea.Until
		}
		tickets, err := ticketsOf(r, it.idea.Id)
		if err != nil {
			return "", err
		}
		for _, t := range tickets {
			facts.Tickets = append(facts.Tickets, t.State)
		}
	} else {
		facts.WaitsForScreens = it.ticket.State == contracts.TicketStateWaitingForScreens
	}
	return contracts.StateOf(facts), nil
}

// skippedStates are the states of the stages that are left out for this item.
func skippedStates(it item, runs []contracts.StageRun) []string {
	states := map[contracts.StageKey]string{
		contracts.StageKeyDiscovery: string(contracts.IdeaStateDiscovery),
		contracts.StageKeyPrd:       string(contracts.IdeaStateRequirements),
		contracts.StageKeyMap:       string(contracts.IdeaStateScreenMap),
		contracts.StageKeyScreens:   string(contracts.IdeaStateScreens),
		contracts.StageKeySlicing:   string(contracts.IdeaStateSplit),
	}
	if it.kind == contracts.ItemKindTicket {
		states = map[contracts.StageKey]string{
			contracts.StageKeyPlan:   string(contracts.TicketStateDevPlan),
			contracts.StageKeyReview: string(contracts.TicketStateInReview),
		}
	}
	var off []string
	for stage, state := range states {
		if run, ok := latestRun(runs, stage); ok && run.State == contracts.StageRunStateSkipped {
			off = append(off, state)
		}
	}
	// An idea that goes only a part of the way never reaches what is after it.
	if it.kind == contracts.ItemKindIdea && it.idea.Until != nil {
		after := map[contracts.IdeaUntil][]contracts.StageKey{
			contracts.IdeaUntilWhat: {contracts.StageKeyMap, contracts.StageKeyScreens, contracts.StageKeySlicing},
			contracts.IdeaUntilLook: {contracts.StageKeySlicing},
		}
		for _, stage := range after[*it.idea.Until] {
			if !slices.Contains(off, states[stage]) {
				off = append(off, states[stage])
			}
		}
	}
	slices.Sort(off)
	return off
}

// settle saves the state of an idea or a ticket that follows from its stage runs.
func (s *step) settle(kind contracts.ItemKind, id string) error {
	it, err := load(s, kind, id)
	// Only a person brings an archived idea back.
	if err != nil || closedState(it.state()) || it.state() == string(contracts.IdeaStateArchived) {
		return err
	}
	runs, err := runsOf(s, kind, id)
	if err != nil {
		return err
	}
	to, err := stateNow(s, it)
	if err != nil || to == it.state() {
		return err
	}
	return s.moveTo(it, to, skippedStates(it, runs))
}

// moveTo saves the item in a state. Some states are only reached over others.
func (s *step) moveTo(it item, to string, off []string) error {
	way, err := wayTo(contracts.StateObject(it.kind), it.state(), to, off)
	if err != nil {
		return err
	}
	for _, state := range way {
		it.setState(state)
		if err := s.change(store.Change{Object: it.object(), Skipped: off}); err != nil {
			return err
		}
	}
	return nil
}

var allStates = map[contracts.StateObject][]string{
	contracts.StateObjectIdea: {
		"new", "discovery", "requirements", "screen_map", "screens", "split", "in_build", "done",
	},
	contracts.StateObjectTicket: {
		"waiting_for_screens", "ready_for_plan", "dev_plan", "in_dev", "in_review", "in_test", "ready_to_release",
	},
}

// wayTo is the shortest list of allowed steps from one state to another.
func wayTo(object contracts.StateObject, from, to string, off []string) ([]string, error) {
	ways := [][]string{{from}}
	seen := map[string]bool{from: true}
	for len(ways) > 0 {
		way := ways[0]
		ways = ways[1:]
		last := way[len(way)-1]
		for _, next := range append(slices.Clone(allStates[object]), to) {
			step := contracts.Step{Object: object, From: last, To: next, Skipped: off}
			if seen[next] && next != to || contracts.CheckStep(step) != nil {
				continue
			}
			if next == to {
				return append(way[1:], next), nil
			}
			seen[next] = true
			ways = append(ways, append(slices.Clone(way), next))
		}
	}
	return nil, contracts.CheckStep(contracts.Step{Object: object, From: from, To: to, Skipped: off})
}

func (it item) setState(state string) {
	switch it.kind {
	case contracts.ItemKindIdea:
		it.idea.State = contracts.IdeaState(state)
	case contracts.ItemKindTicket:
		it.ticket.State = contracts.TicketState(state)
	default:
		it.task.State = contracts.TaskState(state)
	}
}

// reopen brings an item back to the state it had before it was cancelled,
// declined or archived, before the engine goes on with it.
func (s *step) reopen(it item) error {
	switch it.state() {
	case string(contracts.IdeaStateDeclined):
		it.setState(string(contracts.IdeaStateNew))
		return s.save(it.object())
	case string(contracts.IdeaStateArchived):
		_, err := s.goBack(it)
		return err
	case string(contracts.IdeaStateCancelled):
		ended, err := s.goBack(it)
		if err != nil {
			return err
		}
		return s.reopenBelow(it, ended.Revision)
	}
	return nil
}

// goBack sets the state before the last one, and returns the event that ended it.
func (s *step) goBack(it item) (contracts.Event, error) {
	history, err := s.History(contracts.ObjectKind(it.kind), it.id())
	if err != nil {
		return contracts.Event{}, err
	}
	var last contracts.Event
	for _, event := range history {
		if event.Before != nil && text(event.After) == it.state() && *event.Before != it.state() {
			last = event
		}
	}
	it.setState(text(last.Before))
	return last, s.change(store.Change{Object: it.object(), Previous: text(last.Before)})
}

// endedWith is what was cancelled because the item above it was.
type endedWith struct {
	TicketIDs []string `json:"ticketIds"`
	TaskIDs   []string `json:"taskIds"`
}

func endedWithKey(id string, revision int) string {
	return "ended-with/" + id + "/" + strconv.Itoa(revision)
}

// reopenBelow brings back what ended with the item. What a person had cancelled
// before stays as it is.
func (s *step) reopenBelow(it item, revision int) error {
	var with endedWith
	if err := s.kept(endedWithKey(it.id(), revision), &with); err != nil {
		return err
	}
	for _, id := range with.TicketIDs {
		ticket, err := load(s, contracts.ItemKindTicket, id)
		if err != nil {
			return err
		}
		if err := s.reopen(ticket); err != nil {
			return err
		}
	}
	for _, id := range with.TaskIDs {
		task, err := load(s, contracts.ItemKindTask, id)
		if err != nil {
			return err
		}
		if task.task.State != contracts.TaskStateStopped {
			continue
		}
		last, err := s.goBack(task)
		if err != nil {
			return err
		}
		// Its card or its job is gone. The build gives it a new one.
		if text(last.Before) != string(contracts.TaskStateNotStarted) && task.task.State != contracts.TaskStateWorking {
			task.task.State = contracts.TaskStateWorking
			if err := s.save(task.task); err != nil {
				return err
			}
		}
	}
	return nil
}
