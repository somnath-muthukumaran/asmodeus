package work

import (
	"regexp"
	"strings"
)

// covered stands in place of a key or password. The runner covers the same
// signs in what agents write.
const hiddenSecret = "[covered]"

var secrets = []*regexp.Regexp{
	regexp.MustCompile(`-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)`),
	regexp.MustCompile(`\bsk-[A-Za-z0-9_-]{16,}`),
	regexp.MustCompile(`\b[rs]k_(live|test)_[A-Za-z0-9]{10,}`),
	regexp.MustCompile(`\bwhsec_[A-Za-z0-9]{16,}`),
	regexp.MustCompile(`\b(gh[opusr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{20,})`),
	regexp.MustCompile(`\b(AKIA|ASIA)[A-Z0-9]{16}\b`),
	regexp.MustCompile(`\bAIza[A-Za-z0-9_-]{30,}`),
	regexp.MustCompile(`\bxox[a-z]-[A-Za-z0-9-]{10,}`),
	regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*`),
}

const named = `["']?\b[\w.-]{0,60}(?:password|passwd|passphrase|secret|token|api[_-]?key|private[_-]?key|access[_-]?key)["']?\s*[:=]\s*`

// Of these only the value is covered: what comes before and after it stays.
var values = []*regexp.Regexp{
	regexp.MustCompile(`(?i)(\b(?:proxy-)?authorization["']?\s*[:=]\s*["']?(?:bearer|basic|token)\s+)([^\s"',;]{6,})()`),
	regexp.MustCompile(`(://[^\s/:@]{1,100}:)([^\s/@]{3,})(@)`),
	regexp.MustCompile(`(?i)(` + named + `")([^"\n]{6,})(")`),
	regexp.MustCompile(`(?i)(` + named + `')([^'\n]{6,})(')`),
	regexp.MustCompile(`(?i)(` + named + `)([^\s"',;)}\]]{8,})()`),
}

// cover hides keys and passwords in what a person wrote, before it is saved.
func cover(text string) string {
	for _, one := range secrets {
		text = one.ReplaceAllString(text, hiddenSecret)
	}
	for _, one := range values {
		text = one.ReplaceAllStringFunc(text, func(found string) string {
			part := one.FindStringSubmatch(found)
			if part == nil || strings.HasPrefix(part[2], "[covered") {
				return found
			}
			return part[1] + hiddenSecret + part[3]
		})
	}
	return text
}

var (
	keyBegins = regexp.MustCompile(`-----BEGIN [A-Z ]*PRIVATE KEY-----`)
	keyEnds   = regexp.MustCompile(`-----END [A-Z ]*PRIVATE KEY-----`)
)

// coverPatch hides keys and passwords in the lines of a diff. No line is added
// or taken away, and each keeps its sign, so that the counts of the hunks stay
// right.
func coverPatch(diff string) string {
	lines := strings.Split(diff, "\n")
	// hunk is the first line of the current one, and open is set inside a key.
	hunk, open := 0, false
	hide := func(i int) {
		if line := lines[i]; line != "" && line[0] != '\\' && line[0] != '@' {
			lines[i] = line[:1] + hiddenSecret
		}
	}
	for i, line := range lines {
		if strings.HasPrefix(line, "@@") {
			hunk, open = i+1, false
			lines[i] = cover(line)
			continue
		}
		begins, ends := keyBegins.MatchString(line), keyEnds.MatchString(line)
		switch {
		case open:
			hide(i)
			open = !ends
		case begins && !ends:
			hide(i)
			open = true
		case ends && !begins:
			// The key began above what the diff shows.
			for j := hunk; j <= i; j++ {
				hide(j)
			}
		case line != "":
			lines[i] = line[:1] + cover(line[1:])
		}
	}
	return strings.Join(lines, "\n")
}
