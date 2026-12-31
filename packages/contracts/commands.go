package contracts

import (
	"fmt"
	"slices"
	"strings"
	"time"
)

// Refusal is an error with the code that the API answers.
type Refusal struct {
	Code    ErrorCode
	Message string
}

func (r *Refusal) Error() string { return r.Message }

func refuse(code ErrorCode, form string, args ...any) error {
	return &Refusal{Code: code, Message: fmt.Sprintf(form, args...)}
}

// Received is a command that was carried out, as it is kept.
type Received struct {
	ActorId string
	Command CommandName
	// Content is a fingerprint of what was sent.
	Content string
	Answer  CommandAnswer
}

// CheckRepeat judges a command whose commandId was already used. It returns the
// first answer when the same sender sends the same content again.
func CheckRepeat(first Received, actorID string, command CommandName, content string) (CommandAnswer, error) {
	if first.ActorId != actorID || first.Command != command || first.Content != content {
		return CommandAnswer{}, refuse(ErrorCodeInvalid, "This commandId was already used for another command.")
	}
	return first.Answer, nil
}

// Work is what the commands of a person need to know about an idea, a ticket or
// a task.
type Work struct {
	Kind ItemKind
	// State is the one from StateOf.
	State string
	// Until is the last gate of an idea that goes only a part of the way.
	Until  IdeaUntil
	Paused bool
	// Merging marks a ticket, or an idea with a ticket, that is being merged.
	Merging bool
	// Merged marks a ticket that is in main.
	Merged bool
	// TakingBack marks a merged ticket that is being taken back.
	TakingBack bool
}

// notOpen holds the states in which no work is going on.
var notOpen = map[ItemKind][]string{
	ItemKindIdea: {
		string(IdeaStateDraft), string(IdeaStateNew), string(IdeaStateDone),
		string(IdeaStateDeclined), string(IdeaStateCancelled), string(IdeaStateArchived),
	},
	ItemKindTicket: {string(TicketStateReadyToRelease), string(TicketStateReleased), string(TicketStateCancelled)},
	ItemKindTask:   {string(TaskStateDone), string(TaskStateStopped)},
}

func (w Work) open() bool { return !slices.Contains(notOpen[w.Kind], w.State) }

func (w Work) refuse(what string) error {
	return refuse(ErrorCodeWrongStep, "This %s is “%s” and cannot be %s.",
		w.Kind, machines[StateObject(w.Kind)].States[w.State].Name, what)
}

// CheckStart judges the command start. until is empty for the whole way.
func CheckStart(w Work, until IdeaUntil) (Effect, error) {
	if w.Kind == ItemKindTask {
		return "", refuse(ErrorCodeInvalid, "A task starts with its ticket.")
	}
	if w.Kind == ItemKindTicket {
		switch {
		case until != "":
			return "", refuse(ErrorCodeInvalid, "Only an idea can go a part of the way.")
		case w.State == string(TicketStateReadyForPlan), w.State == string(TicketStateCancelled):
			return EffectDone, nil
		case w.State == string(TicketStateWaitingForScreens), !w.open():
			return "", w.refuse("started")
		}
		return EffectNothing, nil
	}
	switch {
	case w.State == string(IdeaStateArchived):
		return "", w.refuse("started")
	case w.State == string(IdeaStateDone):
		if w.Until == "" {
			return "", refuse(ErrorCodeWrongStep, "This idea is done. A new ticket opens it again.")
		}
		order := []IdeaUntil{IdeaUntilWhat, IdeaUntilLook, IdeaUntilPlanPrice}
		if until != "" && slices.Index(order, until) <= slices.Index(order, w.Until) {
			return "", refuse(ErrorCodeWrongStep, "This idea has already come this far.")
		}
		return EffectDone, nil
	case !w.open():
		return EffectDone, nil
	case until != "" && until != w.Until:
		return "", refuse(ErrorCodeWrongStep, "This idea has already started.")
	}
	return EffectNothing, nil
}

// CheckCancel judges the command cancel. For a task it means stop.
func CheckCancel(w Work) (Effect, error) {
	object, to := StateObject(w.Kind), "cancelled"
	if w.Kind == ItemKindTask {
		to = string(TaskStateStopped)
	}
	switch {
	case w.State == to:
		return EffectNothing, nil
	case w.Merging:
		return "", refuse(ErrorCodeWrongStep, "The merge has started. When it has ended, the ticket can be taken back.")
	case w.Merged && w.Kind != ItemKindIdea:
		return "", refuse(ErrorCodeWrongStep, "This is in main. The ticket can be taken back.")
	}
	if err := CheckStep(Step{Object: object, From: w.State, To: to}); err != nil {
		return "", refuse(ErrorCodeWrongStep, "%s", err)
	}
	return EffectDone, nil
}

// CheckWant judges the command want: whether this changes something.
func CheckWant(w Work, wants, wanted bool) (Effect, error) {
	switch {
	case w.State != string(IdeaStateNew):
		return "", refuse(ErrorCodeWrongStep, "Only a new idea can be wanted too.")
	case wants == wanted:
		return EffectNothing, nil
	}
	return EffectDone, nil
}

// CheckDecline judges the command decline.
func CheckDecline(w Work) (Effect, error) {
	switch w.State {
	case string(IdeaStateDeclined):
		return EffectNothing, nil
	case string(IdeaStateNew):
		return EffectDone, nil
	}
	return "", w.refuse("declined")
}

// CheckSendIdea judges the command send_idea.
func CheckSendIdea(w Work) (Effect, error) {
	if w.State != string(IdeaStateDraft) {
		return "", w.refuse("sent again")
	}
	return EffectDone, nil
}

// CheckBring judges the command bring_document. begun says whether the stage that
// writes the document has begun.
func CheckBring(w Work, begun bool) (Effect, error) {
	switch {
	case !w.open() && w.State != string(IdeaStateDraft) && w.State != string(IdeaStateNew):
		return "", w.refuse("given a document")
	case begun:
		return "", refuse(ErrorCodeWrongStep, "This document is written already. Change it, or send it back.")
	}
	return EffectDone, nil
}

// CheckReopen judges the command reopen.
func CheckReopen(w Work) (Effect, error) {
	switch w.State {
	case string(IdeaStateNew):
		return EffectNothing, nil
	case string(IdeaStateDeclined), string(IdeaStateCancelled):
		return EffectDone, nil
	}
	return "", w.refuse("opened again")
}

// CheckArchive judges the command archive: whether this changes something.
func CheckArchive(w Work, archived bool) (Effect, error) {
	if (w.State == string(IdeaStateArchived)) == archived {
		return EffectNothing, nil
	}
	if !archived {
		return EffectDone, nil
	}
	if err := CheckStep(Step{Object: StateObjectIdea, From: w.State, To: string(IdeaStateArchived)}); err != nil {
		return "", w.refuse("archived")
	}
	return EffectDone, nil
}

// CheckPause judges the command pause.
func CheckPause(w Work) (Effect, error) {
	switch {
	case !w.open():
		return "", w.refuse("paused")
	case w.Paused:
		return EffectNothing, nil
	case w.Merging:
		return EffectLater, nil
	}
	return EffectDone, nil
}

// CheckContinue judges the command continue.
func CheckContinue(w Work) (Effect, error) {
	stopped := w.Kind == ItemKindTask && w.State == string(TaskStateStopped)
	switch {
	case !w.open() && !stopped:
		return "", w.refuse("continued")
	case !w.Paused && !stopped:
		return EffectNothing, nil
	case w.Merging:
		return EffectLater, nil
	}
	return EffectDone, nil
}

// TakeBackFor is how long a decision can be taken back.
const TakeBackFor = 10 * time.Second

// CheckTakeBackDecision judges the command take back for a decision.
func CheckTakeBackDecision(card Decision, personID string, now time.Time) (Effect, error) {
	if len(card.Signatures) == 0 || isOpen(card) {
		return "", refuse(ErrorCodeWrongStep, "This is not decided yet.")
	}
	last := card.Signatures[len(card.Signatures)-1]
	switch {
	case last.PersonId != personID:
		return "", refuse(ErrorCodeNotAllowed, "Only the person who decided can take this back.")
	case card.State == DecisionStateTakenBack:
		return EffectNothing, nil
	case card.State == DecisionStateVoid:
		return "", refuse(ErrorCodeWrongStep, "This decision is no longer valid.")
	case card.EffectiveAt != nil && !now.Before(*card.EffectiveAt):
		return "", refuse(ErrorCodeWrongStep, "This has already taken effect.")
	case now.Sub(last.At) >= TakeBackFor:
		return "", refuse(ErrorCodeWrongStep, "A decision can be taken back for 10 seconds only.")
	}
	return EffectDone, nil
}

// CheckStartNow judges the command start now.
func CheckStartNow(card Decision, personID string, now time.Time) (Effect, error) {
	if card.State != DecisionStateDone && card.State != DecisionStateSentBack || card.EffectiveAt == nil || len(card.Signatures) == 0 {
		return "", refuse(ErrorCodeWrongStep, "This is not decided.")
	}
	if card.Signatures[len(card.Signatures)-1].PersonId != personID {
		return "", refuse(ErrorCodeNotAllowed, "Only the person who decided can start this now.")
	}
	if !now.Before(*card.EffectiveAt) {
		return EffectNothing, nil
	}
	return EffectDone, nil
}

// CheckTakeBackTicket judges the command take back for a ticket.
func CheckTakeBackTicket(w Work) (Effect, error) {
	switch {
	case w.TakingBack:
		return EffectNothing, nil
	case !w.Merged:
		return "", refuse(ErrorCodeWrongStep, "This ticket is not in main.")
	case w.State != string(TicketStateReadyToRelease):
		return "", w.refuse("taken back")
	}
	return EffectDone, nil
}

// Seen is what a person had on the screen when they decided.
type Seen struct {
	Versions []DocumentRef
	Commits  []RepositoryCommit
}

// Decided is the result of a decision that is allowed.
type Decided struct {
	Effect Effect
	// Signatures are the new ones, without their time.
	Signatures []Signature
	// Complete marks a card that needs no other signature for a yes.
	Complete bool
}

// CheckDecide judges the commands decide and send back. people are all people of
// the organisation, authors those of what the card covers.
func CheckDecide(card Decision, seen Seen, note string, person Person, people []Person, authors []string) (Decided, error) {
	signs, own, err := signatures(card, person, people, authors)
	if err != nil {
		return Decided{}, err
	}
	switch card.State {
	case DecisionStateDone, DecisionStateSentBack:
		return Decided{Effect: EffectNothing}, nil
	case DecisionStateVoid:
		return Decided{}, refuse(ErrorCodeOutOfDate, "This is no longer valid, because something it covers has changed.")
	case DecisionStateTakenBack:
		return Decided{}, refuse(ErrorCodeWrongStep, "This decision was taken back.")
	}
	if len(signs) == 0 {
		return Decided{Effect: EffectNothing}, nil
	}
	if !sameSet(card.Versions, seen.Versions) || !sameSet(card.Commits, seen.Commits) {
		return Decided{}, refuse(ErrorCodeOutOfDate, "This has changed since you opened it. Look at it again.")
	}
	note = strings.TrimSpace(note)
	if own && note == "" {
		return Decided{}, refuse(ErrorCodeInvalid, "This is your own work and nobody else can decide. Write down why it is right.")
	}
	if note != "" {
		for i := range signs {
			signs[i].Note = &note
		}
	}
	return Decided{
		Effect:     EffectDone,
		Signatures: signs,
		Complete:   card.Rule != DecisionRuleEachRoleSigns || len(signs) == len(unsigned(card)),
	}, nil
}

// unsigned lists the roles of a card that have not signed yet.
func unsigned(card Decision) []Role {
	var roles []Role
	for _, role := range card.MayDecide {
		if !slices.ContainsFunc(card.Signatures, func(s Signature) bool { return s.Role == role }) {
			roles = append(roles, role)
		}
	}
	return roles
}

// signatures makes the signatures of a person. When each role signs, a person
// signs at once for every open role they hold, and somebody working alone for
// all. An Owner, and who decides for somebody away, signs for one role at a time. It returns none when the
// person has signed already.
func signatures(card Decision, person Person, people []Person, authors []string) (signs []Signature, own bool, err error) {
	choices := [][]Role{card.MayDecide}
	if card.Rule == DecisionRuleEachRoleSigns && isOpen(card) && len(card.MayDecide) > 0 {
		choices = nil
		for _, role := range unsigned(card) {
			choices = append(choices, []Role{role})
		}
	}
	var standIn *Signature
	var refusal error
	for _, roles := range choices {
		may, err := MayDecide(roles, person, people, authors)
		if err != nil {
			refusal = err
			continue
		}
		sign := Signature{PersonId: person.Id, Role: may.As}
		if may.OwnWork {
			sign.OwnWork = &may.OwnWork
		}
		if may.For != "" {
			sign.StandingInFor = &may.For
		}
		if (may.StandingIn || may.For != "") && !WorksAlone(people) {
			if standIn == nil {
				standIn = &sign
			}
			continue
		}
		signs = append(signs, sign)
	}
	if len(signs) == 0 && standIn != nil {
		signs = []Signature{*standIn}
	}
	signed := slices.ContainsFunc(card.Signatures, func(s Signature) bool { return s.PersonId == person.Id })
	if len(signs) == 0 && !signed && refusal != nil {
		return nil, false, refusal
	}
	return signs, slices.ContainsFunc(signs, func(s Signature) bool { return s.OwnWork != nil }), nil
}

// WaitsFor says whether an open card waits for this person. An Owner may take
// every decision, but it waits for them only when nobody has one of its roles.
func WaitsFor(card Decision, person Person, people []Person, authors []string) bool {
	if !isOpen(card) {
		return false
	}
	if waitsFor(card, person, people, authors) {
		return true
	}
	// What waits for somebody who is away also waits for their stand-in.
	return !passedOn(card, person, people, authors) && maySign(card, person, people, authors) &&
		slices.ContainsFunc(awayFor(person, people, authors), func(p Person) bool { return waitsFor(card, p, people, authors) })
}

func waitsFor(card Decision, person Person, people []Person, authors []string) bool {
	signs, _, err := signatures(card, person, people, authors)
	signs = slices.DeleteFunc(signs, func(s Signature) bool { return s.StandingInFor != nil })
	if err != nil || len(signs) == 0 || passedOn(card, person, people, authors) {
		return false
	}
	if WorksAlone(people) || holds(card, person) || slices.ContainsFunc(signs, func(s Signature) bool { return slices.Contains(person.Roles, s.Role) }) {
		return true
	}
	return !slices.ContainsFunc(people, func(p Person) bool {
		return p.Status == PersonStatusActive && slices.ContainsFunc(card.MayDecide, func(r Role) bool { return slices.Contains(p.Roles, r) })
	})
}

// maySign says whether a person could answer an open card now.
func maySign(card Decision, person Person, people []Person, authors []string) bool {
	signs, _, err := signatures(card, person, people, authors)
	return err == nil && len(signs) > 0
}

func passes(card Decision) []PassedOn {
	if card.PassedOn == nil {
		return nil
	}
	return *card.PassedOn
}

// holds says whether somebody passed the card on to this person.
func holds(card Decision, person Person) bool {
	return slices.ContainsFunc(passes(card), func(p PassedOn) bool { return p.ToId == person.Id })
}

// passedOn says whether somebody after this person has the card now and can
// still answer it.
func passedOn(card Decision, person Person, people []Person, authors []string) bool {
	all, at := passes(card), person.Id
	for range all {
		next := slices.IndexFunc(all, func(p PassedOn) bool { return p.ById == at })
		if next < 0 {
			return false
		}
		at = all[next].ToId
		i := slices.IndexFunc(people, func(p Person) bool { return p.Id == at })
		if i >= 0 && at != person.Id && maySign(card, people[i], people, authors) {
			return true
		}
	}
	return false
}

// CheckPassOn judges the command pass on and returns what is passed on after it.
// It gives nobody a right that they do not have.
func CheckPassOn(card Decision, person Person, toID string, people []Person, authors []string, now time.Time) ([]PassedOn, error) {
	if !isOpen(card) {
		return nil, refuse(ErrorCodeWrongStep, "This has been decided already.")
	}
	if _, _, err := signatures(card, person, people, authors); err != nil {
		return nil, err
	}
	if !maySign(card, person, people, authors) {
		return nil, refuse(ErrorCodeWrongStep, "You have signed this already.")
	}
	i := slices.IndexFunc(people, func(p Person) bool { return p.Id == toID })
	if i < 0 || toID == person.Id || !maySign(card, people[i], people, authors) {
		return nil, refuse(ErrorCodeInvalid, "Choose somebody who may decide this.")
	}
	// Who gets it has it, also after having passed it on.
	rest := slices.DeleteFunc(slices.Clone(passes(card)), func(p PassedOn) bool { return p.ById == person.Id || p.ById == toID })
	return append(rest, PassedOn{ById: person.Id, ToId: toID, At: now}), nil
}

// CheckRemind judges the command remind.
func CheckRemind(card Decision, person Person, at time.Time, people []Person, authors []string, now time.Time) error {
	if !isOpen(card) {
		return refuse(ErrorCodeWrongStep, "This has been decided already.")
	}
	if _, _, err := signatures(card, person, people, authors); err != nil {
		return err
	}
	if !at.After(now) || at.After(now.Add(31*24*time.Hour)) {
		return refuse(ErrorCodeInvalid, "A reminder comes within the next 31 days.")
	}
	return nil
}

func sameSet[T comparable](a, b []T) bool {
	inside := func(all []T) func(T) bool {
		return func(one T) bool { return !slices.Contains(all, one) }
	}
	return !slices.ContainsFunc(a, inside(b)) && !slices.ContainsFunc(b, inside(a))
}

// CheckChangeDocument judges the command change document. It returns the version
// that the change is saved as: a signed version is never changed.
func CheckChangeDocument(document Document, revision int) (version int, err error) {
	if revision != document.Revision {
		return 0, refuse(ErrorCodeConflict, "Somebody else saved this first.")
	}
	if CheckChange(document) != nil {
		return document.Version + 1, nil
	}
	return document.Version, nil
}

// ReadOld lists the stage runs that have not ended and that read another version
// of a changed document. Those that run finish, and their result is held as out
// of date. A merge that waits stops.
func ReadOld(runs []StageRun, changed DocumentRef) []StageRun {
	var found []StageRun
	for _, run := range runs {
		ended := run.State == StageRunStateDone || run.State == StageRunStateSkipped
		if !ended && slices.ContainsFunc(run.Reads, func(r DocumentRef) bool {
			return r.DocumentId == changed.DocumentId && r.Fingerprint != changed.Fingerprint
		}) {
			found = append(found, run)
		}
	}
	return found
}
