package api

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/coder/websocket"
)

const (
	writeTimeout = 10 * time.Second
	pingEvery    = 30 * time.Second
)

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
		events, err := a.work.Store.Events(last, eventsAtOnce)
		if err != nil {
			log.Printf("live connection: %v", err)
			return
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
			last = event.Number
		}
		if a.stop.Err() == nil && len(events) == eventsAtOnce {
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
