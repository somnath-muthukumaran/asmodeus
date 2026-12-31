package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func promote(kind contracts.ItemKind, itemID, strategy string) contracts.PromoteCommand {
	return contracts.PromoteCommand{CommandId: id(), ItemKind: kind, ItemId: itemID, Strategy: strategy}
}

// prototype is a finished one that a person sent back once.
func (a *agents) prototype() contracts.Idea {
	a.t.Helper()
	idea := a.started("Try a new home")
	a.work()
	a.sendBack(contracts.DecisionKindAccept, "The sum on top", "")
	a.work()
	a.yes(contracts.DecisionKindAccept)
	return a.ideaNow(idea.Id)
}

// asPromoted makes the split name what happens to each part.
func (a *agents) asPromoted() {
	keep, again := contracts.PrototypePartKeep, contracts.PrototypePartAgain
	a.change = func(_ contracts.JobDelivery, cmd *contracts.HandInCommand) {
		for i := range cmd.Documents {
			if cmd.Documents[i].Type == contracts.DocumentTypeRequirements {
				cmd.Documents[i].Facts = []contracts.Fact{{Text: "The sum has no tax", Trust: contracts.FactTrustConfirmed}, {Text: "Read in sum.go", Trust: contracts.FactTrustSourced}}
			}
		}
		if cmd.Tickets != nil {
			(*cmd.Tickets)[0].FromPrototype, (*cmd.Tickets)[1].FromPrototype = &keep, &again
			for i := range *cmd.Tickets {
				(*cmd.Tickets)[i].Range = &contracts.PriceRange{Low: 1, High: 2}
			}
		}
	}
}

func inMainNow(a *agents) (merged int) {
	for _, t := range a.tickets() {
		if mergedTicket(t) {
			merged++
		}
	}
	return merged
}

func TestAPrototypeBecomesAProduct(t *testing.T) {
	for _, strategy := range []string{"production", "mvp"} {
		t.Run(strategy, func(t *testing.T) {
			a := newAgents(t, "prototype")
			a.screens = false
			before := a.prototype()
			old := a.tickets()[0]
			a.asPromoted()
			a.ran = nil

			made := want[contracts.CommandAnswer](t, a.send("POST", "/commands/promote", promote("ticket", old.Id, strategy)), 200)
			idea := a.ideaNow(made.Id)
			if made.Id == before.Id || idea.Title != before.Title || idea.Promotes == nil || *idea.Promotes.IdeaId != before.Id ||
				len(idea.Promotes.Code) != 1 || idea.Promotes.Code[0].Commit != *old.Repositories[0].Commit {
				t.Fatalf("%+v", idea)
			}
			said := *a.documents(idea.Id)["note"].Content
			if !strings.Contains(said, "Try a new home") || !strings.Contains(said, "The sum on top") {
				t.Fatal(said)
			}

			// The requirements come from the code, so nobody writes a brief.
			a.work()
			if count(a, "discovery") != 0 || count(a, "prd") == 0 || a.openKinds() != "what" || inMainNow(a) != 0 {
				t.Fatal(stages(a), a.openKinds())
			}
			for _, fact := range a.documents(idea.Id)["requirements"].Facts {
				if fact.Trust != contracts.FactTrustAssumed {
					t.Fatalf("%+v", fact)
				}
			}
			a.yes(contracts.DecisionKindWhat)
			a.work()
			a.yes(contracts.DecisionKindPlanPrice)
			parts := []contracts.PrototypePart{}
			for _, one := range a.tickets() {
				if one.IdeaId != nil && *one.IdeaId == idea.Id {
					parts = append(parts, *one.FromPrototype)
				}
			}
			if !slices.Equal(parts, []contracts.PrototypePart{"keep", "again"}) {
				t.Fatal(parts)
			}
			// Each part has tests, a review and the yes of a person, also where the
			// strategy leaves the trying to the last one.
			for done := range parts {
				a.work()
				if inMainNow(a) != done || a.openKinds() != "accept" {
					t.Fatal(done, inMainNow(a), a.openKinds())
				}
				a.yes(contracts.DecisionKindAccept)
			}
			a.work()
			if count(a, "tests") == 0 || count(a, "review") < 2 || inMainNow(a) != 2 {
				t.Fatal(stages(a), inMainNow(a))
			}
			wantState(t, a.ideaNow(idea.Id).State, contracts.IdeaStateDone)
			if mergedTicket(a.ticketNow(old.Id)) {
				t.Fatal("the prototype itself reached main")
			}
		})
	}
}

func TestWhatCannotBePromoted(t *testing.T) {
	a := newAgents(t, "prototype")
	idea := a.started("Try a new home")
	path := "/commands/promote"
	refused(t, a.send("POST", path, promote("idea", idea.Id, "mvp")), 409, contracts.ErrorCodeWrongStep)
	a.work()
	refused(t, a.send("POST", path, promote("idea", idea.Id, "mvp")), 409, contracts.ErrorCodeWrongStep)
	a.yes(contracts.DecisionKindAccept)
	for _, strategy := range []string{"prototype", "spike", "nothing"} {
		refused(t, a.send("POST", path, promote("idea", idea.Id, strategy)), 400, contracts.ErrorCodeInvalid)
	}

	first := promote("idea", idea.Id, "mvp")
	made := want[contracts.CommandAnswer](t, a.send("POST", path, first), 200)
	if again := want[contracts.CommandAnswer](t, a.send("POST", path, first), 200); again.Id != made.Id {
		t.Fatal("made twice")
	}
	refused(t, a.send("POST", path, promote("idea", idea.Id, "mvp")), 409, contracts.ErrorCodeWrongStep)
	// One that was given up does not stand in the way.
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/cancel", contracts.CancelCommand{CommandId: id(), ItemKind: "idea", ItemId: made.Id}), 200)
	want[contracts.CommandAnswer](t, a.send("POST", path, promote("idea", idea.Id, "mvp")), 200)

	b := newAgents(t, "mvp")
	b.screens = false
	done := b.split()
	b.acceptAll()
	refused(t, b.send("POST", path, promote("idea", done.Id, "mvp")), 409, contracts.ErrorCodeWrongStep)
}

func TestAPromotedSplitNamesEachPart(t *testing.T) {
	a := newAgents(t, "prototype")
	a.screens = false
	idea := a.prototype()
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/promote", promote("idea", idea.Id, "mvp")), 200)
	a.work()
	a.yes(contracts.DecisionKindWhat)
	d := a.until(contracts.StageKeySlicing)
	a.handIn(d, a.result(d))
	again := a.take("mac")
	if again.StageRun.Stage != contracts.StageKeySlicing || len(again.Job.Failures) != 1 || !strings.Contains(again.Job.Failures[0].Happened, "kept, changed or built again") {
		t.Fatalf("%+v", again.Job.Failures)
	}
}

func TestAQuickFixOfAPrototypeIsPromotedAlone(t *testing.T) {
	a := newAgents(t, "prototype")
	ticket := a.quick(contracts.TicketPathQuickFix)
	a.work()
	a.yes(contracts.DecisionKindAccept)
	made := want[contracts.CommandAnswer](t, a.send("POST", "/commands/promote", promote("ticket", ticket.Id, "production")), 200)
	if idea := a.ideaNow(made.Id); idea.Promotes.IdeaId != nil || !slices.Equal(idea.Promotes.TicketIds, []string{ticket.Id}) {
		t.Fatalf("%+v", idea)
	}
}
