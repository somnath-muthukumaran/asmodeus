package contracts

import (
	"errors"
	"slices"
	"testing"
	"time"
)

func code(err error) ErrorCode {
	var refusal *Refusal
	if errors.As(err, &refusal) {
		return refusal.Code
	}
	return ""
}

func TestCheckRepeat(t *testing.T) {
	first := Received{ActorId: "ana", Command: CommandNamePause, Content: "a", Answer: CommandAnswer{Id: "t1", Effect: EffectDone}}
	answer, err := CheckRepeat(first, "ana", CommandNamePause, "a")
	if err != nil || answer.Id != "t1" || answer.Effect != EffectDone {
		t.Errorf("the same again: %+v, %v", answer, err)
	}
	for name, c := range map[string]struct {
		actor   string
		command CommandName
		content string
	}{
		"another person":  {"ben", CommandNamePause, "a"},
		"another command": {"ana", CommandNameCancel, "a"},
		"other content":   {"ana", CommandNamePause, "b"},
	} {
		if answer, err := CheckRepeat(first, c.actor, c.command, c.content); code(err) != ErrorCodeInvalid || answer.Id != "" {
			t.Errorf("%s: %+v, %v", name, answer, err)
		}
	}
}

func idea(state IdeaState) Work     { return Work{Kind: ItemKindIdea, State: string(state)} }
func ticket(state TicketState) Work { return Work{Kind: ItemKindTicket, State: string(state)} }
func task(state TaskState) Work     { return Work{Kind: ItemKindTask, State: string(state)} }

func (w Work) with(change func(*Work)) Work {
	change(&w)
	return w
}

func paused(w *Work)     { w.Paused = true }
func merging(w *Work)    { w.Merging = true }
func merged(w *Work)     { w.Merged = true }
func takingBack(w *Work) { w.TakingBack = true }

type judged struct {
	work   Work
	effect Effect
	err    string
}

func checkWork(t *testing.T, check func(Work) (Effect, error), cases map[string]judged) {
	t.Helper()
	for name, c := range cases {
		effect, err := check(c.work)
		if effect != c.effect || message(err) != c.err {
			t.Errorf("%s: %q, %v", name, effect, err)
		}
		if err != nil && code(err) == "" {
			t.Errorf("%s: no code", name)
		}
	}
}

func TestCheckStart(t *testing.T) {
	part := func(until IdeaUntil) Work {
		return idea(IdeaStateDone).with(func(w *Work) { w.Until = until })
	}
	whole := func(w Work) (Effect, error) { return CheckStart(w, "") }
	checkWork(t, whole, map[string]judged{
		"draft":              {idea(IdeaStateDraft), EffectDone, ""},
		"new":                {idea(IdeaStateNew), EffectDone, ""},
		"declined":           {idea(IdeaStateDeclined), EffectDone, ""},
		"cancelled":          {idea(IdeaStateCancelled), EffectDone, ""},
		"twice":              {idea(IdeaStateDiscovery), EffectNothing, ""},
		"done":               {idea(IdeaStateDone), "", "This idea is done. A new ticket opens it again."},
		"part of the way":    {part(IdeaUntilWhat), EffectDone, ""},
		"archived":           {idea(IdeaStateArchived), "", "This idea is “Archived” and cannot be started."},
		"ticket":             {ticket(TicketStateReadyForPlan), EffectDone, ""},
		"ticket, cancelled":  {ticket(TicketStateCancelled), EffectDone, ""},
		"ticket, twice":      {ticket(TicketStateDevPlan), EffectNothing, ""},
		"ticket for screens": {ticket(TicketStateWaitingForScreens), "", "This ticket is “Waiting for screens” and cannot be started."},
		"ticket, finished":   {ticket(TicketStateReadyToRelease), "", "This ticket is “Ready to release” and cannot be started."},
		"task":               {task(TaskStateNotStarted), "", "A task starts with its ticket."},
	})
	look := func(w Work) (Effect, error) { return CheckStart(w, IdeaUntilLook) }
	checkWork(t, look, map[string]judged{
		"draft":           {idea(IdeaStateDraft), EffectDone, ""},
		"further":         {part(IdeaUntilWhat), EffectDone, ""},
		"not further":     {part(IdeaUntilLook), "", "This idea has already come this far."},
		"already further": {part(IdeaUntilPlanPrice), "", "This idea has already come this far."},
		"already running": {idea(IdeaStateDiscovery), "", "This idea has already started."},
		"twice":           {idea(IdeaStateDiscovery).with(func(w *Work) { w.Until = IdeaUntilLook }), EffectNothing, ""},
		"ticket":          {ticket(TicketStateReadyForPlan), "", "Only an idea can go a part of the way."},
	})
}

func TestCheckCancel(t *testing.T) {
	const started = "The merge has started. When it has ended, the ticket can be taken back."
	checkWork(t, CheckCancel, map[string]judged{
		"idea":                    {idea(IdeaStateScreens), EffectDone, ""},
		"idea in build":           {idea(IdeaStateInBuild), EffectDone, ""},
		"idea, twice":             {idea(IdeaStateCancelled), EffectNothing, ""},
		"idea during a merge":     {idea(IdeaStateInBuild).with(merging), "", started},
		"idea that is done":       {idea(IdeaStateDone), "", "An idea cannot go from “Done” to “Cancelled”. Allowed: In build, Screen map, Screens, Split into tickets, Archived."},
		"ticket":                  {ticket(TicketStateInTest), EffectDone, ""},
		"ticket, twice":           {ticket(TicketStateCancelled), EffectNothing, ""},
		"ticket during a merge":   {ticket(TicketStateInTest).with(merging), "", started},
		"ticket in main":          {ticket(TicketStateReadyToRelease).with(merged), "", "This is in main. The ticket can be taken back."},
		"ticket on its branch":    {ticket(TicketStateReadyToRelease), EffectDone, ""},
		"released":                {ticket(TicketStateReleased), "", "Nothing follows “Released”."},
		"task":                    {task(TaskStateWorking), EffectDone, ""},
		"task, twice":             {task(TaskStateStopped), EffectNothing, ""},
		"task that is done":       {task(TaskStateDone), "", "A task cannot go from “Done” to “Stopped”. Allowed: Working."},
		"cancelled, still paused": {ticket(TicketStateCancelled).with(paused), EffectNothing, ""},
	})
}

func TestCheckPauseAndContinue(t *testing.T) {
	checkWork(t, CheckPause, map[string]judged{
		"idea":           {idea(IdeaStateDiscovery), EffectDone, ""},
		"ticket":         {ticket(TicketStateInDev), EffectDone, ""},
		"task":           {task(TaskStateWorking), EffectDone, ""},
		"twice":          {ticket(TicketStateInDev).with(paused), EffectNothing, ""},
		"during a merge": {ticket(TicketStateInTest).with(merging), EffectLater, ""},
		"not started":    {idea(IdeaStateDraft), "", "This idea is “Draft” and cannot be paused."},
		"ended":          {ticket(TicketStateReleased), "", "This ticket is “Released” and cannot be paused."},
		"stopped":        {task(TaskStateStopped), "", "This task is “Stopped” and cannot be paused."},
	})
	checkWork(t, CheckContinue, map[string]judged{
		"idea":           {idea(IdeaStateDiscovery).with(paused), EffectDone, ""},
		"ticket":         {ticket(TicketStateInDev).with(paused), EffectDone, ""},
		"stopped task":   {task(TaskStateStopped), EffectDone, ""},
		"twice":          {ticket(TicketStateInDev), EffectNothing, ""},
		"during a merge": {ticket(TicketStateInTest).with(paused).with(merging), EffectLater, ""},
		"ended":          {ticket(TicketStateCancelled), "", "This ticket is “Cancelled” and cannot be continued."},
	})
}

func TestCheckTakeBackTicket(t *testing.T) {
	checkWork(t, CheckTakeBackTicket, map[string]judged{
		"in main":     {ticket(TicketStateReadyToRelease).with(merged), EffectDone, ""},
		"twice":       {ticket(TicketStateInTest).with(merged).with(takingBack), EffectNothing, ""},
		"not in main": {ticket(TicketStateReadyToRelease), "", "This ticket is not in main."},
		"released":    {ticket(TicketStateReleased).with(merged), "", "This ticket is “Released” and cannot be taken back."},
	})
}

func TestCheckTakeBackDecision(t *testing.T) {
	at := time.Date(2026, 3, 9, 12, 0, 0, 0, time.UTC)
	card := func(state DecisionState, people ...string) Decision {
		d := Decision{State: state}
		for _, id := range people {
			d.Signatures = append(d.Signatures, Signature{PersonId: id, At: at})
		}
		return d
	}
	for name, c := range map[string]struct {
		card   Decision
		after  time.Duration
		effect Effect
		code   ErrorCode
	}{
		"in time":            {card(DecisionStateDone, "ben", "ana"), 9 * time.Second, EffectDone, ""},
		"sent back":          {card(DecisionStateSentBack, "ana"), 0, EffectDone, ""},
		"twice":              {card(DecisionStateTakenBack, "ana"), time.Hour, EffectNothing, ""},
		"too late":           {card(DecisionStateDone, "ana"), 10 * time.Second, "", ErrorCodeWrongStep},
		"somebody else's":    {card(DecisionStateDone, "ana", "ben"), 0, "", ErrorCodeNotAllowed},
		"not decided":        {card(DecisionStateWaiting), 0, "", ErrorCodeWrongStep},
		"one is missing":     {card(DecisionStateSignedByOne, "ana"), 0, "", ErrorCodeWrongStep},
		"no longer valid":    {card(DecisionStateVoid, "ana"), 0, "", ErrorCodeWrongStep},
		"void before anyone": {card(DecisionStateVoid), 0, "", ErrorCodeWrongStep},
	} {
		effect, err := CheckTakeBackDecision(c.card, "ana", at.Add(c.after))
		if effect != c.effect || code(err) != c.code {
			t.Errorf("%s: %q, %v", name, effect, err)
		}
	}
}

func TestCheckDecide(t *testing.T) {
	owner, product, lead := active("owner", RoleOwner), active("product", RoleProduct), active("lead", RoleLead)
	both, designer := active("both", RoleLead, RoleProduct), active("designer", RoleDesign)
	team := []Person{owner, product, lead, both, designer}
	roles := []Role{RoleProduct, RoleLead}
	seen := Seen{
		Versions: []DocumentRef{{DocumentId: "split", Version: 2, Fingerprint: "b"}, {DocumentId: "map", Version: 1, Fingerprint: "a"}},
		Commits:  []RepositoryCommit{{RepositoryId: "web", Commit: "1"}},
	}
	card := func(state DecisionState, rule DecisionRule, signed ...Signature) Decision {
		return Decision{State: state, Rule: rule, MayDecide: roles, Versions: seen.Versions, Commits: seen.Commits, Signatures: signed}
	}
	const one, each = DecisionRuleOneIsEnough, DecisionRuleEachRoleSigns
	const open, half = DecisionStateWaiting, DecisionStateSignedByOne
	old := Seen{Versions: []DocumentRef{{DocumentId: "split", Version: 1, Fingerprint: "a"}, seen.Versions[1]}, Commits: seen.Commits}
	otherOrder := Seen{Versions: []DocumentRef{seen.Versions[1], seen.Versions[0]}, Commits: seen.Commits}
	otherCommit := Seen{Versions: seen.Versions, Commits: []RepositoryCommit{{RepositoryId: "web", Commit: "2"}}}
	byProduct := Signature{PersonId: "product", Role: RoleProduct}

	for name, c := range map[string]struct {
		card     Decision
		seen     Seen
		note     string
		person   Person
		people   []Person
		authors  []string
		effect   Effect
		as       []Role
		complete bool
		code     ErrorCode
	}{
		"one is enough":         {card(open, one), seen, "", lead, team, nil, EffectDone, []Role{RoleLead}, true, ""},
		"other order":           {card(open, one), otherOrder, "", lead, team, nil, EffectDone, []Role{RoleLead}, true, ""},
		"first of two":          {card(open, each), seen, "", product, team, nil, EffectDone, []Role{RoleProduct}, false, ""},
		"second of two":         {card(half, each, byProduct), seen, "", lead, team, nil, EffectDone, []Role{RoleLead}, true, ""},
		"holds both roles":      {card(open, each), seen, "", both, team, nil, EffectDone, roles, true, ""},
		"alone":                 {card(open, each), seen, "", owner, []Person{owner}, []string{"owner"}, EffectDone, roles, true, ""},
		"owner stands in once":  {card(open, each), seen, "", owner, team, nil, EffectDone, []Role{RoleProduct}, false, ""},
		"signed already":        {card(half, each, byProduct), seen, "", product, team, nil, EffectNothing, nil, false, ""},
		"somebody was faster":   {card(DecisionStateDone, one, byProduct), seen, "", lead, team, nil, EffectNothing, nil, false, ""},
		"sent back already":     {card(DecisionStateSentBack, each, byProduct), old, "", lead, team, nil, EffectNothing, nil, false, ""},
		"without the role":      {card(open, one), seen, "", designer, team, nil, "", nil, false, ErrorCodeNotAllowed},
		"not told who decided":  {card(DecisionStateDone, one, byProduct), seen, "", designer, team, nil, "", nil, false, ErrorCodeNotAllowed},
		"author":                {card(open, one), seen, "", lead, team, []string{"lead"}, "", nil, false, ErrorCodeNotAllowed},
		"old version":           {card(open, one), old, "", lead, team, nil, "", nil, false, ErrorCodeOutOfDate},
		"old commit":            {card(open, one), otherCommit, "", lead, team, nil, "", nil, false, ErrorCodeOutOfDate},
		"nothing seen":          {card(open, one), Seen{}, "", lead, team, nil, "", nil, false, ErrorCodeOutOfDate},
		"no longer valid":       {card(DecisionStateVoid, one), seen, "", lead, team, nil, "", nil, false, ErrorCodeOutOfDate},
		"taken back":            {card(DecisionStateTakenBack, one, byProduct), seen, "", lead, team, nil, "", nil, false, ErrorCodeWrongStep},
		"own work, no reason":   {card(open, one), seen, " ", owner, []Person{owner, designer}, []string{"owner"}, "", nil, false, ErrorCodeInvalid},
		"own work, with reason": {card(open, one), seen, "Checked twice", owner, []Person{owner, designer}, []string{"owner"}, EffectDone, []Role{RoleProduct}, true, ""},
		"own work, only the role nobody else has": {
			card(open, each), seen, "Checked twice", owner, []Person{owner, lead}, []string{"owner"}, EffectDone, []Role{RoleProduct}, false, "",
		},
	} {
		got, err := CheckDecide(c.card, c.seen, c.note, c.person, c.people, c.authors)
		var as []Role
		for _, s := range got.Signatures {
			as = append(as, s.Role)
			if s.PersonId != c.person.Id {
				t.Errorf("%s: signed by %s", name, s.PersonId)
			}
			if own := s.OwnWork != nil; own != (c.note != "") || own && *s.Note != c.note {
				t.Errorf("%s: own work %t, note %v", name, own, s.Note)
			}
		}
		if got.Effect != c.effect || !slices.Equal(as, c.as) || got.Complete != c.complete || code(err) != c.code {
			t.Errorf("%s: %+v, %v", name, got, err)
		}
	}
}

func TestCheckChangeDocument(t *testing.T) {
	document := func(state DocumentState) Document { return Document{Revision: 4, Version: 2, State: state} }
	for name, c := range map[string]struct {
		document Document
		revision int
		version  int
		code     ErrorCode
	}{
		"being written":        {document(DocumentStateWriting), 4, 2, ""},
		"signed":               {document(DocumentStateSigned), 4, 3, ""},
		"somebody else saved":  {document(DocumentStateWriting), 3, 0, ErrorCodeConflict},
		"from the future":      {document(DocumentStateWriting), 5, 0, ErrorCodeConflict},
		"signed, not the last": {document(DocumentStateSigned), 3, 0, ErrorCodeConflict},
	} {
		version, err := CheckChangeDocument(c.document, c.revision)
		if version != c.version || code(err) != c.code {
			t.Errorf("%s: %d, %v", name, version, err)
		}
	}
}

func TestReadOld(t *testing.T) {
	run := func(id string, stage StageKey, state StageRunState, fingerprint string) StageRun {
		return StageRun{Id: id, Stage: stage, State: state, Reads: []DocumentRef{{DocumentId: "split", Version: 1, Fingerprint: fingerprint}}}
	}
	runs := []StageRun{
		run("build", StageKeyBuild, running, "a"),
		run("merge", StageKeyRelease, waiting, "a"),
		run("ended", StageKeyBuild, StageRunStateDone, "a"),
		run("off", StageKeyReview, StageRunStateSkipped, "a"),
		run("new", StageKeyBuild, running, "b"),
		{Id: "other", State: running},
	}
	var got []string
	for _, r := range ReadOld(runs, DocumentRef{DocumentId: "split", Version: 2, Fingerprint: "b"}) {
		got = append(got, r.Id)
	}
	if want := []string{"build", "merge"}; !slices.Equal(got, want) {
		t.Errorf("%v, want %v", got, want)
	}
}

func TestCheckDeclineAndReopen(t *testing.T) {
	checkWork(t, CheckDecline, map[string]judged{
		"new":       {idea(IdeaStateNew), EffectDone, ""},
		"twice":     {idea(IdeaStateDeclined), EffectNothing, ""},
		"draft":     {idea(IdeaStateDraft), "", "This idea is “Draft” and cannot be declined."},
		"discovery": {idea(IdeaStateDiscovery), "", "This idea is “Discovery” and cannot be declined."},
	})
	checkWork(t, CheckReopen, map[string]judged{
		"declined":  {idea(IdeaStateDeclined), EffectDone, ""},
		"twice":     {idea(IdeaStateNew), EffectNothing, ""},
		"cancelled": {idea(IdeaStateCancelled), EffectDone, ""},
		"running":   {idea(IdeaStateScreens), "", "This idea is “Screens” and cannot be opened again."},
	})
	away := func(w Work) (Effect, error) { return CheckArchive(w, true) }
	checkWork(t, away, map[string]judged{
		"running":   {idea(IdeaStateScreens), EffectDone, ""},
		"done":      {idea(IdeaStateDone), EffectDone, ""},
		"twice":     {idea(IdeaStateArchived), EffectNothing, ""},
		"new":       {idea(IdeaStateNew), "", "This idea is “New” and cannot be archived."},
		"cancelled": {idea(IdeaStateCancelled), "", "This idea is “Cancelled” and cannot be archived."},
	})
	back := func(w Work) (Effect, error) { return CheckArchive(w, false) }
	checkWork(t, back, map[string]judged{
		"archived": {idea(IdeaStateArchived), EffectDone, ""},
		"twice":    {idea(IdeaStateScreens), EffectNothing, ""},
	})
	wants := func(w Work) (Effect, error) { return CheckWant(w, false, true) }
	checkWork(t, wants, map[string]judged{
		"wanted":       {idea(IdeaStateNew), EffectDone, ""},
		"being shaped": {idea(IdeaStateDiscovery), "", "Only a new idea can be wanted too."},
		"not going on": {idea(IdeaStateDeclined), "", "Only a new idea can be wanted too."},
	})
	if effect, err := CheckWant(idea(IdeaStateNew), true, true); err != nil || effect != EffectNothing {
		t.Errorf("wanted twice: %v, %v", effect, err)
	}
}

func TestCheckStartNow(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	later, over := now.Add(time.Second), now
	card := func(state DecisionState, effective *time.Time) Decision {
		return Decision{State: state, EffectiveAt: effective, Signatures: []Signature{{PersonId: "ann", At: now}}}
	}
	for name, c := range map[string]struct {
		card   Decision
		person string
		effect Effect
		code   ErrorCode
	}{
		"counts down":       {card(DecisionStateDone, &later), "ann", EffectDone, ""},
		"sent back":         {card(DecisionStateSentBack, &later), "ann", EffectDone, ""},
		"took effect":       {card(DecisionStateDone, &over), "ann", EffectNothing, ""},
		"somebody else":     {card(DecisionStateDone, &later), "bo", "", ErrorCodeNotAllowed},
		"not decided":       {card(DecisionStateWaiting, nil), "ann", "", ErrorCodeWrongStep},
		"half of the roles": {card(DecisionStateSignedByOne, nil), "ann", "", ErrorCodeWrongStep},
		"no longer valid":   {card(DecisionStateVoid, &later), "ann", "", ErrorCodeWrongStep},
	} {
		effect, err := CheckStartNow(c.card, c.person, now)
		var refusal *Refusal
		if effect != c.effect || (c.code != "") != errors.As(err, &refusal) || refusal != nil && refusal.Code != c.code {
			t.Errorf("%s: %q, %v", name, effect, err)
		}
	}
	if _, err := CheckTakeBackDecision(card(DecisionStateDone, &over), "ann", now); err == nil {
		t.Error("a decision that took effect was taken back")
	}
	if effect, err := CheckTakeBackDecision(card(DecisionStateDone, &later), "ann", now); err != nil || effect != EffectDone {
		t.Errorf("take back: %q, %v", effect, err)
	}
}

func TestCheckBring(t *testing.T) {
	idea := func(state IdeaState) Work { return Work{Kind: ItemKindIdea, State: string(state)} }
	for _, state := range []IdeaState{IdeaStateDraft, IdeaStateNew, IdeaStateDiscovery, IdeaStateSplit} {
		if effect, err := CheckBring(idea(state), false); err != nil || effect != EffectDone {
			t.Errorf("%s: %s %v", state, effect, err)
		}
	}
	for _, state := range []IdeaState{IdeaStateDone, IdeaStateDeclined, IdeaStateCancelled, IdeaStateArchived} {
		if _, err := CheckBring(idea(state), false); err == nil {
			t.Errorf("%s takes a document", state)
		}
	}
	if _, err := CheckBring(idea(IdeaStateDiscovery), true); message(err) != "This document is written already. Change it, or send it back." {
		t.Error(err)
	}
}

func TestCheckSendIdea(t *testing.T) {
	if effect, err := CheckSendIdea(Work{Kind: ItemKindIdea, State: string(IdeaStateDraft)}); err != nil || effect != EffectDone {
		t.Error(effect, err)
	}
	if _, err := CheckSendIdea(Work{Kind: ItemKindIdea, State: string(IdeaStateNew)}); message(err) != "This idea is “New” and cannot be sent again." {
		t.Error(err)
	}
}
