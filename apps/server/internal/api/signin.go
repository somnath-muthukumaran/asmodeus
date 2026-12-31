package api

import (
	"errors"
	"html"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/notify"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

type sessionKey struct{}

// session is the one that the request came with.
func session(r *http.Request) store.Session {
	one, _ := r.Context().Value(sessionKey{}).(store.Session)
	return one
}

// NotifyWith lets emails be sent. Without it only the app tells people.
func (a *API) NotifyWith(tells *notify.Notify) { a.notify = tells }

// SignInWith lets people sign in. Without it nobody can.
func (a *API) SignInWith(ways *identity.Identity) { a.identity = ways }

// noSession are the addresses that need no session.
func noSession(r *http.Request) bool {
	if r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/shown/") || r.URL.Path == "/arrival" || strings.HasPrefix(r.URL.Path, "/arrival/") {
		return true
	}
	return slices.Contains([]string{"GET /health", "GET /sign-in", "POST /sign-in", "POST /sign-in/finish", "POST /sign-in/code", "GET /sign-in/back", "GET /sign-in/link", "GET /open"},
		r.Method+" "+r.URL.Path)
}

// beforeJoining are the addresses for a person who is only invited.
func beforeJoining(r *http.Request) bool {
	first, _, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/"), "/")
	return first == "invitations" || first == "computers"
}

func (a *API) signInRoutes() {
	do := a.mux.HandleFunc
	do("GET /sign-in", func(w http.ResponseWriter, _ *http.Request) {
		ways, err := a.identity.Ways()
		answer(w, http.StatusOK, ways, err)
	})
	do("POST /sign-in", in(http.StatusCreated, anyBody[contracts.SignInStart],
		func(r *http.Request, body contracts.SignInStart) (contracts.SignInStarted, error) {
			return a.identity.Start(r.Context(), body)
		}))
	do("POST /sign-in/finish", in(http.StatusOK, anyBody[contracts.SignInFinish],
		func(r *http.Request, body contracts.SignInFinish) (contracts.SignedIn, error) {
			return a.identity.Finish(r.Context(), body)
		}))
	do("GET /sign-in/link", func(w http.ResponseWriter, r *http.Request) {
		link := r.URL.Query().Get("link")
		leadBack(w, link, a.identity.Link(link))
	})
	do("GET /sign-in/back", func(w http.ResponseWriter, r *http.Request) {
		link, err := a.identity.Back(r.Context(), r.URL.Query().Get("state"), r.URL.Query().Get("code"))
		leadBack(w, link, err)
	})
	do("GET /open", openPage)
	do("GET /invitations", func(w http.ResponseWriter, r *http.Request) {
		list, err := a.work.Invitations(person(r))
		answer(w, http.StatusOK, list, err)
	})
	do("POST /invitations/{id}", func(w http.ResponseWriter, r *http.Request) {
		var body contracts.InvitationAnswer
		err := decode(w, r, &body)
		if err == nil {
			err = a.work.AnswerInvitation(r.Context(), person(r), r.PathValue("id"), body)
		}
		done(w, err)
	})
	do("GET /computers", func(w http.ResponseWriter, r *http.Request) {
		list, err := a.work.Computers(person(r), session(r).ID)
		answer(w, http.StatusOK, list, err)
	})
	do("DELETE /computers", func(w http.ResponseWriter, r *http.Request) {
		done(w, a.work.SignOutElsewhere(r.Context(), person(r), session(r).ID))
	})
	do("DELETE /computers/{id}", func(w http.ResponseWriter, r *http.Request) {
		done(w, a.work.SignOut(r.Context(), person(r), r.PathValue("id")))
	})
}

func done(w http.ResponseWriter, err error) {
	if err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// leadBack brings a person who signs in from the browser to the app.
func leadBack(w http.ResponseWriter, link string, err error) {
	if err == nil {
		leadTo(w, http.StatusOK, "Go back to Asmodeus", "Your browser may ask if it may open the app. You are signed in there.",
			"/sign-in?"+url.Values{"link": {link}}.Encode())
		return
	}
	text := "Something went wrong. Go back to Asmodeus and try again."
	var no *contracts.Refusal
	if errors.As(err, &no) {
		text = no.Message
	} else {
		log.Printf("sign-in: %v", err)
	}
	leadTo(w, http.StatusConflict, "This did not work", text, "/sign-in")
}

// plainPage is a page of the app with nothing in it that could mean more. The
// app checks it once more.
var plainPage = regexp.MustCompile(`^(/[A-Za-z0-9_-][A-Za-z0-9._-]*)*/?(\?[A-Za-z0-9._-]+=[A-Za-z0-9._-]*(&[A-Za-z0-9._-]+=[A-Za-z0-9._-]*)*)?$`)

// openPage leads from an email to a page of the app.
func openPage(w http.ResponseWriter, r *http.Request) {
	page := r.URL.Query().Get("page")
	if !strings.HasPrefix(page, "/") || len(page) > 400 || !plainPage.MatchString(page) {
		page = "/"
	}
	leadTo(w, http.StatusOK, "Open Asmodeus", "Your browser may ask if it may open the app.", page)
}

// leadTo is a page in the browser that opens a page of the app, by itself when
// all is well.
func leadTo(w http.ResponseWriter, status int, title, text, page string) {
	next := html.EscapeString("asmodeus://open" + page)
	forward := ""
	if status == http.StatusOK {
		forward = `<meta http-equiv="refresh" content="0;url=` + next + `">`
	}
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, `<!doctype html><html lang="en"><head><meta charset="utf-8">`+forward+
		`<meta name="viewport" content="width=device-width"><title>Asmodeus</title>`+
		`<style>:root{color-scheme:light dark}body{font:16px/24px system-ui,sans-serif;max-width:26em;margin:15vh auto;padding:0 1em}</style></head>`+
		`<body><h1>`+title+`</h1><p>`+html.EscapeString(text)+`</p><p><a href="`+next+`">Open Asmodeus</a></p></body></html>`)
}
