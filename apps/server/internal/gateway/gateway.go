// Package gateway stands on the computer of a person whose organisation has a
// team server. The app and the runner speak only to it, as to a server of their
// own, and it passes everything on. The session of the person stays in here: no
// page ever has it.
package gateway

import (
	"bytes"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/api"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/transfer"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	finish = "/sign-in/finish"
	byCode = "/sign-in/code"
	// longestAnswer is far more than the answer about a session needs.
	longestAnswer = 1 << 16
)

// Gateway is the handler of all requests of the app.
type Gateway struct {
	secret, origin string
	// signedIn hears of a new session, and once more when the person has joined.
	signedIn func(session string)
	proxy    *httputil.ReverseProxy
	back     *transfer.Back

	mu      sync.Mutex
	session string
}

// New makes a gateway to the server at the address. secret is what the app and
// the runner say, session what an earlier sign-in left, or empty.
func New(address, secret, origin, session string, signedIn func(string)) (*Gateway, error) {
	if err := identity.CheckURL(address); err != nil {
		return nil, err
	}
	to, err := url.Parse(address)
	if err != nil {
		return nil, err
	}
	g := &Gateway{secret: secret, origin: origin, session: session, signedIn: signedIn}
	g.proxy = &httputil.ReverseProxy{
		Rewrite:        func(r *httputil.ProxyRequest) { r.SetURL(to); g.outgoing(r) },
		ModifyResponse: g.incoming,
		Transport: &http.Transport{
			Proxy:               http.ProxyFromEnvironment,
			DialContext:         (&net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
			TLSHandshakeTimeout: 10 * time.Second,
			IdleConnTimeout:     90 * time.Second,
			MaxIdleConnsPerHost: 16,
			ForceAttemptHTTP2:   true,
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			if !errors.Is(err, r.Context().Err()) {
				log.Printf("the team server does not answer: %v", withoutAddress(err))
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadGateway)
			_ = json.NewEncoder(w).Encode(contracts.Error{Code: contracts.ErrorCodeInternal, Message: "The team server does not answer."})
		},
	}
	return g, nil
}

// withoutAddress leaves out the address of an error, which can hold a link.
func withoutAddress(err error) error {
	var of *url.Error
	if errors.As(err, &of) {
		return of.Err
	}
	return err
}

func (g *Gateway) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if g.origin != "" && r.Header.Get("Origin") == g.origin {
		w.Header().Set("Access-Control-Allow-Origin", g.origin)
		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	if r.Method == http.MethodPost && (r.URL.Path == "/sign-in" || r.URL.Path == byCode) {
		if err := g.nameComputer(r); err != nil {
			http.Error(w, "This cannot be read.", http.StatusBadRequest)
			return
		}
	}
	if g.back != nil && strings.HasPrefix(r.URL.Path+"/", "/move/") {
		g.move(w, r)
		return
	}
	g.proxy.ServeHTTP(w, r)
}

// nameComputer says which computer signs in, by the name that the runner uses.
// A page cannot know it.
func (g *Gateway) nameComputer(r *http.Request) error {
	body, err := io.ReadAll(io.LimitReader(r.Body, longestAnswer))
	if err != nil {
		return err
	}
	said := map[string]any{}
	if err := json.Unmarshal(body, &said); err != nil {
		return err
	}
	if host, err := os.Hostname(); err == nil {
		if name, _, _ := strings.Cut(host, "."); name != "" {
			said["computer"] = name
		}
	}
	if body, err = json.Marshal(said); err != nil {
		return err
	}
	r.Body, r.ContentLength = io.NopCloser(bytes.NewReader(body)), int64(len(body))
	return nil
}

// outgoing puts the session in the place of the secret. Whoever does not know
// the secret is passed on as somebody without a session.
func (g *Gateway) outgoing(r *httputil.ProxyRequest) {
	said, _ := strings.CutPrefix(r.In.Header.Get("Authorization"), "Bearer ")
	socket := r.In.URL.Path == "/live" && r.In.Header.Get("Sec-WebSocket-Protocol") != ""
	if socket {
		for _, header := range r.In.Header.Values("Sec-WebSocket-Protocol") {
			for one := range strings.SplitSeq(header, ",") {
				if token, found := strings.CutPrefix(strings.TrimSpace(one), "bearer."); found {
					said = token
				}
			}
		}
		r.Out.Header.Set("Sec-WebSocket-Protocol", "asmodeus")
	}
	for _, name := range []string{"Authorization", "Cookie", "Origin", "Referer"} {
		r.Out.Header.Del(name)
	}
	if session := g.now(); session != "" && subtle.ConstantTimeCompare([]byte(said), []byte(g.secret)) == 1 {
		r.Out.Header.Set("Authorization", "Bearer "+session)
	}
	if r.In.URL.Path == finish || r.In.URL.Path == byCode {
		// The answer is read here.
		r.Out.Header.Del("Accept-Encoding")
	}
}

// MoveWith lets the data come back to this computer.
func (g *Gateway) MoveWith(back *transfer.Back) { g.back = back }

// Session is the one of the person on the team server, or empty.
func (g *Gateway) Session() string { return g.now() }

// move answers here: the team server does not know what is on this computer.
// Only the app may ask.
func (g *Gateway) move(w http.ResponseWriter, r *http.Request) {
	said, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	var move contracts.Move
	var err error
	switch {
	case subtle.ConstantTimeCompare([]byte(said), []byte(g.secret)) != 1:
		err = &contracts.Refusal{Code: contracts.ErrorCodeNotSignedIn, Message: "You are not signed in."}
	case r.Method == http.MethodGet && r.URL.Path == "/move":
		move = g.back.Now()
	case r.Method == http.MethodDelete && r.URL.Path == "/move":
		move, err = g.back.BreakOff()
	case r.Method == http.MethodPost && r.URL.Path == "/move/back":
		move, err = g.back.Begin(r.Context())
	case r.Method == http.MethodDelete && r.URL.Path == "/move/old-data":
		move, err = g.back.DeleteOldData()
	default:
		err = &contracts.Refusal{Code: contracts.ErrorCodeWrongStep, Message: "The data is on a team server already."}
	}
	api.Answer(w, http.StatusOK, move, err)
}

func (g *Gateway) now() string {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.session
}

// incoming keeps a new session to itself. The page gets the secret that it has
// already, which stands for the session from now on.
func (g *Gateway) incoming(r *http.Response) error {
	for name := range r.Header {
		if strings.HasPrefix(name, "Access-Control-") || name == "Set-Cookie" {
			r.Header.Del(name)
		}
	}
	path, done := r.Request.URL.Path, r.StatusCode >= 200 && r.StatusCode < 300
	if r.Request.Method != http.MethodPost || !done {
		return nil
	}
	if strings.HasPrefix(path, "/invitations/") && r.Request.Header.Get("Authorization") != "" {
		g.signedIn(g.now())
		return nil
	}
	if path != finish && path != byCode {
		return nil
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, longestAnswer))
	if err := errors.Join(err, r.Body.Close()); err != nil {
		return err
	}
	var answer contracts.SignedIn
	if err := json.Unmarshal(body, &answer); err != nil {
		return errors.New("the answer about the sign-in cannot be read")
	}
	if answer.Session != nil {
		// It becomes one line for the app, so nothing else may be in it.
		if !plain(*answer.Session) {
			return errors.New("the session of the team server cannot be used")
		}
		g.mu.Lock()
		g.session = *answer.Session
		g.mu.Unlock()
		g.signedIn(*answer.Session)
		answer.Session = &g.secret
	}
	if body, err = json.Marshal(answer); err != nil {
		return err
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	r.ContentLength = int64(len(body))
	r.Header.Set("Content-Length", strconv.Itoa(len(body)))
	return nil
}

func plain(session string) bool {
	for _, c := range session {
		if (c < 'a' || c > 'z') && (c < 'A' || c > 'Z') && (c < '0' || c > '9') && !strings.ContainsRune("-_.=", c) {
			return false
		}
	}
	return len(session) >= 20 && len(session) <= 512
}
