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

func TestMayDecide(t *testing.T) {
	person := func(id string, roles ...Role) Person {
		return Person{Id: id, Roles: roles, Status: PersonStatusActive}
	}
	owner := person("owner", RoleOwner)
	lead := person("lead", RoleDeveloper, RoleLead)
	designer := person("designer", RoleDesign)
	gone := Person{Id: "gone", Roles: []Role{RoleLead}, Status: PersonStatusDeactivated}
	invited := Person{Id: "new", Roles: []Role{RoleLead}, Status: PersonStatusInvited}
	team := []Person{owner, lead, designer, gone, invited}
	alone := []Person{owner, gone, invited}

	roles := []Role{RoleProduct, RoleLead}
	const own = "You changed this by hand, so someone else has to decide."

	for name, c := range map[string]struct {
		roles      []Role
		person     Person
		people     []Person
		authors    []string
		as         Role
		standingIn bool
		err        string
	}{
		"has a role":              {roles, lead, team, nil, RoleLead, false, ""},
		"author":                  {roles, lead, team, []string{"lead"}, "", false, own},
		"owner is an author":      {roles, owner, team, []string{"owner"}, "", false, own},
		"owner stands in":         {roles, owner, team, []string{"lead"}, RoleProduct, true, ""},
		"owner of an empty role":  {[]Role{RoleQa}, owner, team, nil, RoleQa, true, ""},
		"owner has the role":      {[]Role{RoleOwner, RoleAdmin}, owner, team, nil, RoleOwner, false, ""},
		"without the role":        {roles, designer, team, nil, "", false, "Only Product or Lead can decide this."},
		"names a role in capital": {[]Role{RoleQa}, designer, team, nil, "", false, "Only QA can decide this."},
		"no role is named":        {nil, designer, team, nil, "", false, "Only Owner can decide this."},
		"alone, own work":         {roles, owner, alone, []string{"owner"}, RoleProduct, true, ""},
		"deactivated":             {roles, gone, team, nil, "", false, "Only an active person can decide."},
		"invited":                 {roles, invited, alone, nil, "", false, "Only an active person can decide."},
	} {
		as, standingIn, err := MayDecide(c.roles, c.person, c.people, c.authors)
		if as != c.as || standingIn != c.standingIn || message(err) != c.err {
			t.Errorf("%s: %q, %t, %v", name, as, standingIn, err)
		}
	}
}

func TestStartingAnIdeaDoesNotMakeAnAuthor(t *testing.T) {
	starter := Person{Id: "ana", Roles: []Role{RoleProduct}, Status: PersonStatusActive}
	people := []Person{starter, {Id: "ben", Status: PersonStatusActive}}
	idea := Idea{Id: "i1", OwnerId: starter.Id}
	brief := Document{ItemKind: ItemKindIdea, ItemId: idea.Id}

	if _, _, err := MayDecide([]Role{RoleProduct}, starter, people, Authors([]Document{brief}, nil)); err != nil {
		t.Error(err)
	}
}
