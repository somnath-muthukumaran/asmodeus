package work

import (
	"regexp"
	"slices"
	"strings"
)

// ruleFiles set rules for agents, tests and pipelines. The runner holds the same
// list, and never saves what an agent changes in them.
var ruleFiles = []string{
	"AGENTS.md", "CLAUDE.md", ".claude/**", ".codex/**", ".opencode/**", "opencode.json*", ".mcp.json",
	"vitest.config.*", "vitest.workspace.*", "jest.config.*", "playwright.config.*", "cypress.config.*", "karma.conf.*",
	".mocharc.*", "pytest.ini", "tox.ini",
	".husky/**", ".githooks/**", "lefthook.y*ml", ".pre-commit-config.y*ml",
	"**/.github/workflows/**", "**/.github/actions/**", ".gitlab-ci.yml", "**/.circleci/**", "Jenkinsfile", "azure-pipelines.yml",
}

// protects says whether a path of a repository matches one of the patterns. "*"
// stays inside one name, "**" does not. A pattern without a slash holds in every
// folder. Capitals do not count, as in the folders of a Mac.
func protects(patterns []string) func(string) bool {
	var all []*regexp.Regexp
	for _, pattern := range patterns {
		clean := strings.TrimSpace(pattern)
		clean = strings.TrimSuffix(strings.TrimPrefix(strings.TrimPrefix(clean, "./"), "/"), "/")
		if clean == "" {
			continue
		}
		deep := strings.TrimPrefix(clean, "**/")
		// "secrets/**" protects the folder itself as well.
		whole := strings.TrimSuffix(deep, "/**")
		anywhere := ""
		if !strings.Contains(whole, "/") || clean != deep {
			anywhere = "(.*/)?"
		}
		all = append(all, regexp.MustCompile("(?i)^"+anywhere+expression(whole)+"(/.*)?$"))
	}
	return func(name string) bool {
		return slices.ContainsFunc(all, func(one *regexp.Regexp) bool { return one.MatchString(name) })
	}
}

func expression(pattern string) string {
	quoted := regexp.QuoteMeta(pattern)
	return strings.NewReplacer(`\*\*/`, "(.*/)?", `\*\*`, ".*", `\*`, "[^/]*", `\?`, "[^/]").Replace(quoted)
}
