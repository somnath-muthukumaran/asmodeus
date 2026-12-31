package contracts

import (
	"slices"
)

// CheckRunner refuses a runner whose rules, base instructions or skills are not
// those that are needed.
func CheckRunner(runner, needed RuleVersions) error {
	for _, part := range []struct{ name, has, needs string }{
		{"safety rules", runner.Rules, needed.Rules},
		{"base instructions", runner.Base, needed.Base},
		{"skills", runner.Skills, needed.Skills},
	} {
		if part.has != part.needs {
			return refuse(ErrorCodeRunnerOutOfDate,
				"The app on this computer has version “%s” of the %s, but “%s” is needed. Update the app.", part.has, part.name, part.needs)
		}
	}
	return nil
}

// Delivery is what a runner sends with every request about a job.
type Delivery struct {
	Number int
	// TokenFits says whether the token is the one of the current delivery.
	TokenFits bool
}

func checkDelivery(job Job, d Delivery) error {
	switch {
	case d.Number < 1 || d.Number > job.Delivery:
		return refuse(ErrorCodeInvalid, "This job has no delivery %d.", d.Number)
	case d.Number < job.Delivery:
		return refuse(ErrorCodeOldDelivery, "Delivery %d of this job is over, because delivery %d has started.", d.Number, job.Delivery)
	case !d.TokenFits:
		return refuse(ErrorCodeNotAllowed, "This token does not belong to this job.")
	}
	return nil
}

func checkRuns(job Job) error {
	if job.End == nil {
		return nil
	}
	switch *job.End {
	case JobEndCancelled:
		return refuse(ErrorCodeWrongStep, "This job was cancelled. Its branch is kept.")
	case JobEndFailed:
		return refuse(ErrorCodeWrongStep, "This job was ended, because it broke off too often. Its branch is kept.")
	}
	return refuse(ErrorCodeWrongStep, "This job was already handed in.")
}

// neededBy is what the runner needs for a job that runs: the texts the job
// started with, and always the safety rules of today.
func neededBy(job Job, today RuleVersions) RuleVersions {
	return RuleVersions{Base: job.Versions.Base, Skills: job.Versions.Skills, Rules: today.Rules}
}

// CheckRenew judges a request to keep a job. Nothing is the effect for a job that
// has ended: the runner reads the end from the job.
func CheckRenew(job Job, d Delivery, runner, today RuleVersions) (Effect, error) {
	if err := checkDelivery(job, d); err != nil {
		return "", err
	}
	if job.End != nil {
		return EffectNothing, nil
	}
	if err := CheckRunner(runner, neededBy(job, today)); err != nil {
		return "", err
	}
	return EffectDone, nil
}

// CheckHandIn judges the command hand in. The lease does not matter: a job waits
// for its computer.
func CheckHandIn(job Job, d Delivery, result HandInCommand, today RuleVersions) (Effect, error) {
	if err := checkDelivery(job, d); err != nil {
		return "", err
	}
	if job.End != nil && *job.End == JobEndHandedIn {
		return EffectNothing, nil
	}
	if err := checkRuns(job); err != nil {
		return "", err
	}
	if err := CheckRunner(result.Versions, neededBy(job, today)); err != nil {
		return "", err
	}
	commit := result.Commit != nil && *result.Commit != ""
	// A merge that failed has no commit: main did not move.
	failed := slices.ContainsFunc(result.Checks, func(c CheckResult) bool { return c.Outcome == CheckOutcomeFailed })
	// A result by hand that is only checked is saved later, by another job.
	looks := job.SettledOnly != nil && *job.SettledOnly && job.Copy != nil && job.RepositoryId != nil
	switch {
	case job.RepositoryId != nil && !commit && !looks && (!failed || result.Commit != nil):
		return "", refuse(ErrorCodeInvalid, "This job changes a repository, so it needs a commit.")
	case job.RepositoryId == nil && commit:
		return "", refuse(ErrorCodeInvalid, "This job may not change a repository.")
	case job.RepositoryId == nil && len(result.Documents) == 0:
		return "", refuse(ErrorCodeInvalid, "This job writes a document, and none was handed in.")
	}
	for _, check := range result.Checks {
		switch {
		case check.Outcome == CheckOutcomeFailed && check.Failure == nil:
			return "", refuse(ErrorCodeInvalid, "“%s” failed. Say what was expected and what happened.", check.Check)
		case check.Outcome == CheckOutcomeNotRun && (check.Reason == nil || *check.Reason == ""):
			return "", refuse(ErrorCodeInvalid, "“%s” was not run. Say why.", check.Check)
		}
	}
	if result.TestRuns != nil {
		for _, run := range *result.TestRuns {
			switch {
			case run.Outcome == CheckOutcomeFailed && run.Failure == nil:
				return "", refuse(ErrorCodeInvalid, "The tests failed. Say what was expected and what happened.")
			case run.Outcome == CheckOutcomeNotRun && (run.Reason == nil || *run.Reason == ""):
				return "", refuse(ErrorCodeInvalid, "The tests were not run. Say why.")
			case looks && run.RepositoryId == *job.RepositoryId:
				// Nobody has saved the commit that it ran on.
			case result.Commit == nil || job.RepositoryId == nil || run.RepositoryId != *job.RepositoryId || run.Commit != *result.Commit:
				return "", refuse(ErrorCodeInvalid, "The tests did not run on the commit that is handed in.")
			}
		}
	}
	if result.Contested != nil {
		for i, c := range *result.Contested {
			switch {
			case c.Number < 1 || c.Number > len(job.Failures) ||
				slices.ContainsFunc((*result.Contested)[:i], func(before Contested) bool { return before.Number == c.Number }):
				return "", refuse(ErrorCodeInvalid, "Point %d did not come back from a review.", c.Number)
			case job.Failures[c.Number-1].Final != nil && *job.Failures[c.Number-1].Final:
				return "", refuse(ErrorCodeInvalid, "Point %d was looked at once more already. It has to be repaired.", c.Number)
			}
		}
	}
	for _, usage := range result.Usage {
		if err := CheckUsage(usage); err != nil {
			return "", err
		}
	}
	return EffectDone, nil
}

// CheckAsk judges the commands ask and blocked, which open a card of the given
// kind. When the job already has such a card, that one is the answer.
func CheckAsk(job Job, d Delivery, kind DecisionKind, cards []Decision) (*Decision, error) {
	if err := checkDelivery(job, d); err != nil {
		return nil, err
	}
	if err := checkRuns(job); err != nil {
		return nil, err
	}
	i := slices.IndexFunc(cards, func(c Decision) bool {
		return c.Kind == kind && c.JobId != nil && *c.JobId == job.Id && isOpen(c)
	})
	if i < 0 {
		return nil, nil
	}
	return &cards[i], nil
}

// CrashesAllowed is how often a job may break off by a crash before a person is asked.
const CrashesAllowed = 3

// CheckBrokeOff judges the message that a delivery ended without a result. A job
// that has ended may still say what it used.
func CheckBrokeOff(job Job, d Delivery, cmd BrokeOffCommand) (Effect, error) {
	if err := checkDelivery(job, d); err != nil {
		return "", err
	}
	if job.BrokeOff != nil || job.End != nil && *job.End == JobEndHandedIn {
		return EffectNothing, nil
	}
	for _, usage := range cmd.Usage {
		if err := CheckUsage(usage); err != nil {
			return "", err
		}
	}
	return EffectDone, nil
}

// CheckUsage refuses an amount that does not say what it is. Some tools report 0
// when they do not know a price.
func CheckUsage(u Usage) error {
	negative := func(n *int64) bool { return n != nil && *n < 0 }
	switch {
	case u.Input < 0 || u.Output < 0 || negative(u.CacheWrite) || negative(u.CacheRead) || u.Usd != nil && *u.Usd < 0:
		return refuse(ErrorCodeInvalid, "Tokens and costs are never below 0.")
	case u.HowKnown == HowKnownNotKnown && u.Usd != nil:
		return refuse(ErrorCodeInvalid, "A cost that is not known has no amount.")
	case u.HowKnown != HowKnownNotKnown && u.Usd == nil:
		return refuse(ErrorCodeInvalid, "A cost without an amount is not known.")
	case u.HowKnown == HowKnownReported && *u.Usd == 0 && u.Output > 0:
		return refuse(ErrorCodeInvalid, "A tool that reports 0 for work that was done does not know the price.")
	}
	return nil
}
