package contracts

import (
	"slices"
	"testing"
)

func ids(decisions []Decision) []string {
	var found []string
	for _, d := range decisions {
		found = append(found, d.Id)
	}
	return found
}

func TestVoidedBy(t *testing.T) {
	covering := func(id string, state DecisionState, documentID, fingerprint string) Decision {
		return Decision{Id: id, State: state, Versions: []DocumentRef{{DocumentId: documentID, Version: 1, Fingerprint: fingerprint}}}
	}
	decisions := []Decision{
		covering("waiting", DecisionStateWaiting, "brief", "a"),
		covering("one", DecisionStateSignedByOne, "brief", "a"),
		covering("done", DecisionStateDone, "brief", "a"),
		covering("taken back", DecisionStateTakenBack, "brief", "a"),
		covering("sent back", DecisionStateSentBack, "brief", "a"),
		covering("void", DecisionStateVoid, "brief", "a"),
		covering("current", DecisionStateDone, "brief", "b"),
		covering("other", DecisionStateDone, "split", "a"),
		covering("screen", DecisionStateDone, "screen-1", "a"),
	}
	for name, c := range map[string]struct {
		changed DocumentRef
		want    []string
	}{
		"document":  {DocumentRef{DocumentId: "brief", Version: 2, Fingerprint: "b"}, []string{"waiting", "one", "done", "taken back"}},
		"screen":    {DocumentRef{DocumentId: "screen-1", Version: 2, Fingerprint: "b"}, []string{"screen"}},
		"unchanged": {DocumentRef{DocumentId: "split", Version: 2, Fingerprint: "a"}, nil},
	} {
		if got := ids(VoidedBy(decisions, c.changed)); !slices.Equal(got, c.want) {
			t.Errorf("%s: %v, want %v", name, got, c.want)
		}
	}
}

func TestVoidedByCommit(t *testing.T) {
	covering := func(id string, commits ...RepositoryCommit) Decision {
		return Decision{Id: id, State: DecisionStateDone, Commits: commits}
	}
	decisions := []Decision{
		covering("both", RepositoryCommit{RepositoryId: "web", Commit: "1"}, RepositoryCommit{RepositoryId: "api", Commit: "1"}),
		covering("web", RepositoryCommit{RepositoryId: "web", Commit: "1"}),
		covering("new", RepositoryCommit{RepositoryId: "api", Commit: "2"}),
	}
	got := ids(VoidedByCommit(decisions, RepositoryCommit{RepositoryId: "api", Commit: "2"}))
	if want := []string{"both"}; !slices.Equal(got, want) {
		t.Errorf("%v, want %v", got, want)
	}
}

func TestAuthors(t *testing.T) {
	ana, ben, empty := "ana", "ben", ""
	got := Authors(
		[]Document{{AuthorId: &ana}, {}, {AuthorId: &empty}, {AuthorId: &ana}},
		[]Ticket{{OwnerId: "cleo", CodeAuthorIds: []string{ben, ana}}},
	)
	if want := []string{ana, ben}; !slices.Equal(got, want) {
		t.Errorf("%v, want %v", got, want)
	}
}

func active(id string, roles ...Role) Person {
	return Person{Id: id, Roles: roles, Status: PersonStatusActive}
}

func TestMayDecide(t *testing.T) {
	owner := active("owner", RoleOwner)
	second := active("second", RoleOwner)
	lead := active("lead", RoleDeveloper, RoleLead)
	designer := active("designer", RoleDesign)
	gone := Person{Id: "gone", Roles: []Role{RoleLead, RoleOwner}, Status: PersonStatusDeactivated}
	invited := Person{Id: "new", Roles: []Role{RoleLead}, Status: PersonStatusInvited}
	team := []Person{owner, lead, designer, gone, invited}
	owners := []Person{owner, second, designer}
	noLead := []Person{owner, designer, gone, invited}
	alone := []Person{owner, gone, invited}

	roles := []Role{RoleProduct, RoleLead}
	const own = "You changed this by hand, so someone else has to decide."

	for name, c := range map[string]struct {
		roles   []Role
		person  Person
		people  []Person
		authors []string
		want    May
		err     string
	}{
		"has a role":              {roles, lead, team, nil, May{As: RoleLead}, ""},
		"author":                  {roles, lead, team, []string{"lead"}, May{}, own},
		"owner stands in":         {roles, owner, team, []string{"lead"}, May{As: RoleProduct, StandingIn: true}, ""},
		"owner of an empty role":  {[]Role{RoleQa}, owner, team, nil, May{As: RoleQa, StandingIn: true}, ""},
		"owner has the role":      {[]Role{RoleOwner, RoleAdmin}, owner, team, nil, May{As: RoleOwner}, ""},
		"without the role":        {roles, designer, team, nil, May{}, "Only Product or Lead can decide this."},
		"names a role in capital": {[]Role{RoleQa}, designer, team, nil, May{}, "Only QA can decide this."},
		"no role is named":        {nil, designer, team, nil, May{}, "Only Owner can decide this."},
		"alone, own work":         {roles, owner, alone, []string{"owner"}, May{As: RoleProduct, StandingIn: true}, ""},
		"deactivated":             {roles, gone, team, nil, May{}, "Only an active person can decide."},
		"invited":                 {roles, invited, alone, nil, May{}, "Only an active person can decide."},

		"owner's own work, another person has the role": {roles, owner, team, []string{"owner"}, May{}, own},
		"owner's own work, another owner":               {roles, owner, owners, []string{"owner"}, May{}, own},
		"owner's own work, nobody else":                 {roles, owner, noLead, []string{"owner"}, May{As: RoleProduct, StandingIn: true, OwnWork: true}, ""},
		"owner's own work, the other is an author too":  {roles, owner, team, []string{"owner", "lead"}, May{As: RoleProduct, StandingIn: true, OwnWork: true}, ""},
		"both are authors, no owner":                    {roles, lead, team, []string{"owner", "lead"}, May{}, own},
	} {
		got, err := MayDecide(c.roles, c.person, c.people, c.authors)
		if got != c.want || message(err) != c.err {
			t.Errorf("%s: %+v, %v", name, got, err)
		}
	}
}

func TestVoidedBySendBack(t *testing.T) {
	gate := func(id string, kind DecisionKind, item string, documents ...string) Decision {
		d := Decision{Id: id, Kind: kind, ItemKind: ObjectKindIdea, ItemId: item, State: DecisionStateDone}
		for _, document := range documents {
			d.Versions = append(d.Versions, DocumentRef{DocumentId: document, Version: 1, Fingerprint: "a"})
		}
		return d
	}
	decisions := []Decision{
		gate("earlier what", DecisionKindWhat, "i1", "brief"),
		gate("look", DecisionKindLook, "i1", "map", "requirements"),
		gate("plan", DecisionKindPlanPrice, "i1", "split"),
		gate("other idea", DecisionKindWhat, "i2", "other"),
		gate("budget", DecisionKindBudget, "i1", "brief"),
	}
	card := gate("card", DecisionKindWhat, "i1", "brief", "requirements")
	if got, want := ids(VoidedBySendBack(append(decisions, card), card)), []string{"earlier what", "look"}; !slices.Equal(got, want) {
		t.Errorf("What: %v, want %v", got, want)
	}
	card = gate("card", DecisionKindLook, "i1", "map", "requirements")
	if got, want := ids(VoidedBySendBack(decisions, card)), []string{"look"}; !slices.Equal(got, want) {
		t.Errorf("Look leaves What: %v, want %v", got, want)
	}
	card = gate("card", DecisionKindBudget, "i1", "brief")
	if got := ids(VoidedBySendBack(decisions, card)); got != nil {
		t.Errorf("no gate: %v", got)
	}
}

func TestVoidedByCancel(t *testing.T) {
	handedIn := JobEndHandedIn
	cards, jobs := VoidedByCancel(
		[]Decision{{Id: "open", State: DecisionStateWaiting}, {Id: "one", State: DecisionStateSignedByOne}, {Id: "yes", State: DecisionStateDone}},
		[]Job{{Id: "runs"}, {Id: "ended", End: &handedIn}},
	)
	if got := ids(cards); !slices.Equal(got, []string{"open", "one"}) {
		t.Errorf("cards: %v", got)
	}
	if len(jobs) != 1 || jobs[0].Id != "runs" {
		t.Errorf("jobs: %v", jobs)
	}
}

func TestAVoidDecisionIsNoLongerValid(t *testing.T) {
	if got := machines[StateObjectDecision].States[string(DecisionStateVoid)].Name; got != "No longer valid" {
		t.Error(got)
	}
}

func TestStartingAnIdeaDoesNotMakeAnAuthor(t *testing.T) {
	starter := Person{Id: "ana", Roles: []Role{RoleProduct}, Status: PersonStatusActive}
	people := []Person{starter, {Id: "ben", Status: PersonStatusActive}}
	idea := Idea{Id: "i1", OwnerId: starter.Id}
	brief := Document{ItemKind: ItemKindIdea, ItemId: idea.Id}

	if _, err := MayDecide([]Role{RoleProduct}, starter, people, Authors([]Document{brief}, nil)); err != nil {
		t.Error(err)
	}
}
