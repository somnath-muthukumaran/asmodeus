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

// problems are the failed checks and the findings that block, without doubles.
// A finding without a place or without how to see it does not block.
func problems(reports []report) []string {
	var lines []string
	add := func(line string) {
		line = strings.ReplaceAll(line, "\n", " ")
		if !slices.Contains(lines, line) {
			lines = append(lines, line)
		}
	}
	for _, r := range reports {
		for _, check := range r.Checks {
			if check.Outcome == contracts.CheckOutcomeFailed {
				add(check.Check + ": expected " + check.Failure.Expected + ", got " + check.Failure.Happened)
			}
		}
		if r.Findings == nil {
			continue
		}
		for _, f := range *r.Findings {
			if f.Blocks && text(f.Place) != "" && text(f.HowToSee) != "" {
				add(f.Text + " (" + *f.Place + ": " + *f.HowToSee + ")")
			}
		}
	}
	return lines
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
