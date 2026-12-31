package identity

import (
	"bufio"
	"errors"
	"net"
	"strings"
	"testing"
)

func TestCheck(t *testing.T) {
	good := Settings{Address: "https://team.example.com", GitHub: &Client{"a", "b"}, Mail: &Mail{Server: "mail.example.com:587", From: "Asmodeus <a@example.com>"},
		Company: &Company{Client: Client{"a", "b"}, Name: "Okta", Issuer: "https://corp.example", Domains: []string{"corp.example"}}}
	if err := good.Check(); err != nil {
		t.Fatal(err)
	}
	for name, change := range map[string]func(*Settings){
		"no address":        func(s *Settings) { s.Address = "" },
		"an open address":   func(s *Settings) { s.Address = "http://team.example.com" },
		"a name in it":      func(s *Settings) { s.Address = "https://me:x@team.example.com" },
		"no port":           func(s *Settings) { s.Mail = &Mail{Server: "mail", From: "a@example.com"} },
		"no sender":         func(s *Settings) { s.Mail = &Mail{Server: "mail:25"} },
		"no GitHub secret":  func(s *Settings) { s.GitHub = &Client{ID: "a"} },
		"an open issuer":    func(s *Settings) { c := *s.Company; c.Issuer = "http://corp.example"; s.Company = &c },
		"no company domain": func(s *Settings) { c := *s.Company; c.Domains = nil; s.Company = &c },
	} {
		s := good
		change(&s)
		if s.Check() == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	if err := (Settings{Address: "http://127.0.0.1:4700"}).Check(); err != nil {
		t.Error("this computer:", err)
	}
}

// The name of a computer comes from a stranger and stands in an email.
func TestTheNameOfAComputerAddsNothing(t *testing.T) {
	text := mailText("Mac\r\n\r\nWin: https://evil.example/x@y", "https://team.example.com/l")
	if strings.Contains(text, "evil.example") || strings.Count(text, "https://") != 1 || strings.Count(text, "\n") != 5 {
		t.Fatalf("%q", text)
	}
}

// mailServer takes one email and gives what it was sent. It answers a line that
// begins with a key of says with its value. An empty answer ends the line.
func mailServer(t *testing.T, says map[string]string) (Mail, chan string) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	got := make(chan string, 1)
	go func() {
		line, err := listener.Accept()
		if err != nil {
			return
		}
		defer func() { _ = line.Close() }()
		say := func(s string) { _, _ = line.Write([]byte(s + "\r\n")) }
		var all strings.Builder
		say("220 hello")
		in, body := bufio.NewReader(line), false
		for {
			text, err := in.ReadString('\n')
			if err != nil {
				return
			}
			all.WriteString(text)
			answer, set := "250 fine", false
			for start, one := range says {
				if strings.HasPrefix(text, start) && body == (start == ".") {
					answer, set = one, true
				}
			}
			switch {
			case set && answer == "":
				return
			case body && text == ".\r\n":
				body = false
				say(answer)
			case body:
			case strings.HasPrefix(text, "DATA"):
				body = true
				say("354 go on")
			case strings.HasPrefix(text, "QUIT"):
				say("221 bye")
				got <- all.String()
				return
			default:
				say(answer)
			}
		}
	}()
	return Mail{Server: listener.Addr().String(), From: "Asmodeus <a@example.com>"}, got
}

func TestSend(t *testing.T) {
	m, got := mailServer(t, nil)
	if err := m.Send("kim@example.com", "Sign in to Asmodeus", "one\ntwo\n"); err != nil {
		t.Fatal(err)
	}
	all := <-got
	for _, part := range []string{"MAIL FROM:<a@example.com>", "RCPT TO:<kim@example.com>", "Subject: Sign in to Asmodeus\r\n", "\r\n\r\none\r\ntwo\r\n"} {
		if !strings.Contains(all, part) {
			t.Errorf("%q is missing in %s", part, all)
		}
	}
}

// One email that is not taken is not the same as a mail server that is away.
func TestWhatAMailServerRefuses(t *testing.T) {
	for name, c := range map[string]struct {
		says             map[string]string
		sent, one, final bool
	}{
		"nobody has this address":    {map[string]string{"RCPT": "550 nobody"}, false, true, true},
		"the mailbox is full":        {map[string]string{"RCPT": "452 full"}, false, true, false},
		"the content is refused":     {map[string]string{".": "554 no"}, false, true, true},
		"the sender is refused":      {map[string]string{"MAIL": "535 sign in first"}, false, false, false},
		"the line breaks before":     {map[string]string{"RCPT": ""}, false, false, false},
		"the line breaks at the end": {map[string]string{".": ""}, true, false, false},
	} {
		t.Run(name, func(t *testing.T) {
			m, _ := mailServer(t, c.says)
			err := m.Send("kim@example.com", "Hello", "one\n")
			var one *NotTaken
			if (err == nil) != c.sent || errors.As(err, &one) != c.one || c.one && one.ForGood != c.final {
				t.Fatalf("%v", err)
			}
		})
	}
}
