package contracts

// TicketClass says how careful the work on a ticket has to be.
type TicketClass string

const (
	ClassNormal TicketClass = "normal"
	ClassRisky  TicketClass = "risky"
	ClassSmall  TicketClass = "small"
)

// TicketRules is what happens to one ticket.
type TicketRules struct {
	Class       TicketClass
	Reviewers   int
	PersonTries bool
	TesterWalks bool
	Tests       TestScope
	TestsBy     AgentKey
	// Waits lists the gates that wait for a yes, in their order.
	Waits []GateKey
}

// RulesFor applies a strategy to a ticket. tries is the choice made for the
// idea of the ticket; when it is empty the strategy counts. last marks the last
// ticket of the idea.
func RulesFor(strategy Strategy, ticket Ticket, tries TriesChoice, last bool) TicketRules {
	rules := TicketRules{Class: ClassNormal, Reviewers: strategy.Reviewers.Normal, Tests: strategy.Tests, TestsBy: AgentKeyTester}
	risky := len(ticket.Risks) > 0
	// A ticket without a size is not planned yet, so it is not small.
	small := !risky && ticket.Size != nil && *ticket.Size == ModelSizeSmall && len(ticket.Repositories) <= 1
	switch {
	case risky:
		rules.Class, rules.Reviewers = ClassRisky, strategy.Reviewers.Risky
	case small:
		rules.Class, rules.Reviewers = ClassSmall, strategy.Reviewers.Small
	}

	choice := strategy.Tries
	if tries != "" {
		choice = TriesValue(tries)
	}
	switch choice {
	case TriesValueEvery:
		rules.PersonTries = true
	case TriesValueRiskyAndLast:
		rules.PersonTries = risky || last
	case TriesValueRisky:
		rules.PersonTries = risky
	case TriesValueResult:
		rules.PersonTries = last
	}

	rules.TesterWalks = !small && (strategy.Walk == WalkScopeEvery || strategy.Walk == WalkScopeRisky && risky)
	if small || strategy.Lands != LandsMain {
		rules.TestsBy = AgentKeyBuilder
	}

	// What no strategy and no choice can switch off.
	if strategy.Lands == LandsMain {
		rules.Reviewers = max(rules.Reviewers, 1)
		if risky {
			rules.Reviewers = max(rules.Reviewers, 3)
			rules.PersonTries = true
		}
	}

	for _, gate := range []GateKey{GateKeyWhat, GateKeyLook, GateKeyPlanPrice} {
		if gateMode(strategy.Gates, gate) == GateModePerson {
			rules.Waits = append(rules.Waits, gate)
		}
	}
	if rules.PersonTries {
		rules.Waits = append(rules.Waits, GateKeyAccept)
	}
	return rules
}

// gateMode is empty for Try and accept, which a strategy sets through tries.
func gateMode(gates StrategyGates, gate GateKey) GateMode {
	switch gate {
	case GateKeyWhat:
		return gates.What
	case GateKeyLook:
		return gates.Look
	case GateKeyPlanPrice:
		return gates.PlanPrice
	}
	return ""
}

// SecondReader says whether a second reader checks the document of a gate.
func SecondReader(strategy Strategy, gate GateKey) bool {
	switch strategy.DocumentReader {
	case DocumentReaderAlways:
		return true
	case DocumentReaderWhenAuto:
		return gateMode(strategy.Gates, gate) == GateModeAuto
	}
	return false
}
