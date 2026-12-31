// Package rates turns dollars into the currency that an organisation chose. The
// providers bill in dollars. The rate comes once a day from the European Central
// Bank, which publishes it for everybody. Nothing is sent there.
package rates

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

const (
	source = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
	// lookEvery is how old a rate may be before a new one is looked for, and
	// againAfter how long a try that failed is not repeated.
	lookEvery, againAfter = 24 * time.Hour, time.Hour
	longest               = 1 << 20
)

// known is what the last look found.
type known struct {
	Day     string             `json:"day"`
	Looked  time.Time          `json:"looked"`
	PerEuro map[string]float64 `json:"perEuro"`
}

// Rates knows the last rate, also after a new start.
type Rates struct {
	path, source string
	now          func() time.Time
	http         *http.Client

	mu    sync.Mutex
	known known
	tried time.Time
}

// Open reads what is kept in the folder.
func Open(folder string) *Rates { return open(folder, source) }

func open(folder, source string) *Rates {
	r := &Rates{path: filepath.Join(folder, "rate.json"), source: source, now: time.Now, http: &http.Client{Timeout: 5 * time.Second}}
	if kept, err := os.ReadFile(r.path); err == nil {
		_ = json.Unmarshal(kept, &r.known)
	}
	return r
}

// Of is the rate for a currency, or nothing for dollars and while none is known.
// A rate that is too old is still better than none, and a new one is on its way.
func (r *Rates) Of(currency contracts.Currency) *contracts.ShownMoney {
	if r == nil || currency == "" || currency == contracts.CurrencyUSD {
		return nil
	}
	r.mu.Lock()
	due := r.now().Sub(r.known.Looked) > lookEvery && r.now().Sub(r.tried) > againAfter
	r.mu.Unlock()
	if due {
		go func() {
			if err := r.Look(context.Background()); err != nil {
				log.Printf("no new rate for the currency: %v", err)
			}
		}()
	}
	return r.last(currency)
}

func (r *Rates) last(currency contracts.Currency) *contracts.ShownMoney {
	r.mu.Lock()
	defer r.mu.Unlock()
	dollar, one := r.known.PerEuro["USD"], 1.0
	if currency != contracts.CurrencyEUR {
		one = r.known.PerEuro[string(currency)]
	}
	if dollar <= 0 || one <= 0 {
		return nil
	}
	return &contracts.ShownMoney{Currency: currency, PerDollar: one / dollar, Day: r.known.Day}
}

// Look asks for the rate of the day, unless it was asked for just now.
func (r *Rates) Look(ctx context.Context) error {
	r.mu.Lock()
	if now := r.now(); now.Sub(r.known.Looked) <= lookEvery || now.Sub(r.tried) <= againAfter {
		r.mu.Unlock()
		return nil
	}
	r.tried = r.now()
	r.mu.Unlock()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, r.source, nil)
	if err != nil {
		return err
	}
	response, err := r.http.Do(request)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return errors.New(response.Status)
	}
	var page struct {
		Day struct {
			Time  string `xml:"time,attr"`
			Rates []struct {
				Currency string  `xml:"currency,attr"`
				Rate     float64 `xml:"rate,attr"`
			} `xml:"Cube"`
		} `xml:"Cube>Cube"`
	}
	if err := xml.NewDecoder(io.LimitReader(response.Body, longest)).Decode(&page); err != nil {
		return err
	}
	found := known{Day: page.Day.Time, Looked: r.now(), PerEuro: map[string]float64{}}
	for _, one := range page.Day.Rates {
		found.PerEuro[one.Currency] = one.Rate
	}
	if _, err := time.Parse(time.DateOnly, found.Day); err != nil || found.PerEuro["USD"] <= 0 {
		return errors.New("the page of the rates cannot be read")
	}
	kept, err := json.Marshal(found)
	if err != nil {
		return err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.known = found
	return os.WriteFile(r.path, kept, 0o600)
}
