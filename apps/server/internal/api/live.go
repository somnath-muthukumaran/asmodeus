package api

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	writeTimeout = 10 * time.Second
	pingEvery    = 30 * time.Second
)

var errNotActive = errors.New("this person is not active any more")

// visible leaves out what the person may not see now. It fails when they are no
// longer an active person.
func (a *API) visible(r *http.Request, events []contracts.Event) ([]contracts.Event, error) {
	person, err := store.Get[contracts.Person](a.work.Store, person(r).Id)
	if err != nil {
		return nil, err
	}
	if person.Status != contracts.PersonStatusActive {
		return nil, errNotActive
	}
	who, err := access.Of(a.work.Store, person, a.work.Defaults().Access)
	if err != nil {
		return nil, err
	}
	return who.Events(events)
}

// watch sends events as they happen. It always reads them from the database
// after the last one it sent, so none is missed and none comes twice.
func (a *API) watch(w http.ResponseWriter, r *http.Request) {
	last, given, err := after(r)
	if err == nil && !given {
		last, err = a.work.Store.Latest()
	}
	if err != nil {
		fail(w, err)
		return
	}

	a.mu.Lock()
	if a.stop.Err() != nil {
		a.mu.Unlock()
		return
	}
	a.live.Add(1)
	a.mu.Unlock()
	defer a.live.Done()

	options := &websocket.AcceptOptions{Subprotocols: []string{"asmodeus"}}
	// A session in the protocols is never sent by a browser on its own, so the
	// origin of the page does not matter then.
	options.InsecureSkipVerify = bearer(r) == ""
	conn, err := websocket.Accept(w, r, options)
	if err != nil {
		return
	}
	defer func() { _ = conn.CloseNow() }()
	ctx := conn.CloseRead(r.Context())

	ping := time.NewTicker(pingEvery)
	defer ping.Stop()
	for {
		// Asked for before reading, so that no change between the two is lost.
		changed := a.work.Store.Changed()
		// Asked each time, at the latest with the next ping, so that signing out
		// also ends what is open.
		who, _, ok, err := a.work.SignedIn(ctx, tokenOf(r))
		if err == nil && (!ok || who.Status != contracts.PersonStatusActive) {
			_ = conn.Close(websocket.StatusPolicyViolation, "Sign in again.")
			return
		}
		if err != nil {
			log.Printf("live connection: %v", err)
			return
		}
		events, err := a.work.Store.Events(last, eventsAtOnce)
		if err != nil {
			log.Printf("live connection: %v", err)
			return
		}
		read := len(events)
		if read > 0 {
			last = events[read-1].Number
			// Asked each time, because the table and the person can change while
			// a window is open.
			events, err = a.visible(r, events)
			if errors.Is(err, errNotActive) {
				_ = conn.Close(websocket.StatusPolicyViolation, "Sign in again.")
				return
			}
			if err != nil {
				log.Printf("live connection: %v", err)
				return
			}
		}
		for _, event := range events {
			message, err := json.Marshal(event)
			if err != nil {
				log.Printf("live connection: %v", err)
				return
			}
			write, cancel := context.WithTimeout(ctx, writeTimeout)
			err = conn.Write(write, websocket.MessageText, message)
			cancel()
			if err != nil {
				return
			}
		}
		if a.stop.Err() == nil && read == eventsAtOnce {
			continue
		}
		select {
		case <-changed:
		case <-ping.C:
			wait, cancel := context.WithTimeout(ctx, writeTimeout)
			err := conn.Ping(wait)
			cancel()
			if err != nil {
				return
			}
		case <-ctx.Done():
			return
		case <-a.stop.Done():
			_ = conn.Close(websocket.StatusGoingAway, "The server stops.")
			return
		}
	}
}
