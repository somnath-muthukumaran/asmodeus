package work

import (
	"strings"
	"testing"
	"time"
)

func TestKeysAndPasswordsAreCovered(t *testing.T) {
	// Put together here, so that no text in the repository looks like a key.
	made := func(start string) string { return start + strings.Repeat("aB3", 12) }
	for _, secret := range []string{
		made("sk-ant-api03-"), made("sk-proj-"), made("ghp_"), made("github_pat_"), made("npm_"), made("sk_live_"),
		"AKIA" + strings.Repeat("ABCD", 4), strings.Join([]string{"eyJhbGciOiJ9", "eyJzdWIiOiJ9", "abcDEF123"}, "."),
		"-----BEGIN PRIVATE KEY-----\n" + made("") + "\n-----END PRIVATE KEY-----", `password = "correct horse"`,
		"DB_PASSWORD=hunter2hunter2", `{"apiKey": "` + made("x") + `"}`, "Authorization: Bearer " + made(""),
		"postgres://app:s3cretpass@db/app",
	} {
		got := cover("before " + secret + " after")
		if !strings.Contains(got, hiddenSecret) || !strings.HasPrefix(got, "before ") || !strings.HasSuffix(got, "after") || cover(got) != got {
			t.Errorf("%q", got)
		}
		for _, value := range []string{"aB3aB3", "correct horse", "hunter2", "s3cret", "ABCDABCD", "eyJzdWIiOi"} {
			if strings.Contains(got, value) {
				t.Errorf("%q still has %s", got, value)
			}
		}
	}
	for _, text := range []string{
		"The token is missing.", "Ask for the password again", "const token = next();",
		"commit 0d64949fc2a1d5b7e8a90b1c2d3e4f5061728394", "tokens: 1200", "Schlüssel und Passwörter ändern",
	} {
		if got := cover(text); got != text {
			t.Errorf("%q became %q", text, got)
		}
	}
}

// The counts in the head of a hunk stay right when a key is covered.
func TestCoveringAPatchKeepsItsLines(t *testing.T) {
	line := strings.Repeat("aB3", 12)
	begin, end := "-----BEGIN PRIVATE KEY-----", "-----END PRIVATE KEY-----"
	for _, diff := range []string{
		"@@ -0,0 +1,4 @@\n+" + begin + "\n+" + line + "\n+" + end + "\n+after\n",
		"@@ -1,4 +1,4 @@\n " + begin + "\n-" + line + "\n+" + line + "\n " + end + "\n",
		// The key began above what is shown, or goes on below.
		"@@ -7,3 +7,3 @@\n " + line + "\n+" + line + "\n " + end + "\n@@ -20 +20 @@\n+plain\n",
		"@@ -1,2 +1,2 @@\n+" + begin + "\n+" + line + "\n\\ No newline at end of file",
		"@@ -1 +1 @@\n+password =\n+DB_PASSWORD=" + line,
	} {
		got := coverPatch(diff)
		before, now := strings.Split(diff, "\n"), strings.Split(got, "\n")
		if len(now) != len(before) || strings.Contains(got, line) {
			t.Errorf("%q became %q", diff, got)
			continue
		}
		for i := range now {
			if now[i] == "" != (before[i] == "") || now[i] != "" && now[i][0] != before[i][0] {
				t.Errorf("line %d of %q became %q", i, diff, now[i])
			}
		}
	}
	plain := "@@ -1 +1 @@\n-const a = 1\n+const a = 2\n"
	if got := coverPatch(plain); got != plain {
		t.Errorf("%q", got)
	}
}

func TestProtectedPatterns(t *testing.T) {
	is := protects(append([]string{".env*", "*.pem", "secrets/**", "config/prod.yml"}, ruleFiles...))
	for _, name := range []string{
		".env", "api/.env.local", "key.PEM", "secrets", "a/secrets/b", "config/prod.yml", "AGENTS.md", "web/claude.md",
		".claude/settings.json", ".github/workflows/ci.yml", "web/.github/workflows/ci.yml", "vitest.config.ts",
	} {
		if !is(name) {
			t.Error(name, "is not protected")
		}
	}
	for _, name := range []string{"main.go", "env.go", "a/config/prod.yml", "secret/a", "docs/AGENTS.md.txt"} {
		if is(name) {
			t.Error(name, "is protected")
		}
	}
}

func TestHowLongLogsAreKept(t *testing.T) {
	for text, days := range map[string]time.Duration{"30 days": 30, "90 days": 90, "1 year": 365, "": 0, "for good": 0} {
		if got := keptFor(text); got != days*24*time.Hour {
			t.Error(text, got)
		}
	}
}
