// Package transfer moves an organisation from one server to another: from the
// computer of a person to a new team server, and back. There are never two copies
// in use. The team server alone says if a move has succeeded, and until its
// answer is there, nothing can be changed on either side.
package transfer

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Kind is what a code of the server is for.
type Kind string

// A code lets an organisation move in, or an Owner sign in.
const (
	ForSetup Kind = "setup"
	ForOwner Kind = "owner"

	codeLives = 24 * time.Hour
	// triesAtMost is how many wrong tries end a code.
	triesAtMost = 5
)

// code is what the server keeps of one: only its hash.
type code struct {
	Hash  []byte    `json:"hash"`
	Made  time.Time `json:"made"`
	Wrong int       `json:"wrong"`
	// PersonID is the Owner whom it lets in.
	PersonID string `json:"personId,omitempty"`
	// Replaces lets an organisation move in where another one moved away.
	Replaces bool `json:"replaces,omitempty"`
}

var codes sync.Mutex

func codeFile(data string, kind Kind) string { return filepath.Join(data, string(kind)+"-code.json") }

// newCode makes a code and forgets the one before. It is shown once and kept
// nowhere.
func newCode(data string, kind Kind, made code, now time.Time) (string, error) {
	codes.Lock()
	defer codes.Unlock()
	letters := rand.Text() + rand.Text()
	parts := []string{}
	for i := 0; i+5 <= 50; i += 5 {
		parts = append(parts, letters[i:i+5])
	}
	text := strings.Join(parts, "-")
	made.Hash, made.Made = work.Hash(plain(text)), now.UTC()
	return text, write(codeFile(data, kind), made)
}

// plain is a code without what a person may add when they copy it.
func plain(text string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' {
			r -= 'a' - 'A'
		}
		if r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, text)
}

const codeText = "This code does not work: it is wrong, too old or used. A new one is made on the server itself."

// checkCode counts wrong tries. The answer never says what is wrong. With use,
// a right code is gone after it.
func checkCode(data string, kind Kind, said string, now time.Time, use bool) (code, error) {
	codes.Lock()
	defer codes.Unlock()
	no := &contracts.Refusal{Code: contracts.ErrorCodeCodeOver, Message: codeText}
	path := codeFile(data, kind)
	var kept code
	if err := read(path, &kept); errors.Is(err, fs.ErrNotExist) {
		return kept, no
	} else if err != nil {
		return kept, err
	}
	if kept.Wrong >= triesAtMost || now.Sub(kept.Made) >= codeLives || now.Before(kept.Made.Add(-time.Hour)) {
		return kept, no
	}
	if subtle.ConstantTimeCompare(kept.Hash, work.Hash(plain(said))) != 1 {
		kept.Wrong++
		if err := write(path, kept); err != nil {
			return kept, err
		}
		return kept, no
	}
	if use {
		return kept, dropCode(data, kind)
	}
	return kept, nil
}

func dropCode(data string, kind Kind) error { return gone(os.Remove(codeFile(data, kind))) }

// gone is no error when there was nothing.
func gone(err error) error {
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

func read(path string, into any) error {
	content, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(content, into)
}

// write replaces a file as a whole, so that a stop never leaves half of it.
func write(path string, value any) error {
	content, err := json.Marshal(value)
	if err != nil {
		return err
	}
	part, err := os.CreateTemp(filepath.Dir(path), ".part-")
	if err != nil {
		return err
	}
	_, err = part.Write(content)
	err = errors.Join(err, part.Sync(), part.Close())
	if err == nil {
		err = os.Rename(part.Name(), path)
	}
	if err != nil {
		return errors.Join(err, gone(os.Remove(part.Name())))
	}
	folder, err := os.Open(filepath.Dir(path))
	if err != nil {
		return err
	}
	return errors.Join(folder.Sync(), folder.Close())
}

// LetIn signs an Owner in with a code that was made on this server.
func (t *Transfer) LetIn(ctx context.Context, body contracts.SignInCode) (contracts.SignedIn, error) {
	var in contracts.SignedIn
	kept, err := checkCode(t.Data, ForOwner, body.Code, t.now(), true)
	if err != nil {
		return in, err
	}
	person, session, err := t.Work.LetIn(ctx, kept.PersonID, strings.TrimSpace(body.Computer), kept.Made)
	if err != nil {
		return in, err
	}
	return contracts.SignedIn{Email: person.Email, Session: &session, Joined: true}, nil
}

// SetupCode makes the code with which an organisation moves to this server. With
// replace, it may take the place of one that moved away.
func SetupCode(data string, s store.Store, replace bool, now time.Time) (string, error) {
	var p place
	if err := read(filepath.Join(data, placeName), &p); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	empty, err := s.Empty()
	switch {
	case err != nil:
		return "", err
	case p.Step == arriving:
		return "", errors.New("an organisation is moving in right now")
	case p.Step == left && !empty && !replace:
		return "", errors.New("the organisation that was here moved to one computer, and an old copy is still here. With --replace the next one takes its place, and the old copy is deleted")
	case p.Step != left && !empty:
		return "", errors.New("there is an organisation on this server already")
	}
	return newCode(data, ForSetup, code{Replaces: replace && p.Step == left}, now)
}

// OwnerCode makes the code with which an Owner signs in who has no other way.
func OwnerCode(data string, s store.Store, email string, now time.Time) (string, error) {
	person, found, err := work.PersonAt(s, strings.TrimSpace(email))
	if err != nil {
		return "", err
	}
	if !found || onlyOwner(s, person) != nil {
		return "", errors.New("there is no active Owner with this email address")
	}
	return newCode(data, ForOwner, code{PersonID: person.Id}, now)
}
