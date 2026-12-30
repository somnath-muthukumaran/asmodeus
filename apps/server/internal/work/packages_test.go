package work

import (
	"slices"
	"testing"
)

func TestNewPackages(t *testing.T) {
	for _, c := range []struct {
		file, patch string
		want        []string
	}{
		{"web/package.json", "@@ -1 +1 @@\n-  \"version\": \"1.0.0\",\n+  \"version\": \"1.1.0\",\n+    \"build\": \"vite build\",\n+    \"@scope/a\": \"workspace:*\",\n+    \"b\": \"^2.0.0\"\n", []string{"@scope/a", "b"}},
		{"package.json", "@@ -1 +1 @@\n-    \"b\": \"^1.0.0\"\n+    \"b\": \"^2.0.0\"\n", nil},
		{"go.mod", "@@ -1 +1 @@\n+go 1.26\n+\tgithub.com/x/y v1.2.3\n+\tgolang.org/x/sys v0.1.0 // indirect\n", []string{"github.com/x/y", "golang.org/x/sys"}},
		{"Cargo.toml", "@@ -1 +1 @@\n+version = \"0.2.0\"\n+serde = \"1\"\n+tokio = { version = \"1\", features = [\"full\"] }\n", []string{"serde", "tokio"}},
		{"pyproject.toml", "@@ -1 +1 @@\n+requires-python = \">=3.12\"\n+  \"httpx>=0.27\",\n", []string{"httpx"}},
		{"requirements-dev.txt", "@@ -1 +1 @@\n+# tools\n+pytest==8.0\n+-r other.txt\n", []string{"pytest"}},
		{"Gemfile", "@@ -1 +1 @@\n+gem \"rack\", \"~> 3\"\n", []string{"rack"}},
		{"src/a.ts", "@@ -1 +1 @@\n+\"b\": \"^2.0.0\"\n", nil},
	} {
		if got := newPackages(c.file, c.patch); !slices.Equal(got, c.want) {
			t.Errorf("%s: %v", c.file, got)
		}
	}
}
