// Command texts writes the instructions of every stage into a file that only
// this person can read, for sample runs of real agents. It is not part of a
// release.
package main

import (
	"encoding/json"
	"log"
	"os"

	"github.com/somnath-muthukumaran/asmodeus/apps/server/internal/agents"
	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

type one struct {
	Agent  string              `json:"agent"`
	Effort contracts.Effort    `json:"effort"`
	Size   contracts.ModelSize `json:"size"`
	Text   string              `json:"text"`
}

func main() {
	if len(os.Args) != 2 {
		log.Fatal("texts <file>")
	}
	catalog, err := agents.Load()
	if err != nil {
		log.Fatal(err)
	}
	strategy := catalog.Strategies()["production"]
	all := map[string]one{
		"sorting":  {"asmodeus", contracts.EffortLow, contracts.ModelSizeSmall, catalog.Sorting().TextForRunner()},
		"changing": {"asmodeus", contracts.EffortLow, contracts.ModelSizeStandard, catalog.Changing().TextForRunner()},
		"trying":   {"asmodeus", contracts.EffortLow, contracts.ModelSizeStandard, catalog.Trying().TextForRunner()},
		"writing":  {"asmodeus", contracts.EffortLow, contracts.ModelSizeStandard, catalog.WritingSkill().TextForRunner()},
		"page":     {"asmodeus", contracts.EffortLow, contracts.ModelSizeStandard, catalog.WritingPage().TextForRunner()},
	}
	for _, stage := range []contracts.StageKey{
		"discovery", "prd", "map", "screens", "slicing", "plan", "tests", "build", "review", "testing",
	} {
		s, err := catalog.For(agents.Input{Job: agents.Job{Stage: stage}, StrategyKey: "production", Strategy: strategy})
		if err != nil {
			log.Fatal(err)
		}
		all[string(stage)] = one{s.Agent.Value, s.Effort.Value, s.Size.Value, s.Instructions().TextForRunner()}
	}
	body, err := json.Marshal(all)
	if err != nil {
		log.Fatal(err)
	}
	if err := os.WriteFile(os.Args[1], body, 0o600); err != nil {
		log.Fatal(err)
	}
}
