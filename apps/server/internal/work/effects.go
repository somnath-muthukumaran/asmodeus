package work

import (
	"cmp"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// apply lets the answer of a card take effect.
func (s *step) apply(card contracts.Decision) error {
	if card.State != contracts.DecisionStateDone && card.State != contracts.DecisionStateSentBack {
		return nil
	}
	// The time it took effect, when somebody did not want to wait.
	if now := s.Now().UTC(); card.EffectiveAt != nil && now.Before(*card.EffectiveAt) {
		card.EffectiveAt = &now
		if err := s.save(&card); err != nil {
			return err
		}
	}
	// Money for a month holds for all work, so it does not matter what happened
	// to the item of the card.
	if card.Kind == contracts.DecisionKindBudget && card.State == contracts.DecisionStateDone {
		if err := s.allowMoney(card); err != nil {
			return err
		}
	}
	if card.Kind == contracts.DecisionKindRelease {
		return s.answerRelease(card)
	}
	if card.Kind == contracts.DecisionKindApp {
		// Who asked reads the answer. The app is made by a person.
		return nil
	}
	it, err := load(s, contracts.ItemKind(card.ItemKind), card.ItemId)
	if err != nil || closedState(it.state()) {
		return err
	}
	current, err := s.current(it, card)
	if err != nil {
		return err
	}
	if !current {
		// What it covered has changed. The new text is asked for again.
		return s.advance(it.kind, it.id())
	}
	switch {
	case isPlanCard(card):
		err = s.answerPlan(card)
	case card.Kind == contracts.DecisionKindQuestions:
		err = s.answerQuestion(it, card)
	case card.Kind == contracts.DecisionKindStuck:
		err = s.unstick(it, card)
	case card.Kind == contracts.DecisionKindStale && it.ticket != nil:
		err = s.redo(it, card)
	case card.Kind == contracts.DecisionKindConflict && it.ticket != nil:
		err = s.answerConflict(it, card)
	case card.Kind == contracts.DecisionKindFile:
		err = s.answerFile(card)
	case card.Kind == contracts.DecisionKindBug || card.Kind == contracts.DecisionKindIdea && it.kind == contracts.ItemKindIdea:
		if card.State != contracts.DecisionStateDone {
			if it.state() != string(contracts.IdeaStateNew) {
				return nil
			}
			return s.decline(it, lastNote(card))
		}
		return s.engine().move(it.kind, it.id(), true)
	case card.Kind == contracts.DecisionKindIdea && card.State == contracts.DecisionStateDone:
		return s.becomeIdea(it)
	case gateStages[card.Kind] != nil:
		err = s.passGate(it, card)
	}
	if err != nil {
		return err
	}
	return s.advance(it.kind, it.id())
}

// current says whether what a card covers is still as it was.
func (s *step) current(it item, card contracts.Decision) (bool, error) {
	for _, v := range card.Versions {
		document, err := store.Get[contracts.Document](s, v.DocumentId)
		if notFound(err) {
			screen, err := store.Get[contracts.Screen](s, v.DocumentId)
			if err != nil && !notFound(err) || err == nil && text(screen.Fingerprint) != v.Fingerprint {
				return false, err
			}
			continue
		}
		if err != nil || document.Fingerprint != v.Fingerprint {
			return false, err
		}
	}
	if it.ticket == nil || len(card.Commits) == 0 {
		return true, nil
	}
	return sameCommits(card.Commits, commitsOf(*it.ticket)), nil
}

// gateStages are the stages that work can be sent back to from each gate. The
// last one of each is where it goes without a choice.
var gateStages = map[contracts.DecisionKind][]contracts.StageKey{
	contracts.DecisionKindWhat: {contracts.StageKeyDiscovery, contracts.StageKeyPrd},
	contracts.DecisionKindLook: {
		contracts.StageKeyDiscovery, contracts.StageKeyPrd, contracts.StageKeyMap, contracts.StageKeyScreens,
	},
	contracts.DecisionKindPlanPrice: {
		contracts.StageKeyDiscovery, contracts.StageKeyPrd, contracts.StageKeyMap, contracts.StageKeySlicing,
	},
	contracts.DecisionKindAccept: {
		contracts.StageKeyTests, contracts.StageKeyReview, contracts.StageKeyTesting, contracts.StageKeyBuild,
	},
}

// downstream are the stages that run again with a stage.
var downstream = map[contracts.StageKey][]contracts.StageKey{
	contracts.StageKeyDiscovery: ideaOrder,
	contracts.StageKeyPrd:       ideaOrder[1:],
	contracts.StageKeyMap:       ideaOrder[2:],
	contracts.StageKeyScreens:   {contracts.StageKeyScreens},
	contracts.StageKeySlicing:   {contracts.StageKeySlicing},
	contracts.StageKeyTests: {
		contracts.StageKeyTests, contracts.StageKeyBuild, contracts.StageKeyReview, contracts.StageKeyTesting,
	},
	contracts.StageKeyBuild:   {contracts.StageKeyBuild, contracts.StageKeyReview, contracts.StageKeyTesting},
	contracts.StageKeyReview:  {contracts.StageKeyReview},
	contracts.StageKeyTesting: {contracts.StageKeyTesting},
}

func (s *step) passGate(it item, card contracts.Decision) error {
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	if release, ok := latestRun(runs, contracts.StageKeyRelease); card.Kind == contracts.DecisionKindAccept &&
		ok && !ended(release) && release.Reason != nil && *release.Reason == takingBack {
		if card.State == contracts.DecisionStateDone {
			return s.finishTakeBack(it)
		}
		return s.sendBackRun(release, sentBack+"the ticket stays in main")
	}
	if card.State == contracts.DecisionStateSentBack {
		return s.sendBackFrom(it, card)
	}
	for stage, gate := range gateAfter {
		if contracts.DecisionKind(gate) != card.Kind {
			continue
		}
		run, ok := latestRun(runs, stage)
		if !ok || run.State != contracts.StageRunStateDeciding {
			return nil
		}
		if err := s.sign(it, gate, ""); err != nil {
			return err
		}
		if err := s.signScreens(it, gate, &card, ""); err != nil {
			return err
		}
		if it.idea != nil && (card.Limit != nil || card.Tries != nil) {
			it.idea.Limit, it.idea.Tries = cmp.Or(card.Limit, it.idea.Limit), cmp.Or(card.Tries, it.idea.Tries)
			if err := s.save(it.idea); err != nil {
				return err
			}
		}
		return s.advanceRun(&run, contracts.StageRunStateDone)
	}
	return nil
}

func (s *step) sendBackFrom(it item, card contracts.Decision) error {
	note := lastNote(card)
	if card.Kind == contracts.DecisionKindAccept && it.ticket != nil && note != "" {
		// What is wanted is written down before anybody builds it, and gets a check
		// of its own.
		if err := s.addWish(it, note); err != nil {
			return err
		}
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	target := contracts.StageKey(text(card.Answer))
	if err := s.agentWrites(it, target); err != nil {
		return err
	}
	stages := slices.Clone(downstream[target])
	// A split that is through stays. It is made again only for the screens that
	// are not as they were once there is a new map.
	if card.Kind != contracts.DecisionKindPlanPrice &&
		(finished(runs, contracts.StageKeySlicing) || target == contracts.StageKeyMap && s.hasSplit(runs)) {
		stages = slices.DeleteFunc(stages, func(k contracts.StageKey) bool { return k == contracts.StageKeySlicing })
	}
	related, err := s.related(card)
	if err != nil {
		return err
	}
	if _, err := s.void(contracts.VoidedBySendBack(related, card)); err != nil {
		return err
	}
	if err := s.askScreens(card); err != nil {
		return err
	}
	if card.Kind == contracts.DecisionKindLook && it.idea != nil {
		more, err := s.forDesigner(*it.idea)
		if err != nil {
			return err
		}
		note += more
	}
	return s.sendBackStages(it, sentBack+note, stages...)
}

// related lists the cards of the idea of a card and of its tickets.
func (s *step) related(card contracts.Decision) ([]contracts.Decision, error) {
	ideaID := ""
	switch card.ItemKind {
	case contracts.ObjectKindIdea:
		ideaID = card.ItemId
	case contracts.ObjectKindTicket:
		ticket, err := store.Get[contracts.Ticket](s, card.ItemId)
		if err != nil {
			return nil, err
		}
		ideaID = text(ticket.IdeaId)
	}
	if ideaID == "" {
		return store.List[contracts.Decision](s, store.Of{Kind: string(card.ItemKind), ID: card.ItemId})
	}
	all, err := decisionsOf(s, contracts.ItemKindIdea, ideaID)
	if err != nil {
		return nil, err
	}
	tickets, err := ticketsOf(s, ideaID)
	if err != nil {
		return nil, err
	}
	for _, ticket := range tickets {
		cards, err := decisionsOf(s, contracts.ItemKindTicket, ticket.Id)
		if err != nil {
			return nil, err
		}
		all = append(all, cards...)
	}
	return all, nil
}

// jobRun loads the job that waits for a card, with its stage run.
func (s *step) jobRun(card contracts.Decision) (contracts.Job, contracts.StageRun, error) {
	job, err := store.Get[contracts.Job](s, *card.JobId)
	if err != nil {
		return job, contracts.StageRun{}, err
	}
	run, err := store.Get[contracts.StageRun](s, job.StageRunId)
	return job, run, err
}

// answerQuestion writes the answer into the document of the stage before the
// agent goes on.
func (s *step) answerQuestion(it item, card contracts.Decision) error {
	if card.JobId == nil || card.State != contracts.DecisionStateDone {
		return nil
	}
	job, run, err := s.jobRun(card)
	if err != nil || job.End != nil {
		return err
	}
	kind, ok := stageDocument[run.Stage]
	if !ok {
		kind = contracts.DocumentTypeTicketPlan
	}
	documents, err := store.List[contracts.Document](s, of(it.kind, it.id()))
	if err != nil {
		return err
	}
	content := ""
	if i := slices.IndexFunc(documents, func(d contracts.Document) bool { return d.Type == kind }); i >= 0 {
		content = text(documents[i].Content)
	}
	heading := "\n\n## " + splitAnswers + "\n"
	if !strings.Contains(content, heading) {
		content += heading
	}
	content += "\n- " + card.Question + " " + text(card.Answer)
	ref, err := s.writeDocument(it.kind, it.id(), contracts.HandedDocument{Type: kind, Content: content})
	if err != nil {
		return err
	}
	document, err := store.Get[contracts.Document](s, ref.DocumentId)
	if err != nil {
		return err
	}
	_, err = s.outdate(document, run.Id)
	return err
}

// becomeIdea turns a quick fix that is bigger into an idea, with its note.
func (s *step) becomeIdea(it item) error {
	documents, err := store.List[contracts.Document](s, of(it.kind, it.id()))
	if err != nil {
		return err
	}
	n, err := s.NextNumber("idea")
	if err != nil {
		return err
	}
	number, err := contracts.NewIdeaNumber(n)
	if err != nil {
		return err
	}
	path := contracts.IdeaPathClearChange
	idea := contracts.Idea{
		Number: number, AppId: it.ticket.AppId, OwnerId: it.ticket.OwnerId, Title: it.ticket.Title, Path: &path,
		WantedByIds: []string{}, Flags: []contracts.Flag{}, State: contracts.IdeaStateDraft,
	}
	if err := s.save(&idea); err != nil {
		return err
	}
	for _, d := range documents {
		if d.Type != contracts.DocumentTypeNote {
			continue
		}
		note := contracts.HandedDocument{Type: d.Type, Content: text(d.Content), Points: d.Points}
		if _, err := s.writeDocument(contracts.ItemKindIdea, idea.Id, note); err != nil {
			return err
		}
	}
	if err := s.dropItem(it, "It became "+idea.Number); err != nil {
		return err
	}
	return s.move(contracts.ItemKindIdea, idea.Id, true)
}

// dropItem cancels an item with its cards and jobs.
func (s *step) dropItem(it item, reason string) error {
	var all cancelled
	if err := s.cancel(it, reason, &all); err != nil {
		return err
	}
	_, err := s.endCancelled(all)
	return err
}

// unstick carries out what a person chose on a stuck card.
func (s *step) unstick(it item, card contracts.Decision) error {
	if card.State != contracts.DecisionStateDone {
		return nil
	}
	choice := text(card.Answer)
	if aboutNoTickets(card) {
		if none, err := s.withoutTickets(it.id()); err != nil || !none {
			return err
		}
	}
	if choice == optionHelp {
		flag := contracts.Flag{Kind: contracts.FlagKindPaused, Reason: "A person looks at it"}
		if len(card.Signatures) > 0 {
			flag.ClearedBy.PersonId = &card.Signatures[0].PersonId
		}
		*it.flags() = append(*it.flags(), flag)
		return s.save(it.object())
	}
	if card.JobId != nil {
		return s.unstickJob(it, card, choice)
	}
	runs, err := runsOf(s, it.kind, it.id())
	if err != nil {
		return err
	}
	release, merging := latestRun(runs, contracts.StageKeyRelease)
	switch {
	case choice == optionCancelIdea:
		return s.dropItem(it, cancelledReason)
	case choice == optionSplitAgain:
		return s.sendBackStages(it, tryAgain, contracts.StageKeySlicing)
	case choice == optionSkip && it.ticket != nil:
		return s.dropItem(it, "Skipped")
	case choice == optionTakeBack:
		if err := s.sendBackStages(it, takingBack, contracts.StageKeyRelease); err != nil {
			return err
		}
		return s.beginTakeBack(it)
	case merging && release.State != contracts.StageRunStateDone && it.ticket != nil &&
		slices.ContainsFunc(it.ticket.Repositories, func(r contracts.TicketRepository) bool { return r.Merged }):
		return s.mergeAgain(it, release)
	}
	if aboutRule(card) && choice != optionSkip {
		return s.trialAgain(it, card)
	}
	var again []contracts.StageKey
	for _, stage := range append(slices.Clone(ideaOrder), ticketOrder...) {
		run, ok := latestRun(runs, stage)
		if !ok || ended(run) {
			continue
		}
		if choice == optionSkip {
			if err := s.advanceRun(&run, contracts.StageRunStateDone); err != nil {
				return err
			}
			continue
		}
		again = append(again, stage)
		if stage == contracts.StageKeyReview || stage == contracts.StageKeyTesting {
			again = append(again, contracts.StageKeyBuild)
		}
	}
	// The build may be over while what follows it is judged.
	if slices.Contains(again, contracts.StageKeyBuild) {
		again = append(again, contracts.StageKeyReview, contracts.StageKeyTesting)
	}
	reason := tryAgain
	if choice == optionSimpler {
		reason = sentBack + "Make it simpler"
	}
	return s.sendBackStages(it, reason, again...)
}

// mergeAgain gives the repository that failed a new job.
func (s *step) mergeAgain(it item, release contracts.StageRun) error {
	repositories := slices.Clone(it.ticket.Repositories)
	var label *string
	if release.Reason != nil && *release.Reason == takingBack {
		slices.Reverse(repositories)
		copied := copyTakeBack
		label = &copied
	}
	m, err := s.mergeJobs(release)
	if err != nil {
		return err
	}
	for _, r := range repositories {
		if label == nil && !r.Merged || label != nil && r.Merged && !slices.Contains(m.done, r.RepositoryId) {
			return s.newJob(it, release, contracts.Job{RepositoryId: &r.RepositoryId, Copy: label})
		}
	}
	return nil
}

func (s *step) unstickJob(it item, card contracts.Decision, choice string) error {
	job, run, err := s.jobRun(card)
	if err != nil || job.End != nil {
		return err
	}
	switch choice {
	case optionTryAgain:
		job.Crashes = 0
		return s.save(&job)
	case optionSimpler:
		job.Crashes = 0
		told := card.Facts
		if err := s.kept(toldKey(card.Id), &told); err != nil {
			return err
		}
		job.Failures = append(job.Failures, contracts.Failure{Check: "Sent back", Happened: "Make it simpler", Tried: told})
		return s.save(&job)
	case optionSkip:
		if job.TaskId == nil && it.ticket != nil {
			return s.dropItem(it, "Skipped")
		}
		if job.TaskId != nil {
			if err := s.setTask(*job.TaskId, contracts.TaskStateStopped); err != nil {
				return err
			}
		}
		if err := s.endJob(job, contracts.JobEndCancelled); err != nil || job.TaskId != nil {
			return err
		}
		return s.advanceRun(&run, contracts.StageRunStateDone)
	}
	return nil
}
