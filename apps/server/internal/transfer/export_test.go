package transfer

import (
	"context"
	"time"
)

// Quick makes a test wait less, and gives it the clock.
func (t *Transfer) Quick(now func() time.Time) {
	t.now, t.wait, t.beat, t.again = now, 5*time.Millisecond, 20*time.Millisecond, 20*time.Millisecond
}

// EndOld is what happens every minute.
func (t *Transfer) EndOld(ctx context.Context) error { return t.endOld(ctx) }
