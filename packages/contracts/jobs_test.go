package contracts

import (
	"strings"
	"testing"
)

func ptr[T any](v T) *T { return &v }

var today = RuleVersions{Base: "b2", Skills: "s2", Rules: "r2"}

// A job that started with older texts than those of today.
func job(change func(*Job)) Job {
	j := Job{Id: "j1", Delivery: 2, RepositoryId: ptr("web"), Versions: RuleVersions{Base: "b1", Skills: "s1", Rules: "r1"}}
	if change != nil {
		change(&j)
	}
	return j
}

func ended(end JobEnd) Job { return job(func(j *Job) { j.End = &end }) }

var fits = RuleVersions{Base: "b1", Skills: "s1", Rules: "r2"}

func TestCheckRunner(t *testing.T) {
	if err := CheckRunner(today, today); err != nil {
		t.Error(err)
	}
	for _, c := range []struct {
		runner RuleVersions
		want   string
	}{
		{RuleVersions{Base: "b2", Skills: "s2", Rules: "r1"}, "The app on this computer has version “r1” of the safety rules, but “r2” is needed. Update the app."},
		{RuleVersions{Base: "b1", Skills: "s2", Rules: "r2"}, "The app on this computer has version “b1” of the base instructions, but “b2” is needed. Update the app."},
		{RuleVersions{Base: "b2", Skills: "s1", Rules: "r2"}, "The app on this computer has version “s1” of the skills, but “s2” is needed. Update the app."},
	} {
		if err := CheckRunner(c.runner, today); message(err) != c.want || code(err) != ErrorCodeRunnerOutOfDate {
			t.Errorf("%+v: %v", c.runner, err)
		}
	}
}

// deliveries are refused by every request of a runner.
var deliveries = map[string]struct {
	delivery Delivery
	code     ErrorCode
	says     string
}{
	"old delivery": {Delivery{1, false}, ErrorCodeOldDelivery, "Delivery 1 of this job is over, because delivery 2 has started."},
	"wrong token":  {Delivery{2, false}, ErrorCodeNotAllowed, "This token does not belong to this job."},
	"made up":      {Delivery{3, true}, ErrorCodeInvalid, "This job has no delivery 3."},
	"none":         {Delivery{0, true}, ErrorCodeInvalid, "This job has no delivery 0."},
}

func TestCheckHandIn(t *testing.T) {
	right := Delivery{2, true}
	good := HandInCommand{Commit: ptr("c1"), Versions: fits}
	with := func(change func(*HandInCommand)) HandInCommand {
		c := good
		change(&c)
		return c
	}
	cameBack := job(func(j *Job) { j.Failures = []Failure{{Check: "Review"}, {Check: "Review", Final: ptr(true)}} })
	contests := func(numbers ...int) HandInCommand {
		return with(func(c *HandInCommand) {
			c.Contested = &[]Contested{}
			for _, n := range numbers {
				*c.Contested = append(*c.Contested, Contested{Number: n, Reason: "It is wanted"})
			}
		})
	}
	onlyDocuments := job(func(j *Job) { j.RepositoryId = nil })
	brief := []HandedDocument{{Type: DocumentTypeBrief, Content: "Text"}}

	for name, c := range map[string]struct {
		job    Job
		result HandInCommand
		effect Effect
		code   ErrorCode
		says   string
	}{
		"code":         {job(nil), good, EffectDone, "", ""},
		"documents":    {onlyDocuments, HandInCommand{Versions: fits, Documents: brief}, EffectDone, "", ""},
		"twice":        {ended(JobEndHandedIn), good, EffectNothing, "", ""},
		"cancelled":    {ended(JobEndCancelled), good, "", ErrorCodeWrongStep, "This job was cancelled. Its branch is kept."},
		"failed":       {ended(JobEndFailed), good, "", ErrorCodeWrongStep, "broke off too often"},
		"old rules":    {job(nil), with(func(c *HandInCommand) { c.Versions.Rules = "r1" }), "", ErrorCodeRunnerOutOfDate, "safety rules"},
		"newer skills": {job(nil), with(func(c *HandInCommand) { c.Versions.Skills = "s2" }), "", ErrorCodeRunnerOutOfDate, "skills"},
		"no commit":    {job(nil), with(func(c *HandInCommand) { c.Commit = nil }), "", ErrorCodeInvalid, "needs a commit"},
		"failed, no commit": {job(nil), with(func(c *HandInCommand) {
			c.Commit = nil
			c.Checks = []CheckResult{{Check: "tests", Outcome: CheckOutcomeFailed, Failure: &Failure{Check: "tests", Tried: []string{}}}}
		}), EffectDone, "", ""},
		"a check by hand, no commit": {func() Job {
			j := job(nil)
			j.SettledOnly, j.Copy = ptr(true), ptr("Settled by hand")
			return j
		}(), with(func(c *HandInCommand) { c.Commit = nil }), EffectDone, "", ""},
		"by hand, no commit": {func() Job {
			j := job(nil)
			j.SettledOnly = ptr(true)
			return j
		}(), with(func(c *HandInCommand) { c.Commit = nil }), "", ErrorCodeInvalid, "needs a commit"},
		"empty commit":       {job(nil), with(func(c *HandInCommand) { c.Commit = ptr("") }), "", ErrorCodeInvalid, "needs a commit"},
		"commit not allowed": {onlyDocuments, with(func(c *HandInCommand) { c.Documents = brief }), "", ErrorCodeInvalid, "may not change a repository"},
		"no document":        {onlyDocuments, HandInCommand{Versions: fits}, "", ErrorCodeInvalid, "none was handed in"},
		"failed without a word": {
			job(nil), with(func(c *HandInCommand) { c.Checks = []CheckResult{{Check: "AC1", Outcome: CheckOutcomeFailed}} }),
			"", ErrorCodeInvalid, "“AC1” failed. Say what was expected and what happened.",
		},
		"not run without a word": {
			job(nil), with(func(c *HandInCommand) { c.Checks = []CheckResult{{Check: "AC1", Outcome: CheckOutcomeNotRun}} }),
			"", ErrorCodeInvalid, "“AC1” was not run. Say why.",
		},
		"checks and usage": {
			job(nil), with(func(c *HandInCommand) {
				c.Checks = []CheckResult{
					{Check: "AC1", Outcome: CheckOutcomePassed},
					{Check: "AC2", Outcome: CheckOutcomeFailed, Failure: &Failure{}},
					{Check: "AC3", Outcome: CheckOutcomeNotRun, Reason: ptr("No browser")},
				}
				c.Usage = []Usage{{HowKnown: HowKnownNotKnown}}
			}), EffectDone, "", "",
		},
		"tests of another commit": {
			job(nil), with(func(c *HandInCommand) {
				c.TestRuns = &[]TestRun{{RepositoryId: "web", Commit: "c0", Outcome: CheckOutcomePassed}}
			}), "", ErrorCodeInvalid, "did not run on the commit",
		},
		"tests of another repository": {
			job(nil), with(func(c *HandInCommand) {
				c.TestRuns = &[]TestRun{{RepositoryId: "api", Commit: "c1", Outcome: CheckOutcomePassed}}
			}), "", ErrorCodeInvalid, "did not run on the commit",
		},
		"tests failed without a word": {
			job(nil), with(func(c *HandInCommand) {
				c.TestRuns = &[]TestRun{{RepositoryId: "web", Commit: "c1", Outcome: CheckOutcomeFailed}}
			}), "", ErrorCodeInvalid, "The tests failed. Say what",
		},
		"tests not run without a word": {
			job(nil), with(func(c *HandInCommand) {
				c.TestRuns = &[]TestRun{{RepositoryId: "web", Commit: "c1", Outcome: CheckOutcomeNotRun}}
			}), "", ErrorCodeInvalid, "The tests were not run. Say why.",
		},
		"tests": {
			job(nil), with(func(c *HandInCommand) {
				c.TestRuns = &[]TestRun{{RepositoryId: "web", Commit: "c1", Outcome: CheckOutcomePassed}}
			}), EffectDone, "", "",
		},
		"contested": {cameBack, contests(1), EffectDone, "", ""},
		"contested without a point": {
			cameBack, contests(3), "", ErrorCodeInvalid, "Point 3 did not come back from a review.",
		},
		"contested in one go twice": {
			cameBack, contests(1, 1), "", ErrorCodeInvalid, "Point 1 did not come back from a review.",
		},
		"contested again": {
			cameBack, contests(2), "", ErrorCodeInvalid, "Point 2 was looked at once more already. It has to be repaired.",
		},
		"wrong usage": {
			job(nil), with(func(c *HandInCommand) { c.Usage = []Usage{{HowKnown: HowKnownReported}} }),
			"", ErrorCodeInvalid, "A cost without an amount is not known.",
		},
	} {
		effect, err := CheckHandIn(c.job, right, c.result, today)
		if effect != c.effect || code(err) != c.code || !strings.Contains(message(err), c.says) {
			t.Errorf("%s: %q, %v", name, effect, err)
		}
	}
	for name, c := range deliveries {
		for _, j := range []Job{job(nil), ended(JobEndHandedIn)} {
			if _, err := CheckHandIn(j, c.delivery, good, today); code(err) != c.code || message(err) != c.says {
				t.Errorf("%s: %v", name, err)
			}
		}
	}
}

func TestCheckRenew(t *testing.T) {
	right := Delivery{2, true}
	for name, c := range map[string]struct {
		job    Job
		runner RuleVersions
		effect Effect
		code   ErrorCode
	}{
		"runs":      {job(nil), fits, EffectDone, ""},
		"ended":     {ended(JobEndCancelled), fits, EffectNothing, ""},
		"old rules": {job(nil), job(nil).Versions, "", ErrorCodeRunnerOutOfDate},
	} {
		if effect, err := CheckRenew(c.job, right, c.runner, today); effect != c.effect || code(err) != c.code {
			t.Errorf("%s: %q, %v", name, effect, err)
		}
	}
	for name, c := range deliveries {
		if _, err := CheckRenew(job(nil), c.delivery, fits, today); code(err) != c.code {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestCheckAsk(t *testing.T) {
	right := Delivery{2, true}
	card := func(id string, kind DecisionKind, jobID string, state DecisionState) Decision {
		return Decision{Id: id, Kind: kind, JobId: &jobID, State: state}
	}
	cards := []Decision{
		card("answered", DecisionKindQuestions, "j1", DecisionStateDone),
		card("another job", DecisionKindQuestions, "j2", DecisionStateWaiting),
		{Id: "no job", Kind: DecisionKindQuestions, State: DecisionStateWaiting},
		card("question", DecisionKindQuestions, "j1", DecisionStateWaiting),
	}
	for name, c := range map[string]struct {
		kind  DecisionKind
		cards []Decision
		want  string
	}{
		"first question": {DecisionKindQuestions, cards[:3], ""},
		"asked twice":    {DecisionKindQuestions, cards, "question"},
		"blocked":        {DecisionKindStuck, cards, ""},
		"blocked, twice": {DecisionKindStuck, append(cards, card("stuck", DecisionKindStuck, "j1", DecisionStateWaiting)), "stuck"},
		"without a card": {DecisionKindStuck, nil, ""},
	} {
		got, err := CheckAsk(job(nil), right, c.kind, c.cards)
		id := ""
		if got != nil {
			id = got.Id
		}
		if err != nil || id != c.want {
			t.Errorf("%s: %q, %v", name, id, err)
		}
	}
	for name, c := range deliveries {
		if _, err := CheckAsk(job(nil), c.delivery, DecisionKindStuck, nil); code(err) != c.code {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := CheckAsk(ended(JobEndHandedIn), right, DecisionKindStuck, nil); message(err) != "This job was already handed in." {
		t.Error(err)
	}
}

func TestCheckBrokeOff(t *testing.T) {
	right := Delivery{2, true}
	crashed := BrokeOffCommand{Why: BreakReasonCrashed}
	for name, c := range deliveries {
		if _, err := CheckBrokeOff(job(nil), c.delivery, crashed); message(err) != c.says || code(err) != c.code {
			t.Errorf("%s: %v", name, err)
		}
	}
	why := BreakReasonPaused
	for name, c := range map[string]struct {
		job  Job
		want Effect
	}{
		"runs":              {job(nil), EffectDone},
		"cancelled":         {ended(JobEndCancelled), EffectDone},
		"handed in":         {ended(JobEndHandedIn), EffectNothing},
		"already broke off": {job(func(j *Job) { j.BrokeOff = &why }), EffectNothing},
	} {
		if effect, err := CheckBrokeOff(c.job, right, crashed); effect != c.want || err != nil {
			t.Errorf("%s: %s %v", name, effect, err)
		}
	}
	wrong := BrokeOffCommand{Usage: []Usage{{Input: -1, HowKnown: HowKnownNotKnown}}}
	if _, err := CheckBrokeOff(job(nil), right, wrong); code(err) != ErrorCodeInvalid {
		t.Error(err)
	}
}

func TestCheckUsage(t *testing.T) {
	usage := func(known HowKnown, usd *float64) Usage {
		return Usage{Input: 10, Output: 5, HowKnown: known, Usd: usd}
	}
	for name, c := range map[string]struct {
		usage Usage
		err   string
	}{
		"reported":            {usage(HowKnownReported, ptr(0.2)), ""},
		"worked out":          {usage(HowKnownWorkedOut, ptr(0.2)), ""},
		"free":                {usage(HowKnownWorkedOut, ptr(0.0)), ""},
		"estimated":           {usage(HowKnownEstimated, ptr(0.2)), ""},
		"not known":           {usage(HowKnownNotKnown, nil), ""},
		"not known, amount":   {usage(HowKnownNotKnown, ptr(0.0)), "A cost that is not known has no amount."},
		"reported, no amount": {usage(HowKnownReported, nil), "A cost without an amount is not known."},
		"reported 0":          {usage(HowKnownReported, ptr(0.0)), "A tool that reports 0 for work that was done does not know the price."},
		"nothing was done":    {Usage{HowKnown: HowKnownReported, Usd: ptr(0.0)}, ""},
		"below 0":             {usage(HowKnownReported, ptr(-1.0)), "Tokens and costs are never below 0."},
		"tokens below 0":      {Usage{CacheRead: ptr(int64(-1)), HowKnown: HowKnownNotKnown}, "Tokens and costs are never below 0."},
	} {
		if err := CheckUsage(c.usage); message(err) != c.err {
			t.Errorf("%s: %v", name, err)
		}
	}
}
