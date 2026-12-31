package work

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const lease = 2 * time.Minute

// NewToken is a secret that nobody can guess.
func NewToken() string {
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
		job.PersonId, job.BrokeOff = &person.Id, nil
		if run.Stage == contracts.StageKeyRelease && !withoutAgent(*job) {
			// Other merges have moved main since this job was made.
			it, err := load(st, run.ItemKind, run.ItemId)
			if err != nil {
				return err
			}
			app, err := it.appID(st)
			if err != nil {
				return err
			}
			if job.StartCommits, err = st.startCommits(run, app); err != nil {
				return err
			}
		}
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
			if err := st.releaseOf(run); err != nil {
				return err
			}
		}
		if job.TaskId != nil {
			if err := st.engine().setTask(*job.TaskId, contracts.TaskStateWorking); err != nil {
				return err
			}
		}
		token := NewToken()
		delivery = &contracts.JobDelivery{Job: *job, StageRun: run, Token: token}
		return st.SetJobToken(job.Id, Hash(token))
	})
	return delivery, err
}

// priority puts work that was started first: merging, review and test, build,
// plan, then new work.
func priority(stage contracts.StageKey) int {
	switch stage {
	case contracts.StageKeyRelease:
		return 0
	case contracts.StageKeyReview, contracts.StageKeyTesting:
		return 1
	case contracts.StageKeyBuild, contracts.StageKeyTests:
		return 2
	case contracts.StageKeyPlan:
		return 3
	}
	return 4
}

// waiting is a job with what decides when it is given out.
type waiting struct {
	job    contracts.Job
	run    contracts.StageRun
	app    string
	paused bool
	urgent bool
	// hidden from the person who asks.
	hidden bool
}

// nextJob is one that the computer has but does not work on, or else the most
// urgent one that waits for a computer. A job that waits for a card is not given
// out, and holds no place.
func (s *step) nextJob(body contracts.TakeJob) (*contracts.Job, error) {
	who, err := s.asker()
	if err != nil {
		return nil, err
	}
	// While a plan is used up, the work that waits for it is not given out.
	planUsed := who.Person.Tools != nil && slices.ContainsFunc(*who.Person.Tools,
		func(t contracts.ToolHere) bool { return usedUpNow(t, s.Now()) })
	jobs, err := store.List[contracts.Job](s, store.Of{})
	if err != nil {
		return nil, err
	}
	places := map[string]int{}
	given := map[string]contracts.Job{}
	var queue []waiting
	apps := map[string]contracts.App{}
	for _, job := range jobs {
		if job.End != nil {
			continue
		}
		run, err := store.Get[contracts.StageRun](s, job.StageRunId)
		if err != nil {
			return nil, err
		}
		it, err := load(s, run.ItemKind, run.ItemId)
		if err != nil {
			return nil, err
		}
		app, err := it.appID(s)
		if err != nil {
			return nil, err
		}
		if _, known := apps[app]; !known {
			if apps[app], err = store.Get[contracts.App](s, app); err != nil {
				return nil, err
			}
		}
		// Nobody has said yes to the first work: nothing of the app is given out,
		// also not what a computer had before, and it holds no place.
		if isTrue(apps[app].AskBeforeWork) {
			continue
		}
		if because, err := s.waitsForBase(apps[app], it); err != nil {
			return nil, err
		} else if because != "" {
			continue
		}
		held, err := s.held(it, job)
		if err != nil {
			return nil, err
		}
		if held || withPerson(job) || isTrue(job.WaitsForPlan) && planUsed {
			continue
		}
		if waits, err := s.taskWaits(job, run); err != nil {
			return nil, err
		} else if waits {
			continue
		}
		paused, err := s.jobPaused(job, it)
		if err != nil {
			return nil, err
		}
		// Paused work makes room. Work that broke off keeps its place, because
		// started work goes first.
		if job.Computer != nil && !paused {
			places[app]++
			given[job.Id] = job
		}
		// The computer of a person gets nothing that the person may not see. It
		// still holds its place for the others.
		err = who.See(contracts.ObjectKind(run.ItemKind), run.ItemId)
		if err != nil && !access.Refused(err) {
			return nil, err
		}
		urgent, err2 := s.urgent(it)
		if err2 != nil {
			return nil, err2
		}
		queue = append(queue, waiting{job, run, app, paused, urgent, err != nil})
	}
	// While a ticket is only partly in main, nothing else is merged there.
	half := map[string]string{}
	for _, w := range queue {
		if _, known := half[w.app]; known || w.run.Stage != contracts.StageKeyRelease {
			continue
		}
		if half[w.app], err = halfwayIn(s, w.app); err != nil {
			return nil, err
		}
	}
	queue = slices.DeleteFunc(oneMerge(queue, apps, half), func(w waiting) bool { return w.hidden })
	slices.SortStableFunc(queue, func(a, b waiting) int {
		if a.urgent != b.urgent {
			if a.urgent {
				return -1
			}
			return 1
		}
		return priority(a.run.Stage) - priority(b.run.Stage)
	})
	org, _, err := organisation(s)
	if err != nil {
		return nil, err
	}
	// mine is only counted when something limits it.
	mine := -1
	var money *ledger
	// affordable asks for money where a job does not fit in a limit.
	affordable := func(job contracts.Job) (bool, error) {
		if money == nil {
			if money, err = s.ledger(); err != nil {
				return false, err
			}
			if err := money.reserve(); err != nil {
				return false, err
			}
		}
		short, run, err := money.fits(job)
		if err != nil || short == nil {
			return err == nil, err
		}
		return false, s.engine().askForMoney(run, *short)
	}
	for _, w := range queue {
		own := w.job.Computer != nil && *w.job.Computer == body.Computer && !slices.Contains(body.Working, w.job.Id)
		if own && !w.paused {
			if ok, err := affordable(w.job); ok || err != nil {
				return &w.job, err
			}
		}
	}
	for _, w := range queue {
		if w.job.Computer != nil || w.paused {
			continue
		}
		if isTrue(w.job.SettledOnly) {
			// A person waits for it, and no agent works on it.
			return &w.job, nil
		}
		app := apps[w.app]
		copies := w.run.Strategy.CopiesAtOnce
		copies = lower(copies, app.Limits, func(l contracts.Limits) *int { return l.CopiesAtOnce })
		ofPerson := func(l contracts.Limits) *int { return l.AgentsPerPerson }
		most := lower(lower(math.MaxInt, org.Limits, ofPerson), app.Limits, ofPerson)
		if places[w.app] >= copies {
			continue
		}
		if most < math.MaxInt {
			if mine < 0 {
				mine = s.agentsOf(given)
			}
			if mine >= most {
				continue
			}
		}
		if ok, err := affordable(w.job); ok || err != nil {
			return &w.job, err
		}
	}
	return nil, nil
}

// urgent work goes before all other work. A ticket is as urgent as its idea.
func (s *step) urgent(it item) (bool, error) {
	if it.idea != nil {
		return isTrue(it.idea.Urgent), nil
	}
	if it.ticket == nil || isTrue(it.ticket.Urgent) || it.ticket.IdeaId == nil {
		return it.ticket != nil && isTrue(it.ticket.Urgent), nil
	}
	idea, err := store.Get[contracts.Idea](s, *it.ticket.IdeaId)
	return isTrue(idea.Urgent), err
}

// oneMerge leaves only one ticket of each app to be merged or taken back: the one
// that a computer has, or that has begun, or that a person put first, or that came
// first. Each one is tested with the main that it lands on. half names the run of
// an app that nothing may go before.
func oneMerge(queue []waiting, apps map[string]contracts.App, half map[string]string) []waiting {
	rank := func(w waiting) int {
		switch {
		case w.job.Computer != nil:
			return 0
		case w.run.State == contracts.StageRunStateRunning:
			return 1
		}
		return 2
	}
	// A check of a conflict that a person settled moves nothing.
	merges := func(w waiting) bool {
		return w.run.Stage == contracts.StageKeyRelease && !w.paused && !isTrue(w.job.SettledOnly)
	}
	first := map[string]waiting{}
	for _, w := range queue {
		if !merges(w) {
			continue
		}
		if run := half[w.app]; run != "" && run != w.run.Id {
			continue
		}
		place := func(w waiting) int { return placeIn(apps[w.app], w.run.ItemId) }
		if before, ok := first[w.app]; !ok || rank(w) < rank(before) || rank(w) == rank(before) && place(w) < place(before) {
			first[w.app] = w
		}
	}
	return slices.DeleteFunc(queue, func(w waiting) bool {
		return merges(w) && w.job.StageRunId != first[w.app].job.StageRunId
	})
}

func lower(value int, limits *contracts.Limits, of func(contracts.Limits) *int) int {
	if limits == nil || of(*limits) == nil {
		return value
	}
	return min(value, *of(*limits))
}

// agentsOf counts the jobs that this person works on.
func (s *step) agentsOf(given map[string]contracts.Job) (mine int) {
	for _, job := range given {
		if text(job.PersonId) == s.person.Id {
			mine++
		}
	}
	return mine
}

func (s *step) held(it item, job contracts.Job) (bool, error) {
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return false, err
	}
	for _, c := range cards {
		if c.JobId == nil || *c.JobId != job.Id {
			continue
		}
		if wait, err := unsettled(s, c); err != nil || wait {
			return wait, err
		}
	}
	return false, nil
}

// jobPaused looks at the organisation and the app, and at the task, the item and
// the idea of a job.
func (s *step) jobPaused(job contracts.Job, it item) (bool, error) {
	if org, _, err := organisation(s); err != nil || org.AgentsPaused != nil {
		return true, err
	}
	if archived, err := s.archived(it); err != nil || archived {
		return true, err
	}
	if job.TaskId != nil {
		task, err := load(s, contracts.ItemKindTask, *job.TaskId)
		if err != nil || task.paused() {
			return true, err
		}
	}
	if it.paused() {
		return true, nil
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

// Renew keeps a job for longer. Runners ask every few seconds, so the lease is
// only written when half of it is over.
func (s *Service) Renew(ctx context.Context, person contracts.Person, jobID, token string,
	body contracts.RenewJob) (kept contracts.JobKept, err error) {
	// Events know no command of their own for this.
	err = s.do(ctx, person, contracts.EventCommandTakeJob, func(st *step) error {
		job, delivery, err := st.delivery(jobID, body.Delivery, token)
		if err != nil {
			return err
		}
		effect, err := contracts.CheckRenew(job, delivery, body.Versions, versions)
		if err != nil {
			return err
		}
		run, err := store.Get[contracts.StageRun](st, job.StageRunId)
		if err != nil {
			return err
		}
		it, err := load(st, run.ItemKind, run.ItemId)
		if err != nil {
			return err
		}
		if kept.Paused, err = st.jobPaused(job, it); err != nil {
			return err
		}
		now := st.Now().UTC()
		if err := st.keepDraft(run, job, body.Draft); err != nil {
			return err
		}
		read := effect == contracts.EffectDone && st.markRead(&job, body.Read)
		// A request that arrives late does not bring back the lease of a delivery
		// that broke off.
		if effect == contracts.EffectDone && !kept.Paused && job.BrokeOff == nil &&
			(job.LeaseUntil == nil || job.LeaseUntil.Sub(now) < lease/2) {
			until := now.Add(lease)
			job.LeaseUntil, read = &until, true
		}
		if effect == contracts.EffectDone && body.WorksOn != nil {
			// The same tool goes on in the same chat.
			_, moved := st.worksOn(&job, *body.WorksOn, func(string) bool { return false }, true)
			read = read || moved
		}
		if read {
			if err := st.save(&job); err != nil {
				return err
			}
		}
		kept.Job = job
		return nil
	})
	if err == nil {
		s.hear(kept.Job, body)
	}
	return kept, err
}

// BrokeOff takes the message that a delivery ended without a result.
func (s *Service) BrokeOff(ctx context.Context, person contracts.Person, token string,
	cmd contracts.BrokeOffCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameBrokeOff, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		job, delivery, err := st.delivery(cmd.JobId, cmd.Delivery, token)
		if err != nil {
			return none, err
		}
		effect, err := contracts.CheckBrokeOff(job, delivery, cmd)
		if err != nil {
			return none, err
		}
		if effect == contracts.EffectDone {
			if err := st.breakOff(&job, token, cmd); err != nil {
				return none, err
			}
		}
		return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKindJob, Id: job.Id, Revision: job.Revision}, nil
	})
}

// brokeOffReport is where the message about a delivery is kept. It stays apart
// from the result, which the same delivery may still hand in.
func brokeOffReport(delivery int) int { return -delivery }

func (s *step) breakOff(job *contracts.Job, token string, cmd contracts.BrokeOffCommand) error {
	// A job that has ended may say this more than once. The first one is kept.
	first, err := s.Report(job.Id, brokeOffReport(cmd.Delivery))
	if err != nil {
		return err
	}
	if first == nil {
		report, err := json.Marshal(cmd)
		if err != nil {
			return err
		}
		if err := s.KeepReport(job.Id, brokeOffReport(cmd.Delivery), report); err != nil {
			return err
		}
	}
	if err := s.spend(*job, cmd.Delivery, cmd.Usage, true); err != nil {
		return err
	}
	if job.End != nil {
		return nil
	}
	job.BrokeOff, job.LeaseUntil = &cmd.Why, nil
	if cmd.Handover != nil {
		job.Handover = optionalText(cover(*cmd.Handover))
	}
	if cmd.Why == contracts.BreakReasonCrashed {
		job.Crashes++
	}
	if err := s.save(job); err != nil {
		return err
	}
	if cmd.Why != contracts.BreakReasonCrashed || job.Crashes <= contracts.CrashesAllowed {
		return nil
	}
	facts, err := s.crashes(*job)
	if err != nil {
		return err
	}
	_, err = s.jobCard(job.Id, cmd.Delivery, token, contracts.TaskStateStuck, crashText, contracts.Decision{
		Kind: contracts.DecisionKindStuck, Facts: facts, Tried: shownTries(crashTries(facts)), Options: &stuckOptions,
	})
	return err
}

// crashes says what happened each time since a person last looked, oldest first.
func (s *step) crashes(job contracts.Job) ([]string, error) {
	facts := []string{}
	for delivery := job.Delivery; delivery > 0 && len(facts) < job.Crashes; delivery-- {
		body, err := s.Report(job.Id, brokeOffReport(delivery))
		if err != nil {
			return nil, err
		}
		if body == nil {
			continue
		}
		var cmd contracts.BrokeOffCommand
		if err := json.Unmarshal(body, &cmd); err != nil {
			return nil, err
		}
		if cmd.Why == contracts.BreakReasonCrashed {
			facts = append(facts, cmd.Reason)
		}
	}
	slices.Reverse(facts)
	return facts, nil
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

// checkHanded refuses a result that leaves out what its stage has to save.
func checkHanded(run contracts.StageRun, job contracts.Job, cmd contracts.HandInCommand) error {
	kind, writes := stageDocument[run.Stage]
	if !writes || withoutAgent(job) || run.Stage == contracts.StageKeyTests || job.Copy != nil && *job.Copy == copyReader {
		return nil
	}
	if !slices.ContainsFunc(cmd.Documents, func(d contracts.HandedDocument) bool { return d.Type == kind }) {
		return invalid("This stage hands in the document “" + string(kind) + "”.")
	}
	if run.Stage == contracts.StageKeySlicing && cmd.Tickets == nil {
		return invalid("A split hands in its tickets.")
	}
	if run.Stage == contracts.StageKeyPlan && (cmd.Tasks == nil) == (cmd.Batch == nil) {
		return invalid("A ticket plan hands in its tasks, or how the places of one change are found.")
	}
	return nil
}

// checkCommit refuses a merge that says both that it failed and that it moved
// main. Any other work on code always has a commit.
func checkCommit(run contracts.StageRun, job contracts.Job, cmd contracts.HandInCommand) error {
	if job.RepositoryId == nil {
		return nil
	}
	failed := slices.ContainsFunc(cmd.Checks, func(c contracts.CheckResult) bool { return c.Outcome == contracts.CheckOutcomeFailed })
	switch {
	case run.Stage != contracts.StageKeyRelease && cmd.Commit == nil:
		return invalid("This job changes a repository, so it needs a commit.")
	case run.Stage == contracts.StageKeyRelease && isTrue(job.SettledOnly) && cmd.Commit != nil:
		return invalid("A check saves nothing, so it has no commit.")
	case run.Stage == contracts.StageKeyRelease && failed && cmd.Commit != nil:
		return invalid("A merge that failed has no commit.")
	}
	return nil
}

// takeResult returns the decisions that are no longer valid.
func (s *step) takeResult(job *contracts.Job, cmd contracts.HandInCommand) ([]string, error) {
	run, err := store.Get[contracts.StageRun](s, job.StageRunId)
	if err != nil {
		return nil, err
	}
	if err := checkCommit(run, *job, cmd); err != nil {
		return nil, err
	}
	if err := s.withoutBaseRules(run, &cmd); err != nil {
		return nil, err
	}
	if !job.OutOfDate {
		if err := checkHanded(run, *job, cmd); err != nil {
			return nil, err
		}
		if err := s.checkProof(run, *job, cmd); err != nil {
			return nil, err
		}
	}
	if !job.OutOfDate {
		if err := s.keepBaseRecipe(run, cmd); err != nil {
			return nil, err
		}
	}
	end := contracts.JobEndHandedIn
	job.End, job.ResultCommit, job.BrokeOff = &end, cmd.Commit, nil
	if withPerson(*job) {
		// The agent was ready before the person had the folder.
		job.ByHand = nil
	}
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
	if err := s.spend(*job, cmd.Delivery, cmd.Usage, false); err != nil {
		return nil, err
	}
	if err := s.missed(run, *job, orNone(cmd.NotFound)); err != nil {
		return nil, err
	}
	if job.Copy == nil && run.Draft != nil {
		run.Draft = nil
		if err := s.save(&run); err != nil {
			return nil, err
		}
	}
	// An out of date result stays in the report, so that it never replaces the
	// text of a person.
	var voided []string
	if !job.OutOfDate {
		for _, handed := range cmd.Documents {
			if handed, err = s.assumed(run, handed); err != nil {
				return nil, err
			}
			if handed, err = s.keepOwn(run, handed); err != nil {
				return nil, err
			}
			ref, err := s.writeDocument(run.ItemKind, run.ItemId, handed)
			if err != nil {
				return nil, err
			}
			document, err := store.Get[contracts.Document](s, ref.DocumentId)
			if err != nil {
				return nil, err
			}
			ids, err := s.outdate(document, run.Id)
			if err != nil {
				return nil, err
			}
			voided = append(voided, ids...)
			run.Wrote = slices.DeleteFunc(run.Wrote, func(r contracts.DocumentRef) bool { return r.DocumentId == ref.DocumentId })
			run.Wrote = append(run.Wrote, ref)
		}
		if len(cmd.Documents) > 0 {
			if err := s.save(&run); err != nil {
				return nil, err
			}
		}
		if run.Stage == contracts.StageKeyScreens && cmd.Drawn != nil && len(*cmd.Drawn) > 0 {
			idea, err := store.Get[contracts.Idea](s, run.ItemId)
			if err != nil {
				return nil, err
			}
			// The engine goes on below, once the whole result is kept.
			_, changed, _, err := s.draw(idea, *cmd.Drawn, contracts.Drawing{JobId: &job.Id})
			if err != nil {
				return nil, err
			}
			ids, err := s.voidScreens(changed)
			if err != nil {
				return nil, err
			}
			voided = append(voided, ids...)
		}
		ids, err := s.engine().record(run, *job, cmd)
		if err != nil {
			return nil, err
		}
		voided = append(voided, ids...)
	}
	return voided, s.advance(run.ItemKind, run.ItemId)
}

// record keeps what a result says about the item: code, risks and screens.
func (s *step) record(run contracts.StageRun, job contracts.Job, cmd contracts.HandInCommand) ([]string, error) {
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return nil, err
	}
	if it.idea != nil {
		if cmd.ScreensChange != nil {
			it.idea.ScreensChange = cmd.ScreensChange
			return nil, s.save(it.idea)
		}
		return nil, nil
	}
	if err := s.proposeTickets(it, cmd); err != nil {
		return nil, err
	}
	if err := s.keepLeftOut(it, job, cmd); err != nil {
		return nil, err
	}
	if job.TaskId != nil && len(failures([]report{{HandInCommand: cmd}})) == 0 {
		if err := s.setTask(*job.TaskId, contracts.TaskStateDone); err != nil {
			return nil, err
		}
	}
	var voided []string
	changed := false
	if cmd.Commit != nil && job.RepositoryId != nil && run.Stage != contracts.StageKeyRelease {
		for i, r := range it.ticket.Repositories {
			if r.RepositoryId != *job.RepositoryId || r.Commit != nil && *r.Commit == *cmd.Commit {
				continue
			}
			if run.Stage == contracts.StageKeyTests {
				// What the tests were written on: the start, or earlier work.
				start := text(r.Commit)
				for _, c := range job.StartCommits {
					if start == "" && c.RepositoryId == r.RepositoryId {
						start = c.Commit
					}
				}
				if err := s.keep(startKey(job.Id), start); err != nil {
					return nil, err
				}
			}
			it.ticket.Repositories[i].Commit, changed = cmd.Commit, true
			cards, err := decisionsOf(s, it.kind, it.id())
			if err != nil {
				return nil, err
			}
			ids, err := s.void(contracts.VoidedByCommit(cards, contracts.RepositoryCommit{RepositoryId: r.RepositoryId, Commit: *cmd.Commit}))
			if err != nil {
				return nil, err
			}
			voided = append(voided, ids...)
		}
	}
	bigger := false
	if cmd.Risks != nil {
		for _, risk := range *cmd.Risks {
			bigger = true
			if !slices.Contains(it.ticket.Risks, risk) {
				it.ticket.Risks, changed = append(it.ticket.Risks, risk), true
			}
		}
	}
	if changed {
		if err := s.save(it.ticket); err != nil {
			return nil, err
		}
	}
	if bigger && it.ticket.Path != nil && *it.ticket.Path == contracts.TicketPathQuickFix {
		cards, err := decisionsOf(s, it.kind, it.id())
		if err != nil || slices.ContainsFunc(cards, func(c contracts.Decision) bool { return c.Kind == contracts.DecisionKindIdea }) {
			return voided, err
		}
		if _, err := s.openCard(it, contracts.Decision{Kind: contracts.DecisionKindIdea}, biggerText); err != nil {
			return nil, err
		}
	}
	return voided, nil
}

// Ask opens a card with a question of an agent.
func (s *Service) Ask(ctx context.Context, person contracts.Person, token string, cmd contracts.AskCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameAsk, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		card := contracts.Decision{Kind: contracts.DecisionKindQuestions, Question: cmd.Question, Reason: cmd.Reason}
		if cmd.Questions != nil {
			card.Questions = askedOf(*cmd.Questions)
		}
		texts := questionText
		if cmd.Access != nil {
			card.Kind, texts = contracts.DecisionKindAccess, accessText
			// Protected files and written tests stay closed for agents, also after a yes.
			if cmd.Access.Kind == "file" {
				card.Kind, texts = contracts.DecisionKindFile, fileText
				card.Question = "Will you change “" + cmd.Access.What + "” yourself?"
			}
		}
		answer, err := st.jobCard(cmd.JobId, cmd.Delivery, token, contracts.TaskStateWaiting, texts, card)
		if err != nil || cmd.Access == nil || answer.Effect != contracts.EffectDone {
			return answer, err
		}
		wish, err := json.Marshal(cmd.Access)
		if err != nil {
			return answer, err
		}
		return answer, st.KeepReport(wishKey(answer.Id), 0, wish)
	})
}

// askedOf are the questions of an agent without secrets, each in one line.
func askedOf(questions []contracts.AgentQuestion) *[]contracts.AgentQuestion {
	line := func(text string) string { return strings.Join(strings.Fields(cover(text)), " ") }
	all := make([]contracts.AgentQuestion, len(questions))
	for i, q := range questions {
		all[i] = contracts.AgentQuestion{Text: line(q.Text), Answers: make([]string, len(q.Answers))}
		for j, a := range q.Answers {
			all[i].Answers[j] = line(a)
		}
	}
	return &all
}

// Blocked opens a card that says an agent cannot go on.
func (s *Service) Blocked(ctx context.Context, person contracts.Person, token string, cmd contracts.BlockedCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameBlocked, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		return st.jobCard(cmd.JobId, cmd.Delivery, token, contracts.TaskStateStuck, blockedText, contracts.Decision{
			Kind: contracts.DecisionKindStuck, Reason: cmd.Reason, Facts: cmd.Tried, Options: &stuckOptions,
		})
	})
}

func (s *step) jobCard(jobID string, number int, token string, task contracts.TaskState, texts cardText,
	card contracts.Decision) (contracts.CommandAnswer, error) {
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
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return none, err
	}
	card.JobId = &job.Id
	if card.Questions != nil && len(*card.Questions) > 1 {
		card.Question = fmt.Sprintf("Answer %d questions about %s", len(*card.Questions), it.title())
	}
	// The list of what was tried is shown as tries. The agent gets it back whole.
	told := append([]string{}, card.Facts...)
	if card.Kind == contracts.DecisionKindStuck {
		if card.Tried == nil {
			all, err := s.blockedTries(run, job, told)
			if err != nil {
				return none, err
			}
			card.Tried = shownTries(all)
		}
		card.Facts = nil
	}
	// The answers change the text, so nothing of it is finished yet.
	if card.Kind == contracts.DecisionKindQuestions && job.Copy == nil && run.Draft != nil {
		run.Draft = nil
		if err := s.save(&run); err != nil {
			return none, err
		}
	}
	if card, err = s.openCard(it, card, texts); err != nil {
		return none, err
	}
	if card.Kind == contracts.DecisionKindStuck {
		if err := s.keep(toldKey(card.Id), told); err != nil {
			return none, err
		}
	}
	if job.TaskId != nil {
		if err := s.engine().setTask(*job.TaskId, task); err != nil {
			return none, err
		}
	}
	return cardAnswer(contracts.EffectDone, card), nil
}
