package documents

import (
	"slices"
	"strings"
)

// Replace gives the text with another wording of one part. An empty one takes
// the part out. It says no when the part is not there.
func Replace(content string, parts []Part, id, text string) (string, bool) {
	at, b, ok := find(content, parts, id)
	if !ok {
		return "", false
	}
	text = strings.Trim(text, "\n")
	if text != "" {
		return content[:b.start] + text + content[b.end:], true
	}
	all := blocks(content)
	if at+1 < len(all) {
		return content[:b.start] + content[all[at+1].start:], true
	}
	return strings.TrimRight(content[:b.start], "\n") + "\n", true
}

// After gives the text with a new part behind another one, or in front of
// everything without an id.
func After(content string, parts []Part, id, text string) (string, bool) {
	text = strings.Trim(text, "\n")
	if text == "" {
		return "", false
	}
	if id == "" {
		return strings.TrimRight(text+"\n\n"+strings.TrimLeft(content, "\n"), "\n") + "\n", true
	}
	_, b, ok := find(content, parts, id)
	if !ok {
		return "", false
	}
	gap := "\n\n"
	if item.MatchString(content[b.start:b.end]) && item.MatchString(text) {
		gap = "\n"
	}
	return content[:b.end] + gap + text + content[b.end:], true
}

func find(content string, parts []Part, id string) (int, block, bool) {
	all := blocks(content)
	at := slices.IndexFunc(parts, func(p Part) bool { return p.ID == id })
	if at < 0 || at >= len(all) || content[all[at].start:all[at].end] != parts[at].Text {
		return 0, block{}, false
	}
	return at, all[at], true
}

// Change is what differs between two versions of a text, for one part.
type Change struct {
	// ID is the part that changes, or the one that a new part comes after.
	ID string
	// Kind is change, add or remove.
	Kind string
	Text string
}

// Changes lists what turns one text into another, part by part.
func Changes(before []Part, content string) []Change {
	made := 0
	after := Parts(before, content, func() string { made++; return "" })
	var all []Change
	for _, old := range before {
		if !slices.ContainsFunc(after, func(p Part) bool { return p.ID == old.ID }) {
			all = append(all, Change{ID: old.ID, Kind: "remove"})
		}
	}
	last := ""
	for _, p := range after {
		if p.ID == "" {
			// New parts in a row are one addition.
			if n := len(all); n > 0 && all[n-1].Kind == "add" && all[n-1].ID == last {
				all[n-1].Text += "\n\n" + p.Text
			} else {
				all = append(all, Change{ID: last, Kind: "add", Text: p.Text})
			}
			continue
		}
		last = p.ID
		old := before[slices.IndexFunc(before, func(b Part) bool { return b.ID == p.ID })]
		if old.Text != p.Text {
			all = append(all, Change{ID: p.ID, Kind: "change", Text: p.Text})
		}
	}
	return all
}
