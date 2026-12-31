// Package work holds what each request changes.
package work

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"sync"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/files"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/rates"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// versions are those of the base instructions, skills and safety rules.
var versions = contracts.RuleVersions{Base: "1", Skills: "1", Rules: "1"}

// Service carries out requests.
type Service struct {
	Store    store.Store
	Now      func() time.Time
	defaults contracts.Defaults
	agents   agents.Catalog
	files    *files.Folder
	rates    *rates.Rates
	// here is whose computer this is, when the data does not say it.
	here string

	mu sync.Mutex
	// now is what the runners said last about each job.
	now map[string]now
	// checks are the coding tools of each person, by their key.
	checks map[string]map[string]toolCheck
	// connections is the code that each person looks at, and orders what their
	// runner still has to do with code that they no longer look at.
	connections map[string]*connection
	orders      map[string][]contracts.ConnectionWork
	// ruled are the repositories of new apps that wait for their rules.
	ruled map[string][]contracts.FoundRepository
	// openings are the results that people try, and closings what their runners
	// still have to end.
	openings map[string]*opening
	closings map[string][]contracts.OpeningWork
	// shows seals the addresses of drawn screens.
	shows []byte
}

// New makes a service on a store.
func New(s store.Store) (*Service, error) {
	defaults, err := contracts.LoadDefaults()
	if err != nil {
		return nil, err
	}
	catalog, err := agents.Load()
	if err != nil {
		return nil, err
	}
	shows := make([]byte, 32)
	_, _ = rand.Read(shows)
	return &Service{Store: s, shows: shows, Now: time.Now, defaults: defaults, agents: catalog, now: map[string]now{},
		checks:      map[string]map[string]toolCheck{},
		connections: map[string]*connection{}, orders: map[string][]contracts.ConnectionWork{},
		ruled:    map[string][]contracts.FoundRepository{},
		openings: map[string]*opening{}, closings: map[string][]contracts.OpeningWork{}}, nil
}

// Conflict is the answer when somebody else saved first.
type Conflict struct {
	Message     string
	Sent, Saved any
}

func (c *Conflict) Error() string { return c.Message }

func refuse(code contracts.ErrorCode, message string) error {
	return &contracts.Refusal{Code: code, Message: message}
}

func invalid(message string) error { return refuse(contracts.ErrorCodeInvalid, message) }

func actor(person contracts.Person) contracts.Actor {
	return contracts.Actor{Kind: contracts.ActorKindPerson, Id: &person.Id}
}

// step is one request of a person inside a transaction.
type step struct {
	store.Tx
	*Service
	person  contracts.Person
	actor   contracts.Actor
	command contracts.EventCommand
	// sizes are those of agents that are only looked at, by app.
	sizes map[string]map[contracts.AgentKey]contracts.AgentSize
	// letIn is written into Activity when a code of the server let somebody in.
	letIn *contracts.SettingChange
}

// onlyReads is a step for an answer that changes nothing.
type onlyReads struct{ store.Reader }

var errOnlyReads = errors.New("this only reads")

func (onlyReads) Save(store.Change) error                      { return errOnlyReads }
func (onlyReads) NextNumber(string) (int, error)               { return 0, errOnlyReads }
func (onlyReads) KeepCommand(string, contracts.Received) error { return errOnlyReads }
func (onlyReads) KeepSession(store.Session) error              { return errOnlyReads }
func (onlyReads) EndSession(string) error                      { return errOnlyReads }
func (onlyReads) KeepSignIn(store.SignIn) error                { return errOnlyReads }
func (onlyReads) ForgetSignIns(time.Time) error                { return errOnlyReads }
func (onlyReads) Tell(string, string, string, time.Time) error { return errOnlyReads }
func (onlyReads) Untell(string, string, string) error          { return errOnlyReads }
func (onlyReads) SetJobToken(string, []byte) error             { return errOnlyReads }
func (onlyReads) KeepReport(string, int, []byte) error         { return errOnlyReads }
func (onlyReads) AddTimer(store.Timer) error                   { return errOnlyReads }
func (onlyReads) RemoveTimer(string, string) error             { return errOnlyReads }

func (s *step) save(object any) error {
	return s.change(store.Change{Object: object})
}

func (s *step) change(c store.Change) error {
	c.Actor, c.Command = s.actor, s.command
	if err := s.stillInUse(c.Object); err != nil {
		return err
	}
	var err error
	if c.Settings, err = s.settingsChanged(c.Object); err != nil {
		return err
	}
	if s.letIn != nil {
		c.Settings, s.letIn = append(c.Settings, *s.letIn), nil
	}
	return s.Tx.Save(c)
}

func (s *Service) do(ctx context.Context, person contracts.Person, command contracts.EventCommand, do func(*step) error) error {
	return s.Store.Step(ctx, func(tx store.Tx) error {
		return do(&step{Tx: tx, Service: s, person: person, actor: actor(person), command: command})
	})
}

// run carries out a command once. The same command sent again gets the first answer.
func (s *Service) run(ctx context.Context, person contracts.Person, name contracts.CommandName, commandID string, body any,
	do func(*step) (contracts.CommandAnswer, error)) (contracts.CommandAnswer, error) {
	var answer contracts.CommandAnswer
	encoded, err := json.Marshal(body)
	if err != nil {
		return answer, err
	}
	sum := sha256.Sum256(encoded)
	content := hex.EncodeToString(sum[:])

	err = s.do(ctx, person, contracts.EventCommand(name), func(st *step) error {
		first, found, err := st.Command(person.Id, commandID)
		if err != nil {
			return err
		}
		if found {
			answer, err = contracts.CheckRepeat(first, person.Id, name, content)
			return err
		}
		if answer, err = do(st); err != nil {
			return err
		}
		latest, err := st.Latest()
		if err != nil {
			return err
		}
		answer.CommandId, answer.LastEvent = commandID, &latest
		if answer.VoidedDecisionIds == nil {
			answer.VoidedDecisionIds = []string{}
		}
		return st.KeepCommand(commandID, contracts.Received{ActorId: person.Id, Command: name, Content: content, Answer: answer})
	})
	return answer, err
}

// item is an idea, a ticket or a task.
type item struct {
	kind   contracts.ItemKind
	idea   *contracts.Idea
	ticket *contracts.Ticket
	task   *contracts.Task
}

func load(r store.Reader, kind contracts.ItemKind, id string) (item, error) {
	it := item{kind: kind}
	var err error
	switch kind {
	case contracts.ItemKindIdea:
		var o contracts.Idea
		o, err = store.Get[contracts.Idea](r, id)
		it.idea = &o
	case contracts.ItemKindTicket:
		var o contracts.Ticket
		o, err = store.Get[contracts.Ticket](r, id)
		it.ticket = &o
	default:
		var o contracts.Task
		o, err = store.Get[contracts.Task](r, id)
		it.task = &o
	}
	return it, err
}

func (it item) object() any {
	switch it.kind {
	case contracts.ItemKindIdea:
		return it.idea
	case contracts.ItemKindTicket:
		return it.ticket
	}
	return it.task
}

func (it item) id() string {
	switch it.kind {
	case contracts.ItemKindIdea:
		return it.idea.Id
	case contracts.ItemKindTicket:
		return it.ticket.Id
	}
	return it.task.Id
}

func (it item) revision() int {
	switch it.kind {
	case contracts.ItemKindIdea:
		return it.idea.Revision
	case contracts.ItemKindTicket:
		return it.ticket.Revision
	}
	return it.task.Revision
}

func (it item) state() string {
	switch it.kind {
	case contracts.ItemKindIdea:
		return string(it.idea.State)
	case contracts.ItemKindTicket:
		return string(it.ticket.State)
	}
	return string(it.task.State)
}

func (it item) flags() *[]contracts.Flag {
	switch it.kind {
	case contracts.ItemKindIdea:
		return &it.idea.Flags
	case contracts.ItemKindTicket:
		return &it.ticket.Flags
	}
	return &it.task.Flags
}

func isPaused(flag contracts.Flag) bool { return flag.Kind == contracts.FlagKindPaused }

func (it item) paused() bool { return slices.ContainsFunc(*it.flags(), isPaused) }

// appID is that of the ticket for a task.
func (it item) appID(r store.Reader) (string, error) {
	switch it.kind {
	case contracts.ItemKindIdea:
		return it.idea.AppId, nil
	case contracts.ItemKindTicket:
		return it.ticket.AppId, nil
	}
	ticket, err := store.Get[contracts.Ticket](r, it.task.TicketId)
	return ticket.AppId, err
}

func of(kind contracts.ItemKind, id string) store.Of { return store.Of{Kind: string(kind), ID: id} }

func runsOf(r store.Reader, kind contracts.ItemKind, id string) ([]contracts.StageRun, error) {
	return store.List[contracts.StageRun](r, of(kind, id))
}

func jobsOf(r store.Reader, stageRunID string) ([]contracts.Job, error) {
	return store.List[contracts.Job](r, store.Of{Kind: string(contracts.ObjectKindStageRun), ID: stageRunID})
}

func decisionsOf(r store.Reader, kind contracts.ItemKind, id string) ([]contracts.Decision, error) {
	return store.List[contracts.Decision](r, of(kind, id))
}

func ticketsOf(r store.Reader, ideaID string) ([]contracts.Ticket, error) {
	all, err := store.List[contracts.Ticket](r, store.Of{})
	return slices.DeleteFunc(all, func(t contracts.Ticket) bool { return t.IdeaId == nil || *t.IdeaId != ideaID }), err
}

// latestRun is the last attempt of a stage.
func latestRun(runs []contracts.StageRun, stage contracts.StageKey) (latest contracts.StageRun, found bool) {
	for _, run := range runs {
		if run.Stage == stage && run.Attempt >= latest.Attempt {
			latest, found = run, true
		}
	}
	return latest, found
}

func ended(run contracts.StageRun) bool {
	return run.State == contracts.StageRunStateDone || run.State == contracts.StageRunStateSkipped
}

func merged(t contracts.Ticket) bool {
	return len(t.Repositories) > 0 && !slices.ContainsFunc(t.Repositories, func(r contracts.TicketRepository) bool { return !r.Merged })
}

func merging(r store.Reader, t contracts.Ticket) (bool, error) {
	runs, err := runsOf(r, contracts.ItemKindTicket, t.Id)
	if err != nil {
		return false, err
	}
	run, ok := latestRun(runs, contracts.StageKeyRelease)
	cards, err := decisionsOf(r, contracts.ItemKindTicket, t.Id)
	if err != nil || slices.ContainsFunc(cards, func(c contracts.Decision) bool {
		return c.Kind == contracts.DecisionKindConflict && isOpen(c) && !disagrees(c)
	}) {
		// Nothing moves while a person looks at a conflict.
		return false, err
	}
	return ok && !merged(t) && (run.State == contracts.StageRunStateRunning || run.State == contracts.StageRunStateChecking), nil
}

// workOf is what the rules of the commands need to know about an item.
func workOf(r store.Reader, it item) (contracts.Work, error) {
	w := contracts.Work{Kind: it.kind, State: it.state(), Paused: it.paused()}
	var err error
	switch it.kind {
	case contracts.ItemKindIdea:
		if it.idea.Until != nil {
			w.Until = *it.idea.Until
		}
		tickets, err := ticketsOf(r, it.idea.Id)
		if err != nil {
			return w, err
		}
		for _, t := range tickets {
			is, err := merging(r, t)
			if err != nil {
				return w, err
			}
			w.Merging = w.Merging || is
		}
	case contracts.ItemKindTicket:
		w.Merged = merged(*it.ticket)
		if w.Merging, err = merging(r, *it.ticket); err != nil {
			return w, err
		}
		runs, err := runsOf(r, contracts.ItemKindTicket, it.ticket.Id)
		if err != nil {
			return w, err
		}
		run, ok := latestRun(runs, contracts.StageKeyRelease)
		w.TakingBack = w.Merged && ok && !ended(run)
	}
	return w, nil
}

func notFound(err error) bool { return errors.Is(err, store.ErrNotFound) }

// Defaults are the built-in rules that the service works with.
func (s *Service) Defaults() contracts.Defaults { return s.defaults }
