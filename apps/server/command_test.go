package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/identity"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestCommandsOfTheTeamServer(t *testing.T) {
	s := settings{Address: "127.0.0.1:0", Data: filepath.Join(t.TempDir(), "data")}
	say := func(s settings, args ...string) (string, error) {
		var out bytes.Buffer
		err := command(s, args, &out)
		return out.String(), err
	}
	// The computer of a person has no such commands.
	if _, err := say(s, "setup-code"); err == nil || !strings.Contains(err.Error(), "no team server") {
		t.Fatal(err)
	}
	s.Team = &identity.Settings{Address: "https://team.example.com", Mail: &identity.Mail{Server: "mail:25", From: "a@example.com"}}
	for _, wrong := range [][]string{{"help"}, {"setup-code", "more"}, {"setup-code", "--now"}, {"let-in"}, {"let-in", "a", "b"}} {
		if _, err := say(s, wrong...); err == nil || !strings.Contains(err.Error(), "setup-code") {
			t.Errorf("%v: %v", wrong, err)
		}
	}
	if _, err := say(s, "let-in", "nobody@example.com"); err == nil || !strings.Contains(err.Error(), "no active Owner") {
		t.Error(err)
	}

	// The server may run beside the command.
	ctx, cancel := context.WithCancel(context.Background())
	started, ended := make(chan string, 1), make(chan error, 1)
	go func() { ended <- run(ctx, s, byApp{}, func(address string) { started <- address }) }()
	defer func() {
		cancel()
		if err := <-ended; err != nil {
			t.Error(err)
		}
	}()
	var address string
	select {
	case address = <-started:
	case <-time.After(10 * time.Second):
		t.Fatal("it does not start")
	}
	// An empty team server lets nobody in by itself.
	if _, err := os.Stat(filepath.Join(s.Data, "session")); !os.IsNotExist(err) {
		t.Error("a session lies in a file of the team server", err)
	}
	out, err := say(s, "setup-code")
	if err != nil {
		t.Fatal(err)
	}
	code, _, _ := strings.Cut(out, "\n")
	body, _ := json.Marshal(contracts.ArrivalStart{Code: code})
	response, err := http.Post("http://"+address+"/arrival", "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusCreated {
		t.Fatalf("the code does not work: %d", response.StatusCode)
	}
	if _, err := say(s, "setup-code"); err == nil || !strings.Contains(err.Error(), "moving in") {
		t.Error("a second code while somebody moves in", err)
	}
}
