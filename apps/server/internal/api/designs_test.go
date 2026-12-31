package api

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func designFile(file, text string) contracts.DesignFile {
	sum := sha256.Sum256([]byte(text))
	return contracts.DesignFile{File: file, Fingerprint: hex.EncodeToString(sum[:])}
}

// report says what stands in the folder, and sends what is asked for.
func report(a *agents, files map[string]string) {
	a.t.Helper()
	body := contracts.DesignFolder{Files: []contracts.DesignFile{}}
	texts := map[string]string{}
	for file, text := range files {
		one := designFile(file, text)
		body.Files, texts[one.Fingerprint] = append(body.Files, one), text
	}
	path := "/repositories/" + a.repo.Id + "/designs"
	for _, print := range want[contracts.DesignsWanted](a.t, a.send("PUT", path, body), 200).Fingerprints {
		if got := a.send("POST", path+"/texts", contracts.DesignText{Text: texts[print]}); got.status != 204 {
			a.t.Fatalf("status %d: %s", got.status, got.body)
		}
	}
	if left := want[contracts.DesignsWanted](a.t, a.send("PUT", path, body), 200); len(left.Fingerprints) > 0 {
		a.t.Fatalf("still wanted: %v", left)
	}
}

func designsOf(a *agents) contracts.Designs {
	a.t.Helper()
	return want[contracts.Designs](a.t, a.send("GET", "/designs", nil), 200)
}

func TestTheFilesOfTheFolderAreTheScreens(t *testing.T) {
	a := newAgents(t, "production")
	report(a, map[string]string{
		"refunds/refund-form/default.html": "<h1>Refund</h1>", "refunds/refund-form/empty.html": "<p>Nothing</p>",
		"refunds/history.html": "<h1>History</h1>", "start.html": "<h1>Start</h1>",
	})
	got := map[string]contracts.Screen{}
	for _, one := range designsOf(a).Screens {
		got[one.Folder] = one
	}
	form := got["refunds/refund-form"]
	if len(got) != 3 || form.Name != "Refund form" || form.Flow != "Refunds" || form.Files.Main == nil || form.Files.Empty == nil ||
		form.Files.Error != nil || form.State != contracts.ScreenStateDrawing {
		t.Fatalf("%+v", got)
	}
	if one := got["refunds/history"]; one.Flow != "Refunds" || one.Name != "History" {
		t.Fatalf("%+v", one)
	}
	if one := got["start"]; one.Flow != "Other screens" {
		t.Fatalf("%+v", one)
	}

	// The same files again change nothing. A file less, and its screen is gone.
	report(a, map[string]string{"refunds/refund-form/default.html": "<h1>Refund it</h1>"})
	now := designsOf(a).Screens
	if len(now) != 1 || now[0].Id != form.Id || now[0].Revision == form.Revision {
		t.Fatalf("%+v", now)
	}
	report(a, map[string]string{"refunds/refund-form/default.html": "<h1>Refund it</h1>"})
	if again := designsOf(a).Screens; again[0].Revision != now[0].Revision {
		t.Fatal("changed without a change")
	}
}

func TestAFileOutsideTheFolderIsRefused(t *testing.T) {
	a := newAgents(t, "production")
	for _, file := range []string{"../a.html", "/etc/a.html", "a/../../b.html", "a.md", "a//b.html", "a\n.html", ".html"} {
		refused(t, a.send("PUT", "/repositories/"+a.repo.Id+"/designs",
			contracts.DesignFolder{Files: []contracts.DesignFile{designFile(file, "x")}}), 400, contracts.ErrorCodeInvalid)
	}
}

func TestWhoSeesAndReportsDesigns(t *testing.T) {
	e := newTeam(t)
	idea := e.ideaOf("owner", contracts.IdeaStateScreens)
	yes := true
	idea.ScreensChange = &yes
	testkit.Save(t, e.store, &idea)
	if got := want[contracts.Designs](t, e.as("lead", "GET", "/designs", nil), 200); len(got.Items) != 1 || got.Items[0].ItemId != idea.Id {
		t.Fatalf("%+v", got)
	}
	// Without early access nobody hears of the idea.
	r := e.as("developer", "GET", "/designs", nil)
	if got := want[contracts.Designs](t, r, 200); len(got.Items) != 0 || strings.Contains(string(r.body), idea.Id) {
		t.Fatalf("%s", r.body)
	}
	refused(t, e.as("developer", "PUT", "/repositories/x/designs", contracts.DesignFolder{Files: []contracts.DesignFile{}}), 403, contracts.ErrorCodeNotAllowed)
	refused(t, e.as("developer", "POST", "/repositories/x/designs/texts", contracts.DesignText{Text: "x"}), 403, contracts.ErrorCodeNotAllowed)
}

func TestADrawnScreenIsShownInAClosedFrame(t *testing.T) {
	a := newAgents(t, "production")
	text := "<h1>Größe</h1><script>alert(1)</script>"
	report(a, map[string]string{"start.html": text})
	address := *designsOf(a).Screens[0].Files.Main.Address
	open := func(address string) (*http.Response, string) {
		t.Helper()
		r, err := http.Get(a.server.URL + address)
		if err != nil {
			t.Fatal(err)
		}
		defer r.Body.Close()
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Fatal(err)
		}
		return r, string(body)
	}
	r, body := open(address)
	if r.StatusCode != 200 || body != text || r.Header.Get("Content-Type") != "text/html; charset=utf-8" {
		t.Fatalf("%d %s", r.StatusCode, body)
	}
	rules := r.Header.Get("Content-Security-Policy")
	if !strings.HasPrefix(rules, "sandbox; default-src 'none';") || strings.Contains(rules, "allow-") || strings.Contains(rules, "script-src") {
		t.Fatal(rules)
	}

	// Only the whole address opens it, and not for long.
	for _, wrong := range []string{address[:len(address)-1] + "x", address[:len(address)-64], "/shown/", "/shown/" + strings.Repeat("0", 128)} {
		if r, body := open(wrong); r.StatusCode != 404 || strings.Contains(body, "Größe") {
			t.Fatalf("%s: %d %s", wrong, r.StatusCode, body)
		}
	}
	a.offset.Add(int64(24 * time.Hour))
	if r, _ := open(address); r.StatusCode != 200 {
		t.Fatal("ends too early")
	}
	a.offset.Add(int64(24 * time.Hour))
	if r, _ := open(address); r.StatusCode != 404 {
		t.Fatal("never ends")
	}
}

func TestTheScreensOfAnIdeaFollowItsYes(t *testing.T) {
	a := newAgents(t, "production")
	rows := []contracts.MapRow{row("S1", "Pay"), row("S2", "See the rest")}
	mapped(a, &rows)
	report(a, map[string]string{"pay/screen-s1/default.html": "<h1>Pay</h1>"})
	drawn := designsOf(a).Screens[0]
	a.started("Pay later")
	a.work()
	a.yes(contracts.DecisionKindWhat)
	a.work()
	see := func(kind contracts.ItemKind, items int, state contracts.ScreenState) []contracts.DesignedItem {
		t.Helper()
		got := designsOf(a).Items
		if len(got) != items || got[0].ItemKind != kind {
			t.Fatalf("%+v", got)
		}
		for _, item := range got {
			for _, one := range item.Screens {
				if one.State != state || (one.ScreenId != nil) != (one.RowId == "S1") {
					t.Fatalf("%+v", got)
				}
			}
		}
		return got
	}
	first := see(contracts.ItemKindIdea, 1, contracts.ScreenStateInReview)
	if len(first[0].Screens) != 2 || *first[0].Screens[0].ScreenId != drawn.Id {
		t.Fatalf("%+v", first)
	}
	a.sendBack(contracts.DecisionKindLook, "Bigger", contracts.StageKeyScreens)
	see(contracts.ItemKindIdea, 1, contracts.ScreenStateChangesAsked)
	a.work()
	a.yes(contracts.DecisionKindLook)
	see(contracts.ItemKindIdea, 1, contracts.ScreenStateSigned)
	a.work()
	a.yes(contracts.DecisionKindPlanPrice)
	see(contracts.ItemKindTicket, len(a.tickets()), contracts.ScreenStateSigned)
}
