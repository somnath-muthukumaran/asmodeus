package transfer

import (
	"context"
	"crypto/subtle"
	"errors"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/files"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Where a move stands. It is written down before anything happens, so that a
// stop at any point leaves one side in use.
const (
	// On a team server.
	arriving = "arriving" // cleared at the next start
	arrived  = "arrived"  // in use
	leaving  = "leaving"  // forgotten at the next start
	left     = "left"     // can only be read
	// On the computer of a person.
	copying   = "copying"   // forgotten at the next start
	finishing = "finishing" // only the team server knows, so it is asked
	moved     = "moved"     // can only be read
)

// place is that note.
type place struct {
	Step string `json:"step"`
	// Address is the one of the team server.
	Address string `json:"address,omitempty"`
	// Token is kept only by who asks, Hash only by who answers.
	Token string `json:"token,omitempty"`
	Hash  []byte `json:"hash,omitempty"`
	// OwnerID is who moves it, and Paused that their move paused the agents.
	OwnerID string    `json:"ownerId,omitempty"`
	Paused  bool      `json:"paused,omitempty"`
	At      time.Time `json:"at"`
	// Arrivals are the hashes of all moves that ended here. Who asks late still
	// hears that the data went over, whatever happened to it since.
	Arrivals [][]byte `json:"arrivals,omitempty"`
}

const placeName = "move.json"

const (
	// lease is how long a side waits for a sign of the other before it gives up.
	lease = 15 * time.Minute
	// stopWithin is how long agents may take to stop.
	stopWithin = 3 * time.Minute
)

// Options are what a server gives.
type Options struct {
	Data    string
	Store   *store.Held
	Work    *work.Service
	Address string
	// Team says that this is a team server.
	Team bool
	// Ways says how people sign in here.
	Ways func() (contracts.SignInWays, error)
	// Moved hears that the data is on a team server now, with the session of the
	// Owner there.
	Moved func(address, session string)
	// Begin makes this computer ready for a new start, after everything was deleted.
	Begin func(context.Context) error
}

// Transfer is the part of a server that moves its data.
type Transfer struct {
	Options
	now func() time.Time
	// life ends with the server, and with it what goes on in the background.
	life context.Context
	// wait is between two looks at the agents, beat between two signs that this
	// side is still there, and again between two questions about the switch.
	wait, beat, again time.Duration

	// acting is held by one who moves on, also while the other side is asked. mu
	// guards only what is noted here, because every request looks at it.
	acting sync.Mutex
	mu     sync.Mutex
	place  place
	seen   time.Time
	// filled says that all entries have arrived.
	filled bool
	// halt ends what goes on in the background or in a long request.
	halt context.CancelFunc
	// busy is held while the database is filled or emptied.
	busy sync.Mutex
	move move
}

func (t *Transfer) path() string { return filepath.Join(t.Data, placeName) }

func (t *Transfer) note(p place) error {
	p.At = t.now().UTC()
	if p.Arrivals == nil {
		p.Arrivals = t.place.Arrivals
	}
	if err := write(t.path(), p); err != nil {
		return err
	}
	t.place = p
	return nil
}

func (t *Transfer) forget() error {
	if len(t.place.Arrivals) > 0 {
		return t.note(place{})
	}
	if err := gone(os.Remove(t.path())); err != nil {
		return err
	}
	t.place = place{}
	return nil
}

func refuse(code contracts.ErrorCode, message string) error {
	return &contracts.Refusal{Code: code, Message: message}
}

func wrongStep(message string) error { return refuse(contracts.ErrorCodeWrongStep, message) }

func reads(message string) func() error {
	return func() error { return refuse(contracts.ErrorCodeMoved, message) }
}

const (
	arrivingText = "An organisation is moving in here right now. Try again in a few minutes."
	leavingText  = "The organisation is moving to one computer right now. Nothing can be changed until that is over."
	leftText     = "The organisation moved to one computer. What is here can only be read."
)

func copyingText(address string) string {
	return "The organisation is moving to " + address + ". Nothing can be changed here until that is over."
}

func movedText(address string) string {
	return "The organisation moved to " + address + ". What is on this computer can only be read."
}

// New finds out where the last move stood. It comes before anything reads the
// database.
func New(ctx context.Context, o Options) (*Transfer, error) {
	t := &Transfer{Options: o, now: time.Now, life: ctx, wait: 250 * time.Millisecond, beat: beat, again: askIn}
	if err := read(t.path(), &t.place); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	switch t.place.Step {
	case arriving:
		// It broke off here.
		if err := errors.Join(t.Store.Store.Clear(ctx), removeFiles(t.Work.Files())); err != nil {
			return nil, err
		}
		return t, t.forget()
	case left:
		t.Store.Stop(reads(leftText))
	case moved:
		t.Store.Stop(reads(movedText(t.place.Address)))
		t.move.step = contracts.MoveStepMoved
	case finishing:
		t.Store.Stop(reads(copyingText(t.place.Address)))
		t.move.step = contracts.MoveStepFinishing
	}
	return t, nil
}

// Idle is one for a server that never moves, such as in a test.
func Idle(service *work.Service) *Transfer {
	held, ok := service.Store.(*store.Held)
	if !ok {
		held = store.Hold(service.Store)
	}
	return &Transfer{Options: Options{Store: held, Work: service}, now: time.Now, life: context.Background(), wait: time.Millisecond, beat: beat, again: askIn}
}

// Start goes on with what a stop interrupted, once the server works.
func (t *Transfer) Start(ctx context.Context) error {
	t.mu.Lock()
	p := t.place
	t.mu.Unlock()
	switch p.Step {
	case arrived:
		// The switch was written down, and the rest may be missing.
		if err := dropCode(t.Data, ForSetup); err != nil {
			return err
		}
		if o, _, err := t.Work.Organisation(); err != nil {
			return err
		} else if o.Storage == contracts.OrganisationStorageLocal {
			if err := t.Work.LivesOn(ctx, p.OwnerID, contracts.OrganisationStorageTeamServer, p.Paused); err != nil {
				return err
			}
		}
	case leaving, copying:
		if p.Step == copying {
			go func() { _, _ = t.other(p.Address, p.Token, "").arrival(context.WithoutCancel(ctx), "DELETE") }()
		}
		if err := t.goOn(ctx, p); err != nil {
			return err
		}
		t.mu.Lock()
		defer t.mu.Unlock()
		return t.forget()
	case finishing:
		go t.askUntilKnown(ctx)
	}
	if t.Team {
		go t.watchLease(ctx)
	}
	return nil
}

// pause lets no agent begin, unless somebody paused them already.
func (t *Transfer) pause(ctx context.Context, person contracts.Person, p place) error {
	if !p.Paused {
		return nil
	}
	_, err := t.Work.PauseAll(ctx, person, contracts.PauseAllCommand{CommandId: newID()})
	return err
}

// untilStopped waits until no agent works.
func (t *Transfer) untilStopped(ctx context.Context) error {
	until := t.now().Add(stopWithin)
	for {
		count, err := t.Work.AtWork()
		if err != nil || count == 0 {
			return err
		}
		if t.now().After(until) {
			return wrongStep("Agents still work. Wait until they are done, or stop them in Running. Then try again.")
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(t.wait):
		}
	}
}

// goOn lets the agents work again when a move had paused them.
func (t *Transfer) goOn(ctx context.Context, p place) error {
	if !p.Paused {
		return nil
	}
	person, err := store.Get[contracts.Person](t.Store, p.OwnerID)
	if err != nil {
		return err
	}
	_, err = t.Work.ContinueAll(ctx, person, contracts.PauseAllCommand{CommandId: newID()})
	return err
}

func onlyOwner(r store.Reader, person contracts.Person) error {
	now, err := store.Get[contracts.Person](r, person.Id)
	if err != nil {
		return err
	}
	if now.Status == contracts.PersonStatusActive {
		for _, role := range now.Roles {
			if role == contracts.RoleOwner {
				return nil
			}
		}
	}
	return refuse(contracts.ErrorCodeNotAllowed, "Only an Owner can move the organisation.")
}

func over() error {
	return refuse(contracts.ErrorCodeMoveOver, "This move is over. The other side does not know it any more.")
}

// known says whether a token belongs to the move that goes on, and notes that
// the other side is still there. The lock is held.
func (t *Transfer) known(token string, steps ...string) error {
	if token == "" || subtle.ConstantTimeCompare(t.place.Hash, work.Hash(token)) != 1 {
		return over()
	}
	for _, step := range steps {
		if t.place.Step == step {
			t.seen = t.now()
			return nil
		}
	}
	return over()
}

// watchLease ends a move of which nothing was heard for long.
func (t *Transfer) watchLease(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Minute):
		}
		if err := t.endOld(ctx); err != nil {
			log.Printf("a move that broke off could not be cleared: %v", err)
		}
	}
}

func (t *Transfer) endOld(ctx context.Context) error {
	t.mu.Lock()
	old := t.now().Sub(t.seen) > lease
	step := t.place.Step
	t.mu.Unlock()
	switch {
	case old && step == arriving:
		return t.empty(ctx)
	case old && step == leaving:
		return t.stay(ctx)
	}
	return nil
}

// DeleteOrganisation removes everything. On the computer of a person a new start
// follows. A team server waits for a new code.
func (t *Transfer) DeleteOrganisation(ctx context.Context, person contracts.Person, name string) error {
	if err := t.Store.Stopped(); err != nil {
		return err
	}
	if err := t.Work.Delete(ctx, person, name); err != nil {
		return err
	}
	t.mu.Lock()
	err := t.forget()
	t.mu.Unlock()
	if err != nil || t.Team || t.Begin == nil {
		return err
	}
	return t.Begin(ctx)
}

func removeFiles(folder *files.Folder) error {
	return folder.Sweep(func(string) bool { return false })
}

// OnlyOwner refuses everybody else.
func (t *Transfer) OnlyOwner(person contracts.Person) error { return onlyOwner(t.Store, person) }
