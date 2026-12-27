package work

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"os/user"
	"path/filepath"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// SessionFile is the name of the file in the data folder that holds the session
// for the app on this computer.
const SessionFile = "session"

// SignedIn returns the active person of a session.
func (s *Service) SignedIn(token string) (contracts.Person, bool, error) {
	var none contracts.Person
	if token == "" {
		return none, false, nil
	}
	id, found, err := s.Store.SessionPerson(Hash(token))
	if err != nil || !found {
		return none, false, err
	}
	person, err := store.Get[contracts.Person](s.Store, id)
	if notFound(err) {
		return none, false, nil
	}
	return person, err == nil && person.Status == contracts.PersonStatusActive, err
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
	i := slices.IndexFunc(people, func(p contracts.Person) bool { return slices.Contains(p.Roles, contracts.RoleOwner) })
	kept, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if secret == "" && i >= 0 && len(kept) > 0 {
		id, found, err := s.Store.SessionPerson(Hash(strings.TrimSpace(string(kept))))
		if err != nil {
			return err
		}
		if found && id == people[i].Id {
			return os.Chmod(path, 0o600)
		}
	}

	token := secret
	if token == "" {
		token = newToken()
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
		return tx.SetSession(Hash(token), person.Id)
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

func computerUser() string {
	if u, err := user.Current(); err == nil {
		if u.Name != "" {
			return u.Name
		}
		return u.Username
	}
	return "Owner"
}
