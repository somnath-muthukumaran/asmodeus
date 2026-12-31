// Package identity signs people in to a team server: with GitHub, with the
// account of their company, or with a link by email. It asks for no password.
package identity

import (
	"errors"
	"fmt"
	"net"
	"net/mail"
	"net/url"
	"strings"
)

// Settings of a team server. Without them nobody signs in.
type Settings struct {
	// Address is the one under which other computers reach this server.
	Address string   `json:"address"`
	Mail    *Mail    `json:"mail,omitempty"`
	GitHub  *Client  `json:"github,omitempty"`
	Company *Company `json:"company,omitempty"`
}

// Mail is the mail server of the organisation.
type Mail struct {
	// Server is a host and a port.
	Server string `json:"server"`
	From   string `json:"from"`
	User   string `json:"user,omitempty"`
	Secret string `json:"secret,omitempty"`
}

// Client is how this server is registered at GitHub or at the company account.
type Client struct {
	ID     string `json:"id"`
	Secret string `json:"secret"`
}

// Company is an account service that speaks OpenID Connect.
type Company struct {
	Client
	// Name is what people call it.
	Name   string `json:"name"`
	Issuer string `json:"issuer"`
	// Domains are those of its addresses. They sign in there and in no other way.
	Domains []string `json:"domains"`
}

// Check says what is wrong with the settings.
func (s Settings) Check() error {
	if err := checkURL(s.Address); err != nil {
		return fmt.Errorf("team address: %w", err)
	}
	if m := s.Mail; m != nil {
		if _, _, err := net.SplitHostPort(m.Server); err != nil {
			return fmt.Errorf("mail server: %w", err)
		}
		if _, err := mail.ParseAddress(m.From); err != nil {
			return errors.New("mail from: this is not an email address")
		}
	}
	if s.GitHub != nil && (s.GitHub.ID == "" || s.GitHub.Secret == "") {
		return errors.New("github: the id or the secret is missing")
	}
	if c := s.Company; c != nil {
		if err := checkURL(c.Issuer); err != nil {
			return fmt.Errorf("company issuer: %w", err)
		}
		if c.ID == "" || c.Secret == "" || c.Name == "" || len(c.Domains) == 0 {
			return errors.New("company: the name, the id, the secret or the domains are missing")
		}
	}
	return nil
}

// checkURL lets only https pass, and http on this computer.
func checkURL(text string) error {
	u, err := url.Parse(text)
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return errors.New("this is not a web address")
	}
	ip := net.ParseIP(u.Hostname())
	here := u.Hostname() == "localhost" || ip != nil && ip.IsLoopback()
	if u.Scheme != "https" && (u.Scheme != "http" || !here) {
		return errors.New("it has to begin with https://")
	}
	return nil
}

// covers says whether an address signs in with the company account.
func (c *Company) covers(email string) bool {
	if c == nil {
		return false
	}
	_, host, _ := strings.Cut(email, "@")
	for _, domain := range c.Domains {
		if strings.EqualFold(domain, host) {
			return true
		}
	}
	return false
}
