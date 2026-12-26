// Package api answers the requests over HTTP.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const eventsAtOnce = 1000

// API is the handler of all requests.
type API struct {
	work *work.Service
	mux  *http.ServeMux

	stop    context.Context
	stopped context.CancelFunc
	mu      sync.Mutex
	live    sync.WaitGroup
}

type contextKey struct{}

// New makes the handler.
func New(service *work.Service) *API {
	a := &API{work: service, mux: http.NewServeMux()}
	a.stop, a.stopped = context.WithCancel(context.Background())
	a.routes()
	return a
}

// Close ends the live connections and waits for them.
func (a *API) Close() {
	a.mu.Lock()
	a.stopped()
	a.mu.Unlock()
	a.live.Wait()
}

func person(r *http.Request) contracts.Person {
	p, _ := r.Context().Value(contextKey{}).(contracts.Person)
	return p
}

// ServeHTTP lets only the health check through without a session.
func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if !(r.Method == http.MethodGet && r.URL.Path == "/health") {
		token := bearer(r)
		if token == "" && r.URL.Path == "/live" {
			token = protocolSession(r)
		}
		who, ok, err := a.work.SignedIn(token)
		if err != nil {
			fail(w, err)
			return
		}
		if !ok {
			fail(w, &contracts.Refusal{Code: contracts.ErrorCodeNotSignedIn, Message: "Sign in first."})
			return
		}
		r = r.WithContext(context.WithValue(r.Context(), contextKey{}, who))
		// The live connection sends events, which name no amounts.
		if r.URL.Path != "/live" && !maySeeCosts(who, a.work.Defaults().Access) {
			w = blind{w}
		}
	}
	if _, pattern := a.mux.Handler(r); pattern == "" {
		fail(w, &contracts.Refusal{Code: contracts.ErrorCodeNotFound, Message: "There is nothing at this address."})
		return
	}
	a.mux.ServeHTTP(w, r)
}

func bearer(r *http.Request) string {
	token, found := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !found {
		return ""
	}
	return token
}

// protocolSession reads the session a browser sends as a WebSocket protocol.
func protocolSession(r *http.Request) string {
	for _, header := range r.Header.Values("Sec-WebSocket-Protocol") {
		for protocol := range strings.SplitSeq(header, ",") {
			if token, found := strings.CutPrefix(strings.TrimSpace(protocol), "bearer."); found {
				return token
			}
		}
	}
	return ""
}

func reply(w http.ResponseWriter, status int, body any) {
	encoded, err := json.Marshal(body)
	if _, hidden := w.(blind); hidden && err == nil {
		encoded, err = withoutMoney(encoded)
	}
	if err != nil {
		log.Printf("could not encode an answer: %v", err)
		status, encoded = http.StatusInternalServerError, []byte(`{"code":"internal","message":"Something went wrong."}`)
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(encoded)
}

var statuses = map[contracts.ErrorCode]int{
	contracts.ErrorCodeInvalid:     http.StatusBadRequest,
	contracts.ErrorCodeNotSignedIn: http.StatusUnauthorized,
	contracts.ErrorCodeNotAllowed:  http.StatusForbidden,
	contracts.ErrorCodeNotFound:    http.StatusNotFound,
	contracts.ErrorCodeInternal:    http.StatusInternalServerError,
}

func fail(w http.ResponseWriter, err error) {
	var conflict *work.Conflict
	var refusal *contracts.Refusal
	switch {
	case errors.As(err, &conflict):
		reply(w, http.StatusConflict, map[string]any{
			"code": contracts.ErrorCodeConflict, "message": conflict.Message, "sent": conflict.Sent, "saved": conflict.Saved,
		})
		return
	case errors.As(err, &refusal):
	case errors.Is(err, store.ErrNotFound):
		refusal = &contracts.Refusal{Code: contracts.ErrorCodeNotFound, Message: "This does not exist."}
	default:
		log.Printf("internal error: %v", err)
		refusal = &contracts.Refusal{Code: contracts.ErrorCodeInternal, Message: "Something went wrong."}
	}
	status, known := statuses[refusal.Code]
	if !known {
		status = http.StatusConflict
	}
	reply(w, status, contracts.Error{Code: refusal.Code, Message: refusal.Message})
}

func answer(w http.ResponseWriter, status int, body any, err error) {
	if err != nil {
		fail(w, err)
		return
	}
	reply(w, status, body)
}

// in decodes the body and calls do with it.
func in[B, A any](status int, do func(*http.Request, B) (A, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body B
		if err := decode(w, r, &body); err != nil {
			fail(w, err)
			return
		}
		result, err := do(r, body)
		answer(w, status, result, err)
	}
}

func command[B any](do func(context.Context, contracts.Person, B) (contracts.CommandAnswer, error)) http.HandlerFunc {
	return in(http.StatusOK, func(r *http.Request, body B) (contracts.CommandAnswer, error) {
		return do(r.Context(), person(r), body)
	})
}

func runner[B any](do func(context.Context, contracts.Person, string, B) (contracts.CommandAnswer, error)) http.HandlerFunc {
	return in(http.StatusOK, func(r *http.Request, body B) (contracts.CommandAnswer, error) {
		return do(r.Context(), person(r), r.Header.Get("Job-Token"), body)
	})
}

func create[B, A any](do func(context.Context, contracts.Person, B) (A, error)) http.HandlerFunc {
	return in(http.StatusCreated, func(r *http.Request, body B) (A, error) {
		return do(r.Context(), person(r), body)
	})
}

func change[B, A any](do func(context.Context, contracts.Person, string, B) (A, error)) http.HandlerFunc {
	return in(http.StatusOK, func(r *http.Request, body B) (A, error) {
		return do(r.Context(), person(r), r.PathValue("id"), body)
	})
}

func one[T any](a *API) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		object, err := store.Get[T](a.work.Store, r.PathValue("id"))
		answer(w, http.StatusOK, object, err)
	}
}

func all[T any](a *API) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		list, err := store.List[T](a.work.Store, store.Of{})
		answer(w, http.StatusOK, list, err)
	}
}

// ofItem lists what belongs to the item of the query.
func ofItem[T any](a *API, trim func(*T)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		kind, id := contracts.ItemKind(r.URL.Query().Get("itemKind")), r.URL.Query().Get("itemId")
		if !kind.Valid() || id == "" {
			fail(w, invalid("Name the item with itemKind and itemId."))
			return
		}
		var err error
		switch kind {
		case contracts.ItemKindIdea:
			_, err = store.Get[contracts.Idea](a.work.Store, id)
		case contracts.ItemKindTicket:
			_, err = store.Get[contracts.Ticket](a.work.Store, id)
		default:
			_, err = store.Get[contracts.Task](a.work.Store, id)
		}
		if err != nil {
			fail(w, err)
			return
		}
		list, err := store.List[T](a.work.Store, store.Of{Kind: string(kind), ID: id})
		if trim != nil {
			for i := range list {
				trim(&list[i])
			}
		}
		answer(w, http.StatusOK, list, err)
	}
}

func after(r *http.Request) (number int64, given bool, err error) {
	query := r.URL.Query()
	if !query.Has("after") {
		return 0, false, nil
	}
	number, err = strconv.ParseInt(query.Get("after"), 10, 64)
	if err != nil || number < 0 {
		return 0, true, invalid("after is the number of an event.")
	}
	return number, true, nil
}

func (a *API) events(w http.ResponseWriter, r *http.Request) {
	number, _, err := after(r)
	if err != nil {
		fail(w, err)
		return
	}
	var list contracts.EventList
	list.Events, err = a.work.Store.Events(number, eventsAtOnce)
	if err == nil {
		list.Latest, err = a.work.Store.Latest()
	}
	answer(w, http.StatusOK, list, err)
}

func (a *API) tasks(w http.ResponseWriter, r *http.Request) {
	ticket := r.URL.Query().Get("ticketId")
	if ticket == "" {
		fail(w, invalid("Name the ticket with ticketId."))
		return
	}
	if _, err := store.Get[contracts.Ticket](a.work.Store, ticket); err != nil {
		fail(w, err)
		return
	}
	list, err := store.List[contracts.Task](a.work.Store, store.Of{Kind: string(contracts.ItemKindTicket), ID: ticket})
	answer(w, http.StatusOK, list, err)
}

func (a *API) takeJob(w http.ResponseWriter, r *http.Request) {
	var body contracts.TakeJob
	if err := decode(w, r, &body); err != nil {
		fail(w, err)
		return
	}
	delivery, err := a.work.TakeJob(r.Context(), person(r), body)
	if err == nil && delivery == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	answer(w, http.StatusOK, delivery, err)
}

func (a *API) routes() {
	s := a.work
	handle := a.mux.HandleFunc
	handle("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		reply(w, http.StatusOK, contracts.Health{Status: contracts.HealthStatusOk})
	})
	handle("GET /events", a.events)
	handle("GET /live", a.watch)
	handle("GET /costs", a.costs)
	handle("GET /costs/estimate", a.estimate)

	handle("GET /ideas", allItems[contracts.Idea](a))
	handle("POST /ideas", create(s.CreateIdea))
	handle("GET /ideas/{id}", oneItem[contracts.Idea](a))
	handle("PATCH /ideas/{id}", change(pricedChange(a, s.ChangeIdea)))
	handle("GET /tickets", allItems[contracts.Ticket](a))
	handle("POST /tickets", create(s.CreateTicket))
	handle("GET /tickets/{id}", oneItem[contracts.Ticket](a))
	handle("PATCH /tickets/{id}", change(pricedChange(a, s.ChangeTicket)))
	handle("GET /releases", all[contracts.Release](a))
	handle("POST /releases", create(s.CreateRelease))
	handle("GET /releases/{id}", one[contracts.Release](a))
	handle("PATCH /releases/{id}", change(s.ChangeRelease))
	handle("GET /tasks", a.tasks)
	handle("GET /tasks/{id}", one[contracts.Task](a))
	handle("PATCH /tasks/{id}", change(s.ChangeTask))

	handle("POST /commands/start", command(s.Start))
	handle("POST /commands/decide", command(s.Decide))
	handle("POST /commands/send-back", command(s.SendBack))
	handle("POST /commands/take-back", command(s.TakeBack))
	handle("POST /commands/start-now", command(s.StartNow))
	handle("PUT /apps/{id}/decision-rules/{kind}", in(http.StatusOK,
		func(r *http.Request, body contracts.DecisionRuleChange) (contracts.App, error) {
			kind := contracts.DecisionKind(r.PathValue("kind"))
			return s.ChangeDecisionRule(r.Context(), person(r), r.PathValue("id"), kind, body)
		}))
	handle("POST /commands/cancel", command(s.Cancel))
	handle("POST /commands/pause", command(s.Pause))
	handle("POST /commands/continue", command(s.Continue))
	handle("POST /commands/change-document", command(s.ChangeDocument))
	handle("POST /commands/hand-in", runner(s.HandIn))
	handle("POST /commands/ask", runner(s.Ask))
	handle("POST /commands/blocked", runner(s.Blocked))
	handle("POST /commands/broke-off", runner(s.BrokeOff))

	handle("POST /jobs/take", a.takeJob)
	handle("POST /jobs/{id}/renew", in(http.StatusOK, func(r *http.Request, body contracts.RenewJob) (contracts.JobKept, error) {
		return s.Renew(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
	}))
	handle("POST /jobs/{id}/material", in(http.StatusOK, func(r *http.Request, body contracts.ToolsHere) (contracts.JobMaterial, error) {
		return s.Material(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
	}))
	handle("POST /jobs/{id}/messages", in(http.StatusOK, func(r *http.Request, body contracts.NewJobMessage) (contracts.Job, error) {
		return s.Message(r.Context(), person(r), r.PathValue("id"), body)
	}))
	handle("POST /jobs/{id}/briefings", in(http.StatusOK, func(r *http.Request, body contracts.NewBriefing) (contracts.Briefing, error) {
		return s.KeepBriefing(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
	}))
	handle("GET /jobs/{id}/briefings", func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Briefings(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})

	handle("GET /documents", ofItem(a, func(d *contracts.Document) { d.Content = nil }))
	handle("GET /documents/{id}", one[contracts.Document](a))
	handle("GET /decisions", ofItem[contracts.Decision](a, nil))
	handle("GET /decisions/{id}", one[contracts.Decision](a))
	handle("GET /stage-runs", ofItem[contracts.StageRun](a, nil))
}
