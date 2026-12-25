package contracts

import (
	"errors"
	"fmt"
	"slices"
	"strings"
)

// VoidedBy lists the decisions that no longer hold after a document or a screen
// changed: those that cover it with another fingerprint.
func VoidedBy(decisions []Decision, changed DocumentRef) []Decision {
	return voided(decisions, func(d Decision) bool {
		return slices.ContainsFunc(d.Versions, func(v DocumentRef) bool {
			return v.DocumentId == changed.DocumentId && v.Fingerprint != changed.Fingerprint
		})
	})
}

// VoidedByCommit is VoidedBy for the code of one repository.
func VoidedByCommit(decisions []Decision, changed RepositoryCommit) []Decision {
	return voided(decisions, func(d Decision) bool {
		return slices.ContainsFunc(d.Commits, func(c RepositoryCommit) bool {
			return c.RepositoryId == changed.RepositoryId && c.Commit != changed.Commit
		})
	})
}

func voided(decisions []Decision, outdated func(Decision) bool) []Decision {
	var found []Decision
	for _, d := range decisions {
		step := Step{Object: StateObjectDecision, From: string(d.State), To: string(DecisionStateVoid)}
		if outdated(d) && CheckStep(step) == nil {
			found = append(found, d)
		}
	}
	return found
}

// Authors lists the people who changed one of the documents or the code of one
// of the tickets by hand. Starting an idea or a ticket does not count.
func Authors(documents []Document, tickets []Ticket) []string {
	var authors []string
	add := func(id string) {
		if id != "" && !slices.Contains(authors, id) {
			authors = append(authors, id)
		}
	}
	for _, d := range documents {
		if d.AuthorId != nil {
			add(*d.AuthorId)
		}
	}
	for _, t := range tickets {
		for _, id := range t.CodeAuthorIds {
			add(id)
		}
	}
	return authors
}

// MayDecide says in which role a person may take a decision that is open to
// roles. When each role signs, pass the roles that have not signed yet. people
// are all people of the organisation. standingIn marks an Owner, or somebody
// working alone, who decides without holding the role.
func MayDecide(roles []Role, person Person, people []Person, authors []string) (as Role, standingIn bool, err error) {
	if person.Status != PersonStatusActive {
		return "", false, errors.New("Only an active person can decide.")
	}
	active := 0
	for _, p := range people {
		if p.Status == PersonStatusActive {
			active++
		}
	}
	alone := active == 1
	if !alone && slices.Contains(authors, person.Id) {
		return "", false, errors.New("You changed this by hand, so someone else has to decide.")
	}
	for _, role := range roles {
		if slices.Contains(person.Roles, role) {
			return role, false, nil
		}
	}
	if alone || slices.Contains(person.Roles, RoleOwner) {
		if len(roles) == 0 {
			return RoleOwner, true, nil
		}
		return roles[0], true, nil
	}
	if len(roles) == 0 {
		roles = []Role{RoleOwner}
	}
	names := make([]string, len(roles))
	for i, role := range roles {
		names[i] = roleName(role)
	}
	return "", false, fmt.Errorf("Only %s can decide this.", strings.Join(names, " or "))
}

// roleName is the word people see for a role.
func roleName(role Role) string {
	if role == RoleQa {
		return "QA"
	}
	return strings.ToUpper(string(role[:1])) + string(role[1:])
}
