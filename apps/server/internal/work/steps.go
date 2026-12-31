package work

import (
	"context"
	"encoding/json"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	mostStepsSent = 200
	stepsAtOnce   = 1000
	longestStep   = 20000
	// batchSize is where the steps of one request are kept in one more value.
	batchSize = 4 << 20
	// defaultLogTime is how long logs are kept until somebody says otherwise.
	defaultLogTime = "90 days"
)

// batch is what the index says about steps that were kept together.
type batch struct {
	// Last is the number of its last step.
	Last int       `json:"last"`
	At   time.Time `json:"at"`
}

func stepsKey(jobID string) string { return "steps/" + jobID }
func indexKey(jobID string) string { return "steps-index/" + jobID }

// keptSteps says how many batches a job has, and the latest of them.
func keptSteps(r store.Reader, jobID string) (count int, latest batch, err error) {
	if count, err = lastKept(r, indexKey(jobID)); err != nil || count == 0 {
		return count, latest, err
	}
	latest, _, err = keptAs[batch](r, indexKey(jobID), count)
	return count, latest, err
}

// KeepSteps adds steps to the log of a run. Steps that are kept already are left
// out, so that they can be sent again.
func (s *Service) KeepSteps(ctx context.Context, person contracts.Person, jobID, token string,
	body contracts.NewRunSteps) (kept contracts.RunStepsKept, err error) {
	// Nothing is saved as an object, so no event wakes the open pages.
	err = s.do(ctx, person, contracts.EventCommandTakeJob, func(st *step) error {
		job, err := st.running(jobID, body.Delivery, token)
		if err != nil {
			return err
		}
		if !isDelivery(body.Delivery, job.Delivery) {
			return invalid("Name the delivery.")
		}
		if len(body.Steps) > mostStepsSent {
			return invalid("Send at most " + strconv.Itoa(mostStepsSent) + " steps at once.")
		}
		count, latest, err := keptSteps(st, jobID)
		if err != nil {
			return err
		}
		upTo := latest.Last
		var steps []json.RawMessage
		size := 0
		write := func() error {
			if len(steps) == 0 {
				return nil
			}
			count++
			encoded, err := json.Marshal(steps)
			if err != nil {
				return err
			}
			if err := st.KeepReport(stepsKey(jobID), count, encoded); err != nil {
				return err
			}
			index, err := json.Marshal(batch{Last: upTo, At: st.Now().UTC()})
			if err != nil {
				return err
			}
			steps, size = nil, 0
			return st.KeepReport(indexKey(jobID), count, index)
		}
		for _, one := range body.Steps {
			if one.Number >= 1 && one.Number <= latest.Last {
				continue
			}
			if one.Number != upTo+1 {
				return invalid("The steps have to follow each other. Kept up to " + strconv.Itoa(latest.Last) + ".")
			}
			if !isDelivery(one.Delivery, job.Delivery) {
				return invalid("A step names a delivery that there was not.")
			}
			if utf8.RuneCountInString(one.Text) > longestStep || utf8.RuneCountInString(text(one.Output)) > longestStep {
				return invalid("A step is too long.")
			}
			one.Text = cover(one.Text)
			if one.Output != nil {
				covered := cover(*one.Output)
				one.Output = &covered
			}
			encoded, err := json.Marshal(one)
			if err != nil {
				return err
			}
			if size+len(encoded) > batchSize {
				if err := write(); err != nil {
					return err
				}
			}
			steps, size, upTo = append(steps, encoded), size+len(encoded), one.Number
		}
		kept.UpTo = upTo
		return write()
	})
	return kept, err
}

// keptFor reads how long logs are kept, such as “90 days” or “1 year”. Zero
// means that it is not known, and nothing is held back.
func keptFor(logTime string) time.Duration {
	number, unit, _ := strings.Cut(strings.TrimSpace(logTime), " ")
	n, err := strconv.Atoi(number)
	if err != nil || n <= 0 {
		return 0
	}
	switch strings.TrimSuffix(unit, "s") {
	case "day":
		return time.Duration(n) * 24 * time.Hour
	case "year":
		return time.Duration(n) * 365 * 24 * time.Hour
	}
	return 0
}

// Steps reads the log of a run after a number, up to a thousand steps.
func (s *Service) Steps(jobID string, after int) (contracts.RunSteps, error) {
	found := contracts.RunSteps{Steps: []contracts.RunStep{}}
	r := s.Store
	count, latest, err := keptSteps(r, jobID)
	if err != nil || count == 0 {
		return found, err
	}
	org, known, err := organisation(&step{Tx: onlyReads{r}, Service: s})
	if err != nil {
		return found, err
	}
	logTime := string(defaultLogTime)
	if known && org.LogTime != "" {
		logTime = string(org.LogTime)
	}
	if keep := keptFor(logTime); keep > 0 && s.Now().Sub(latest.At) > keep {
		deleted := true
		found.Deleted = &deleted
		return found, nil
	}
	if after >= latest.Last {
		return found, nil
	}
	// The first batch that holds a later step.
	first := 1 + sort.Search(count, func(i int) bool {
		one, _, failed := keptAs[batch](r, indexKey(jobID), i+1)
		if failed != nil {
			err = failed
		}
		return one.Last > after
	})
	if err != nil {
		return found, err
	}
	for n := first; n <= count && len(found.Steps) < stepsAtOnce; n++ {
		steps, _, err := keptAs[[]contracts.RunStep](r, stepsKey(jobID), n)
		if err != nil {
			return found, err
		}
		for _, one := range steps {
			if one.Number > after && len(found.Steps) < stepsAtOnce {
				found.Steps = append(found.Steps, one)
			}
		}
	}
	found.More = len(found.Steps) > 0 && found.Steps[len(found.Steps)-1].Number < latest.Last
	return found, nil
}
