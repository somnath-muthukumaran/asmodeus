package identity

import (
	"bufio"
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

func TestSend(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = listener.Close() }()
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
			switch {
			case body && text == ".\r\n":
				body = false
				say("250 taken")
			case body:
			case strings.HasPrefix(text, "DATA"):
				body = true
				say("354 go on")
			case strings.HasPrefix(text, "QUIT"):
				say("221 bye")
				got <- all.String()
				return
			default:
				say("250 fine")
			}
		}
	}()
	m := Mail{Server: listener.Addr().String(), From: "Asmodeus <a@example.com>"}
	if err := m.send("kim@example.com", "Sign in to Asmodeus", "one\ntwo\n"); err != nil {
		t.Fatal(err)
	}
	all := <-got
	for _, part := range []string{"MAIL FROM:<a@example.com>", "RCPT TO:<kim@example.com>", "Subject: Sign in to Asmodeus\r\n", "\r\n\r\none\r\ntwo\r\n"} {
		if !strings.Contains(all, part) {
			t.Errorf("%q is missing in %s", part, all)
		}
	}
}
