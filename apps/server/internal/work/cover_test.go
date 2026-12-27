package work

import (
	"strings"
	"testing"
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
