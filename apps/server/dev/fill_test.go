package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func init() { now = time.Date(2026, time.December, 22, 14, 30, 0, 0, time.UTC) }

func filled(t *testing.T, alone bool) (store.Store, map[string]session) {
	t.Helper()
	folder := t.TempDir()
	file := filepath.Join(folder, "people.json")
	if err := run(filepath.Join(folder, "data"), alone, file); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("the file of the sessions has mode %v", info.Mode().Perm())
	}
	body, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var people map[string]session
	if err := json.Unmarshal(body, &people); err != nil {
		t.Fatal(err)
	}
	database, err := store.Open(filepath.Join(folder, "data"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = database.Close() })
	return database, people
}

var kinds = []contracts.ObjectKind{
	"activity_entry", "agent", "agreement", "app", "chat", "check", "cost_line", "decision", "document", "idea", "job",
	"message", "organisation", "page", "person", "release", "repository", "run", "screen", "skill", "stage_run", "task",
	"ticket",
}

// everything is all objects and events, as one text.
func everything(t *testing.T, r store.Reader) string {
	t.Helper()
	var all strings.Builder
	for _, kind := range kinds {
		bodies, err := r.Objects(kind, store.Of{})
		if err != nil {
			t.Fatal(err)
		}
		for _, body := range bodies {
			fmt.Fprintf(&all, "%s %s\n", kind, body)
		}
	}
	events, err := r.Events(0, 1_000_000)
	if err != nil {
		t.Fatal(err)
	}
	for _, event := range events {
		body, err := json.Marshal(event)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(&all, "%s\n", body)
	}
	return all.String()
}

func TestTheSameDataEveryTime(t *testing.T) {
	for _, alone := range []bool{false, true} {
		first, one := filled(t, alone)
		// A time taken from the clock would differ after this.
		time.Sleep(10 * time.Millisecond)
		second, two := filled(t, alone)
		if a, b := everything(t, first), everything(t, second); a != b {
			t.Errorf("alone %v: two fills differ", alone)
		}
		if one["niklaus"].ID != two["niklaus"].ID || one["niklaus"].Session == two["niklaus"].Session {
			t.Errorf("alone %v: the id stays and the session is new at each fill", alone)
		}
	}
}

func TestRefusesAFolderWithData(t *testing.T) {
	folder := t.TempDir()
	if err := run(folder, false, ""); err != nil {
		t.Fatal(err)
	}
	database, err := store.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	before := everything(t, database)
	if err := database.Close(); err != nil {
		t.Fatal(err)
	}
	if err := run(folder, false, filepath.Join(folder, "people.json")); err == nil || !strings.Contains(err.Error(), "not empty") {
		t.Fatalf("a second fill said %v", err)
	}
	database, err = store.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	if everything(t, database) != before {
		t.Error("the refused fill changed something")
	}
}

func TestRefusesTheUsualFolder(t *testing.T) {
	root := t.TempDir()
	real := filepath.Join(root, "asmodeus")
	link := filepath.Join(root, "link")
	if err := os.Mkdir(real, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(real, link); err != nil {
		t.Fatal(err)
	}
	for _, folder := range []string{real, filepath.Join(real, "server"), filepath.Join(root, "Asmodeus"), link} {
		if err := checkFolder(folder, []string{real}); err == nil {
			t.Errorf("%s was not refused", folder)
		}
	}
	for _, folder := range []string{root, filepath.Join(root, "asmodeus-sample"), filepath.Join(root, "other")} {
		if err := checkFolder(folder, []string{real}); err != nil {
			t.Errorf("%s was refused: %v", folder, err)
		}
	}
	usual, err := usualFolders()
	if err != nil {
		t.Fatal(err)
	}
	config, err := os.UserConfigDir()
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(usual, filepath.Join(config, "asmodeus")) {
		t.Errorf("the folder of the server is missing in %v", usual)
	}
}

func TestSessionsAndNumbers(t *testing.T) {
	for _, alone := range []bool{false, true} {
		database, people := filled(t, alone)
		service, err := work.New(database)
		if err != nil {
			t.Fatal(err)
		}
		want := []string{"ishaan", "kavya", "meera", "niklaus", "priya", "rahul", "sana"}
		if alone {
			want = []string{"niklaus"}
		}
		if len(people) != len(want) {
			t.Errorf("alone %v: %d people", alone, len(people))
		}
		for _, name := range want {
			person, ok, err := service.SignedIn(people[name].Session)
			if err != nil || !ok || strings.ToLower(person.Name) != name || person.Id != people[name].ID {
				t.Errorf("alone %v: %s does not sign in: %v %v", alone, name, ok, err)
			}
		}
		owner := testkit.List[contracts.Person](t, database)[0]
		if owner.Name != "Niklaus" || !slices.Contains(owner.Roles, contracts.RoleOwner) {
			t.Errorf("the first person is %s %v", owner.Name, owner.Roles)
		}

		numbers := map[string]bool{}
		spend := 0.0
		for _, ticket := range testkit.List[contracts.Ticket](t, database) {
			numbers[ticket.Number] = true
		}
		for _, line := range testkit.List[contracts.CostLine](t, database) {
			if line.TicketId != nil && testkit.Get[contracts.Ticket](t, database, *line.TicketId).Number == "PAY-131" {
				spend += *line.Usd
			}
		}
		if !numbers["PAY-131"] || !numbers["PAY-31"] || !numbers["MER-24"] || len(numbers) != 23 || spend != 9.4 {
			t.Errorf("tickets %d, spent on PAY-131 %v", len(numbers), spend)
		}

		// The next ones that the server makes are new numbers.
		idea, err := service.CreateIdea(context.Background(), owner, contracts.IdeaNew{
			AppId: testkit.List[contracts.App](t, database)[0].Id, Title: "One more",
		})
		if err != nil || idea.Number != "IDEA-23" {
			t.Errorf("the next idea is %q: %v", idea.Number, err)
		}
	}
}

// What waits for a person in the sample, by the rules of the server.
func TestCounts(t *testing.T) {
	for _, one := range []struct {
		alone             bool
		decisions, agents int
	}{{false, 1, 1}, {true, 16, 6}} {
		database, people := filled(t, one.alone)
		service, err := work.New(database)
		if err != nil {
			t.Fatal(err)
		}
		counts, err := service.Counts(testkit.Get[contracts.Person](t, database, people["niklaus"].ID))
		if err != nil || counts.Decisions != one.decisions || counts.Agents != one.agents {
			t.Errorf("alone %v: %+v %v", one.alone, counts, err)
		}
	}
}

// Every model of the sample but one has a price, and one card says so.
func TestPrices(t *testing.T) {
	database, people := filled(t, false)
	niklaus := testkit.Get[contracts.Person](t, database, people["niklaus"].ID)
	named := map[[2]string]bool{}
	for _, tool := range *niklaus.Tools {
		for _, model := range []*string{tool.Models.Small, tool.Models.Standard, tool.Models.Strong} {
			named[[2]string{tool.Tool, *model}] = true
		}
	}
	for _, app := range testkit.List[contracts.App](t, database) {
		if m := app.Models; m != nil {
			for _, choice := range []*contracts.ModelChoice{m.Small, m.Standard, m.Strong} {
				named[[2]string{choice.Provider, choice.Model}] = true
			}
		}
	}
	for _, line := range testkit.List[contracts.CostLine](t, database) {
		named[[2]string{line.Provider, line.Model}] = true
	}
	var without []string
	for one := range named {
		if _, ok := costs.PriceOf(one[0], one[1]); !ok {
			without = append(without, one[1])
		}
	}
	if !slices.Equal(without, []string{localModel}) {
		t.Errorf("without a price: %v", without)
	}

	cards := 0
	for _, message := range testkit.List[contracts.Message](t, database) {
		if message.Wishes == nil {
			continue
		}
		for _, wish := range *message.Wishes {
			if wish.PriceNotKnown != nil && *wish.PriceNotKnown {
				cards++
			}
		}
	}
	service, err := work.New(database)
	if err != nil {
		t.Fatal(err)
	}
	for _, card := range testkit.List[contracts.Decision](t, database) {
		if strings.Contains(strings.Join(card.Facts, " "), "Price not known") {
			cards++
		}
		if card.ItemKind != contracts.ObjectKindIdea && card.ItemKind != contracts.ObjectKindTicket {
			continue
		}
		estimate, err := service.Estimate(context.Background(), niklaus, contracts.ItemKind(card.ItemKind), card.ItemId, false)
		if err != nil {
			t.Fatal(err)
		}
		if estimate.NoPrice != nil {
			t.Errorf("%s: no price for %v", card.Question, *estimate.NoPrice)
		}
	}
	if cards != 1 {
		t.Errorf("%d cards say that the price is not known", cards)
	}
}

func TestStuckCardsShowWhatWasTried(t *testing.T) {
	database, _ := filled(t, false)
	stuck := 0
	for _, card := range testkit.List[contracts.Decision](t, database) {
		if card.Kind != contracts.DecisionKindStuck || card.JobId == nil {
			continue
		}
		stuck++
		if card.Tried == nil || len(*card.Tried) == 0 {
			t.Errorf("%s: nothing was tried", card.Question)
		}
	}
	if stuck == 0 {
		t.Error("no card is about something stuck")
	}
}

// The sample offers only what the engine would do.
func TestCardsGoBackToStagesThatWere(t *testing.T) {
	database, _ := filled(t, false)
	runs, offered := testkit.List[contracts.StageRun](t, database), 0
	for _, card := range testkit.List[contracts.Decision](t, database) {
		if card.BackTo == nil {
			continue
		}
		offered++
		for _, stage := range *card.BackTo {
			if !slices.ContainsFunc(runs, func(r contracts.StageRun) bool {
				return r.ItemId == card.ItemId && r.Stage == stage && r.State != contracts.StageRunStateSkipped
			}) {
				t.Errorf("%s: never was at %s", card.Question, stage)
			}
		}
	}
	if offered == 0 {
		t.Error("no card can go back")
	}
}

// The engine goes on from the sample without an error: each gate is answered
// with yes, one after another.
func TestTheEngineGoesOn(t *testing.T) {
	database, people := filled(t, true)
	service, err := work.New(database)
	if err != nil {
		t.Fatal(err)
	}
	niklaus := testkit.Get[contracts.Person](t, database, people["niklaus"].ID)
	gates := []contracts.DecisionKind{"what", "look", "plan_price", "accept"}
	answered := 0
	for _, card := range testkit.List[contracts.Decision](t, database) {
		card = testkit.Get[contracts.Decision](t, database, card.Id)
		if card.State != contracts.DecisionStateWaiting || !slices.Contains(gates, card.Kind) {
			continue
		}
		note := "Checked by hand."
		_, err := service.Decide(context.Background(), niklaus, contracts.DecideCommand{
			CommandId: "test-" + card.Id, DecisionId: card.Id, Answer: "yes", Note: &note,
			Versions: card.Versions, Commits: card.Commits,
		})
		if err != nil {
			t.Fatalf("%s: %v", card.Question, err)
		}
		answered++
		// Past the time in which an answer can be taken back.
		service.Now = func() time.Time { return time.Now().Add(time.Hour) }
		if err := service.Due(context.Background()); err != nil {
			t.Fatalf("%s: %v", card.Question, err)
		}
		service.Now = time.Now
	}
	if answered < 8 {
		t.Errorf("only %d cards were answered", answered)
	}
	// The new version of the refunds is signed now. The ticket that was planned
	// with the old one is asked about, once.
	asked := []string{}
	for _, card := range testkit.List[contracts.Decision](t, database) {
		if card.Kind == contracts.DecisionKindStale && card.State == contracts.DecisionStateWaiting &&
			card.ItemKind == contracts.ObjectKindTicket && testkit.Get[contracts.Ticket](t, database, card.ItemId).Number == "PAY-131" {
			asked = append(asked, card.Facts...)
		}
	}
	if len(asked) != 1 || asked[0] != "Point 6 is now: Tax is worked out for each item" {
		t.Errorf("asked about PAY-131: %q", asked)
	}
}
