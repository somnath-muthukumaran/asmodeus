package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func reads(m contracts.JobMaterial, kind contracts.DocumentType) string {
	for _, d := range m.Documents {
		if d.Type == kind && d.Content != nil {
			return *d.Content
		}
	}
	return ""
}

func TestASecondReaderGetsTheNewDocument(t *testing.T) {
	a := newAgents(t, "production")
	a.started("Pay later")
	for _, kind := range []contracts.DocumentType{"brief", "requirements"} {
		a.one()
		d := a.take("mac")
		if d.Job.Copy == nil {
			t.Fatalf("no second reader of the %s", kind)
		}
		if got := reads(a.material(d), kind); got != "The "+string(kind) {
			t.Fatalf("%s: %q", kind, got)
		}
		a.handIn(d, a.result(d))
	}
	// What is written again is read in its new words, and only once.
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyPrd && d.Job.Copy == nil {
			cmd.Documents[0].Content = "New words"
		}
	}
	a.sendBack(contracts.DecisionKindWhat, "Say it simpler", contracts.StageKeyPrd)
	a.one()
	m := a.material(a.take("mac"))
	if n := len(slices.DeleteFunc(m.Documents, func(d contracts.Document) bool { return d.Type != "requirements" })); n != 1 || reads(m, "requirements") != "New words" {
		t.Fatal(n, reads(m, "requirements"))
	}
}

func row(id, why string) contracts.MapRow {
	return contracts.MapRow{Id: id, Name: "Screen " + id, Change: contracts.MapRowChangeNew, Why: why}
}

// mapped lets the agents hand in rows, and one ticket for each of two screens.
func mapped(a *agents, rows *[]contracts.MapRow) {
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.Job.Copy != nil {
			return
		}
		switch d.StageRun.Stage {
		case contracts.StageKeyMap:
			cmd.Documents[0].Screens = rows
		case contracts.StageKeySlicing:
			one, two := draft("a", []int{1}, []string{}, a.repo.Id), draft("b", []int{2}, []string{"a"}, a.repo.Id)
			one.ScreenIds, two.ScreenIds = []string{"S1"}, []string{"S2"}
			cmd.Tickets = &[]contracts.HandedTicket{one, two}
		}
	}
}

func (a *agents) kept() (open, cancelled []contracts.Ticket) {
	for _, t := range a.tickets() {
		if t.State == contracts.TicketStateCancelled {
			cancelled = append(cancelled, t)
		} else {
			open = append(open, t)
		}
	}
	return open, cancelled
}

func TestAChangedMapSplitsOnlyItsTicketsAgain(t *testing.T) {
	for name, through := range map[string]bool{"the split waits for a yes": false, "the split is through": true} {
		t.Run(name, func(t *testing.T) {
			a := newAgents(t, "production")
			rows := []contracts.MapRow{row("S1", "Pay"), row("S2", "See the rest")}
			mapped(a, &rows)
			a.started("Pay later")
			a.work()
			a.yes(contracts.DecisionKindWhat)
			a.work()
			if through {
				a.yes(contracts.DecisionKindPlanPrice)
			}
			first := a.tickets()
			a.sendBack(contracts.DecisionKindLook, "Pay on one page", contracts.StageKeyMap)
			rows = []contracts.MapRow{row("S1", "Pay on one page"), row("S2", "See the rest")}
			var stays []contracts.Ticket
			a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
				if d.StageRun.Stage == contracts.StageKeyMap && d.Job.Copy == nil {
					cmd.Documents[0].Screens = &rows
				}
				if cmd.Tickets == nil {
					return
				}
				if m := a.material(d); m.Stays != nil {
					stays = *m.Stays
				}
				one := draft("again", []int{1}, []string{}, a.repo.Id)
				one.ScreenIds = []string{"S1"}
				cmd.Tickets = &[]contracts.HandedTicket{one}
			}
			a.work()
			open, cancelled := a.kept()
			if len(open) != 2 || len(cancelled) != 1 || cancelled[0].Id != first[0].Id || open[0].Id != first[1].Id {
				t.Fatalf("open %+v cancelled %+v", open, cancelled)
			}
			if len(stays) != 1 || stays[0].Id != first[1].Id {
				t.Fatalf("stays %+v", stays)
			}
			// It waited for the one that is gone.
			if !slices.Equal(open[0].NeedsIds, []string{open[1].Id}) {
				t.Fatal(open[0].NeedsIds, open[1].Id)
			}
			// The price is another one, so it is asked for again.
			a.yes(contracts.DecisionKindPlanPrice)
			a.yes(contracts.DecisionKindLook)
		})
	}
}

func TestAMapThatMeansNoTicketLeavesTheSplit(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{row("S1", "Pay"), row("S2", "See the rest")}
	mapped(a, &rows)
	a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	before := count(a, "slicing")
	a.sendBack(contracts.DecisionKindLook, "Better words", contracts.StageKeyMap)
	inner := a.change
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		inner(d, cmd)
		if d.StageRun.Stage == contracts.StageKeyMap {
			cmd.Documents[0].Content = "Better words"
		}
	}
	a.work()
	if open, cancelled := a.kept(); len(open) != 2 || len(cancelled) != 0 || count(a, "slicing") != before {
		t.Fatal(len(open), len(cancelled), stages(a))
	}
	a.yes(contracts.DecisionKindPlanPrice)
	a.yes(contracts.DecisionKindLook)
}

func TestANewScreenGetsATicketOfItsOwn(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{row("S1", "Pay"), row("S2", "See the rest")}
	mapped(a, &rows)
	a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	a.yes(contracts.DecisionKindPlanPrice)
	a.sendBack(contracts.DecisionKindLook, "A page for the receipt", contracts.StageKeyMap)
	rows = append(rows, row("S3", "The receipt"))
	number := a.tickets()[0].Number
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyMap && d.Job.Copy == nil {
			cmd.Documents[0].Screens = &rows
		}
		if cmd.Tickets != nil {
			one := draft("new", []int{1}, []string{number}, a.repo.Id)
			one.ScreenIds = []string{"S3"}
			cmd.Tickets = &[]contracts.HandedTicket{one}
		}
	}
	a.work()
	open, cancelled := a.kept()
	if len(open) != 3 || len(cancelled) != 0 || !slices.Equal(open[2].NeedsIds, []string{open[0].Id}) {
		t.Fatalf("%+v %+v", open, cancelled)
	}
}

func TestASplitNamesTheScreensOfTheMap(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{row("S1", "Pay"), row("S2", "See the rest"), row("S3", "The receipt")}
	mapped(a, &rows)
	inner := a.change
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		inner(d, cmd)
		if cmd.Tickets != nil {
			(*cmd.Tickets)[0].ScreenIds = []string{"S9"}
		}
	}
	a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	got := strings.Join(said(a.card(contracts.DecisionKindStuck)), " ")
	for _, wanted := range []string{"Ticket a names screen S9, which is not in the map.", "Screen S1 “Screen S1” has no ticket.", "Screen S3 “Screen S3” has no ticket."} {
		if !strings.Contains(got, wanted) {
			t.Errorf("%q is missing in %s", wanted, got)
		}
	}
	if len(a.tickets()) != 0 {
		t.Fatal(a.tickets())
	}
}

func TestAGateThatGoesOnByItselfSaysWhy(t *testing.T) {
	a := newAgents(t, "mvp")
	a.strategy(func(s *contracts.Strategy) { s.Gates.What = contracts.GateModeAuto })
	idea := a.started("Pay later")
	a.work()
	if len(a.cards(contracts.DecisionKindWhat)) != 0 || count(a, "prd:Second reader") != 1 || count(a, "slicing:Second reader") != 0 {
		t.Fatal(stages(a), a.openKinds())
	}
	d := a.documents(idea.Id)["requirements"]
	wantState(t, d.State, contracts.DocumentStateSigned)
	history, err := a.store.History(contracts.ObjectKindDocument, d.Id)
	if err != nil {
		t.Fatal(err)
	}
	last := history[len(history)-1]
	wanted := "Went on by itself, as the strategy “MVP” says. A second reader read it and found nothing that blocks."
	if last.Note == nil || *last.Note != wanted {
		t.Fatalf("%+v", last)
	}
}

func (a *agents) bring(idea string, kind contracts.OwnDocument, content string) response {
	a.t.Helper()
	return a.send("POST", "/commands/bring-document", contracts.BringDocumentCommand{CommandId: id(), IdeaId: idea, Type: kind, Content: content})
}

func TestOwnRequirementsAreCheckedAndNotWritten(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.idea("Pay later")
	want[contracts.CommandAnswer](t, a.bring(idea.Id, "requirements", "My own words"), 200)
	a.begin(contracts.ItemKindIdea, idea.Id)
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyPrd {
			if got := reads(a.material(d), "requirements"); got != "My own words" {
				t.Errorf("the agent reads %q", got)
			}
			cmd.Findings = &[]contracts.Finding{{Text: "Nobody says who may pay later.", Blocks: false}}
		}
	}
	a.work()
	if count(a, "discovery") != 0 || count(a, "prd") != 1 {
		t.Fatal(stages(a))
	}
	d := a.documents(idea.Id)["requirements"]
	if d.Content == nil || *d.Content != "My own words" || d.AuthorId == nil || d.Points == nil || len(*d.Points) != 2 {
		t.Fatalf("%+v", d)
	}
	card := a.card(contracts.DecisionKindWhat)
	if !slices.Equal(card.Facts, []string{"Missing: Nobody says who may pay later."}) {
		t.Fatal(card.Facts)
	}
	// What is written already is changed in its document.
	refused(t, a.bring(idea.Id, "requirements", "Other words"), 409, contracts.ErrorCodeWrongStep)
	// Sent back, the agent does what the person asks for.
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyPrd && d.Job.Copy == nil {
			cmd.Documents[0].Content = "With who may pay later"
		}
	}
	a.sendBack(contracts.DecisionKindWhat, "Add who may", contracts.StageKeyPrd)
	a.work()
	if d := a.documents(idea.Id)["requirements"]; *d.Content != "With who may pay later" || d.AuthorId != nil {
		t.Fatalf("%+v", d)
	}
}

func TestOwnMapAndOwnTickets(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	idea := a.idea("Pay later")
	want[contracts.CommandAnswer](t, a.bring(idea.Id, "screen_map", "My map"), 200)
	want[contracts.CommandAnswer](t, a.bring(idea.Id, "split", "My tickets"), 200)
	a.begin(contracts.ItemKindIdea, idea.Id)
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	documents := a.documents(idea.Id)
	if *documents["screen_map"].Content != "My map" || *documents["split"].Content != "My tickets" || len(a.tickets()) != 2 {
		t.Fatal(*documents["screen_map"].Content, *documents["split"].Content, len(a.tickets()))
	}
	a.yes(contracts.DecisionKindLook)
	a.yes(contracts.DecisionKindPlanPrice)
}

func TestWhatIsMissingInAnOwnDocumentWaitsForAPerson(t *testing.T) {
	a := newAgents(t, "mvp")
	a.strategy(func(s *contracts.Strategy) { s.Gates.What = contracts.GateModeAuto })
	idea := a.idea("Pay later")
	want[contracts.CommandAnswer](t, a.bring(idea.Id, "requirements", "My own words"), 200)
	a.begin(contracts.ItemKindIdea, idea.Id)
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyPrd {
			cmd.Findings = &[]contracts.Finding{{Text: "Nobody says who may pay later."}}
		}
	}
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	wantState(t, a.documents(idea.Id)["requirements"].State, contracts.DocumentStateSigned)
}

func TestNoOwnDocumentWhereTheStrategyHasNone(t *testing.T) {
	a := newAgents(t, "prototype")
	idea := a.idea("Pay later")
	refused(t, a.bring(idea.Id, "requirements", "My own words"), 409, contracts.ErrorCodeWrongStep)
	if own := testkit.Get[contracts.Idea](t, a.store, idea.Id).OwnDocuments; own != nil {
		t.Fatal(*own)
	}
}

// An idea with five tickets, one of them risky and one small and safe.
func TestTheYesesOfEachStrategy(t *testing.T) {
	for _, c := range []struct {
		strategy    string
		alone, team int
		done        contracts.TicketState
	}{
		{"production", 9, 15, contracts.TicketStateReadyToRelease},
		{"mvp", 6, 9, contracts.TicketStateReadyToRelease},
		{"prototype", 2, 2, contracts.TicketStateReadyToRelease},
		{"spike", 2, 2, contracts.TicketStateReadyToRelease},
	} {
		for _, many := range []bool{false, true} {
			name, wanted := c.strategy+" alone", c.alone
			if many {
				name, wanted = c.strategy+" in a team", c.team
			}
			t.Run(name, func(t *testing.T) {
				e := newEnv(t)
				a := &agents{env: e, screens: true}
				if many {
					a.env = newTeam(t).env
				}
				if c.strategy != "production" {
					a.app, a.repo = testkit.App(t, a.store, "APP", c.strategy)
				}
				// What can be seen waits for a person in every strategy, so here only
				// the strategy decides.
				a.unseen(true)
				unseen := a.change
				a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
					unseen(d, cmd)
					if len(cmd.Documents) > 0 && cmd.Documents[0].Type == contracts.DocumentTypeRequirements {
						cmd.Documents[0].Points = &[]contracts.Point{{Number: 1, Text: "a"}, {Number: 2, Text: "b"}, {Number: 3, Text: "c"}, {Number: 4, Text: "d"}, {Number: 5, Text: "e"}}
					}
					if cmd.Tickets == nil {
						return
					}
					five := []contracts.HandedTicket{}
					for i, key := range []string{"a", "b", "c", "d", "e"} {
						five = append(five, draft(key, []int{i + 1}, []string{}, a.repo.Id))
					}
					// The risky one is not the last.
					for i := range five[2:] {
						five[i+2].Needs = []string{"a"}
					}
					five[0].Risks = []contracts.RiskKind{contracts.RiskKindMoney}
					five[1].Size = contracts.ModelSizeSmall
					cmd.Tickets = &five
				}
				idea := a.started("Pay later")
				yeses := 1
				for range 40 {
					a.work()
					cards := a.cards("")
					if len(cards) == 0 {
						break
					}
					for _, role := range cards[0].MayDecide {
						card := testkit.Get[contracts.Decision](t, a.store, cards[0].Id)
						if !open(card) {
							break
						}
						cmd, note := seen(card), "Checked"
						cmd.Answer, cmd.Note = "yes", &note
						before := a.token
						if many {
							a.token = string(role)
						}
						want[contracts.CommandAnswer](t, a.send("POST", "/commands/decide", cmd), 200)
						yeses++
						if !open(testkit.Get[contracts.Decision](t, a.store, card.Id)) {
							a.startNow(card.Id)
						}
						a.token = before
					}
				}
				if yeses != wanted {
					t.Errorf("%d yeses, not %d: %s", yeses, wanted, stages(a))
				}
				wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDone)
				for _, ticket := range a.tickets() {
					wantState(t, ticket.State, c.done)
				}
			})
		}
	}
}

// Whatever its gates are set to, a risky ticket waits for a person.
func TestARiskyTicketWaitsWhenEveryGateGoesOnByItself(t *testing.T) {
	a := newAgents(t, "production")
	a.strategy(func(s *contracts.Strategy) {
		s.Gates = contracts.StrategyGates{What: contracts.GateModeAuto, Look: contracts.GateModeAuto, PlanPrice: contracts.GateModeAuto}
		s.Tries, s.Reviewers = contracts.TriesValueResult, contracts.ReviewerCounts{}
	})
	a.change = func(_ contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			(*cmd.Tickets)[0].Risks = []contracts.RiskKind{contracts.RiskKindSignIn}
		}
	}
	a.started("Pay later")
	a.work()
	if cards := a.cards(""); len(cards) != 1 || cards[0].Kind != contracts.DecisionKindAccept || count(a, "review") != 3 {
		t.Fatal(a.openKinds(), stages(a))
	}
}

func TestAPartOfTheWayAndOnLater(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.idea("Pay later")
	begin := func(until contracts.IdeaUntil) {
		t.Helper()
		cmd := startCommand(contracts.ItemKindIdea, idea.Id)
		if until != "" {
			cmd.Until = &until
		}
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/start", cmd), 200)
		a.work()
	}
	for _, step := range []struct {
		until contracts.IdeaUntil
		gate  contracts.DecisionKind
		ran   string
	}{
		{contracts.IdeaUntilWhat, contracts.DecisionKindWhat, "prd"},
		{contracts.IdeaUntilLook, contracts.DecisionKindLook, "screens"},
		{contracts.IdeaUntilPlanPrice, contracts.DecisionKindPlanPrice, "slicing"},
	} {
		begin(step.until)
		a.yes(step.gate)
		a.work()
		wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDone)
		// Each stage has a second reader, and none is done twice.
		if last := a.ran[len(a.ran)-1]; last != step.ran+":Second reader" || count(a, step.ran) != 2 {
			t.Fatal(stages(a))
		}
	}
	if len(a.tickets()) != 2 || count(a, "plan") != 0 {
		t.Fatal(stages(a))
	}
	begin("")
	a.acceptAll()
	wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDone)
	if count(a, "prd") != 2 || count(a, "slicing") != 2 || count(a, "release") != 2 {
		t.Fatal(stages(a))
	}
}

func TestATicketPlanWaitsForWhatItNeeds(t *testing.T) {
	a := newAgents(t, "production")
	a.screens = false
	a.change = func(_ contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if cmd.Tickets != nil {
			*cmd.Tickets = append(*cmd.Tickets, draft("c", []int{2}, []string{}, a.repo.Id))
		}
	}
	a.split()
	// The first and the third do not need each other. The second needs the first.
	planned := func() (numbers []string) {
		for _, run := range testkit.List[contracts.StageRun](t, a.store) {
			if run.Stage == contracts.StageKeyPlan {
				numbers = append(numbers, a.ticketNow(run.ItemId).Title)
			}
		}
		return numbers
	}
	if got := planned(); !slices.Equal(got, []string{"Ticket a", "Ticket c"}) {
		t.Fatal(got)
	}
	a.work()
	if got := planned(); len(got) != 2 {
		t.Fatal(got)
	}
	for _, card := range a.cards(contracts.DecisionKindAccept) {
		if a.ticketNow(card.ItemId).Title == "Ticket a" {
			a.answer(card, "yes")
		}
	}
	a.work()
	if got := planned(); !slices.Equal(got, []string{"Ticket a", "Ticket c", "Ticket b"}) {
		t.Fatal(got)
	}
}

// Saying “done” ends no stage. Its document does.
func TestAStageDoesNotEndWithoutItsDocument(t *testing.T) {
	a := newAgents(t, "production")
	idea := a.started("Pay later")
	stagesSeen := []string{}
	for range 40 {
		r := a.send("POST", "/jobs/take", takeCommand("mac"))
		if r.status == 204 {
			if len(a.cards("")) == 0 {
				break
			}
			for _, kind := range []contracts.DecisionKind{contracts.DecisionKindWhat, contracts.DecisionKindPlanPrice} {
				if len(a.cards(kind)) > 0 {
					a.yes(kind)
				}
			}
			if len(stagesSeen) == 6 {
				break
			}
			continue
		}
		d := want[contracts.JobDelivery](t, r, 200)
		stage := d.StageRun.Stage
		if d.Job.Copy == nil && (d.StageRun.ItemId == idea.Id || stage == contracts.StageKeyPlan) {
			cmd := a.result(d)
			none := cmd
			none.CommandId, none.Documents, none.Tickets, none.Tasks = id(), []contracts.HandedDocument{}, nil, nil
			refused(t, a.send("POST", "/commands/hand-in", none, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
			if run := testkit.Get[contracts.StageRun](t, a.store, d.StageRun.Id); run.State != contracts.StageRunStateRunning {
				t.Fatalf("%s is %s", stage, run.State)
			}
			stagesSeen = append(stagesSeen, string(stage))
			a.handIn(d, cmd)
			continue
		}
		a.handIn(d, a.result(d))
	}
	slices.Sort(stagesSeen)
	if got := strings.Join(slices.Compact(stagesSeen), " "); got != "discovery map plan prd screens slicing" {
		// The first ticket has no screen, so its plan is made as well.
		t.Fatal(got)
	}
}

// A part that comes back is done again as a part.
func TestAPartOfASplitThatIsRefusedStaysAPart(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{row("S1", "Pay"), row("S2", "See the rest")}
	mapped(a, &rows)
	a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	first := a.tickets()
	a.sendBack(contracts.DecisionKindLook, "Pay on one page", contracts.StageKeyMap)
	rows = []contracts.MapRow{row("S1", "Pay on one page"), row("S2", "See the rest")}
	place, how, refusals := "PAY-3", "Read it", 0
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyMap && d.Job.Copy == nil {
			cmd.Documents[0].Screens = &rows
		}
		if d.StageRun.Stage != contracts.StageKeySlicing {
			return
		}
		if d.Job.Copy != nil {
			// The second reader stops the tickets that were just made, once.
			if refusals == 1 {
				refusals++
				cmd.Findings = &[]contracts.Finding{{Text: "A risk is missing", Place: &place, HowToSee: &how, Blocks: true}}
			}
			return
		}
		one := draft("again", []int{1}, []string{}, a.repo.Id)
		one.ScreenIds = []string{"S1"}
		if refusals == 0 {
			// It forgets the screen, once.
			refusals++
			one.ScreenIds = []string{}
		}
		cmd.Tickets = &[]contracts.HandedTicket{one}
	}
	a.work()
	open, cancelled := a.kept()
	if refusals != 2 || len(open) != 2 || len(cancelled) != 2 || open[0].Id != first[1].Id {
		t.Fatalf("%d refusals, open %+v, cancelled %+v", refusals, open, cancelled)
	}
	if !slices.Equal(open[0].NeedsIds, []string{open[1].Id}) {
		t.Fatal(open[0].NeedsIds, open[1].Id)
	}
}

func TestACancelledTicketIsNotSplitAgain(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{row("S1", "Pay"), row("S2", "See the rest")}
	mapped(a, &rows)
	a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	a.yes(contracts.DecisionKindPlanPrice)
	before := count(a, "slicing")
	second := a.tickets()[1]
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel",
		contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: second.Id}), 200)
	a.work()
	if count(a, "slicing") != before {
		t.Fatal("a cancelled ticket began a new split:", stages(a))
	}
	a.sendBack(contracts.DecisionKindLook, "A page for the receipt", contracts.StageKeyMap)
	rows = append(rows, row("S3", "The receipt"))
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyMap && d.Job.Copy == nil {
			cmd.Documents[0].Screens = &rows
		}
		if cmd.Tickets != nil {
			one := draft("new", []int{1}, []string{}, a.repo.Id)
			one.ScreenIds = []string{"S3"}
			cmd.Tickets = &[]contracts.HandedTicket{one}
		}
	}
	a.work()
	if open, cancelled := a.kept(); len(open) != 2 || len(cancelled) != 1 || cancelled[0].Id != second.Id {
		t.Fatalf("%+v %+v", open, cancelled)
	}
}

func TestAPointWithoutATicketStopsTheYes(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{row("S1", "Pay"), row("S2", "See the rest")}
	mapped(a, &rows)
	a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	cancel := func(ticket contracts.Ticket) {
		t.Helper()
		want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel",
			contracts.CancelCommand{CommandId: id(), ItemKind: contracts.ItemKindTicket, ItemId: ticket.Id}), 200)
	}
	second := a.tickets()[1]
	cancel(second)
	yes := seen(a.card(contracts.DecisionKindPlanPrice))
	yes.Answer = "yes"
	answer := a.send("POST", "/commands/decide", yes)
	refused(t, answer, 409, contracts.ErrorCodeWrongStep)
	for _, words := range []string{"Point 2 “See what is left”", "The screen “Screen S2”"} {
		if !strings.Contains(string(answer.body), words) {
			t.Fatalf("does not name %s: %s", words, answer.body)
		}
	}
	a.begin(contracts.ItemKindTicket, second.Id)
	a.yes(contracts.DecisionKindPlanPrice)

	// After the yes, a person leaves out what they want.
	cancel(second)
	a.sendBack(contracts.DecisionKindLook, "Pay on one page", contracts.StageKeyMap)
	rows = []contracts.MapRow{row("S1", "Pay on one page"), row("S2", "See the rest")}
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.StageRun.Stage == contracts.StageKeyMap && d.Job.Copy == nil {
			cmd.Documents[0].Screens = &rows
		}
		if cmd.Tickets != nil {
			one := draft("again", []int{1}, []string{}, a.repo.Id)
			one.ScreenIds = []string{"S1"}
			cmd.Tickets = &[]contracts.HandedTicket{one}
		}
	}
	a.work()
	a.yes(contracts.DecisionKindPlanPrice)
}
