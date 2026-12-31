package work

import (
	"context"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	releaseOverText    = "This release is over. Its tickets stay as they are."
	releaseClosedText  = "This release is ready, so it is closed for changes. Open it again first."
	alreadyInMainText  = "This ticket is in main. Take it back to take it out of the release."
	ownBranchText      = "This ticket stays on its own branch, so it cannot be in a release."
	mergesNowText      = "This ticket is being merged. Try it again in a moment."
	releaseInMainText  = "A ticket of this release is in main already, so the release cannot be cancelled."
	notReadyYetText    = "Only a release that is ready can be marked as released."
	notToReopenText    = "This release is open."
	reopenReasonText   = "Say why the release is opened again."
	releaseCardReason  = "Its tickets are in main and work together."
	releaseCardYes     = "The release is closed for changes and marked “Ready to release”. Asmodeus does not deploy. Your own pipeline does."
	releaseCardNo      = "The release is on hold. The merged tickets stay in main, and everyone sees your reason."
	releaseTestedText  = "All tests passed on this version"
	waitsForHalfText   = "Another ticket is only partly in main"
	waitsForPersonText = "Waits for an answer"
	pausedText         = "Paused"
)

const releaseKind = contracts.ItemKind(contracts.ObjectKindRelease)

func ticketsText(n int) string {
	if n == 1 {
		return "1 ticket"
	}
	return strconv.Itoa(n) + " tickets"
}

func titlesOf(tickets []contracts.Ticket) string {
	titles := []string{}
	for _, t := range tickets {
		titles = append(titles, t.Title)
	}
	return strings.Join(titles, ", ")
}

// landed says whether all of a ticket is in main, and nobody takes it out.
func landed(r store.Reader, t contracts.Ticket) (bool, error) {
	if t.State != contracts.TicketStateReadyToRelease && t.State != contracts.TicketStateReleased ||
		slices.ContainsFunc(t.Repositories, func(r contracts.TicketRepository) bool { return !r.Merged }) {
		return false, nil
	}
	runs, err := runsOf(r, contracts.ItemKindTicket, t.Id)
	if err != nil {
		return false, err
	}
	run, ok := latestRun(runs, contracts.StageKeyRelease)
	return !ok || ended(run), nil
}

// ticketsIn are the tickets of a release, in its order, without the cancelled.
func ticketsIn(r store.Reader, release contracts.Release) ([]contracts.Ticket, error) {
	var all []contracts.Ticket
	for _, id := range release.TicketIds {
		t, err := store.Get[contracts.Ticket](r, id)
		if err != nil {
			return nil, err
		}
		if t.State != contracts.TicketStateCancelled {
			all = append(all, t)
		}
	}
	return all, nil
}

// settleRelease works out where a release stands. When all its tickets are in
// main it takes the commits of that moment and asks if it is ready. again asks
// anew, because the tickets of the release are others now.
func (s *step) settleRelease(id string, again bool) error {
	release, err := store.Get[contracts.Release](s, id)
	if err != nil || closed(release) || release.State == contracts.ReleaseStateReadyToRelease {
		return err
	}
	tickets, err := ticketsIn(s, release)
	if err != nil {
		return err
	}
	all, moving := len(tickets) > 0, false
	for _, t := range tickets {
		in, err := landed(s, t)
		if err != nil {
			return err
		}
		is, err := merging(s, t)
		if err != nil {
			return err
		}
		all, moving = all && in, moving || is
	}
	card, asked, err := s.releaseCard(id)
	if err != nil {
		return err
	}
	if asked && card.State == contracts.DecisionStateSentBack {
		// Held in a moment, and then nobody is asked.
		return nil
	}
	held := slices.ContainsFunc(release.Flags, isPaused)
	if asked && (again || !all || held) {
		if _, err := s.void([]contracts.Decision{card}); err != nil {
			return err
		}
		asked = false
	}
	state, commits := contracts.ReleaseStatePlanned, []contracts.RepositoryCommit{}
	if moving {
		state = contracts.ReleaseStateMerging
	}
	if all {
		commits = release.Commits
		if !asked && !held || len(commits) == 0 {
			if commits, err = s.goodCommits(release.AppId); err != nil {
				return err
			}
		}
	}
	ask := all && !held && !asked
	if state != release.State || !slices.Equal(commits, release.Commits) || ask {
		release.State, release.Commits = state, commits
		note := ""
		if ask {
			note = ticketsText(len(tickets)) + " of the release are in main and work together."
			if len(tickets) == 1 {
				note = "The ticket of the release is in main."
			}
		}
		if err := s.engine().change(store.Change{Object: &release, Note: note}); err != nil {
			return err
		}
	}
	if !ask {
		return nil
	}
	if err := s.engine().askRelease(release, len(tickets)); err != nil {
		return err
	}
	return s.wordByItself(release.Id)
}

// releaseCard is the card of a release that is open or counts down.
func (s *step) releaseCard(id string) (card contracts.Decision, found bool, err error) {
	cards, err := decisionsOf(s, releaseKind, id)
	if err != nil {
		return card, false, err
	}
	for _, c := range cards {
		if wait, err := unsettled(s, c); err != nil || wait {
			return c, wait, err
		}
	}
	return card, false, nil
}

// goodCommits are the last commits of an app that were tested together.
func (s *step) goodCommits(appID string) ([]contracts.RepositoryCommit, error) {
	repositories, err := store.List[contracts.Repository](s, store.Of{})
	if err != nil {
		return nil, err
	}
	commits := []contracts.RepositoryCommit{}
	for _, r := range repositories {
		if r.AppId == appID && r.LastGoodCommit != nil {
			commits = append(commits, contracts.RepositoryCommit{RepositoryId: r.Id, Commit: *r.LastGoodCommit})
		}
	}
	return commits, nil
}

func (s *step) askRelease(release contracts.Release, tickets int) error {
	rule, err := s.ruleFor(release.AppId, contracts.DecisionKindRelease)
	if err != nil {
		return err
	}
	_, err = s.writeCard(contracts.Decision{
		Kind: contracts.DecisionKindRelease, ItemKind: contracts.ObjectKindRelease, ItemId: release.Id, AppId: &release.AppId,
		Commits: release.Commits, Facts: []string{ticketsText(tickets) + " in main", releaseTestedText},
	}, rule, cardText{
		question: "Is " + release.Name + " ready to release?",
		reason:   releaseCardReason, afterYes: releaseCardYes, afterNo: releaseCardNo,
	})
	return err
}

// answerRelease lets a yes or a no about a release take effect.
func (s *step) answerRelease(card contracts.Decision) error {
	release, err := store.Get[contracts.Release](s, card.ItemId)
	if err != nil || closed(release) {
		return err
	}
	if card.State == contracts.DecisionStateSentBack {
		flag := contracts.Flag{Kind: contracts.FlagKindPaused, Reason: lastNote(card)}
		if n := len(card.Signatures); n > 0 {
			flag.ClearedBy.PersonId = &card.Signatures[n-1].PersonId
		}
		release.Flags = append(release.Flags, flag)
		if err := s.save(&release); err != nil {
			return err
		}
		return s.settleRelease(release.Id, false)
	}
	// Who starts a cancelled ticket again finds a place for it in another release.
	tickets, err := ticketsIn(s, release)
	if err != nil {
		return err
	}
	stay := []string{}
	for _, t := range tickets {
		stay = append(stay, t.Id)
	}
	for _, id := range release.TicketIds {
		if !slices.Contains(stay, id) {
			if err := s.setReleaseOf(id, nil); err != nil {
				return err
			}
		}
	}
	release.TicketIds = stay
	for _, state := range []contracts.ReleaseState{contracts.ReleaseStateMerging, contracts.ReleaseStateReadyToRelease} {
		if release.State == state {
			continue
		}
		release.State = state
		if err := s.save(&release); err != nil {
			return err
		}
	}
	return nil
}

// mayRelease is for those who decide about releases.
func (s *step) mayRelease(appID string) error {
	rule, err := s.ruleFor(appID, contracts.DecisionKindRelease)
	if err != nil {
		return err
	}
	people, err := store.List[contracts.Person](s, store.Of{})
	if err != nil {
		return err
	}
	_, err = contracts.MayDecide(rule.Roles, s.person, people, nil)
	return err
}

// StepRelease goes on with a release, opens it again, marks it as released or
// cancels it. None of them touches what runs anywhere.
func (s *Service) StepRelease(ctx context.Context, person contracts.Person, cmd contracts.ReleaseStepCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameReleaseStep, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		release, err := store.Get[contracts.Release](st, cmd.ReleaseId)
		if err != nil {
			return none, err
		}
		effect, err := st.stepRelease(&release, cmd.Step, strings.TrimSpace(text(cmd.Reason)))
		if err != nil {
			return none, err
		}
		if release, err = store.Get[contracts.Release](st, release.Id); err != nil {
			return none, err
		}
		return contracts.CommandAnswer{Effect: effect, Object: contracts.ObjectKindRelease, Id: release.Id, Revision: release.Revision}, nil
	})
}

func (s *step) stepRelease(release *contracts.Release, wanted contracts.ReleaseStep, reason string) (contracts.Effect, error) {
	may := func() error {
		who, err := s.asker()
		if err != nil {
			return err
		}
		return who.Change(contracts.ObjectKindRelease, release.Id)
	}
	switch wanted {
	case contracts.ReleaseStepGoOn:
		if err := s.mayRelease(release.AppId); err != nil {
			return "", err
		}
		if !slices.ContainsFunc(release.Flags, isPaused) {
			return contracts.EffectNothing, nil
		}
		release.Flags = slices.DeleteFunc(release.Flags, isPaused)
		if err := s.change(store.Change{Object: release, Note: "went on with the release."}); err != nil {
			return "", err
		}
		return contracts.EffectDone, s.settleRelease(release.Id, false)
	case contracts.ReleaseStepReopen:
		if release.State == contracts.ReleaseStateCancelled {
			if err := may(); err != nil {
				return "", err
			}
			return contracts.EffectDone, s.reviveRelease(release)
		}
		if release.State != contracts.ReleaseStateReadyToRelease {
			return "", refuse(contracts.ErrorCodeWrongStep, notToReopenText)
		}
		if err := s.mayRelease(release.AppId); err != nil {
			return "", err
		}
		if reason == "" {
			return "", invalid(reopenReasonText)
		}
		cards, err := decisionsOf(s, releaseKind, release.Id)
		if err != nil {
			return "", err
		}
		if _, err := s.void(slices.DeleteFunc(cards, func(c contracts.Decision) bool { return c.State != contracts.DecisionStateDone })); err != nil {
			return "", err
		}
		release.State = contracts.ReleaseStatePlanned
		if err := s.change(store.Change{Object: release, Note: "opened the release again: " + reason}); err != nil {
			return "", err
		}
		return contracts.EffectDone, s.settleRelease(release.Id, false)
	}
	if err := may(); err != nil {
		return "", err
	}
	if wanted == contracts.ReleaseStepReleased {
		return s.markReleased(release)
	}
	return s.cancelRelease(release)
}

// markReleased says that a release is out. A person did that, not the app.
func (s *step) markReleased(release *contracts.Release) (contracts.Effect, error) {
	switch release.State {
	case contracts.ReleaseStateReleased:
		return contracts.EffectNothing, nil
	case contracts.ReleaseStateReadyToRelease:
	default:
		return "", refuse(contracts.ErrorCodeWrongStep, notReadyYetText)
	}
	tickets, err := ticketsIn(s, *release)
	if err != nil {
		return "", err
	}
	for _, t := range tickets {
		if t.State != contracts.TicketStateReadyToRelease {
			continue
		}
		if err := s.moveTo(item{kind: contracts.ItemKindTicket, ticket: &t}, string(contracts.TicketStateReleased), nil); err != nil {
			return "", err
		}
	}
	now := s.Now().UTC()
	release.State, release.ReleasedAt = contracts.ReleaseStateReleased, &now
	return contracts.EffectDone, s.change(store.Change{Object: release, Note: "marked the release as released."})
}

// cancelRelease frees the tickets. Their work goes on. The release keeps the
// list, so that it can be opened again.
func (s *step) cancelRelease(release *contracts.Release) (contracts.Effect, error) {
	switch release.State {
	case contracts.ReleaseStateCancelled:
		return contracts.EffectNothing, nil
	case contracts.ReleaseStateReleased:
		return "", refuse(contracts.ErrorCodeWrongStep, releaseOverText)
	case contracts.ReleaseStateReadyToRelease:
		return "", refuse(contracts.ErrorCodeWrongStep, releaseInMainText)
	}
	tickets, err := ticketsIn(s, *release)
	if err != nil {
		return "", err
	}
	for _, t := range tickets {
		if in, err := landed(s, t); err != nil {
			return "", err
		} else if in {
			return "", refuse(contracts.ErrorCodeWrongStep, releaseInMainText)
		}
		if err := s.notMerging(t); err != nil {
			return "", err
		}
	}
	for _, id := range release.TicketIds {
		if err := s.setReleaseOf(id, nil); err != nil {
			return "", err
		}
	}
	release.State = contracts.ReleaseStateCancelled
	release.Flags = slices.DeleteFunc(release.Flags, isPaused)
	return contracts.EffectDone, s.change(store.Change{Object: release, Note: "cancelled the release."})
}

func (s *step) setReleaseOf(ticketID string, releaseID *string) error {
	ticket, err := store.Get[contracts.Ticket](s, ticketID)
	if err != nil {
		return err
	}
	ticket.ReleaseId = releaseID
	return s.save(&ticket)
}

// reviveRelease opens a cancelled release again, with those of its tickets that
// went nowhere else.
func (s *step) reviveRelease(release *contracts.Release) error {
	free := []string{}
	for _, id := range release.TicketIds {
		ticket, err := store.Get[contracts.Ticket](s, id)
		if err != nil {
			return err
		}
		if ticket.ReleaseId != nil || ticket.State == contracts.TicketStateReleased || s.fitsRelease(ticket) != nil {
			continue
		}
		if err := s.setReleaseOf(id, &release.Id); err != nil {
			return err
		}
		free = append(free, id)
	}
	release.TicketIds, release.State = free, contracts.ReleaseStatePlanned
	if err := s.change(store.Change{Object: release, Note: "opened the release again."}); err != nil {
		return err
	}
	return s.settleRelease(release.Id, false)
}

// fitsRelease refuses work that is finished and stays out of main.
func (s *step) fitsRelease(t contracts.Ticket) error {
	if over(t) && t.State != contracts.TicketStateCancelled &&
		slices.ContainsFunc(t.Repositories, func(r contracts.TicketRepository) bool { return !r.Merged }) {
		return refuse(contracts.ErrorCodeWrongStep, ownBranchText)
	}
	return nil
}

func (s *step) notMerging(t contracts.Ticket) error {
	is, err := merging(s, t)
	if err == nil && is {
		err = refuse(contracts.ErrorCodeWrongStep, mergesNowText)
	}
	return err
}

// mayLeave refuses to take a ticket out of a release while it is in main: the
// release is a point of main, and the ticket would still be in it.
func (s *step) mayLeave(t contracts.Ticket) error {
	in, err := landed(s, t)
	if err != nil {
		return err
	}
	if in {
		return refuse(contracts.ErrorCodeWrongStep, alreadyInMainText)
	}
	return s.notMerging(t)
}

// ReleaseHistory lists who changed what in a release, the newest first.
func (s *Service) ReleaseHistory(id string) ([]contracts.HistoryLine, error) {
	events, err := s.Store.History(contracts.ObjectKindRelease, id)
	if err != nil {
		return nil, err
	}
	lines := []contracts.HistoryLine{}
	for _, e := range events {
		line := contracts.HistoryLine{At: e.At, Text: text(e.Note)}
		if e.Command == contracts.EventCommandCreate {
			line.Text = "created the release."
		}
		if line.Text == "" {
			continue
		}
		if e.Actor.Kind == contracts.ActorKindPerson {
			line.PersonId = e.Actor.Id
		}
		lines = append(lines, line)
	}
	cards, err := decisionsOf(s.Store, releaseKind, id)
	if err != nil {
		return nil, err
	}
	for _, card := range cards {
		for _, signature := range card.Signatures {
			said := "decided: ready to release"
			if card.State == contracts.DecisionStateSentBack {
				said = "put the release on hold"
			}
			if note := text(signature.Note); note != "" {
				said += ": " + note
			} else {
				said += "."
			}
			lines = append(lines, contracts.HistoryLine{At: signature.At, PersonId: &signature.PersonId, Text: said})
		}
	}
	slices.SortStableFunc(lines, func(a, b contracts.HistoryLine) int { return b.At.Compare(a.At) })
	return lines, nil
}

// ChangeMergeOrder sets in which order the tickets of an app are merged that
// wait for it. Who is not named comes after them, the first that came first.
func (s *Service) ChangeMergeOrder(ctx context.Context, person contracts.Person, cmd contracts.MergeOrderCommand) (contracts.CommandAnswer, error) {
	return s.run(ctx, person, contracts.CommandNameMergeOrder, cmd.CommandId, cmd, func(st *step) (contracts.CommandAnswer, error) {
		var none contracts.CommandAnswer
		app, err := store.Get[contracts.App](st, cmd.AppId)
		if err != nil {
			return none, err
		}
		for i, id := range cmd.TicketIds {
			ticket, err := store.Get[contracts.Ticket](st, id)
			if err != nil {
				return none, err
			}
			if ticket.AppId != app.Id {
				return none, invalid("A ticket belongs to another app.")
			}
			if slices.Contains(cmd.TicketIds[:i], id) {
				return none, invalid("A ticket is in the list twice.")
			}
		}
		app.MergeOrder = &cmd.TicketIds
		err = st.save(&app)
		return contracts.CommandAnswer{Effect: contracts.EffectDone, Object: contracts.ObjectKindApp, Id: app.Id, Revision: app.Revision}, err
	})
}

// placeIn is where a ticket stands in the order that a person chose.
func placeIn(app contracts.App, ticketID string) int {
	if app.MergeOrder == nil {
		return 0
	}
	if i := slices.Index(*app.MergeOrder, ticketID); i >= 0 {
		return i
	}
	return len(*app.MergeOrder)
}

// halfway says whether only some repositories of a ticket are where the run
// brings them. Until that is settled, main does not fit together.
func halfway(r store.Reader, run contracts.StageRun) (bool, error) {
	if run.Stage != contracts.StageKeyRelease || run.State != contracts.StageRunStateRunning || run.SentBack {
		return false, nil
	}
	jobs, err := jobsOf(r, run.Id)
	return slices.ContainsFunc(jobs, func(j contracts.Job) bool { return j.ResultCommit != nil }), err
}

// halfwayIn is the run of an app that is halfway, if there is one.
func halfwayIn(r store.Reader, appID string) (string, error) {
	tickets, err := store.List[contracts.Ticket](r, store.Of{})
	if err != nil {
		return "", err
	}
	for _, t := range tickets {
		if t.AppId != appID || t.State == contracts.TicketStateReleased || t.State == contracts.TicketStateCancelled {
			continue
		}
		runs, err := runsOf(r, contracts.ItemKindTicket, t.Id)
		if err != nil {
			return "", err
		}
		run, ok := latestRun(runs, contracts.StageKeyRelease)
		if !ok {
			continue
		}
		if is, err := halfway(r, run); err != nil || is {
			return run.Id, err
		}
	}
	return "", nil
}

// MergeQueue lists what of an app is merged now, what waits for it, and what did
// not work.
func (s *Service) MergeQueue(who access.Asker, appID string) (contracts.MergeQueue, error) {
	queue := contracts.MergeQueue{Entries: []contracts.MergeEntry{}}
	st := &step{Tx: onlyReads{s.Store}, Service: s, person: who.Person}
	app, err := store.Get[contracts.App](st, appID)
	if err != nil {
		return queue, err
	}
	tickets, err := store.List[contracts.Ticket](st, store.Of{})
	if err != nil {
		return queue, err
	}
	half, err := halfwayIn(st, appID)
	if err != nil {
		return queue, err
	}
	since := map[string]contracts.Job{}
	for _, t := range tickets {
		if t.AppId != appID || t.State == contracts.TicketStateReleased || t.State == contracts.TicketStateCancelled {
			continue
		}
		runs, err := runsOf(st, contracts.ItemKindTicket, t.Id)
		if err != nil {
			return queue, err
		}
		run, ok := latestRun(runs, contracts.StageKeyRelease)
		if !ok || ended(run) && !run.SentBack {
			continue
		}
		entry, job, found, err := st.mergeEntry(t, run, half)
		if err != nil {
			return queue, err
		}
		if found {
			queue.Entries = append(queue.Entries, entry)
			since[t.Id] = job
		}
	}
	rank := func(e contracts.MergeEntry) int {
		return slices.Index([]contracts.MergeEntryState{
			contracts.MergeEntryStateMerging, contracts.MergeEntryStateFailed, contracts.MergeEntryStateWaiting,
		}, e.State)
	}
	slices.SortStableFunc(queue.Entries, func(a, b contracts.MergeEntry) int {
		if by := rank(a) - rank(b); by != 0 {
			return by
		}
		if by := placeIn(app, a.TicketId) - placeIn(app, b.TicketId); by != 0 {
			return by
		}
		return since[a.TicketId].CreatedAt.Compare(since[b.TicketId].CreatedAt)
	})
	return queue, nil
}

func (s *step) mergeEntry(t contracts.Ticket, run contracts.StageRun, half string) (entry contracts.MergeEntry, job contracts.Job, found bool, err error) {
	entry = contracts.MergeEntry{TicketId: t.Id, TakeBack: run.Reason != nil && *run.Reason == takingBack}
	m, err := s.mergeJobs(run)
	if err != nil {
		return entry, job, false, err
	}
	if m.failed != nil {
		why := linesOf(m.failed)[0]
		entry.State, entry.Why = contracts.MergeEntryStateFailed, &why
		entry.Stops = half == run.Id
		return entry, job, true, nil
	}
	if run.SentBack || !m.open {
		return entry, job, false, nil
	}
	jobs, err := jobsOf(s, run.Id)
	if err != nil {
		return entry, job, false, err
	}
	i := slices.IndexFunc(jobs, func(j contracts.Job) bool { return j.End == nil && !isTrue(j.SettledOnly) })
	if i < 0 {
		return entry, job, false, nil
	}
	job = jobs[i]
	it := item{kind: contracts.ItemKindTicket, ticket: &t}
	paused, err := s.jobPaused(job, it)
	if err != nil {
		return entry, job, false, err
	}
	held, err := s.held(it, job)
	if err != nil {
		return entry, job, false, err
	}
	entry.State = contracts.MergeEntryStateWaiting
	because := func(why string) { entry.Why = &why }
	switch {
	case held:
		because(waitsForPersonText)
	case paused:
		because(pausedText)
	case job.Computer != nil:
		entry.State = contracts.MergeEntryStateMerging
	case half != "" && half != run.Id:
		because(waitsForHalfText)
	}
	return entry, job, true, nil
}

// releaseOf settles the release of a ticket whose merge begins.
func (s *step) releaseOf(run contracts.StageRun) error {
	if run.Stage != contracts.StageKeyRelease {
		return nil
	}
	ticket, err := store.Get[contracts.Ticket](s, run.ItemId)
	if err != nil || ticket.ReleaseId == nil {
		return err
	}
	return s.settleRelease(*ticket.ReleaseId, false)
}

func (s *step) settleReleases(ids ...string) error {
	for _, id := range ids {
		if id == "" {
			continue
		}
		if err := s.settleRelease(id, true); err != nil {
			return err
		}
	}
	return nil
}

func sameTickets(a, b contracts.Release) bool {
	return len(a.TicketIds) == len(b.TicketIds) &&
		!slices.ContainsFunc(a.TicketIds, func(id string) bool { return !slices.Contains(b.TicketIds, id) })
}

// releaseNote says in words what a person changed in a release.
func (s *step) releaseNote(before, after contracts.Release) (string, error) {
	var said []string
	if before.Name != after.Name {
		said = append(said, "renamed the release to "+after.Name)
	}
	if text(before.Date) != text(after.Date) {
		if before.Date == nil {
			said = append(said, "planned the release for "+dayText(*after.Date))
		} else {
			said = append(said, "moved the date from "+dayText(*before.Date)+" to "+dayText(*after.Date))
		}
	}
	if before.OwnerId != after.OwnerId {
		person, err := store.Get[contracts.Person](s, after.OwnerId)
		if err != nil {
			return "", err
		}
		said = append(said, "made "+person.Name+" the owner")
	}
	for _, one := range []struct {
		word     string
		from, to contracts.Release
	}{{"added ", before, after}, {"took out ", after, before}} {
		var others []contracts.Ticket
		for _, id := range one.to.TicketIds {
			if slices.Contains(one.from.TicketIds, id) {
				continue
			}
			ticket, err := store.Get[contracts.Ticket](s, id)
			if err != nil {
				return "", err
			}
			others = append(others, ticket)
		}
		if len(others) > 0 {
			said = append(said, one.word+titlesOf(others))
		}
	}
	if sameTickets(before, after) && !slices.Equal(before.TicketIds, after.TicketIds) {
		said = append(said, "changed the order of the tickets")
	}
	if !slices.Equal(linesIn(before), linesIn(after)) {
		said = append(said, "changed the release note")
	}
	if len(said) == 0 {
		return "", nil
	}
	return strings.Join(said, ", ") + ".", nil
}

func dayText(date string) string {
	day, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return date
	}
	return day.Format("2 Jan 2006")
}
