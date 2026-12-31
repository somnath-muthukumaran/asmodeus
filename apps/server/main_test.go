package main

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestSettings(t *testing.T) {
	folder := t.TempDir()
	write := func(path, content string) string {
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	open := func(path, content string) string {
		if err := os.Chmod(write(path, content), 0o644); err != nil {
			t.Fatal(err)
		}
		return path
	}
	const team = `{"team":{"address":"https://asmodeus.example.com","github":{"id":"a","secret":"b"}}}`
	elsewhere := write(filepath.Join(folder, "other.json"), `{"address":"127.0.0.1:1","data":"/from/file"}`)
	env := func(values map[string]string) func(string) string {
		return func(name string) string { return values[name] }
	}

	tests := []struct {
		name    string
		path    string
		env     map[string]string
		address string
		data    string
		fails   string
	}{
		{name: "defaults", env: map[string]string{"ASMODEUS_DATA": folder + "/empty"}, address: defaultAddress, data: folder + "/empty"},
		{name: "a named file", path: elsewhere, address: "127.0.0.1:1", data: "/from/file"},
		{name: "a file from the environment", env: map[string]string{"ASMODEUS_SETTINGS": elsewhere}, address: "127.0.0.1:1", data: "/from/file"},
		{name: "the environment wins", path: elsewhere, env: map[string]string{"ASMODEUS_ADDRESS": "[::1]:2", "ASMODEUS_DATA": "/x"}, address: "[::1]:2", data: "/x"},
		{name: "a missing named file", path: folder + "/none.json", fails: "none.json"},
		{name: "unknown field", path: write(folder+"/unknown.json", `{"port":1}`), fails: "unknown field"},
		{name: "broken", path: write(folder+"/broken.json", `{`), fails: "broken.json"},
		{name: "two values", path: write(folder+"/two.json", `{} {}`), fails: "more after"},
		{name: "all computers", env: map[string]string{"ASMODEUS_ADDRESS": "0.0.0.0:4700"}, fails: "other computers"},
		{name: "no host", env: map[string]string{"ASMODEUS_ADDRESS": ":4700"}, fails: "other computers"},
		{name: "a team with secrets that others can read", path: open(folder+"/open.json", team), fails: "chmod 600"},
		{name: "a team", path: write(folder+"/team.json", team), env: map[string]string{"ASMODEUS_DATA": "/x"}, address: defaultAddress, data: "/x"},
		{name: "a team without https", path: write(folder+"/plain.json", `{"team":{"address":"http://example.com"}}`), fails: "https"},
		{name: "no port", env: map[string]string{"ASMODEUS_ADDRESS": "127.0.0.1"}, fails: "a host and a port"},
	}
	for _, test := range tests {
		got, err := loadSettings(test.path, env(test.env))
		switch {
		case test.fails != "":
			if err == nil || !strings.Contains(err.Error(), test.fails) {
				t.Errorf("%s: %v", test.name, err)
			}
		case err != nil || got.Address != test.address || got.Data != test.data:
			t.Errorf("%s: %+v %v", test.name, got, err)
		}
	}

	write(filepath.Join(folder, settingsName), `{"address":"localhost:3"}`)
	got, err := loadSettings("", env(map[string]string{"ASMODEUS_DATA": folder}))
	if err != nil || got.Address != "localhost:3" || got.Data != folder {
		t.Errorf("the file in the data folder: %+v %v", got, err)
	}
}

// serve starts the server and returns its address and how to stop it.
func serve(t *testing.T, data string, app ...byApp) (string, func()) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	started, ended := make(chan string, 1), make(chan error, 1)
	app = append(app, byApp{})
	go func() {
		ended <- run(ctx, settings{Address: "127.0.0.1:0", Data: data}, app[0], func(address string) { started <- address })
	}()
	select {
	case address := <-started:
		return address, func() {
			cancel()
			select {
			case err := <-ended:
				if err != nil {
					t.Error(err)
				}
			case <-time.After(10 * time.Second):
				t.Fatal("the server does not stop")
			}
		}
	case err := <-ended:
		cancel()
		t.Fatal(err)
		return "", nil
	}
}

func TestRunAndStop(t *testing.T) {
	data := filepath.Join(t.TempDir(), "data")
	session := func() string {
		content, err := os.ReadFile(filepath.Join(data, "session"))
		if err != nil {
			t.Fatal(err)
		}
		return string(content)
	}
	signedIn := func(address, token string) int {
		request, err := http.NewRequest(http.MethodGet, "http://"+address+"/ideas", nil)
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("Authorization", "Bearer "+token)
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		_ = response.Body.Close()
		if response.Header.Get("Cache-Control") != "no-store" || response.Header.Get("X-Content-Type-Options") != "nosniff" {
			t.Fatal("headers are missing")
		}
		return response.StatusCode
	}

	address, stop := serve(t, data)
	first := session()
	if len(first) != 43 || signedIn(address, first) != 200 {
		t.Fatal("the session does not work")
	}
	for path, want := range map[string]os.FileMode{data: 0o700, data + "/session": 0o600, data + "/asmodeus.db": 0o600} {
		info, err := os.Stat(path)
		if err != nil || info.Mode().Perm() != want {
			t.Errorf("%s: %v %v", path, info, err)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws://"+address+"/live", &websocket.DialOptions{
		HTTPHeader: http.Header{"Authorization": {"Bearer " + first}},
	})
	if err != nil {
		t.Fatal(err)
	}
	closed := make(chan error, 1)
	go func() {
		_, _, err := conn.Read(ctx)
		closed <- err
	}()
	stop()
	if err := <-closed; websocket.CloseStatus(err) != websocket.StatusGoingAway {
		t.Fatalf("closed with %v", err)
	}

	// The same session on the next start.
	address, stop = serve(t, data)
	if session() != first || signedIn(address, first) != 200 {
		t.Fatal("the session changed")
	}
	stop()
	// A file that does not fit is replaced, and the old session ends.
	if err := os.Remove(filepath.Join(data, "session")); err != nil {
		t.Fatal(err)
	}
	address, stop = serve(t, data)
	defer stop()
	if session() == first || signedIn(address, session()) != 200 || signedIn(address, first) != 401 {
		t.Fatal("the old session was not replaced")
	}
}

// With the app, only the secret of this start is answered, and it is in no file.
func TestStartedByTheApp(t *testing.T) {
	data := filepath.Join(t.TempDir(), "data")
	ask := func(address, method, token, origin string) (int, http.Header) {
		request, err := http.NewRequest(method, "http://"+address+"/ideas", nil)
		if err != nil {
			t.Fatal(err)
		}
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		request.Header.Set("Origin", origin)
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		_ = response.Body.Close()
		return response.StatusCode, response.Header
	}
	const page = "tauri://localhost"
	first := byApp{Secret: strings.Repeat("a", 43), Origin: page}
	second := byApp{Secret: strings.Repeat("b", 43), Origin: page}

	// A session file from a start without the app ends with it.
	_, stop := serve(t, data)
	stop()
	address, stop := serve(t, data, first)
	if _, err := os.Stat(filepath.Join(data, "session")); !os.IsNotExist(err) {
		t.Error("the secret is in a file", err)
	}
	if status, _ := ask(address, "GET", first.Secret, page); status != 200 {
		t.Error("the secret does not work", status)
	}
	for _, wrong := range []string{"", second.Secret} {
		if status, _ := ask(address, "GET", wrong, page); status != 401 {
			t.Errorf("answered with %q: %d", wrong, status)
		}
	}
	stop()

	address, stop = serve(t, data, second)
	defer stop()
	if status, _ := ask(address, "GET", first.Secret, page); status != 401 {
		t.Error("the secret of the start before still works", status)
	}
	// Only the pages of the app may ask in a browser.
	if status, header := ask(address, "OPTIONS", "", page); status != 204 || header.Get("Access-Control-Allow-Origin") != page {
		t.Error(status, header)
	}
	if status, header := ask(address, "OPTIONS", "", "https://example.com"); status == 204 || header.Get("Access-Control-Allow-Origin") != "" {
		t.Error("another page may ask", status, header)
	}
	if _, header := ask(address, "GET", second.Secret, "https://example.com"); header.Get("Access-Control-Allow-Origin") != "" {
		t.Error("another page may read", header)
	}
}

func TestTheLineOfTheApp(t *testing.T) {
	for name, line := range map[string]string{
		"nothing": "", "no end": `{"secret":"` + strings.Repeat("a", 43) + `"}`, "no JSON": "hello\n",
		"no secret": "{}\n", "a short secret": `{"secret":"short"}` + "\n", "two values": `{"secret":"` + strings.Repeat("a ", 30) + `"}` + "\n",
	} {
		if _, _, err := startedByApp(strings.NewReader(line)); err == nil || strings.Contains(err.Error(), "aaa") {
			t.Error(name, err)
		}
	}
	input, app := io.Pipe()
	go func() { _, _ = io.WriteString(app, `{"secret":"`+strings.Repeat("a", 43)+`"}`+"\n") }()
	_, gone, err := startedByApp(input)
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-gone:
		t.Fatal("it ends while the app is there")
	case <-time.After(50 * time.Millisecond):
	}
	_ = app.Close()
	select {
	case <-gone:
	case <-time.After(5 * time.Second):
		t.Fatal("it does not end with the app")
	}
}
