package work

import (
	"slices"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

var ideaOrder = []contracts.StageKey{
	contracts.StageKeyDiscovery, contracts.StageKeyPrd, contracts.StageKeyMap,
	contracts.StageKeyScreens, contracts.StageKeySlicing,
}

// ideaNeeds lists what has to be finished before a stage begins. Screens and the
// split go beside each other.
var ideaNeeds = map[contracts.StageKey][]contracts.StageKey{
	contracts.StageKeyPrd:     {contracts.StageKeyDiscovery},
	contracts.StageKeyMap:     {contracts.StageKeyPrd},
	contracts.StageKeyScreens: {contracts.StageKeyMap},
	contracts.StageKeySlicing: {contracts.StageKeyMap},
}

// gateAfter is the gate that a person or the engine passes when a stage ends.
var gateAfter = map[contracts.StageKey]contracts.GateKey{
	contracts.StageKeyPrd:     contracts.GateKeyWhat,
	contracts.StageKeyScreens: contracts.GateKeyLook,
	contracts.StageKeySlicing: contracts.GateKeyPlanPrice,
}

// covered are the documents that each gate covers.
var covered = map[contracts.GateKey][]contracts.DocumentType{
	contracts.GateKeyWhat:      {contracts.DocumentTypeBrief, contracts.DocumentTypeRequirements},
	contracts.GateKeyLook:      {contracts.DocumentTypeScreenMap, contracts.DocumentTypeScreen},
	contracts.GateKeyPlanPrice: {contracts.DocumentTypeSplit},
}

// beyond are the stages that an idea which goes a part of the way leaves alone.
var beyond = map[contracts.IdeaUntil][]contracts.StageKey{
	contracts.IdeaUntilWhat: {contracts.StageKeyMap, contracts.StageKeyScreens, contracts.StageKeySlicing},
	contracts.IdeaUntilLook: {contracts.StageKeySlicing},
}

func gateMode(strategy contracts.Strategy, gate contracts.GateKey) contracts.GateMode {
	switch gate {
	case contracts.GateKeyWhat:
		return strategy.Gates.What
	case contracts.GateKeyLook:
		return strategy.Gates.Look
	}
	return strategy.Gates.PlanPrice
}

// waitsAt says whether a gate waits for a yes of a person.
func waitsAt(strategy contracts.Strategy, gate contracts.GateKey) bool {
	return slices.Contains(contracts.RulesFor(strategy, contracts.Ticket{}, "", false).Waits, gate)
}

func ideaStageOn(idea contracts.Idea, strategy contracts.Strategy, stage contracts.StageKey) bool {
	clear := idea.Path != nil && *idea.Path == contracts.IdeaPathClearChange
	requirements := isOwn(idea, contracts.StageKeyPrd)
	screens := isTrue(idea.ScreensChange) || isOwn(idea, contracts.StageKeyMap)
	off := contracts.StageDepthOff
	switch {
	case strategy.Note:
		return false
	case stage == contracts.StageKeyDiscovery:
		// What a prototype is for is known. Its requirements come from the code.
		return idea.Promotes == nil && !clear && !requirements && strategy.Stages.Discovery != off
	case stage == contracts.StageKeyPrd:
		return (!clear || requirements) && strategy.Stages.Prd != off
	case stage == contracts.StageKeySlicing:
		return strategy.Stages.Slicing != off
	}
	return screens && strategy.Stages.Ux != off
}

// strategyFor is the strategy of the next run: the one the item started with,
// and for a new split the one the app has now.
func (s *step) strategyFor(it item, runs []contracts.StageRun, stage contracts.StageKey) (string, contracts.Strategy, error) {
	if len(runs) > 0 && stage != contracts.StageKeySlicing {
		return runs[0].StrategyKey, runs[0].Strategy, nil
	}
	if it.idea != nil && it.idea.Promotes != nil {
		return s.strategyNamed(it.idea.Promotes.Strategy)
	}
	appID, err := it.appID(s)
	if err != nil {
		return "", contracts.Strategy{}, err
	}
	return s.strategyOf(appID)
}

func (s *step) strategyOf(appID string) (string, contracts.Strategy, error) {
	app, err := store.Get[contracts.App](s, appID)
	if err != nil {
		return "", contracts.Strategy{}, err
	}
	return s.strategyNamed(app.Strategy)
}

func (s *step) strategyNamed(key string) (string, contracts.Strategy, error) {
	strategy, ok, err := s.strategyAt(s, key)
	if err != nil {
		return "", strategy, err
	}
	if !ok {
		return "", strategy, refuse(contracts.ErrorCodeWrongStep, "The strategy of this app does not exist.")
	}
	return key, strategy, nil
}

// untilFixed repeats a pass until it changes nothing more.
func (s *step) untilFixed(pass func() error) error {
	for range 100 {
		before, err := s.Latest()
		if err != nil {
			return err
		}
		if err := pass(); err != nil {
			return err
		}
		after, err := s.Latest()
		if err != nil || after == before {
			return err
		}
	}
	return errEndless
}

func (s *step) moveIdeaOn(id string, starting bool) error {
	return s.untilFixed(func() error {
		if err := s.ideaPass(id, starting); err != nil {
			return err
		}
		tickets, err := ticketsOf(s, id)
		if err != nil {
			return err
		}
		for _, t := range tickets {
			if err := s.moveTicketOn(t.Id, false); err != nil {
				return err
			}
		}
		if err := s.askWithoutTickets(id); err != nil {
			return err
		}
		return s.settle(contracts.ItemKindIdea, id)
	})
}

func (s *step) ideaPass(id string, starting bool) error {
	it, err := load(s, contracts.ItemKindIdea, id)
	if err != nil || closedState(it.state()) || it.paused() {
		return err
	}
	runs, err := runsOf(s, it.kind, id)
	if err != nil || len(runs) == 0 && !starting {
		return err
	}
	if held, err := s.engineCard(it); err != nil || held {
		return err
	}
	for _, stage := range ideaOrder {
		if it.idea.Until != nil && slices.Contains(beyond[*it.idea.Until], stage) {
			continue
		}
		if runs, err = runsOf(s, it.kind, id); err != nil {
			return err
		}
		if !finished(runs, ideaNeeds[stage]...) {
			continue
		}
		run, ok := latestRun(runs, stage)
		if !ok || run.SentBack && ended(run) {
			if err := s.beginIdeaStage(it, runs, stage); err != nil {
				return err
			}
			continue
		}
		if ended(run) {
			if stage == contracts.StageKeySlicing {
				if moved, err := s.mapMoved(it, runs); err != nil {
					return err
				} else if moved {
					if err := s.beginIdeaStage(it, runs, stage); err != nil {
						return err
					}
					continue
				}
			}
			if err := s.askAgain(it, run); err != nil {
				return err
			}
			continue
		}
		if err := s.ideaRun(it, run); err != nil {
			return err
		}
		// A run that a person took away or that changed the tickets ends the pass.
		if held, err := s.engineCard(it); err != nil || held {
			return err
		}
	}
	return nil
}

func (s *step) beginIdeaStage(it item, runs []contracts.StageRun, stage contracts.StageKey) error {
	key, strategy, err := s.strategyFor(it, runs, stage)
	if err != nil {
		return err
	}
	if strategy.Note {
		if err := s.noteIfNone(it); err != nil {
			return err
		}
	}
	if !ideaStageOn(*it.idea, strategy, stage) {
		if err := s.skipRun(it, stage, key, strategy); err != nil || stage != contracts.StageKeySlicing {
			return err
		}
		return s.oneTicket(it)
	}
	run, err := s.newRun(it, stage, key, strategy, "")
	if err != nil {
		return err
	}
	if stage == contracts.StageKeySlicing {
		if same, err := s.splitAgain(it, runs, run); err != nil || same {
			if err == nil {
				err = s.toChecking(&run)
			}
			return err
		}
	}
	return s.newJob(it, run, contracts.Job{})
}

// askAgain asks for a new yes when something a passed gate covered has changed.
func (s *step) askAgain(it item, run contracts.StageRun) error {
	gate, ok := gateAfter[run.Stage]
	if !ok || run.State != contracts.StageRunStateDone || gateMode(run.Strategy, gate) == contracts.GateModeNone {
		return nil
	}
	documents, err := s.coveredBy(it, gate)
	if err != nil {
		return err
	}
	screens, err := s.screensAt(it, gate)
	if err != nil || !slices.ContainsFunc(documents, func(d contracts.Document) bool { return !isSigned(d) }) &&
		!slices.ContainsFunc(screens, func(one contracts.Screen) bool { return one.State != contracts.ScreenStateSigned }) {
		return err
	}
	again, err := s.newRun(it, run.Stage, run.StrategyKey, run.Strategy, "")
	if err != nil {
		return err
	}
	return s.toChecking(&again)
}

func (s *step) ideaRun(it item, run contracts.StageRun) error {
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return err
	}
	done, stale := jobsDone(jobs)
	switch {
	case !done:
		return nil
	case stale:
		return s.sendBackRun(run, changedSince)
	}
	reports, err := s.reports(jobs)
	if err != nil {
		return err
	}
	if run.State == contracts.StageRunStateWaiting || run.State == contracts.StageRunStateRunning {
		if err := s.toChecking(&run); err != nil {
			return err
		}
		if run.Stage == contracts.StageKeySlicing && len(reports) > 0 {
			problems, err := s.takeSplit(it, run, reports)
			if err != nil {
				return err
			}
			if len(problems) > 0 {
				return s.retry(it, run.Stage, sentBackWith(problems))
			}
		}
	}
	switch run.State {
	case contracts.StageRunStateChecking:
		return s.checkDocument(it, run, jobs, reports)
	case contracts.StageRunStateDeciding:
		return s.openGate(it, run)
	}
	return nil
}

// checkDocument lets a second reader look, and then goes to the gate.
func (s *step) checkDocument(it item, run contracts.StageRun, jobs []contracts.Job, reports []report) error {
	gate, gated := gateAfter[run.Stage]
	of := gate
	switch run.Stage {
	case contracts.StageKeyDiscovery:
		of = contracts.GateKeyWhat
	case contracts.StageKeyMap:
		of = contracts.GateKeyLook
	}
	read := slices.ContainsFunc(jobs, func(j contracts.Job) bool { return j.Copy != nil && *j.Copy == copyReader })
	mine := isOwn(*it.idea, run.Stage)
	if contracts.SecondReader(run.Strategy, of) && !read && !mine && len(reports) > 0 {
		reader := copyReader
		return s.newJob(it, run, contracts.Job{Copy: &reader})
	}
	second := slices.DeleteFunc(slices.Clone(reports), func(r report) bool { return !r.reader() })
	if found := failures(second); len(found) > 0 {
		return s.retry(it, run.Stage, found)
	}
	var missing []string
	if gated {
		var err error
		if missing, err = s.missing(it, gate); err != nil {
			return err
		}
	}
	switch {
	case !gated:
		return s.advanceRun(&run, contracts.StageRunStateDone)
	// What is missing in the text of a person is theirs to say.
	case waitsAt(run.Strategy, gate), len(missing) > 0:
		if err := s.advanceRun(&run, contracts.StageRunStateDeciding); err != nil {
			return err
		}
		return s.openGate(it, run)
	case gateMode(run.Strategy, gate) == contracts.GateModeAuto:
		why := "Went on by itself, as the strategy “" + run.Strategy.Name + "” says."
		if read {
			why = "Went on by itself, as the strategy “" + run.Strategy.Name + "” says. A second reader read it and found nothing that blocks."
		}
		if err := s.sign(it, gate, why); err != nil {
			return err
		}
		if err := s.signScreens(it, gate, nil, why); err != nil {
			return err
		}
	}
	return s.advanceRun(&run, contracts.StageRunStateDone)
}

func (s *step) coveredBy(it item, gate contracts.GateKey) ([]contracts.Document, error) {
	documents, err := store.List[contracts.Document](s, of(it.kind, it.id()))
	return slices.DeleteFunc(documents, func(d contracts.Document) bool { return !slices.Contains(covered[gate], d.Type) }), err
}

// openGate puts the card of a gate on the table, if there is none.
func (s *step) openGate(it item, run contracts.StageRun) error {
	gate := gateAfter[run.Stage]
	kind := contracts.DecisionKind(gate)
	_, yes, held, err := s.gateCard(it, kind, nil)
	if err != nil || yes || held {
		return err
	}
	documents, err := s.coveredBy(it, gate)
	if err != nil {
		return err
	}
	card := contracts.Decision{Kind: kind}
	if card.Facts, err = s.missing(it, gate); err != nil {
		return err
	}
	for _, d := range documents {
		if d.State == contracts.DocumentStateWriting {
			d.State = contracts.DocumentStateInReview
			if err := s.save(&d); err != nil {
				return err
			}
		}
		card.Versions = append(card.Versions, refOf(d))
	}
	if err := s.showScreens(it, gate, &card); err != nil {
		return err
	}
	if gate == contracts.GateKeyPlanPrice {
		tickets, err := ticketsOf(s, it.idea.Id)
		if err != nil {
			return err
		}
		tickets = slices.DeleteFunc(tickets, func(t contracts.Ticket) bool { return t.State == contracts.TicketStateCancelled })
		if len(tickets) > 12 {
			card.Facts = append(card.Facts, cutInTwo)
		}
	}
	_, err = s.openCard(it, card, gateTexts[kind])
	return err
}

// sign signs the documents that a gate covers. why is for the history, when no
// person said yes.
func (s *step) sign(it item, gate contracts.GateKey, why string) error {
	documents, err := s.coveredBy(it, gate)
	if err != nil {
		return err
	}
	for _, d := range documents {
		signed := isSigned(d)
		for _, state := range []contracts.DocumentState{contracts.DocumentStateInReview, contracts.DocumentStateSigned} {
			if d.State == state || d.State == contracts.DocumentStateSigned {
				continue
			}
			d.State = state
			note := ""
			if state == contracts.DocumentStateSigned {
				note = why
			}
			if err := s.change(store.Change{Object: &d, Note: note}); err != nil {
				return err
			}
		}
		if !signed {
			if err := s.askRedo(d); err != nil {
				return err
			}
			if err := s.updateMenu(d); err != nil {
				return err
			}
		}
	}
	return nil
}

// withoutTickets says whether all tickets of an idea are cancelled.
func (s *step) withoutTickets(id string) (bool, error) {
	tickets, err := ticketsOf(s, id)
	states := make([]contracts.TicketState, len(tickets))
	for i, t := range tickets {
		states[i] = t.State
	}
	return contracts.AllCancelled(states), err
}

// askWithoutTickets asks what to do with an idea whose tickets are all
// cancelled. A card about that no longer holds once there is a ticket again.
func (s *step) askWithoutTickets(id string) error {
	it, err := load(s, contracts.ItemKindIdea, id)
	if err != nil || closedState(it.state()) || it.paused() || it.idea.Until != nil {
		return err
	}
	runs, err := runsOf(s, it.kind, id)
	if err != nil || !finished(runs, contracts.StageKeySlicing) {
		return err
	}
	none, err := s.withoutTickets(id)
	if err != nil {
		return err
	}
	if none {
		return s.stuck(it, noTicketsText, noTicketsOptions, nil, nil)
	}
	cards, err := decisionsOf(s, it.kind, id)
	if err != nil {
		return err
	}
	_, err = s.void(slices.DeleteFunc(cards, func(c contracts.Decision) bool { return !isOpen(c) || !aboutNoTickets(c) }))
	return err
}

func aboutNoTickets(card contracts.Decision) bool {
	return card.Kind == contracts.DecisionKindStuck && card.Options != nil &&
		slices.ContainsFunc(*card.Options, func(o contracts.DecisionOption) bool { return o.Key == optionSplitAgain })
}
