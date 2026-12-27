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
// all. An Owner stands in for one role at a time. It returns none when the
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
		if may.StandingIn && !WorksAlone(people) {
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
	signs, _, err := signatures(card, person, people, authors)
	if err != nil || len(signs) == 0 {
		return false
	}
	if WorksAlone(people) || slices.ContainsFunc(signs, func(s Signature) bool { return slices.Contains(person.Roles, s.Role) }) {
		return true
	}
	return !slices.ContainsFunc(people, func(p Person) bool {
		return p.Status == PersonStatusActive && slices.ContainsFunc(card.MayDecide, func(r Role) bool { return slices.Contains(p.Roles, r) })
	})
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
