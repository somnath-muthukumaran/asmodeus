package work

import (
	"slices"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	timerEffect   = "effect"
	timerReminder = "reminder"
	timerRemindMe = "remind_me"
	remindAfter   = 24 * time.Hour
)

// ruleFor is who takes a kind of decision in an app.
func (s *step) ruleFor(appID string, kind contracts.DecisionKind) (contracts.RoleRule, error) {
	app, err := store.Get[contracts.App](s, appID)
	if err != nil {
		return contracts.RoleRule{}, err
	}
	if app.DecisionRules != nil {
		if rule, ok := (*app.DecisionRules)[string(kind)]; ok {
			return rule, nil
		}
	}
	i := slices.IndexFunc(s.defaults.Decisions.Decisions, func(d contracts.DecisionDefault) bool { return d.Key == kind })
	d := s.defaults.Decisions.Decisions[i]
	return contracts.RoleRule{Roles: d.Roles, Rule: d.Rule}, nil
}

// openCard asks for a decision about an item.
func (s *step) openCard(it item, card contracts.Decision, texts cardText) (contracts.Decision, error) {
	appID, err := it.appID(s)
	if err != nil {
		return card, err
	}
	app, err := store.Get[contracts.App](s, appID)
	if err != nil {
		return card, err
	}
	rule, err := s.ruleFor(appID, card.Kind)
	if err != nil {
		return card, err
	}
	isOwnRule := false
	if app.DecisionRules != nil {
		_, isOwnRule = (*app.DecisionRules)[string(card.Kind)]
	}
	if it.ticket != nil && card.Kind == contracts.DecisionKindAccept && !isOwnRule {
		// What stays out of main is tried once, by whoever is there first.
		runs, err := runsOf(s, it.kind, it.id())
		if err != nil {
			return card, err
		}
		if len(runs) > 0 && runs[0].Strategy.Lands != contracts.LandsMain {
			rule.Rule = contracts.DecisionRuleOneIsEnough
		}
	}
	card.ItemKind, card.ItemId, card.AppId = contracts.ObjectKind(it.kind), it.id(), &appID
	if card.BackTo, err = s.stagesBack(it, card.Kind); err != nil {
		return card, err
	}
	return s.writeCard(card, rule, texts)
}

// writeCard fills in what every card has, and saves it.
func (s *step) writeCard(card contracts.Decision, rule contracts.RoleRule, texts cardText) (contracts.Decision, error) {
	card.Rule, card.MayDecide = rule.Rule, rule.Roles
	if card.Question == "" {
		card.Question = texts.question
	}
	if card.Reason == "" {
		card.Reason = texts.reason
	}
	card.AfterYes, card.AfterNo = texts.afterYes, texts.afterNo
	if card.Facts == nil {
		card.Facts = []string{}
	}
	if card.Versions == nil {
		card.Versions = []contracts.DocumentRef{}
	}
	if card.Commits == nil {
		card.Commits = []contracts.RepositoryCommit{}
	}
	card.Signatures, card.State = []contracts.Signature{}, contracts.DecisionStateWaiting
	if err := s.save(&card); err != nil {
		return card, err
	}
	org, _, err := organisation(s)
	if err != nil {
		return card, err
	}
	return card, s.AddTimer(store.Timer{Kind: timerReminder, ID: card.Id, Due: onWorkDay(org, s.Now().Add(remindAfter))})
}

// stagesBack are the stages of an item that a gate can send the work back to.
func (s *step) stagesBack(it item, kind contracts.DecisionKind) (*[]contracts.StageKey, error) {
	if gateStages[kind] == nil {
		return nil, nil
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return nil, err
	}
	stages := slices.DeleteFunc(slices.Clone(gateStages[kind]), func(stage contracts.StageKey) bool { return !mayGoBackTo(runs, stage) })
	return &stages, nil
}

func mayGoBackTo(runs []contracts.StageRun, stage contracts.StageKey) bool {
	run, ran := latestRun(runs, stage)
	return ran && run.State != contracts.StageRunStateSkipped
}

func isOpen(card contracts.Decision) bool {
	return card.State == contracts.DecisionStateWaiting || card.State == contracts.DecisionStateSignedByOne
}

// pending says whether a card is answered and the answer has not taken effect.
func pending(r store.Reader, card contracts.Decision) (bool, error) {
	if card.State != contracts.DecisionStateDone && card.State != contracts.DecisionStateSentBack {
		return false, nil
	}
	return r.HasTimer(timerEffect, card.Id)
}

// unsettled says whether a card still holds something up.
func unsettled(r store.Reader, card contracts.Decision) (bool, error) {
	if isOpen(card) {
		return true, nil
	}
	return pending(r, card)
}

// gateCard finds the card of a gate that counts: open, counting down, or a yes.
func (s *step) gateCard(it item, kind contracts.DecisionKind, commits []contracts.RepositoryCommit) (card contracts.Decision, yes, held bool, err error) {
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return card, false, false, err
	}
	for _, c := range cards {
		if c.Kind != kind || commits != nil && !sameCommits(c.Commits, commits) {
			continue
		}
		wait, err := unsettled(s, c)
		if err != nil {
			return card, false, false, err
		}
		switch {
		case wait:
			return c, false, true, nil
		case c.State == contracts.DecisionStateDone:
			card, yes = c, true
		}
	}
	return card, yes, false, nil
}

func sameCommits(a, b []contracts.RepositoryCommit) bool {
	return len(a) == len(b) && !slices.ContainsFunc(a, func(c contracts.RepositoryCommit) bool { return !slices.Contains(b, c) })
}

// engineCard says whether a card of the engine holds an item up.
func (s *step) engineCard(it item) (bool, error) {
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return false, err
	}
	for _, c := range cards {
		if c.JobId != nil || c.Kind != contracts.DecisionKindStuck && c.Kind != contracts.DecisionKindIdea && c.Kind != contracts.DecisionKindStale {
			continue
		}
		if wait, err := unsettled(s, c); err != nil || wait {
			return wait, err
		}
	}
	return false, nil
}

// stuck asks a person what to do, unless the item already asks.
func (s *step) stuck(it item, texts cardText, options []contracts.DecisionOption, facts []string, tried []contracts.Try) error {
	if held, err := s.engineCard(it); err != nil || held {
		return err
	}
	_, err := s.openCard(it, contracts.Decision{Kind: contracts.DecisionKindStuck, Options: &options, Facts: facts, Tried: shownTries(tried)}, texts)
	return err
}

// gateOf is the kind of card that a new attempt of a stage makes worthless.
var gateOf = map[contracts.StageKey]contracts.DecisionKind{
	contracts.StageKeyDiscovery: contracts.DecisionKindWhat,
	contracts.StageKeyPrd:       contracts.DecisionKindWhat,
	contracts.StageKeyMap:       contracts.DecisionKindLook,
	contracts.StageKeyScreens:   contracts.DecisionKindLook,
	contracts.StageKeySlicing:   contracts.DecisionKindPlanPrice,
	contracts.StageKeyPlan:      contracts.DecisionKindAccept,
	contracts.StageKeyTests:     contracts.DecisionKindAccept,
	contracts.StageKeyBuild:     contracts.DecisionKindAccept,
}

// voidGate voids the cards of the gate that a stage leads to.
func (s *step) voidGate(it item, stage contracts.StageKey) error {
	kind, ok := gateOf[stage]
	if !ok {
		return nil
	}
	cards, err := decisionsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	_, err = s.void(slices.DeleteFunc(cards, func(c contracts.Decision) bool {
		// A question about a review of the old code is over. An answer stays.
		if c.Kind == contracts.DecisionKindConflict && kind == contracts.DecisionKindAccept {
			return !isOpen(c)
		}
		return c.Kind != kind || !isOpen(c) && c.State != contracts.DecisionStateDone
	}))
	return err
}

func (s *step) void(cards []contracts.Decision) ([]string, error) {
	ids := []string{}
	for _, card := range cards {
		card.State = contracts.DecisionStateVoid
		if err := s.save(&card); err != nil {
			return nil, err
		}
		ids = append(ids, card.Id)
	}
	return ids, nil
}
