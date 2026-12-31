package api

import (
	"slices"
	"strings"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func (e *env) live(release string) (keys string, steps map[contracts.GoLiveKey]contracts.GoLiveStep) {
	e.t.Helper()
	steps = map[contracts.GoLiveKey]contracts.GoLiveStep{}
	var all []string
	for _, one := range want[contracts.GoLive](e.t, e.send("GET", "/releases/"+release+"/go-live", nil), 200).Steps {
		if one.Title == "" || one.Why == "" || len(one.How) < 3 {
			e.t.Errorf("%s says too little", one.Key)
		}
		all, steps[one.Key] = append(all, string(one.Key)), one
	}
	return strings.Join(all, " "), steps
}

func (e *env) runsWith(parts ...contracts.RunPart) {
	e.t.Helper()
	app := testkit.Get[contracts.App](e.t, e.store, e.app.Id)
	app.RunRecipe = &contracts.RunRecipe{Parts: parts}
	testkit.Save(e.t, e.store, &app)
}

func TestTheGoLivePackIsMadeFromTheApp(t *testing.T) {
	e := newTeam(t)
	release := want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: e.app.Id, Name: "1"}), 201)
	mark := func(role contracts.Role, key contracts.GoLiveKey, answer contracts.GoLiveState, person *string) response {
		return e.as(role, "POST", "/commands/mark-todo", contracts.MarkTodoCommand{
			CommandId: id(), ReleaseId: release.Id, Key: key, Answer: answer, PersonId: person,
		})
	}
	qa := e.people["qa"]
	web := contracts.RunPart{
		RepositoryId: e.repo.Id, Kind: contracts.RunKindOpens, Settings: []string{"STRIPE_SECRET_KEY", "SMTP_URL"},
		Database: &contracts.RunDatabase{Kind: "postgres", Setting: "DATABASE_URL"},
	}
	e.runsWith(web)
	keys, steps := e.live(release.Id)
	if keys != "hosting address live_keys backups monitoring legal on_call payment email" {
		t.Fatal(keys)
	}
	if !slices.Equal(steps["live_keys"].Settings, []string{"STRIPE_SECRET_KEY", "SMTP_URL", "DATABASE_URL"}) ||
		!slices.Equal(steps["payment"].Settings, []string{"STRIPE_SECRET_KEY"}) || !slices.Equal(steps["email"].Settings, []string{"SMTP_URL"}) {
		t.Fatalf("%+v", steps)
	}

	// Only after the release is ready, and only for who may change it.
	refused(t, mark("lead", "legal", "done", nil), 409, contracts.ErrorCodeWrongStep)
	release = testkit.Get[contracts.Release](t, e.store, release.Id)
	for _, next := range []contracts.ReleaseState{contracts.ReleaseStateMerging, contracts.ReleaseStateReadyToRelease} {
		release.State = next
		testkit.Save(t, e.store, &release)
	}
	refused(t, mark("developer", "legal", "done", nil), 403, contracts.ErrorCodeNotAllowed)
	refused(t, mark("lead", "handing_out", "done", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, mark("lead", "on_call", "done", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, mark("lead", "legal", "done", &e.me.Id), 400, contracts.ErrorCodeInvalid)
	for _, key := range []contracts.GoLiveKey{"live_keys", "legal", "hosting"} {
		want[contracts.CommandAnswer](t, mark("lead", key, "done", nil), 200)
	}
	want[contracts.CommandAnswer](t, mark("lead", "email", "not_needed", nil), 200)
	want[contracts.CommandAnswer](t, mark("lead", "on_call", "done", &qa.Id), 200)
	want[contracts.CommandAnswer](t, mark("lead", "hosting", "open", nil), 200)
	_, steps = e.live(release.Id)
	if steps["live_keys"].State != "done" || steps["legal"].State != "done" || steps["hosting"].State != "open" ||
		steps["email"].State != "not_needed" || *steps["on_call"].PersonId != qa.Id || steps["on_call"].At == nil {
		t.Fatalf("%+v", steps)
	}

	// The next release knows it, and a new setting opens the step again.
	next := want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: e.app.Id, Name: "2"}), 201)
	web.Settings = append(web.Settings, "MAP_KEY")
	e.runsWith(web)
	_, steps = e.live(next.Id)
	if one := steps["live_keys"]; one.State != "open" || one.AddedSince == nil || !slices.Equal(*one.AddedSince, []string{"MAP_KEY"}) ||
		steps["legal"].State != "done" {
		t.Fatalf("%+v", steps)
	}
	want[contracts.CommandAnswer](t, mark("lead", "live_keys", "done", nil), 200)
	if _, steps = e.live(next.Id); steps["live_keys"].State != "done" {
		t.Fatalf("%+v", steps["live_keys"])
	}

	// Who has left is called by nobody.
	qa = testkit.Get[contracts.Person](t, e.store, qa.Id)
	qa.Status = contracts.PersonStatusDeactivated
	testkit.Save(t, e.store, &qa)
	if _, steps = e.live(next.Id); steps["on_call"].State != "open" {
		t.Fatalf("%+v", steps["on_call"])
	}
	refused(t, mark("lead", "on_call", "done", &qa.Id), 400, contracts.ErrorCodeInvalid)
}

func TestWhatDoesNotOpenIsHandedOut(t *testing.T) {
	e := newEnv(t)
	release := want[contracts.Release](t, e.send("POST", "/releases", contracts.ReleaseNew{AppId: e.app.Id, Name: "1"}), 201)
	e.runsWith(contracts.RunPart{RepositoryId: e.repo.Id, Kind: contracts.RunKindCommand, Settings: []string{}})
	if keys, _ := e.live(release.Id); keys != "handing_out legal on_call" {
		t.Fatal(keys)
	}
	e.runsWith(contracts.RunPart{RepositoryId: e.repo.Id, Kind: contracts.RunKindCommand, Settings: []string{"MAIL_KEY"}})
	if keys, _ := e.live(release.Id); keys != "handing_out live_keys legal on_call email" {
		t.Fatal(keys)
	}
}

// “Put it live” is a question. The answer says where the app stops.
func TestPutItLiveIsAnswered(t *testing.T) {
	e := newEnv(t)
	c := want[contracts.Chat](t, e.send("POST", "/chats", newChat("Put it live")), 201)
	w := e.taken()
	if w.Step != "reading" || !strings.Contains(w.Instructions, "put the app live") {
		t.Fatalf("%+v", w)
	}
	want[contracts.Message](t, e.handIn(w, contracts.MessageAnswer{Wishes: &[]contracts.SortedWish{
		{Kind: contracts.WishKindQuestion, Understood: "They want it live.", Risks: []contracts.RiskKind{}, Sure: true},
	}}), 200)
	w = e.taken()
	if w.Step != "answering" || !strings.Contains(w.Instructions, "stops at “Ready to release”") || !strings.Contains(w.Instructions, "go-live pack") {
		t.Fatalf("%+v", w)
	}
	if len(e.messages(c.Id)) != 1 {
		t.Fatal("something else came of it")
	}
}
