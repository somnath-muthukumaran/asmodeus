package work

import (
	"encoding/json"
	"fmt"
	"math"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// asked is what a budget card asks for. The card itself only says it in words,
// which are not shown to people who may not see costs.
type asked struct {
	Kind  contracts.LimitKind `json:"kind"`
	ID    string              `json:"id"`
	Scope string              `json:"scope"`
	Limit float64             `json:"limit"`
	Raise float64             `json:"raise"`
}

// allowedKey is where a yes for one month is kept. The limit that somebody set
// for every month stays as it is.
func allowedKey(scope string, n int) (string, int) { return "allowed/" + scope, n }

// allowed is the highest amount that was accepted for one month.
func (s *step) allowed(scope string) (usd float64, next int, err error) {
	for next = 1; ; next++ {
		body, err := s.Report(allowedKey(scope, next))
		if err != nil || body == nil {
			return usd, next, err
		}
		var more float64
		if err := json.Unmarshal(body, &more); err != nil {
			return usd, next, err
		}
		usd = max(usd, more)
	}
}

func askedKey(cardID string) string { return "budget/" + cardID }

func (s *step) askedBy(cardID string) (a asked, found bool, err error) {
	body, err := s.Report(askedKey(cardID), 0)
	if err != nil || body == nil {
		return a, false, err
	}
	return a, true, json.Unmarshal(body, &a)
}

var limitNames = map[contracts.LimitKind]string{
	contracts.LimitKindTicket:            "for this ticket",
	contracts.LimitKindIdea:              "for this idea",
	contracts.LimitKindAppMonth:          "for this app this month",
	contracts.LimitKindOrganisationMonth: "for the organisation this month",
}

var budgetText = cardText{
	"Should more money be allowed?", "The next step does not fit in a limit.",
	"The limit goes up and the work goes on.", "The work waits. What is running is not stopped.",
}

// askForMoney puts a card on the table, once for each limit. A no leaves it
// there, so that nobody is asked again until the limit is another one.
func (s *step) askForMoney(run contracts.StageRun, short shortfall) error {
	cards, err := store.List[contracts.Decision](s, store.Of{})
	if err != nil {
		return err
	}
	for _, c := range cards {
		if c.Kind != contracts.DecisionKindBudget || c.State == contracts.DecisionStateVoid {
			continue
		}
		a, found, err := s.askedBy(c.Id)
		if err != nil || found && a.Scope == short.scope && a.Limit == short.max {
			return err
		}
	}
	it, err := load(s, run.ItemKind, run.ItemId)
	if err != nil {
		return err
	}
	raise := max(math.Ceil(costs.Add(short.spent, short.needed)), math.Floor(short.max)+1)
	name := limitNames[short.kind]
	facts := []string{
		fmt.Sprintf("The limit %s is $%.2f.", name, short.max),
		"Spent so far: " + money(short.spent) + ".",
		fmt.Sprintf("Still needed: %s, for this step, the work that runs and the checks of what was started.", money(short.needed)),
		fmt.Sprintf("A yes raises the limit to $%.2f.", raise),
		"Amounts are list prices, not an invoice. Stopped work counts too.",
	}
	if short.noPrice != "" {
		facts = append(facts, "Price not known for "+short.noPrice+". It is counted as work of the small size.")
	}
	if short.tokens > 0 {
		facts = append(facts, fmt.Sprintf("Used so far without a known price: %d tokens.", short.tokens))
	}
	card, err := s.openCard(it, contracts.Decision{Kind: contracts.DecisionKindBudget, Facts: facts, Money: &contracts.DecisionMoney{
		Limit: short.max, Spent: short.spent, Needed: short.needed, Proposed: raise,
	}}, budgetText)
	if err != nil {
		return err
	}
	body, err := json.Marshal(asked{short.kind, short.id, short.scope, short.max, raise})
	if err != nil {
		return err
	}
	return s.KeepReport(askedKey(card.Id), 0, body)
}

// money writes an amount. Little is never shown as nothing.
func money(usd float64) string {
	switch {
	case usd <= 0:
		return "nothing"
	case usd < 0.01:
		return "less than $0.01"
	}
	return fmt.Sprintf("$%.2f", usd)
}

// setLimit changes what a ticket may cost. Only who may decide about more money
// may do so, or else the card for it could be avoided.
func (s *step) setLimit(ticket *contracts.Ticket, usd float64) error {
	rule, err := s.ruleFor(ticket.AppId, contracts.DecisionKindBudget)
	if err != nil {
		return err
	}
	people, err := store.List[contracts.Person](s, store.Of{})
	if err != nil {
		return err
	}
	if _, err := contracts.MayDecide(rule.Roles, s.person, people, nil); err != nil {
		return err
	}
	ticket.Limit = &usd
	cards, err := decisionsOf(s, contracts.ItemKindTicket, ticket.Id)
	if err != nil {
		return err
	}
	for _, c := range cards {
		if c.Kind != contracts.DecisionKindBudget || !isOpen(c) {
			continue
		}
		// It asked about the old limit.
		if a, found, err := s.askedBy(c.Id); err != nil {
			return err
		} else if found && a.Scope == "ticket/"+ticket.Id {
			if _, err := s.void([]contracts.Decision{c}); err != nil {
				return err
			}
		}
	}
	return nil
}

// raised is the higher of a limit and the one that was accepted.
func raised(now *float64, to float64) *float64 {
	if now != nil && *now > to {
		return now
	}
	return &to
}

// allowMoney raises the limit to what the card named.
func (s *step) allowMoney(card contracts.Decision) error {
	a, found, err := s.askedBy(card.Id)
	if err != nil || !found {
		return err
	}
	if card.Limit != nil {
		a.Raise = *card.Limit
	}
	switch a.Kind {
	case contracts.LimitKindTicket:
		ticket, err := store.Get[contracts.Ticket](s, a.ID)
		if err != nil {
			return err
		}
		ticket.Limit = raised(ticket.Limit, a.Raise)
		return s.save(&ticket)
	case contracts.LimitKindIdea:
		idea, err := store.Get[contracts.Idea](s, a.ID)
		if err != nil {
			return err
		}
		idea.Limit = raised(idea.Limit, a.Raise)
		return s.save(&idea)
	case contracts.LimitKindAppMonth, contracts.LimitKindOrganisationMonth:
		_, next, err := s.allowed(a.Scope)
		if err != nil {
			return err
		}
		body, err := json.Marshal(a.Raise)
		if err != nil {
			return err
		}
		key, n := allowedKey(a.Scope, next)
		return s.KeepReport(key, n, body)
	}
	return nil
}
