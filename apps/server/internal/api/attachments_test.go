package api

import (
	"bytes"
	"context"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/files"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func filePath(kind, id, name string, forAgent bool) string {
	q := url.Values{"itemKind": {kind}, "itemId": {id}, "name": {name}, "forAgent": {"false"}}
	if forAgent {
		q.Set("forAgent", "true")
	}
	return "/attachments?" + q.Encode()
}

func listPath(kind, id string) string {
	return "/attachments?" + url.Values{"itemKind": {kind}, "itemId": {id}}.Encode()
}

func (e *env) attach(kind, id, name, content string, forAgent bool) contracts.Attachment {
	e.t.Helper()
	return want[contracts.Attachment](e.t, e.send("POST", filePath(kind, id, name, forAgent), content, "Content-Type", "application/octet-stream"), 201)
}

func (e *env) attached(kind, id string) []contracts.Attachment {
	e.t.Helper()
	return want[[]contracts.Attachment](e.t, e.send("GET", listPath(kind, id), nil), 200)
}

func (e *env) onDisk() int {
	e.t.Helper()
	entries, err := os.ReadDir(filepath.Join(e.folder, "files"))
	if err != nil {
		e.t.Fatal(err)
	}
	return len(entries)
}

func TestAttachReadAndRemove(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Refunds")
	content := "<script>alert(1)</script>"
	one := e.attach("idea", idea.Id, "../../notes\u202e.html", content, true)
	if one.Name != "notes.html" || *one.Size != int64(len(content)) || one.PersonId != e.me.Id || one.Content != nil {
		t.Errorf("%+v", one)
	}

	request, err := http.NewRequest("GET", e.server.URL+"/attachments/"+one.Id+"/file", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Authorization", "Bearer "+e.token)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	got, _ := io.ReadAll(response.Body)
	// Never shown as a page: it would run with the rights of the app.
	if h := response.Header; string(got) != content || h.Get("Content-Type") != "application/octet-stream" ||
		h.Get("Content-Disposition") != "attachment; filename=notes.html" || h.Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("%s %v", got, h)
	}

	changed := want[contracts.Attachment](t, e.send("PATCH", "/attachments/"+one.Id, contracts.AttachmentChange{ForAgent: new(false)}), 200)
	if changed.ForAgent || changed.Content != nil {
		t.Errorf("%+v", changed)
	}
	e.restart()
	if list := e.attached("idea", idea.Id); len(list) != 1 || list[0].ForAgent || e.onDisk() != 1 {
		t.Errorf("after a new start %+v", list)
	}
	if r := e.send("DELETE", "/attachments/"+one.Id, nil); r.status != 204 {
		t.Fatal(r.status, string(r.body))
	}
	if len(e.attached("idea", idea.Id)) != 0 || e.onDisk() != 0 {
		t.Error("it is still there")
	}
	for _, r := range []response2{{"GET", "/file"}, {"DELETE", ""}, {"PATCH", ""}} {
		refused(t, e.send(r.method, "/attachments/"+one.Id+r.end, "{}"), 404, "not_found")
	}
}

type response2 struct{ method, end string }

// An answer can get lost on its way. Then the same request comes again.
func TestTheSameTwiceIsAttachedOnce(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Refunds")
	link := contracts.NewLink{ItemKind: "idea", ItemId: idea.Id, Link: "a.com/x", ForAgent: true}
	first, again := e.attach("idea", idea.Id, "a.txt", "a", true), e.attach("idea", idea.Id, "a.txt", "a", false)
	one, two := want[contracts.Attachment](t, e.send("POST", "/attachments/link", link), 201), want[contracts.Attachment](t, e.send("POST", "/attachments/link", link), 201)
	if first.Id != again.Id || again.ForAgent || one.Id != two.Id || len(e.attached("idea", idea.Id)) != 2 || e.onDisk() != 1 {
		t.Errorf("%+v %+v", again, two)
	}
	if other := e.attach("idea", idea.Id, "a.txt", "b", true); other.Id == first.Id || e.onDisk() != 2 {
		t.Error("another content is another file")
	}
	kind, id := contracts.AttachedToIdea, idea.Id
	kept := e.attach("person", e.me.Id, "b.txt", "b", true)
	for range 2 {
		want[contracts.Attachment](t, e.send("PATCH", "/attachments/"+kept.Id, contracts.AttachmentChange{ItemKind: &kind, ItemId: &id}), 200)
	}
}

func TestTooLargeAndBrokenOff(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Refunds")
	path := filePath("idea", idea.Id, "large.bin", true)
	address := strings.TrimPrefix(e.server.URL, "http://")

	// Only the head is sent: 26 MB are refused without waiting for them.
	ask := func(length string) net.Conn {
		conn, err := net.Dial("tcp", address)
		if err != nil {
			t.Fatal(err)
		}
		_, err = io.WriteString(conn, "POST "+path+" HTTP/1.1\r\nHost: "+address+"\r\nAuthorization: Bearer "+e.token+
			"\r\nContent-Type: application/octet-stream\r\n"+length+"\r\n\r\n")
		if err != nil {
			t.Fatal(err)
		}
		return conn
	}
	conn := ask("Content-Length: 27262976")
	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	answer, _ := io.ReadAll(conn)
	_ = conn.Close()
	if !strings.HasPrefix(string(answer), "HTTP/1.1 400") || !strings.Contains(string(answer), "larger than 25 MB") {
		t.Errorf("%s", answer)
	}
	// A request that does not say how long it is, is cut off at the limit.
	request, _ := http.NewRequest("POST", e.server.URL+path, io.LimitReader(endless{}, files.Limit+10))
	request.Header.Set("Authorization", "Bearer "+e.token)
	request.Header.Set("Content-Type", "application/octet-stream")
	if response, err := http.DefaultClient.Do(request); err == nil {
		if response.StatusCode != 400 {
			t.Error(response.StatusCode)
		}
		_ = response.Body.Close()
	}
	// The person stops it.
	conn = ask("Content-Length: 1000")
	_, _ = io.WriteString(conn, "half")
	_ = conn.Close()
	e.eventually("nothing is left", func() bool { return e.onDisk() == 0 })
	if list := e.attached("idea", idea.Id); len(list) != 0 {
		t.Error(list)
	}
}

type endless struct{}

func (endless) Read(p []byte) (int, error) { return len(p), nil }

func (e *env) eventually(what string, is func() bool) {
	e.t.Helper()
	for end := time.Now().Add(10 * time.Second); !is(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			e.t.Fatal("not in time: " + what)
		}
	}
}

func TestLinks(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Refunds")
	ticket := e.ticket("")
	link := func(text string) response {
		return e.send("POST", "/attachments/link", contracts.NewLink{ItemKind: "idea", ItemId: idea.Id, Link: text, ForAgent: true})
	}
	for text, address := range map[string]string{
		"figma.com/file/abc?x=1":      "https://figma.com/file/abc?x=1",
		" http://docs.example.org/a ": "http://docs.example.org/a",
		"HTTPS://Example.org":         "https://Example.org",
	} {
		if got := want[contracts.Attachment](t, link(text), 201); got.Kind != "link" || *got.Address != address {
			t.Errorf("%s: %+v", text, got)
		}
	}
	got := want[contracts.Attachment](t, link(strings.ToLower(ticket.Number)), 201)
	if got.Kind != "item" || got.Name != ticket.Number || got.Target.Id != ticket.Id || got.Target.Kind != "ticket" {
		t.Errorf("%+v", got)
	}
	for _, text := range []string{"", "refunds", "two words.com", "javascript:alert(1)", "javascript://a.com/%0aalert(1)", "file:///etc/hosts",
		"ftp://a.com", "https://name:word@a.com", "https://", "https://localhost/x", "a.b", "https://127.0.0.1/", "https://a..com"} {
		r := link(text)
		refused(t, r, 400, "invalid")
		if text != "" && !strings.Contains(string(r.body), "figma.com/file/… or PAY-131") {
			t.Errorf("%s: %s", text, r.body)
		}
	}
	if r := link("PAY-999"); r.status != 400 || !strings.Contains(string(r.body), "There is no PAY-999 that you can open.") {
		t.Error(string(r.body))
	}
}

// Whoever may read or change the item may do so with what is attached.
func TestAttachmentsFollowTheirItem(t *testing.T) {
	e := newTeam(t)
	early, mine := e.ideaOf("lead", "discovery"), e.ticketOf("developer")
	secret := e.attach("idea", early.Id, "plans.txt", "plans", true)
	send := func(role contracts.Role, kind, id string) int {
		before := e.token
		defer func() { e.token = before }()
		e.token = string(role)
		return e.send("POST", filePath(kind, id, "a.txt", true), "a", "Content-Type", "application/octet-stream").status
	}
	for _, r := range []response{
		e.as("developer", "GET", listPath("idea", early.Id), nil),
		e.as("developer", "GET", "/attachments/"+secret.Id+"/file", nil),
		e.as("developer", "DELETE", "/attachments/"+secret.Id, nil),
		e.as("developer", "PATCH", "/attachments/"+secret.Id, contracts.AttachmentChange{ForAgent: new(false)}),
		// QA reads tickets, and changes only their own.
		e.as("qa", "POST", "/attachments/link", contracts.NewLink{ItemKind: "ticket", ItemId: mine.Id, Link: "a.com", ForAgent: true}),
	} {
		refused(t, r, 403, "not_allowed")
	}
	if a, b, c := send("developer", "idea", early.Id), send("developer", "ticket", mine.Id), send("qa", "ticket", mine.Id); a != 403 || b != 201 || c != 403 {
		t.Error(a, b, c)
	}
	// The number of an item that is hidden is answered like one that is not there.
	r := e.as("developer", "POST", "/attachments/link", contracts.NewLink{ItemKind: "ticket", ItemId: mine.Id, Link: early.Number, ForAgent: true})
	if r.status != 400 || !strings.Contains(string(r.body), "There is no "+early.Number) {
		t.Error(r.status, string(r.body))
	}

	// What somebody keeps for later is for them alone, also for the Owner.
	developer := e.people["developer"].Id
	if got := send("developer", "person", developer); got != 201 {
		t.Fatal(got)
	}
	if got := send("owner", "person", developer); got != 403 {
		t.Error(got)
	}
	refused(t, e.as("owner", "GET", listPath("person", developer), nil), 403, "not_allowed")
	kept := want[[]contracts.Attachment](t, e.as("developer", "GET", listPath("person", developer), nil), 200)[0]
	refused(t, e.as("owner", "GET", "/attachments/"+kept.Id+"/file", nil), 403, "not_allowed")
	move := func(kind contracts.AttachedTo, id string) response {
		return e.as("developer", "PATCH", "/attachments/"+kept.Id, contracts.AttachmentChange{ItemKind: &kind, ItemId: &id})
	}
	refused(t, move("idea", early.Id), 403, "not_allowed")
	refused(t, move("person", e.people["qa"].Id), 403, "not_allowed")
	if got := want[contracts.Attachment](t, move("ticket", mine.Id), 200); got.ItemId != mine.Id {
		t.Error(got)
	}
	refused(t, move("person", developer), 409, "wrong_step")
}

// The runner does not even hear of what is not for the agent.
func TestNotForTheAgent(t *testing.T) {
	e := newEnv(t)
	idea := e.idea("Refunds")
	e.attach("idea", idea.Id, "for-the-agent.txt", "a", true)
	private := e.attach("idea", idea.Id, "salaries.txt", "b", false)
	want[contracts.CommandAnswer](t, e.send("POST", "/commands/start", startCommand("idea", idea.Id)), 200)
	r := e.send("POST", "/jobs/take", takeCommand("mac"))
	taken := want[contracts.JobDelivery](t, r, 200)
	material := e.send("POST", "/jobs/"+taken.Job.Id+"/material", toolsHere, "Job-Token", taken.Token)
	got := want[contracts.JobMaterial](t, material, 200)
	if got.Attachments == nil || len(*got.Attachments) != 1 || (*got.Attachments)[0].Name != "for-the-agent.txt" {
		t.Errorf("%+v", got.Attachments)
	}
	for _, body := range [][]byte{r.body, material.body} {
		if bytes.Contains(body, []byte("salaries")) || bytes.Contains(body, []byte(private.Id)) || bytes.Contains(body, []byte(*private.Fingerprint)) {
			t.Errorf("the runner hears of it: %s", body)
		}
	}
}

// A stop between the file and its record leaves nothing behind.
func TestAFileWithoutARecordIsCleared(t *testing.T) {
	e := newEnv(t)
	folder, err := files.Open(filepath.Join(e.folder, "files"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := folder.Keep(strings.NewReader("lost")); err != nil {
		t.Fatal(err)
	}
	e.restart()
	if e.onDisk() != 0 {
		t.Error("still there")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	// A record that cannot be saved takes its file with it.
	if _, err := e.service.AttachFile(ctx, e.me, contracts.Attachment{ItemKind: "idea", ItemId: e.idea("x").Id, Name: "a"}, strings.NewReader("a")); err == nil || e.onDisk() != 0 {
		t.Error(err, e.onDisk())
	}
}
