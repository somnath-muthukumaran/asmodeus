package contracts

// CheckHandOff judges the command hand off. The coding tools are those of the
// computer that has the job, so only its person moves it.
func CheckHandOff(job Job, run StageRun, personID string) error {
	if err := checkRuns(job); err != nil {
		return err
	}
	isTrue := func(b *bool) bool { return b != nil && *b }
	switch {
	case run.Stage == StageKeyRelease || isTrue(job.TestsOnly) || isTrue(job.RulesOnly) || isTrue(job.SettledOnly):
		return refuse(ErrorCodeWrongStep, "No agent works on this.")
	case job.Delivery == 0 || job.PersonId == nil:
		return refuse(ErrorCodeWrongStep, "No agent has begun this yet.")
	case *job.PersonId != personID:
		return refuse(ErrorCodeNotAllowed, "This runs on the computer of somebody else. Only they can move it.")
	case job.ByHand != nil:
		return refuse(ErrorCodeWrongStep, "A person has this now.")
	}
	return nil
}
