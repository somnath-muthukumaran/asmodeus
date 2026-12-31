package store

import (
	"context"
	"sync"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// Held is a store in which writing can be stopped, so that there are never two
// copies in use.
type Held struct {
	Store
	mu  sync.RWMutex
	why func() error
}

// Hold makes a store that can be stopped.
func Hold(s Store) *Held { return &Held{Store: s} }

// Stop refuses to write from now on, with the error that why gives. It returns
// when the steps that had begun are over.
func (h *Held) Stop(why func() error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.why = why
}

// Go lets steps write again.
func (h *Held) Go() { h.Stop(nil) }

// Stopped is why nothing can be written now, or nil.
func (h *Held) Stopped() error {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.why == nil {
		return nil
	}
	return h.why()
}

// Clear removes nothing while the store is stopped. Who moves the data uses the
// store inside.
func (h *Held) Clear(ctx context.Context) error {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.why != nil {
		return h.why()
	}
	return h.Store.Clear(ctx)
}

// Step writes only who is signed in while the store is stopped. That belongs to
// this computer and is in no copy.
func (h *Held) Step(ctx context.Context, do func(Tx) error) error {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.why == nil {
		return h.Store.Step(ctx, do)
	}
	why := h.why()
	return h.Store.Step(ctx, func(tx Tx) error { return do(stoppedTx{tx, why}) })
}

type stoppedTx struct {
	Tx
	why error
}

func (t stoppedTx) Save(Change) error                            { return t.why }
func (t stoppedTx) NextNumber(string) (int, error)               { return 0, t.why }
func (t stoppedTx) KeepCommand(string, contracts.Received) error { return t.why }
func (t stoppedTx) Tell(string, string, string, time.Time) error { return t.why }
func (t stoppedTx) Untell(string, string, string) error          { return t.why }
func (t stoppedTx) SetJobToken(string, []byte) error             { return t.why }
func (t stoppedTx) KeepReport(string, int, []byte) error         { return t.why }
func (t stoppedTx) AddTimer(Timer) error                         { return t.why }
func (t stoppedTx) RemoveTimer(string, string) error             { return t.why }
