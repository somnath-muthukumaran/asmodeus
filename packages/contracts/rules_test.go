package contracts

import (
	"reflect"
	"testing"
)

func builtIn(t *testing.T, key string) Strategy {
	t.Helper()
	d, err := LoadDefaults()
	if err != nil {
		t.Fatal(err)
	}
	strategy, ok := d.Strategies.Strategies[key]
	if !ok {
		t.Fatalf("no strategy %s", key)
	}
	return strategy
}

func sized(size ModelSize, risks ...RiskKind) Ticket {
	return Ticket{Size: &size, Risks: risks, Repositories: []TicketRepository{{RepositoryId: "r1"}}}
}

var (
	normalTicket = sized(ModelSizeStandard)
	riskyTicket  = sized(ModelSizeSmall, RiskKindMoney)
	smallTicket  = sized(ModelSizeSmall)
)

func TestRulesFor(t *testing.T) {
	const yes, no = true, false
	all := []GateKey{GateKeyWhat, GateKeyLook, GateKeyPlanPrice, GateKeyAccept}
	documents := all[:3]
	accept := all[3:]
	var none []GateKey

	cases := []struct {
		strategy    string
		ticket      Ticket
		last        bool
		class       TicketClass
		reviewers   int
		tries, walk bool
		tests       TestScope
		by          AgentKey
		waits       []GateKey
	}{
		{"production", normalTicket, no, ClassNormal, 3, yes, yes, TestScopeAll, AgentKeyTester, all},
		{"production", normalTicket, yes, ClassNormal, 3, yes, yes, TestScopeAll, AgentKeyTester, all},
		{"production", riskyTicket, no, ClassRisky, 3, yes, yes, TestScopeAll, AgentKeyTester, all},
		{"production", riskyTicket, yes, ClassRisky, 3, yes, yes, TestScopeAll, AgentKeyTester, all},
		{"production", smallTicket, no, ClassSmall, 1, yes, no, TestScopeAll, AgentKeyBuilder, all},
		{"production", smallTicket, yes, ClassSmall, 1, yes, no, TestScopeAll, AgentKeyBuilder, all},

		{"mvp", normalTicket, no, ClassNormal, 1, no, no, TestScopeCritical, AgentKeyTester, documents},
		{"mvp", normalTicket, yes, ClassNormal, 1, yes, no, TestScopeCritical, AgentKeyTester, all},
		{"mvp", riskyTicket, no, ClassRisky, 3, yes, yes, TestScopeCritical, AgentKeyTester, all},
		{"mvp", riskyTicket, yes, ClassRisky, 3, yes, yes, TestScopeCritical, AgentKeyTester, all},
		{"mvp", smallTicket, no, ClassSmall, 1, no, no, TestScopeCritical, AgentKeyBuilder, documents},
		{"mvp", smallTicket, yes, ClassSmall, 1, yes, no, TestScopeCritical, AgentKeyBuilder, all},

		{"prototype", normalTicket, no, ClassNormal, 0, no, no, TestScopeMainPath, AgentKeyBuilder, none},
		{"prototype", normalTicket, yes, ClassNormal, 0, yes, no, TestScopeMainPath, AgentKeyBuilder, accept},
		{"prototype", riskyTicket, no, ClassRisky, 0, no, no, TestScopeMainPath, AgentKeyBuilder, none},
		{"prototype", riskyTicket, yes, ClassRisky, 0, yes, no, TestScopeMainPath, AgentKeyBuilder, accept},
		{"prototype", smallTicket, no, ClassSmall, 0, no, no, TestScopeMainPath, AgentKeyBuilder, none},
		{"prototype", smallTicket, yes, ClassSmall, 0, yes, no, TestScopeMainPath, AgentKeyBuilder, accept},

		{"spike", normalTicket, no, ClassNormal, 0, no, no, TestScopeNone, AgentKeyBuilder, none},
		{"spike", normalTicket, yes, ClassNormal, 0, yes, no, TestScopeNone, AgentKeyBuilder, accept},
		{"spike", riskyTicket, no, ClassRisky, 0, no, no, TestScopeNone, AgentKeyBuilder, none},
		{"spike", riskyTicket, yes, ClassRisky, 0, yes, no, TestScopeNone, AgentKeyBuilder, accept},
		{"spike", smallTicket, no, ClassSmall, 0, no, no, TestScopeNone, AgentKeyBuilder, none},
		{"spike", smallTicket, yes, ClassSmall, 0, yes, no, TestScopeNone, AgentKeyBuilder, accept},
	}
	for _, c := range cases {
		got := RulesFor(builtIn(t, c.strategy), c.ticket, "", c.last)
		want := TicketRules{c.class, c.reviewers, c.tries, c.walk, c.tests, c.by, c.waits}
		// A list of no gates may be nil or empty.
		if len(got.Waits) == 0 {
			got.Waits = nil
		}
		if len(want.Waits) == 0 {
			want.Waits = nil
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s, %s, last %t: got %+v, want %+v", c.strategy, c.class, c.last, got, want)
		}
	}
}

func TestRulesForClass(t *testing.T) {
	twoRepositories := sized(ModelSizeSmall)
	twoRepositories.Repositories = append(twoRepositories.Repositories, TicketRepository{RepositoryId: "r2"})
	for name, c := range map[string]struct {
		ticket Ticket
		want   TicketClass
	}{
		"small over two repositories": {twoRepositories, ClassNormal},
		"small without a repository":  {Ticket{Size: smallTicket.Size}, ClassSmall},
		"no size yet":                 {Ticket{}, ClassNormal},
		"no size yet, with a risk":    {Ticket{Risks: []RiskKind{RiskKindSignIn}}, ClassRisky},
	} {
		if got := RulesFor(builtIn(t, "mvp"), c.ticket, "", false).Class; got != c.want {
			t.Errorf("%s: %s, want %s", name, got, c.want)
		}
	}
}

func TestRulesForTheChoiceOfAnIdea(t *testing.T) {
	cases := []struct {
		strategy    string
		ticket      Ticket
		tries       TriesChoice
		last, wants bool
	}{
		{"mvp", normalTicket, TriesChoiceEvery, false, true},
		{"production", normalTicket, TriesChoiceRiskyAndLast, false, false},
		{"production", normalTicket, TriesChoiceRiskyAndLast, true, true},
		{"production", normalTicket, TriesChoiceRisky, true, false},
		{"production", riskyTicket, TriesChoiceRisky, false, true},
		{"prototype", normalTicket, TriesChoiceEvery, false, true},
		{"prototype", riskyTicket, TriesChoiceRisky, false, true},
	}
	for _, c := range cases {
		if got := RulesFor(builtIn(t, c.strategy), c.ticket, c.tries, c.last).PersonTries; got != c.wants {
			t.Errorf("%s, %s, last %t: person tries %t", c.strategy, c.tries, c.last, got)
		}
	}
}

func TestRulesForTheWeakestOwnStrategy(t *testing.T) {
	own := Strategy{
		Custom:    true,
		Lands:     LandsMain,
		Tries:     TriesValueRisky,
		Walk:      WalkScopeNever,
		Tests:     TestScopeNone,
		Gates:     StrategyGates{What: GateModeAuto, Look: GateModeAuto, PlanPrice: GateModeAuto},
		Reviewers: ReviewerCounts{},
	}
	for name, c := range map[string]struct {
		ticket    Ticket
		reviewers int
		tries     bool
	}{
		"normal": {normalTicket, 1, false},
		"small":  {smallTicket, 1, false},
		"risky":  {riskyTicket, 3, true},
	} {
		for _, choice := range []TriesChoice{"", TriesChoiceEvery, TriesChoiceRiskyAndLast, TriesChoiceRisky} {
			got := RulesFor(own, c.ticket, choice, false)
			tries := c.tries || choice == TriesChoiceEvery
			if got.Reviewers != c.reviewers || got.PersonTries != tries {
				t.Errorf("%s, %q: %+v", name, choice, got)
			}
		}
	}
	// A choice that only the built-in strategies make cannot drop a risky ticket.
	own.Tries = TriesValueResult
	if got := RulesFor(own, riskyTicket, "", false); !got.PersonTries {
		t.Errorf("risky: %+v", got)
	}
}

func TestSecondReader(t *testing.T) {
	strategy := Strategy{Gates: StrategyGates{What: GateModePerson, Look: GateModeAuto, PlanPrice: GateModeNone}}
	for _, c := range []struct {
		reader DocumentReader
		gate   GateKey
		want   bool
	}{
		{DocumentReaderAlways, GateKeyWhat, true},
		{DocumentReaderAlways, GateKeyLook, true},
		{DocumentReaderWhenAuto, GateKeyWhat, false},
		{DocumentReaderWhenAuto, GateKeyLook, true},
		{DocumentReaderWhenAuto, GateKeyPlanPrice, false},
		{DocumentReaderNever, GateKeyLook, false},
	} {
		strategy.DocumentReader = c.reader
		if got := SecondReader(strategy, c.gate); got != c.want {
			t.Errorf("%s at %s: %t", c.reader, c.gate, got)
		}
	}
}
