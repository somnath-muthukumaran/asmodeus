package identity

import (
	"crypto/tls"
	"errors"
	"log"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"strings"
	"time"
)

// NotTaken is the answer of a mail server that works, but does not take this
// email for this person.
type NotTaken struct {
	// ForGood means that trying again does not help.
	ForGood bool
	err     error
}

func (n *NotTaken) Error() string { return "the mail server did not take it" }
func (n *NotTaken) Unwrap() error { return n.err }

func notTaken(err error) error {
	var said *textproto.Error
	if errors.As(err, &said) {
		return &NotTaken{said.Code >= 500, err}
	}
	return err
}

// Send sends one plain text email, over a closed line when the server has one.
// An error means that it did not go out.
func (m Mail) Send(to, subject, text string) (err error) {
	host, port, err := net.SplitHostPort(m.Server)
	if err != nil {
		return err
	}
	from, err := mail.ParseAddress(m.From)
	if err != nil {
		return err
	}
	line, err := net.DialTimeout("tcp", m.Server, 10*time.Second)
	if err != nil {
		return err
	}
	defer func() { _ = line.Close() }()
	if err := line.SetDeadline(time.Now().Add(30 * time.Second)); err != nil {
		return err
	}
	closed := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
	if port == "465" {
		line = tls.Client(line, closed)
	}
	client, err := smtp.NewClient(line, host)
	if err != nil {
		return err
	}
	if can, _ := client.Extension("STARTTLS"); can {
		if err := client.StartTLS(closed); err != nil {
			return err
		}
	}
	if m.User != "" {
		// This refuses to send the secret over an open line.
		if err := client.Auth(smtp.PlainAuth("", m.User, m.Secret, host)); err != nil {
			return err
		}
	}
	if err := client.Mail(from.Address); err != nil {
		return err
	}
	if err := client.Rcpt(to); err != nil {
		return notTaken(err)
	}
	body, err := client.Data()
	if err != nil {
		return err
	}
	_, err = body.Write([]byte(strings.Join([]string{
		"From: " + from.String(), "To: " + (&mail.Address{Address: to}).String(), "Subject: " + mime.QEncoding.Encode("utf-8", subject),
		"Date: " + time.Now().Format(time.RFC1123Z), "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8",
		"Content-Transfer-Encoding: 8bit", "", strings.ReplaceAll(text, "\n", "\r\n"),
	}, "\r\n")))
	err = errors.Join(err, body.Close())
	var said *textproto.Error
	if err != nil && !errors.As(err, &said) {
		// The line broke after everything was sent. Most likely it went out, and
		// twice is worse than a doubt.
		log.Printf("an email may not have gone out: %v", err)
		return nil
	}
	if err == nil {
		_ = client.Quit()
	}
	return notTaken(err)
}
