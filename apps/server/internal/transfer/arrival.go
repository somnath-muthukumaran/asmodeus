package transfer

import (
	"bufio"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// TokenHeader holds the key of one move.
const TokenHeader = "Move-Token"

// Gate says which requests wait while an organisation moves in. The data is
// there already, but nobody may use it before the switch.
func (t *Transfer) Gate(r *http.Request) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.place.Step != arriving {
		return nil
	}
	path := r.URL.Path
	if path == "/arrival" || strings.HasPrefix(path, "/arrival/") {
		return nil
	}
	if r.Method == http.MethodGet && slices.Contains([]string{"/health", "/open", "/sign-in", "/sign-in/link", "/sign-in/back"}, path) {
		return nil
	}
	// The Owner who moves proves that they can sign in.
	if (path == "/sign-in" || path == "/sign-in/finish") && t.known(r.Header.Get(TokenHeader), arriving) == nil {
		return nil
	}
	return reads(arrivingText)()
}

// BeginArrival lets an organisation in, with the code of the server. Only one at
// a time can move in.
func (t *Transfer) BeginArrival(ctx context.Context, body contracts.ArrivalStart) (contracts.ArrivalStarted, error) {
	var started contracts.ArrivalStarted
	if !t.Team {
		return started, refuse(contracts.ErrorCodeCodeOver, codeText)
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	kept, err := checkCode(t.Data, ForSetup, body.Code, t.now(), false)
	if err != nil {
		return started, err
	}
	if t.place.Step == arriving {
		return started, wrongStep("Somebody is moving an organisation to this server right now.")
	}
	if empty, err := t.Store.Empty(); err != nil {
		return started, err
	} else if !empty && (!kept.Replaces || t.place.Step != left) {
		return started, wrongStep("There is an organisation on this server already.")
	}
	if started.Ways, err = t.Ways(); err != nil {
		return started, err
	}
	if len(started.Ways.Ways) == 0 {
		return started, wrongStep("Nobody can sign in to this server yet. Whoever set it up has to choose how, in its settings.")
	}
	started.Token = work.NewToken()
	if err := t.note(place{Step: arriving, Hash: work.Hash(started.Token), Paused: body.Paused}); err != nil {
		return started, err
	}
	t.filled, t.seen = false, t.now()
	t.Store.Stop(reads(arrivingText))
	// The old copy of an organisation that moved away.
	return started, t.Store.Store.Clear(ctx)
}

// Arrival says whether the switch was made.
func (t *Transfer) Arrival(token string) (contracts.ArrivalNow, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.hasArrived(token) {
		return contracts.ArrivalNow{Done: true}, nil
	}
	return contracts.ArrivalNow{}, t.known(token, arriving)
}

func (t *Transfer) hasArrived(token string) bool {
	hash := work.Hash(token)
	return token != "" && slices.ContainsFunc(t.place.Arrivals, func(one []byte) bool { return subtle.ConstantTimeCompare(one, hash) == 1 })
}

// long makes a request that may take a while end with the move.
func (t *Transfer) long(ctx context.Context, token, step string) (context.Context, context.CancelFunc, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if err := t.known(token, step); err != nil {
		return nil, nil, err
	}
	ctx, t.halt = context.WithCancel(ctx)
	return ctx, t.halt, nil
}

// BringFile keeps one attached file.
func (t *Transfer) BringFile(ctx context.Context, token, id, fingerprint string, content io.Reader) error {
	ctx, done, err := t.long(ctx, token, arriving)
	if err != nil {
		return err
	}
	defer done()
	t.busy.Lock()
	defer t.busy.Unlock()
	if ctx.Err() != nil {
		return over()
	}
	return t.Work.Files().Put(id, fingerprint, content)
}

// line is one line of a copy: an entry, or at the end the sums.
type line struct {
	store.Record
	Sums store.Sums `json:"sums,omitempty"`
}

var errCut = errors.New("the copy broke off")

// entries reads the lines of a copy. sums are those of its last line.
func entries(from io.Reader) (next func() (store.Record, bool, error), sums func() store.Sums) {
	decoder := json.NewDecoder(bufio.NewReaderSize(from, 1<<16))
	var last store.Sums
	return func() (store.Record, bool, error) {
		var one line
		if err := decoder.Decode(&one); err != nil {
			return store.Record{}, false, errors.Join(errCut, err)
		}
		if one.Sums != nil {
			last = one.Sums
			return store.Record{}, false, nil
		}
		return one.Record, true, nil
	}, func() store.Sums { return last }
}

// writeEntries writes everything, and the sums of it at the end.
func writeEntries(ctx context.Context, s store.Store, to io.Writer) (store.Sums, error) {
	out := bufio.NewWriterSize(to, 1<<16)
	encoder := json.NewEncoder(out)
	var summing store.Summing
	err := s.Copy(ctx, func(r store.Record) error {
		if err := summing.Add(r); err != nil {
			return err
		}
		return encoder.Encode(line{Record: r})
	})
	if err != nil {
		return nil, err
	}
	sums := summing.Sums()
	return sums, errors.Join(encoder.Encode(line{Sums: sums}), out.Flush())
}

// BringRecords fills the empty database and says what is in it then.
func (t *Transfer) BringRecords(ctx context.Context, token string, content io.Reader) (store.Sums, error) {
	ctx, done, err := t.long(ctx, token, arriving)
	if err != nil {
		return nil, err
	}
	defer done()
	t.busy.Lock()
	defer t.busy.Unlock()
	if ctx.Err() != nil {
		return nil, over()
	}
	next, _ := entries(content)
	if err := t.Store.Fill(ctx, next); err != nil {
		return nil, err
	}
	sums, err := store.SumsOf(ctx, t.Store)
	if err != nil {
		return nil, err
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if err := t.known(token, arriving); err != nil {
		return nil, err
	}
	t.filled = true
	return sums, nil
}

// FinishArrival opens this server. The person has signed in here, which proves
// that they can do it again. Asked twice, it says the same.
func (t *Transfer) FinishArrival(ctx context.Context, token string, person contracts.Person) (contracts.ArrivalNow, error) {
	var now contracts.ArrivalNow
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.hasArrived(token) {
		return contracts.ArrivalNow{Done: true}, nil
	}
	if err := t.known(token, arriving); err != nil {
		return now, err
	}
	if !t.filled {
		return now, wrongStep("Not everything has arrived yet.")
	}
	if err := onlyOwner(t.Store, person); err != nil {
		return now, err
	}
	needed, err := t.Work.FilesInUse()
	if err != nil {
		return now, err
	}
	for _, id := range needed {
		file, err := t.Work.Files().Read(id)
		if err != nil {
			return now, wrongStep("Not all attached files have arrived.")
		}
		_ = file.Close()
	}
	done := t.place
	done.Step, done.OwnerID, done.Hash = arrived, person.Id, nil
	done.Arrivals = append(slices.Clone(t.place.Arrivals), work.Hash(token))
	// From here on this server has the data.
	if err := t.note(done); err != nil {
		return now, err
	}
	t.Store.Go()
	err = errors.Join(dropCode(t.Data, ForSetup),
		t.Work.LivesOn(context.WithoutCancel(ctx), person.Id, contracts.OrganisationStorageTeamServer, done.Paused))
	return contracts.ArrivalNow{Done: true}, err
}

// BreakOffArrival empties this server again, unless the switch was made.
func (t *Transfer) BreakOffArrival(ctx context.Context, token string) (contracts.ArrivalNow, error) {
	now, err := t.Arrival(token)
	if err != nil || now.Done {
		return now, err
	}
	return now, t.empty(context.WithoutCancel(ctx))
}

func (t *Transfer) empty(ctx context.Context) error {
	t.mu.Lock()
	if t.place.Step != arriving {
		t.mu.Unlock()
		return nil
	}
	// No request of this move is answered any more.
	t.place.Hash, t.filled = nil, false
	if t.halt != nil {
		t.halt()
	}
	t.mu.Unlock()

	t.busy.Lock()
	defer t.busy.Unlock()
	if err := errors.Join(t.Store.Store.Clear(ctx), removeFiles(t.Work.Files())); err != nil {
		return err
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if err := t.forget(); err != nil {
		return err
	}
	t.Store.Go()
	return nil
}
