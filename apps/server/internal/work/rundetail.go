package work

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// brokeOffTexts say in plain words why a delivery ended.
var brokeOffTexts = map[contracts.BreakReason]string{
	contracts.BreakReasonAsked:           "It stopped to wait for an answer.",
	contracts.BreakReasonCrashed:         "It broke off.",
	contracts.BreakReasonPaused:          "It was paused.",
	contracts.BreakReasonMoved:           "It ended its step, to go on with another model.",
	contracts.BreakReasonStopped:         "It was stopped.",
	contracts.BreakReasonTakenOver:       "A person took it over.",
	contracts.BreakReasonTooManyRequests: "The plan takes no more work at the moment.",
}

var cardMoments = map[contracts.DecisionKind]string{
	contracts.DecisionKindQuestions: "It asked a question.",
	contracts.DecisionKindAccess:    "It asked for access.",
	contracts.DecisionKindStuck:     "It could not go on, and a person was asked.",
	contracts.DecisionKindFile:      "A change of a file waits for a person.",
}

var endTexts = map[contracts.JobEnd]string{
	contracts.JobEndHandedIn:  "It handed in its result.",
	contracts.JobEndCancelled: "It was stopped.",
	contracts.JobEndFailed:    "It broke off too often.",
}

// RunDetail is one run with its checkpoints and main moments, also long after its end.
func (s *Service) RunDetail(who access.Asker, jobID string) (contracts.RunDetail, error) {
	detail := contracts.RunDetail{Moments: []contracts.RunMoment{}, Told: []string{}, Earlier: []string{}}
	st := &step{Tx: onlyReads{s.Store}, Service: s, person: who.Person}
	job, err := store.Get[contracts.Job](st, jobID)
	if err != nil {
		return detail, err
	}
	run, err := store.Get[contracts.StageRun](st, job.StageRunId)
	if err != nil {
		return detail, err
	}
	lines, err := store.List[contracts.CostLine](st, store.Of{})
	if err != nil {
		return detail, err
	}
	lines = slices.DeleteFunc(lines, func(l contracts.CostLine) bool { return l.JobId != jobID })
	row, _, err := st.rowOf(who, job, run, lines)
	if err != nil {
		return detail, err
	}
	detail.Run = row.RunRow
	kept, err := checkpointsOf(st, jobID)
	if err != nil {
		return detail, err
	}
	detail.Checkpoints = shownCheckpoints(kept)
	if err := st.moments(&detail, job, run, kept); err != nil {
		return detail, err
	}
	told, err := s.Briefings(jobID)
	if err != nil {
		return detail, err
	}
	if len(told) > 0 {
		for _, entry := range told[len(told)-1].Entries {
			detail.Told = append(detail.Told, entry.Title)
		}
	}
	detail.Earlier, err = st.earlierJobs(job, run)
	return detail, err
}

func (s *step) moments(detail *contracts.RunDetail, job contracts.Job, run contracts.StageRun, kept []checkpoint) error {
	add := func(kind contracts.RunMomentKind, one contracts.RunMoment) {
		one.Kind = kind
		detail.Moments = append(detail.Moments, one)
	}
	history, err := s.History(contracts.ObjectKindJob, job.Id)
	if err != nil {
		return err
	}
	var broke []contracts.Event
	for _, event := range history {
		switch event.Command {
		case contracts.EventCommandTakeJob:
			if detail.StartedAt == nil {
				first := 1
				detail.StartedAt = &event.At
				add(contracts.RunMomentKindStarted, contracts.RunMoment{At: event.At, Text: "It started.", Delivery: &first})
			}
		case contracts.EventCommand(contracts.CommandNameBrokeOff):
			broke = append(broke, event)
		}
	}
	// Each delivery that broke off changed the job once, in their order.
	for delivery := 1; delivery <= job.Delivery && len(broke) > 0; delivery++ {
		cmd, found, err := keptAs[contracts.BrokeOffCommand](s, job.Id, brokeOffReport(delivery))
		if err != nil {
			return err
		}
		if found {
			add(contracts.RunMomentKindBrokeOff, contracts.RunMoment{At: broke[0].At, Text: brokeOffTexts[cmd.Why], Delivery: &delivery})
			broke = broke[1:]
		}
	}
	for _, one := range kept {
		add(contracts.RunMomentKindCheckpoint, contracts.RunMoment{At: one.At, Text: "Its work was saved.", Delivery: &one.Delivery})
	}
	if job.Moves != nil {
		for _, move := range *job.Moves {
			words, err := s.moveText(move)
			if err != nil {
				return err
			}
			add(contracts.RunMomentKindMoved, contracts.RunMoment{At: move.At, Text: words})
		}
	}
	if job.Messages != nil {
		for _, m := range *job.Messages {
			person, err := store.Get[contracts.Person](s, m.PersonId)
			if err != nil && !notFound(err) {
				return err
			}
			name := person.Name
			if name == "" {
				name = "A person"
			}
			add(contracts.RunMomentKindMessage, contracts.RunMoment{At: m.Time, Text: name + " wrote to the agent.", Message: &m})
		}
	}
	cards, err := decisionsOf(s, run.ItemKind, run.ItemId)
	if err != nil {
		return err
	}
	for _, card := range cards {
		if card.JobId == nil || *card.JobId != job.Id {
			continue
		}
		words, ok := cardMoments[card.Kind]
		if !ok {
			words = "A person was asked to decide."
		}
		add(contracts.RunMomentKindCard, contracts.RunMoment{At: card.CreatedAt, Text: words})
	}
	if job.End != nil {
		add(contracts.RunMomentKindEnded, contracts.RunMoment{At: job.UpdatedAt, Text: endTexts[*job.End]})
	}
	slices.SortStableFunc(detail.Moments, func(a, b contracts.RunMoment) int { return a.At.Compare(b.At) })
	return nil
}

// earlierJobs did the same before: the same task, or else the same stage, copy
// and repository of the item. The latest comes first.
func (s *step) earlierJobs(job contracts.Job, run contracts.StageRun) ([]string, error) {
	jobs, err := store.List[contracts.Job](s, store.Of{})
	if err != nil {
		return nil, err
	}
	runs, err := runsOf(s, run.ItemKind, run.ItemId)
	if err != nil {
		return nil, err
	}
	earlier := []string{}
	for _, one := range jobs {
		if one.Id == job.Id {
			break
		}
		same := job.TaskId != nil && text(one.TaskId) == *job.TaskId
		if job.TaskId == nil {
			same = one.TaskId == nil && text(one.Copy) == text(job.Copy) && text(one.RepositoryId) == text(job.RepositoryId) &&
				slices.ContainsFunc(runs, func(r contracts.StageRun) bool { return r.Id == one.StageRunId && r.Stage == run.Stage })
		}
		if same {
			earlier = append(earlier, one.Id)
		}
	}
	slices.Reverse(earlier)
	return earlier, nil
}
