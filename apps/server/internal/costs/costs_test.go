package costs

import (
	"fmt"
	"math"
	"math/rand/v2"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func usd(n float64) *float64 { return &n }

func TestEveryPriceHasItsSource(t *testing.T) {
	for _, table := range []map[string]Price{prices.Anthropic, prices.OpenAI} {
		for model, p := range table {
			if p.Input <= 0 || p.Output <= 0 || p.CacheRead <= 0 || p.CacheWrite <= 0 || p.Source == "" || p.Date == "" {
				t.Error(model, p)
			}
		}
	}
	for stage, sizes := range comparison.Stages {
		for size, m := range sizes {
			if !m.Estimate || m.Low <= 0 || m.High < m.Low {
				t.Error(stage, size, m)
			}
		}
	}
}

var listed = []contracts.ToolHere{{Tool: "opencode", Ready: true, Prices: &[]contracts.ModelPrice{
	{Model: "go/free"}, {Model: "go/flash", Input: 0.15, Output: 0.6, CacheRead: usd(0.003)},
}}}

func TestLine(t *testing.T) {
	read := int64(2_000_000)
	for name, c := range map[string]struct {
		usage  contracts.Usage
		how    contracts.HowKnown
		amount *float64
		counts float64
	}{
		"reported stays": {contracts.Usage{Provider: "claude", Model: "claude-sonnet-5-6", Output: 10, Usd: usd(3), HowKnown: "reported"},
			"reported", usd(3), 3},
		"reported far from the list stays": {contracts.Usage{Provider: "claude", Model: "claude-sonnet-5-6", Input: 1_000_000, Usd: usd(90),
			HowKnown: "reported"}, "reported", usd(90), 90},
		"tokens only, as Codex reports": {contracts.Usage{Provider: "codex", Model: "gpt-6.2-sol", Input: 1_000_000, CacheRead: &read,
			Output: 100_000, HowKnown: "not_known"}, "worked_out", usd(3.2), 3.2},
		"a dated name with a long context": {contracts.Usage{Provider: "claude", Model: "claude-haiku-4-5-20251001[1m]", Output: 1_000_000, CacheWrite: new(int64),
			HowKnown: "not_known"}, "worked_out", usd(5), 5},
		"OpenCode with a named company": {contracts.Usage{Provider: "opencode", Model: "anthropic/claude-opus-5-6", Input: 500_000,
			HowKnown: "not_known"}, "worked_out", usd(2), 2},
		"OpenCode with another company": {contracts.Usage{Provider: "opencode", Model: "openrouter/anthropic/claude-opus-5-6", Input: 5,
			HowKnown: "not_known"}, "not_known", nil, 7},
		"the cache of Claude Code is for an hour": {contracts.Usage{Provider: "claude", Model: "claude-opus-5-6", CacheWrite: &read,
			HowKnown: "not_known"}, "worked_out", usd(16), 16},
		"Claude Code without its cache writes": {contracts.Usage{Provider: "claude", Model: "claude-opus-5-6", Input: 5, Output: 5,
			HowKnown: "not_known"}, "not_known", nil, 7},
		"a model without a price": {contracts.Usage{Provider: "codex", Model: "made-up", Input: 5, HowKnown: "not_known"}, "not_known", nil, 7},
		"nothing at all":          {contracts.Usage{Provider: "codex", Model: "gpt-5", HowKnown: "not_known"}, "not_known", nil, 7},
		"OpenCode names the price itself": {contracts.Usage{Provider: "opencode", Model: "go/flash", Input: 1_000_000, CacheRead: &read,
			Output: 1_000_000, HowKnown: "not_known"}, "worked_out", usd(0.756), 0.756},
		"a listed price of 0 is no price": {contracts.Usage{Provider: "opencode", Model: "go/free", Input: 5, HowKnown: "not_known"}, "not_known", nil, 7},
		"0 for work that was done": {contracts.Usage{Provider: "opencode", Model: "made-up", Input: 5, Usd: usd(0), HowKnown: "reported"},
			"not_known", nil, 7},
	} {
		out, counts := Line(c.usage, listed, 7)
		if out.HowKnown != c.how || counts != c.counts || (out.Usd == nil) != (c.amount == nil) || out.Usd != nil && *out.Usd != *c.amount {
			t.Errorf("%s: %s %v %v", name, out.HowKnown, out.Usd, counts)
		}
	}
}

// The groups of any kind add up to the whole, also for work without a ticket.
func TestGroupsAddUp(t *testing.T) {
	random := rand.New(rand.NewPCG(1, 2))
	var lines []contracts.CostLine
	var exact int64
	for range 20000 {
		line := contracts.CostLine{
			AppId: "app", JobId: fmt.Sprint("job", random.IntN(5000)), Model: fmt.Sprint("m", random.IntN(3)),
			Stage: new(contracts.StageKey("build")), Time: time.Unix(random.Int64N(20_000_000)+1_770_000_000, 0),
		}
		if n := random.IntN(1001); n > 0 {
			ticket := fmt.Sprint("ticket", n)
			line.TicketId = &ticket
		}
		if random.IntN(10) > 0 {
			units := random.Int64N(3_000_000_000)
			amount := float64(units) / 1e9
			line.Usd, line.CountsAs, exact = &amount, &amount, exact+units
		}
		lines = append(lines, line)
	}
	for _, by := range []contracts.CostGroupBy{"ticket", "idea", "app", "job", "stage", "model", "day", "month"} {
		got := Costs(lines, by, time.UTC)
		var usd []float64
		count := 0
		for _, g := range got.Groups {
			usd, count = append(usd, g.Sum.Usd), count+g.Sum.Lines
		}
		if got.Sum.Usd != float64(exact)/1e9 || Add(usd...) != got.Sum.Usd || count != len(lines) {
			t.Error(by, got.Sum.Usd, Add(usd...), count)
		}
		var plain float64
		for _, one := range usd {
			plain += one
		}
		if math.Abs(plain-got.Sum.Usd) > 0.001 {
			t.Error(by, "adding the groups", plain)
		}
	}
}

func TestDaysAndMonthsOfTheOrganisation(t *testing.T) {
	zone, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		t.Fatal(err)
	}
	var lines []contracts.CostLine
	for _, at := range []string{
		// The clocks go forward on 29 March and back on 25 October 2026.
		"2026-03-28T22:59:00Z", "2026-03-28T23:00:00Z", "2026-03-29T21:59:00Z", "2026-03-29T22:00:00Z",
		"2026-03-31T21:59:00Z", "2026-03-31T22:00:00Z", "2026-10-31T22:59:00Z", "2026-10-31T23:00:00Z",
	} {
		when, err := time.Parse(time.RFC3339, at)
		if err != nil {
			t.Fatal(err)
		}
		lines = append(lines, contracts.CostLine{Time: when})
	}
	keys := func(by contracts.CostGroupBy) (all string) {
		for _, g := range Costs(lines, by, zone).Groups {
			all += fmt.Sprint(g.Key, "=", g.Sum.Lines, " ")
		}
		return all
	}
	want := "2026-03-28=1 2026-03-29=2 2026-03-30=1 2026-03-31=1 2026-04-01=1 2026-10-31=1 2026-11-01=1 "
	if got := keys("day"); got != want {
		t.Error(got)
	}
	if got := keys("month"); got != "2026-03=5 2026-04=1 2026-10=1 2026-11=1 " {
		t.Error(got)
	}
}

func TestRange(t *testing.T) {
	few := []float64{9, 9, 9, 9}
	if r, from := Range(few, "build", "standard", nil); from != "comparison" || r.High >= 9 {
		t.Error(r, from)
	}
	if r, from := Range([]float64{5, 1, 4, 2, 3, 11}, "build", "standard", nil); from != "app" || r.Low != 2 || r.High != 8 {
		t.Error(r, from)
	}
	// A size that was never measured counts as the dearest one.
	if r, _ := Range(nil, "plan", "small", nil); r.High != 1.5 {
		t.Error(r)
	}
}

// A cheap model makes a cheap estimate, and one without a price counts as small.
func TestRangeOfAModel(t *testing.T) {
	model := func(provider, name string) *Model {
		m := Model{Provider: provider, Name: name}
		if p, ok := PriceIn(listed, provider, name); ok {
			m.Price = &p
		}
		return &m
	}
	usual, _ := Range(nil, "build", "standard", nil)
	if same, _ := Range(nil, "build", "standard", model("claude", "claude-sonnet-5-6")); same != usual {
		t.Error("the model of the numbers", same, usual)
	}
	if dear, _ := Range(nil, "build", "standard", model("claude", "claude-opus-5-6")); dear.High <= usual.High {
		t.Error("a dearer model", dear)
	}
	if cheap, _ := Range(nil, "build", "standard", model("opencode", "go/flash")); cheap.Low <= 0 || cheap.High > usual.High/10 {
		t.Error("a cheap model", cheap)
	}
	small, _ := Range(nil, "build", "small", nil)
	if unknown, _ := Range(nil, "build", "strong", model("opencode", "go/free")); unknown != small {
		t.Error("a model without a price", unknown, small)
	}
	// The plan was measured with the strong size only.
	strong, _ := Range(nil, "plan", "strong", nil)
	if unknown, _ := Range(nil, "plan", "strong", model("opencode", "go/free")); unknown.Low <= 0 || unknown.High >= strong.High {
		t.Error("small work of a stage that was measured as strong", unknown)
	}
}
