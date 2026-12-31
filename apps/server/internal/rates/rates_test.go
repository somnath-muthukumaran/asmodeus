package rates

import (
	"context"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const page = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
<gesmes:subject>Reference rates</gesmes:subject><Cube><Cube time='2026-03-09'><Cube currency='USD' rate='1.25'/><Cube currency='INR' rate='100'/></Cube></Cube></gesmes:Envelope>`

func TestTheRateOfTheDay(t *testing.T) {
	asked, body := 0, page
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		asked++
		_, _ = io.WriteString(w, body)
	}))
	defer server.Close()
	folder, now := t.TempDir(), time.Date(2026, 3, 9, 20, 0, 0, 0, time.UTC)
	r := open(folder, server.URL)
	r.now = func() time.Time { return now }
	if r.Of(contracts.CurrencyUSD) != nil || asked != 0 {
		t.Error("dollars need no rate")
	}
	if err := r.Look(context.Background()); err != nil {
		t.Fatal(err)
	}
	for currency, want := range map[contracts.Currency]float64{contracts.CurrencyINR: 80, contracts.CurrencyEUR: 0.8} {
		if got := r.Of(currency); got == nil || math.Abs(got.PerDollar-want) > 1e-9 || got.Day != "2026-03-09" {
			t.Errorf("%s: %+v", currency, got)
		}
	}
	// Once a day, and after a new start it is still known.
	if err := r.Look(context.Background()); err != nil || asked != 1 {
		t.Errorf("asked %d times, %v", asked, err)
	}
	again := open(folder, server.URL)
	again.now = r.now
	if got := again.Of(contracts.CurrencyINR); got == nil || got.PerDollar != 80 {
		t.Errorf("%+v", got)
	}
	// A page that says nonsense changes nothing, and is not asked again at once.
	now, body = now.Add(25*time.Hour), "<html></html>"
	if err := r.Look(context.Background()); err == nil {
		t.Error("nonsense was taken")
	}
	if err := r.Look(context.Background()); err != nil || asked != 2 {
		t.Errorf("asked %d times, %v", asked, err)
	}
	if got := r.last(contracts.CurrencyINR); got == nil || got.PerDollar != 80 {
		t.Errorf("%+v", got)
	}
}
