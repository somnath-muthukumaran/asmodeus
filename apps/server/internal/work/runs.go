package work

import (
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// stageDocument is the document a stage writes, if it writes one.
var stageDocument = map[contracts.StageKey]contracts.DocumentType{
	contracts.StageKeyDiscovery: contracts.DocumentTypeBrief,
	contracts.StageKeyPrd:       contracts.DocumentTypeRequirements,
	contracts.StageKeyMap:       contracts.DocumentTypeScreenMap,
	contracts.StageKeyScreens:   contracts.DocumentTypeScreen,
	contracts.StageKeySlicing:   contracts.DocumentTypeSplit,
	contracts.StageKeyPlan:      contracts.DocumentTypeTicketPlan,
	contracts.StageKeyTests:     contracts.DocumentTypeTests,
}

// stageAgent does the work of a stage.
var stageAgent = map[contracts.StageKey]contracts.AgentKey{
	contracts.StageKeyDiscovery: contracts.AgentKeyShaper,
	contracts.StageKeyPrd:       contracts.AgentKeyShaper,
	contracts.StageKeyMap:       contracts.AgentKeyDesigner,
	contracts.StageKeyScreens:   contracts.AgentKeyDesigner,
	contracts.StageKeySlicing:   contracts.AgentKeyPlanner,
	contracts.StageKeyPlan:      contracts.AgentKeyPlanner,
	contracts.StageKeyTests:     contracts.AgentKeyTester,
	contracts.StageKeyBuild:     contracts.AgentKeyBuilder,
	contracts.StageKeyReview:    contracts.AgentKeyReviewer,
	contracts.StageKeyTesting:   contracts.AgentKeyTester,
	contracts.StageKeyRelease:   contracts.AgentKeyBuilder,
}

// finishedRun is one whose result counts, or that was left out.
func finishedRun(run contracts.StageRun) bool { return ended(run) && !run.SentBack }

func finished(runs []contracts.StageRun, stages ...contracts.StageKey) bool {
	return !slices.ContainsFunc(stages, func(stage contracts.StageKey) bool {
		run, ok := latestRun(runs, stage)
		return !ok || !finishedRun(run)
	})
}

// advanceRun saves a stage run in the next states, one after another.
func (s *step) advanceRun(run *contracts.StageRun, states ...contracts.StageRunState) error {
	for _, state := range states {
		if run.State == state {
			continue
		}
		run.State = state
		if err := s.save(run); err != nil {
			return err
		}
	}
	return nil
}

// toChecking is the way of a run whose jobs have all ended.
func (s *step) toChecking(run *contracts.StageRun) error {
	if run.State == contracts.StageRunStateWaiting {
		if err := s.advanceRun(run, contracts.StageRunStateRunning); err != nil {
			return err
		}
	}
	if run.State != contracts.StageRunStateRunning {
		return nil
	}
	return s.advanceRun(run, contracts.StageRunStateChecking)
}

// sendBackRun ends a stage run without a result that counts.
func (s *step) sendBackRun(run contracts.StageRun, reason string) error {
	if !ended(run) {
		run.State = contracts.StageRunStateDone
	}
	run.SentBack, run.Reason = true, &reason
	return s.save(&run)
}

// sendBackStages ends the latest run of each of the stages, with its jobs.
func (s *step) sendBackStages(it item, reason string, stages ...contracts.StageKey) error {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	for _, stage := range stages {
		run, ok := latestRun(runs, stage)
		if !ok || run.SentBack {
			continue
		}
		jobs, err := jobsOf(s, run.Id)
		if err != nil {
			return err
		}
		for _, job := range jobs {
			if job.End == nil {
				if err := s.endJob(job, contracts.JobEndCancelled); err != nil {
					return err
				}
			}
		}
		if err := s.sendBackRun(run, reason); err != nil {
			return err
		}
	}
	return nil
}

// retry sends a stage back to its agent with what has to change. After three
// extra tries a person is asked. also names the stages that run again with it.
func (s *step) retry(it item, stage contracts.StageKey, problems []string, also ...contracts.StageKey) error {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	if triesUsed(runs, stage) >= extraTries {
		return s.stuck(it, triesText, stuckOptions, problems)
	}
	return s.sendBackStages(it, rework+strings.Join(problems, "\n"), append([]contracts.StageKey{stage}, also...)...)
}

// newRun creates the next attempt of a stage, without jobs. A gate that the
// stage leads to is no longer passed.
func (s *step) newRun(it item, stage contracts.StageKey, key string, strategy contracts.Strategy, reason string) (contracts.StageRun, error) {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return contracts.StageRun{}, err
	}
	previous, _ := latestRun(runs, stage)
	run := contracts.StageRun{
		ItemKind: it.kind, ItemId: it.id(), Stage: stage, Attempt: previous.Attempt + 1, State: contracts.StageRunStateWaiting,
		StrategyKey: key, Strategy: strategy, Reads: []contracts.DocumentRef{}, Wrote: []contracts.DocumentRef{},
	}
	if reason != "" {
		run.Reason = &reason
	}
	if err := s.save(&run); err != nil {
		return run, err
	}
	return run, s.voidGate(it, stage)
}

// skipRun leaves a stage out, and says so where another stage would read its
// document.
func (s *step) skipRun(it item, stage contracts.StageKey, key string, strategy contracts.Strategy) error {
	run, err := s.newRun(it, stage, key, strategy, "")
	if err != nil {
		return err
	}
	if err := s.advanceRun(&run, contracts.StageRunStateSkipped); err != nil {
		return err
	}
	kind, writes := stageDocument[stage]
	if !writes || stage == contracts.StageKeySlicing {
		return nil
	}
	documents, err := store.List[contracts.Document](s, of(it.kind, it.id()))
	if err != nil || slices.ContainsFunc(documents, func(d contracts.Document) bool { return d.Type == kind }) {
		return err
	}
	_, err = s.writeDocument(it.kind, it.id(), contracts.HandedDocument{Type: kind, Content: leftOutOfWork})
	return err
}

// triesUsed counts the attempts of a stage that the agent used up since a person
// last said something.
func triesUsed(runs []contracts.StageRun, stage contracts.StageKey) int {
	used := 0
	mine := slices.DeleteFunc(slices.Clone(runs), func(r contracts.StageRun) bool { return r.Stage != stage })
	slices.SortStableFunc(mine, func(a, b contracts.StageRun) int { return a.Attempt - b.Attempt })
	for _, run := range mine {
		if !run.SentBack || run.Reason == nil {
			continue
		}
		switch {
		case strings.HasPrefix(*run.Reason, rework):
			used++
		case *run.Reason != changedSince:
			used = 0
		}
	}
	return used
}

const extraTries = 3

// failuresOf turns the reason of the run before into what the agent gets back.
func failuresOf(runs []contracts.StageRun, stage contracts.StageKey) []contracts.Failure {
	latest, ok := latestRun(runs, stage)
	var before contracts.StageRun
	for _, run := range runs {
		if ok && run.Stage == stage && run.Attempt == latest.Attempt-1 {
			before = run
		}
	}
	failures := []contracts.Failure{}
	if before.Reason == nil || !before.SentBack {
		return failures
	}
	text := strings.TrimPrefix(strings.TrimPrefix(*before.Reason, rework), sentBack)
	for line := range strings.SplitSeq(text, "\n") {
		failures = append(failures, contracts.Failure{Check: "Sent back", Happened: line, Tried: []string{}})
	}
	return failures
}
