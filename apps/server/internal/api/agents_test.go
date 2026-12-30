package api

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// agents hand in prepared results for every job, as the real ones would.
type agents struct {
	*env
	screens bool
	// change lets a test alter a result before it is handed in.
	change func(d contracts.JobDelivery, cmd *contracts.HandInCommand)
	// ran lists the stages of the jobs that were handed in.
	ran     []string
	commits int
}

func newAgents(t *testing.T, strategy string) *agents {
	t.Helper()
	e := newEnv(t)
	if strategy != "production" {
		e.app, e.repo = testkit.App(t, e.store, "APP", strategy)
	}
	return &agents{env: e, screens: true}
}

func document(kind contracts.DocumentType) contracts.HandedDocument {
	return contracts.HandedDocument{Type: kind, Content: "The " + string(kind), Facts: []contracts.Fact{}}
}

var stageDocuments = map[contracts.StageKey]contracts.DocumentType{
	"discovery": "brief", "prd": "requirements", "map": "screen_map", "screens": "screen", "slicing": "split",
	"plan": "ticket_plan", "tests": "tests", "build": "handover", "review": "findings", "testing": "proof", "release": "handover",
}

func draft(key string, points []int, needs []string, repositories ...string) contracts.HandedTicket {
	return contracts.HandedTicket{
		Key: key, Title: "Ticket " + key, Kind: contracts.TicketKindFeature, Points: points, Needs: needs, ScreenIds: []string{},
		RepositoryIds: repositories, Size: contracts.ModelSizeStandard, SizeReason: "usual", Risks: []contracts.RiskKind{},
	}
}

func part(key, repository string, after []string, files ...string) contracts.HandedTask {
	return contracts.HandedTask{Key: key, Part: "BE", RepositoryId: repository, Files: files, DependsOn: append([]string{}, after...)}
}

func (a *agents) result(d contracts.JobDelivery) contracts.HandInCommand {
	cmd := handInCommand(d)
	stage := d.StageRun.Stage
	kind := stageDocuments[stage]
	if d.Job.Copy != nil && *d.Job.Copy == "Second reader" {
		kind = contracts.DocumentTypeFindings
	}
	cmd.Documents = []contracts.HandedDocument{document(kind)}
	if d.Job.RepositoryId != nil {
		a.commits++
		commit := fmt.Sprintf("commit-%d", a.commits)
		cmd.Commit = &commit
		tested(d, &cmd, contracts.CheckOutcomePassed)
	}
	switch {
	case d.Job.Copy != nil && *d.Job.Copy == "Second reader":
	case stage == contracts.StageKeyPrd:
		cmd.Documents[0].Points = &[]contracts.Point{{Number: 1, Text: "Pay in parts"}, {Number: 2, Text: "See what is left"}}
		cmd.ScreensChange = &a.screens
	case stage == contracts.StageKeySlicing:
		cmd.Tickets = &[]contracts.HandedTicket{
			draft("a", []int{1}, []string{}, a.repo.Id), draft("b", []int{2}, []string{"a"}, a.repo.Id),
		}
	case stage == contracts.StageKeyPlan:
		cmd.Tasks = &[]contracts.HandedTask{part("one", a.repo.Id, nil, "a.go"), part("two", a.repo.Id, []string{"one"}, "b.go")}
	}
	if stage == contracts.StageKeyReview && (d.Job.Copy == nil || !strings.HasPrefix(*d.Job.Copy, "One point:")) {
		cmd.Checks = a.asked(d.StageRun.ItemId, contracts.CheckOutcomePassed)
	}
	if a.change != nil {
		a.change(d, &cmd)
	}
	return cmd
}

// asked says of each change that a person asked for how it is.
func (a *agents) asked(ticket string, outcome contracts.CheckOutcome) []contracts.CheckResult {
	results := []contracts.CheckResult{}
	for _, c := range testkit.List[contracts.Check](a.t, a.store) {
		if c.TicketId != ticket || c.Wish == nil || !*c.Wish {
			continue
		}
		one := contracts.CheckResult{Check: c.Number, Outcome: outcome}
		if outcome == contracts.CheckOutcomeFailed {
			one.Failure = &contracts.Failure{Check: c.Number, Expected: c.Text, Happened: "It is not there", Tried: []string{}}
		}
		results = append(results, one)
	}
	return results
}

// one does the next job, if there is one.
func (a *agents) one() (contracts.JobDelivery, bool) {
	a.t.Helper()
	r := a.send("POST", "/jobs/take", takeCommand("mac"))
	if r.status == 204 {
		return contracts.JobDelivery{}, false
	}
	d := want[contracts.JobDelivery](a.t, r, 200)
	a.handIn(d, a.result(d))
	return d, true
}

func (a *agents) handIn(d contracts.JobDelivery, cmd contracts.HandInCommand) contracts.CommandAnswer {
	a.t.Helper()
	answer := want[contracts.CommandAnswer](a.t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 200)
	name := string(d.StageRun.Stage)
	if d.Job.Copy != nil {
		name += ":" + *d.Job.Copy
	}
	a.ran = append(a.ran, name)
	return answer
}

// work does jobs until none waits.
func (a *agents) work() {
	a.t.Helper()
	for range 200 {
		if _, ok := a.one(); !ok {
			return
		}
	}
	a.t.Fatal("the jobs do not end")
}

// until takes jobs until one of a stage is taken, and leaves that one open.
func (a *agents) until(stage contracts.StageKey) contracts.JobDelivery {
	a.t.Helper()
	for range 200 {
		d := a.take("mac")
		if d.StageRun.Stage == stage {
			return d
		}
		a.handIn(d, a.result(d))
	}
	a.t.Fatal("no job of " + string(stage))
	return contracts.JobDelivery{}
}

func open(card contracts.Decision) bool {
	return card.State == contracts.DecisionStateWaiting || card.State == contracts.DecisionStateSignedByOne
}

// cards lists the open cards, of one kind or all.
func (a *agents) cards(kind contracts.DecisionKind) []contracts.Decision {
	a.t.Helper()
	return slices.DeleteFunc(testkit.List[contracts.Decision](a.t, a.store), func(c contracts.Decision) bool {
		return !open(c) || kind != "" && c.Kind != kind
	})
}

func (a *agents) card(kind contracts.DecisionKind) contracts.Decision {
	a.t.Helper()
	cards := a.cards(kind)
	if len(cards) == 0 {
		a.t.Fatalf("no open card %q. Open: %s. Ran: %s", kind, a.openKinds(), strings.Join(a.ran, " "))
	}
	return cards[0]
}

func (a *agents) openKinds() string {
	var kinds []string
	for _, c := range a.cards("") {
		kinds = append(kinds, string(c.Kind))
	}
	return strings.Join(kinds, ",")
}

// answer decides a card and lets it take effect.
func (a *agents) answer(card contracts.Decision, answer string) {
	a.t.Helper()
	cmd := seen(card)
	cmd.Answer = answer
	note := "Checked"
	cmd.Note = &note
	want[contracts.CommandAnswer](a.t, a.send("POST", "/commands/decide", cmd), 200)
	a.startNow(card.Id)
}

func (a *agents) yes(kind contracts.DecisionKind) {
	a.t.Helper()
	a.answer(a.card(kind), "yes")
}

func (a *agents) sendBack(kind contracts.DecisionKind, note string, stage contracts.StageKey) {
	a.t.Helper()
	card := a.card(kind)
	cmd := contracts.SendBackCommand{
		CommandId: id(), DecisionId: card.Id, Note: note, Versions: card.Versions, Commits: card.Commits,
	}
	if stage != "" {
		cmd.Stage = &stage
	}
	want[contracts.CommandAnswer](a.t, a.send("POST", "/commands/send-back", cmd), 200)
	a.startNow(card.Id)
}

func (a *agents) ideaNow(id string) contracts.Idea {
	a.t.Helper()
	return testkit.Get[contracts.Idea](a.t, a.store, id)
}

func (a *agents) ticketNow(id string) contracts.Ticket {
	a.t.Helper()
	return testkit.Get[contracts.Ticket](a.t, a.store, id)
}

func (a *agents) tickets() []contracts.Ticket {
	a.t.Helper()
	return testkit.List[contracts.Ticket](a.t, a.store)
}

// started is an idea that was just started.
func (a *agents) started(title string) contracts.Idea {
	a.t.Helper()
	idea := a.idea(title)
	a.begin(contracts.ItemKindIdea, idea.Id)
	return idea
}

// split takes an idea through to its tickets.
func (a *agents) split() contracts.Idea {
	a.t.Helper()
	idea := a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	if a.screens {
		a.yes(contracts.DecisionKindLook)
	}
	a.yes(contracts.DecisionKindPlanPrice)
	return idea
}

func note() *contracts.NoteText {
	return &contracts.NoteText{Text: "The total is wrong", Where: "The invoice", HowToCheck: "Open an invoice"}
}

func (a *agents) quick(path contracts.TicketPath, repositories ...string) contracts.Ticket {
	a.t.Helper()
	body := contracts.TicketNew{AppId: a.app.Id, Title: "A fix", Kind: contracts.TicketKindBug, Path: &path, Note: note()}
	if len(repositories) > 0 {
		body.RepositoryIds = &repositories
	}
	ticket := want[contracts.Ticket](a.t, a.send("POST", "/tickets", body), 201)
	a.begin(contracts.ItemKindTicket, ticket.Id)
	return ticket
}

func (a *agents) secondRepository(name string) contracts.Repository {
	a.t.Helper()
	commit := "abc123"
	r := contracts.Repository{
		AppId: a.app.Id, Name: name, Place: "/" + name, MainBranch: "main", Languages: []string{},
		ProtectedFiles: []string{}, LastGoodCommit: &commit,
	}
	r.Commands = a.repo.Commands
	testkit.Save(a.t, a.store, &r)
	return r
}
