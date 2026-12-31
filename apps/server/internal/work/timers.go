package work

import (
	"context"
	"errors"
	"log"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	dueAtOnce  = 100
	retryAfter = time.Second
)

// Due carries out the timers that are due, the earliest first. Each one has its
// own step, which also removes it, so that it takes effect once.
func (s *Service) Due(ctx context.Context) error {
	for {
		timers, err := s.Store.DueTimers(s.Now(), dueAtOnce)
		if err != nil || len(timers) == 0 {
			return err
		}
		var failed []error
		for _, timer := range timers {
			if err := s.fire(ctx, timer); err != nil {
				failed = append(failed, err)
			}
		}
		if len(failed) > 0 {
			return errors.Join(failed...)
		}
	}
}

func (s *Service) fire(ctx context.Context, timer store.Timer) error {
	return s.Store.Step(ctx, func(tx store.Tx) error {
		// Somebody may have taken it away in the meantime.
		if waits, err := tx.HasTimer(timer.Kind, timer.ID); err != nil || !waits {
			return err
		}
		if err := tx.RemoveTimer(timer.Kind, timer.ID); err != nil {
			return err
		}
		id, personID, _ := strings.Cut(timer.ID, "/")
		card, err := store.Get[contracts.Decision](tx, id)
		if err != nil {
			return err
		}
		st := &step{Tx: tx, Service: s, actor: engineActor, command: contracts.EventCommandNextStep}
		switch timer.Kind {
		case timerEffect:
			return st.apply(card)
		case timerReminder:
			if !isOpen(card) || card.RemindedAt != nil {
				return nil
			}
			now := s.Now().UTC()
			card.RemindedAt = &now
			return st.save(&card)
		case timerRemindMe:
			if !isOpen(card) || card.Reminders == nil {
				return nil
			}
			reminders := slices.Clone(*card.Reminders)
			for i := range reminders {
				if reminders[i].PersonId == personID {
					due := true
					reminders[i].Due = &due
				}
			}
			card.Reminders = &reminders
			return st.save(&card)
		}
		return nil
	})
}

// Run carries out timers as they come due, until the context ends.
func (s *Service) Run(ctx context.Context) {
	for ctx.Err() == nil {
		// Taken before reading, so that no change is missed.
		changed := s.Store.Changed()
		if s.Stopped() != nil {
			// Nothing is carried out while the data moves.
			select {
			case <-ctx.Done():
			case <-time.After(retryAfter):
			}
			continue
		}
		err := s.Due(ctx)
		var wait <-chan time.Time
		if err == nil {
			var next []store.Timer
			next, err = s.Store.DueTimers(time.Unix(0, math.MaxInt64), 1)
			if len(next) > 0 {
				wait = time.After(next[0].Due.Sub(s.Now()))
			}
		}
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Printf("could not carry out what is due: %v", err)
			changed, wait = nil, time.After(retryAfter)
		}
		select {
		case <-ctx.Done():
		case <-changed:
		case <-wait:
		}
	}
}
