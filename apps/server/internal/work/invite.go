package work

import (
	"context"
	"net/mail"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const mostInvites = 50

// InvitePeople writes down whom somebody wants in the organisation. Who is only
// invited sees and decides nothing before they join.
func (s *Service) InvitePeople(ctx context.Context, person contracts.Person, body contracts.InvitePeople) ([]contracts.PersonShort, error) {
	if len(body.Invites) == 0 || len(body.Invites) > mostInvites {
		return nil, invalid("Invite between 1 and 50 people at once.")
	}
	var invited []contracts.PersonShort
	err := s.do(ctx, person, contracts.EventCommandCreate, func(st *step) error {
		invited = []contracts.PersonShort{}
		people, err := store.List[contracts.Person](st, store.Of{})
		if err != nil {
			return err
		}
		apps, err := store.List[contracts.App](st, store.Of{})
		if err != nil {
			return err
		}
		known := map[string]contracts.Person{}
		for _, p := range people {
			if p.Email != "" {
				known[strings.ToLower(p.Email)] = p
			}
		}
		appIDs := []string{}
		for _, app := range apps {
			if !app.Archived {
				appIDs = append(appIDs, app.Id)
			}
		}
		for _, one := range body.Invites {
			email := strings.ToLower(strings.TrimSpace(one.Email))
			name, ok := emailName(email)
			if !ok {
				return invalid(cut(email, 80) + " is not an email address.")
			}
			if !one.Role.Valid() {
				return invalid("Choose a role from the list.")
			}
			role := contracts.Role(one.Role)
			works := appIDs
			if one.AppIds != nil {
				for i, id := range *one.AppIds {
					if !slices.Contains(appIDs, id) || slices.Contains((*one.AppIds)[:i], id) {
						return invalid("Choose apps that are in use, each once.")
					}
				}
				if works = *one.AppIds; len(works) == 0 {
					return invalid("Choose at least one app.")
				}
			}
			p, there := known[email]
			again := there && wasCancelled(p)
			if again {
				p.Status, p.Roles, p.AppIds = contracts.PersonStatusInvited, []contracts.Role{role}, works
			}
			by := &contracts.InvitedBy{PersonId: person.Id, At: s.Now()}
			if there && (p.Status != contracts.PersonStatusInvited || len(p.Roles) != 1 || p.Roles[0] != role) {
				return refuse(contracts.ErrorCodeWrongStep, email+" is there already.")
			}
			if !there {
				p = contracts.Person{Name: name, Email: email, Roles: []contracts.Role{role},
					Status: contracts.PersonStatusInvited, AppIds: works}
			}
			// Who said no is asked again.
			if !there || again || p.Invitation != nil && p.Invitation.DeclinedAt != nil {
				p.Invitation = by
				if err := st.save(&p); err != nil {
					return err
				}
				known[email] = p
			}
			invited = append(invited, contracts.PersonShort{Id: p.Id, Name: p.Name, Roles: p.Roles, Status: contracts.PersonShortStatus(p.Status)})
		}
		return nil
	})
	return invited, err
}

// Invitations lists what waits for an answer of a person.
func (s *Service) Invitations(person contracts.Person) ([]contracts.Invitation, error) {
	list := []contracts.Invitation{}
	if person.Status != contracts.PersonStatusInvited || person.Invitation != nil && person.Invitation.DeclinedAt != nil {
		return list, nil
	}
	one := contracts.Invitation{Id: person.Id, Role: person.Roles[0], Apps: len(person.AppIds)}
	all, err := store.List[contracts.Organisation](s.Store, store.Of{})
	if err != nil {
		return nil, err
	}
	if len(all) > 0 {
		one.Organisation = all[0].Name
	}
	if person.Invitation != nil {
		one.At = &person.Invitation.At
		by, err := store.Get[contracts.Person](s.Store, person.Invitation.PersonId)
		if err != nil && !notFound(err) {
			return nil, err
		}
		if err == nil {
			one.InvitedBy = &by.Name
		}
	}
	return append(list, one), nil
}

// saidNo tells who invited somebody that they declined.
func saidNo(r store.Reader, personID string, since time.Time, inbox *contracts.Inbox) error {
	people, err := store.List[contracts.Person](r, store.Of{})
	if err != nil {
		return err
	}
	for _, p := range people {
		by := p.Invitation
		if by == nil || by.DeclinedAt == nil || by.PersonId != personID || by.DeclinedAt.Before(since) {
			continue
		}
		inbox.News = append(inbox.News, contracts.InboxNews{
			Kind: contracts.InboxNewsKindInviteDeclined, At: *by.DeclinedAt, By: optionalText(p.Email),
			Item: contracts.InboxItem{Kind: contracts.ObjectKindPerson, Id: p.Id, Title: "Invitation", OwnerId: &personID},
		})
	}
	return nil
}

// AnswerInvitation lets an invited person join, or say no.
func (s *Service) AnswerInvitation(ctx context.Context, person contracts.Person, id string, body contracts.InvitationAnswer) error {
	return s.do(ctx, person, contracts.EventCommandChange, func(st *step) error {
		p, err := store.Get[contracts.Person](st, person.Id)
		if err != nil {
			return err
		}
		if id != p.Id || p.Status != contracts.PersonStatusInvited || p.Invitation != nil && p.Invitation.DeclinedAt != nil {
			return store.ErrNotFound
		}
		now := s.Now()
		if body.Joins {
			p.Status, p.JoinedAt = contracts.PersonStatusActive, &now
			return st.save(&p)
		}
		if p.Invitation == nil {
			p.Invitation = &contracts.InvitedBy{At: now}
		}
		p.Invitation.DeclinedAt = &now
		return st.save(&p)
	})
}

// EmailOf brings an address into the form in which it is kept.
func EmailOf(text string) (string, bool) {
	email := strings.ToLower(strings.TrimSpace(text))
	_, ok := emailName(email)
	return email, ok
}

// emailName is what somebody is called until they join: what stands before the @.
func emailName(email string) (string, bool) {
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email || len(email) > 254 {
		return "", false
	}
	name, host, _ := strings.Cut(email, "@")
	return name, strings.Contains(host, ".")
}
