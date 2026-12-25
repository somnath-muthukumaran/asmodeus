package contracts

import (
	"testing"
)

func stageRun(stage StageKey, state StageRunState) StageRun {
	return StageRun{Stage: stage, State: state, Attempt: 1}
}

func again(stage StageKey, state StageRunState) StageRun {
	return StageRun{Stage: stage, State: state, Attempt: 2}
}

func sentBack(stage StageKey) StageRun {
	return StageRun{Stage: stage, State: StageRunStateDone, Attempt: 1, SentBack: true}
}

func done(stages ...StageKey) []StageRun {
	var runs []StageRun
	for _, stage := range stages {
		runs = append(runs, stageRun(stage, StageRunStateDone))
	}
	return runs
}

func skipped(stages ...StageKey) []StageRun {
	var runs []StageRun
	for _, stage := range stages {
		runs = append(runs, stageRun(stage, StageRunStateSkipped))
	}
	return runs
}

func with(runs []StageRun, more ...StageRun) []StageRun {
	return append(runs, more...)
}

func checkState(t *testing.T, name string, item ItemFacts, want string) {
	t.Helper()
	got := StateOf(item)
	if got != want {
		t.Errorf("%s: %s, want %s", name, got, want)
	}
	if _, ok := machines[StateObject(item.Kind)].States[got]; !ok {
		t.Errorf("%s: %s is no state of a %s", name, got, item.Kind)
	}
}

const (
	waiting  = StageRunStateWaiting
	running  = StageRunStateRunning
	checking = StageRunStateChecking
	deciding = StageRunStateDeciding
)

func TestStateOfAnIdea(t *testing.T) {
	const discovery, prd, screenMap, screens, slicing = StageKeyDiscovery, StageKeyPrd, StageKeyMap, StageKeyScreens, StageKeySlicing
	everything := []StageKey{discovery, prd, screenMap, screens, slicing}
	for name, c := range map[string]struct {
		item ItemFacts
		want IdeaState
	}{
		"draft":          {ItemFacts{}, IdeaStateDraft},
		"sent":           {ItemFacts{Sent: true}, IdeaStateNew},
		"discovery":      {ItemFacts{Runs: []StageRun{stageRun(discovery, running)}}, IdeaStateDiscovery},
		"requirements":   {ItemFacts{Runs: with(done(discovery), stageRun(prd, deciding))}, IdeaStateRequirements},
		"screen map":     {ItemFacts{Runs: with(done(discovery, prd), stageRun(screenMap, checking))}, IdeaStateScreenMap},
		"screens":        {ItemFacts{Runs: with(done(discovery, prd, screenMap), stageRun(screens, waiting))}, IdeaStateScreens},
		"split":          {ItemFacts{Runs: with(done(discovery, prd, screenMap, screens), stageRun(slicing, running))}, IdeaStateSplit},
		"between stages": {ItemFacts{Runs: done(discovery)}, IdeaStateDiscovery},
		"split signed":   {ItemFacts{Runs: done(everything...)}, IdeaStateInBuild},
		"tickets open":   {ItemFacts{Runs: done(everything...), Tickets: []TicketState{TicketStateReleased, TicketStateInDev}}, IdeaStateInBuild},
		"tickets over":   {ItemFacts{Runs: done(everything...), Tickets: []TicketState{TicketStateReadyToRelease, TicketStateReleased, TicketStateCancelled}}, IdeaStateDone},
		"all cancelled":  {ItemFacts{Runs: done(everything...), Tickets: []TicketState{TicketStateCancelled}}, IdeaStateInBuild},
		"one released":   {ItemFacts{Runs: done(everything...), Tickets: []TicketState{TicketStateReleased}}, IdeaStateDone},
		"a ticket is taken back": {
			ItemFacts{Runs: done(everything...), Tickets: []TicketState{TicketStateReadyToRelease, TicketStateInTest}},
			IdeaStateInBuild,
		},
		"a ticket is added": {
			ItemFacts{Runs: done(everything...), Tickets: []TicketState{TicketStateReleased, TicketStateReadyForPlan}},
			IdeaStateInBuild,
		},
		"only the requirements":           {ItemFacts{Until: IdeaUntilWhat, Runs: done(discovery, prd)}, IdeaStateDone},
		"only the requirements, not yet":  {ItemFacts{Until: IdeaUntilWhat, Runs: with(done(discovery), stageRun(prd, deciding))}, IdeaStateRequirements},
		"only the screens":                {ItemFacts{Until: IdeaUntilLook, Runs: done(discovery, prd, screenMap, screens)}, IdeaStateDone},
		"only the screens, again":         {ItemFacts{Until: IdeaUntilLook, Runs: with(done(discovery, prd, screenMap, screens), again(prd, running))}, IdeaStateRequirements},
		"up to the split":                 {ItemFacts{Until: IdeaUntilPlanPrice, Runs: done(everything...)}, IdeaStateDone},
		"goes on after a part of the way": {ItemFacts{Runs: with(done(discovery, prd), stageRun(screenMap, waiting))}, IdeaStateScreenMap},
		"discovery back":                  {ItemFacts{Runs: []StageRun{sentBack(discovery)}}, IdeaStateDiscovery},
		"requirements back":               {ItemFacts{Runs: with(done(discovery), sentBack(prd))}, IdeaStateRequirements},
		"screen map back":                 {ItemFacts{Runs: with(done(discovery, prd), sentBack(screenMap))}, IdeaStateScreenMap},
		"screens back":                    {ItemFacts{Runs: with(done(discovery, prd, screenMap), sentBack(screens))}, IdeaStateScreens},
		"split back":                      {ItemFacts{Runs: with(done(discovery, prd, screenMap, screens), sentBack(slicing))}, IdeaStateSplit},
		"split back to requirements": {
			ItemFacts{Runs: with(done(discovery, prd, screenMap, screens), sentBack(slicing), again(prd, running))},
			IdeaStateRequirements,
		},
		"a new run counts, in any order": {
			ItemFacts{Runs: []StageRun{again(discovery, running), stageRun(discovery, StageRunStateDone)}},
			IdeaStateDiscovery,
		},
		"everything off":          {ItemFacts{Runs: skipped(everything...)}, IdeaStateInBuild},
		"cancelled while running": {ItemFacts{Closed: "cancelled", Runs: []StageRun{stageRun(prd, running)}}, IdeaStateCancelled},
		"declined":                {ItemFacts{Closed: "declined", Sent: true}, IdeaStateDeclined},
		"archived":                {ItemFacts{Closed: "archived", Runs: done(everything...)}, IdeaStateArchived},
	} {
		c.item.Kind = ItemKindIdea
		checkState(t, name, c.item, string(c.want))
	}
}

func TestStateOfATicket(t *testing.T) {
	const plan, tests, build, review, testingStage, release = StageKeyPlan, StageKeyTests, StageKeyBuild, StageKeyReview, StageKeyTesting, StageKeyRelease
	for name, c := range map[string]struct {
		item ItemFacts
		want TicketState
	}{
		"held for screens": {ItemFacts{WaitsForScreens: true}, TicketStateWaitingForScreens},
		"ready":            {ItemFacts{}, TicketStateReadyForPlan},
		"planning":         {ItemFacts{Runs: []StageRun{stageRun(plan, running)}}, TicketStateDevPlan},
		"tests":            {ItemFacts{Runs: with(done(plan), stageRun(tests, running))}, TicketStateInDev},
		"build":            {ItemFacts{Runs: with(done(plan, tests), stageRun(build, running))}, TicketStateInDev},
		"review and testing": {
			ItemFacts{Runs: with(done(plan, tests, build), stageRun(review, running), stageRun(testingStage, running))},
			TicketStateInReview,
		},
		"review first": {
			ItemFacts{Runs: with(done(plan, tests, build), stageRun(review, running), stageRun(testingStage, StageRunStateDone))},
			TicketStateInReview,
		},
		"testing left": {
			ItemFacts{Runs: with(done(plan, tests, build, review), stageRun(testingStage, deciding))},
			TicketStateInTest,
		},
		"merging":      {ItemFacts{Runs: with(done(plan, tests, build, review, testingStage), stageRun(release, running))}, TicketStateInTest},
		"accepted":     {ItemFacts{Runs: done(plan, tests, build, review, testingStage)}, TicketStateInTest},
		"merged":       {ItemFacts{Runs: done(plan, tests, build, review, testingStage, release)}, TicketStateReadyToRelease},
		"plan back":    {ItemFacts{Runs: []StageRun{sentBack(plan)}}, TicketStateDevPlan},
		"tests back":   {ItemFacts{Runs: with(done(plan), sentBack(tests))}, TicketStateInDev},
		"build back":   {ItemFacts{Runs: with(done(plan, tests), sentBack(build))}, TicketStateInDev},
		"review back":  {ItemFacts{Runs: with(done(plan, tests, build), sentBack(review))}, TicketStateInReview},
		"testing back": {ItemFacts{Runs: with(done(plan, tests, build, review), sentBack(testingStage))}, TicketStateInTest},
		"merge back":   {ItemFacts{Runs: with(done(plan, tests, build, review, testingStage), sentBack(release))}, TicketStateInTest},
		"review back to build": {
			ItemFacts{Runs: with(done(plan, tests, build), sentBack(review), again(build, running))},
			TicketStateInDev,
		},
		"merge conflict": {
			ItemFacts{Runs: with(done(plan, tests, build, review, testingStage), sentBack(release), again(build, running))},
			TicketStateInDev,
		},
		"everything off, building": {
			ItemFacts{Runs: with(skipped(plan, tests), stageRun(build, running))},
			TicketStateInDev,
		},
		"everything off, trying": {
			ItemFacts{Runs: with(skipped(plan, tests, review), stageRun(build, StageRunStateDone), stageRun(testingStage, deciding))},
			TicketStateInTest,
		},
		"everything off, finished": {
			ItemFacts{Runs: with(skipped(plan, tests, review, testingStage, release), stageRun(build, StageRunStateDone))},
			TicketStateReadyToRelease,
		},
		"cancelled while running": {ItemFacts{Closed: "cancelled", Runs: []StageRun{stageRun(build, running)}}, TicketStateCancelled},
		"released":                {ItemFacts{Closed: "released", Runs: done(release)}, TicketStateReleased},
	} {
		c.item.Kind = ItemKindTicket
		checkState(t, name, c.item, string(c.want))
	}
}

func TestStateOfATask(t *testing.T) {
	build := func(state StageRunState) []StageRun { return []StageRun{stageRun(StageKeyBuild, state)} }
	for name, c := range map[string]struct {
		item ItemFacts
		want TaskState
	}{
		"no runs":                 {ItemFacts{}, TaskStateNotStarted},
		"no runs, stuck":          {ItemFacts{Stuck: true}, TaskStateNotStarted},
		"waiting to run":          {ItemFacts{Runs: build(waiting)}, TaskStateNotStarted},
		"running":                 {ItemFacts{Runs: build(running)}, TaskStateWorking},
		"checking":                {ItemFacts{Runs: build(checking)}, TaskStateWorking},
		"deciding":                {ItemFacts{Runs: build(deciding)}, TaskStateWaiting},
		"done":                    {ItemFacts{Runs: build(StageRunStateDone)}, TaskStateDone},
		"skipped":                 {ItemFacts{Runs: build(StageRunStateSkipped)}, TaskStateDone},
		"stuck":                   {ItemFacts{Stuck: true, Runs: build(running)}, TaskStateStuck},
		"sent back":               {ItemFacts{Runs: []StageRun{sentBack(StageKeyBuild)}}, TaskStateNotStarted},
		"sent back, running":      {ItemFacts{Runs: []StageRun{sentBack(StageKeyBuild), again(StageKeyBuild, running)}}, TaskStateWorking},
		"no build run":            {ItemFacts{Runs: done(StageKeyTests)}, TaskStateNotStarted},
		"stopped while running":   {ItemFacts{Closed: "stopped", Runs: build(running)}, TaskStateStopped},
		"stopped before any runs": {ItemFacts{Closed: "stopped"}, TaskStateStopped},
	} {
		c.item.Kind = ItemKindTask
		checkState(t, name, c.item, string(c.want))
	}
}

func TestAllCancelled(t *testing.T) {
	const cancelled, open = TicketStateCancelled, TicketStateInDev
	for name, c := range map[string]struct {
		tickets []TicketState
		want    bool
	}{
		"none": {nil, false},
		"all":  {[]TicketState{cancelled, cancelled}, true},
		"some": {[]TicketState{cancelled, open}, false},
	} {
		if got := AllCancelled(c.tickets); got != c.want {
			t.Errorf("%s: %t", name, got)
		}
	}
}
