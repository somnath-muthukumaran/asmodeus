package work

import (
	"encoding/json"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// report is what was handed in for a job.
type report struct {
	contracts.HandInCommand
	job contracts.Job
}

func decodeReport(body []byte, into *contracts.HandInCommand) error {
	return json.Unmarshal(body, into)
}

func (r report) reader() bool { return r.job.Copy != nil && *r.job.Copy == copyReader }

// lineOf says in one line what is wrong. Two that say the same are one.
func lineOf(f contracts.Failure) string {
	line := f.Happened
	if f.Check != reviewCheck && f.Expected != "" {
		line = f.Check + ": expected " + f.Expected + ", got " + f.Happened
	}
	return strings.ReplaceAll(line, "\n", " ")
}

func linesOf(all []contracts.Failure) []string {
	lines := []string{}
	for _, f := range all {
		lines = append(lines, lineOf(f))
	}
	return lines
}

func withoutDoubles(all []contracts.Failure) []contracts.Failure {
	var one []contracts.Failure
	for _, f := range all {
		if !slices.ContainsFunc(one, func(before contracts.Failure) bool { return lineOf(before) == lineOf(f) }) {
			one = append(one, f)
		}
	}
	return one
}

// failures are the failed checks and the findings that block, without doubles.
// A finding without a place or without how to see it does not block.
func failures(reports []report) []contracts.Failure {
	var all []contracts.Failure
	for _, r := range reports {
		for _, check := range r.Checks {
			if check.Outcome == contracts.CheckOutcomeFailed {
				one := *check.Failure
				one.Check, one.Final = check.Check, nil
				all = append(all, one)
			}
		}
		if r.Findings == nil {
			continue
		}
		for _, f := range *r.Findings {
			if f.Blocks && text(f.Place) != "" && text(f.HowToSee) != "" {
				all = append(all, contracts.Failure{Check: reviewCheck, Happened: f.Text + " (" + *f.Place + ": " + *f.HowToSee + ")"})
			}
		}
	}
	return withoutDoubles(all)
}

// notRun names the checks that nobody ran.
func notRun(reports []report) string {
	var lines []string
	for _, r := range reports {
		for _, check := range r.Checks {
			if check.Outcome == contracts.CheckOutcomeNotRun {
				lines = append(lines, check.Check+" was not run: "+text(check.Reason))
			}
		}
	}
	return strings.Join(lines, ". ")
}
