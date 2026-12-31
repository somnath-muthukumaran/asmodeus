package api

import (
	"slices"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func adds(id, name, under string) contracts.MapRow {
	return contracts.MapRow{Id: id, Name: name, Change: contracts.MapRowChangeNew, Why: "It is asked for", Under: &under}
}

func changesScreen(id, name, of string) contracts.MapRow {
	return contracts.MapRow{Id: id, Name: name, Change: contracts.MapRowChangeChanged, Why: "It is asked for", Of: &of}
}

// maps lets the agent that makes a map hand in these rows. The first one says
// what the app has today.
func (a *agents) maps(rows *[]contracts.MapRow, today *[]contracts.MenuScreen) {
	a.change = func(d contracts.JobDelivery, cmd *contracts.HandInCommand) {
		if d.Job.Copy != nil {
			return
		}
		switch d.StageRun.Stage {
		case contracts.StageKeyMap:
			cmd.Documents[0].Screens = rows
			if a.material(d).Menu == nil {
				cmd.Documents[0].Menu = today
			}
		case contracts.StageKeySlicing:
			one := draft("a", []int{1, 2}, []string{}, a.repo.Id)
			for _, row := range *rows {
				one.ScreenIds = append(one.ScreenIds, row.Id)
			}
			cmd.Tickets = &[]contracts.HandedTicket{one}
		}
	}
}

// menu is what the app has now, each as "M2 Refunds < M1".
func (a *agents) menu() (all []string) {
	a.t.Helper()
	app := testkit.Get[contracts.App](a.t, a.store, a.app.Id)
	if app.Menu == nil {
		return nil
	}
	for _, one := range *app.Menu {
		line := one.Id + " " + one.Name
		if one.Under != nil {
			line += " < " + *one.Under
		}
		all = append(all, line)
	}
	return all
}

func (a *agents) hasMenu(want ...string) {
	a.t.Helper()
	if got := a.menu(); !slices.Equal(got, want) {
		a.t.Fatalf("the app has %q, not %q", got, want)
	}
}

func (a *agents) mapOf(idea contracts.Idea) contracts.Document {
	a.t.Helper()
	return a.document(a.documents(idea.Id)[contracts.DocumentTypeScreenMap].Id)
}

func TestTheYesWritesTheMapIntoTheScreensOfTheApp(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{adds("S1", "Disputes", "M1"), adds("S2", "Disputes list", "S1"), changesScreen("S3", "Refunds and more", "M2")}
	today := []contracts.MenuScreen{{Id: "M1", Name: "Payments"}, {Id: "M2", Name: "Refunds", Under: new("M1")}}
	a.maps(&rows, &today)
	idea := a.started("Disputes")
	a.work()
	a.hasMenu()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	// The screens of today are known now. What the idea adds is not there yet.
	a.hasMenu("M1 Payments", "M2 Refunds < M1")
	if screenMap := a.mapOf(idea); len(*screenMap.Menu) != 2 || len(*screenMap.Screens) != 3 {
		t.Fatalf("%+v", screenMap)
	}
	a.yes(contracts.DecisionKindLook)
	a.hasMenu("M1 Payments", "M2 Refunds and more < M1", "M3 Disputes < M1", "M4 Disputes list < M3")
	a.yes(contracts.DecisionKindPlanPrice)

	// The next idea works with what is there now, and names what the list missed.
	rows = []contracts.MapRow{adds("S1", "Evidence", "M4"), {Id: "S2", Name: "Payouts", Change: contracts.MapRowChangeChanged, Why: "It links there", Under: new("M1")}}
	second := a.started("Evidence")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	if screenMap := a.mapOf(second); len(*screenMap.Menu) != 4 {
		t.Fatalf("%+v", *screenMap.Menu)
	}
	a.yes(contracts.DecisionKindLook)
	a.hasMenu("M1 Payments", "M2 Refunds and more < M1", "M3 Disputes < M1", "M4 Disputes list < M3", "M5 Evidence < M4", "M6 Payouts < M1")
}

func TestAMapThatComesBackIsMadeWithoutWhatTheIdeaAdded(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{adds("S1", "Disputes", "M1"), adds("S2", "Disputes list", "S1")}
	today := []contracts.MenuScreen{{Id: "M1", Name: "Payments"}}
	a.maps(&rows, &today)
	a.started("Disputes")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	a.yes(contracts.DecisionKindLook)
	a.hasMenu("M1 Payments", "M2 Disputes < M1", "M3 Disputes list < M2")

	// Without the first one, the second moves up.
	rows = []contracts.MapRow{adds("S2", "All disputes", "M1"), adds("S3", "One dispute", "S2")}
	a.sendBack(contracts.DecisionKindPlanPrice, "No page of its own", contracts.StageKeyMap)
	a.work()
	a.yes(contracts.DecisionKindLook)
	a.hasMenu("M1 Payments", "M3 All disputes < M1", "M4 One dispute < M3")
}

func TestTwoIdeasThatChangeTheSameScreenAreBothWarned(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{changesScreen("S1", "Refunds", "M2")}
	today := []contracts.MenuScreen{{Id: "M1", Name: "Payments"}, {Id: "M2", Name: "Refunds", Under: new("M1")}}
	a.maps(&rows, &today)
	one := a.started("Part of a refund")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	if screenMap := a.mapOf(one); screenMap.SameScreens != nil {
		t.Fatalf("warned alone: %+v", *screenMap.SameScreens)
	}
	rows = []contracts.MapRow{changesScreen("S7", "Refunds", "M2"), changesScreen("S8", "Payments", "M1")}
	two := a.started("Refund in another currency")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	for idea, other := range map[*contracts.Idea]contracts.Idea{&one: two, &two: one} {
		screenMap := a.mapOf(*idea)
		if screenMap.SameScreens == nil || len(*screenMap.SameScreens) != 1 {
			t.Fatalf("%s is not warned", idea.Title)
		}
		if got := (*screenMap.SameScreens)[0]; got.ScreenId != "M2" || got.IdeaId != other.Id || got.Title != other.Title {
			t.Fatalf("%+v", got)
		}
	}
	a.endIdea(two.Id)
	if screenMap := a.mapOf(one); screenMap.SameScreens != nil {
		t.Fatal("a cancelled idea changes nothing")
	}
}

func TestACommentIsAboutARowOrTheWholeMap(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{adds("S1", "Disputes", "M1")}
	today := []contracts.MenuScreen{{Id: "M1", Name: "Payments"}}
	a.maps(&rows, &today)
	idea := a.started("Disputes")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	screenMap := a.mapOf(idea)
	say := func(part, words string, status int) {
		t.Helper()
		answer := a.send("POST", "/commands/comment-on-document", contracts.CommentOnDocumentCommand{
			CommandId: id(), DocumentId: screenMap.Id, PartId: part, Words: words, Text: "Next to it?",
		})
		if status == 200 {
			want[contracts.CommandAnswer](t, answer, 200)
		} else {
			refused(t, answer, status, contracts.ErrorCodeWrongStep)
		}
	}
	say("S1", "Disputes", 200)
	say("M1", "Payments", 200)
	say("map", "The whole map", 200)
	say("S9", "Disputes", 409)

	// The row is gone after a change. The comment stays, as one about the past.
	rows = []contracts.MapRow{adds("S2", "Claims", "M1")}
	a.sendBack(contracts.DecisionKindLook, "Another name", contracts.StageKeyMap)
	a.work()
	all := want[[]contracts.DocumentComment](t, a.send("GET", "/documents/"+screenMap.Id+"/comments", nil), 200)
	if len(all) != 3 || !all[0].Outdated || all[1].Outdated || all[2].Outdated {
		t.Fatalf("%+v", all)
	}
}

func TestAMapThatDoesNotFitTheAppIsRefused(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{changesScreen("S1", "Refunds", "M9")}
	today := []contracts.MenuScreen{{Id: "M1", Name: "Payments"}}
	a.maps(&rows, &today)
	idea := a.started("Refunds")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	d := a.take("mac")
	if _, there := a.documents(idea.Id)[contracts.DocumentTypeScreenMap]; there {
		t.Fatal("a map before it was made")
	}
	cmd := a.result(d)
	refused(t, a.send("POST", "/commands/hand-in", cmd, "Job-Token", d.Token), 400, contracts.ErrorCodeInvalid)
	a.hasMenu()
}

func TestAWarningNamesOnlyIdeasThatTheReaderMaySee(t *testing.T) {
	e := newTeam(t)
	mapOf := func(state contracts.IdeaState) string {
		idea := e.ideaOf("owner", state)
		document := testkit.Document(t, e.store, contracts.ItemKindIdea, idea.Id, "The map")
		document.Type, document.Screens = contracts.DocumentTypeScreenMap, &[]contracts.MapRow{changesScreen("S1", "Refunds", "M1")}
		testkit.Save(t, e.store, &document)
		return document.Id
	}
	built := mapOf(contracts.IdeaStateInBuild)
	mapOf(contracts.IdeaStateScreens)
	same := func(role contracts.Role) *[]contracts.SameScreen {
		return want[contracts.Document](t, e.as(role, "GET", "/documents/"+built, nil), 200).SameScreens
	}
	if all := same("product"); all == nil || len(*all) != 1 {
		t.Fatalf("product: %+v", all)
	}
	if all := same("developer"); all != nil {
		t.Fatalf("a developer hears of an idea that is not ready: %+v", *all)
	}
}

func TestAChangedScreenIsFoundByItsName(t *testing.T) {
	a := newAgents(t, "production")
	row := changesScreen("S1", "start page", "")
	row.Of = nil
	other := changesScreen("S2", "Basement", "")
	other.Of = nil
	a.maps(&[]contracts.MapRow{row, other}, &[]contracts.MenuScreen{{Id: "M1", Name: "Start page"}, {Id: "M2", Name: "Help"}})
	idea := a.started("Greet by name")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	rows := *a.mapOf(idea).Screens
	if rows[0].Of == nil || *rows[0].Of != "M1" || rows[1].Of != nil {
		t.Fatalf("%+v", rows)
	}
	a.yes(contracts.DecisionKindLook)
	a.hasMenu("M1 start page", "M2 Help", "M3 Basement")
}
