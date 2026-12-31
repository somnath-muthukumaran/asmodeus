// Package costs says what work cost, what it will cost and whether it fits a
// limit. It only works with the values that are handed in.
//
// Every amount is a list price in US dollars, not an invoice.
package costs

import (
	_ "embed"
	"encoding/json"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Money is added in billionths of a dollar, so that sums have no rounding errors
// that grow: the sum of the parts is always the sum of the whole.
const unit = 1e9

func toUnits(usd float64) int64     { return int64(math.Round(usd * unit)) }
func fromUnits(units int64) float64 { return float64(units) / unit }

// Add adds amounts.
func Add(amounts ...float64) float64 {
	var sum int64
	for _, a := range amounts {
		sum += toUnits(a)
	}
	return fromUnits(sum)
}

// Price is in dollars for one million tokens.
type Price struct {
	Input      float64 `json:"input"`
	CacheWrite float64 `json:"cacheWrite"`
	CacheRead  float64 `json:"cacheRead"`
	Output     float64 `json:"output"`
	Source     string  `json:"source"`
	Date       string  `json:"date"`
}

//go:embed prices.json
var pricesFile []byte

var prices = func() (p struct {
	Note      string           `json:"note"`
	Anthropic map[string]Price `json:"anthropic"`
	OpenAI    map[string]Price `json:"openai"`
}) {
	must(json.Unmarshal(pricesFile, &p))
	return p
}()

func must(err error) {
	if err != nil {
		panic(err)
	}
}

// A model may be named with a date or with the size of its context.
var suffix = regexp.MustCompile(`(-\d{8}|\[1m\])+$`)

// PriceOf finds the price of a model that a tool names. A tool that reaches a
// model through another company may pay another price, which is not known.
func PriceOf(provider, model string) (Price, bool) {
	table := prices.Anthropic
	switch provider {
	case "claude":
	case "codex":
		table = prices.OpenAI
	default:
		company, name, ok := strings.Cut(model, "/")
		switch {
		case ok && company == "anthropic":
		case ok && company == "openai":
			table = prices.OpenAI
		default:
			return Price{}, false
		}
		model = name
	}
	p, ok := table[suffix.ReplaceAllString(model, "")]
	if provider == "claude" {
		// Claude Code writes the cache for an hour, which costs twice the input.
		p.CacheWrite = 2 * p.Input
	}
	return p, ok
}

// PriceIn is the list price of a model: the one that a tool names for it, else
// the one of the price list. A price of nothing is no price.
func PriceIn(tools []contracts.ToolHere, provider, model string) (Price, bool) {
	for _, t := range tools {
		if t.Tool != provider || t.Prices == nil {
			continue
		}
		for _, p := range *t.Prices {
			if p.Model != model || p.Input <= 0 && p.Output <= 0 {
				continue
			}
			other := func(usd *float64) float64 {
				if usd == nil {
					return p.Input
				}
				return *usd
			}
			return Price{Input: p.Input, Output: p.Output, CacheRead: other(p.CacheRead), CacheWrite: other(p.CacheWrite)}, true
		}
	}
	return PriceOf(provider, model)
}

func count(n *int64) int64 {
	if n == nil {
		return 0
	}
	return *n
}

// Line works out what one model used. An amount that a tool named stays. Without
// one it is worked out from the tokens, and when that cannot be done it is not
// known, never 0. countsAs is what limits count: the amount, or for a cost that
// is not known the careful estimate.
func Line(u contracts.Usage, tools []contracts.ToolHere, careful float64) (out contracts.Usage, countsAs float64) {
	tokens := u.Input + u.Output + count(u.CacheWrite) + count(u.CacheRead)
	// A tool that reports 0 for work that was done does not know the price.
	if u.HowKnown != contracts.HowKnownNotKnown && u.Usd != nil && (*u.Usd > 0 || tokens == 0) {
		return u, *u.Usd
	}
	// Most of what Claude Code costs is writing the cache. Without that number an
	// amount would be far too low.
	complete := u.Provider != "claude" || u.CacheWrite != nil
	if p, ok := PriceIn(tools, u.Provider, u.Model); ok && complete && tokens > 0 {
		usd := (float64(u.Input)*p.Input + float64(count(u.CacheWrite))*p.CacheWrite +
			float64(count(u.CacheRead))*p.CacheRead + float64(u.Output)*p.Output) / 1e6
		usd = fromUnits(toUnits(usd))
		if usd > 0 {
			u.Usd, u.HowKnown = &usd, contracts.HowKnownWorkedOut
			return u, usd
		}
	}
	u.Usd, u.HowKnown = nil, contracts.HowKnownNotKnown
	return u, careful
}

type measured struct {
	Low      float64 `json:"low"`
	High     float64 `json:"high"`
	Estimate bool    `json:"estimate"`
}

//go:embed comparison.json
var comparisonFile []byte

var comparison = func() (c struct {
	Note           string `json:"note"`
	TicketsPerIdea int    `json:"ticketsPerIdea"`
	// Models are the ones that the numbers of each size stand for.
	Models map[contracts.ModelSize]string                          `json:"models"`
	Stages map[contracts.StageKey]map[contracts.ModelSize]measured `json:"stages"`
}) {
	must(json.Unmarshal(comparisonFile, &c))
	return c
}()

// TicketsPerIdea is how many tickets an idea has before it is split.
func TicketsPerIdea() int { return comparison.TicketsPerIdea }

// Model is the one that a job gets. Price is empty when nobody names one.
type Model struct {
	Provider, Name string
	Price          *Price
}

// enough is how many earlier jobs make the history of an app count.
const enough = 5

// typical is what a usual job costs with a price: it reads a lot from the cache,
// writes a tenth of that into it, and answers with little. Only the relation
// between two models counts.
func typical(p Price) float64 { return p.CacheWrite*0.1 + p.CacheRead + p.Output*0.01 }

func usual(size contracts.ModelSize) float64 {
	p, _ := PriceOf("claude", comparison.Models[size])
	return typical(p)
}

// Range is what one job of a stage and size costs with a model: from the earlier
// jobs of the app with that model when there are enough, else from the runs that
// come with the app, in relation to the price of the model. Without a price it
// counts as work of the small size. Without a model it is the one that the
// numbers stand for.
func Range(history []float64, stage contracts.StageKey, size contracts.ModelSize, model *Model) (contracts.PriceRange, contracts.CostEstimateFrom) {
	if len(history) >= enough {
		sorted := slices.Sorted(slices.Values(history))
		return contracts.PriceRange{Low: percentile(sorted, 0.2), High: percentile(sorted, 0.9)}, contracts.CostEstimateFromApp
	}
	if model != nil && model.Price == nil {
		size = contracts.ModelSizeSmall
	}
	sizes := comparison.Stages[stage]
	m, ok := sizes[size]
	from := size
	// A size that was never measured counts as the dearest one that was.
	if !ok {
		for key, other := range sizes {
			if other.High > m.High {
				m, from = other, key
			}
		}
	}
	times := 1.0
	switch {
	case model == nil:
	case model.Price == nil:
		times = usual(size) / usual(from)
	default:
		times = typical(*model.Price) / usual(from)
	}
	return contracts.PriceRange{Low: fromUnits(toUnits(m.Low * times)), High: fromUnits(toUnits(m.High * times))}, contracts.CostEstimateFromComparison
}

func percentile(sorted []float64, p float64) float64 {
	at := p * float64(len(sorted)-1)
	low := int(at)
	high := min(low+1, len(sorted)-1)
	return fromUnits(toUnits(sorted[low] + (at-float64(low))*(sorted[high]-sorted[low])))
}

// Sum adds up lines.
func Sum(lines []contracts.CostLine) contracts.CostSum {
	var sum contracts.CostSum
	var usd, countsAs, covered int64
	for _, l := range lines {
		sum.Lines++
		sum.Input += l.Input
		sum.Output += l.Output
		sum.CacheWrite += count(l.CacheWrite)
		sum.CacheRead += count(l.CacheRead)
		if l.CountsAs != nil {
			countsAs += toUnits(*l.CountsAs)
		}
		if l.Usd == nil {
			sum.NotKnown++
			continue
		}
		usd += toUnits(*l.Usd)
		if l.CoveredByPlan {
			covered += toUnits(*l.Usd)
		}
	}
	sum.Usd, sum.CountsAs, sum.CoveredByPlan = fromUnits(usd), fromUnits(countsAs), fromUnits(covered)
	return sum
}

// Month is the month of a time where the organisation is.
func Month(t time.Time, zone *time.Location) string { return t.In(zone).Format("2006-01") }

func text(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// KeyOf is the group of a line. It is empty for work without one.
func KeyOf(l contracts.CostLine, by contracts.CostGroupBy, zone *time.Location) string {
	switch by {
	case contracts.CostGroupByTicket:
		return text(l.TicketId)
	case contracts.CostGroupByIdea:
		return text(l.IdeaId)
	case contracts.CostGroupByApp:
		return l.AppId
	case contracts.CostGroupByJob:
		return l.JobId
	case contracts.CostGroupByStage:
		if l.Stage != nil {
			return string(*l.Stage)
		}
	case contracts.CostGroupByModel:
		return l.Model
	case contracts.CostGroupByPerson:
		return l.PersonId
	case contracts.CostGroupByProvider:
		return l.Provider
	case contracts.CostGroupByDay:
		return l.Time.In(zone).Format(time.DateOnly)
	case contracts.CostGroupByMonth:
		return Month(l.Time, zone)
	}
	return ""
}

// Costs is the sum of the lines, and one for each group, ordered by their key.
// Without a way to group there are no groups. Work without a ticket or an idea
// has a group with an empty key, so that the groups always add up to the sum.
func Costs(lines []contracts.CostLine, by contracts.CostGroupBy, zone *time.Location) contracts.Costs {
	all := contracts.Costs{Sum: Sum(lines), Groups: []contracts.CostGroup{}}
	if by == "" {
		return all
	}
	groups := map[string][]contracts.CostLine{}
	for _, l := range lines {
		key := KeyOf(l, by, zone)
		groups[key] = append(groups[key], l)
	}
	keys := make([]string, 0, len(groups))
	for key := range groups {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	for _, key := range keys {
		all.Groups = append(all.Groups, contracts.CostGroup{Key: key, Sum: Sum(groups[key])})
	}
	return all
}
