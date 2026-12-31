package api

import (
	"context"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/transfer"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// carriedWithin is how long the way of one file or of all entries may take.
const carriedWithin = time.Hour

// MoveWith lets the organisation move to a team server and back.
func (a *API) MoveWith(t *transfer.Transfer) { a.transfer = t }

func general(a *API, r *http.Request) (contracts.General, error) {
	found, err := a.work.General()
	if err != nil {
		return found, err
	}
	found.Ways, err = a.identity.Ways()
	return found, err
}

func (a *API) moveRoutes(handle func(string, gate, http.HandlerFunc), settings gate) {
	s := a.work
	generalNow := func(w http.ResponseWriter, r *http.Request, err error) {
		var found contracts.General
		if err == nil {
			found, err = general(a, r)
		}
		answer(w, http.StatusOK, found, err)
	}
	handle("GET /organisation", settings, func(w http.ResponseWriter, r *http.Request) { generalNow(w, r, nil) })
	// The service asks who may change it, so that nobody loses the right in between.
	handle("PATCH /organisation", everybody, func(w http.ResponseWriter, r *http.Request) {
		var body contracts.OrganisationChange
		err := decode(w, r, &body)
		if err == nil {
			err = s.ChangeOrganisation(r.Context(), person(r), body)
		}
		generalNow(w, r, err)
	})
	handle("DELETE /organisation", everybody, nothing(func(r *http.Request, body contracts.OrganisationDeletion) error {
		return a.transfer.DeleteOrganisation(r.Context(), person(r), body.Name)
	}))
	handle("POST /organisation/offer", everybody, func(w http.ResponseWriter, r *http.Request) {
		var body contracts.OwnerOffer
		err := decode(w, r, &body)
		if err == nil {
			err = s.OfferOwnership(r.Context(), person(r), body.PersonId)
		}
		generalNow(w, r, err)
	})
	handle("DELETE /organisation/offer", everybody, func(w http.ResponseWriter, r *http.Request) {
		generalNow(w, r, s.TakeBackOwnership(r.Context(), person(r)))
	})
	handle("POST /organisation/offer/answer", everybody, nothing(func(r *http.Request, body contracts.OwnerAnswer) error {
		return s.AnswerOwnership(r.Context(), person(r), body.Accepts)
	}))
	handle("GET /organisation/export", everybody, func(w http.ResponseWriter, r *http.Request) {
		if err := s.MayExport(person(r)); err != nil {
			fail(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		if err := s.Export(r.Context(), w); err != nil {
			// The status is sent already. A connection that breaks says it.
			panic(http.ErrAbortHandler)
		}
	})

	now := func(w http.ResponseWriter, move contracts.Move, err error) { answer(w, http.StatusOK, move, err) }
	handle("GET /move", settings, func(w http.ResponseWriter, _ *http.Request) { now(w, a.transfer.Now(), nil) })
	handle("POST /move", everybody, in(http.StatusOK, anyBody[contracts.MoveStart],
		func(r *http.Request, body contracts.MoveStart) (contracts.Move, error) {
			return a.transfer.BeginMove(r.Context(), person(r), body)
		}))
	handle("DELETE /move", everybody, func(w http.ResponseWriter, r *http.Request) {
		move, err := a.transfer.BreakOffMove(r.Context(), person(r))
		now(w, move, err)
	})
	handle("POST /move/sign-in", everybody, in(http.StatusOK, anyBody[contracts.MoveSignIn],
		func(r *http.Request, body contracts.MoveSignIn) (contracts.MovePage, error) {
			if err := a.transfer.OnlyOwner(person(r)); err != nil {
				return contracts.MovePage{}, err
			}
			return a.transfer.ProveSignIn(r.Context(), body.Way)
		}))
	handle("POST /move/sign-in/finish", everybody, in(http.StatusOK, anyBody[contracts.MoveLink],
		func(r *http.Request, body contracts.MoveLink) (contracts.Move, error) {
			if err := a.transfer.OnlyOwner(person(r)); err != nil {
				return contracts.Move{}, err
			}
			return a.transfer.ProvenSignIn(r.Context(), body.Link)
		}))
	handle("POST /move/finish", everybody, func(w http.ResponseWriter, r *http.Request) {
		move, err := a.transfer.Now(), a.transfer.OnlyOwner(person(r))
		if err == nil {
			move, err = a.transfer.FinishMove(r.Context())
		}
		now(w, move, err)
	})
	handle("POST /move/back", everybody, func(w http.ResponseWriter, _ *http.Request) {
		fail(w, &contracts.Refusal{Code: contracts.ErrorCodeWrongStep, Message: "The app works on this computer already."})
	})
	handle("DELETE /move/old-data", everybody, func(w http.ResponseWriter, r *http.Request) {
		move, err := a.transfer.DeleteOldData(r.Context(), person(r))
		now(w, move, err)
	})

	handle("POST /departure", everybody, func(w http.ResponseWriter, r *http.Request) {
		started, err := a.transfer.BeginDeparture(r.Context(), person(r))
		answer(w, http.StatusCreated, started, err)
	})
	leaves := func(do func(*http.Request, string) (contracts.ArrivalNow, error)) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			var found contracts.ArrivalNow
			err := a.transfer.OnlyOwner(person(r))
			if err == nil {
				found, err = do(r, moveToken(r))
			}
			answer(w, http.StatusOK, found, err)
		}
	}
	handle("GET /departure", everybody, leaves(func(_ *http.Request, token string) (contracts.ArrivalNow, error) { return a.transfer.Departure(token) }))
	handle("DELETE /departure", everybody, leaves(func(r *http.Request, token string) (contracts.ArrivalNow, error) {
		return a.transfer.BreakOffDeparture(r.Context(), token)
	}))
	handle("POST /departure/finish", everybody, leaves(func(_ *http.Request, token string) (contracts.ArrivalNow, error) {
		return a.transfer.FinishDeparture(token)
	}))
	handle("GET /departure/records", everybody, func(w http.ResponseWriter, r *http.Request) {
		err := a.transfer.OnlyOwner(person(r))
		if err == nil {
			_, err = a.transfer.Departure(moveToken(r))
		}
		if err != nil {
			fail(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		if err := a.transfer.TakeRecords(r.Context(), moveToken(r), w); err != nil {
			panic(http.ErrAbortHandler)
		}
	})
	handle("GET /departure/files/{id}", everybody, func(w http.ResponseWriter, r *http.Request) {
		if err := a.transfer.OnlyOwner(person(r)); err != nil {
			fail(w, err)
			return
		}
		file, fingerprint, err := a.transfer.TakeFile(moveToken(r), r.PathValue("id"))
		if err != nil {
			fail(w, missing(err))
			return
		}
		defer func() { _ = file.Close() }()
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set(transfer.FingerprintHeader, fingerprint)
		_, _ = io.Copy(w, file)
	})
}

func moveToken(r *http.Request) string { return r.Header.Get(transfer.TokenHeader) }

// arrivalRoutes need no session: nobody can have one on an empty server.
func (a *API) arrivalRoutes() {
	do := a.mux.HandleFunc
	do("POST /arrival", in(http.StatusCreated, anyBody[contracts.ArrivalStart],
		func(r *http.Request, body contracts.ArrivalStart) (contracts.ArrivalStarted, error) {
			return a.transfer.BeginArrival(context.WithoutCancel(r.Context()), body)
		}))
	do("GET /arrival", func(w http.ResponseWriter, r *http.Request) {
		found, err := a.transfer.Arrival(moveToken(r))
		answer(w, http.StatusOK, found, err)
	})
	do("DELETE /arrival", func(w http.ResponseWriter, r *http.Request) {
		found, err := a.transfer.BreakOffArrival(r.Context(), moveToken(r))
		answer(w, http.StatusOK, found, err)
	})
	do("PUT /arrival/files/{id}", func(w http.ResponseWriter, r *http.Request) {
		// Nobody without the token of the move gets more time.
		if _, err := a.transfer.Arrival(moveToken(r)); err != nil {
			fail(w, err)
			return
		}
		_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(carriedWithin))
		wasDone(w, missing(a.transfer.BringFile(r.Context(), moveToken(r), r.PathValue("id"), r.Header.Get(transfer.FingerprintHeader), r.Body)))
	})
	do("PUT /arrival/records", func(w http.ResponseWriter, r *http.Request) {
		if _, err := a.transfer.Arrival(moveToken(r)); err != nil {
			fail(w, err)
			return
		}
		_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(carriedWithin))
		var sums store.Sums
		sums, err := a.transfer.BringRecords(r.Context(), moveToken(r), r.Body)
		answer(w, http.StatusOK, sums, err)
	})
	do("POST /arrival/finish", func(w http.ResponseWriter, r *http.Request) {
		found, err := a.transfer.Arrival(moveToken(r))
		if err == nil {
			// Who has signed in here has proven that they can.
			who, _, ok, unknown := a.work.SignedIn(r.Context(), tokenOf(r))
			switch {
			case unknown != nil:
				err = unknown
			case !ok:
				err = &contracts.Refusal{Code: contracts.ErrorCodeNotSignedIn, Message: "Sign in on the team server first."}
			default:
				found, err = a.transfer.FinishArrival(r.Context(), moveToken(r), who)
			}
		}
		answer(w, http.StatusOK, found, err)
	})
	do("POST /sign-in/code", in(http.StatusOK, anyBody[contracts.SignInCode],
		func(r *http.Request, body contracts.SignInCode) (contracts.SignedIn, error) {
			return a.transfer.LetIn(r.Context(), body)
		}))
}

// missing is for a file that is not there.
func missing(err error) error {
	if errors.Is(err, fs.ErrNotExist) {
		return store.ErrNotFound
	}
	return err
}

// Answer writes an answer or an error, for what stands in front of a server.
func Answer(w http.ResponseWriter, status int, body any, err error) { answer(w, status, body, err) }
