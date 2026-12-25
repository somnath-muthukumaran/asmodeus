package contracts

import (
	"io/fs"
	"strings"
	"testing"
	"testing/fstest"
)

func TestLoadDefaults(t *testing.T) {
	d, err := LoadDefaults()
	if err != nil {
		t.Fatal(err)
	}
	for name, count := range map[string]struct{ got, want int }{
		"roles":         {len(d.Access.Roles), 7},
		"features":      {len(d.Access.Features), 19},
		"decisions":     {len(d.Decisions.Decisions), 16},
		"gates":         {len(d.Decisions.Gates), 4},
		"strategies":    {len(d.Strategies.Strategies), 4},
		"agents":        {len(d.Agents.Agents), 6},
		"skills":        {len(d.Agents.Skills), 18},
		"tools":         {len(d.Agents.Tools), 7},
		"providers":     {len(d.Providers.Providers), 3},
		"notifications": {len(d.Notifications.Events), 7},
	} {
		if count.got != count.want {
			t.Errorf("%s: %d, want %d", name, count.got, count.want)
		}
	}
}

func TestLoadDefaultsRefusesBrokenFiles(t *testing.T) {
	// Each case replaces the first match in one file.
	cases := []struct{ file, old, new, want string }{
		{"access.json", `"roles"`, `"extra": 1, "roles"`, "access.json: json: unknown field"},
		{"access.json", `"admin": "view"`, `"admin": "on"`, "access.json: ideas: admin"},
		{"access.json", `"needs": "ideas"`, `"needs": "nothing"`, "access.json: early: needs"},
		{"decisions.json", `"product"`, `"boss"`, "decisions.json: what: unknown role"},
		{"decisions.json", `"gate": "what"`, `"gate": "nothing"`, "decisions.json: what: unknown gate"},
		{"decisions.json", `"gate": "what"`, `"gate": "look"`, "gate “what” has no decision"},
		{"strategies.json", `"stages"`, `"extra": 1, "stages"`, "strategies.json: json: unknown field"},
		{"strategies.json", `"shaper"`, `"nobody"`, "strategies.json: discovery: unknown agent"},
		{"strategies.json", `"after": "prd"`, `"after": "nothing"`, "strategies.json: what: unknown stage"},
		{"strategies.json", `"key": "what"`, `"key": "nothing"`, "strategies.json: unknown gate"},
		{"strategies.json", `"key": "what"`, `"key": "look"`, "strategies.json: gate “what” is missing"},
		{"strategies.json", `"strategy": "prototype"`, `"strategy": "nothing"`, "firstQuestion: unknown strategy"},
		{"agents.json", `"discovery-interview"`, `"nothing"`, "agents.json: shaper: unknown skill"},
		{"agents.json", `"discovery",`, `"nothing",`, "agents.json: shaper: unknown stage"},
		{"agents.json", `"alwaysForStage": ["map"]`, `"alwaysForStage": ["nothing"]`, "unknown stage"},
		{"agents.json", `"agent": "asmodeus"`, `"agent": "nobody"`, "agents.json: steering-replies: unknown agent"},
		{"agents.json", `"agents": ["builder", "tester"]`, `"agents": ["nobody"]`, "agents.json: Package manager: unknown agent"},
		{"agents.json", `"shaper": {`, `"nobody": {`, "permissionDefaults: unknown agent"},
		{"agents.json", `"key": "write"`, `"key": "other"`, "unknown permission “write”"},
		{"providers.json", `"default": "S"`, `"default": "Z"`, "providers.json: claude: unknown model"},
		{"providers.json", `["claude", "H"]`, `["nobody", "H"]`, "sizes: unknown provider"},
		{"providers.json", `["claude", "H"]`, `["claude", "Z"]`, "sizes: unknown model"},
		{"providers.json", `["claude", "H"]`, `["claude"]`, "a choice is a provider and a model"},
		{"tools.json", `"alwaysOn"`, `"extra": 1, "alwaysOn"`, "tools.json: json: unknown field"},
		{"notifications.json", `"events"`, `"extra": 1, "events"`, "notifications.json: json: unknown field"},
	}
	for _, c := range cases {
		broken := fstest.MapFS{}
		names, err := fs.Glob(defaultFiles, "defaults/*.json")
		if err != nil {
			t.Fatal(err)
		}
		for _, name := range names {
			data, err := fs.ReadFile(defaultFiles, name)
			if err != nil {
				t.Fatal(err)
			}
			broken[name] = &fstest.MapFile{Data: data}
		}
		file := broken["defaults/"+c.file]
		text := strings.Replace(string(file.Data), c.old, c.new, 1)
		if text == string(file.Data) {
			t.Fatalf("%s: %s not found", c.file, c.old)
		}
		file.Data = []byte(text)

		if _, err := loadDefaults(broken); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s with %s: got %v, want %q", c.file, c.new, err, c.want)
		}
	}
}
