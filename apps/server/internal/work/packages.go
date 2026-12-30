package work

import (
	"path"
	"regexp"
	"slices"
	"strings"
)

var (
	jsonPackage = regexp.MustCompile(`^\s*"([@\w][\w./@-]*)"\s*:\s*"(?:[\^~<>=*\d]|latest|next|workspace:|npm:|git|https?:|file:|catalog:|dev-)[^"]*",?\s*$`)
	goPackage   = regexp.MustCompile(`^\s*(?:require\s+)?([\w-]+(?:\.[\w-]+)+/\S+)\s+v\d\S*`)
	tomlPackage = regexp.MustCompile(`^\s*([A-Za-z][\w.-]*)\s*=\s*(?:"[\^~<>=*\d][^"]*"|\{.*(?:version|git|path|workspace)\s*=.*\})\s*$`)
	listPackage = regexp.MustCompile(`^\s*"([A-Za-z][\w.-]*)(?:\[[^\]]*\])?\s*(?:[<>=!~;@ ][^"]*)?",?\s*$`)
	linePackage = regexp.MustCompile(`^\s*([A-Za-z][\w.-]*)(?:\[[^\]]*\])?\s*(?:[<>=!~;@].*)?$`)
	gemPackage  = regexp.MustCompile(`^\s*gem\s+["']([\w./-]+)["']`)
)

// notPackages are names in the same files that look like a package with a version.
var notPackages = []string{
	"version", "node", "npm", "pnpm", "yarn", "bun", "packageManager", "requires-python", "python", "edition", "rust-version", "php", "name", "target-version",
}

// packageLines says how packages are written in a file, if it lists them.
func packageLines(name string) []*regexp.Regexp {
	switch base := path.Base(name); {
	case base == "package.json" || base == "composer.json":
		return []*regexp.Regexp{jsonPackage}
	case base == "go.mod":
		return []*regexp.Regexp{goPackage}
	case base == "Cargo.toml":
		return []*regexp.Regexp{tomlPackage}
	case base == "pyproject.toml":
		return []*regexp.Regexp{tomlPackage, listPackage}
	case base == "Gemfile":
		return []*regexp.Regexp{gemPackage}
	case strings.HasPrefix(base, "requirements") && strings.HasSuffix(base, ".txt"):
		return []*regexp.Regexp{linePackage}
	}
	return nil
}

// newPackages are the packages that a patch adds to a file that lists them. One
// with only another version is not new.
func newPackages(name, patch string) []string {
	patterns := packageLines(name)
	if patterns == nil {
		return nil
	}
	var added, before []string
	for line := range strings.Lines(patch) {
		line = strings.TrimRight(line, "\r\n")
		if line == "" || strings.HasPrefix(line, "+++") || strings.HasPrefix(line, "---") {
			continue
		}
		for _, pattern := range patterns {
			found := pattern.FindStringSubmatch(line[1:])
			if found == nil || slices.Contains(notPackages, found[1]) {
				continue
			}
			if line[0] == '+' {
				added = append(added, found[1])
			} else {
				before = append(before, found[1])
			}
			break
		}
	}
	added = slices.DeleteFunc(added, func(one string) bool { return slices.Contains(before, one) })
	slices.Sort(added)
	return slices.Compact(added)
}
