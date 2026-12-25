package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) dial(ctx context.Context, query string, options *websocket.DialOptions) *websocket.Conn {
	e.t.Helper()
	if options == nil {
		options = &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer " + e.token}}}
	}
	conn, _, err := websocket.Dial(ctx, e.server.URL+"/live"+query, options)
	if err != nil {
		e.t.Fatal(err)
	}
	return conn
}

func read(t *testing.T, ctx context.Context, conn *websocket.Conn) contracts.Event {
	t.Helper()
	_, message, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var event contracts.Event
	if err := json.Unmarshal(message, &event); err != nil {
		t.Fatal(err)
	}
	return event
}

func TestNoEventIsMissed(t *testing.T) {
	e := newEnv(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	const ideas = 150
	// Read before the writer starts, or its first ideas would be counted twice.
	last := e.latest()
	total := last + ideas
	start := last
	written := make(chan struct{})
	go func() {
		defer close(written)
		for i := range ideas {
			r := e.send("POST", "/ideas", contracts.IdeaNew{AppId: e.app.Id, Title: fmt.Sprint(i)})
			if r.status != 201 {
				t.Errorf("%d %s", r.status, r.body)
			}
		}
	}()

	// The app connects again and again while the writer goes on.
	for last < total {
		conn := e.dial(ctx, fmt.Sprintf("?after=%d", last), nil)
		for range 20 {
			event := read(t, ctx, conn)
			if event.Number != last+1 {
				t.Fatalf("event %d after %d", event.Number, last)
			}
			last = event.Number
			if last == total {
				break
			}
		}
		_ = conn.CloseNow()
	}
	<-written

	for after := start; after < total; {
		list := want[contracts.EventList](t, e.send("GET", fmt.Sprintf("/events?after=%d", after), nil), 200)
		if list.Latest != total || len(list.Events) == 0 {
			t.Fatalf("latest %d, %d events", list.Latest, len(list.Events))
		}
		for _, event := range list.Events {
			if event.Number != after+1 {
				t.Fatalf("event %d after %d", event.Number, after)
			}
			after = event.Number
		}
	}
}

func TestEventsInParts(t *testing.T) {
	e := newEnv(t)
	for range 1001 {
		app := e.app
		app.Id, app.Revision = "", 0
		testkit.Save(t, e.store, &app)
	}
	list := want[contracts.EventList](t, e.send("GET", "/events", nil), 200)
	if len(list.Events) != eventsAtOnce || list.Latest <= eventsAtOnce {
		t.Fatalf("%d events, latest %d", len(list.Events), list.Latest)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	conn := e.dial(ctx, "?after=0", nil)
	defer func() { _ = conn.CloseNow() }()
	for n := range list.Latest {
		if event := read(t, ctx, conn); event.Number != n+1 {
			t.Fatalf("event %d, want %d", event.Number, n+1)
		}
	}
}

func TestLiveAsABrowserAndFromNowOn(t *testing.T) {
	e := newEnv(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	origin := http.Header{"Origin": {"https://app.example"}}
	conn := e.dial(ctx, "", &websocket.DialOptions{HTTPHeader: origin, Subprotocols: []string{"asmodeus", "bearer." + e.token}})
	if conn.Subprotocol() != "asmodeus" {
		t.Fatalf("protocol %q", conn.Subprotocol())
	}
	before := e.latest()
	e.idea("Pay later")
	if event := read(t, ctx, conn); event.Number != before+1 {
		t.Fatalf("event %d after %d", event.Number, before)
	}
	// With the session in a header, a foreign origin is refused.
	withHeader := origin.Clone()
	withHeader.Set("Authorization", "Bearer "+e.token)
	if _, _, err := websocket.Dial(ctx, e.server.URL+"/live", &websocket.DialOptions{HTTPHeader: withHeader}); err == nil {
		t.Fatal("a foreign origin was accepted")
	}

	// A stop ends the connection.
	closed := make(chan error, 1)
	go func() {
		_, _, err := conn.Read(ctx)
		closed <- err
	}()
	e.api.Close()
	if err := <-closed; websocket.CloseStatus(err) != websocket.StatusGoingAway {
		t.Fatalf("closed with %v", err)
	}
}
