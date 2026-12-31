package contracts

import (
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

// VoidedBySendBack lists the decisions that no longer hold after a card was sent
// back: the yes of its gate, and those of later gates that cover the same
// documents. Cards that are no gate void nothing.
func VoidedBySendBack(decisions []Decision, card Decision) []Decision {
	gate := gateOrder(card)
	if gate < 0 {
		return nil
	}
	return voided(decisions, func(d Decision) bool {
		if d.Id == card.Id || gateOrder(d) < gate {
			return false
		}
		if gateOrder(d) == gate && d.ItemKind == card.ItemKind && d.ItemId == card.ItemId {
			return true
		}
		return slices.ContainsFunc(d.Versions, func(v DocumentRef) bool {
			return slices.ContainsFunc(card.Versions, func(c DocumentRef) bool { return c.DocumentId == v.DocumentId })
		})
	})
}

// gateOrder is the place of a gate, or -1 for a card that is no gate.
func gateOrder(d Decision) int {
	order := []DecisionKind{DecisionKindWhat, DecisionKindLook, DecisionKindPlanPrice, DecisionKindAccept}
	return slices.Index(order, d.Kind)
}

// VoidedByCancel lists the cards that are still open and the jobs that have not
// ended. Pass those of the cancelled item and of everything below it.
func VoidedByCancel(decisions []Decision, jobs []Job) ([]Decision, []Job) {
	open := voided(decisions, isOpen)
	var running []Job
	for _, job := range jobs {
		if job.End == nil {
			running = append(running, job)
		}
	}
	return open, running
}

func isOpen(d Decision) bool {
	return d.State == DecisionStateWaiting || d.State == DecisionStateSignedByOne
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

// May says how a person may take a decision.
type May struct {
	As Role
	// StandingIn marks an Owner, or somebody working alone, who decides without
	// holding the role.
	StandingIn bool
	// For is the person who is away and for whom they decide.
	For string
	// OwnWork marks an Owner who decides about their own work, because nobody
	// else may. It needs a reason.
	OwnWork bool
}

// OwnWorkText is what the record says about a decision with OwnWork.
const OwnWorkText = "Own work, nobody else could decide"

// MayDecide says in which role a person may take a decision that is open to any
// one of the roles. people are all people of the organisation. A stand-in counts
// for as long as it stands there, so whoever reads the people leaves out those
// that have ended.
func MayDecide(roles []Role, person Person, people []Person, authors []string) (May, error) {
	if person.Status != PersonStatusActive {
		return May{}, refuse(ErrorCodeNotAllowed, "Only an active person can decide.")
	}
	alone := WorksAlone(people)
	own := !alone && slices.Contains(authors, person.Id)
	owner := slices.Contains(person.Roles, RoleOwner)
	if own && (!owner || somebodyElseMay(roles, person, people, authors)) {
		return May{}, refuse(ErrorCodeNotAllowed, "You changed this by hand, so someone else has to decide.")
	}
	for _, role := range roles {
		if slices.Contains(person.Roles, role) {
			return May{As: role, OwnWork: own}, nil
		}
	}
	first := RoleOwner
	if len(roles) > 0 {
		first = roles[0]
	}
	away := []Person{}
	if !own {
		away = awayFor(person, people, authors)
	}
	for _, role := range roles {
		for _, p := range away {
			if slices.Contains(p.Roles, role) {
				return May{As: role, For: p.Id}, nil
			}
		}
	}
	if alone || owner {
		return May{As: first, StandingIn: true, OwnWork: own}, nil
	}
	for _, p := range away {
		if slices.Contains(p.Roles, RoleOwner) {
			return May{As: first, StandingIn: true, For: p.Id}, nil
		}
	}
	if len(roles) == 0 {
		roles = []Role{RoleOwner}
	}
	names := make([]string, len(roles))
	for i, role := range roles {
		names[i] = roleName(role)
	}
	return May{}, refuse(ErrorCodeNotAllowed, "Only %s can decide this.", strings.Join(names, " or "))
}

// awayFor lists for whom a person stands in. Nobody gets a right that the person
// who is away would not have: not about their own work, and not from somebody
// for whom they stand in themselves.
func awayFor(person Person, people []Person, authors []string) []Person {
	var away []Person
	for _, p := range people {
		if p.StandIn != nil && p.StandIn.PersonId == person.Id && p.Id != person.Id && p.Status == PersonStatusActive && !slices.Contains(authors, p.Id) {
			away = append(away, p)
		}
	}
	return away
}

// WorksAlone says that nobody else has joined, or that nobody else is left.
func WorksAlone(people []Person) bool {
	active := 0
	for _, p := range people {
		if p.Status == PersonStatusActive {
			active++
		}
	}
	return active == 1
}

// somebodyElseMay says whether an active person who is not an author has one of
// the roles or is an Owner.
func somebodyElseMay(roles []Role, person Person, people []Person, authors []string) bool {
	return slices.ContainsFunc(people, func(p Person) bool {
		return p.Id != person.Id && p.Status == PersonStatusActive && !slices.Contains(authors, p.Id) &&
			slices.ContainsFunc(p.Roles, func(r Role) bool { return r == RoleOwner || slices.Contains(roles, r) })
	})
}

// roleName is the word people see for a role.
func roleName(role Role) string {
	if role == RoleQa {
		return "QA"
	}
	return strings.ToUpper(string(role[:1])) + string(role[1:])
}
