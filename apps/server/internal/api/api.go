// Package api answers the requests over HTTP.
package api

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/access"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/notify"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/transfer"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const eventsAtOnce = 1000

// API is the handler of all requests.
type API struct {
	work     *work.Service
	identity *identity.Identity
	notify   *notify.Notify
	transfer *transfer.Transfer
	mux      *http.ServeMux
	// origin is the one of the pages of the app, or empty.
	origin string

	stop    context.Context
	stopped context.CancelFunc
	mu      sync.Mutex
	live    sync.WaitGroup
}

type contextKey struct{}

// New makes the handler. Only pages of this origin may read the answers in a
// browser; without one, none may.
func New(service *work.Service, origin string) *API {
	a := &API{work: service, identity: identity.New(service, nil), notify: notify.New(service, nil), transfer: transfer.Idle(service), mux: http.NewServeMux(), origin: origin}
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

func asker(r *http.Request) access.Asker {
	who, _ := r.Context().Value(contextKey{}).(access.Asker)
	return who
}

func person(r *http.Request) contracts.Person { return asker(r).Person }

// ServeHTTP lets only a few addresses through without a session: the health
// check, signing in, and the frames of drawn screens, whose address is the
// secret.
func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if a.origin != "" && r.Header.Get("Origin") == a.origin {
		w.Header().Set("Access-Control-Allow-Origin", a.origin)
		// The browser asks this first, without a session. Nothing is done.
		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	if err := a.transfer.Gate(r); err != nil {
		fail(w, err)
		return
	}
	if !noSession(r) {
		who, one, ok, err := a.work.SignedIn(r.Context(), tokenOf(r))
		if err != nil {
			fail(w, err)
			return
		}
		if !ok {
			fail(w, &contracts.Refusal{Code: contracts.ErrorCodeNotSignedIn, Message: "Sign in first."})
			return
		}
		if who.Status != contracts.PersonStatusActive && !beforeJoining(r) {
			fail(w, &contracts.Refusal{Code: contracts.ErrorCodeNotAllowed, Message: "Join the organisation first."})
			return
		}
		r = r.WithContext(context.WithValue(r.Context(), sessionKey{}, one))
		asks, err := access.Of(a.work.Store, who, a.work.Defaults().Access)
		if err != nil {
			fail(w, err)
			return
		}
		r = r.WithContext(context.WithValue(r.Context(), contextKey{}, asks))
		// The live connection sends events, which name no amounts.
		if r.URL.Path != "/live" && !asks.May(contracts.FeatureCosts, contracts.LevelView, false) {
			w = blind{w}
		}
	}
	if _, pattern := a.mux.Handler(r); pattern == "" {
		fail(w, &contracts.Refusal{Code: contracts.ErrorCodeNotFound, Message: "There is nothing at this address."})
		return
	}
	a.mux.ServeHTTP(w, r)
}

func tokenOf(r *http.Request) string {
	if token := bearer(r); token != "" || r.URL.Path != "/live" {
		return token
	}
	return protocolSession(r)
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

// may is the question whether a person may send a body.
type may[B any] func(access.Asker, B) error

// in decodes the body, asks whether the person may send it, and calls do with it.
func in[B, A any](status int, may may[B], do func(*http.Request, B) (A, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body B
		err := decode(w, r, &body)
		if err == nil {
			err = may(asker(r), body)
		}
		if err != nil {
			fail(w, err)
			return
		}
		result, err := do(r, body)
		answer(w, status, result, err)
	}
}

// nothing is for what has no answer but that it was done.
func nothing[B any](do func(*http.Request, B) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body B
		err := decode(w, r, &body)
		if err == nil {
			err = do(r, body)
		}
		wasDone(w, err)
	}
}

// plainly does something with what the address names.
func plainly(do func(context.Context, contracts.Person, string) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		wasDone(w, do(r.Context(), person(r), r.PathValue("id")))
	}
}

func wasDone(w http.ResponseWriter, err error) {
	if err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func command[B any](may may[B], do func(context.Context, contracts.Person, B) (contracts.CommandAnswer, error)) http.HandlerFunc {
	return in(http.StatusOK, may, func(r *http.Request, body B) (contracts.CommandAnswer, error) {
		return do(r.Context(), person(r), body)
	})
}

func runner[B any](do func(context.Context, contracts.Person, string, B) (contracts.CommandAnswer, error)) http.HandlerFunc {
	return in(http.StatusOK, anyBody[B], func(r *http.Request, body B) (contracts.CommandAnswer, error) {
		return do(r.Context(), person(r), r.Header.Get("Job-Token"), body)
	})
}

func create[B, A any](may may[B], do func(context.Context, contracts.Person, B) (A, error)) http.HandlerFunc {
	return in(http.StatusCreated, may, func(r *http.Request, body B) (A, error) {
		return do(r.Context(), person(r), body)
	})
}

func change[B, A any](may may[B], do func(context.Context, contracts.Person, string, B) (A, error)) http.HandlerFunc {
	return in(http.StatusOK, may, func(r *http.Request, body B) (A, error) {
		return do(r.Context(), person(r), r.PathValue("id"), body)
	})
}

func one[T any](a *API) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		object, err := store.Get[T](a.work.Store, r.PathValue("id"))
		answer(w, http.StatusOK, object, err)
	}
}

func byID[T any](do func(string) (T, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		found, err := do(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	}
}

// all lists what the person may see.
func all[T any](a *API, see func(access.Asker, T) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := store.List[T](a.work.Store, store.Of{})
		if err == nil {
			list, err = access.Visible(list, func(one T) error { return see(asker(r), one) })
		}
		if err == nil {
			err = a.priced(list)
		}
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
		if err := asker(r).See(contracts.ObjectKind(kind), id); err != nil {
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
	found, err := a.work.Store.Events(number, eventsAtOnce)
	if err == nil {
		list.Events, err = asker(r).Events(found)
	}
	if err == nil {
		list.Latest, err = a.work.Store.Latest()
	}
	list.Last = number
	if len(found) > 0 {
		list.Last = found[len(found)-1].Number
	}
	answer(w, http.StatusOK, list, err)
}

func (a *API) tasks(w http.ResponseWriter, r *http.Request) {
	ticket := r.URL.Query().Get("ticketId")
	if ticket == "" {
		fail(w, invalid("Name the ticket with ticketId."))
		return
	}
	if err := asker(r).See(contracts.ObjectKindTicket, ticket); err != nil {
		fail(w, err)
		return
	}
	list, err := store.List[contracts.Task](a.work.Store, store.Of{Kind: string(contracts.ItemKindTicket), ID: ticket})
	answer(w, http.StatusOK, list, err)
}

func (a *API) runs(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	kind, id := contracts.ItemKind(query.Get("itemKind")), query.Get("itemId")
	if query.Has("itemKind") || query.Has("itemId") {
		if !kind.Valid() || id == "" {
			fail(w, invalid("Name the item with itemKind and itemId."))
			return
		}
		if err := asker(r).See(contracts.ObjectKind(kind), id); err != nil {
			fail(w, err)
			return
		}
	}
	list, err := a.work.Runs(asker(r), kind, id)
	answer(w, http.StatusOK, list, err)
}

func (a *API) steps(w http.ResponseWriter, r *http.Request) {
	from := 0
	if query := r.URL.Query(); query.Has("after") {
		var err error
		if from, err = strconv.Atoi(query.Get("after")); err != nil || from < 0 {
			fail(w, invalid("after is the number of a step."))
			return
		}
	}
	found, err := a.work.Steps(r.PathValue("id"), from)
	answer(w, http.StatusOK, found, err)
}

func (a *API) changedFile(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	if query.Get("checkpoint") == "" || query.Get("path") == "" {
		fail(w, invalid("Name the file with checkpoint and path."))
		return
	}
	found, err := a.work.ChangedFile(r.PathValue("id"), query.Get("checkpoint"), query.Get("path"), query.Get("since"))
	answer(w, http.StatusOK, found, err)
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

func (a *API) takeMessage(w http.ResponseWriter, r *http.Request) {
	var body contracts.TakeMessage
	if err := decode(w, r, &body); err != nil {
		fail(w, err)
		return
	}
	found, err := a.work.TakeMessage(r.Context(), person(r), body)
	if err == nil && found == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	answer(w, http.StatusOK, found, err)
}

// gate is the question whether a person may use an address. Every address has
// one: handle does not take a route without it.
type gate func(access.Asker, *http.Request) error

// These let everybody pass who is signed in. Each says who asks instead.
var (
	// everybody may read this: names, and what they may do.
	everybody gate = func(access.Asker, *http.Request) error { return nil }
	// filtered lists hold only what the person may see.
	filtered = everybody
	// byBody asks once the body names what it is about.
	byBody = everybody
	// byToken is for the runner. The token of the job says that it has the job,
	// and a job is only given to the computer of somebody who may see its item.
	byToken = everybody
)

// chosenModels are those that somebody only looks at.
func chosenModels(r *http.Request) contracts.ModelChoices {
	var chosen contracts.ModelChoices
	for name, choice := range map[string]**contracts.ModelChoice{"small": &chosen.Small, "standard": &chosen.Standard, "strong": &chosen.Strong} {
		// A name of a model may hold a slash itself.
		if provider, model, ok := strings.Cut(r.URL.Query().Get(name), "/"); ok {
			*choice = &contracts.ModelChoice{Provider: provider, Model: model}
		}
	}
	return chosen
}

func anyBody[B any](access.Asker, B) error { return nil }

func need(feature contracts.Feature, wanted contracts.Level) gate {
	return func(who access.Asker, _ *http.Request) error { return who.Need(feature, wanted, false) }
}

// ownOr lets everybody ask about themselves, and others with the right to people.
func ownOr(wanted contracts.Level) gate {
	return func(who access.Asker, r *http.Request) error {
		if r.PathValue("id") == who.Person.Id {
			return nil
		}
		return who.Need(contracts.FeaturePeople, wanted, false)
	}
}

// bringsCode is for those who make apps, or who may change what an app has.
func bringsCode(who access.Asker, _ *http.Request) error {
	err := who.Need(contracts.FeatureApps, contracts.LevelOn, false)
	if access.Refused(err) && who.Need(contracts.FeatureSettings, contracts.LevelEdit, false) == nil {
		return nil
	}
	return err
}

// anyPartOfAgents is for those who may see something about how agents work.
func anyPartOfAgents(who access.Asker, _ *http.Request) (err error) {
	for _, feature := range []contracts.Feature{contracts.FeatureModels, contracts.FeatureSkills, contracts.FeatureInstr, contracts.FeatureTools} {
		if err = who.Need(feature, contracts.LevelView, false); err == nil {
			return nil
		}
	}
	return err
}

func see(kind contracts.ObjectKind) gate {
	return func(who access.Asker, r *http.Request) error { return who.See(kind, r.PathValue("id")) }
}

func mayChange(kind contracts.ObjectKind) gate {
	return func(who access.Asker, r *http.Request) error { return who.Change(kind, r.PathValue("id")) }
}

// closedFrame lets a drawn screen show itself and nothing else: no scripts, no
// network, and no part of the app.
const closedFrame = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"

func (a *API) routes() {
	s := a.work
	const document = contracts.ObjectKindDocument
	handle := func(pattern string, ask gate, do http.HandlerFunc) {
		a.mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			if err := ask(asker(r), r); err != nil {
				fail(w, err)
				return
			}
			do(w, r)
		})
	}
	const (
		idea, ticket, task, release = contracts.ObjectKindIdea, contracts.ObjectKindTicket, contracts.ObjectKindTask, contracts.ObjectKindRelease
		view, edit                  = contracts.LevelView, contracts.LevelEdit
	)
	a.mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		reply(w, http.StatusOK, contracts.Health{Status: contracts.HealthStatusOk})
	})
	a.signInRoutes()
	a.arrivalRoutes()
	a.moveRoutes(handle, need(contracts.FeatureSettings, view))
	handle("GET /me", everybody, a.me)
	handle("GET /counts", everybody, a.counts)
	handle("GET /inbox", filtered, a.inbox)
	// Yes and no about what is there, never what it is.
	handle("GET /first-steps", everybody, func(w http.ResponseWriter, r *http.Request) {
		found, err := s.FirstSteps(asker(r))
		answer(w, http.StatusOK, found, err)
	})
	// Only about what the person owns, and money only for those who see costs.
	handle("GET /last-visit", everybody, a.lastVisit)
	// What the person used themselves. Amounts go only to those who see costs.
	handle("GET /usage", everybody, a.usage)
	handle("GET /people", everybody, a.people)
	handle("GET /notifications", everybody, func(w http.ResponseWriter, r *http.Request) {
		reply(w, http.StatusOK, a.notify.View(person(r)))
	})
	handle("PUT /notifications", everybody, in(http.StatusOK, anyBody[contracts.NotificationSettings],
		func(r *http.Request, body contracts.NotificationSettings) (contracts.NotificationView, error) {
			changed, err := s.SetNotifications(r.Context(), person(r), body)
			changed.SendsEmail = a.notify.View(person(r)).SendsEmail
			return changed, err
		}))
	handle("POST /notices/take", everybody, in(http.StatusOK, anyBody[contracts.TakeNotices],
		func(r *http.Request, body contracts.TakeNotices) (contracts.NoticesTaken, error) {
			return a.notify.Take(r.Context(), asker(r), body.Front)
		}))
	people := need(contracts.FeaturePeople, edit)
	handle("GET /people/details", need(contracts.FeaturePeople, view), func(w http.ResponseWriter, r *http.Request) {
		list, err := s.People()
		list.SendsEmail = a.notify.Send != nil
		answer(w, http.StatusOK, list, err)
	})
	handle("PATCH /people/{id}", people, nothing(func(r *http.Request, body contracts.PersonChange) error {
		return s.ChangePerson(r.Context(), person(r), r.PathValue("id"), body)
	}))
	handle("GET /people/{id}/holds", ownOr(view), func(w http.ResponseWriter, r *http.Request) {
		holds, err := s.Holds(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, holds, err)
	})
	handle("PUT /people/{id}/stand-in", ownOr(edit), nothing(func(r *http.Request, body contracts.StandInChange) error {
		return s.StandIn(r.Context(), person(r), r.PathValue("id"), body)
	}))
	handle("DELETE /people/{id}/stand-in", ownOr(edit), plainly(s.EndStandIn))
	handle("POST /people/{id}/deactivate", people, in(http.StatusOK, anyBody[contracts.Deactivation],
		func(r *http.Request, body contracts.Deactivation) (contracts.HandedOver, error) {
			return s.Deactivate(r.Context(), person(r), r.PathValue("id"), body)
		}))
	handle("POST /people/{id}/reactivate", people, plainly(s.Reactivate))
	handle("POST /people/{id}/invitation", people, plainly(s.InviteAgain))
	handle("DELETE /people/{id}/invitation", people, plainly(s.CancelInvitation))
	handle("POST /people/invites", need(contracts.FeaturePeople, edit), in(http.StatusOK, anyBody[contracts.InvitePeople],
		func(r *http.Request, body contracts.InvitePeople) ([]contracts.PersonShort, error) {
			return s.InvitePeople(r.Context(), person(r), body)
		}))
	handle("GET /apps", everybody, a.apps)
	// The service asks for the right to change the name.
	handle("PUT /organisation", byBody, func(w http.ResponseWriter, r *http.Request) {
		var body contracts.OrganisationSetup
		err := decode(w, r, &body)
		if err == nil {
			err = s.NameOrganisation(r.Context(), person(r), body)
		}
		who := asker(r)
		if err == nil {
			who.Person, err = store.Get[contracts.Person](s.Store, who.Person.Id)
		}
		if err != nil {
			fail(w, err)
			return
		}
		a.meOf(w, who)
	})
	// All of these are about the tools of the person who asks, and of nobody else.
	handle("GET /tool-checks", everybody, func(w http.ResponseWriter, r *http.Request) {
		reply(w, http.StatusOK, s.ToolChecks(person(r)))
	})
	handle("POST /tool-checks", everybody, in(http.StatusOK, anyBody[contracts.CheckTools],
		func(r *http.Request, body contracts.CheckTools) (contracts.ToolChecks, error) {
			return s.CheckTools(person(r), body)
		}))
	handle("POST /tool-checks/take", everybody, func(w http.ResponseWriter, r *http.Request) {
		reply(w, http.StatusOK, s.TakeToolChecks(person(r)))
	})
	handle("PUT /tool-checks/{tool}", everybody, in(http.StatusOK, anyBody[contracts.ToolCheckResult],
		func(r *http.Request, body contracts.ToolCheckResult) (contracts.ToolChecks, error) {
			return s.ReportToolCheck(r.Context(), person(r), r.PathValue("tool"), body)
		}))
	// Looking at code is between a person and their own runner. The service answers
	// only about what that person asked for.
	handle("POST /connections", bringsCode, in(http.StatusOK, anyBody[contracts.ConnectCode],
		func(r *http.Request, body contracts.ConnectCode) (contracts.Connection, error) {
			return s.Connect(person(r), body)
		}))
	handle("POST /connections/take", everybody, func(w http.ResponseWriter, r *http.Request) {
		work := s.TakeConnection(person(r))
		if work == nil {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		reply(w, http.StatusOK, work)
	})
	handle("GET /connections/{id}", everybody, func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Connection(person(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /connections/{id}", need(contracts.FeatureApps, contracts.LevelOn), in(http.StatusOK, anyBody[contracts.ConnectionStep],
		func(r *http.Request, body contracts.ConnectionStep) (contracts.Connection, error) {
			return s.GoOnConnecting(person(r), r.PathValue("id"), body)
		}))
	handle("DELETE /connections/{id}", everybody, func(w http.ResponseWriter, r *http.Request) {
		if err := s.ForgetConnection(person(r), r.PathValue("id")); err != nil {
			fail(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	handle("PUT /connections/{id}/report", everybody, in(http.StatusOK, anyBody[contracts.ConnectionReport],
		func(r *http.Request, body contracts.ConnectionReport) (contracts.Connection, error) {
			return s.ReportConnection(r.Context(), person(r), r.PathValue("id"), body)
		}))
	handle("POST /apps", need(contracts.FeatureApps, contracts.LevelOn), in(http.StatusOK, anyBody[contracts.NewApp],
		func(r *http.Request, body contracts.NewApp) (contracts.AppShort, error) {
			app, err := s.CreateApp(r.Context(), person(r), body)
			if err != nil {
				return contracts.AppShort{}, err
			}
			short, err := a.short(app)
			return short[0], err
		}))
	handle("PUT /tools-here", everybody, func(w http.ResponseWriter, r *http.Request) {
		var body contracts.ToolsReport
		err := decode(w, r, &body)
		if err == nil {
			err = s.ReportTools(r.Context(), person(r), body)
		}
		if err != nil {
			fail(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	handle("GET /apps/{id}/merge-queue", need(contracts.FeatureTickets, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.MergeQueue(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /apps/{id}/first-work", need(contracts.FeatureTickets, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.FirstWork(person(r), r.PathValue("id"), chosenModels(r))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /new-product/work", need(contracts.FeatureApps, contracts.LevelOn), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.NewProductWork(person(r), r.URL.Query().Get("strategy"), chosenModels(r))
		answer(w, http.StatusOK, found, err)
	})
	// It makes an app and lets work start, so it asks for both rights.
	handle("POST /new-product", func(who access.Asker, _ *http.Request) error {
		if err := who.Need(contracts.FeatureApps, contracts.LevelOn, false); err != nil {
			return err
		}
		return who.Need(contracts.FeatureStart, contracts.LevelOn, false)
	}, in(http.StatusOK, anyBody[contracts.BeginProduct], func(r *http.Request, body contracts.BeginProduct) (contracts.Connection, error) {
		return s.BeginProduct(r.Context(), person(r), body)
	}))
	// It is what lets work start, so it asks for the same right.
	handle("POST /apps/{id}/first-work", need(contracts.FeatureStart, contracts.LevelOn), change(anyBody[contracts.AgreeFirstWork], s.AgreeFirstWork))
	// It is a step of adding an app, so it asks for the same right.
	addsApps := need(contracts.FeatureApps, contracts.LevelOn)
	handle("GET /apps/{id}/map", addsApps, func(w http.ResponseWriter, r *http.Request) {
		found, err := s.CodeReading(person(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /apps/{id}/map", addsApps, change(anyBody[contracts.KeepCodeMap], s.KeepCodeMap))
	handle("POST /apps/{id}/map/read", addsApps, change(anyBody[contracts.ReadCode], s.ReadCode))
	// The place is a folder of somebody, so only those who see apps read it.
	handle("GET /repositories", need(contracts.FeatureTickets, view), all(a, everyOne[contracts.Repository]))
	handle("GET /repositories/{id}", need(contracts.FeatureTickets, view), one[contracts.Repository](a))
	const designs = contracts.FeatureDesigns
	handle("GET /designs", need(designs, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Designs(asker(r))
		answer(w, http.StatusOK, found, err)
	})
	handle("PUT /repositories/{id}/designs", need(designs, edit), in(http.StatusOK, anyBody[contracts.DesignFolder],
		func(r *http.Request, body contracts.DesignFolder) (contracts.DesignsWanted, error) {
			return s.ReportDesigns(r.Context(), person(r), r.PathValue("id"), body)
		}))
	handle("POST /repositories/{id}/designs/texts", need(designs, edit), func(w http.ResponseWriter, r *http.Request) {
		var body contracts.DesignText
		err := decode(w, r, &body)
		if err == nil {
			err = s.KeepDesign(r.Context(), person(r), body.Text)
		}
		if err != nil {
			fail(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	handle("GET /shown/{key}", everybody, func(w http.ResponseWriter, r *http.Request) {
		text, err := s.Shown(r.PathValue("key"))
		if err != nil {
			fail(w, err)
			return
		}
		w.Header().Set("Content-Security-Policy", closedFrame)
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = io.WriteString(w, text)
	})
	handle("PUT /access", need(contracts.FeaturePeople, edit), in(http.StatusOK, anyBody[contracts.AccessChanges],
		func(r *http.Request, body contracts.AccessChanges) (contracts.AccessTable, error) {
			return s.ChangeAccess(r.Context(), person(r), body.Changes)
		}))
	handle("GET /events", filtered, a.events)
	handle("GET /live", filtered, a.watch)
	handle("GET /costs", need(contracts.FeatureCosts, view), a.costs)
	handle("GET /activity", everybody, func(w http.ResponseWriter, r *http.Request) {
		query := r.URL.Query()
		q := work.ActivityQuery{Kind: contracts.ActivityKind(query.Get("kind")), AppID: query.Get("appId"), PersonID: query.Get("personId")}
		if query.Has("before") {
			var err error
			if q.Before, err = strconv.ParseInt(query.Get("before"), 10, 64); err != nil {
				fail(w, invalid("before is the number of an entry."))
				return
			}
		}
		found, err := s.ActivityList(asker(r), q)
		answer(w, http.StatusOK, found, err)
	})
	// The service asks for the right to change this one setting.
	handle("POST /activity/{number}/restore", byBody, func(w http.ResponseWriter, r *http.Request) {
		var body contracts.RestoreSetting
		number, err := strconv.ParseInt(r.PathValue("number"), 10, 64)
		if err != nil {
			err = store.ErrNotFound
		} else if err = decode(w, r, &body); err == nil {
			err = s.RestoreSetting(r.Context(), asker(r), number, body.Change)
		}
		if err != nil {
			fail(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	handle("GET /costs/overview", need(contracts.FeatureCosts, view), func(w http.ResponseWriter, r *http.Request) {
		query := r.URL.Query()
		found, err := s.CostOverview(asker(r), contracts.CostPeriod(query.Get("period")), contracts.CostRowBy(query.Get("by")), query.Get("appId"))
		answer(w, http.StatusOK, found, err)
	})
	// Nobody sets an amount that they may not see.
	handle("PUT /costs/limits", func(who access.Asker, r *http.Request) error {
		return cmp.Or(need(contracts.FeatureCosts, view)(who, r), need(contracts.FeatureSettings, edit)(who, r))
	}, in(http.StatusOK, anyBody[contracts.MonthLimit], func(r *http.Request, body contracts.MonthLimit) (contracts.MonthLimit, error) {
		return s.SetMonthLimit(r.Context(), person(r), body)
	}))
	// About the own question only.
	handle("GET /costs/request", everybody, func(w http.ResponseWriter, r *http.Request) {
		answer(w, http.StatusOK, s.CostsAsked(person(r)), nil)
	})
	for method, asked := range map[string]bool{"PUT": true, "DELETE": false} {
		handle(method+" /costs/request", everybody, func(w http.ResponseWriter, r *http.Request) {
			found, err := s.AskForCosts(r.Context(), asker(r), asked)
			answer(w, http.StatusOK, found, err)
		})
	}
	handle("GET /costs/estimate", need(contracts.FeatureCosts, view), a.estimate)

	handle("GET /ideas", need(contracts.FeatureIdeas, view), all(a, access.Asker.SeeIdea))
	// Everybody who sees ideas may suggest one. Starting it is another question.
	handle("POST /ideas", need(contracts.FeatureIdeas, view), create(anyBody[contracts.IdeaNew], s.CreateIdea))
	handle("GET /idea-progress", need(contracts.FeatureIdeas, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.IdeaProgress(asker(r))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /ideas/{id}", see(idea), oneItem[contracts.Idea](a))
	handle("PATCH /ideas/{id}", mayChange(idea), change(mayGiveIdea, pricedChange(a, s.ChangeIdea)))
	handle("DELETE /ideas/{id}", mayChange(idea), func(w http.ResponseWriter, r *http.Request) {
		if err := s.DeleteDraft(r.Context(), person(r), r.PathValue("id")); err != nil {
			fail(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	handle("GET /tickets", need(contracts.FeatureTickets, view), all(a, everyOne[contracts.Ticket]))
	handle("POST /tickets", need(contracts.FeatureTickets, view), create(mayAddTicket, s.CreateTicket))
	handle("POST /tickets/origin", need(contracts.FeatureTickets, view), in(http.StatusOK, anyBody[contracts.TicketOriginQuestion],
		func(_ *http.Request, body contracts.TicketOriginQuestion) (contracts.TicketOrigin, error) {
			return s.Origin(body)
		}))
	handle("GET /ticket-progress", need(contracts.FeatureTickets, view), func(w http.ResponseWriter, _ *http.Request) {
		list, err := s.Progress()
		answer(w, http.StatusOK, list, err)
	})
	handle("GET /tickets/{id}", see(ticket), oneItem[contracts.Ticket](a))
	handle("PATCH /tickets/{id}", mayChange(ticket), change(mayMoveTicket, pricedChange(a, s.ChangeTicket)))
	talks := func(kind contracts.ObjectKind, path string) {
		handle("GET "+path+"/{id}/conversation", see(kind), func(w http.ResponseWriter, r *http.Request) {
			found, err := s.Conversation(contracts.ItemKind(kind), r.PathValue("id"))
			answer(w, http.StatusOK, found, err)
		})
		handle("POST "+path+"/{id}/messages", see(kind), func(w http.ResponseWriter, r *http.Request) {
			steers := func(who access.Asker, body contracts.NewItemMessage) error {
				if body.Kind != contracts.NewItemMessageKindInstruction {
					return nil
				}
				return who.Steer(kind, r.PathValue("id"))
			}
			change(steers, s.WriteAbout(contracts.ItemKind(kind)))(w, r)
		})
	}
	talks(ticket, "/tickets")
	talks(idea, "/ideas")
	handle("GET /runs", need(contracts.FeatureRunning, view), a.runs)
	handle("GET /releases", need(contracts.FeatureReleases, view), all(a, everyOne[contracts.Release]))
	handle("POST /releases", need(contracts.FeatureReleases, edit), create(anyBody[contracts.ReleaseNew], s.CreateRelease))
	handle("GET /releases/{id}", see(release), one[contracts.Release](a))
	handle("GET /releases/{id}/history", see(release), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.ReleaseHistory(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /releases/{id}/note", see(release), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.ReleaseNote(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /releases/{id}/go-live", see(release), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.GoLive(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("PATCH /releases/{id}", mayChange(release), change(anyBody[contracts.ReleaseChange], s.ChangeRelease))
	handle("GET /tasks", need(contracts.FeatureTickets, view), a.tasks)
	handle("GET /tickets/{id}/agreements", see(ticket), func(w http.ResponseWriter, r *http.Request) {
		list, err := s.AgreementsOfTicket(r.PathValue("id"))
		answer(w, http.StatusOK, list, err)
	})
	handle("GET /tasks/{id}", see(task), one[contracts.Task](a))
	handle("PATCH /tasks/{id}", mayChange(task), change(anyBody[contracts.TaskChange], s.ChangeTask))

	handle("POST /commands/start", byBody, command(mayStart, s.Start))
	// Who may decide is on the card. The rules of the decisions check that.
	handle("POST /commands/decide", byBody, command(func(who access.Asker, c contracts.DecideCommand) error {
		return who.See(contracts.ObjectKindDecision, c.DecisionId)
	}, s.Decide))
	handle("POST /commands/send-back", byBody, command(func(who access.Asker, c contracts.SendBackCommand) error {
		return who.See(contracts.ObjectKindDecision, c.DecisionId)
	}, s.SendBack))
	handle("POST /commands/take-back", byBody, command(mayTakeBack, s.TakeBack))
	handle("POST /commands/start-now", byBody, command(func(who access.Asker, c contracts.StartNowCommand) error {
		return who.See(contracts.ObjectKindDecision, c.DecisionId)
	}, s.StartNow))
	handle("POST /commands/pass-on", byBody, command(func(who access.Asker, c contracts.PassOnCommand) error {
		return who.See(contracts.ObjectKindDecision, c.DecisionId)
	}, s.PassOn))
	handle("POST /commands/remind", byBody, command(func(who access.Asker, c contracts.RemindCommand) error {
		return who.See(contracts.ObjectKindDecision, c.DecisionId)
	}, s.Remind))
	handle("PUT /apps/{id}/decision-rules/{kind}", need(contracts.FeaturePeople, edit), in(http.StatusOK, anyBody[contracts.DecisionRuleChange],
		func(r *http.Request, body contracts.DecisionRuleChange) (contracts.App, error) {
			kind := contracts.DecisionKind(r.PathValue("kind"))
			return s.ChangeDecisionRule(r.Context(), person(r), r.PathValue("id"), kind, body)
		}))
	handle("POST /commands/want", byBody, command(func(who access.Asker, c contracts.WantCommand) error {
		return who.See(contracts.ObjectKindIdea, c.IdeaId)
	}, s.Want))
	handle("POST /commands/decline", byBody, command(func(who access.Asker, c contracts.DeclineCommand) error {
		return mayStartIdea(who, c.IdeaId)
	}, s.Decline))
	handle("POST /commands/bring-document", byBody, command(func(who access.Asker, c contracts.BringDocumentCommand) error {
		return who.Change(contracts.ObjectKindIdea, c.IdeaId)
	}, s.BringDocument))
	// Only the owner knows of a draft, whatever they may start.
	handle("POST /commands/send-idea", byBody, command(func(who access.Asker, c contracts.SendIdeaCommand) error {
		return who.Change(contracts.ObjectKindIdea, c.IdeaId)
	}, s.SendIdea))
	handle("POST /commands/reopen", byBody, command(func(who access.Asker, c contracts.ReopenCommand) error {
		return mayStartIdea(who, c.IdeaId)
	}, s.Reopen))
	handle("POST /commands/promote", need(contracts.FeatureIdeas, view), command(func(who access.Asker, c contracts.PromoteCommand) error {
		return who.See(contracts.ObjectKind(c.ItemKind), c.ItemId)
	}, s.Promote))
	// The service asks who may take the step.
	handle("POST /commands/release-step", byBody, command(func(who access.Asker, c contracts.ReleaseStepCommand) error {
		return who.See(contracts.ObjectKindRelease, c.ReleaseId)
	}, s.StepRelease))
	handle("POST /commands/word-note", byBody, command(func(who access.Asker, c contracts.WordNoteCommand) error {
		return who.Change(contracts.ObjectKindRelease, c.ReleaseId)
	}, s.WordNote))
	handle("POST /commands/mark-todo", byBody, command(func(who access.Asker, c contracts.MarkTodoCommand) error {
		return who.Change(contracts.ObjectKindRelease, c.ReleaseId)
	}, s.MarkTodo))
	handle("POST /commands/merge-order", need(contracts.FeatureReleases, edit), command(func(access.Asker, contracts.MergeOrderCommand) error {
		return nil
	}, s.ChangeMergeOrder))
	handle("POST /commands/archive", byBody, command(func(who access.Asker, c contracts.ArchiveCommand) error {
		return who.Change(contracts.ObjectKindIdea, c.IdeaId)
	}, s.Archive))
	handle("POST /commands/cancel", byBody, command(func(who access.Asker, c contracts.CancelCommand) error {
		if err := who.See(contracts.ObjectKind(c.ItemKind), c.ItemId); err != nil {
			return err
		}
		return who.Need(contracts.FeatureCancel, contracts.LevelOn, false)
	}, s.Cancel))
	handle("POST /commands/pause", byBody, command(func(who access.Asker, c contracts.PauseCommand) error {
		return who.Steer(contracts.ObjectKind(c.ItemKind), c.ItemId)
	}, s.Pause))
	handle("POST /commands/continue", byBody, command(func(who access.Asker, c contracts.ContinueCommand) error {
		return who.Steer(contracts.ObjectKind(c.ItemKind), c.ItemId)
	}, s.Continue))
	handle("POST /commands/pause-all", need(contracts.FeaturePause, contracts.LevelOn), command(anyBody[contracts.PauseAllCommand], s.PauseAll))
	handle("POST /commands/continue-all", need(contracts.FeaturePause, contracts.LevelOn), command(anyBody[contracts.PauseAllCommand], s.ContinueAll))
	takesOver := func(who access.Asker, jobID string) error {
		if err := who.See(contracts.ObjectKindJob, jobID); err != nil {
			return err
		}
		return who.Need(contracts.FeatureCode, contracts.LevelOn, false)
	}
	handle("POST /commands/take-over", byBody, command(func(who access.Asker, c contracts.TakeOverCommand) error {
		return takesOver(who, c.JobId)
	}, s.TakeOver))
	handle("POST /commands/hand-off", byBody, command(func(who access.Asker, c contracts.HandOffCommand) error {
		return who.Steer(contracts.ObjectKindJob, c.JobId)
	}, s.HandOff))
	// Everybody who sees a run may ask about it.
	handle("POST /commands/ask-owner", byBody, command(func(who access.Asker, c contracts.AskOwnerCommand) error {
		if err := who.Need(contracts.FeatureRunning, view, false); err != nil {
			return err
		}
		return who.See(contracts.ObjectKindJob, c.JobId)
	}, s.AskOwner))
	// Whoever has a job may give it back, also when the right was taken away.
	handle("POST /commands/test-by-hand", byBody, command(anyBody[contracts.ByHandCommand], s.TestByHand))
	handle("POST /commands/hand-back", byBody, command(anyBody[contracts.HandBackCommand], s.HandBack))
	handle("POST /jobs/by-hand", filtered, in(http.StatusOK, anyBody[contracts.JobsByHandQuestion],
		func(r *http.Request, body contracts.JobsByHandQuestion) (contracts.JobsByHand, error) {
			return s.JobsByHand(person(r), body.Computer)
		}))
	handle("POST /jobs/{id}/by-hand", byBody, change(anyBody[contracts.ByHandReport], s.ReportByHand))
	handle("POST /commands/change-document", byBody, command(func(who access.Asker, c contracts.ChangeDocumentCommand) error {
		return who.Change(contracts.ObjectKindDocument, c.DocumentId)
	}, s.ChangeDocument))
	// A comment and a suggestion change nothing in the text, so reading is enough.
	handle("POST /commands/comment-on-document", byBody, command(func(who access.Asker, c contracts.CommentOnDocumentCommand) error {
		return who.See(contracts.ObjectKindDocument, c.DocumentId)
	}, s.CommentOnDocument))
	handle("POST /commands/answer-comment", byBody, command(func(who access.Asker, c contracts.AnswerCommentCommand) error {
		return who.See(contracts.ObjectKindDocumentComment, c.CommentId)
	}, s.AnswerComment))
	handle("POST /commands/resolve-comment", byBody, command(func(who access.Asker, c contracts.ResolveCommentCommand) error {
		comment, err := store.Get[contracts.DocumentComment](s.Store, c.CommentId)
		if err != nil {
			return err
		}
		if comment.PersonId == who.Person.Id {
			return who.See(contracts.ObjectKindDocumentComment, c.CommentId)
		}
		return who.Change(contracts.ObjectKindDocumentComment, c.CommentId)
	}, s.ResolveComment))
	handle("POST /commands/suggest-change", byBody, command(func(who access.Asker, c contracts.SuggestChangeCommand) error {
		return who.See(contracts.ObjectKindDocument, c.DocumentId)
	}, s.SuggestChange))
	handle("POST /commands/answer-suggestion", byBody, command(func(who access.Asker, c contracts.AnswerSuggestionCommand) error {
		return who.Change(contracts.ObjectKindSuggestion, c.SuggestionId)
	}, s.AnswerSuggestion))
	// Whoever sees a screen may say something about it. The service asks for more
	// where more is needed.
	handle("POST /commands/comment-on-screen", need(designs, view), command(anyBody[contracts.CommentOnScreenCommand], s.CommentOnScreen))
	handle("POST /commands/change-screen-comment", need(designs, view), command(anyBody[contracts.ChangeScreenCommentCommand], s.ChangeScreenComment))
	handle("POST /commands/request-screen-change", need(designs, edit), command(anyBody[contracts.RequestScreenChangeCommand], s.RequestScreenChange))
	handle("POST /commands/ask-designer", need(designs, edit), command(anyBody[contracts.AskDesignerCommand], s.AskDesigner))
	handle("POST /commands/change-screen-text", need(designs, edit), command(anyBody[contracts.ChangeScreenTextCommand], s.ChangeScreenText))
	handle("POST /commands/undo-drawing", need(designs, edit), command(anyBody[contracts.UndoDrawingCommand], s.UndoDrawing))
	handle("GET /designs/writes", need(designs, edit), func(w http.ResponseWriter, _ *http.Request) {
		found, err := s.DesignWrites()
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /ideas/{id}/design-chat", func(who access.Asker, r *http.Request) error {
		if err := who.Need(designs, view, false); err != nil {
			return err
		}
		return who.See(contracts.ObjectKindIdea, r.PathValue("id"))
	}, func(w http.ResponseWriter, r *http.Request) {
		found, err := s.DesignChat(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /screens/{id}", need(designs, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Screen(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /commands/hand-in", byToken, runner(s.HandIn))
	handle("POST /commands/ask", byToken, runner(s.Ask))
	handle("POST /commands/blocked", byToken, runner(s.Blocked))
	handle("POST /commands/broke-off", byToken, runner(s.BrokeOff))

	handle("POST /jobs/take", byToken, a.takeJob)
	handle("POST /jobs/{id}/renew", byToken, in(http.StatusOK, anyBody[contracts.RenewJob],
		func(r *http.Request, body contracts.RenewJob) (contracts.JobKept, error) {
			return s.Renew(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
		}))
	handle("POST /jobs/{id}/material", byToken, in(http.StatusOK, anyBody[contracts.ToolsHere],
		func(r *http.Request, body contracts.ToolsHere) (contracts.JobMaterial, error) {
			return s.Material(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
		}))
	handle("POST /jobs/{id}/messages", func(who access.Asker, r *http.Request) error {
		return who.Steer(contracts.ObjectKindJob, r.PathValue("id"))
	}, in(http.StatusOK, anyBody[contracts.NewJobMessage], func(r *http.Request, body contracts.NewJobMessage) (contracts.Job, error) {
		return s.Message(r.Context(), person(r), r.PathValue("id"), body)
	}))
	handle("GET /jobs/{id}/file", byToken, a.jobFile)
	handle("POST /jobs/{id}/briefings", byToken, in(http.StatusOK, anyBody[contracts.NewBriefing],
		func(r *http.Request, body contracts.NewBriefing) (contracts.Briefing, error) {
			return s.KeepBriefing(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
		}))
	// Whoever sees the runs of an item reads what its agents were told and did.
	watches := func(who access.Asker, r *http.Request) error {
		if err := who.Need(contracts.FeatureRunning, view, false); err != nil {
			return err
		}
		return who.See(contracts.ObjectKindJob, r.PathValue("id"))
	}
	handle("GET /jobs/{id}/briefings", watches, func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Briefings(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /jobs/{id}/checkpoints", byToken, in(http.StatusOK, anyBody[contracts.NewCheckpoint],
		func(r *http.Request, body contracts.NewCheckpoint) (contracts.Checkpoint, error) {
			return s.KeepCheckpoint(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
		}))
	handle("POST /jobs/{id}/steps", byToken, in(http.StatusOK, anyBody[contracts.NewRunSteps],
		func(r *http.Request, body contracts.NewRunSteps) (contracts.RunStepsKept, error) {
			return s.KeepSteps(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
		}))
	handle("GET /jobs/{id}/steps", watches, a.steps)
	handle("GET /runs/{id}", watches, func(w http.ResponseWriter, r *http.Request) {
		found, err := s.RunDetail(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /jobs/{id}/hand-off", func(who access.Asker, r *http.Request) error {
		return who.Steer(contracts.ObjectKindJob, r.PathValue("id"))
	}, func(w http.ResponseWriter, r *http.Request) {
		found, err := s.HandOffChoices(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /providers", need(contracts.FeatureSettings, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Providers(person(r))
		answer(w, http.StatusOK, found, err)
	})
	for method, asked := range map[string]bool{"PUT": true, "DELETE": false} {
		handle(method+" /providers/{key}/reminders/{personId}", need(contracts.FeatureSettings, edit), func(w http.ResponseWriter, r *http.Request) {
			found, err := s.RemindToSignIn(r.Context(), person(r), r.PathValue("key"), r.PathValue("personId"), asked)
			answer(w, http.StatusOK, found, err)
		})
	}
	handle("GET /provider-rules", need(contracts.FeatureSettings, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.ProviderRules()
		answer(w, http.StatusOK, found, err)
	})
	handle("PUT /provider-rules", need(contracts.FeatureSettings, edit), in(http.StatusOK, anyBody[contracts.ProviderRules],
		func(r *http.Request, body contracts.ProviderRules) (contracts.ProviderRules, error) {
			return s.SetProviderRules(r.Context(), person(r), body)
		}))
	// Everybody works by a strategy and sees its name. Which apps follow it is
	// for those who see the settings.
	handle("GET /strategies", everybody, func(w http.ResponseWriter, r *http.Request) {
		settings := asker(r).Need(contracts.FeatureSettings, view, false) == nil
		found, err := s.Strategies(settings)
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /strategies", need(contracts.FeatureSettings, edit), in(http.StatusOK, anyBody[contracts.StrategyCopy],
		func(r *http.Request, body contracts.StrategyCopy) (contracts.StrategyList, error) {
			return s.CopyStrategy(r.Context(), person(r), body)
		}))
	handle("PUT /strategies/{key}", need(contracts.FeatureSettings, edit), in(http.StatusOK, anyBody[contracts.Strategy],
		func(r *http.Request, body contracts.Strategy) (contracts.StrategyList, error) {
			return s.ChangeStrategy(r.Context(), person(r), r.PathValue("key"), body)
		}))
	handle("DELETE /strategies/{key}", need(contracts.FeatureSettings, edit), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.DeleteStrategy(r.Context(), person(r), r.PathValue("key"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /strategies/{key}/reset", need(contracts.FeatureSettings, edit), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.ResetStrategy(r.Context(), person(r), r.PathValue("key"))
		answer(w, http.StatusOK, found, err)
	})
	handle("PUT /default-strategy", need(contracts.FeatureSettings, edit), in(http.StatusOK, anyBody[contracts.StrategyChoice],
		func(r *http.Request, body contracts.StrategyChoice) (contracts.StrategyList, error) {
			return s.SetDefaultStrategy(r.Context(), person(r), body.Strategy)
		}))
	handle("GET /apps/details", need(contracts.FeatureSettings, view), func(w http.ResponseWriter, _ *http.Request) {
		found, err := s.AppDetails()
		answer(w, http.StatusOK, found, err)
	})
	handle("PUT /apps/{id}", need(contracts.FeatureSettings, edit), change(anyBody[contracts.AppChange], s.ChangeApp))
	handle("GET /apps/{id}/ai-team", anyPartOfAgents, func(w http.ResponseWriter, r *http.Request) {
		found, err := s.AiTeam(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	// Each part of the change is asked about where it is worked out.
	handle("PUT /apps/{id}/ai-team", anyPartOfAgents, in(http.StatusOK, anyBody[contracts.AiTeamChange],
		func(r *http.Request, body contracts.AiTeamChange) (contracts.AiTeam, error) {
			return s.SetAiTeam(r.Context(), asker(r), r.PathValue("id"), body)
		}))
	handle("POST /apps/{id}/ai-team/price", need(contracts.FeatureCosts, view), in(http.StatusOK, anyBody[contracts.AiTeamChange],
		func(r *http.Request, body contracts.AiTeamChange) (contracts.TeamPrice, error) {
			return s.PriceAiTeam(asker(r), r.PathValue("id"), body)
		}))
	// A draft holds instructions, so whoever makes one can read them.
	handle("POST /apps/{id}/agents", need(contracts.FeatureInstr, view), in(http.StatusOK, anyBody[contracts.NewAgent],
		func(r *http.Request, body contracts.NewAgent) (contracts.TeamAgent, error) {
			return s.MakeAgent(r.Context(), asker(r), r.PathValue("id"), body)
		}))
	handle("DELETE /apps/{id}/agents/{key}", need(contracts.FeatureInstr, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.ThrowAgentAway(r.Context(), asker(r), r.PathValue("id"), r.PathValue("key"))
		answer(w, http.StatusOK, found, err)
	})
	// Who may add it is asked where it is added. Others only ask for it.
	handle("POST /apps/{id}/agents/{key}/add", need(contracts.FeatureInstr, view), in(http.StatusOK, anyBody[contracts.DraftAgent],
		func(r *http.Request, body contracts.DraftAgent) (contracts.AiTeam, error) {
			return s.AddAgent(r.Context(), asker(r), r.PathValue("id"), r.PathValue("key"), body)
		}))
	handle("POST /apps/{id}/ai-team/words", need(contracts.FeatureInstr, view), in(http.StatusOK, anyBody[contracts.AboutInstructions],
		func(r *http.Request, body contracts.AboutInstructions) (contracts.Message, error) {
			return s.AskAboutInstructions(r.Context(), asker(r), r.PathValue("id"), body)
		}))
	handle("GET /apps/{id}/knowledge", need(contracts.FeatureKnowledge, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Knowledge(asker(r), r.PathValue("id"), r.URL.Query().Get("find"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /apps/{id}/knowledge/folders", need(contracts.FeatureKnowledge, edit), in(http.StatusOK, anyBody[contracts.NewFolder],
		func(r *http.Request, body contracts.NewFolder) (contracts.KnowledgeTree, error) {
			return s.MakeFolder(r.Context(), asker(r), r.PathValue("id"), body)
		}))
	handle("PUT /apps/{id}/knowledge/folders/{folderId}", need(contracts.FeatureKnowledge, edit), in(http.StatusOK, anyBody[contracts.FolderChange],
		func(r *http.Request, body contracts.FolderChange) (contracts.KnowledgeTree, error) {
			return s.ChangeFolder(r.Context(), asker(r), r.PathValue("id"), r.PathValue("folderId"), body)
		}))
	handle("GET /apps/{id}/knowledge/pages/{pageId}", need(contracts.FeatureKnowledge, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Page(asker(r), r.PathValue("id"), r.PathValue("pageId"))
		answer(w, http.StatusOK, found, err)
	})
	// Its owner decides too, so who may is asked where it is decided.
	handle("PUT /apps/{id}/knowledge/pages/{pageId}/read", need(contracts.FeatureKnowledge, view), in(http.StatusOK, anyBody[contracts.PageDraftAnswer],
		func(r *http.Request, body contracts.PageDraftAnswer) (contracts.KnowledgeTree, error) {
			return s.AnswerPageDraft(r.Context(), asker(r), r.PathValue("id"), r.PathValue("pageId"), body)
		}))
	handle("POST /apps/{id}/knowledge/pages/{pageId}/comments", need(contracts.FeatureKnowledge, view), in(http.StatusOK, anyBody[contracts.NewPageComment],
		func(r *http.Request, body contracts.NewPageComment) (contracts.PageView, error) {
			return s.CommentOnPage(r.Context(), asker(r), r.PathValue("id"), r.PathValue("pageId"), body)
		}))
	handle("DELETE /apps/{id}/knowledge/pages/{pageId}/comments/{commentId}", need(contracts.FeatureKnowledge, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.DeletePageComment(r.Context(), asker(r), r.PathValue("id"), r.PathValue("pageId"), r.PathValue("commentId"))
		answer(w, http.StatusOK, found, err)
	})
	handle("PUT /apps/{id}/knowledge/gaps/{gapId}", need(contracts.FeatureKnowledge, edit), in(http.StatusOK, anyBody[contracts.GapChange],
		func(r *http.Request, body contracts.GapChange) (contracts.KnowledgeTree, error) {
			return s.ChangeGap(r.Context(), asker(r), r.PathValue("id"), r.PathValue("gapId"), body)
		}))
	// Who was asked to write it may let an agent do so.
	handle("POST /apps/{id}/knowledge/gaps/{gapId}/draft", need(contracts.FeatureKnowledge, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.DraftGap(r.Context(), asker(r), r.PathValue("id"), r.PathValue("gapId"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /apps/{id}/skills", need(contracts.FeatureSkills, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Skills(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /apps/{id}/skills", need(contracts.FeatureSkills, edit), in(http.StatusOK, anyBody[contracts.NewSkill],
		func(r *http.Request, body contracts.NewSkill) (contracts.SkillPage, error) {
			return s.MakeSkill(r.Context(), asker(r), r.PathValue("id"), body)
		}))
	handle("POST /apps/{id}/skills/words", need(contracts.FeatureSkills, edit), in(http.StatusOK, anyBody[contracts.AboutSkill],
		func(r *http.Request, body contracts.AboutSkill) (contracts.Message, error) {
			return s.AskAboutSkill(r.Context(), asker(r), r.PathValue("id"), body)
		}))
	handle("GET /apps/{id}/skills/{key}", need(contracts.FeatureSkills, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Skill(asker(r), r.PathValue("id"), r.PathValue("key"))
		answer(w, http.StatusOK, found, err)
	})
	handle("PUT /apps/{id}/skills/{key}", need(contracts.FeatureSkills, edit), in(http.StatusOK, anyBody[contracts.SkillChange],
		func(r *http.Request, body contracts.SkillChange) (contracts.SkillPage, error) {
			return s.ChangeSkill(r.Context(), asker(r), r.PathValue("id"), r.PathValue("key"), body)
		}))
	handle("PUT /apps/{id}/skills/{key}/off", need(contracts.FeatureSkills, edit), in(http.StatusOK, anyBody[contracts.SkillSwitch],
		func(r *http.Request, body contracts.SkillSwitch) (contracts.SkillPage, error) {
			return s.SwitchSkill(r.Context(), asker(r), r.PathValue("id"), r.PathValue("key"), body)
		}))
	handle("DELETE /apps/{id}/skills/{key}", need(contracts.FeatureSkills, edit), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.DeleteSkill(r.Context(), asker(r), r.PathValue("id"), r.PathValue("key"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /apps/{id}/tool-rules", need(contracts.FeatureSettings, view), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.ToolRules(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("PUT /apps/{id}/tool-rules", need(contracts.FeatureSettings, edit), in(http.StatusOK, anyBody[contracts.ToolRulesChange],
		func(r *http.Request, body contracts.ToolRulesChange) (contracts.ToolRules, error) {
			return s.SetToolRules(r.Context(), person(r), r.PathValue("id"), body)
		}))
	handle("PUT /apps/{id}/archived", need(contracts.FeatureSettings, edit), change(anyBody[contracts.ArchiveApp], s.ArchiveApp))
	handle("POST /apps/{id}/repositories", need(contracts.FeatureSettings, edit), change(anyBody[contracts.MoreRepositories], s.AddRepositories))
	handle("PUT /apps/{id}/repositories/{repositoryId}", need(contracts.FeatureSettings, edit), in(http.StatusOK, anyBody[contracts.RepositoryChange],
		func(r *http.Request, body contracts.RepositoryChange) (contracts.AppDetails, error) {
			return s.ChangeRepository(r.Context(), person(r), r.PathValue("id"), r.PathValue("repositoryId"), body)
		}))
	handle("DELETE /apps/{id}/repositories/{repositoryId}", need(contracts.FeatureSettings, edit), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.TakeOutRepository(r.Context(), person(r), r.PathValue("id"), r.PathValue("repositoryId"))
		answer(w, http.StatusOK, found, err)
	})
	handle("PUT /apps/{id}/calls", need(contracts.FeatureSettings, edit), change(anyBody[contracts.CallsChange], s.ChangeCalls))
	handle("PUT /apps/{id}/repositories/{repositoryId}/test-environment", need(contracts.FeatureSettings, edit), in(http.StatusOK, anyBody[contracts.TestAddress],
		func(r *http.Request, body contracts.TestAddress) (contracts.AppDetails, error) {
			return s.NameTestEnvironment(r.Context(), person(r), r.PathValue("id"), r.PathValue("repositoryId"), &body.Address)
		}))
	handle("DELETE /apps/{id}/repositories/{repositoryId}/test-environment", need(contracts.FeatureSettings, edit), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.NameTestEnvironment(r.Context(), person(r), r.PathValue("id"), r.PathValue("repositoryId"), nil)
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /app-requests", everybody, in(http.StatusOK, anyBody[contracts.AppRequest],
		func(r *http.Request, body contracts.AppRequest) (contracts.Decision, error) {
			return s.RequestApp(r.Context(), asker(r), body)
		}))
	handle("PUT /apps/{id}/strategy", need(contracts.FeatureSettings, edit), in(http.StatusOK, anyBody[contracts.StrategyChoice],
		func(r *http.Request, body contracts.StrategyChoice) (contracts.StrategyList, error) {
			return s.MoveApp(r.Context(), person(r), r.PathValue("id"), body.Strategy)
		}))
	handle("POST /jobs/{id}/pictures", byToken, a.keepPicture)
	handle("GET /tickets/{id}/checks", see(ticket), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Checks(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /tickets/{id}/checks/pictures/{picture}", see(ticket), func(w http.ResponseWriter, r *http.Request) {
		one, content, err := s.OpenPicture(r.PathValue("id"), r.PathValue("picture"))
		sendFile(w, one, content, err)
	})
	handle("POST /commands/run-checks", byBody, command(func(who access.Asker, c contracts.RunChecksCommand) error {
		return who.Change(ticket, c.TicketId)
	}, s.RunChecks))
	// The service asks who may: the owner of the ticket, and who decides about it.
	handle("POST /commands/check-by-hand", byBody, command(func(who access.Asker, c contracts.CheckByHandCommand) error {
		return who.See(contracts.ObjectKindCheck, c.CheckId)
	}, s.CheckByHand))
	// The service asks for more where not everybody who may change a ticket may.
	handle("POST /commands/comment", byBody, command(func(who access.Asker, c contracts.CommentCommand) error {
		return who.Change(ticket, c.TicketId)
	}, s.Comment))
	handle("POST /commands/settle-finding", byBody, command(func(who access.Asker, c contracts.SettleFindingCommand) error {
		return who.Change(ticket, c.TicketId)
	}, s.SettleFinding))
	handle("POST /commands/change-rules", byBody, command(func(who access.Asker, c contracts.ChangeRulesCommand) error {
		return who.See(ticket, c.TicketId)
	}, s.ChangeRules))
	// Who may decide about the conflict may also try a result.
	handle("POST /commands/check-conflict", byBody, command(func(who access.Asker, c contracts.CheckConflictCommand) error {
		return who.See(ticket, c.TicketId)
	}, s.CheckConflict))
	// What a person tries runs on their own computer, and only they see it.
	handle("GET /tickets/{id}/open", see(ticket), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Opening(person(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /tickets/{id}/open", see(ticket), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.OpenResult(person(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /tickets/{id}/open/message", see(ticket), func(w http.ResponseWriter, r *http.Request) {
		var body contracts.PlayMessage
		if err := decode(w, r, &body); err != nil {
			fail(w, err)
			return
		}
		found, err := s.PlayMessage(person(r), r.PathValue("id"), body)
		answer(w, http.StatusOK, found, err)
	})
	handle("DELETE /tickets/{id}/open", see(ticket), func(w http.ResponseWriter, r *http.Request) {
		s.CloseResult(person(r), r.PathValue("id"))
		w.WriteHeader(http.StatusNoContent)
	})
	handle("POST /openings/take", everybody, func(w http.ResponseWriter, r *http.Request) {
		work := s.TakeOpening(person(r))
		if work == nil {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		reply(w, http.StatusOK, work)
	})
	handle("PUT /openings/{id}/report", everybody, func(w http.ResponseWriter, r *http.Request) {
		var body contracts.OpeningReport
		if err := decode(w, r, &body); err != nil {
			fail(w, err)
			return
		}
		if err := s.ReportOpening(person(r), r.PathValue("id"), body); err != nil {
			fail(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	handle("GET /tickets/{id}/changes", see(ticket), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Changes(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /tickets/{id}/changes/file", see(ticket), a.changedFile)
	handle("GET /tickets/{id}/conflict", see(ticket), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Conflict(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})

	attached := func(wanted contracts.Level) gate {
		return func(who access.Asker, r *http.Request) error {
			kind, id, err := place(r)
			if err != nil {
				return err
			}
			return who.Attached(kind, id, wanted)
		}
	}
	const attachment = contracts.ObjectKindAttachment
	handle("GET /attachments", attached(view), a.attachments)
	handle("POST /attachments", attached(edit), a.attachFile)
	handle("POST /attachments/link", byBody, create(func(who access.Asker, body contracts.NewLink) error {
		return who.Attached(body.ItemKind, body.ItemId, edit)
	}, s.AttachLink))
	// The service asks for the new item too, when it is moved to one.
	handle("PATCH /attachments/{id}", mayChange(attachment), change(anyBody[contracts.AttachmentChange], s.ChangeAttachment))
	handle("DELETE /attachments/{id}", mayChange(attachment), a.removeAttachment)
	handle("GET /attachments/{id}/file", see(attachment), a.attachedFile)

	const (
		chat    = contracts.ObjectKindChat
		message = contracts.ObjectKindMessage
	)
	handle("GET /chats", filtered, func(w http.ResponseWriter, r *http.Request) {
		own, err := s.Chats(person(r))
		answer(w, http.StatusOK, own, err)
	})
	// Everybody may write to themselves. In an app the chat stays theirs too.
	handle("POST /chats", everybody, create(anyBody[contracts.NewChat], s.CreateChat))
	handle("GET /chats/{id}", see(chat), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Chat(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("PATCH /chats/{id}", mayChange(chat), change(anyBody[contracts.ChatChange], s.ChangeChat))
	handle("DELETE /chats/{id}", mayChange(chat), func(w http.ResponseWriter, r *http.Request) {
		if err := s.DeleteChat(r.Context(), person(r), r.PathValue("id")); err != nil {
			fail(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	handle("GET /chats/{id}/messages", see(chat), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Messages(r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /chats/{id}/messages", mayChange(chat), in(http.StatusCreated, anyBody[contracts.NewMessage],
		func(r *http.Request, body contracts.NewMessage) (contracts.Message, error) {
			return s.Write(r.Context(), person(r), r.PathValue("id"), body)
		}))
	handle("PATCH /messages/{id}", mayChange(message), change(anyBody[contracts.MessageChange], s.ChangeMessage))
	handle("POST /chats/{id}/move", mayChange(chat), change(anyBody[contracts.MoveChat], s.MoveChat))
	pressed := func(do func(context.Context, contracts.Person, string) (contracts.Message, error)) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			one, err := do(r.Context(), person(r), r.PathValue("id"))
			answer(w, http.StatusOK, one, err)
		}
	}
	handle("POST /messages/{id}/stop", mayChange(message), pressed(s.StopMessage))
	handle("POST /messages/{id}/again", mayChange(message), pressed(s.ReadAgain))
	handle("POST /messages/{id}/wish", mayChange(message), change(anyBody[contracts.WishAnswer], s.AnswerWish))
	// The service looks only at messages of the person who asks.
	handle("POST /messages/take", everybody, a.takeMessage)
	handle("GET /messages/waiting", everybody, func(w http.ResponseWriter, r *http.Request) {
		waiting, err := s.MessageWaits(person(r))
		answer(w, http.StatusOK, contracts.MessageWaits{Waiting: waiting}, err)
	})
	handle("PUT /messages/{id}/progress", mayChange(message), func(w http.ResponseWriter, r *http.Request) {
		var body contracts.ReadSoFar
		err := decode(w, r, &body)
		if err == nil {
			err = s.ReportReading(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
		}
		if err != nil {
			fail(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	handle("POST /messages/{id}/answer", mayChange(message), in(http.StatusOK, anyBody[contracts.MessageAnswer],
		func(r *http.Request, body contracts.MessageAnswer) (contracts.Message, error) {
			return s.AnswerMessage(r.Context(), person(r), r.PathValue("id"), r.Header.Get("Job-Token"), body)
		}))

	handle("GET /documents", filtered, ofItem(a, func(d *contracts.Document) { d.Content, d.Parts = nil, nil }))
	handle("GET /documents/{id}", see(document), func(w http.ResponseWriter, r *http.Request) {
		found, err := s.Document(asker(r), r.PathValue("id"))
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /documents/{id}/versions", see(document), byID(s.Versions))
	handle("GET /documents/{id}/versions/{version}", see(document), func(w http.ResponseWriter, r *http.Request) {
		version, err := strconv.Atoi(r.PathValue("version"))
		if err != nil {
			fail(w, invalid("Name the version with its number."))
			return
		}
		found, err := s.Version(r.PathValue("id"), version)
		answer(w, http.StatusOK, found, err)
	})
	handle("GET /documents/{id}/comments", see(document), byID(s.DocumentComments))
	handle("GET /documents/{id}/suggestions", see(document), byID(s.Suggestions))
	// The service leaves out what the person may not read.
	handle("GET /documents/filed", filtered, func(w http.ResponseWriter, r *http.Request) {
		found, err := s.FiledDocuments(asker(r))
		answer(w, http.StatusOK, found, err)
	})
	handle("POST /documents/filed", byBody, in(http.StatusOK, anyBody[contracts.FiledReport],
		func(r *http.Request, body contracts.FiledReport) ([]contracts.FiledDocument, error) {
			return s.ReportFiled(r.Context(), person(r), asker(r), body)
		}))
	handle("GET /decisions", filtered, ofItem[contracts.Decision](a, nil))
	handle("GET /decisions/{id}", see(contracts.ObjectKindDecision), one[contracts.Decision](a))
	handle("GET /stage-runs", filtered, ofItem[contracts.StageRun](a, nil))
}
