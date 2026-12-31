package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/documents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// now is the moment that the sample shows. All its times are before it.
var now = time.Now().UTC().Truncate(time.Minute)

// leased keeps the jobs of the sample at work, whatever the real date is.
// No real runner has their token.
var leased = now.AddDate(10, 0, 0)

func minutesAgo(minutes int) time.Time { return now.Add(-time.Duration(minutes) * time.Minute) }

func daysAgo(days int) time.Time { return now.AddDate(0, 0, -days) }

var engine = contracts.Actor{Kind: contracts.ActorKindEngine}

// assumed is what a document took for granted, by its number, kind and version.
var assumed = map[string][]contracts.Fact{"IDEA-7/requirements/2": {
	{Text: "Shipping is refunded only when support chooses it", Trust: contracts.FactTrustAssumed},
	{Text: "Tax is rounded for each item, not for the whole order", Trust: contracts.FactTrustAssumed},
}}

// models are only names here. Nothing of the sample ever asks one. All have a
// price in the list.
var models = map[string]string{"claude": "claude-sonnet-5-5", "codex": "gpt-5"}

// localModel runs on the person's own computer, so it has no price.
const localModel = "local/qwen3-coder"

// toolModels are the models of a tool, from small to strong.
func toolModels(small, standard, strong string) *struct {
	Small    *string `json:"small,omitempty"`
	Standard *string `json:"standard,omitempty"`
	Strong   *string `json:"strong,omitempty"`
} {
	return &struct {
		Small    *string `json:"small,omitempty"`
		Standard *string `json:"standard,omitempty"`
		Strong   *string `json:"strong,omitempty"`
	}{&small, &standard, &strong}
}

var ruleVersions = contracts.RuleVersions{Base: "1", Skills: "1", Rules: "1"}

type filler struct {
	tx    store.Tx
	alone bool
	// at is the time of the next save.
	at       time.Time
	defaults contracts.Defaults
	people   map[string]*contracts.Person
}

// fill puts the sample organisation into an empty database, in one step.
// signIn is called for each person.
func fill(ctx context.Context, database store.Store, alone bool, signIn func(tx store.Tx, name, id string) error) error {
	defaults, err := contracts.LoadDefaults()
	if err != nil {
		return err
	}
	f := &filler{alone: alone, at: now, defaults: defaults, people: map[string]*contracts.Person{}}
	ids := 0
	defer store.Fix(func() time.Time { return f.at }, func() string {
		ids++
		sum := sha256.Sum256(fmt.Appendf(nil, "sample %d", ids))
		return hex.EncodeToString(sum[:16])
	})()
	return database.Step(ctx, func(tx store.Tx) (err error) {
		latest, err := tx.Latest()
		if err != nil {
			return err
		}
		if latest > 0 {
			return errors.New("this data folder is not empty. Sample data only goes into an empty one")
		}
		f.tx = tx
		// The helpers stop at the first problem, so that the data reads as a list.
		defer func() {
			if stopped := recover(); stopped != nil {
				failed, ok := stopped.(failure)
				if !ok {
					panic(stopped)
				}
				err = failed.error
			}
		}()
		f.sample()
		for name, person := range f.people {
			if err := signIn(tx, name, person.Id); err != nil {
				return err
			}
		}
		return nil
	})
}

type failure struct{ error }

func check(err error) {
	if err != nil {
		panic(failure{err})
	}
}

func (f *filler) change(c store.Change, at time.Time) {
	f.at = at
	if c.Actor.Kind == "" {
		c.Actor = engine
	}
	if c.Command == "" {
		c.Command = contracts.EventCommandNextStep
	}
	check(f.tx.Save(c))
}

// create saves a new object.
func (f *filler) create(object any, at time.Time) {
	f.change(store.Change{Object: object, Command: contracts.EventCommandCreate}, at)
}

// person is who has this name, or the only one there is.
func (f *filler) person(name string) *contracts.Person {
	if f.alone {
		name = "niklaus"
	}
	return f.people[name]
}

func (f *filler) by(name string) contracts.Actor {
	return contracts.Actor{Kind: contracts.ActorKindPerson, Id: &f.person(name).Id}
}

// counter makes the next number that the server gives come after last.
func (f *filler) counter(name string, last int) {
	for range last {
		_, err := f.tx.NextNumber(name)
		check(err)
	}
}

var ideaPath = []contracts.IdeaState{
	contracts.IdeaStateNew, contracts.IdeaStateDiscovery, contracts.IdeaStateRequirements, contracts.IdeaStateScreenMap,
	contracts.IdeaStateScreens, contracts.IdeaStateSplit, contracts.IdeaStateInBuild, contracts.IdeaStateDone,
}

// idea creates an idea and moves it, state by state, to where it is.
func (f *filler) idea(idea *contracts.Idea, to contracts.IdeaState, skipped []string, opened, since time.Time) {
	idea.State = contracts.IdeaStateNew
	f.change(store.Change{Object: idea, Actor: f.by("priya"), Command: contracts.EventCommandCreate}, opened)
	for _, state := range ideaPath[1 : slices.Index(ideaPath, to)+1] {
		if slices.Contains(skipped, string(state)) {
			continue
		}
		idea.State = state
		f.change(store.Change{Object: idea, Skipped: skipped}, since)
	}
}

var ticketPath = []contracts.TicketState{
	contracts.TicketStateReadyForPlan, contracts.TicketStateDevPlan, contracts.TicketStateInDev,
	contracts.TicketStateInReview, contracts.TicketStateInTest, contracts.TicketStateReadyToRelease,
	contracts.TicketStateReleased,
}

func (f *filler) ticket(ticket *contracts.Ticket, to contracts.TicketState, opened, since time.Time) {
	ticket.State = contracts.TicketStateReadyForPlan
	if to == contracts.TicketStateWaitingForScreens {
		ticket.State = to
	}
	f.change(store.Change{Object: ticket, Actor: f.by("priya"), Command: contracts.EventCommandCreate}, opened)
	for _, state := range ticketPath[1:max(slices.Index(ticketPath, to)+1, 1)] {
		ticket.State = state
		f.change(store.Change{Object: ticket}, since)
	}
}

var taskPath = map[contracts.TaskState][]contracts.TaskState{
	contracts.TaskStateWorking: {contracts.TaskStateWorking},
	contracts.TaskStateDone:    {contracts.TaskStateWorking, contracts.TaskStateDone},
	contracts.TaskStateStuck:   {contracts.TaskStateWorking, contracts.TaskStateStuck},
	contracts.TaskStateWaiting: {contracts.TaskStateWorking, contracts.TaskStateWaiting},
}

func (f *filler) task(task *contracts.Task, to contracts.TaskState, at time.Time) {
	task.State = contracts.TaskStateNotStarted
	f.create(task, at)
	for _, state := range taskPath[to] {
		task.State = state
		f.change(store.Change{Object: task}, at)
	}
}

var runPath = []contracts.StageRunState{
	contracts.StageRunStateWaiting, contracts.StageRunStateRunning, contracts.StageRunStateChecking,
	contracts.StageRunStateDeciding, contracts.StageRunStateDone,
}

// stage adds a run of a stage in the state it has now. A strategy is one of
// the built-in ones, or the own one of the sample.
func (f *filler) stage(kind contracts.ItemKind, itemID string, stage contracts.StageKey, strategy string,
	to contracts.StageRunState, attempt int, at time.Time) *contracts.StageRun {
	lines, ok := f.defaults.Strategies.Strategies[strategy]
	if !ok {
		lines = f.ownStrategy().Strategy
	}
	run := &contracts.StageRun{
		ItemKind: kind, ItemId: itemID, Stage: stage, Attempt: attempt, State: contracts.StageRunStateWaiting,
		StrategyKey: strategy, Strategy: lines,
		Reads: []contracts.DocumentRef{}, Wrote: []contracts.DocumentRef{},
	}
	f.create(run, at)
	way := []contracts.StageRunState{contracts.StageRunStateSkipped}
	if to != contracts.StageRunStateSkipped {
		way = runPath[1 : slices.Index(runPath, to)+1]
	}
	for _, state := range way {
		run.State = state
		f.change(store.Change{Object: run}, at)
	}
	return run
}

// holding is a job of a stage run and who has it.
type holding struct {
	run        *contracts.StageRun
	task       *contracts.Task
	repository string
	// by is the person whose computer took it.
	by       string
	computer string
	// ended has handed in. held waits for a card and has no lease.
	ended, held bool
	// conflict: it was a merge, and main had changed the same place.
	conflict bool
}

func (f *filler) job(w holding, at time.Time) *contracts.Job {
	job := &contracts.Job{
		StageRunId: w.run.Id, Attempt: w.run.Attempt, Size: contracts.ModelSizeStandard, Versions: ruleVersions,
		Failures: []contracts.Failure{}, StartCommits: []contracts.RepositoryCommit{},
	}
	if w.task != nil {
		job.TaskId = &w.task.Id
	}
	if w.repository != "" {
		job.RepositoryId = &w.repository
		job.StartCommits = []contracts.RepositoryCommit{{RepositoryId: w.repository, Commit: commitOf(w.repository)}}
	}
	f.create(job, at)
	person := f.person(w.by)
	computer := w.computer
	if computer == "" {
		computer = person.Name + "’s computer"
	}
	job.Delivery, job.Computer, job.PersonId = 1, &computer, &person.Id
	if !w.ended && !w.held {
		job.LeaseUntil = &leased
	}
	f.change(store.Change{Object: job, Actor: f.by(w.by), Command: contracts.EventCommandTakeJob}, at)
	if !w.ended {
		// The made-up runner of the sample speaks for all computers.
		check(f.tx.SetJobToken(job.Id, work.Hash("sample")))
		return job
	}
	end := contracts.JobEndHandedIn
	job.End = &end
	f.change(store.Change{Object: job, Actor: f.by(w.by), Command: contracts.EventCommandHandIn}, at)
	report := contracts.HandInCommand{
		CommandId: "sample-" + job.Id, JobId: job.Id, Delivery: 1, Versions: ruleVersions,
		Checks: []contracts.CheckResult{}, Usage: []contracts.Usage{},
		Handover: contracts.Handover{Done: []string{}, Needs: []string{}, Open: []string{}},
	}
	if w.conflict {
		report.Conflict = emailConflict(w.repository)
		report.Checks = append(report.Checks, contracts.CheckResult{
			Check: "Merge with main", Outcome: contracts.CheckOutcomeFailed,
			Failure: &contracts.Failure{Check: "Merge with main", Expected: "The change fits main", Happened: "Main has changed the same place.", Tried: []string{}},
		})
	}
	body, err := json.Marshal(report)
	check(err)
	check(f.tx.KeepReport(job.Id, 1, body))
	return job
}

// cost counts what a job cost for an app, and for its idea and ticket.
func (f *filler) cost(job *contracts.Job, run *contracts.StageRun, appID string, idea *string, ticket, by string,
	usd float64, at time.Time) {
	f.costOf("claude", nil, job, run, appID, idea, ticket, by, usd, at)
}

// costOf is cost for one tool, with what it says about its plan.
func (f *filler) costOf(provider string, windows *[]contracts.PlanWindow, job *contracts.Job, run *contracts.StageRun,
	appID string, idea *string, ticket, by string, usd float64, at time.Time) {
	line := &contracts.CostLine{
		JobId: job.Id, Delivery: 1, AppId: appID, IdeaId: idea, PersonId: f.person(by).Id, Stage: &run.Stage,
		Provider: provider, Model: models[provider], Windows: windows, Size: job.Size, HowKnown: contracts.HowKnownReported,
		Input: int64(usd * 100_000), Output: int64(usd * 10_000), Usd: &usd, CountsAs: &usd, Time: at,
	}
	if ticket != "" {
		line.TicketId = &ticket
	}
	f.create(line, at)
}

// document adds a document and takes it to a state. A second version replaces
// the signed first one.
func (f *filler) document(kind contracts.ItemKind, itemID, number string, what contracts.DocumentType, version int,
	before *contracts.Document, state contracts.DocumentState, content string, at time.Time) *contracts.Document {
	d := contracts.Document{
		ItemKind: kind, ItemId: itemID, Type: what, File: number + "/" + string(what) + ".md", Facts: []contracts.Fact{},
	}
	if before != nil {
		d = *before
	}
	if facts := assumed[fmt.Sprintf("%s/%s/%d", number, what, version)]; facts != nil {
		d.Facts = facts
	}
	sum := sha256.Sum256([]byte(content))
	n, old := 0, []documents.Part{}
	if d.Parts != nil {
		for _, one := range *d.Parts {
			old = append(old, documents.Part{ID: one.Id, Text: one.Text})
		}
	}
	parts := []contracts.DocumentPart{}
	for _, one := range documents.Parts(old, content, func() string { n++; return fmt.Sprintf("v%d-%d", version, n) }) {
		parts = append(parts, contracts.DocumentPart{Id: one.ID, Text: one.Text})
	}
	d.Parts = &parts
	d.Version, d.Content, d.Fingerprint, d.State = version, &content, hex.EncodeToString(sum[:]), contracts.DocumentStateWriting
	f.create(&d, at)
	for _, next := range []contracts.DocumentState{contracts.DocumentStateInReview, contracts.DocumentStateSigned} {
		if d.State == state {
			break
		}
		d.State = next
		f.change(store.Change{Object: &d}, at)
	}
	return &d
}

// commitOf is the made-up commit at the head of a repository or a branch.
func commitOf(of string) string {
	sum := sha256.Sum256([]byte("commit " + of))
	return hex.EncodeToString(sum[:20])
}
