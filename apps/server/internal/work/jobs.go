package work

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const lease = 2 * time.Minute

func newToken() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// Hash is what is kept of a session or a job token.
func Hash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// TakeJob gives the next job to a computer. It returns nil when there is none.
func (s *Service) TakeJob(ctx context.Context, person contracts.Person, body contracts.TakeJob) (delivery *contracts.JobDelivery, err error) {
	if err := contracts.CheckRunner(body.Versions, versions); err != nil {
		return nil, err
	}
	err = s.do(ctx, person, contracts.EventCommandTakeJob, func(st *step) error {
		job, err := st.nextJob(body)
		if err != nil || job == nil {
			return err
		}
		run, err := store.Get[contracts.StageRun](st, job.StageRunId)
		if err != nil {
			return err
		}
		until := st.Now().UTC().Add(lease)
		job.Delivery, job.Computer, job.LeaseUntil, job.Versions = job.Delivery+1, &body.Computer, &until, versions
		if err := st.save(job); err != nil {
			return err
		}
		if run.State == contracts.StageRunStateWaiting {
			run.State = contracts.StageRunStateRunning
			if run.Reads, err = st.readable(run); err != nil {
				return err
			}
			if err := st.save(&run); err != nil {
				return err
			}
		}
		token := newToken()
		delivery = &contracts.JobDelivery{Job: *job, Token: token}
		return st.SetJobToken(job.Id, Hash(token))
	})
	return delivery, err
}

// readable lists the documents of the item of a stage run, and for a ticket also
// those of its idea. When one of them changes, the result is out of date.
func (s *step) readable(run contracts.StageRun) ([]contracts.DocumentRef, error) {
	documents, err := store.List[contracts.Document](s, of(run.ItemKind, run.ItemId))
	if err != nil {
		return nil, err
	}
	if run.ItemKind == contracts.ItemKindTicket {
		ticket, err := store.Get[contracts.Ticket](s, run.ItemId)
		if err != nil {
			return nil, err
		}
		if ticket.IdeaId != nil {
			above, err := store.List[contracts.Document](s, of(contracts.ItemKindIdea, *ticket.IdeaId))
			if err != nil {
				return nil, err
			}
			documents = append(documents, above...)
		}
	}
	refs := []contracts.DocumentRef{}
	for _, d := range documents {
		refs = append(refs, refOf(d))
	}
	return refs, nil
}

func refOf(d contracts.Document) contracts.DocumentRef {
	return contracts.DocumentRef{DocumentId: d.Id, Version: d.Version, Fingerprint: d.Fingerprint}
}

// nextJob is one that the computer has but does not work on, or else the oldest
// that waits for a computer.
func (s *step) nextJob(body contracts.TakeJob) (*contracts.Job, error) {
	jobs, err := store.List[contracts.Job](s, store.Of{})
	if err != nil {
		return nil, err
	}
	var waiting *contracts.Job
	for _, job := range jobs {
		own := job.Computer != nil && *job.Computer == body.Computer && !slices.Contains(body.Working, job.Id)
		if job.End != nil || !own && (job.Computer != nil || waiting != nil) {
			continue
		}
		paused, err := s.jobPaused(job)
		if err != nil {
			return nil, err
		}
		switch {
		case paused:
		case own:
			return &job, nil
		default:
			waiting = &job
		}
	}
	return waiting, nil
}

// jobPaused looks at the task, the item and the idea of a job.
func (s *step) jobPaused(job contracts.Job) (bool, error) {
	if job.TaskId != nil {
		task, err := load(s, contracts.ItemKindTask, *job.TaskId)
		if err != nil || task.paused() {
			return true, err
		}
	}
	run, err := store.Get[contracts.StageRun](s, job.StageRunId)
	if err != nil {
		return false, err
	}
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil || it.paused() {
		return true, err
	}
	if it.ticket == nil || it.ticket.IdeaId == nil {
		return false, nil
	}
	idea, err := load(s, contracts.ItemKindIdea, *it.ticket.IdeaId)
	return err == nil && idea.paused(), err
}

// delivery is what the runner claims about a job, checked against its token.
func (s *step) delivery(jobID string, number int, token string) (contracts.Job, contracts.Delivery, error) {
	job, err := store.Get[contracts.Job](s, jobID)
	if err != nil {
		return job, contracts.Delivery{}, err
	}
	kept, err := s.JobToken(jobID)
	fits := token != "" && subtle.ConstantTimeCompare(kept, Hash(token)) == 1
	return job, contracts.Delivery{Number: number, TokenFits: fits}, err
}

// Renew keeps a job for longer.
func (s *Service) Renew(ctx context.Context, person contracts.Person, jobID, token string, body contracts.RenewJob) (job contracts.Job, err error) {
	// Events know no command of their own for this.
	err = s.do(ctx, person, contracts.EventCommandTakeJob, func(st *step) error {
		var delivery contracts.Delivery
		if job, delivery, err = st.delivery(jobID, body.Delivery, token); err != nil {
			return err
		}
		effect, err := contracts.CheckRenew(job, delivery, body.Versions, versions)
		if err != nil || effect != contracts.EffectDone {
			return err
		}
		until := st.Now().UTC().Add(lease)
		job.LeaseUntil = &until
		return st.save(&job)
	})
	return job, err
}

// HandIn takes the result of a job.
func (s *Service) HandIn(ctx context.Context, person contracts.Person, token string, cmd contracts.HandInCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameHandIn, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		job, delivery, err := st.delivery(cmd.JobId, cmd.Delivery, token)
		if err != nil {
			return none, err
		}
		effect, err := contracts.CheckHandIn(job, delivery, cmd, versions)
		if err != nil {
			return none, err
		}
		var voided []string
		if effect == contracts.EffectDone {
			if voided, err = st.takeResult(&job, cmd); err != nil {
				return none, err
			}
		}
		return contracts.CommandAnswer{
			Effect: effect, Object: contracts.ObjectKindJob, Id: job.Id, Revision: job.Revision,
			OutOfDate: &job.OutOfDate, VoidedDecisionIds: voided,
		}, nil
	})
}

// takeResult returns the decisions that are no longer valid.
func (s *step) takeResult(job *contracts.Job, cmd contracts.HandInCommand) ([]string, error) {
	end := contracts.JobEndHandedIn
	job.End, job.ResultCommit = &end, cmd.Commit
	if err := s.save(job); err != nil {
		return nil, err
	}
	report, err := json.Marshal(cmd)
	if err != nil {
		return nil, err
	}
	if err := s.KeepReport(job.Id, cmd.Delivery, report); err != nil {
		return nil, err
	}
	run, err := store.Get[contracts.StageRun](s, job.StageRunId)
	if err != nil {
		return nil, err
	}
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return nil, err
	}
	var voided []string
	changed := false
	if !slices.ContainsFunc(jobs, func(j contracts.Job) bool { return j.End == nil }) && run.State == contracts.StageRunStateRunning {
		run.State, changed = contracts.StageRunStateChecking, true
	}
	// An out of date result stays in the report, so that it never replaces the
	// text of a person.
	if !job.OutOfDate {
		for _, handed := range cmd.Documents {
			ref, err := s.writeHanded(run, handed)
			if err != nil {
				return nil, err
			}
			ids, err := s.outdate(ref, run.Id)
			if err != nil {
				return nil, err
			}
			voided = append(voided, ids...)
			run.Wrote = slices.DeleteFunc(run.Wrote, func(r contracts.DocumentRef) bool { return r.DocumentId == ref.DocumentId })
			run.Wrote, changed = append(run.Wrote, ref), true
		}
	}
	if !changed {
		return nil, nil
	}
	return voided, s.save(&run)
}

func (s *step) writeHanded(run contracts.StageRun, handed contracts.HandedDocument) (contracts.DocumentRef, error) {
	var none contracts.DocumentRef
	documents, err := store.List[contracts.Document](s, of(run.ItemKind, run.ItemId))
	if err != nil {
		return none, err
	}
	var document contracts.Document
	if i := slices.IndexFunc(documents, func(d contracts.Document) bool { return d.Type == handed.Type }); i >= 0 {
		document = documents[i]
		version, err := contracts.CheckChangeDocument(document, document.Revision)
		if err != nil {
			return none, err
		}
		write(&document, version, handed.Content)
	} else {
		number, err := s.numberOf(run.ItemKind, run.ItemId)
		if err != nil {
			return none, err
		}
		document = contracts.Document{
			ItemKind: run.ItemKind, ItemId: run.ItemId, Type: handed.Type, Version: 1,
			File: number + "/" + string(handed.Type) + ".md", State: contracts.DocumentStateWriting,
		}
		write(&document, 1, handed.Content)
	}
	document.Facts = handed.Facts
	if document.Facts == nil {
		document.Facts = []contracts.Fact{}
	}
	if err := s.save(&document); err != nil {
		return none, err
	}
	return refOf(document), nil
}

func (s *step) numberOf(kind contracts.ItemKind, id string) (string, error) {
	it, err := load(s, kind, id)
	if err != nil {
		return "", err
	}
	switch kind {
	case contracts.ItemKindIdea:
		return it.idea.Number, nil
	case contracts.ItemKindTicket:
		return it.ticket.Number, nil
	}
	return it.task.Number, nil
}

// Ask opens a card with a question of an agent.
func (s *Service) Ask(ctx context.Context, person contracts.Person, token string, cmd contracts.AskCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameAsk, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		return st.openCard(cmd.JobId, cmd.Delivery, token, contracts.Decision{
			Kind: contracts.DecisionKindQuestions, Question: cmd.Question, Reason: cmd.Reason, Facts: []string{},
		})
	})
}

// Blocked opens a card that says an agent cannot go on.
func (s *Service) Blocked(ctx context.Context, person contracts.Person, token string, cmd contracts.BlockedCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameBlocked, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		return st.openCard(cmd.JobId, cmd.Delivery, token, contracts.Decision{
			Kind: contracts.DecisionKindStuck, Question: "The agent cannot go on. What now?", Reason: cmd.Reason, Facts: cmd.Tried,
		})
	})
}

func (s *step) openCard(jobID string, number int, token string, card contracts.Decision) (contracts.CommandAnswer, error) {
	var none contracts.CommandAnswer
	job, delivery, err := s.delivery(jobID, number, token)
	if err != nil {
		return none, err
	}
	run, err := store.Get[contracts.StageRun](s, job.StageRunId)
	if err != nil {
		return none, err
	}
	cards, err := decisionsOf(s, run.ItemKind, run.ItemId)
	if err != nil {
		return none, err
	}
	existing, err := contracts.CheckAsk(job, delivery, card.Kind, cards)
	if err != nil {
		return none, err
	}
	if existing != nil {
		return cardAnswer(contracts.EffectNothing, *existing), nil
	}
	i := slices.IndexFunc(s.defaults.Decisions.Decisions, func(d contracts.DecisionDefault) bool { return d.Key == card.Kind })
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return none, err
	}
	appID, err := it.appID(s)
	if err != nil {
		return none, err
	}
	rule := s.defaults.Decisions.Decisions[i]
	card.Rule, card.MayDecide = rule.Rule, rule.Roles
	card.ItemKind, card.ItemId, card.AppId, card.JobId = contracts.ObjectKind(run.ItemKind), run.ItemId, &appID, &job.Id
	card.Versions, card.Commits, card.Signatures = []contracts.DocumentRef{}, []contracts.RepositoryCommit{}, []contracts.Signature{}
	card.AfterYes, card.AfterNo = "The agent goes on with your answer.", "The work stays as it is."
	card.State = contracts.DecisionStateWaiting
	if err := s.save(&card); err != nil {
		return none, err
	}
	return cardAnswer(contracts.EffectDone, card), nil
}
