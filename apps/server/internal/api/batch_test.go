package api

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func texts(from, most int) []string {
	files := make([]string, 0, most)
	for i := range most {
		files = append(files, fmt.Sprintf("texts/%04d.md", from+i))
	}
	return files
}

// spot is how a planner says where a change is, with what code found there.
type spot struct {
	repository string
	files      []string
	shared     []string
}

// sameChange starts a ticket whose plan names these places. Every job does its
// part, until told differently.
func sameChange(a *agents, places ...spot) contracts.Ticket {
	a.t.Helper()
	other := a.change
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyPlan {
			cmd.Tasks, cmd.Batch, cmd.Places = nil, &[]contracts.PlaceSearch{}, &[]contracts.FoundPlaces{}
			for _, p := range places {
				*cmd.Batch = append(*cmd.Batch, contracts.PlaceSearch{
					RepositoryId: p.repository, Part: "WEB", Shared: append([]string{}, p.shared...),
					Search: contracts.SearchFor{Paths: []string{"texts/**"}, Contains: ptr("Sie")},
				})
				*cmd.Places = append(*cmd.Places, contracts.FoundPlaces{RepositoryId: p.repository, Files: p.files})
			}
		}
		if d.Job.TestsOnly != nil {
			cmd.Commit = ptr(startOf(d.Job, *d.Job.RepositoryId))
			tested(d, cmd, contracts.CheckOutcomePassed)
		} else if d.Job.TaskId != nil {
			// The runner tests no group alone.
			cmd.TestRuns = nil
		}
		if other != nil {
			other(d, cmd)
		}
	}
	ids := []string{}
	for _, p := range places {
		ids = append(ids, p.repository)
	}
	return a.quick(contracts.TicketPathBatch, ids...)
}

func fails(check, happened string) []contracts.CheckResult {
	return []contracts.CheckResult{{Check: check, Outcome: contracts.CheckOutcomeFailed,
		Failure: &contracts.Failure{Check: check, Expected: "Every place is changed.", Happened: happened, Tried: []string{}}}}
}

func (a *agents) taskOf(d contracts.JobDelivery) contracts.Task {
	a.t.Helper()
	if d.Job.TaskId == nil {
		return contracts.Task{}
	}
	return testkit.Get[contracts.Task](a.t, a.store, *d.Job.TaskId)
}

func kindOf(t contracts.Task) string {
	if t.Group == nil {
		return ""
	}
	return string(*t.Group)
}

// built lists what was handed in for a ticket, in short.
func (a *agents) built(ticket string) (all []string) {
	a.t.Helper()
	for _, run := range a.stageRuns(contracts.ItemKindTicket, ticket) {
		if run.Stage != contracts.StageKeyBuild {
			continue
		}
		for _, job := range testkit.List[contracts.Job](a.t, a.store) {
			switch {
			case job.StageRunId != run.Id || job.End == nil || *job.End != contracts.JobEndHandedIn:
			case job.TaskId != nil:
				all = append(all, kindOf(testkit.Get[contracts.Task](a.t, a.store, *job.TaskId)))
			case job.Copy != nil:
				all = append(all, "reader")
			case job.TestsOnly != nil:
				all = append(all, "tests")
			default:
				all = append(all, "repair")
			}
		}
	}
	return all
}

func times(all []string, one string) (n int) {
	for _, each := range all {
		if each == one {
			n++
		}
	}
	return n
}

func TestTheSameChangeInManyPlaces(t *testing.T) {
	a := newAgents(t, "production")
	docs := a.secondRepository("docs")
	ticket := sameChange(a, spot{a.repo.Id, texts(0, 98), []string{"words.json"}}, spot{docs.Id, texts(0, 105), nil})

	trial := a.until(contracts.StageKeyBuild)
	task := a.taskOf(trial)
	if kindOf(task) != "trial" || len(task.Files) != 5 || task.RepositoryId != docs.Id || trial.Job.Size != contracts.ModelSizeStandard {
		t.Fatalf("%+v", task)
	}
	m := a.material(trial)
	if m.Batch == nil || *m.Batch.Group != contracts.TaskGroupTrial || !slices.Equal(*m.Batch.Files, task.Files) || m.Batch.Example != nil ||
		len(m.Batch.Places) != 1 || !slices.Equal(m.Batch.Places[0].Files, task.Files) || m.NeedsTest != nil {
		t.Fatalf("%+v", m.Batch)
	}
	// Nothing else begins before the trial is checked.
	a.nothingFor(trial.Job.Id)
	first := a.result(trial)
	a.handIn(trial, first)
	reader := a.take("mac")
	m = a.material(reader)
	if reader.Job.Copy == nil || *reader.Job.Copy != "Second reader" || m.Agent != "reviewer" || *m.Batch.Group != contracts.TaskGroupTrial {
		t.Fatalf("%+v %s", reader.Job, m.Agent)
	}
	a.nothingFor(reader.Job.Id)
	a.handIn(reader, a.result(reader))

	// Several copies of the Builder, each with files of its own.
	at := []string{}
	var groups []contracts.JobDelivery
	seen := slices.Clone(task.Files)
	for range trial.StageRun.Strategy.CopiesAtOnce {
		d := a.take("mac", at...)
		one, m := a.taskOf(d), a.material(d)
		if kindOf(one) != "group" || len(one.Files) > 25 || d.Job.Size != contracts.ModelSizeSmall || m.Agent != "builder" ||
			!strings.Contains(m.Instructions, "only the files of your group") || m.Batch.Example == nil || m.Batch.Example.Commit != *first.Commit {
			t.Fatalf("%+v %+v", one, m.Batch)
		}
		at, groups = append(at, d.Job.Id), append(groups, d)
	}
	a.nothingFor(at...)
	left := a.taskOf(groups[0]).Files[3]
	for i, d := range groups {
		cmd := a.result(d)
		if i == 0 {
			cmd.LeftOut = &[]contracts.LeftOut{{File: left, Reason: "It quotes a law."}}
		}
		a.handIn(d, cmd)
	}
	var review contracts.JobDelivery
	for range 30 {
		d := a.take("mac")
		if d.StageRun.Stage == contracts.StageKeyReview {
			review = d
			break
		}
		if one := a.taskOf(d); kindOf(one) == "shared" {
			if m := a.material(d); !slices.Equal(*m.Batch.Files, []string{"words.json"}) || len(m.Batch.Places[0].Files) != 0 {
				t.Errorf("%+v", m.Batch)
			}
			if n := times(a.built(ticket.Id), "group"); n != 8 {
				t.Errorf("the shared file was made after %d groups", n)
			}
		}
		a.handIn(d, a.result(d))
	}

	for _, one := range testkit.List[contracts.Task](t, a.store) {
		if kindOf(one) != "group" {
			continue
		}
		for _, file := range one.Files {
			if one.RepositoryId == docs.Id && slices.Contains(seen, file) {
				t.Errorf("%s is in two groups", file)
			}
		}
		if one.RepositoryId == docs.Id {
			seen = append(seen, one.Files...)
		}
	}
	if len(seen) != 105 {
		t.Errorf("%d of 105 places", len(seen))
	}
	did := a.built(ticket.Id)
	if times(did, "trial") != 1 || times(did, "reader") != 1 || times(did, "group") != 8 || times(did, "shared") != 1 || times(did, "tests") != 2 ||
		times(did, "repair") != 0 || did[len(did)-1] != "tests" {
		t.Errorf("%v", did)
	}
	// The review reads every exception and some of the rest.
	b := a.material(review).Batch
	if b == nil || len(b.Places) != 2 || b.Sample == nil || len((*b.Sample)[0].Files) != 10 || b.Files != nil {
		t.Fatalf("%+v", b)
	}
	exceptions := append(slices.Clone(b.Places[0].LeftOut), b.Places[1].LeftOut...)
	if len(exceptions) != 1 || exceptions[0].File != left || exceptions[0].Reason != "It quotes a law." {
		t.Errorf("%+v", exceptions)
	}
	a.handIn(review, a.result(review))
	a.work()
	// One ticket with one yes.
	if a.openKinds() != "accept" || len(a.tickets()) != 1 {
		t.Error(a.openKinds(), len(a.tickets()))
	}
	list := a.checks(ticket.Id)
	if len(list.Checks) == 0 || !strings.Contains(text(list.Checks[0].WhyNoTest), "compared every place") {
		t.Errorf("%+v", list)
	}
}

func TestATrialThatIsWrongIsMadeAgainBeforeTheOthers(t *testing.T) {
	a := newAgents(t, "production")
	wrong, reviewed := 3, false
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyReview && !reviewed {
			reviewed = true
			cmd.Findings = &[]contracts.Finding{{Text: "One is wrong", Blocks: true, Place: ptr("texts/0030.md:1"), HowToSee: ptr("Sie")}}
		}
		if d.StageRun.Stage == contracts.StageKeyBuild && d.Job.Copy != nil && wrong > 0 {
			wrong--
			cmd.Findings = &[]contracts.Finding{{Text: "It is still formal " + strconv.Itoa(wrong), Blocks: true, Place: ptr("texts/0000.md:1"), HowToSee: ptr("Sie")}}
		}
	}
	ticket := sameChange(a, spot{a.repo.Id, texts(0, 60), nil})
	for range 3 {
		a.one()
	}
	again := a.take("mac")
	if kindOf(a.taskOf(again)) != "trial" || len(again.Job.Failures) != 1 || !strings.Contains(again.Job.Failures[0].Happened, "still formal") {
		t.Fatalf("%+v", again.Job)
	}
	a.handIn(again, a.result(again))
	for range 5 {
		a.one()
	}
	group := a.take("mac")
	// What was wrong there is no news for the others.
	if kindOf(a.taskOf(group)) != "group" || group.Job.Failures == nil || len(group.Job.Failures) != 0 || group.Job.Size != contracts.ModelSizeSmall {
		t.Fatalf("%+v", group.Job)
	}
	a.handIn(group, a.result(group))
	a.work()
	did := a.built(ticket.Id)
	// The tries of the trial are over, so the review may still send it back.
	if times(did, "trial") != 4 || times(did, "reader") != 4 || times(did, "group") != 3 || a.openKinds() != "accept" {
		t.Error(did, a.openKinds())
	}
}

func TestAGroupThatFailsIsTriedOnceMoreOneSizeUp(t *testing.T) {
	a := newAgents(t, "production")
	first := ""
	sizes := []contracts.ModelSize{}
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		task := a.taskOf(d)
		if kindOf(task) != "group" || first != "" && first != task.Id {
			return
		}
		first, sizes = task.Id, append(sizes, d.Job.Size)
		switch len(sizes) {
		case 1:
			cmd.Checks = fails("Every place", "Not changed: texts/0001.md.")
		case 2:
			if len(d.Job.Failures) != 1 || !strings.Contains(d.Job.Failures[0].Happened, "texts/0001.md") {
				t.Errorf("%+v", d.Job.Failures)
			}
		}
	}
	ticket := sameChange(a, spot{a.repo.Id, texts(0, 60), nil})
	a.work()
	if !slices.Equal(sizes, []contracts.ModelSize{"small", "standard"}) {
		t.Error(sizes)
	}
	builds := 0
	for _, run := range a.stageRuns(contracts.ItemKindTicket, ticket.Id) {
		if run.Stage == contracts.StageKeyBuild {
			builds++
		}
	}
	// It is no try of the ticket.
	if did := a.built(ticket.Id); builds != 1 || times(did, "group") != 4 || a.openKinds() != "accept" {
		t.Error(builds, did, a.openKinds())
	}
}

func TestThreeGroupsWithTheSameReasonStopTheRest(t *testing.T) {
	a := newAgents(t, "production")
	bad := true
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if kindOf(a.taskOf(d)) == "group" && bad {
			cmd.Checks = fails("Every place", "Not changed: "+a.taskOf(d).Files[0])
		}
	}
	ticket := sameChange(a, spot{a.repo.Id, texts(0, 400), nil})
	a.work()
	did := a.built(ticket.Id)
	if a.openKinds() != "stuck" || times(did, "group") >= 16*2 {
		t.Fatal(a.openKinds(), did)
	}
	card := a.card(contracts.DecisionKindStuck)
	if !strings.Contains(card.Question, "same reason") || len(card.Facts) == 0 || !strings.Contains(card.Facts[0], "Group ") {
		t.Errorf("%s %v", card.Question, card.Facts)
	}
	bad = false
	a.answer(card, "try_again")
	// The example did not say enough, so it is made again, with what went wrong.
	trial := a.take("mac")
	if kindOf(a.taskOf(trial)) != "trial" || len(trial.Job.Failures) < 2 {
		t.Fatalf("%+v", trial.Job)
	}
	a.handIn(trial, a.result(trial))
	if reader := a.take("mac"); reader.Job.Copy == nil {
		t.Errorf("%+v", reader.Job)
	} else {
		a.handIn(reader, a.result(reader))
	}
	a.work()
	if a.openKinds() != "accept" {
		t.Fatal(a.openKinds(), a.built(ticket.Id))
	}
	for _, one := range testkit.List[contracts.Task](t, a.store) {
		if one.State != contracts.TaskStateDone && one.State != contracts.TaskStateStopped {
			t.Errorf("%s is %s", one.Number, one.State)
		}
	}
}

func TestOneGroupThatFailsTwiceWaitsForAPerson(t *testing.T) {
	a := newAgents(t, "production")
	bad := ""
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if task := a.taskOf(d); kindOf(task) == "group" && (bad == "" || bad == task.Id) {
			bad = task.Id
			cmd.Checks = fails("Every place", "Not changed: a file.")
		}
	}
	ticket := sameChange(a, spot{a.repo.Id, texts(0, 80), []string{"words.json"}})
	a.work()
	did := a.built(ticket.Id)
	// The others are done before anybody is asked. What needs all of them waits.
	if a.openKinds() != "stuck" || times(did, "group") != 4 || times(did, "shared") != 0 {
		t.Fatal(a.openKinds(), did)
	}
	bad = "nobody"
	a.answer(a.card(contracts.DecisionKindStuck), "try_again")
	a.work()
	did = a.built(ticket.Id)
	if a.openKinds() != "accept" || times(did, "group") != 5 || times(did, "trial") != 1 || times(did, "reader") != 1 || times(did, "repair") != 0 {
		t.Error(a.openKinds(), did)
	}
}

func TestStoppedInTheMiddleOnlyOpenGroupsAreDoneAgain(t *testing.T) {
	a := newAgents(t, "production")
	ticket := sameChange(a, spot{a.repo.Id, texts(0, 130), nil})
	for range 5 {
		a.one()
	}
	// Two groups are in, and two are being worked on.
	begun := a.take("mac")
	a.take("mac", begun.Job.Id)
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel", contracts.CancelCommand{
		CommandId: id(), ItemKind: "ticket", ItemId: ticket.Id,
	}), 200)
	before := a.built(ticket.Id)
	a.begin(contracts.ItemKindTicket, ticket.Id)
	a.work()
	did := a.built(ticket.Id)
	if times(before, "group") != 2 || times(did, "group") != 5 || times(did, "trial") != 1 || times(did, "reader") != 1 || times(did, "repair") != 0 ||
		a.openKinds() != "accept" {
		t.Error(before, did, a.openKinds())
	}
}

func TestWhatTheLastLookFindsIsRepairedByOne(t *testing.T) {
	a := newAgents(t, "production")
	bad := true
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.Job.TestsOnly != nil && bad {
			bad = false
			cmd.Checks = fails("Every place", "Not changed: texts/0099.md came in with main.")
		}
	}
	ticket := sameChange(a, spot{a.repo.Id, texts(0, 60), nil})
	a.work()
	did := a.built(ticket.Id)
	if a.openKinds() != "accept" || times(did, "group") != 3 || times(did, "repair") != 1 || times(did, "tests") != 2 || did[len(did)-1] != "tests" {
		t.Fatal(a.openKinds(), did)
	}
	// Sent back by a person, one builder does it as well.
	a.sendBack(contracts.DecisionKindAccept, "The first page is still formal", contracts.StageKeyBuild)
	d := a.until(contracts.StageKeyBuild)
	if m := a.material(d); d.Job.TaskId != nil || m.Batch == nil || m.Batch.Files != nil || len(m.Batch.Places[0].Files) != 60 {
		t.Fatalf("%+v", d.Job)
	}
}

func TestFewPlacesAreOneTask(t *testing.T) {
	a := newAgents(t, "production")
	ticket := sameChange(a, spot{a.repo.Id, texts(0, 49), []string{"words.json"}})
	d := a.until(contracts.StageKeyBuild)
	task, m := a.taskOf(d), a.material(d)
	if task.Group != nil || len(task.Files) != 50 || m.Batch == nil || m.Batch.Group != nil || m.Batch.Files != nil || len(m.Batch.Places[0].Files) != 49 {
		t.Fatalf("%+v %+v", task, m.Batch)
	}
	cmd := a.result(d)
	tested(d, &cmd, contracts.CheckOutcomePassed)
	cmd.LeftOut = &[]contracts.LeftOut{{File: "texts/0004.md", Reason: "It is a quotation."}}
	a.handIn(d, cmd)
	review := a.take("mac")
	if left := a.material(review).Batch.Places[0].LeftOut; len(left) != 1 || left[0].File != "texts/0004.md" {
		t.Errorf("%+v", left)
	}
	if did := a.built(ticket.Id); !slices.Equal(did, []string{""}) {
		t.Errorf("%q", did)
	}
}

func TestAPlanWithoutPlacesIsMadeAgain(t *testing.T) {
	a := newAgents(t, "production")
	docs := a.secondRepository("docs")
	tries := 0
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage != contracts.StageKeyPlan {
			return
		}
		tries++
		switch tries {
		case 1:
			*cmd.Places = []contracts.FoundPlaces{}
		case 2:
			*cmd.Batch = (*cmd.Batch)[:1]
		}
	}
	sameChange(a, spot{a.repo.Id, texts(0, 60), nil}, spot{docs.Id, texts(0, 60), nil})
	a.one()
	for _, words := range []string{"finds no place", "which belongs to this ticket"} {
		d := a.take("mac")
		if d.StageRun.Stage != contracts.StageKeyPlan || !strings.Contains(d.Job.Failures[0].Happened, words) {
			t.Fatalf("%s %+v", d.StageRun.Stage, d.Job.Failures)
		}
		a.handIn(d, a.result(d))
	}
	d := a.take("mac")
	if d.StageRun.Stage != contracts.StageKeyBuild {
		t.Error(d.StageRun.Stage)
	}
	// Nobody moves a file from one group to another.
	for _, one := range testkit.List[contracts.Task](t, a.store) {
		if kindOf(one) == "group" {
			refused(t, a.send("PATCH", "/tasks/"+one.Id, contracts.TaskChange{Revision: one.Revision, Files: &[]string{"x.md"}}), 409, contracts.ErrorCodeWrongStep)
			break
		}
	}
}

func TestAWishForTheSameChangeIsATicket(t *testing.T) {
	e := newEnv(t)
	e.begun("Make all texts friendlier.", false)
	said := e.understood(sorted("batch", "Rewrite all texts in a friendlier tone."))
	want[contracts.Message](t, e.send("POST", "/messages/"+said.Id+"/wish", wishBody(0, "yes")), 200)
	tickets := testkit.List[contracts.Ticket](t, e.store)
	if len(tickets) != 1 || *tickets[0].Path != contracts.TicketPathBatch || len(testkit.List[contracts.Idea](t, e.store)) != 0 {
		t.Fatalf("%+v", tickets)
	}
	if runs := e.stageRuns("ticket", tickets[0].Id); len(runs) == 0 || runs[0].Stage != contracts.StageKeyPlan {
		t.Errorf("%+v", runs)
	}
}

func TestTheScriptOfAnExactChangeIsKept(t *testing.T) {
	a := newAgents(t, "production")
	script := contracts.HandedScript{Text: "rename()", Search: contracts.SearchFor{Paths: []string{"**"}, Contains: ptr("Customer")}}
	blocks := true
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyBuild && blocks {
			cmd.Script, cmd.LeftOut = &script, &[]contracts.LeftOut{{File: "old.md", Reason: "It tells what was."}}
		}
		if d.StageRun.Stage == contracts.StageKeyReview {
			scripts := a.material(d).Scripts
			if scripts == nil || len(*scripts) != 1 || (*scripts)[0].Script.Text != "rename()" || (*scripts)[0].LeftOut[0].File != "old.md" {
				t.Errorf("%+v", scripts)
			}
			if blocks {
				blocks = false
				cmd.Findings = &[]contracts.Finding{{Text: "One is left", Blocks: true, Place: ptr("a.go:1"), HowToSee: ptr("Customer")}}
			}
		}
	}
	a.quick(contracts.TicketPathExact, a.repo.Id)
	if m := a.material(a.take("mac")); m.Scripts != nil || m.Batch != nil {
		t.Errorf("%+v", m.Scripts)
	}
	a.work()
	if a.openKinds() != "accept" || blocks {
		t.Error(a.openKinds())
	}
}
