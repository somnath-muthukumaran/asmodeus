package work

import (
	"bytes"
	"context"
	"errors"
	"io/fs"
	"os"
	"os/user"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// SessionFile is the name of the file in the data folder that holds the session
// for the app on this computer.
const SessionFile = "session"

// touchEvery is how old the last use of a session may be before it is noted again.
const touchEvery = 10 * time.Minute

// signedInDays is how long a computer stays signed in when nobody chose it.
const signedInDays = 30

// SignedIn returns the person of a session. They are active, or invited and may
// only answer the invitation then.
func (s *Service) SignedIn(ctx context.Context, token string) (person contracts.Person, session store.Session, ok bool, err error) {
	if token == "" {
		return person, session, false, nil
	}
	session, found, err := s.Store.Session(Hash(token))
	if err != nil || !found {
		return person, session, false, err
	}
	days, err := SignedInDays(s.Store)
	if err != nil || signedOut(session, days, s.Now()) {
		return person, session, false, err
	}
	person, err = store.Get[contracts.Person](s.Store, session.PersonID)
	if notFound(err) {
		return person, session, false, nil
	}
	if err != nil || person.Status == contracts.PersonStatusDeactivated {
		return person, session, false, err
	}
	if s.Now().Sub(session.UsedAt) < touchEvery {
		return person, session, true, nil
	}
	err = s.Store.Step(ctx, func(tx store.Tx) error {
		// Read again, so that a session that has just ended does not come back.
		session, found, err = tx.Session(Hash(token))
		if err != nil || !found {
			return err
		}
		session.UsedAt = s.Now()
		return tx.KeepSession(session)
	})
	return person, session, found, err
}

func signedOut(session store.Session, days int, now time.Time) bool {
	return !session.Local && !now.Before(session.UsedAt.AddDate(0, 0, days))
}

// SignedInDays is how long a computer stays signed in after its last use.
func SignedInDays(r store.Reader) (int, error) {
	all, err := store.List[contracts.Organisation](r, store.Of{})
	if err != nil || len(all) == 0 || all[0].SignedInDays == nil {
		return signedInDays, err
	}
	return *all[0].SignedInDays, nil
}

// Computers lists where a person is signed in, the one that asks first.
func (s *Service) Computers(person contracts.Person, current string) (contracts.Computers, error) {
	list := contracts.Computers{Email: person.Email, Computers: []contracts.SignedInComputer{}}
	var err error
	if list.Days, err = SignedInDays(s.Store); err != nil {
		return list, err
	}
	sessions, err := s.Store.Sessions(person.Id)
	if err != nil {
		return list, err
	}
	jobs, err := working(s.Store, s.Now())
	if err != nil {
		return list, err
	}
	for _, one := range sessions {
		if signedOut(one, list.Days, s.Now()) {
			continue
		}
		list.Computers = append(list.Computers, contracts.SignedInComputer{
			Id: one.ID, Name: one.Computer, Current: one.ID == current, Local: one.Local,
			Works:      slices.ContainsFunc(jobs, func(w atWork) bool { return w.taker == person.Id && *w.job.Computer == one.Computer }),
			SignedInAt: one.SignedInAt, UsedAt: one.UsedAt,
		})
	}
	slices.SortStableFunc(list.Computers, func(a, b contracts.SignedInComputer) int {
		if a.Current != b.Current {
			if a.Current {
				return -1
			}
			return 1
		}
		return b.UsedAt.Compare(a.UsedAt)
	})
	return list, nil
}

// SignOut ends the session of one computer of a person.
func (s *Service) SignOut(ctx context.Context, person contracts.Person, id string) error {
	return s.endSessions(ctx, person, func(one store.Session) (bool, error) {
		if one.ID == id && one.Local {
			return false, refuse(contracts.ErrorCodeWrongStep, "The app works on this computer only. There is no sign-in to end.")
		}
		return one.ID == id, nil
	}, true)
}

// SignOutElsewhere ends all sessions of a person but the one that asks.
func (s *Service) SignOutElsewhere(ctx context.Context, person contracts.Person, current string) error {
	return s.endSessions(ctx, person, func(one store.Session) (bool, error) { return one.ID != current && !one.Local, nil }, false)
}

func (s *Service) endSessions(ctx context.Context, person contracts.Person, which func(store.Session) (bool, error), must bool) error {
	return s.Store.Step(ctx, func(tx store.Tx) error {
		sessions, err := tx.Sessions(person.Id)
		if err != nil {
			return err
		}
		ended := false
		for _, one := range sessions {
			ends, err := which(one)
			if err != nil {
				return err
			}
			if !ends {
				continue
			}
			if err := tx.EndSession(one.ID); err != nil {
				return err
			}
			ended = true
		}
		if must && !ended {
			return store.ErrNotFound
		}
		return nil
	})
}

// PersonAt finds the person with an email address who is active or invited.
func PersonAt(r store.Reader, email string) (person contracts.Person, found bool, err error) {
	people, err := store.List[contracts.Person](r, store.Of{})
	i := slices.IndexFunc(people, func(p contracts.Person) bool {
		return email != "" && strings.EqualFold(p.Email, email) && p.Status != contracts.PersonStatusDeactivated
	})
	if err != nil || i < 0 {
		return person, false, err
	}
	return people[i], true, nil
}

// KeepComputer makes a session for a person on a computer and removes those that are
// over. It returns the token, which is kept nowhere here.
func (s *Service) KeepComputer(tx store.Tx, person contracts.Person, computer string) (string, error) {
	days, err := SignedInDays(tx)
	if err != nil {
		return "", err
	}
	sessions, err := tx.Sessions(person.Id)
	if err != nil {
		return "", err
	}
	for _, one := range sessions {
		if signedOut(one, days, s.Now()) {
			if err := tx.EndSession(one.ID); err != nil {
				return "", err
			}
		}
	}
	token := NewToken()
	return token, tx.KeepSession(store.Session{ID: NewToken(), PersonID: person.Id, TokenHash: Hash(token),
		Computer: computer, SignedInAt: s.Now(), UsedAt: s.Now()})
}

// keepLocal makes the session of the app on this computer anew. The one before
// ends, and the day of the sign-in stays.
func (s *Service) keepLocal(tx store.Tx, token string, person contracts.Person) error {
	session := store.Session{ID: NewToken(), PersonID: person.Id, TokenHash: Hash(token), Computer: ThisComputer(),
		Local: true, SignedInAt: s.Now(), UsedAt: s.Now()}
	before, err := tx.Sessions(person.Id)
	if err != nil {
		return err
	}
	for _, one := range before {
		// The same secret may be there already, from a session that was no local one.
		if !one.Local && !bytes.Equal(one.TokenHash, session.TokenHash) {
			continue
		}
		session.SignedInAt = one.SignedInAt
		if err := tx.EndSession(one.ID); err != nil {
			return err
		}
	}
	return tx.KeepSession(session)
}

// ThisComputer is the name that the runner gives to it, too.
func ThisComputer() string {
	name, _ := os.Hostname()
	if name, _, _ = strings.Cut(name, "."); name == "" {
		return "this computer"
	}
	return name
}

// SetUp makes sure that the person of this computer exists and has a session.
// With a secret, which the app makes anew at every start, that is the only one,
// and no file holds it. Without one, the session file does.
func (s *Service) SetUp(ctx context.Context, folder, secret string) error {
	path := filepath.Join(folder, SessionFile)
	people, err := store.List[contracts.Person](s.Store, store.Of{})
	if err != nil {
		return err
	}
	i, err := s.whoseComputer(people)
	if err != nil {
		return err
	}
	kept, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if secret == "" && i >= 0 && len(kept) > 0 {
		session, found, err := s.Store.Session(Hash(strings.TrimSpace(string(kept))))
		if err != nil {
			return err
		}
		if found && session.PersonID == people[i].Id {
			return os.Chmod(path, 0o600)
		}
	}

	token := secret
	if token == "" {
		token = NewToken()
	}
	err = s.Store.Step(ctx, func(tx store.Tx) error {
		var person contracts.Person
		if i >= 0 {
			person = people[i]
		} else {
			person = contracts.Person{
				Name: computerUser(), Roles: []contracts.Role{contracts.RoleOwner},
				Status: contracts.PersonStatusActive, AppIds: []string{},
			}
			engine := contracts.Actor{Kind: contracts.ActorKindEngine}
			if err := tx.Save(store.Change{Object: &person, Actor: engine, Command: contracts.EventCommandCreate}); err != nil {
				return err
			}
		}
		return s.keepLocal(tx, token, person)
	})
	if err != nil {
		return err
	}
	// Removed first, so that the new file has the right rights from the start.
	if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if secret != "" {
		return nil
	}
	return os.WriteFile(path, []byte(token), 0o600)
}

// whoseComputer finds the person whose app runs beside this server. Roles change,
// so nobody becomes somebody else because of theirs. Before there was a session
// here, it is the Owner.
func (s *Service) whoseComputer(people []contracts.Person) (int, error) {
	if i := slices.IndexFunc(people, func(p contracts.Person) bool { return p.Id == s.here }); i >= 0 {
		return i, nil
	}
	for i, p := range people {
		sessions, err := s.Store.Sessions(p.Id)
		if err != nil || slices.ContainsFunc(sessions, func(one store.Session) bool { return one.Local }) {
			return i, err
		}
	}
	return slices.IndexFunc(people, isOwner), nil
}

// ThisIs says whose computer this is, for data that came from elsewhere.
func (s *Service) ThisIs(personID string) { s.here = personID }

// EndLocal ends the sessions that need no sign-in. On a team server there is none.
func (s *Service) EndLocal(ctx context.Context) error {
	people, err := store.List[contracts.Person](s.Store, store.Of{})
	if err != nil {
		return err
	}
	return s.Store.Step(ctx, func(tx store.Tx) error {
		for _, p := range people {
			sessions, err := tx.Sessions(p.Id)
			if err != nil {
				return err
			}
			for _, one := range sessions {
				if one.Local {
					if err := tx.EndSession(one.ID); err != nil {
						return err
					}
				}
			}
		}
		return nil
	})
}

func computerUser() string {
	if u, err := user.Current(); err == nil {
		if u.Name != "" {
			return u.Name
		}
		return u.Username
	}
	return "Owner"
}
