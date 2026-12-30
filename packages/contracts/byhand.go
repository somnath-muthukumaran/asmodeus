package contracts

import "strings"

// CheckTakeOver judges the command take over. Only the person whose computer has
// the job can open its folder.
func CheckTakeOver(job Job, run StageRun, personID string) error {
	if err := checkRuns(job); err != nil {
		return err
	}
	switch {
	case job.RepositoryId == nil || run.Stage == StageKeyRelease || job.TestsOnly != nil && *job.TestsOnly || job.RulesOnly != nil && *job.RulesOnly:
		return refuse(ErrorCodeWrongStep, "Only work on code can be taken over.")
	case job.Delivery == 0 || job.PersonId == nil:
		return refuse(ErrorCodeWrongStep, "No agent has begun this yet.")
	case *job.PersonId != personID:
		return refuse(ErrorCodeNotAllowed, "This runs on the computer of somebody else. Only they can open its folder.")
	case job.ByHand == nil, job.ByHand.State == ByHandStateStopping, job.ByHand.State == ByHandStateOpen:
		return nil
	}
	return refuse(ErrorCodeWrongStep, "This was handed back.")
}

func checkHas(job Job, personID string) error {
	if err := checkRuns(job); err != nil {
		return err
	}
	switch {
	case job.ByHand == nil || job.ByHand.State == ByHandStateFinished:
		return refuse(ErrorCodeWrongStep, "Nobody has taken this over.")
	case job.ByHand.PersonId != personID:
		return refuse(ErrorCodeNotAllowed, "Somebody else has taken this over.")
	}
	return nil
}

// CheckByHand asks whether a person has the job now, with its folder open.
func CheckByHand(job Job, personID string) error {
	if err := checkHas(job, personID); err != nil {
		return err
	}
	switch job.ByHand.State {
	case ByHandStateOpen:
		return nil
	case ByHandStateStopping:
		return refuse(ErrorCodeWrongStep, "The agent still ends its step.")
	}
	return refuse(ErrorCodeWrongStep, "This was handed back.")
}

// CheckHandBack judges the command hand back.
func CheckHandBack(job Job, personID string, cmd HandBackCommand) error {
	if err := CheckByHand(job, personID); err != nil {
		return err
	}
	if cmd.Next != AfterHandBackFinished {
		return nil
	}
	tests := job.ByHand.Tests
	switch {
	case tests == nil || tests.Outcome == ByHandTestsOutcomeWanted:
		return refuse(ErrorCodeWrongStep, "The tests have not run on this work yet.")
	case tests.Outcome == ByHandTestsOutcomeFailed && (cmd.Reason == nil || strings.TrimSpace(*cmd.Reason) == ""):
		return refuse(ErrorCodeInvalid, "A test fails. Say why the task is finished.")
	}
	return nil
}

// CheckReportByHand judges what the computer of a person says about their work.
func CheckReportByHand(job Job, personID string, report ByHandReport) error {
	if err := checkHas(job, personID); err != nil {
		return err
	}
	state := job.ByHand.State
	switch {
	case state == ByHandStateStopping && job.BrokeOff == nil:
		return refuse(ErrorCodeWrongStep, "The agent still ends its step.")
	case state == ByHandStateStopping && report.Opened == nil && report.Problem == nil:
		return refuse(ErrorCodeWrongStep, "The folder is not open yet.")
	case report.Saved != nil && *report.Saved && state != ByHandStateHandingBack:
		return refuse(ErrorCodeWrongStep, "The person has not handed this back.")
	case state == ByHandStateWaitsForYes:
		return refuse(ErrorCodeWrongStep, "This was handed back.")
	}
	return nil
}

// HolderOf is the person who has a job now, or nothing.
func HolderOf(j Job) string {
	if j.ByHand != nil && j.ByHand.State != ByHandStateFinished {
		return j.ByHand.PersonId
	}
	if j.PersonId != nil {
		return *j.PersonId
	}
	return ""
}

// CheckAskOwner checks a question to the person who has a job.
func CheckAskOwner(j Job, personID string) (Effect, error) {
	holder := HolderOf(j)
	switch {
	case j.End != nil:
		return "", &Refusal{Code: ErrorCodeWrongStep, Message: "This run has ended."}
	case holder == "":
		return "", &Refusal{Code: ErrorCodeWrongStep, Message: "Nobody has this run yet."}
	case holder == personID:
		return "", &Refusal{Code: ErrorCodeWrongStep, Message: "This run is yours."}
	case HasAsked(j, personID):
		return EffectNothing, nil
	}
	return EffectDone, nil
}

// HasAsked says whether the person has asked the one who has the job now.
func HasAsked(j Job, personID string) bool {
	if j.Asked == nil {
		return false
	}
	for _, q := range *j.Asked {
		if q.PersonId == personID && q.ToId == HolderOf(j) {
			return true
		}
	}
	return false
}
