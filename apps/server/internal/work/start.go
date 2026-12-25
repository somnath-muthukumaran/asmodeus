package work

import (
	"context"
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

var stagesOf = map[contracts.ItemKind][]contracts.StageKey{
	contracts.ItemKindIdea: {
		contracts.StageKeyDiscovery, contracts.StageKeyPrd, contracts.StageKeyMap,
		contracts.StageKeyScreens, contracts.StageKeySlicing,
	},
	contracts.ItemKindTicket: {
		contracts.StageKeyPlan, contracts.StageKeyTests, contracts.StageKeyBuild,
		contracts.StageKeyReview, contracts.StageKeyTesting, contracts.StageKeyRelease,
	},
}

func stageOn(strategy contracts.Strategy, stage contracts.StageKey) bool {
	depth := contracts.StageDepthOff
	switch stage {
	case contracts.StageKeyDiscovery:
		depth = strategy.Stages.Discovery
	case contracts.StageKeyPrd:
		depth = strategy.Stages.Prd
	case contracts.StageKeyMap, contracts.StageKeyScreens:
		depth = strategy.Stages.Ux
	case contracts.StageKeySlicing:
		depth = strategy.Stages.Slicing
	case contracts.StageKeyPlan:
		depth = strategy.Stages.Plan
	case contracts.StageKeyTests:
		// Elsewhere the Builder writes the tests, if there are any.
		return strategy.Lands == contracts.LandsMain && strategy.Tests != contracts.TestScopeNone
	case contracts.StageKeyBuild:
		depth = strategy.Stages.Build
	case contracts.StageKeyReview:
		return strategy.Reviewers.Normal > 0
	case contracts.StageKeyTesting:
		return strategy.Walk != contracts.WalkScopeNever
	case contracts.StageKeyRelease:
		depth = strategy.Stages.Release
	}
	return depth != contracts.StageDepthOff
}

// skipped lists the states that the strategy switches off.
func skipped(kind contracts.ItemKind, strategy contracts.Strategy) []string {
	var off []string
	add := func(depth contracts.StageDepth, states ...string) {
		if depth == contracts.StageDepthOff {
			off = append(off, states...)
		}
	}
	switch kind {
	case contracts.ItemKindIdea:
		add(strategy.Stages.Discovery, string(contracts.IdeaStateDiscovery))
		add(strategy.Stages.Prd, string(contracts.IdeaStateRequirements))
		add(strategy.Stages.Ux, string(contracts.IdeaStateScreenMap), string(contracts.IdeaStateScreens))
		add(strategy.Stages.Slicing, string(contracts.IdeaStateSplit))
	case contracts.ItemKindTicket:
		add(strategy.Stages.Plan, string(contracts.TicketStateDevPlan))
	}
	return off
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

// Start starts an idea or a ticket, or goes on with it.
func (s *Service) Start(ctx context.Context, person contracts.Person, cmd contracts.StartCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameStart, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		it, err := load(st, cmd.ItemKind, cmd.ItemId)
		if err != nil {
			return none, err
		}
		w, err := workOf(st, it)
		if err != nil {
			return none, err
		}
		var until contracts.IdeaUntil
		if cmd.Until != nil {
			until = *cmd.Until
		}
		effect, err := contracts.CheckStart(w, until)
		if err != nil {
			return none, err
		}
		if effect == contracts.EffectDone {
			if it.kind == contracts.ItemKindIdea {
				it.idea.Until = cmd.Until
			}
			if err := st.start(it); err != nil {
				return none, err
			}
		}
		return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKind(it.kind), Id: it.id(), Revision: it.revision()}, nil
	})
}

func (s *step) strategyOf(appID string) (string, contracts.Strategy, error) {
	app, err := store.Get[contracts.App](s, appID)
	if err != nil {
		return "", contracts.Strategy{}, err
	}
	strategy, ok := s.defaults.Strategies.Strategies[app.Strategy]
	if !ok {
		return "", strategy, refuse(contracts.ErrorCodeWrongStep, "The strategy of this app does not exist.")
	}
	return app.Strategy, strategy, nil
}

// start creates the next stage run with its job and moves the item to the state
// that follows.
func (s *step) start(it item) error {
	appID, err := it.appID(s)
	if err != nil {
		return err
	}
	key, strategy, err := s.strategyOf(appID)
	if err != nil {
		return err
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	stages := stagesOf[it.kind]
	after := 0
	var again *contracts.StageRun
	for i, stage := range stages {
		run, ok := latestRun(runs, stage)
		if !ok {
			continue
		}
		after = i + 1
		// The strategy stays the one the item started with.
		key, strategy = run.StrategyKey, run.Strategy
		if run.State != contracts.StageRunStateSkipped && (run.State != contracts.StageRunStateDone || run.SentBack) {
			again = &run
		}
	}

	if again != nil {
		if err := s.newRun(it, again.Stage, again.Attempt+1, again.StrategyKey, again.Strategy); err != nil {
			return err
		}
	} else {
		next := slices.IndexFunc(stages[after:], func(stage contracts.StageKey) bool { return stageOn(strategy, stage) })
		if next < 0 && len(runs) == 0 {
			return refuse(contracts.ErrorCodeWrongStep, "The strategy of this app has no stage for this.")
		}
		if next >= 0 {
			for _, stage := range stages[after : after+next] {
				if err := s.skipRun(it, stage, key, strategy); err != nil {
					return err
				}
			}
			if err := s.newRun(it, stages[after+next], 1, key, strategy); err != nil {
				return err
			}
		}
	}
	return s.moveTo(it, skipped(it.kind, strategy))
}

// moveTo saves the item in the state that follows from its stage runs. Some
// states can only be left over another one.
func (s *step) moveTo(it item, off []string) error {
	from := it.state()
	var previous string
	if from == string(contracts.IdeaStateCancelled) {
		history, err := s.History(contracts.ObjectKind(it.kind), it.id())
		if err != nil {
			return err
		}
		for _, event := range history {
			if event.After != nil && *event.After == from && event.Before != nil {
				previous = *event.Before
			}
		}
		// The state is worked out as if the item had not been cancelled.
		it.setState(previous)
	}
	to, err := stateNow(s, it)
	if err != nil {
		return err
	}

	var way []string
	switch from {
	case string(contracts.IdeaStateCancelled):
		way = []string{previous}
		if previous == string(contracts.TicketStateWaitingForScreens) && to != previous {
			way = append(way, string(contracts.TicketStateReadyForPlan))
		}
	case string(contracts.IdeaStateDraft), string(contracts.IdeaStateDeclined):
		step := contracts.Step{Object: contracts.StateObject(it.kind), From: from, To: to, Skipped: off}
		if contracts.CheckStep(step) != nil {
			way = []string{string(contracts.IdeaStateNew)}
		}
	}
	it.setState(from)
	if len(way) == 0 || way[len(way)-1] != to {
		way = append(way, to)
	}
	for _, state := range way {
		it.setState(state)
		if err := s.change(store.Change{Object: it.object(), Skipped: off, Previous: previous}); err != nil {
			return err
		}
	}
	return nil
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

func stageRun(it item, stage contracts.StageKey, attempt int, key string, strategy contracts.Strategy) contracts.StageRun {
	return contracts.StageRun{
		ItemKind: it.kind, ItemId: it.id(), Stage: stage, Attempt: attempt, State: contracts.StageRunStateWaiting,
		StrategyKey: key, Strategy: strategy, Reads: []contracts.DocumentRef{}, Wrote: []contracts.DocumentRef{},
	}
}

func (s *step) skipRun(it item, stage contracts.StageKey, key string, strategy contracts.Strategy) error {
	run := stageRun(it, stage, 1, key, strategy)
	if err := s.save(&run); err != nil {
		return err
	}
	run.State = contracts.StageRunStateSkipped
	return s.save(&run)
}

// newRun creates a stage run that waits, with one job for it.
func (s *step) newRun(it item, stage contracts.StageKey, attempt int, key string, strategy contracts.Strategy) error {
	run := stageRun(it, stage, attempt, key, strategy)
	if err := s.save(&run); err != nil {
		return err
	}
	job := contracts.Job{StageRunId: run.Id, Attempt: attempt}
	if it.ticket != nil && (stage == contracts.StageKeyTests || stage == contracts.StageKeyBuild) && len(it.ticket.Repositories) == 1 {
		job.RepositoryId = &it.ticket.Repositories[0].RepositoryId
	}
	return s.newJob(it, job)
}

func (s *step) newJob(it item, job contracts.Job) error {
	appID, err := it.appID(s)
	if err != nil {
		return err
	}
	repositories, err := store.List[contracts.Repository](s, store.Of{})
	if err != nil {
		return err
	}
	job.Size, job.Versions = contracts.ModelSizeStandard, versions
	job.Failures, job.StartCommits = []contracts.Failure{}, []contracts.RepositoryCommit{}
	for _, r := range repositories {
		if r.AppId == appID && r.LastGoodCommit != nil {
			job.StartCommits = append(job.StartCommits, contracts.RepositoryCommit{RepositoryId: r.Id, Commit: *r.LastGoodCommit})
		}
	}
	return s.save(&job)
}
