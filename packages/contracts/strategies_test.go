package contracts

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestStrategyProblem(t *testing.T) {
	var cases []struct {
		Name, Base, Part, Text string
		Change                 map[string]any
	}
	readCases(t, "testdata/strategies.json", &cases)
	for _, c := range cases {
		t.Run(c.Name, func(t *testing.T) {
			text, _ := json.Marshal(builtIn(t, c.Base))
			var fields map[string]any
			_ = json.Unmarshal(text, &fields)
			for path, value := range c.Change {
				in, key, nested := fields, path, false
				if key, nested = path, strings.Contains(path, "."); nested {
					group, rest, _ := strings.Cut(path, ".")
					in, key = fields[group].(map[string]any), rest
				}
				in[key] = value
			}
			text, _ = json.Marshal(fields)
			var strategy Strategy
			if err := json.Unmarshal(text, &strategy); err != nil {
				t.Fatal(err)
			}
			part, why := StrategyProblem(strategy)
			if string(part) != c.Part || why != c.Text {
				t.Errorf("got %q, %q", part, why)
			}
		})
	}
}
