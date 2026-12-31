package transfer

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// answerWithin is how long a short question may take.
const answerWithin = 20 * time.Second

func newID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}

// other is the team server, as the computer of a person sees it.
type other struct {
	address, token, session string
}

var outside = &http.Client{
	Transport: &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           (&net.Dialer{Timeout: 10 * time.Second}).DialContext,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: 10 * time.Minute,
	},
	// The code and the token are never sent on to somewhere else.
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func (t *Transfer) other(address, token, session string) other { return other{address, token, session} }

// errAway says that nobody knows what the other side did.
type errAway struct{ error }

func (e errAway) Unwrap() error { return e.error }

func isAway(err error) bool {
	var away errAway
	return errors.As(err, &away)
}

// open asks and leaves the answer to be read. A refusal of the other side is a
// refusal here too. Anything else means that the server did not answer.
func (o other) open(ctx context.Context, method, path string, body io.Reader, header http.Header) (*http.Response, error) {
	request, err := http.NewRequestWithContext(ctx, method, o.address+path, body)
	if err != nil {
		return nil, err
	}
	for name, values := range header {
		request.Header[name] = values
	}
	if o.token != "" {
		request.Header.Set(TokenHeader, o.token)
	}
	if o.session != "" {
		request.Header.Set("Authorization", "Bearer "+o.session)
	}
	response, err := outside.Do(request)
	if err != nil {
		// An error of the address would repeat it.
		var of *url.Error
		if errors.As(err, &of) {
			err = of.Err
		}
		return nil, errAway{err}
	}
	if response.StatusCode >= 200 && response.StatusCode < 300 {
		return response, nil
	}
	defer func() { _ = response.Body.Close() }()
	var said contracts.Error
	if json.NewDecoder(io.LimitReader(response.Body, 1<<16)).Decode(&said) != nil || !said.Code.Valid() || said.Code == contracts.ErrorCodeInternal {
		return nil, errAway{errors.New(response.Status)}
	}
	return nil, &contracts.Refusal{Code: said.Code, Message: said.Message}
}

// ask is for short questions.
func (o other) ask(ctx context.Context, method, path string, body, into any) error {
	ctx, done := context.WithTimeout(ctx, answerWithin)
	defer done()
	return o.askLong(ctx, method, path, body, into)
}

func (o other) askLong(ctx context.Context, method, path string, body, into any) error {
	var from io.Reader
	header := http.Header{}
	if body != nil {
		content, err := json.Marshal(body)
		if err != nil {
			return err
		}
		from = bytes.NewReader(content)
		header.Set("Content-Type", "application/json")
	}
	response, err := o.open(ctx, method, path, from, header)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	if into == nil {
		return nil
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(into); err != nil {
		return errAway{err}
	}
	return nil
}

func (o other) arrival(ctx context.Context, method string) (now contracts.ArrivalNow, err error) {
	return now, o.ask(ctx, method, "/arrival", nil, &now)
}

func (o other) departure(ctx context.Context, method string) (now contracts.ArrivalNow, err error) {
	return now, o.ask(ctx, method, "/departure", nil, &now)
}

// isOver says that the other side does not know the move any more. So it is
// empty, or people go on there.
func isOver(err error) bool {
	var no *contracts.Refusal
	return errors.As(err, &no) && no.Code == contracts.ErrorCodeMoveOver
}

// sentence is what a person reads about an error.
func sentence(err error) string {
	var no *contracts.Refusal
	switch {
	case errors.As(err, &no):
		return no.Message
	case isAway(err):
		return "The team server does not answer."
	}
	return "Something went wrong."
}
