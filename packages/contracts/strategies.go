package contracts

import "strings"

// StrategyProblem says why the lines of a strategy do not fit together, and
// which part of it has to change. The text is empty when they do.
func StrategyProblem(s Strategy) (StrategyPart, string) {
	main := s.Lands == LandsMain
	name := strings.TrimSpace(s.Name)
	waits := []GateMode{s.Gates.What, s.Gates.Look, s.Gates.PlanPrice}
	auto := false
	for _, gate := range waits {
		auto = auto || gate == GateModeAuto
	}
	switch {
	case name == "" || len([]rune(name)) > 60:
		return StrategyPartName, "The strategy needs a name of 60 signs at most."
	case !(s.TicketBudgetUSD >= 1 && s.TicketBudgetUSD <= 1000):
		return StrategyPartLimits, "The limit for a ticket is between $1 and $1,000."
	case s.CopiesAtOnce < 1 || s.CopiesAtOnce > 20:
		return StrategyPartLimits, "Between 1 and 20 agents work at once."
	case main && !s.Note && s.Reviewers.Normal < 1:
		return StrategyPartReview, "Work that goes into main needs at least one Reviewer."
	case main && !s.Note && s.Tests == TestScopeNone:
		return StrategyPartTests, "Work that goes into main needs tests, at least for the main path."
	case main && !s.Note && (s.Stages.Prd == StageDepthOff || s.Stages.Slicing == StageDepthOff):
		return StrategyPartStages, "Work that goes into main needs the requirements and the split into tickets."
	case auto && s.DocumentReader == DocumentReaderNever:
		return StrategyPartReader, "What goes on by itself needs a second reader."
	case !fitTogether(s, main, waits):
		return StrategyPartStages, "These settings do not fit together."
	}
	return "", ""
}

// fitTogether checks what no page can set: lines that follow from other lines, and what
// holds for risky tickets in every strategy.
func fitTogether(s Strategy, main bool, waits []GateMode) bool {
	st, r := s.Stages, s.Reviewers
	for _, known := range []interface{ Valid() bool }{s.Lands, s.Tries, s.DocumentReader, s.Tests, s.Walk,
		st.Discovery, st.Prd, st.Ux, st.Slicing, st.Plan, st.Build, st.Release, waits[0], waits[1], waits[2]} {
		if !known.Valid() {
			return false
		}
	}
	const off = StageDepthOff
	if r.Normal != 0 && r.Normal != 1 && r.Normal != 3 || r.Small != min(r.Normal, 1) {
		return false
	}
	if !main {
		none := GateModeNone
		return s.Note && s.Tries == TriesValueResult && s.DocumentReader == DocumentReaderNever && s.Walk == WalkScopeNever &&
			r.Risky == r.Normal && st == StrategyStages{Discovery: off, Prd: off, Ux: off, Slicing: off, Plan: off, Build: StageDepthLight, Release: off} &&
			s.Gates == StrategyGates{What: none, Look: none, PlanPrice: none}
	}
	for i, stage := range []StageDepth{st.Prd, st.Ux, st.Slicing} {
		if (stage == off) != (waits[i] == GateModeNone) {
			return false
		}
	}
	return !s.Note && s.Tries != TriesValueResult && r.Risky == 3 && st.Build == StageDepthFull && st.Release == StageDepthFull
}
