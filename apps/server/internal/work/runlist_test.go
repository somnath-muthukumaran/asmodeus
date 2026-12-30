package work

import (
	"testing"
	"time"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

func TestTheLastHourOfALongRun(t *testing.T) {
	usd := 8.0
	lines := []contracts.CostLine{{Usd: &usd}, {}}
	if got := lastHourOf(lines, 40*time.Minute); *got[0].Usd != 8 {
		t.Error("a short run counts in full", *got[0].Usd)
	}
	got := lastHourOf(lines, 4*time.Hour)
	if *got[0].Usd != 2 || got[1].Usd != nil || usd != 8 {
		t.Error("a quarter of a run of four hours", *got[0].Usd, got[1].Usd, usd)
	}
}
