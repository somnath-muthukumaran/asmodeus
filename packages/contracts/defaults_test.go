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
		"decisions":     {len(d.Decisions.Decisions), 19},
		"strategies":    {len(d.Strategies.Strategies), 4},
		"agents":        {len(d.Agents.Agents), 13},
		"skills":        {len(d.Agents.Skills), 19},
		"tools":         {len(d.Agents.Tools), 7},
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
		{"decisions.json", `"product"`, `"boss"`, "decisions.json: prd: unknown role"},
		{"decisions.json", `"strategyStage": "prd"`, `"strategyStage": "nothing"`, "unknown strategy stage"},
		{"strategies.json", `"stages"`, `"extra": 1, "stages"`, "strategies.json: json: unknown field"},
		{"strategies.json", `"fan"`, `"nobody"`, "strategies.json: build: unknown agent"},
		{"strategies.json", `"release": "off"`, `"release": "off" }, "decidedBy": { "release": "person"`, "must not have decidedBy"},
		{"agents.json", `"fallback": "G"`, `"fallback": "Z"`, "agents.json: discovery: unknown model"},
		{"agents.json", `"discovery-interview"`, `"nothing"`, "unknown skill"},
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
