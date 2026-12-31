package identity

import (
	"crypto/tls"
	"errors"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"
)

// send sends one plain text email, over a closed line when the server has one.
func (m Mail) send(to, subject, text string) (err error) {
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
	if err := errors.Join(client.Mail(from.Address), client.Rcpt(to)); err != nil {
		return err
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
	if err := errors.Join(err, body.Close()); err != nil {
		return err
	}
	return client.Quit()
}
