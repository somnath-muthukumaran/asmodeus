package transfer

import (
	"context"
	"io"
	"os"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// BeginDeparture stops all work here, so that the data can be copied to the
// computer of an Owner.
func (t *Transfer) BeginDeparture(ctx context.Context, person contracts.Person) (contracts.DepartureStarted, error) {
	var started contracts.DepartureStarted
	if err := onlyOwner(t.Store, person); err != nil {
		return started, err
	}
	if !t.Team {
		return started, wrongStep("The data is on this computer already.")
	}
	t.mu.Lock()
	if t.place.Step == leaving {
		same := t.place.OwnerID == person.Id
		t.mu.Unlock()
		if !same {
			return started, wrongStep("Somebody is moving the organisation right now.")
		}
		// An answer got lost, or this Owner begins again.
		if err := t.stay(context.WithoutCancel(ctx)); err != nil {
			return started, err
		}
		t.mu.Lock()
	}
	if err := t.Store.Stopped(); err != nil {
		t.mu.Unlock()
		return started, err
	}
	token := work.NewToken()
	// Said before the agents stop, so that nobody else begins meanwhile.
	paused, err := t.Work.AllPaused()
	if err == nil {
		err = t.note(place{Step: leaving, Hash: work.Hash(token), OwnerID: person.Id, Paused: !paused})
	}
	t.seen = t.now()
	t.mu.Unlock()
	if err != nil {
		return started, err
	}
	if err = t.pause(ctx, person, place{Paused: !paused}); err == nil {
		err = t.untilStopped(ctx)
	}
	if err == nil {
		t.Store.Stop(reads(leavingText))
		started.Files, err = t.Work.FilesInUse()
	}
	if err != nil {
		if again := t.stay(context.WithoutCancel(ctx)); again != nil {
			return started, again
		}
		return started, err
	}
	started.Token, started.PersonId, started.Paused = token, person.Id, !paused
	return started, nil
}

// Departure says whether the switch was made.
func (t *Transfer) Departure(token string) (contracts.ArrivalNow, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	err := t.known(token, leaving, left)
	return contracts.ArrivalNow{Done: t.place.Step == left}, err
}

// TakeRecords writes everything but the files.
func (t *Transfer) TakeRecords(ctx context.Context, token string, to io.Writer) error {
	ctx, done, err := t.long(ctx, token, leaving)
	if err != nil {
		return err
	}
	defer done()
	_, err = writeEntries(ctx, t.Store, to)
	return err
}

// TakeFile opens one attached file.
func (t *Transfer) TakeFile(token, id string) (file *os.File, fingerprint string, err error) {
	t.mu.Lock()
	err = t.known(token, leaving)
	t.mu.Unlock()
	if err != nil {
		return nil, "", err
	}
	if fingerprint, err = t.Work.Files().Fingerprint(id); err != nil {
		return nil, "", err
	}
	file, err = t.Work.Files().Read(id)
	return file, fingerprint, err
}

// FinishDeparture closes this server for changes. The other side has everything.
func (t *Transfer) FinishDeparture(token string) (contracts.ArrivalNow, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if err := t.known(token, leaving, left); err != nil {
		return contracts.ArrivalNow{}, err
	}
	if t.place.Step == left {
		return contracts.ArrivalNow{Done: true}, nil
	}
	if err := t.Store.Stopped(); err == nil {
		return contracts.ArrivalNow{}, wrongStep("The agents have not stopped yet.")
	}
	done := t.place
	done.Step = left
	if err := t.note(done); err != nil {
		return contracts.ArrivalNow{}, err
	}
	t.Store.Stop(reads(leftText))
	return contracts.ArrivalNow{Done: true}, nil
}

// BreakOffDeparture lets people go on here, unless the switch was made.
func (t *Transfer) BreakOffDeparture(ctx context.Context, token string) (contracts.ArrivalNow, error) {
	now, err := t.Departure(token)
	if err != nil || now.Done {
		return now, err
	}
	return now, t.stay(context.WithoutCancel(ctx))
}

func (t *Transfer) stay(ctx context.Context) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.place.Step != leaving {
		return nil
	}
	p := t.place
	if t.halt != nil {
		t.halt()
	}
	if err := t.forget(); err != nil {
		return err
	}
	t.Store.Go()
	return t.goOn(ctx, p)
}
