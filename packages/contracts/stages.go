package contracts

import "slices"

// ItemFacts is what the state of an idea, a ticket or a task follows from.
type ItemFacts struct {
	Kind ItemKind
	Runs []StageRun
	// Closed is a state set by the command of a person, such as cancelled or
	// released. It counts before everything else.
	Closed string
	// Sent marks an idea that is no draft any more.
	Sent bool
	// WaitsForScreens marks a ticket that is held until its screens are signed.
	WaitsForScreens bool
	// Stuck marks a task that cannot go on.
	Stuck bool
	// Tickets holds the states of the tickets of an idea.
	Tickets []TicketState
	// Until is the last gate of an idea that goes only a part of the way.
	Until IdeaUntil
}

// untilStages holds the stage that ends with each gate.
var untilStages = map[IdeaUntil]StageKey{
	IdeaUntilWhat:      StageKeyPrd,
	IdeaUntilLook:      StageKeyScreens,
	IdeaUntilPlanPrice: StageKeySlicing,
}

var stageOrder = []StageKey{
	StageKeyDiscovery, StageKeyPrd, StageKeyMap, StageKeyScreens, StageKeySlicing, StageKeyPlan,
	StageKeyTests, StageKeyBuild, StageKeyReview, StageKeyTesting, StageKeyRelease,
}

var ideaStages = map[StageKey]IdeaState{
	StageKeyDiscovery: IdeaStateDiscovery,
	StageKeyPrd:       IdeaStateRequirements,
	StageKeyMap:       IdeaStateScreenMap,
	StageKeyScreens:   IdeaStateScreens,
	StageKeySlicing:   IdeaStateSplit,
}

var ticketStages = map[StageKey]TicketState{
	StageKeyPlan:    TicketStateDevPlan,
	StageKeyTests:   TicketStateInDev,
	StageKeyBuild:   TicketStateInDev,
	StageKeyReview:  TicketStateInReview,
	StageKeyTesting: TicketStateInTest,
	// A ticket is ready to release only when it is merged.
	StageKeyRelease: TicketStateInTest,
}

// StateOf works out the state of an idea, a ticket or a task from its stage
// runs. It is a key of states.json for that object.
func StateOf(item ItemFacts) string {
	if item.Closed != "" {
		return item.Closed
	}
	latest := map[StageKey]StageRun{}
	for _, run := range item.Runs {
		if run.Attempt >= latest[run.Stage].Attempt {
			latest[run.Stage] = run
		}
	}
	switch item.Kind {
	case ItemKindIdea:
		return string(ideaState(item, latest))
	case ItemKindTicket:
		return string(ticketState(item, latest))
	default:
		return string(taskState(item, latest))
	}
}

// finished says whether the latest run of a stage counts as its end.
func finished(latest map[StageKey]StageRun, stage StageKey) bool {
	run, ok := latest[stage]
	return ok && (run.State == StageRunStateSkipped || run.State == StageRunStateDone && !run.SentBack)
}

// current gives the state of the earliest stage that has runs and is not
// finished, or of the last one with runs when all are finished.
func current[S any](latest map[StageKey]StageRun, states map[StageKey]S) (state S, found bool) {
	for _, stage := range stageOrder {
		s, mine := states[stage]
		if _, ran := latest[stage]; !mine || !ran {
			continue
		}
		state, found = s, true
		if !finished(latest, stage) {
			break
		}
	}
	return state, found
}

// finishedUpTo says whether a stage and all stages with runs before it count as
// ended.
func finishedUpTo(latest map[StageKey]StageRun, last StageKey) bool {
	for _, stage := range stageOrder {
		if _, ran := latest[stage]; (ran || stage == last) && !finished(latest, stage) {
			return false
		}
		if stage == last {
			break
		}
	}
	return true
}

// AllCancelled says whether an idea has tickets and all are cancelled. Then a
// person is asked: split again, or cancel the idea.
func AllCancelled(tickets []TicketState) bool {
	return len(tickets) > 0 && !slices.ContainsFunc(tickets, func(t TicketState) bool { return t != TicketStateCancelled })
}

func ideaState(item ItemFacts, latest map[StageKey]StageRun) IdeaState {
	if item.Until != "" && finishedUpTo(latest, untilStages[item.Until]) {
		return IdeaStateDone
	}
	if finished(latest, StageKeySlicing) {
		over := []TicketState{TicketStateReadyToRelease, TicketStateReleased, TicketStateCancelled}
		open := slices.ContainsFunc(item.Tickets, func(t TicketState) bool { return !slices.Contains(over, t) })
		if len(item.Tickets) > 0 && !AllCancelled(item.Tickets) && !open {
			return IdeaStateDone
		}
		return IdeaStateInBuild
	}
	if state, ok := current(latest, ideaStages); ok {
		return state
	}
	if item.Sent {
		return IdeaStateNew
	}
	return IdeaStateDraft
}

func ticketState(item ItemFacts, latest map[StageKey]StageRun) TicketState {
	if finished(latest, StageKeyRelease) {
		return TicketStateReadyToRelease
	}
	if state, ok := current(latest, ticketStages); ok {
		return state
	}
	if item.WaitsForScreens {
		return TicketStateWaitingForScreens
	}
	return TicketStateReadyForPlan
}

func taskState(item ItemFacts, latest map[StageKey]StageRun) TaskState {
	if len(item.Runs) == 0 {
		return TaskStateNotStarted
	}
	if item.Stuck {
		return TaskStateStuck
	}
	build, ok := latest[StageKeyBuild]
	if !ok || build.SentBack {
		return TaskStateNotStarted
	}
	switch build.State {
	case StageRunStateRunning, StageRunStateChecking:
		return TaskStateWorking
	case StageRunStateDeciding:
		return TaskStateWaiting
	case StageRunStateDone, StageRunStateSkipped:
		return TaskStateDone
	default:
		return TaskStateNotStarted
	}
}
