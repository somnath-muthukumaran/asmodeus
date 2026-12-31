package identity

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/store"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/work"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// places are the addresses of an account service.
type places struct {
	Issuer    string `json:"issuer"`
	Authorize string `json:"authorization_endpoint"`
	Token     string `json:"token_endpoint"`
	Person    string `json:"userinfo_endpoint"`
}

func (i *Identity) places(ctx context.Context, way string) (places, Client, error) {
	if way == string(contracts.SignInWayGithub) {
		return places{Authorize: i.github + "/login/oauth/authorize", Token: i.github + "/login/oauth/access_token",
			Person: i.githubAPI + "/user/emails"}, *i.settings.GitHub, nil
	}
	c := i.settings.Company
	issuer := strings.TrimSuffix(c.Issuer, "/")
	var p places
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, issuer+"/.well-known/openid-configuration", nil)
	if err == nil {
		err = i.ask(request, &p)
	}
	if err != nil {
		return p, c.Client, err
	}
	if strings.TrimSuffix(p.Issuer, "/") != issuer {
		return p, c.Client, errors.New("the account service names another issuer")
	}
	for _, one := range []string{p.Authorize, p.Token, p.Person} {
		if err := CheckURL(one); err != nil {
			return p, c.Client, fmt.Errorf("the account service names a wrong address: %w", err)
		}
	}
	return p, c.Client, nil
}

// page is where the browser goes to sign in.
func (i *Identity) page(ctx context.Context, begun store.SignIn) (string, error) {
	p, client, err := i.places(ctx, begun.Way)
	if err != nil {
		return "", i.away(begun.Way, err)
	}
	scope := "openid email"
	if begun.Way == string(contracts.SignInWayGithub) {
		scope = "user:email"
	}
	return p.Authorize + "?" + url.Values{
		"client_id": {client.ID}, "redirect_uri": {i.back()}, "response_type": {"code"}, "scope": {scope}, "state": {begun.ID},
		"code_challenge": {challenge(begun.Verifier)}, "code_challenge_method": {"S256"},
	}.Encode(), nil
}

// away is the answer when the account service does not. The reason is for the
// log of the server only.
func (i *Identity) away(way string, err error) error {
	log.Printf("sign-in with %s: %v", way, err)
	return refuse(contracts.ErrorCodeWrongStep, i.name(way)+" did not answer as expected. Try again in a moment, or sign in another way.")
}

func (i *Identity) name(way string) string {
	if way == string(contracts.SignInWayGithub) {
		return "GitHub"
	}
	return i.settings.Company.Name
}

// proven exchanges the code for the addresses that belong to the person for
// sure. The first is their main one.
func (i *Identity) proven(ctx context.Context, begun store.SignIn, code string) ([]string, error) {
	p, client, err := i.places(ctx, begun.Way)
	if err != nil {
		return nil, i.away(begun.Way, err)
	}
	form := url.Values{"grant_type": {"authorization_code"}, "code": {code}, "redirect_uri": {i.back()},
		"client_id": {client.ID}, "client_secret": {client.Secret}, "code_verifier": {begun.Verifier}}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, p.Token, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, i.away(begun.Way, err)
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var token struct {
		Access string `json:"access_token"`
		Error  string `json:"error"`
	}
	if err := i.ask(request, &token); err != nil {
		return nil, i.away(begun.Way, err)
	}
	if token.Access == "" {
		return nil, i.away(begun.Way, fmt.Errorf("no token: %.60q", token.Error))
	}
	request, err = http.NewRequestWithContext(ctx, http.MethodGet, p.Person, nil)
	if err != nil {
		return nil, i.away(begun.Way, err)
	}
	request.Header.Set("Authorization", "Bearer "+token.Access)
	if begun.Way == string(contracts.SignInWayGithub) {
		return i.githubEmails(request)
	}
	return i.companyEmail(request)
}

func (i *Identity) githubEmails(request *http.Request) ([]string, error) {
	var all []struct {
		Email    string `json:"email"`
		Primary  bool   `json:"primary"`
		Verified bool   `json:"verified"`
	}
	if err := i.ask(request, &all); err != nil {
		return nil, i.away(string(contracts.SignInWayGithub), err)
	}
	var emails []string
	company := false
	for _, one := range all {
		email, ok := work.EmailOf(one.Email)
		switch {
		case !ok || !one.Verified:
		case i.settings.Company.covers(email):
			company = true
		case one.Primary:
			emails = append([]string{email}, emails...)
		default:
			emails = append(emails, email)
		}
	}
	if len(emails) == 0 && company {
		return nil, refuse(contracts.ErrorCodeWrongStep, "This address signs in with "+i.settings.Company.Name+".")
	}
	if len(emails) == 0 {
		return nil, refuse(contracts.ErrorCodeWrongStep, "GitHub knows no confirmed email address of you. Confirm one there, or sign in another way.")
	}
	return emails, nil
}

func (i *Identity) companyEmail(request *http.Request) ([]string, error) {
	var person struct {
		Email    string `json:"email"`
		Verified *bool  `json:"email_verified"`
	}
	if err := i.ask(request, &person); err != nil {
		return nil, i.away(string(contracts.SignInWayCompany), err)
	}
	email, ok := work.EmailOf(person.Email)
	// Many company services leave out whether an address is confirmed. They only
	// speak for the addresses of the company.
	if !ok || person.Verified != nil && !*person.Verified || !i.settings.Company.covers(email) {
		return nil, refuse(contracts.ErrorCodeWrongStep, i.settings.Company.Name+" named no confirmed address of your company. Ask who set it up.")
	}
	return []string{email}, nil
}

// ask sends a request and reads the answer. An error names no secret.
func (i *Identity) ask(request *http.Request, into any) error {
	request.Header.Set("Accept", "application/json")
	request.Header.Set("User-Agent", "asmodeus")
	answer, err := i.http.Do(request)
	if err != nil {
		return fmt.Errorf("%s does not answer: %w", request.URL.Host, errors.Unwrap(err))
	}
	defer func() { _ = answer.Body.Close() }()
	if answer.StatusCode != http.StatusOK {
		return fmt.Errorf("%s answered %d", request.URL.Host, answer.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(answer.Body, 1<<20)).Decode(into); err != nil {
		return fmt.Errorf("%s sent something that is not JSON", request.URL.Host)
	}
	return nil
}
