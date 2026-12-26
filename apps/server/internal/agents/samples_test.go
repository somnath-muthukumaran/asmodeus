package agents

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"testing"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// The kept scores of the sample runs belong to the texts that are built in now.
func TestSamplesRanWithTheseTexts(t *testing.T) {
	body, err := os.ReadFile("../../../runner/src/samples/scores.json")
	if err != nil {
		t.Fatal(err)
	}
	var kept []struct {
		Stage string `json:"stage"`
		Text  string `json:"text"`
	}
	if err := json.Unmarshal(body, &kept); err != nil {
		t.Fatal(err)
	}
	c := catalog(t)
	strategy := c.Strategies()["production"]
	told := map[string]bool{}
	for _, one := range kept {
		var text string
		if one.Stage == "sorting" {
			text = c.Sorting().TextForRunner()
		} else {
			s, err := c.For(Input{Job: Job{Stage: contracts.StageKey(one.Stage)}, StrategyKey: "production", Strategy: strategy})
			if err != nil {
				t.Fatal(err)
			}
			text = s.Instructions().TextForRunner()
		}
		sum := sha256.Sum256([]byte(text))
		if hex.EncodeToString(sum[:]) != one.Text && !told[one.Stage] {
			told[one.Stage] = true
			t.Errorf("The text of %s has changed since its samples ran. Run pnpm --filter @asmodeus/runner samples --keep.", one.Stage)
		}
	}
}
