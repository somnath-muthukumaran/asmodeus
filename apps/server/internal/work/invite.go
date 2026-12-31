package work

import (
	"context"
	"net/mail"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const mostInvites = 50

// InvitePeople writes down whom somebody wants in the organisation. Who is only
// invited has no session, so they see and decide nothing. This server sends no
// email.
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
			known[strings.ToLower(p.Email)] = p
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
			p, there := known[email]
			if there && (p.Status != contracts.PersonStatusInvited || len(p.Roles) != 1 || p.Roles[0] != role) {
				return refuse(contracts.ErrorCodeWrongStep, email+" is there already.")
			}
			if !there {
				p = contracts.Person{Name: name, Email: email, Roles: []contracts.Role{role},
					Status: contracts.PersonStatusInvited, AppIds: appIDs}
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

// emailName is what somebody is called until they join: what stands before the @.
func emailName(email string) (string, bool) {
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email || len(email) > 254 {
		return "", false
	}
	name, host, _ := strings.Cut(email, "@")
	return name, strings.Contains(host, ".")
}
