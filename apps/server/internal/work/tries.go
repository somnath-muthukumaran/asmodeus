package work

import (
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// A card about something stuck shows the latest tries, each in a few lines.
const (
	mostTries = 10
	trySigns  = 300
)

const (
	noNote       = "No note was left"
	startedWork  = "An agent was started on this work"
	mergeTried   = "The merge into main was tried"
	takeBackGone = "Taking the change out of main was tried"
)

// toldKey is where the list that an agent gets back with its job is kept.
func toldKey(cardID string) string { return "told/" + cardID }

func newTry(what, result string, why contracts.TryWhy) contracts.Try {
	one := contracts.Try{What: what, Why: why}
	if result != "" {
		one.Result = &result
	}
	return one
}

// shownTries covers keys and passwords, and keeps the card short.
func shownTries(all []contracts.Try) *[]contracts.Try {
	if len(all) == 0 {
		return nil
	}
	shown := slices.Clone(all[max(0, len(all)-mostTries):])
	for i, one := range shown {
		shown[i].What = short(cover(one.What), trySigns)
		if shown[i].What == "" {
			shown[i].What = noNote
		}
		if one.Result != nil {
			result := short(cover(*one.Result), trySigns)
			shown[i].Result = &result
		}
	}
	return &shown
}

// runTry is one attempt of a stage: what its agents say they did, and what was
// found wrong in it.
func (s *step) runTry(run contracts.StageRun, found []string) (contracts.Try, error) {
	done, err := s.done(run)
	return newTry(strings.Join(done, "; "), strings.Join(found, "; "), contracts.TryWhyFailed), err
}

// earlierTries are the attempts of a stage that were sent back before the latest
// one, the oldest first.
func (s *step) earlierTries(runs []contracts.StageRun, stage contracts.StageKey, why string) ([]contracts.Try, error) {
	latest, _ := latestRun(runs, stage)
	var all []contracts.Try
	for _, run := range slices.Backward(sentBackRow(runs, stage, why)) {
		if run.Id == latest.Id {
			continue
		}
		var back cameBack
		if err := s.kept(cameBackKey(run.Id), &back); err != nil {
			return nil, err
		}
		one, err := s.runTry(run, linesOf(back.Failures))
		if err != nil {
			return nil, err
		}
		all = append(all, one)
	}
	return all, nil
}

func crashTries(reasons []string) []contracts.Try {
	all := []contracts.Try{}
	for _, reason := range reasons {
		all = append(all, newTry(startedWork, reason, contracts.TryWhyCrashed))
	}
	return all
}

// blockedTries is what was tried on a job whose agent cannot go on.
func (s *step) blockedTries(run contracts.StageRun, job contracts.Job, said []string) ([]contracts.Try, error) {
	runs, err := runsOf(s, run.ItemKind, run.ItemId)
	if err != nil {
		return nil, err
	}
	all, err := s.earlierTries(runs, run.Stage, rework)
	if err != nil {
		return nil, err
	}
	crashed, err := s.crashes(job)
	if err != nil {
		return nil, err
	}
	all = append(all, crashTries(crashed)...)
	for _, what := range said {
		all = append(all, newTry(what, "", contracts.TryWhyBlocked))
	}
	return all, nil
}
