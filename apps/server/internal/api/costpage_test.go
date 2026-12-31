package api

import (
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/costs"
	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/testkit"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestEveryViewOfTheCostsHasTheSameSum(t *testing.T) {
	e := newTeam(t)
	second, _ := testkit.App(t, e.store, "SEC", "mvp")
	ticket := e.ticketOf("developer")
	// A Wednesday in the middle of a month.
	noon := time.Date(2030, 5, 15, 12, 0, 0, 0, time.UTC)
	e.due(noon.Sub(e.service.Now()))
	add := func(job string, change func(*contracts.CostLine), usd float64, at time.Time) {
		line := contracts.CostLine{
			JobId: job, Delivery: 1, AppId: e.app.Id, PersonId: e.people["developer"].Id, Provider: "claude", Model: "m", Size: "small",
			HowKnown: "reported", Usd: &usd, CountsAs: &usd, Time: at,
		}
		change(&line)
		testkit.Save(t, e.store, &line)
	}
	add("a", func(l *contracts.CostLine) { l.TicketId = &ticket.Id }, 1.1, noon)
	add("b", func(l *contracts.CostLine) { l.TicketId = &ticket.Id; l.Provider = "codex" }, 2.2, noon.AddDate(0, 0, -2))
	add("c", func(l *contracts.CostLine) { l.AppId = second.Id; l.PersonId = "gone"; l.Stopped = true }, 4.4, noon.AddDate(0, 0, -3))
	add("d", func(l *contracts.CostLine) { l.AppId = "" }, 0.3, noon.AddDate(0, 0, -14))
	add("e", func(l *contracts.CostLine) { l.Usd = nil }, 9, noon)
	add("old", func(*contracts.CostLine) {}, 50, noon.AddDate(0, 0, -15))

	get := func(query string) contracts.CostOverview {
		return want[contracts.CostOverview](t, e.send("GET", "/costs/overview"+query, nil), 200)
	}
	for period, sum := range map[string]float64{"today": 1.1, "week": 3.3, "month": 8} {
		for _, by := range []string{"app", "ticket", "person", "provider"} {
			got := get("?period=" + period + "&by=" + by)
			all, notKnown := []float64{}, 0
			for _, row := range got.Rows {
				all, notKnown = append(all, row.Sum.Usd), notKnown+row.Sum.NotKnown
			}
			if costs.Add(all...) != sum || got.Sum.Usd != sum || notKnown != 1 || got.Today.Usd != 1.1 || got.Week.Usd != 3.3 || got.Month.Usd != 8 {
				t.Errorf("%s by %s: %v %d %+v", period, by, all, notKnown, got)
			}
		}
	}
	got := get("")
	if got.Day != "2030-05-15" || text(got.Rows[0].Name) != second.Name || got.Rows[1].Tickets != 1 || got.Rows[2].Name != nil {
		t.Errorf("%+v", got.Rows)
	}
	if rows := get("?by=person").Rows; rows[0].Key != "gone" || rows[0].Name != nil {
		t.Errorf("%+v", rows)
	}
	one := get("?by=ticket&appId=" + e.app.Id)
	if one.Month.Usd != 8 || one.Sum.Usd != 3.3 || text(one.Rows[0].Number) != ticket.Number || one.Rows[1].Key != "" {
		t.Errorf("%+v", one)
	}
	third, _ := testkit.App(t, e.store, "TRD", "mvp")
	if rows := get("").Rows; len(rows) != 4 || rows[3].Key != third.Id || rows[3].Sum.Usd != 0 || len(get("?period=week").Rows) != 1 {
		t.Errorf("%+v", rows)
	}
	// Who may not see tickets reads no title here either.
	want[contracts.AccessTable](t, e.change("owner", "tickets", "admin", "off"), 200)
	hidden := want[contracts.CostOverview](t, e.as("admin", "GET", "/costs/overview?by=ticket", nil), 200)
	for _, row := range hidden.Rows {
		if row.Name != nil || row.Number != nil {
			t.Errorf("%+v", row)
		}
	}
	refused(t, e.send("GET", "/costs/overview?by=stage", nil), 400, contracts.ErrorCodeInvalid)
	refused(t, e.send("GET", "/costs/overview?appId=none", nil), 404, contracts.ErrorCodeNotFound)
}

func TestMonthlyLimits(t *testing.T) {
	e := newTeam(t)
	copies := 2
	app := testkit.Get[contracts.App](t, e.store, e.app.Id)
	app.Limits = &contracts.Limits{CopiesAtOnce: &copies}
	testkit.Save(t, e.store, &app)
	set := func(role contracts.Role, app *string, usd *float64) response {
		return e.as(role, "PUT", "/costs/limits", contracts.MonthLimit{AppId: app, MonthUSD: usd})
	}
	want[contracts.MonthLimit](t, set("admin", &app.Id, new(60.0)), 200)
	want[contracts.MonthLimit](t, set("owner", nil, new(400.0)), 200)
	refused(t, set("lead", nil, new(4.0)), 403, contracts.ErrorCodeNotAllowed)
	refused(t, set("owner", nil, new(0.0)), 400, contracts.ErrorCodeInvalid)
	refused(t, set("owner", nil, new(1.234)), 400, contracts.ErrorCodeInvalid)
	refused(t, set("owner", new("none"), new(1.0)), 404, contracts.ErrorCodeNotFound)
	now := testkit.Get[contracts.App](t, e.store, app.Id)
	if *now.Limits.MonthUSD != 60 || *now.Limits.CopiesAtOnce != 2 {
		t.Errorf("%+v", now.Limits)
	}
	if got := want[contracts.CostOverview](t, e.send("GET", "/costs/overview", nil), 200); got.Limit == nil || *got.Limit != 400 {
		t.Errorf("%+v", got)
	}
	want[contracts.MonthLimit](t, set("owner", &app.Id, nil), 200)
	if now = testkit.Get[contracts.App](t, e.store, app.Id); now.Limits.MonthUSD != nil || now.Limits.CopiesAtOnce == nil {
		t.Errorf("%+v", now.Limits)
	}
	want[contracts.AppDetails](t, e.archiveApp(app.Id, true), 200)
	if got := set("owner", &app.Id, new(5.0)); got.status != 409 {
		t.Error("the limit of an archived app changes", got.status)
	}
	// Who sets the settings but may not see money sets no amount.
	want[contracts.AccessTable](t, e.change("owner", "costs", "admin", "off"), 200)
	refused(t, set("admin", nil, new(4.0)), 403, contracts.ErrorCodeNotAllowed)
}

func TestAskingToSeeTheCosts(t *testing.T) {
	e := newTeam(t)
	ask := func(method string, role contracts.Role) contracts.CostRequest {
		return want[contracts.CostRequest](t, e.as(role, method, "/costs/request", nil), 200)
	}
	told := func(role contracts.Role) (n int) {
		for _, news := range want[contracts.Inbox](t, e.as(role, "GET", "/inbox", nil), 200).News {
			if news.Kind == contracts.InboxNewsKindCostsAsked {
				n++
			}
		}
		return n
	}
	saysIn(t, e.as("owner", "PUT", "/costs/request", nil), 409, "already")
	first := ask("PUT", "developer")
	if first.At == nil || !ask("PUT", "developer").At.Equal(*first.At) || told("owner") != 1 || told("lead") != 0 || told("developer") != 0 {
		t.Fatal(first, told("owner"), told("lead"))
	}
	refused(t, e.as("developer", "GET", "/costs/overview", nil), 403, contracts.ErrorCodeNotAllowed)
	if ask("DELETE", "developer").At != nil || told("owner") != 0 {
		t.Error("not taken back")
	}
	ask("PUT", "developer")
	want[contracts.AccessTable](t, e.change("owner", "costs", "developer", "view"), 200)
	if told("owner") != 0 {
		t.Error("the question stays after the yes")
	}
	want[contracts.AccessTable](t, e.change("owner", "costs", "developer", "off"), 200)
	e.due(8 * 24 * time.Hour)
	if told("owner") != 0 || ask("GET", "developer").At != nil {
		t.Error("an old question stays")
	}
	if ask("PUT", "developer").At == nil || told("owner") != 1 {
		t.Error("it cannot be asked again")
	}
}
