package api

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) general() contracts.General {
	e.t.Helper()
	return want[contracts.General](e.t, e.send("GET", "/organisation", nil), 200)
}

// inOrganisation makes sure that there is one.
func (e *env) inOrganisation() {
	e.t.Helper()
	org := contracts.Organisation{Name: "Acme", TimeZone: "UTC"}
	if all := testkit.List[contracts.Organisation](e.t, e.store); len(all) > 0 {
		org = all[0]
	}
	org.ShortName, org.Storage = "AC", contracts.OrganisationStorageLocal
	testkit.Save(e.t, e.store, &org)
}

func TestGeneralSettings(t *testing.T) {
	e := newTeam(t)
	e.inOrganisation()
	// Each one can be changed alone, stands in Activity and can be put back.
	for _, c := range []struct {
		change contracts.OrganisationChange
		key    contracts.SettingKey
	}{
		{contracts.OrganisationChange{Name: new("  Other   name ")}, "organisation_name"},
		{contracts.OrganisationChange{ShortName: new("OTH")}, "organisation_short_name"},
		{contracts.OrganisationChange{TimeZone: new("Asia/Kolkata")}, "time_zone"},
		{contracts.OrganisationChange{WorkDays: &[]contracts.WorkDay{"sunday", "monday"}}, "work_days"},
		{contracts.OrganisationChange{Currency: new(contracts.CurrencyINR)}, "currency"},
		{contracts.OrganisationChange{LogTime: new(contracts.LogTime("1 year"))}, "log_time"},
		{contracts.OrganisationChange{SignedInDays: new(contracts.OrganisationChangeSignedInDays(7))}, "signed_in_days"},
	} {
		before := e.general()
		c.change.Revision = before.Revision
		after := want[contracts.General](t, e.send("PATCH", "/organisation", c.change), 200)
		if after.Revision == before.Revision {
			t.Fatalf("%s did not change", c.key)
		}
		entry := e.activity("owner", "")[0]
		if entry.Setting == nil || entry.Setting.Setting != c.key {
			t.Fatalf("%s: %+v", c.key, entry)
		}
		if got := e.restore("owner", entry); got.status >= 300 {
			t.Fatalf("%s cannot be put back: %d %s", c.key, got.status, got.body)
		}
		back := e.general()
		back.Revision, before.Revision = 0, 0
		one, _ := json.Marshal(before)
		two, _ := json.Marshal(back)
		if !bytes.Equal(one, two) {
			t.Fatalf("%s\n%s\n%s", c.key, one, two)
		}
	}
	for name, c := range map[string]contracts.OrganisationChange{
		"no name":      {Name: new("  ")},
		"a long short": {ShortName: new("ABCDE")},
		"no zone":      {TimeZone: new("Nowhere/Land")},
		"their zone":   {TimeZone: new("Local")},
		"no days":      {WorkDays: &[]contracts.WorkDay{}},
	} {
		c.Revision = e.general().Revision
		if got := e.send("PATCH", "/organisation", c); got.status != 400 {
			t.Errorf("%s: %d %s", name, got.status, got.body)
		}
	}
	if got := e.send("PATCH", "/organisation", contracts.OrganisationChange{Revision: e.general().Revision - 1, Name: new("Late")}); got.status != 409 {
		t.Errorf("an old page wins: %d", got.status)
	}
}

func TestANewOwner(t *testing.T) {
	e := newTeam(t)
	e.inOrganisation()
	next := func() contracts.Person {
		for _, p := range testkit.List[contracts.Person](t, e.store) {
			if slices.Contains(p.Roles, contracts.RoleDeveloper) {
				return p
			}
		}
		t.Fatal("no developer")
		return contracts.Person{}
	}()
	answer := func(yes bool) response {
		return e.as("developer", "POST", "/organisation/offer/answer", contracts.OwnerAnswer{Accepts: yes})
	}
	refused(t, e.send("POST", "/organisation/offer", contracts.OwnerOffer{PersonId: e.me.Id}), 400, contracts.ErrorCodeInvalid)
	refused(t, answer(true), 409, contracts.ErrorCodeWrongStep)

	for _, end := range []string{"taken back", "declined"} {
		if got := want[contracts.General](t, e.send("POST", "/organisation/offer", contracts.OwnerOffer{PersonId: next.Id}), 200); got.Offer == nil || got.Offer.PersonId != next.Id {
			t.Fatalf("%+v", got.Offer)
		}
		if box := e.as("developer", "GET", "/inbox", nil); !strings.Contains(string(box.body), "owner_offered") {
			t.Fatalf("the inbox says nothing: %s", box.body)
		}
		if box := e.as("qa", "GET", "/inbox", nil); strings.Contains(string(box.body), "owner_offered") {
			t.Fatal("somebody else hears of it")
		}
		// Until they accept, nothing changes.
		if now := testkit.Get[contracts.Person](t, e.store, next.Id); !slices.Equal(now.Roles, next.Roles) {
			t.Fatalf("%v", now.Roles)
		}
		refused(t, e.as("qa", "POST", "/organisation/offer/answer", contracts.OwnerAnswer{Accepts: true}), 409, contracts.ErrorCodeWrongStep)
		if end == "declined" {
			if got := answer(false); got.status >= 300 {
				t.Fatalf("%d %s", got.status, got.body)
			}
		} else {
			want[contracts.General](t, e.send("DELETE", "/organisation/offer", nil), 200)
		}
		refused(t, answer(true), 409, contracts.ErrorCodeWrongStep)
	}
	want[contracts.General](t, e.send("POST", "/organisation/offer", contracts.OwnerOffer{PersonId: next.Id}), 200)
	if got := answer(true); got.status >= 300 {
		t.Fatalf("%d %s", got.status, got.body)
	}
	was, is := testkit.Get[contracts.Person](t, e.store, e.me.Id), testkit.Get[contracts.Person](t, e.store, next.Id)
	if !slices.Equal(was.Roles, []contracts.Role{"admin"}) || !slices.Equal(is.Roles, []contracts.Role{"owner"}) {
		t.Fatalf("%v %v", was.Roles, is.Roles)
	}
	refused(t, e.send("POST", "/organisation/offer", contracts.OwnerOffer{PersonId: next.Id}), 403, contracts.ErrorCodeNotAllowed)
}

func TestExportEverything(t *testing.T) {
	e := newTeam(t)
	e.inOrganisation()
	idea := e.idea("Pay / later ../../x")
	testkit.Document(t, e.store, "idea", idea.Id, "# Pay later\n\nWords")
	ticket := e.ticket(idea.Id)
	e.attach("ticket", ticket.Id, "notes.txt", "some notes", true)
	e.begin("idea", idea.Id)
	got := e.send("GET", "/organisation/export", nil)
	if got.status != 200 {
		t.Fatalf("%d %s", got.status, got.body)
	}
	archive, err := zip.NewReader(bytes.NewReader(got.body), int64(len(got.body)))
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]string{}
	for _, one := range archive.File {
		file, err := one.Open()
		if err != nil {
			t.Fatal(err)
		}
		content, err := io.ReadAll(file)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(one.Name, "..") || strings.HasPrefix(one.Name, "/") || found[one.Name] != "" {
			t.Errorf("a wrong name: %s", one.Name)
		}
		if strings.HasSuffix(one.Name, ".json") && !json.Valid(content) {
			t.Errorf("%s is no JSON", one.Name)
		}
		// No session and no secret of the server is in it.
		if bytes.Contains(content, []byte(e.token)) {
			t.Errorf("the session stands in %s", one.Name)
		}
		found[one.Name] = string(content)
	}
	for _, name := range []string{"json/idea.json", "json/ticket.json", "json/person.json", "json/app.json", "json/history.json", "README.md", "decisions.md",
		"PAY/ideas/" + idea.Number + ".md", "PAY/tickets/" + ticket.Number + ".md"} {
		if found[name] == "" {
			t.Errorf("%s is missing", name)
		}
	}
	document, file := false, false
	for name, content := range found {
		document = document || strings.HasPrefix(name, "PAY/ideas/"+idea.Number+"/") && content == "# Pay later\n\nWords"
		file = file || strings.HasPrefix(name, "files/") && content == "some notes"
	}
	if !document || !file {
		t.Errorf("document %v, attached file %v", document, file)
	}
}

func TestDeleteTheOrganisation(t *testing.T) {
	e := newTeam(t)
	e.inOrganisation()
	name := e.general().Name
	ticket := e.ticket("")
	e.attach("ticket", ticket.Id, "notes.txt", "some notes", true)
	refused(t, e.send("DELETE", "/organisation", contracts.OrganisationDeletion{Name: name + "x"}), 400, contracts.ErrorCodeInvalid)
	refused(t, e.as("admin", "DELETE", "/organisation", contracts.OrganisationDeletion{Name: name}), 403, contracts.ErrorCodeNotAllowed)
	if len(testkit.List[contracts.Ticket](t, e.store)) == 0 {
		t.Fatal("it is gone too early")
	}
	if got := e.send("DELETE", "/organisation", contracts.OrganisationDeletion{Name: name}); got.status >= 300 {
		t.Fatalf("%d %s", got.status, got.body)
	}
	if empty, err := e.store.Empty(); err != nil || !empty {
		t.Fatal("something is left", err)
	}
	if all, err := e.service.FilesInUse(); err != nil || len(all) != 0 {
		t.Fatal(all, err)
	}
	// Whoever was signed in is not any more.
	refused(t, e.send("GET", "/me", nil), 401, contracts.ErrorCodeNotSignedIn)
	// A new start begins from nothing.
	e.restart()
	if len(testkit.List[contracts.Person](t, e.store)) != 1 || len(testkit.List[contracts.Ticket](t, e.store)) != 0 {
		t.Fatal("the old data came back")
	}
}

func TestWorkingDays(t *testing.T) {
	e := newTeam(t)
	e.inOrganisation()
	change := func(c contracts.OrganisationChange) {
		c.Revision = e.general().Revision
		want[contracts.General](t, e.send("PATCH", "/organisation", c), 200)
	}
	change(contracts.OrganisationChange{TimeZone: new("Pacific/Auckland"), WorkDays: &[]contracts.WorkDay{"monday", "tuesday"}})
	// It is Monday there already, and Sunday elsewhere.
	sunday := time.Date(2026, 3, 8, 13, 0, 0, 0, time.UTC)
	for hours, wanted := range map[int]bool{0: true, 24: true, 48: false, -24: false} {
		if got, err := e.service.IsWorkDay(sunday.Add(time.Duration(hours) * time.Hour)); err != nil || got != wanted {
			t.Errorf("%d hours: %v %v", hours, got, err)
		}
	}
}
