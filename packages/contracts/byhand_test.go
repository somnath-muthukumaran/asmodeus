package contracts

import "testing"

func TestByHand(t *testing.T) {
	me, repository, reason, yes := "me", "r", "It is wrong", true
	in := func(state ByHandState) Job {
		return Job{RepositoryId: &repository, PersonId: &me, Delivery: 1, ByHand: &ByHand{PersonId: me, State: state}}
	}
	build := StageRun{Stage: StageKeyBuild}
	free := in(ByHandStateOpen)
	free.ByHand = nil
	ended, broke, notBegun, idea := free, in(ByHandStateStopping), free, free
	end, taken := JobEndHandedIn, BreakReasonTakenOver
	ended.End, broke.BrokeOff, notBegun.Delivery, idea.RepositoryId = &end, &taken, 0, nil
	tested := func(outcome ByHandTestsOutcome) Job {
		job := in(ByHandStateOpen)
		job.ByHand.Tests = &ByHandTests{Outcome: outcome}
		return job
	}
	finished, goOn := HandBackCommand{Next: AfterHandBackFinished}, HandBackCommand{Next: AfterHandBackGoOn}
	saved, opened, files := ByHandReport{Saved: &yes}, ByHandReport{Opened: new(int)}, ByHandReport{Files: &[]ByHandFile{}}
	for name, c := range map[string]struct {
		got  error
		code ErrorCode
	}{
		"take over":                       {CheckTakeOver(free, build, me), ""},
		"open the folder again":           {CheckTakeOver(in(ByHandStateOpen), build, me), ""},
		"take over after the hand back":   {CheckTakeOver(in(ByHandStateHandingBack), build, me), ErrorCodeWrongStep},
		"take over from another computer": {CheckTakeOver(free, build, "other"), ErrorCodeNotAllowed},
		"take over what has ended":        {CheckTakeOver(ended, build, me), ErrorCodeWrongStep},
		"take over what has not begun":    {CheckTakeOver(notBegun, build, me), ErrorCodeWrongStep},
		"take over what is no code":       {CheckTakeOver(idea, build, me), ErrorCodeWrongStep},
		"take over a merge":               {CheckTakeOver(free, StageRun{Stage: StageKeyRelease}, me), ErrorCodeWrongStep},

		"hand back":                       {CheckHandBack(in(ByHandStateOpen), me, goOn), ""},
		"hand back for somebody else":     {CheckHandBack(in(ByHandStateOpen), "other", goOn), ErrorCodeNotAllowed},
		"hand back while the agent stops": {CheckHandBack(in(ByHandStateStopping), me, goOn), ErrorCodeWrongStep},
		"hand back what nobody has":       {CheckHandBack(free, me, goOn), ErrorCodeWrongStep},
		"finished without tests":          {CheckHandBack(in(ByHandStateOpen), me, finished), ErrorCodeWrongStep},
		"finished while the tests run":    {CheckHandBack(tested("wanted"), me, finished), ErrorCodeWrongStep},
		"finished with good tests":        {CheckHandBack(tested("passed"), me, finished), ""},
		"finished without having tests":   {CheckHandBack(tested("none"), me, finished), ""},
		"finished although a test fails":  {CheckHandBack(tested("failed"), me, finished), ErrorCodeInvalid},
		"finished with a reason": {CheckHandBack(tested("failed"), me,
			HandBackCommand{Next: AfterHandBackFinished, Reason: &reason}), ""},

		"opened too early":           {CheckReportByHand(in(ByHandStateStopping), me, opened), ErrorCodeWrongStep},
		"opened":                     {CheckReportByHand(broke, me, opened), ""},
		"files before it is open":    {CheckReportByHand(broke, me, files), ErrorCodeWrongStep},
		"files":                      {CheckReportByHand(in(ByHandStateOpen), me, files), ""},
		"files of somebody else":     {CheckReportByHand(in(ByHandStateOpen), "other", files), ErrorCodeNotAllowed},
		"saved without a hand back":  {CheckReportByHand(in(ByHandStateOpen), me, saved), ErrorCodeWrongStep},
		"saved":                      {CheckReportByHand(in(ByHandStateHandingBack), me, saved), ""},
		"files while a yes is asked": {CheckReportByHand(in(ByHandStateWaitsForYes), me, files), ErrorCodeWrongStep},
	} {
		code := ErrorCode("")
		if refused, ok := c.got.(*Refusal); ok {
			code = refused.Code
		} else if c.got != nil {
			t.Errorf("%s: %v", name, c.got)
		}
		if code != c.code {
			t.Errorf("%s: %q instead of %q", name, code, c.code)
		}
	}
}
