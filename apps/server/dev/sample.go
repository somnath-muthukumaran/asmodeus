package main

// The sample organisation. The words and numbers are made up.

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/documents"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// computer is the one that a person's jobs are on. The pretend runner takes the
// jobs of two of these names.
func computer(person string) string {
	if person == "niklaus" {
		return "Niklaus's computer"
	}
	return strings.ToUpper(person[:1]) + person[1:] + "'s laptop"
}

type appData struct {
	key, name, strategy string
	repositories        []string
}

var apps = []appData{
	{"PAY", "Payments Platform", "production", []string{"payments-api", "web-shop", "orders"}},
	{"MER", "Merchant Portal", "mvp", []string{"merchant-portal"}},
	{"PTN", "Partner Dashboard", "prototype", []string{"partner-dashboard"}},
	{"OPS", "Ops Console", internalTool, []string{"ops-console"}},
	{"LAB", "Sandbox", "spike", []string{"sandbox"}},
}

// internalTool is the key of the own strategy of the sample.
const internalTool = "own-1"

// connections are how the others stand with their coding tools.
var connections = map[string][]contracts.ToolConnection{
	"priya":  {{Tool: "claude", State: contracts.ToolConnectionStateConnected}},
	"ishaan": {{Tool: "claude", State: contracts.ToolConnectionStateConnected}, {Tool: "codex", State: contracts.ToolConnectionStateNotInstalled}},
	"sana": {
		{Tool: "claude", State: contracts.ToolConnectionStateConnected}, {Tool: "codex", State: contracts.ToolConnectionStateConnected},
		{Tool: "opencode", State: contracts.ToolConnectionStateNotReady},
	},
	"rahul": {{Tool: "claude", State: contracts.ToolConnectionStateExpired}},
	"kavya": {{Tool: "claude", State: contracts.ToolConnectionStateConnected}, {Tool: "codex", State: contracts.ToolConnectionStateConnected}},
}

// ownStrategy is made from MVP: nobody signs the screens of a tool of the team.
func (f *filler) ownStrategy() contracts.KeptStrategy {
	by, own := f.person("niklaus").Id, f.defaults.Strategies.Strategies["mvp"]
	own.Name, own.Custom, own.For = "Internal tool", true, "Tools for our own team"
	own.Stages.Discovery, own.Stages.Ux, own.Gates.Look = "off", "off", "none"
	own.TicketBudgetUSD = 10
	return contracts.KeptStrategy{Key: internalTool, Base: "mvp", MadeBy: &by, Strategy: own}
}

type ideaData struct {
	number, app, title, owner string
	state                     contracts.IdeaState
	horizon                   contracts.Horizon
	goal, problem             string
	// opened and since are days before now.
	opened, since int
	wanted        []string
}

var ideas = []ideaData{
	{"IDEA-5", "PAY", "Faster checkout", "priya", "done", "now", "Reliability",
		"Shoppers leave checkout when it is slow on a phone.", 40, 18, nil},
	{"IDEA-7", "PAY", "Refunds overhaul", "priya", "in_build", "now", "Faster refunds",
		"Support can only refund a whole payment. When one item is faulty, agents refund everything.", 32, 10, nil},
	{"IDEA-9", "PAY", "Store credit", "niklaus", "in_build", "now", "New ways to pay",
		"A refund takes up to 5 days to arrive. Many shoppers would take credit at once.", 26, 9, nil},
	{"IDEA-11", "PAY", "Payments reliability", "kavya", "in_build", "now", "Reliability",
		"Payouts and bank files sometimes differ, and shops learn about chargebacks too late.", 34, 12, nil},
	{"IDEA-12", "PAY", "Multi-currency wallets", "priya", "discovery", "later", "New ways to pay",
		"Shops that sell abroad want to keep more than one currency.", 11, 1, nil},
	{"IDEA-13", "PAY", "Saved cards redesign", "priya", "screens", "next", "Merchant self-serve",
		"People cannot see or remove the cards they saved.", 18, 2, nil},
	{"IDEA-14", "PAY", "Merchant payouts dashboard", "priya", "split", "now", "Merchant self-serve",
		"Merchants cannot see when a payout arrives, or why it is late.", 21, 1, nil},
	{"IDEA-15", "PAY", "Refund reasons report", "priya", "requirements", "next", "Faster refunds",
		"Nobody can see why refunds are made.", 0, 0, nil},
	{"IDEA-16", "PAY", "Dispute evidence uploads", "priya", "screens", "now", "Disputes and risk",
		"Shops send dispute evidence by email, and files get lost.", 13, 1, nil},
	{"IDEA-17", "PAY", "Bulk refunds from a CSV", "rahul", "new", "next", "Faster refunds",
		"Support refunds dozens of orders one by one after an outage.", 2, 2, []string{"priya", "sana", "kavya"}},
	{"IDEA-18", "PAY", "Payout delay text messages", "sana", "new", "later", "Merchant self-serve",
		"Merchants miss the email when a payout is late.", 5, 5, []string{"priya"}},
	{"IDEA-21", "MER", "Merchant store credit", "priya", "in_build", "now", "New ways to pay",
		"Shops give store credit, but they cannot see how much is still open.", 28, 8, nil},
	{"IDEA-22", "PTN", "Partner payouts", "priya", "in_build", "now", "Merchant self-serve",
		"Partners ask by email what they earned last month.", 20, 7, nil},
}

// track is one part of a ticket: so many tasks, so many done, and what the next
// one does.
type track struct {
	part        string
	done, total int
	next        contracts.TaskState
}

type ticketData struct {
	number, idea, title, owner string
	state                      contracts.TicketState
	spend, limit               float64
	release                    string
	needs                      []string
	tracks                     []track
}

// planned is what the plan of a ticket says about one task. After names the
// tasks that come before it, by their part and number.
type planned struct {
	title string
	files []string
	after []string
}

// plans are the tasks of the tickets that have a plan to look at.
var plans = map[string]map[string][]planned{
	"PAY-131": {
		"BE": {
			{"Schema migration", []string{"db/migrations/0042_partial_refunds.sql"}, nil},
			{"Ledger entries", []string{"src/ledger/entries.ts", "src/ledger/entries.test.ts"}, nil},
			{"Refund service", []string{"src/refunds/service.ts"}, []string{"BE1"}},
			{"Refund endpoint", []string{"src/refunds/endpoint.ts", "src/ledger/entries.ts"}, []string{"BE1", "BE2"}},
			{"Refund webhooks", []string{"src/webhooks/refunds.ts"}, []string{"BE3", "BE4"}},
			{"Agreement tests", []string{"tests/contract/refunds.spec.ts"}, []string{"BE4"}},
		},
		"FE": {
			{"Refund form", []string{"src/refunds/RefundForm.tsx"}, nil},
			{"Partial amount input", []string{"src/refunds/AmountInput.tsx"}, []string{"FE1"}},
			{"Refund status in the list", []string{"src/payments/StatusBadge.tsx"}, []string{"FE2"}},
		},
		"QA": {
			{"Test plan", []string{"tests/plans/refunds.md"}, nil},
			{"API tests", []string{"tests/api/refunds.partial.spec.ts"}, []string{"QA1", "BE4"}},
			{"UI tests", []string{"tests/ui/refund-form.spec.ts"}, []string{"QA1", "FE2"}},
			{"Evidence pack", []string{"tests/evidence/refunds.md"}, []string{"QA2", "QA3"}},
		},
	},
}

const (
	idle    = contracts.TaskStateNotStarted
	working = contracts.TaskStateWorking
	stuck   = contracts.TaskStateStuck
	waiting = contracts.TaskStateWaiting
)

// A ticket comes after the ones it needs.
var tickets = []ticketData{
	{"PAY-118", "IDEA-5", "Saved addresses at checkout", "priya", "released", 7.2, 12, "PAY-R3", nil,
		[]track{{"BE", 3, 3, idle}, {"FE", 4, 4, idle}, {"QA", 3, 3, idle}}},
	{"PAY-119", "IDEA-5", "Checkout loads twice on slow phones", "sana", "released", 1.4, 5, "PAY-R3", nil,
		[]track{{"FE", 2, 2, idle}, {"QA", 1, 1, idle}}},
	{"PAY-132", "IDEA-7", "Refund API v2", "sana", "in_test", 6.1, 14, "PAY-R4", nil,
		[]track{{"BE", 5, 5, idle}, {"QA", 3, 3, idle}}},
	{"PAY-31", "", "Refund webhook fires twice", "sana", "in_test", 2.8, 6, "PAY-R4", nil,
		[]track{{"BE", 2, 2, idle}, {"QA", 3, 3, idle}}},
	{"PAY-122", "IDEA-7", "Refund status page", "priya", "ready_to_release", 6.8, 12, "PAY-R4", nil,
		[]track{{"BE", 4, 4, idle}, {"FE", 6, 6, idle}, {"QA", 5, 5, idle}}},
	{"PAY-131", "IDEA-7", "Partial refunds", "priya", "in_dev", 9.4, 20, "PAY-R4", []string{"PAY-132"},
		[]track{{"BE", 2, 6, stuck}, {"FE", 1, 3, waiting}, {"QA", 1, 4, idle}}},
	{"PAY-137", "IDEA-7", "Refund reasons in the support console", "priya", "waiting_for_screens", 0.6, 8, "PAY-R4",
		[]string{"PAY-131"}, nil},
	{"PAY-150", "IDEA-9", "Instant store credit", "niklaus", "dev_plan", 3.1, 25, "PAY-R5", nil, nil},
	{"PAY-151", "IDEA-9", "Credit balance at checkout", "niklaus", "ready_for_plan", 0, 15, "PAY-R5",
		[]string{"PAY-150"}, nil},
	{"PAY-138", "IDEA-11", "Settlement reconciliation", "meera", "in_dev", 11.3, 30, "PAY-R5", nil,
		[]track{{"BE", 7, 10, working}, {"QA", 3, 6, idle}}},
	{"PAY-135", "IDEA-11", "Chargeback alerts", "meera", "dev_plan", 8, 8, "PAY-R5", nil, nil},
	{"PAY-34", "", "Refund email shows the wrong amount", "sana", "in_test", 0.6, 4, "", nil,
		[]track{{"BE", 2, 2, idle}, {"QA", 2, 2, idle}}},
	{"PAY-140", "IDEA-11", "UPI autopay", "niklaus", "in_dev", 3.3, 16, "", nil,
		[]track{{"BE", 2, 9, stuck}, {"FE", 0, 4, idle}, {"QA", 1, 5, idle}}},
	{"PAY-129", "", "Invoice PDFs", "priya", "in_review", 5.1, 12, "", nil,
		[]track{{"BE", 4, 4, idle}, {"FE", 3, 3, idle}, {"QA", 2, 4, idle}}},
	// The split of the payouts, before anybody has said yes to its price.
	{"PAY-160", "IDEA-14", "Payout ledger API", "priya", "ready_for_plan", 0, 10, "", nil, nil},
	{"PAY-161", "IDEA-14", "Payout delay detection job", "priya", "ready_for_plan", 0, 8, "", nil, nil},
	{"PAY-162", "IDEA-14", "Payouts list and detail", "priya", "ready_for_plan", 0, 12, "", nil, nil},
	{"PAY-163", "IDEA-14", "Delay alerts", "priya", "waiting_for_screens", 0, 7, "", []string{"PAY-161"}, nil},
	{"PAY-164", "IDEA-14", "Payout settings", "priya", "waiting_for_screens", 0, 8, "", nil, nil},
	{"MER-22", "IDEA-21", "Refund screen in the merchant portal", "ishaan", "in_dev", 3.2, 12, "MER-R2", nil,
		[]track{{"FE", 1, 4, working}, {"QA", 0, 2, idle}}},
	{"MER-24", "IDEA-21", "Store credit balance on the dashboard", "priya", "waiting_for_screens", 0.9, 8, "MER-R2",
		nil, nil},
	{"OPS-9", "", "Refund approvals queue for support", "kavya", "in_test", 4.2, 10, "", nil,
		[]track{{"BE", 3, 3, idle}, {"FE", 2, 2, idle}, {"QA", 1, 3, idle}}},
	{"PTN-7", "IDEA-22", "Partner payout report", "rahul", "dev_plan", 0.4, 3, "", nil,
		[]track{{"BE", 0, 3, idle}}},
}

type releaseData struct {
	number, app, name string
	// due is in days from now.
	due   int
	owner string
	state contracts.ReleaseState
	// tickets in the order in which they are merged.
	tickets []string
}

var releases = []releaseData{
	{"PAY-R3", "PAY", "Faster checkout", -18, "kavya", "released", []string{"PAY-118", "PAY-119"}},
	{"PAY-R4", "PAY", "Refunds launch", -2, "priya", "planned",
		[]string{"PAY-122", "PAY-132", "PAY-31", "PAY-131", "PAY-137"}},
	{"PAY-R5", "PAY", "Store credit", 19, "priya", "planned",
		[]string{"PAY-150", "PAY-151", "PAY-138", "PAY-135"}},
	{"MER-R2", "MER", "Self-serve refunds", 12, "priya", "planned", []string{"MER-22", "MER-24"}},
}

// sampled is what the rest of the data points at.
type sampled struct {
	drawn []contracts.Screen
	// requirementsBefore is the signed version of the refunds.
	requirementsBefore contracts.Document
	*filler
	apps      map[string]*contracts.App
	repos     map[string][]*contracts.Repository
	ideas     map[string]*contracts.Idea
	tickets   map[string]*contracts.Ticket
	releases  map[string]*contracts.Release
	documents map[string]*contracts.Document
	// jobs hold the ones that wait for a card, by the number of their item.
	jobs map[string]*contracts.Job
	// agreements are the ids of those in the payments app.
	agreements []string
	// working counts the agents that are at work.
	working int
}

func (f *filler) sample() {
	s := &sampled{
		filler: f, apps: map[string]*contracts.App{}, repos: map[string][]*contracts.Repository{},
		ideas: map[string]*contracts.Idea{}, tickets: map[string]*contracts.Ticket{},
		releases: map[string]*contracts.Release{}, documents: map[string]*contracts.Document{},
		jobs: map[string]*contracts.Job{},
	}
	s.organisation()
	for _, idea := range ideas {
		s.addIdea(idea)
	}
	s.addReleases()
	for _, ticket := range tickets {
		s.addTicket(ticket)
	}
	s.fillReleases()
	s.screens()
	s.cards()
	s.knowledge()
	s.chats()
	s.designerChat()
	s.counter("idea", 22)
	for key, last := range map[string]int{"PAY": 159, "MER": 24, "OPS": 9, "PTN": 7} {
		s.counter("ticket:"+s.apps[key].Id, last)
	}
	s.counter("release:"+s.apps["PAY"].Id, 5)
	s.counter("release:"+s.apps["MER"].Id, 2)
}

func (s *sampled) organisation() {
	people := []struct {
		name string
		role contracts.Role
	}{
		// The first Owner is who the desktop app signs in as.
		{"niklaus", "owner"}, {"priya", "product"}, {"ishaan", "design"}, {"sana", "developer"}, {"rahul", "qa"},
		{"kavya", "lead"}, {"meera", "admin"},
	}
	if s.alone {
		people = people[:1]
	}
	start := daysAgo(60)
	ids := []string{}
	for _, p := range people {
		person := &contracts.Person{
			Name: strings.ToUpper(p.name[:1]) + p.name[1:], Email: p.name + "@northwind.dev", Roles: []contracts.Role{p.role},
			Status: contracts.PersonStatusActive, AppIds: []string{},
		}
		if p.name == "niklaus" {
			person.Tools = &[]contracts.ToolHere{
				{Tool: "claude", Ready: true, Models: toolModels("claude-haiku-5-5", models["claude"], "claude-opus-5-5")},
				{Tool: "codex", Ready: true, Models: toolModels("gpt-6-luna", "gpt-6.2-sol", "gpt-6.2-astra")},
				{Tool: "opencode", Ready: true, Models: toolModels(localModel, localModel, localModel)},
			}
		}
		if states, ok := connections[p.name]; ok {
			person.Connections = &states
		}
		s.create(person, start)
		s.people[p.name] = person
		ids = append(ids, person.Id)
	}
	storage := contracts.OrganisationStorage("team_server")
	if s.alone {
		storage = "local"
	}
	s.create(&contracts.Organisation{
		Name: "Northwind", ShortName: "NW", Currency: "USD", TimeZone: "UTC", Week: "Monday to Friday",
		LogTime: "90 days", DocsPlace: "In the repository of each app", Storage: storage,
		OwnerIds: []string{s.person("niklaus").Id}, Strategies: &[]contracts.KeptStrategy{s.ownStrategy()},
	}, start)
	appIDs := []string{}
	for _, data := range apps {
		app := &contracts.App{Name: data.name, Key: data.key, Strategy: data.strategy, PeopleIds: ids}
		if data.key == "PAY" {
			month := 300.0
			app.Limits = &contracts.Limits{MonthUSD: &month}
			menu, last := slices.Clone(menuToday), len(menuToday)
			app.Menu, app.LastScreen = &menu, &last
		}
		// The sandbox tries a model of its own.
		if data.key == "LAB" {
			local := &contracts.ModelChoice{Provider: "opencode", Model: localModel}
			app.Models = &contracts.ModelChoices{Small: local, Standard: local, Strong: local}
		}
		s.create(app, start)
		s.apps[data.key] = app
		appIDs = append(appIDs, app.Id)
		for _, name := range data.repositories {
			repository := &contracts.Repository{
				AppId: app.Id, Name: name, Place: "/sample/" + name, MainBranch: "main", Languages: []string{},
				ProtectedFiles: []string{".env*"},
			}
			s.create(repository, start)
			commit := commitOf(repository.Id)
			repository.LastGoodCommit = &commit
			s.change(store.Change{Object: repository}, start)
			s.repos[data.key] = append(s.repos[data.key], repository)
		}
	}
	if all := s.repos["PAY"]; len(all) > 2 {
		for _, one := range []*contracts.Agreement{
			{FromRepositoryId: all[1].Id, ToRepositoryId: all[0].Id, Kind: contracts.AgreementKindOpenapi, File: "docs/contracts/payments-api.yaml",
				Names: &[]string{"payments-api"}, Version: 2, Tests: []string{"tests/contract/refunds.spec.ts"}},
			{FromRepositoryId: all[2].Id, ToRepositoryId: all[0].Id, Kind: contracts.AgreementKindEvents, File: "docs/contracts/ledger-events.yaml",
				Names: &[]string{"ledger-events"}, Version: 2, Tests: []string{"tests/contract/ledger.spec.ts"}},
		} {
			s.change(store.Change{Object: one}, start)
			s.agreements = append(s.agreements, one.Id)
		}
	}
	for _, p := range people {
		person := s.people[p.name]
		person.AppIds = appIDs
		s.change(store.Change{Object: person}, start)
	}
	if !s.alone {
		s.create(&contracts.Person{
			Name: "Arjun", Email: "arjun@northwind.dev", Roles: []contracts.Role{"developer"}, Status: contracts.PersonStatusInvited,
			AppIds: appIDs, Invitation: &contracts.InvitedBy{PersonId: s.person("niklaus").Id, At: daysAgo(2)},
		}, daysAgo(2))
	}
}

func screen(id, name, under string) contracts.MenuScreen {
	one := contracts.MenuScreen{Id: id, Name: name}
	if under != "" {
		one.Under = &under
	}
	return one
}

// menuToday are the screens of the payments app.
var menuToday = []contracts.MenuScreen{
	screen("M1", "Payments", ""), screen("M2", "Refunds", "M1"), screen("M3", "Refunds list", "M2"),
	screen("M4", "Refund form", "M2"), screen("M5", "Payouts", "M1"), screen("M6", "Account", ""),
	screen("M7", "Payment details", "M6"), screen("M8", "Settings", ""),
}

func added(id, name, under, why string) contracts.MapRow {
	return contracts.MapRow{Id: id, Name: name, Change: contracts.MapRowChangeNew, Why: why, Under: &under}
}

func changed(id, name, of, why string) contracts.MapRow {
	return contracts.MapRow{Id: id, Name: name, Change: contracts.MapRowChangeChanged, Why: why, Of: &of}
}

// screenMaps are the screens that ideas add or change.
var screenMaps = map[string][]contracts.MapRow{
	"IDEA-14": {
		added("S1", "Payouts list", "M5", "Every payout and its state"),
		added("S2", "Payout detail", "M5", "One payout with its refunds"),
		added("S3", "Delay alert", "M5", "Says why a payout is late"),
		added("S4", "Payout settings", "M8", "Who hears about a delay"),
	},
	"IDEA-7": {
		changed("S1", "Refund form", "M4", "Asks for the amount and the reason"),
		added("S2", "Refund confirmation", "M2", "Shows what will happen before it is sent"),
		changed("S3", "Refunds list", "M3", "Shows who refunded and why"),
		added("S4", "Refund status", "M6", "Customers see where their refund is"),
	},
	"IDEA-13": {
		changed("S1", "Payment details", "M7", "Links to Saved cards"),
		added("S2", "Saved cards", "M6", "New in the menu"),
		added("S3", "Add card", "S2", "The form for a new card"),
		added("S4", "Card removed", "S2", "A message with Undo"),
	},
	"IDEA-16": {
		changed("S1", "Refunds list", "M3", "Shows a link when a refund has a dispute"),
		added("S2", "Disputes", "M1", "New in the menu"),
		added("S3", "Disputes list", "S2", "Every dispute with its last day to answer"),
		added("S4", "Dispute overview", "S2", "One dispute, its evidence and its answer"),
	},
}

type ideaStage struct {
	stage    contracts.StageKey
	state    contracts.IdeaState
	document contracts.DocumentType
}

var ideaStages = []ideaStage{
	{"discovery", "discovery", "brief"}, {"prd", "requirements", "requirements"}, {"map", "screen_map", "screen_map"},
	{"screens", "screens", "screen"}, {"slicing", "split", "split"},
}

func (s *sampled) addIdea(d ideaData) {
	app := s.apps[d.app]
	wanted := []string{}
	if !s.alone {
		for _, name := range d.wanted {
			wanted = append(wanted, s.people[name].Id)
		}
	}
	idea := &contracts.Idea{
		Number: d.number, AppId: app.Id, Title: d.title, OwnerId: s.person(d.owner).Id, Problem: &d.problem,
		Horizon: &d.horizon, Goal: &d.goal, WantedByIds: wanted, Flags: []contracts.Flag{},
	}
	if d.number == "IDEA-14" {
		limit := 45.0
		idea.Range, idea.Limit = &contracts.PriceRange{Low: 25, High: 35}, &limit
	}
	// Screens are left out where there is nothing to see.
	var skipped []string
	if app.Strategy == "prototype" {
		skipped = []string{"screen_map", "screens"}
	}
	// It is known with the requirements.
	if d.state != "new" && d.state != "discovery" {
		screens := skipped == nil && d.number != "IDEA-15"
		idea.ScreensChange = &screens
	}
	s.idea(idea, d.state, skipped, daysAgo(d.opened), daysAgo(d.since))
	s.ideas[d.number] = idea
	if d.state == "new" {
		return
	}
	// Where the idea is among its stages. An idea in build is after all of them.
	at := slices.IndexFunc(ideaStages, func(x ideaStage) bool { return x.state == d.state })
	if at < 0 {
		at = len(ideaStages)
	}
	for i, x := range ideaStages[:min(at+1, len(ideaStages))] {
		when := daysAgo(d.since)
		if slices.Contains(skipped, string(x.state)) {
			s.stage(contracts.ItemKindIdea, idea.Id, x.stage, app.Strategy, "skipped", 1, when)
			continue
		}
		to := contracts.StageRunState("done")
		state := contracts.DocumentStateSigned
		if i == at {
			to, state = "running", ""
			if x.stage == "screens" || x.stage == "slicing" {
				to, state = "deciding", contracts.DocumentStateInReview
			}
		}
		// The map waits for the same yes as the screens.
		if x.stage == "map" && d.state == "screens" {
			state = contracts.DocumentStateInReview
		}
		run := s.stage(contracts.ItemKindIdea, idea.Id, x.stage, app.Strategy, to, 1, when)
		if state == "" {
			w := holding{run: run, by: d.owner, computer: computer(d.owner)}
			// A question holds the research of the wallets.
			w.held = d.number == "IDEA-12"
			if s.alone && d.number == "IDEA-15" {
				w.computer = "Niklaus's laptop"
			}
			job := s.job(w, when)
			if s.jobs[d.number] = job; w.held {
				s.cost(job, run, app.Id, &idea.Id, "", d.owner, 0.24, when)
			}
			if d.number == "IDEA-15" {
				section := "Business checks"
				run.Draft = &contracts.StageDraft{Text: reasonsSoFar, Section: &section}
				s.change(store.Change{Object: run}, when)
			}
			continue
		}
		job := s.job(holding{run: run, by: d.owner, computer: computer(d.owner), ended: true}, when)
		s.cost(job, run, app.Id, &idea.Id, "", d.owner, 0.4, when)
		content := fmt.Sprintf("# %s\n\n%s\n", d.title, d.problem)
		if x.document == contracts.DocumentTypeRequirements {
			content = requirementsOf(d.title, d.problem)
			if d.number == "IDEA-7" {
				content = refundsBefore
			}
			if d.number == "IDEA-14" {
				content = strings.Replace(content, "1. "+d.problem+" This is no longer so.", payoutPoints, 1)
			}
		}
		s.documents[d.number+"/"+string(x.document)] =
			s.document(contracts.ItemKindIdea, idea.Id, d.number, x.document, 1, nil, state, content, when)
		if x.document == contracts.DocumentTypeRequirements {
			s.points(s.documents[d.number+"/requirements"], when)
		}
		if rows, ok := screenMaps[d.number]; ok && x.document == contracts.DocumentTypeScreenMap {
			screenMap := s.documents[d.number+"/screen_map"]
			screenMap.Screens, screenMap.Menu = &rows, &menuToday
			s.change(store.Change{Object: screenMap}, when)
		}
	}
	// The requirements of the refunds changed after they were signed.
	if d.number != "IDEA-7" {
		return
	}
	when := minutesAgo(40)
	run := s.stage(contracts.ItemKindIdea, idea.Id, "prd", app.Strategy, "deciding", 2, when)
	s.job(holding{run: run, by: d.owner, computer: computer(d.owner), ended: true}, when)
	key := d.number + "/requirements"
	s.requirementsBefore = *s.documents[key]
	s.documents[key] = s.document(contracts.ItemKindIdea, idea.Id, d.number, "requirements", 2, s.documents[key],
		contracts.DocumentStateInReview, refunds, when)
	s.points(s.documents[key], when)
	for _, part := range *s.documents[key].Parts {
		if strings.HasPrefix(part.Text, "- A refund of shipping alone") {
			words := part.Text + ", and the tax of the shipping is refunded with it"
			s.create(&contracts.Suggestion{
				DocumentId: s.documents[key].Id, Kind: contracts.SuggestionKindChange, PartId: &part.Id, Was: &part.Text, Text: &words,
				Why:         "The point about tax says that each item has its own, and shipping has one too.",
				SuggestedBy: contracts.SuggestedByAgent, State: contracts.SuggestionStateOpen,
			}, when)
		}
	}
}

// points are read from the text, as after a change by a person.
func (s *sampled) points(document *contracts.Document, at time.Time) {
	found, _ := documents.Points(*document.Content)
	points, last := make([]contracts.Point, len(found)), 0
	for i, p := range found {
		points[i], last = contracts.Point{Number: p.Number, Text: p.Text}, max(last, p.Number)
	}
	document.Points, document.LastPoint = &points, &last
	s.change(store.Change{Object: document}, at)
}

const payoutPoints = `1. Merchants see every payout and its state
2. A payout shows the refunds that are in it
3. The amounts are the same as in the ledger
4. A payout that is late is found within an hour
5. Merchants read why a payout is late
6. Merchants choose who hears about a delay`

// payouts is the split of the payouts dashboard: what each ticket covers, where
// it is built, and what it may cost.
var payouts = map[string]struct {
	points       []int
	screens      []string
	repositories []int
	low, high    float64
	size         contracts.ModelSize
	risks        []contracts.RiskKind
}{
	"PAY-160": {[]int{3}, []string{}, []int{0}, 6, 8, contracts.ModelSizeStrong, []contracts.RiskKind{contracts.RiskKindMoney}},
	"PAY-161": {[]int{4}, []string{}, []int{0}, 4, 6, contracts.ModelSizeStandard, nil},
	"PAY-162": {[]int{1, 2}, []string{"S1", "S2"}, []int{1}, 7, 9, contracts.ModelSizeStandard, nil},
	"PAY-163": {[]int{5}, []string{"S3"}, []int{1}, 5, 7, contracts.ModelSizeStandard, nil},
	"PAY-164": {[]int{6}, []string{"S4"}, []int{0, 1}, 3, 5, contracts.ModelSizeSmall, nil},
}

func requirementsOf(title, problem string) string {
	return "# " + title + "\n\n## What was assumed\n\nNothing.\n\n## Problem\n\n" + problem +
		"\n\n## Who it is for\n\nThe people who meet this problem in their daily work.\n\n## What it must do\n\n1. " + problem +
		" This is no longer so.\n\n## Business checks\n\n- A person tries it and sees the difference.\n\n## Out of scope\n\n" +
		"Everything else.\n\n## Data and privacy\n\nNo new data about people.\n\n## Open questions\n\nNone.\n"
}

// refundsBefore is the version that was signed first.
var refundsBefore = strings.NewReplacer(
	"Shipping is refunded only when support chooses it. It is never added by itself.\n\nTax is rounded for each item, not for the whole order.",
	"Nothing.",
	"5. Shipping can be refunded on its own\n6. Tax is worked out for each item\n", "6. Tax is worked out for the whole order\n",
	"- A refund of shipping alone leaves every item paid\n", "",
	"- Refunds to another card\n", "- Refunds of shipping\n- Refunds to another card\n",
).Replace(refunds)

// reasonsSoFar is what an agent has written of the requirements until now.
const reasonsSoFar = `## Problem

Nobody knows why customers want their money back. The reasons are kept, but only one order at a time.

## Who it is for

Product and support, who look for what goes wrong again and again.

## What it must do

1. The report shows how often each reason was chosen in a month
2. It can be narrowed to one product
3. The numbers match the list of refunds`

const refunds = `# Refunds overhaul

## What was assumed

Shipping is refunded only when support chooses it. It is never added by itself.

Tax is rounded for each item, not for the whole order.

## Problem

Support can only refund a whole payment. When one item in an order is faulty, agents refund everything and ask the customer to pay again, or they send store credit by hand.

Both take about 9 minutes per case, and customers complain about paying twice.

## Who it is for

Support agents who handle refunds every day, and the merchants who see those refunds in their payouts.

## What it must do

1. Support can refund part of a payment
2. A refund can never be more than what remains
3. Every refund has a reason from a fixed list
4. The customer sees each refund with its date
5. Shipping can be refunded on its own
6. Tax is worked out for each item
7. A refund can be taken back within 10 minutes
8. The page shows where a refund is

## Business checks

- An order of $80 with one item of $20: after a refund of that item, $60 remains
- A second refund of $70 on the same order is refused, and the page says why
- A refund of shipping alone leaves every item paid

## Out of scope

- Refunds to another card
- Store credit

## Data and privacy

The reason of a refund is kept with the order. The customer sees the reason, not the name of the agent.

## Open questions

None.
`

func (s *sampled) addReleases() {
	for _, d := range releases {
		date := daysAgo(-d.due).Format(time.DateOnly)
		release := &contracts.Release{
			Number: d.number, AppId: s.apps[d.app].Id, Name: d.name, Date: &date, OwnerId: s.person(d.owner).Id,
			State: contracts.ReleaseStatePlanned, TicketIds: []string{}, Commits: []contracts.RepositoryCommit{},
			Flags: []contracts.Flag{},
		}
		s.create(release, daysAgo(32))
		s.releases[d.number] = release
	}
}

func (s *sampled) fillReleases() {
	for _, d := range releases {
		release := s.releases[d.number]
		for _, number := range d.tickets {
			release.TicketIds = append(release.TicketIds, s.tickets[number].Id)
		}
		s.change(store.Change{Object: release}, daysAgo(20))
		if d.state != contracts.ReleaseStateReleased {
			continue
		}
		for _, repository := range s.repos[d.app] {
			release.Commits = append(release.Commits,
				contracts.RepositoryCommit{RepositoryId: repository.Id, Commit: *repository.LastGoodCommit})
		}
		for _, state := range []contracts.ReleaseState{"merging", "ready_to_release", "released"} {
			release.State = state
			s.change(store.Change{Object: release}, daysAgo(18))
		}
	}
}

// repository is where the tasks of a part of a ticket go.
func (s *sampled) repository(ticket, part string) *contracts.Repository {
	app, _, _ := strings.Cut(ticket, "-")
	all := s.repos[app]
	// The new refund API is tried where it is used.
	if (part == "FE" || ticket == "PAY-132") && part != "BE" && len(all) > 1 {
		return all[1]
	}
	return all[0]
}

func (s *sampled) addTicket(d ticketData) {
	key, _, _ := strings.Cut(d.number, "-")
	app := s.apps[key]
	started := !slices.Contains([]contracts.TicketState{"waiting_for_screens", "ready_for_plan", "dev_plan"}, d.state)
	limit, size := d.limit, contracts.ModelSizeStandard
	ticket := &contracts.Ticket{
		Number: d.number, AppId: app.Id, Title: d.title, OwnerId: s.person(d.owner).Id, Kind: contracts.TicketKindFeature,
		Limit: &limit, Size: &size, Flags: []contracts.Flag{}, Risks: []contracts.RiskKind{}, NeedsIds: []string{},
		Parts: []contracts.PartName{}, Links: []string{}, CodeAuthorIds: []string{},
		Repositories: []contracts.TicketRepository{},
		Covers:       contracts.TicketCovers{Points: []int{}, ScreenIds: []string{}},
	}
	if slices.Contains([]string{"PAY-31", "PAY-34", "PAY-119"}, d.number) {
		ticket.Kind = contracts.TicketKindBug
	}
	if slices.Contains([]string{"PAY-131", "PAY-132", "PAY-150"}, d.number) {
		ticket.Risks, size = []contracts.RiskKind{contracts.RiskKindMoney}, contracts.ModelSizeStrong
	}
	if one, ok := payouts[d.number]; ok {
		ticket.Covers = contracts.TicketCovers{Points: one.points, ScreenIds: one.screens}
		ticket.Range, size = &contracts.PriceRange{Low: one.low, High: one.high}, one.size
		ticket.Risks = append(ticket.Risks, one.risks...)
		for _, i := range one.repositories {
			ticket.Repositories = append(ticket.Repositories, contracts.TicketRepository{RepositoryId: s.repos[key][i].Id, Branch: d.number})
		}
	}
	switch d.number {
	case "PAY-137":
		ticket.Covers.ScreenIds = []string{"S3"}
	case "PAY-131":
		ticket.Covers = contracts.TicketCovers{Points: []int{1, 2, 6}, ScreenIds: []string{"S1", "S2"}}
	case "PAY-122":
		ticket.Covers.ScreenIds = []string{"S4"}
	case "PAY-150":
		ticket.Covers.Points = []int{1}
		ticket.Range = &contracts.PriceRange{Low: 14, High: 19}
	case "PAY-135":
		ticket.Flags = []contracts.Flag{{Kind: contracts.FlagKindStuck, Reason: "Budget reached"}}
	case "PAY-138":
		ticket.Flags = []contracts.Flag{{Kind: contracts.FlagKindOutOfDate, Reason: "The ledger agreement changed"}}
	case "PAY-140":
		ticket.Flags = []contracts.Flag{{Kind: contracts.FlagKindStuck, Reason: "The bank's test system refuses the first payment"}}
	}
	if d.idea != "" {
		ticket.IdeaId = &s.ideas[d.idea].Id
	}
	if d.release != "" {
		ticket.ReleaseId = &s.releases[d.release].Id
	}
	for _, number := range d.needs {
		ticket.NeedsIds = append(ticket.NeedsIds, s.tickets[number].Id)
	}
	for _, t := range d.tracks {
		ticket.Parts = append(ticket.Parts, t.part)
		repository := s.repository(d.number, t.part)
		in := func(r contracts.TicketRepository) bool { return r.RepositoryId == repository.Id }
		if !started || slices.ContainsFunc(ticket.Repositories, in) {
			continue
		}
		commit := commitOf(d.number + repository.Name)
		ticket.Repositories = append(ticket.Repositories, contracts.TicketRepository{
			RepositoryId: repository.Id, Branch: "work/" + d.number, Commit: &commit,
			Merged: d.state == "ready_to_release" || d.state == "released",
		})
	}
	when := daysAgo(1)
	switch {
	case d.state == "released":
		when = daysAgo(19)
	case d.number == "PAY-122":
		when = minutesAgo(50)
	}
	s.ticket(ticket, d.state, daysAgo(10), when)
	s.tickets[d.number] = ticket
	s.ticketStages(d, ticket, app, when)
}

// planOf is what a tool says of its plan: the percent used and the percent of
// the time gone, for five hours and for a week.
func planOf(used, gone, usedWeek, goneWeek int) *[]contracts.PlanWindow {
	window := func(name string, minutes, used, gone int) contracts.PlanWindow {
		end := now.Add(time.Duration(minutes*(100-gone)/100) * time.Minute)
		return contracts.PlanWindow{Name: name, Minutes: &minutes, Used: float64(used) / 100, ResetsAt: &end}
	}
	return &[]contracts.PlanWindow{window("Session", 5*60, used, gone), window("Weekly", 7*24*60, usedWeek, goneWeek)}
}

// held is the part of the spend of a ticket that went into work that waits now.
var held = map[string]float64{
	"PAY-131/stuck": 1.4, "PAY-131/waiting": 0.6, "PAY-140/stuck": 0.9, "OPS-9": 0.6,
}

func heldOf(ticket string) (sum float64) {
	for key, usd := range held {
		if number, _, _ := strings.Cut(key, "/"); number == ticket {
			sum += usd
		}
	}
	return sum
}

// begun is when the next agent of the sample that works now began.
func (s *sampled) begun() time.Time {
	minutes := []int{23, 4, 32, 12, 9}
	s.working++
	return minutesAgo(minutes[(s.working-1)%len(minutes)])
}

// ticketStages adds what was done and what runs for a ticket, and what it cost.
func (s *sampled) ticketStages(d ticketData, ticket *contracts.Ticket, app *contracts.App, when time.Time) {
	stage := func(key contracts.StageKey, to contracts.StageRunState) *contracts.StageRun {
		return s.stage(contracts.ItemKindTicket, ticket.Id, key, app.Strategy, to, 1, when)
	}
	ended := func(run *contracts.StageRun) *contracts.Job {
		return s.job(holding{run: run, by: d.owner, computer: computer(d.owner), ended: true}, when)
	}
	spend := d.spend - heldOf(d.number)
	spent := func(job *contracts.Job, run *contracts.StageRun) {
		if d.number == "PAY-131" {
			// Two tools worked on it today, and each says what is left of its plan.
			half := spend / 2
			s.costOf("claude", planOf(42, 55, 58, 61), job, run, app.Id, ticket.IdeaId, ticket.Id, "niklaus", half, minutesAgo(9))
			s.costOf("codex", planOf(81, 60, 61, 61), job, run, app.Id, ticket.IdeaId, ticket.Id, "niklaus", half, minutesAgo(4))
			return
		}
		if spend > 0 {
			s.cost(job, run, app.Id, ticket.IdeaId, ticket.Id, d.owner, spend, when)
		}
	}
	switch d.state {
	case "waiting_for_screens":
		// Its money went into the screens of the idea.
		if d.spend == 0 {
			return
		}
		runs, err := store.List[contracts.StageRun](s.tx,
			store.Of{Kind: string(contracts.ItemKindIdea), ID: *ticket.IdeaId})
		check(err)
		run := runs[len(runs)-1]
		spent(ended(&run), &run)
		return
	case "ready_for_plan":
		return
	case "dev_plan":
		to := contracts.StageRunState("running")
		if d.number == "PAY-150" {
			to = "deciding"
			s.documents[d.number+"/plan"] = s.document(contracts.ItemKindTicket, ticket.Id, d.number, "ticket_plan", 1, nil,
				contracts.DocumentStateInReview, "# Instant store credit\n\nThree repositories, one agreement.\n", when)
		}
		run := stage("plan", to)
		if d.number == "PAY-150" {
			spent(ended(run), run)
			return
		}
		job := s.job(holding{run: run, by: d.owner, computer: computer(d.owner), held: true}, when)
		s.jobs[d.number] = job
		spent(job, run)
		return
	}
	plan := stage("plan", "done")
	if d.number == "PAY-131" {
		// It was planned with the version that was signed first.
		read := s.requirementsBefore
		plan.Reads = []contracts.DocumentRef{{DocumentId: read.Id, Version: read.Version, Fingerprint: read.Fingerprint}}
		s.change(store.Change{Object: plan}, when)
	}
	spent(ended(plan), plan)
	ended(stage("tests", "done"))
	built := d.state != "in_dev"
	build := contracts.StageRunState("done")
	if !built {
		build = "running"
	}
	s.tasks(d, ticket, stage("build", build), when)
	if !built {
		return
	}
	if d.state == "in_review" {
		// One person reads the code while another tries it.
		s.job(holding{run: stage("review", "running"), by: "sana", computer: computer("sana")}, s.begun())
		s.job(holding{run: stage("testing", "running"), by: "rahul", computer: computer("rahul")}, s.begun())
		return
	}
	ended(stage("review", "done"))
	if d.number == "OPS-9" {
		run := stage("testing", "running")
		job := s.job(holding{run: run, by: d.owner, computer: computer(d.owner), held: true}, when)
		s.cost(job, run, app.Id, ticket.IdeaId, ticket.Id, d.owner, held[d.number], when)
		return
	}
	ended(stage("testing", "done"))
	if d.number == "PAY-34" {
		// It was accepted, and the merge hit what another ticket had changed.
		merge := s.job(holding{
			run: stage("release", "running"), by: d.owner, computer: computer(d.owner), ended: true,
			repository: ticket.Repositories[0].RepositoryId, conflict: true,
		}, minutesAgo(9))
		s.jobs["PAY-34/merge"] = merge
		return
	}
	if d.state != "in_test" {
		ended(stage("release", "done"))
	}
}

// tasks adds the tasks of a ticket with the jobs that built them.
func (s *sampled) tasks(d ticketData, ticket *contracts.Ticket, run *contracts.StageRun, when time.Time) {
	key, number, _ := strings.Cut(d.number, "-")
	var ticketNumber int
	_, err := fmt.Sscan(number, &ticketNumber)
	check(err)
	made := map[string]*contracts.Task{}
	for _, t := range d.tracks {
		repository := s.repository(d.number, t.part)
		for i := range t.total {
			state, by := idle, d.owner
			switch {
			case i < t.done:
				state = contracts.TaskStateDone
			case i == t.done:
				state = t.next
			}
			// In the partial refunds one task still works behind the stuck one.
			if d.number == "PAY-131" {
				by = "niklaus"
				if t.part == "BE" && (i == t.done || i == t.done+1) {
					state = []contracts.TaskState{working, stuck}[i-t.done]
				}
			}
			n, err := contracts.NewTaskNumber(key, ticketNumber, t.part, i+1)
			check(err)
			task := &contracts.Task{
				Number: n, TicketId: ticket.Id, Part: t.part, RepositoryId: repository.Id, Files: []string{},
				DependsOnIds: []string{}, AgreementIds: []string{}, Flags: []contracts.Flag{},
			}
			if plan := plans[d.number][t.part]; plan != nil {
				task.Title, task.Files, task.AgreementIds = &plan[i].title, plan[i].files, s.agreements
				for _, before := range plan[i].after {
					task.DependsOnIds = append(task.DependsOnIds, made[before].Id)
				}
				made[fmt.Sprint(t.part, i+1)] = task
			}
			s.task(task, state, when)
			if state == idle {
				continue
			}
			at := when
			if state == working {
				at = s.begun()
			}
			job := s.job(holding{
				run: run, task: task, repository: repository.Id, by: by, computer: computer(by),
				ended: state == contracts.TaskStateDone, held: state == stuck || state == waiting,
			}, at)
			if state == stuck || state == waiting {
				waits := d.number + "/" + string(state)
				s.jobs[waits] = job
				s.cost(job, run, ticket.AppId, ticket.IdeaId, ticket.Id, by, held[waits], minutesAgo(25))
			}
		}
	}
}

type cardData struct {
	item, app string
	kind      contracts.DecisionKind
	question  string
	reason    string
	// age is in minutes.
	age       int
	afterYes  string
	afterNo   string
	facts     []string
	questions []contracts.AgentQuestion
	documents []string
	job       string
	notReady  string
	// signed by these people, so it is done.
	signed []string
	// tried is what the agents did before they got stuck.
	tried []contracts.Try
}

// refused is one try that the bank's test system did not take.
func refused(what string) contracts.Try {
	result := "Refused"
	return contracts.Try{What: what, Result: &result, Why: contracts.TryWhyFailed}
}

const emailFile = "src/emails/refund.ts"

// emailOf is the file of the refund email, with the lines in the middle that two
// tickets changed.
func emailOf(middle string) *string {
	text := `import { money } from "../money";
import type { Refund } from "../refunds/types";

export function refundEmail(refund: Refund) {
  const { order, customer } = refund;
` + middle + `  return {
    to: customer.email,
    subject: "Your refund for order " + order.number,
    lines,
  };
}
`
	return &text
}

// emailConflict is what stopped the merge of the refund email.
func emailConflict(repositoryID string) *contracts.MergeConflict {
	ticket := "  const amount = money(refund.amount, refund.currency);\n  const lines = [\"You get back \" + amount + \".\"];\n"
	before := "  const amount = money(order.total);\n  const lines = [\"You get back \" + amount + \".\"];\n"
	main := "  const amount = money(order.total);\n  const lines = [\"You get back \" + amount + \".\", reasonOf(refund)];\n"
	changed := minutesAgo(35)
	return &contracts.MergeConflict{RepositoryId: repositoryID, Main: commitOf("main of the emails"), Files: []contracts.ConflictFile{{
		Path: emailFile, Kind: contracts.ConflictKindMeaning, Ticket: emailOf(ticket), Main: emailOf(main), ChangedAt: &changed,
		Merged: emailOf("<<<<<<< ticket\n" + ticket + "||||||| before\n" + before + "=======\n" + main + ">>>>>>> main\n"),
	}}}
}

// failing is one try whose test failed.
func failing(what string) contracts.Try {
	result := "2 of 14 tests fail"
	return contracts.Try{What: what, Result: &result, Why: contracts.TryWhyFailed}
}

var cards = []cardData{
	{item: "PAY-131", app: "PAY", kind: "stuck", age: 22,
		question: "The refund endpoint does not fit the ledger",
		reason:   "The Builder tried three times, and the refunded total was missing each time. Now it is your turn.", job: "PAY-131/stuck",
		tried: []contracts.Try{
			failing("Added the total to the endpoint"), failing("Read it from the ledger entries"),
			failing("A fresh start with a stronger model"),
		},
		afterYes: "The agents go on with your answer.", afterNo: "The task waits."},
	{item: "PAY-131", app: "PAY", kind: "access", age: 3,
		question: "May the Builder read one folder of Support Console?",
		reason:   "It wants to use the same words for refund states as the support team.", job: "PAY-131/waiting",
		afterYes: "The run goes on. The access ends with it.", afterNo: "The agent goes on without it and uses your note."},
	{item: "PAY-135", app: "PAY", kind: "budget", age: 18,
		question: "Give Chargeback alerts more money to finish the plan?",
		reason:   "The agents stopped at the limit. The plan is about two thirds done.",
		afterYes: "The agents go on.", afterNo: "Nothing is lost. Anyone who may decide can continue it later."},
	{item: "PAY-140", app: "PAY", kind: "stuck", age: 12,
		question: "The bank's test system refuses the first payment",
		reason:   "The Builder tried three times, and the same test failed each time. Now it is your turn.", job: "PAY-140/stuck",
		tried: []contracts.Try{
			refused("Sent the payment as the bank's guide says"), refused("Sent it again with a new test account"),
			refused("A fresh start with a stronger model"),
		},
		afterYes: "The agents go on with your answer.", afterNo: "The ticket waits."},
	{item: "IDEA-12", app: "PAY", kind: "questions", age: 1440,
		question: "Answer 2 questions about Multi-currency wallets", reason: "The Shaper cannot go on without them.",
		questions: []contracts.AgentQuestion{
			{Text: "Which currencies come first?", Answers: []string{"Euro and dollar", "The three that customers pay with most"}},
			{Text: "Can one customer hold several currencies at once?", Answers: []string{"Yes, one wallet with several", "No, one currency each"}},
		}, job: "IDEA-12",
		afterYes: "The research goes on.", afterNo: "The research waits."},
	{item: "IDEA-13", app: "PAY", kind: "look", age: 130, question: "Do the 3 screens of Saved cards look right?",
		reason: "People can see, add and remove a saved card.", documents: []string{"screen_map", "screen"},
		afterYes: "The idea goes on to the split into tickets.", afterNo: "The Designer changes them with your note."},
	{item: "PAY-137", app: "PAY", kind: "look", age: 120,
		question: "Does the refunds list with a reasons column look right?",
		reason:   "Adds the reason for each refund, and a filter for it.",
		afterYes: "The ticket is ready for plan.", afterNo: "You get a new version, made with your note."},
	{item: "PAY-31", app: "PAY", kind: "accept", age: 60, question: "Is a refund now sent only once?",
		reason:   "Refund webhook fires twice. One line in one place was changed.",
		afterYes: "It goes into main, and joins Refunds launch.", afterNo: "It goes back with your note."},
	{item: "IDEA-16", app: "PAY", kind: "look", age: 60, question: "Do Disputes and its 2 new screens look right?",
		reason:    "The refunds list is also being changed by another ticket. The two are merged one after the other.",
		documents: []string{"screen_map", "screen"},
		afterYes:  "The idea goes on to the split into tickets.", afterNo: "The Designer changes them with your note."},
	{item: "IDEA-14", app: "PAY", kind: "look", age: 30, question: "Does the Delay alert look right?",
		reason: "A calmer banner with one line on why the payout is late.", documents: []string{"screen"},
		afterYes: "The screen is locked.", afterNo: "You get a new version, made with your note."},
	{item: "IDEA-7", app: "PAY", kind: "what", age: 40, question: "Is this what you want for Refunds overhaul?",
		reason: "Shipping is refunded only when support chooses it. Tax is rounded for each item.",
		facts:  []string{"6 changes in 4 sections."}, documents: []string{"brief", "requirements"},
		afterYes: "Work that was built with the old text comes back for a decision.", afterNo: "The Shaper changes the text."},
	{item: "IDEA-14", app: "PAY", kind: "plan_price", age: 15, question: "Is Merchant payouts worth this price?",
		reason: "Three can start now. Two wait for screens that are not signed yet.", documents: []string{"split"},
		afterYes: "The tickets are created and the work starts.", afterNo: "The split is made again with your note."},
	{item: "PAY-132", app: "PAY", kind: "accept", age: 28, question: "Does Refund API v2 do what you wanted?",
		reason:   "Refunds move to version 2 of the API and version 1 is removed.",
		notReady: "2 checks have not passed yet",
		afterYes: "It goes into main, one repository after the other.", afterNo: "It goes back with your note."},
	{item: "PAY-138", app: "PAY", kind: "stale", age: 14, question: "Two finished tasks write amounts the old way. Redo them?",
		reason:   "Amounts are now whole numbers in the smallest unit, such as paise.",
		afterYes: "Both tasks are built again.", afterNo: "Your reason is stored on the ticket."},
	{item: "IDEA-9", app: "PAY", kind: "plan_price", age: 12, question: "Is Store credit still worth this price?",
		reason:    "The split changed. The first ticket now covers three repositories, and the agreement between them is tested first.",
		documents: []string{"split"},
		afterYes:  "The first ticket starts now, the other one follows.", afterNo: "The split is made again with your note."},
	{item: "PAY-34", app: "PAY", kind: "accept", age: 40, question: "Does the refund email show the right amount?",
		reason: "One line changed. The Reviewer found no problem.", afterYes: "It goes into main.",
		afterNo: "It goes back with your note.", signed: []string{"kavya"}},
	{item: "PAY-34", app: "PAY", kind: "conflict", age: 9,
		question: "This ticket and main changed the same place. How should it be settled?",
		reason:   "Another change went into main first, and the two do not fit by themselves.",
		facts:    []string{emailFile},
		afterYes: "The result is reviewed again, and you try it again before it goes to main.",
		afterNo:  "The ticket waits, and main stays as it is."},
	// Decided some days ago, so that the ideas show what was signed.
	{item: "IDEA-9", app: "PAY", kind: "what", age: 14000, question: "Is this what you want for store credit?",
		reason: "A refund can be paid out as credit at once.", signed: []string{"priya"},
		afterYes: "The screens are drawn.", afterNo: "The Shaper changes the text."},
	{item: "IDEA-9", app: "PAY", kind: "look", age: 12000, question: "Do the store credit screens look right?",
		reason: "The balance is shown at checkout.", signed: []string{"ishaan"},
		afterYes: "The split into tickets is made.", afterNo: "A new version is drawn."},
	{item: "IDEA-13", app: "PAY", kind: "what", age: 7000, question: "Is this what you want for Saved cards?",
		reason: "People see, add and remove a saved card.", signed: []string{"priya"},
		afterYes: "The screens are drawn.", afterNo: "The Shaper changes the text."},
	{item: "IDEA-14", app: "PAY", kind: "what", age: 9000, question: "Is this what you want for the payouts dashboard?",
		reason: "Merchants see when a payout arrives, and why it is late.", signed: []string{"kavya"},
		afterYes: "The screens are drawn.", afterNo: "The Shaper changes the text."},
	{item: "IDEA-16", app: "PAY", kind: "what", age: 6000, question: "Is this what you want for the disputes?",
		reason: "Shops send their evidence from the portal.", signed: []string{"priya"},
		afterYes: "The screens are drawn.", afterNo: "The Shaper changes the text."},
	// Decided today.
	{item: "IDEA-14", app: "PAY", kind: "look", age: 120, question: "Payout detail v1", reason: "Signed by Ishaan",
		signed: []string{"ishaan"}, afterYes: "The screen is locked.", afterNo: "A new version is drawn."},
	{item: "PAY-140", app: "PAY", kind: "plan_price", age: 180, question: "UPI autopay",
		reason: "Accepted by Priya and Kavya", signed: []string{"priya", "kavya"}, afterYes: "The work starts.",
		afterNo: "The plan is made again."},
}

// sampleBackTo are stages that each item with such a card has been through.
var sampleBackTo = map[contracts.DecisionKind][]contracts.StageKey{
	contracts.DecisionKindWhat:      {contracts.StageKeyDiscovery, contracts.StageKeyPrd},
	contracts.DecisionKindLook:      {contracts.StageKeyPrd, contracts.StageKeyMap, contracts.StageKeyScreens},
	contracts.DecisionKindPlanPrice: {contracts.StageKeyPrd, contracts.StageKeyMap, contracts.StageKeySlicing},
	contracts.DecisionKindAccept:    {contracts.StageKeyTests, contracts.StageKeyBuild},
}

func (s *sampled) cards() {
	for _, c := range cards {
		i := slices.IndexFunc(s.defaults.Decisions.Decisions,
			func(d contracts.DecisionDefault) bool { return d.Key == c.kind })
		rule := s.defaults.Decisions.Decisions[i]
		appID := s.apps[c.app].Id
		card := &contracts.Decision{
			Kind: c.kind, AppId: &appID, Question: c.question, Reason: c.reason, Rule: rule.Rule, MayDecide: rule.Roles,
			AfterYes: c.afterYes, AfterNo: c.afterNo, Facts: append([]string{}, c.facts...),
			Versions: []contracts.DocumentRef{}, Commits: []contracts.RepositoryCommit{},
			Signatures: []contracts.Signature{}, State: contracts.DecisionStateWaiting,
		}
		if c.questions != nil {
			card.Questions = &c.questions
		}
		if idea, ok := s.ideas[c.item]; ok {
			card.ItemKind, card.ItemId = contracts.ObjectKindIdea, idea.Id
		} else {
			ticket := s.tickets[c.item]
			card.ItemKind, card.ItemId = contracts.ObjectKindTicket, ticket.Id
			if c.kind == contracts.DecisionKindAccept || c.kind == contracts.DecisionKindConflict {
				for _, r := range ticket.Repositories {
					card.Commits = append(card.Commits,
						contracts.RepositoryCommit{RepositoryId: r.RepositoryId, Commit: *r.Commit})
				}
			}
		}
		for _, what := range c.documents {
			d := s.documents[c.item+"/"+what]
			card.Versions = append(card.Versions,
				contracts.DocumentRef{DocumentId: d.Id, Version: d.Version, Fingerprint: d.Fingerprint})
		}
		s.onCard(card, c.item)
		if c.job != "" {
			card.JobId = &s.jobs[c.job].Id
		}
		if c.kind == contracts.DecisionKindStuck {
			card.Options = &[]contracts.DecisionOption{
				{Key: "try_again", Text: "Try again"}, {Key: "simpler", Text: "Make it simpler"},
				{Key: "skip", Text: "Skip it"}, {Key: "help", Text: "Get help"},
			}
		}
		if c.kind == contracts.DecisionKindConflict {
			card.Options = &[]contracts.DecisionOption{{Key: "builder", Text: "Let the Builder fix it"}}
		}
		if c.tried != nil {
			card.Tried = &c.tried
		}
		if c.kind == contracts.DecisionKindBudget {
			card.Money = &contracts.DecisionMoney{Limit: 8, Spent: 8, Needed: 3, Proposed: 12}
		}
		if stages := sampleBackTo[c.kind]; stages != nil && (card.ItemKind == contracts.ObjectKindTicket) == (c.kind == contracts.DecisionKindAccept) {
			card.BackTo = &stages
		}
		if c.notReady != "" {
			card.NotReadyBecause = &c.notReady
		}
		at := minutesAgo(c.age)
		s.create(card, at)
		if c.kind == contracts.DecisionKindConflict {
			body, err := json.Marshal(card.Id)
			check(err)
			check(s.tx.KeepReport(work.ConflictCardKey(s.jobs[c.item+"/merge"].Id), 1, body))
		}
		if c.signed == nil {
			continue
		}
		for _, name := range c.signed {
			person := s.person(name)
			card.Signatures = append(card.Signatures,
				contracts.Signature{PersonId: person.Id, Role: person.Roles[0], At: at})
		}
		card.State = contracts.DecisionStateDone
		s.change(store.Change{Object: card, Actor: s.by(c.signed[0]), Command: contracts.EventCommandDecide}, at)
	}
}
