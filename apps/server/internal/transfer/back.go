package transfer

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/files"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// FingerprintHeader says what a file has to hold.
const FingerprintHeader = "Content-Fingerprint"

const (
	// comingName is the folder in which a copy from a team server waits, and
	// ready the note in it that it is whole and in use from the next start on.
	comingName = "coming-back"
	ready      = "ready"
	// runnerName is where the runner keeps the saved work of the agents.
	runnerName = "runner"
	earlierIs  = "earlier-"
)

func readJSON(body io.ReadCloser, into any) error {
	defer func() { _ = body.Close() }()
	if err := json.NewDecoder(io.LimitReader(body, 1<<20)).Decode(into); err != nil {
		return errAway{err}
	}
	return nil
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}

// earlier are the folders with data that a newer copy replaced.
func earlier(folder string) []string {
	found, _ := filepath.Glob(filepath.Join(folder, earlierIs+"*"))
	return found
}

func names(paths []string) []string {
	all := []string{}
	for _, one := range paths {
		all = append(all, filepath.Base(one))
	}
	return all
}

func removeAll(paths []string) (err error) {
	for _, one := range paths {
		err = errors.Join(err, os.RemoveAll(one))
	}
	return err
}

func dataFiles() []string {
	return []string{store.FileName, store.FileName + "-wal", store.FileName + "-shm", "files", runnerName}
}

// CameBackFrom says who moved the data back, and whether that paused the agents.
type CameBackFrom struct {
	OwnerID string
	Paused  bool
}

// coming is the note beside a copy that came back.
type coming struct {
	place
	// Runner is the folder of the runner for the team server.
	Runner string `json:"runner"`
}

// ComeBack puts a copy that came back from a team server in the place of the old
// data. It runs before the database is opened, and can be repeated after a stop.
// It returns nothing when nothing came back.
func ComeBack(data string) (*CameBackFrom, error) {
	folder := filepath.Join(data, comingName)
	var c coming
	if err := read(filepath.Join(folder, placeName), &c); err != nil {
		return nil, gone(err)
	}
	if c.Step != ready {
		// The team server has not said yet that it gave the data away.
		return nil, nil
	}
	if err := gone(os.Remove(filepath.Join(data, placeName))); err != nil {
		return nil, err
	}
	aside := filepath.Join(data, earlierIs+c.At.Format("2006-01-02-150405"))
	for _, name := range dataFiles() {
		from, to := filepath.Join(folder, name), filepath.Join(data, name)
		if name == runnerName {
			from = c.Runner
		}
		if !exists(from) {
			continue
		}
		if name == store.FileName {
			// A side file of the old database would spoil the new one.
			for _, side := range []string{"-wal", "-shm"} {
				if err := putAside(filepath.Join(data, name+side), aside); err != nil {
					return nil, err
				}
			}
		}
		if err := putAside(to, aside); err != nil {
			return nil, err
		}
		if err := os.Rename(from, to); err != nil {
			return nil, err
		}
	}
	return &CameBackFrom{OwnerID: c.OwnerID, Paused: c.Paused}, nil
}

func putAside(path, folder string) error {
	if !exists(path) {
		return nil
	}
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return err
	}
	return os.Rename(path, filepath.Join(folder, filepath.Base(path)))
}

// CameBack ends what ComeBack began, once everything is written down.
func CameBack(data string) error { return os.RemoveAll(filepath.Join(data, comingName)) }

// TakeRunner brings the saved work of the agents along when the data moved from
// this computer to the team server at the address.
func TakeRunner(home, own, address string) error {
	var p place
	if err := read(filepath.Join(home, placeName), &p); err != nil {
		return gone(err)
	}
	from, to := filepath.Join(home, runnerName), filepath.Join(own, runnerName)
	if p.Step != moved || p.Address != address || !exists(from) || exists(to) {
		return nil
	}
	if err := os.MkdirAll(own, 0o700); err != nil {
		return err
	}
	return os.Rename(from, to)
}

// Back moves the data from a team server to this computer. It runs beside the
// gateway, because no server works on the data here meanwhile.
type Back struct {
	// Home is where the data goes, and Own the folder for this team server.
	Home, Own string
	Address   string
	// Session is the one of the person on the team server.
	Session func() string

	mu   sync.Mutex
	step contracts.MoveStep
	halt context.CancelFunc
	// problem is why it broke off, or what it waits for.
	problem string
}

func (b *Back) folder() string { return filepath.Join(b.Home, comingName) }
func (b *Back) note() string   { return filepath.Join(b.folder(), placeName) }

func (b *Back) other(token string) other { return other{b.Address, token, b.Session()} }

// Resume finds out what a stop interrupted.
func (b *Back) Resume(ctx context.Context) {
	var c coming
	if err := read(b.note(), &c); err != nil {
		// A copy that was not whole is worth nothing.
		if exists(b.folder()) {
			_ = os.RemoveAll(b.folder())
		}
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if c.Step == ready {
		b.step = contracts.MoveStepMoved
		return
	}
	b.step = contracts.MoveStepFinishing
	go b.askUntilKnown(ctx, c)
}

// Now says how far it is.
func (b *Back) Now() contracts.Move {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.show()
}

func (b *Back) show() contracts.Move {
	now := contracts.Move{Step: b.step, Back: b.step != "" && b.step != contracts.MoveStepNone, Address: given(b.Address), Problem: given(b.problem)}
	if now.Step == "" {
		now.Step = contracts.MoveStepNone
	}
	var p place
	if read(filepath.Join(b.Home, placeName), &p) == nil && p.Step == moved {
		now.OldData = oldData(b.Home)
	}
	return now
}

// Begin asks the team server to stop, and copies in the background. Why it did
// not work is told with how far it is.
func (b *Back) Begin(ctx context.Context) (contracts.Move, error) {
	b.mu.Lock()
	if b.Home == "" {
		defer b.mu.Unlock()
		return b.show(), wrongStep("This computer has no place for the data.")
	}
	if b.step != "" && b.step != contracts.MoveStepNone {
		defer b.mu.Unlock()
		return b.show(), wrongStep("The organisation is moving already.")
	}
	var background context.Context
	background, b.halt = context.WithCancel(context.WithoutCancel(ctx))
	b.step, b.problem = contracts.MoveStepStopping, ""
	b.mu.Unlock()
	refused := make(chan struct{})
	go b.carry(background, refused)
	// What the team server refuses at once is in the answer already.
	select {
	case <-refused:
	case <-time.After(time.Second):
	}
	return b.Now(), nil
}

func (b *Back) carry(ctx context.Context, refused chan<- struct{}) {
	var started contracts.DepartureStarted
	err := b.other("").askLong(ctx, "POST", "/departure", nil, &started)
	if err != nil {
		b.mu.Lock()
		b.undo(other{}, err)
		b.mu.Unlock()
		close(refused)
		return
	}
	from := b.other(started.Token)
	b.mu.Lock()
	b.step = contracts.MoveStepCopying
	b.mu.Unlock()
	err = b.copyFrom(ctx, from, started)
	c := coming{place{Step: finishing, Address: b.Address, Token: started.Token, OwnerID: started.PersonId, Paused: started.Paused, At: time.Now().UTC()},
		filepath.Join(b.Own, runnerName)}
	b.mu.Lock()
	if err == nil {
		err = ctx.Err()
	}
	if err == nil {
		// From here on only the team server knows who has the data.
		err = write(b.note(), c)
	}
	if err != nil {
		b.undo(from, err)
		b.mu.Unlock()
		return
	}
	b.step = contracts.MoveStepFinishing
	b.mu.Unlock()
	b.askUntilKnown(context.WithoutCancel(ctx), c)
}

// undo leaves the team server in use. The lock is held.
func (b *Back) undo(from other, err error) {
	if from.token != "" {
		go func() { _, _ = from.departure(context.Background(), "DELETE") }()
	}
	_ = os.RemoveAll(b.folder())
	b.step = contracts.MoveStepNone
	if err != nil && !errors.Is(err, context.Canceled) {
		log.Printf("the move back broke off: %v", err)
		b.problem = sentence(err) + " Nothing was moved. The team server works as before."
	}
}

func (b *Back) copyFrom(ctx context.Context, from other, started contracts.DepartureStarted) (err error) {
	if err := os.RemoveAll(b.folder()); err != nil {
		return err
	}
	if err := os.MkdirAll(b.folder(), 0o700); err != nil {
		return err
	}
	folder, err := files.Open(filepath.Join(b.folder(), "files"))
	if err != nil {
		return err
	}
	for _, id := range started.Files {
		response, err := from.open(ctx, "GET", "/departure/files/"+id, nil, nil)
		if err != nil {
			return err
		}
		err = errors.Join(folder.Put(id, response.Header.Get(FingerprintHeader), response.Body), response.Body.Close())
		if err != nil {
			return err
		}
	}
	database, err := store.Open(b.folder())
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, database.Close()) }()
	response, err := from.open(ctx, "GET", "/departure/records", nil, nil)
	if err != nil {
		return err
	}
	next, sent := entries(response.Body)
	if err := errors.Join(database.Fill(ctx, next), response.Body.Close()); errors.Is(err, errCut) {
		return errAway{err}
	} else if err != nil {
		return err
	}
	got, err := store.SumsOf(ctx, database)
	if err != nil {
		return err
	}
	if !got.Equal(sent()) {
		return wrongStep("What arrived on this computer is not the same as on the team server.")
	}
	return nil
}

// settle asks the team server to give the data away. Asked again, it says the
// same, so no answer that got lost can lead to two copies in use.
func (b *Back) settle(ctx context.Context, c coming) {
	var now contracts.ArrivalNow
	err := b.other(c.Token).ask(ctx, "POST", "/departure/finish", nil, &now)
	b.mu.Lock()
	defer b.mu.Unlock()
	switch {
	case err == nil && now.Done:
		c.Step, c.Token = ready, ""
		if err := write(b.note(), c); err != nil {
			log.Printf("the end of a move could not be written down: %v", err)
			return
		}
		b.step, b.problem = contracts.MoveStepMoved, ""
	case isOver(err):
		b.undo(other{}, wrongStep("The team server gave up before the switch."))
	case isAway(err):
		b.problem = "The team server has not answered yet, so nobody knows if the switch happened. This computer keeps asking."
	default:
		// Such as a sign-in that is over. It gives up by itself after a while, and says so then.
		b.problem = "The team server does not give the data away: " + sentence(err)
	}
}

func (b *Back) askUntilKnown(ctx context.Context, c coming) {
	for ctx.Err() == nil {
		b.settle(ctx, c)
		if b.Now().Step != contracts.MoveStepFinishing {
			return
		}
		select {
		case <-ctx.Done():
		case <-time.After(askIn):
		}
	}
}

// BreakOff leaves the team server in use, as long as the switch was not asked for.
func (b *Back) BreakOff() (contracts.Move, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch b.step {
	case contracts.MoveStepStopping, contracts.MoveStepCopying:
		b.halt()
		return b.show(), nil
	case contracts.MoveStepFinishing:
		return b.show(), wrongStep("The team server was asked to give the data away. Wait for its answer.")
	}
	return b.show(), wrongStep("Nothing is being moved.")
}

// DeleteOldData removes what stayed here when the data moved to a team server.
func (b *Back) DeleteOldData() (contracts.Move, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	var p place
	if err := read(filepath.Join(b.Home, placeName), &p); errors.Is(err, fs.ErrNotExist) || err == nil && p.Step != moved {
		return b.show(), wrongStep("There is no old data on this computer.")
	} else if err != nil {
		return b.show(), err
	}
	paths := earlier(b.Home)
	for _, name := range dataFiles() {
		if name != runnerName {
			paths = append(paths, filepath.Join(b.Home, name))
		}
	}
	// The note goes last, so that a stop in between can be repeated.
	if err := removeAll(append(paths, filepath.Join(b.Home, placeName))); err != nil {
		return b.show(), err
	}
	return b.show(), nil
}
