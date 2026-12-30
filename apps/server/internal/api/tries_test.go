package api

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// said is one try of a card in a line.
func said(card contracts.Decision) []string {
	var all []string
	if card.Tried == nil {
		return all
	}
	for _, one := range *card.Tried {
		line := string(one.Why) + " | " + one.What
		if one.Result != nil {
			line += " | " + *one.Result
		}
		all = append(all, line)
	}
	return all
}

func TestAStuckCardShowsEachTry(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	build := func(i int, done ...string) {
		t.Helper()
		d := a.take("mac")
		cmd := a.result(d)
		cmd.Handover.Done = done
		tested(d, &cmd, contracts.CheckOutcomeFailed)
		(*cmd.TestRuns)[0].Failure.Happened = fmt.Sprintf("error %d", i)
		a.handIn(d, cmd)
	}
	var want []string
	line := func(i int, what string) string {
		return fmt.Sprintf("failed | %s | Tests: expected Every test passes., got error %d", what, i)
	}
	build(1, "Sent the payment", "Read the guide")
	build(2)
	build(3, "Used password=hunter2hunter2 "+strings.Repeat("x", 400))
	build(4, "A fresh start")
	card := a.card(contracts.DecisionKindStuck)
	got := said(card)
	want = []string{line(1, "Sent the payment; Read the guide"), line(2, "No note was left")}
	if len(got) != 4 || len(card.Facts) != 0 || !slices.Equal(got[:2], want) || got[3] != line(4, "A fresh start") {
		t.Fatalf("%q %q", got, card.Facts)
	}
	if long := (*card.Tried)[2].What; !strings.HasPrefix(long, "Used password=[covered]") || len([]rune(long)) != 300 {
		t.Fatal(long)
	}

	// After the word of a person, the tries are counted anew.
	a.answer(card, "try_again")
	for i := range 4 {
		build(10+i, fmt.Sprintf("Again %d", i))
	}
	got = said(a.card(contracts.DecisionKindStuck))
	want = []string{line(10, "Again 0"), line(11, "Again 1"), line(12, "Again 2"), line(13, "Again 3")}
	if !slices.Equal(got, want) {
		t.Fatalf("%q", got)
	}
}

func TestABlockedCardShowsTheEarlierTriesFirst(t *testing.T) {
	a := newAgents(t, "production")
	a.quick(contracts.TicketPathQuickFix)
	d := a.take("mac")
	cmd := a.result(d)
	cmd.Handover.Done = []string{"Sent the payment"}
	tested(d, &cmd, contracts.CheckOutcomeFailed)
	a.handIn(d, cmd)
	d = a.take("mac")
	a.breakOff(d, contracts.BreakReasonCrashed)
	d = a.take("mac")
	want[contracts.CommandAnswer](t, a.send("POST", "/commands/blocked", contracts.BlockedCommand{
		CommandId: id(), JobId: d.Job.Id, Delivery: d.Job.Delivery, Reason: "No key", Tried: []string{"Looked for it", "Asked the bank"},
	}, "Job-Token", d.Token), 200)
	got := said(a.card(contracts.DecisionKindStuck))
	shown := []string{
		"failed | Sent the payment | Tests: expected Every test passes., got “pays in parts” failed",
		"crashed | An agent was started on this work | It stopped",
		"blocked | Looked for it", "blocked | Asked the bank",
	}
	if !slices.Equal(got, shown) {
		t.Fatalf("%q", got)
	}
}
