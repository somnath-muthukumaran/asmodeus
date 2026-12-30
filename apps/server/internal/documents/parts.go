// Package documents splits a written text into parts that keep their ids while
// the text changes, so that comments and suggestions stay where they belong.
package documents

import (
	"regexp"
	"slices"
	"strings"
)

// Part is one heading, paragraph, item of a list, table or block of code.
type Part struct {
	ID   string
	Text string
}

// block is where a part stands in the text, in bytes.
type block struct{ start, end int }

var (
	heading = regexp.MustCompile(`^ {0,3}#{1,6}(\s|$)`)
	item    = regexp.MustCompile(`^ {0,3}([-*+]|\d{1,9}[.)])\s`)
	fence   = regexp.MustCompile("^ {0,3}(```+|~~~+)")
	page    = regexp.MustCompile(`(?i)^\s*(<!doctype html|<html[\s>])`)
)

// blocks finds the parts of a Markdown text. A whole page of HTML is one part.
func blocks(content string) []block {
	if page.MatchString(content) {
		return []block{{0, len(strings.TrimRight(content, "\n"))}}
	}
	var found []block
	open, fenced, listed := -1, "", false
	last := 0
	end := func() {
		if open >= 0 {
			found = append(found, block{open, last})
		}
		open, listed = -1, false
	}
	for at := 0; at < len(content); {
		next := len(content)
		if i := strings.IndexByte(content[at:], '\n'); i >= 0 {
			next = at + i + 1
		}
		line := strings.TrimRight(content[at:next], "\r\n")
		blank := strings.TrimSpace(line) == ""
		mark := fence.FindStringSubmatch(line)
		switch {
		case fenced != "":
			last = at + len(line)
			if mark != nil && strings.HasPrefix(mark[1], fenced) && strings.TrimSpace(line) == mark[1] {
				fenced = ""
				if !listed {
					end()
				}
			}
		case blank:
			// What is indented below an item still belongs to it.
			if !listed {
				end()
			}
		default:
			indented := strings.HasPrefix(line, "  ") || strings.HasPrefix(line, "\t")
			afterBlank := open >= 0 && strings.Contains(content[last:at], "\n\n")
			switch {
			case heading.MatchString(line), item.MatchString(line), listed && afterBlank && !indented:
				end()
			case mark != nil && !(listed && indented):
				end()
			}
			if open < 0 {
				open, listed = at, item.MatchString(line)
			}
			last = at + len(line)
			if mark != nil {
				fenced = mark[1]
			}
			if heading.MatchString(line) {
				end()
			}
		}
		at = next
	}
	end()
	return found
}

func split(content string) []string {
	all := []string{}
	for _, b := range blocks(content) {
		all = append(all, content[b.start:b.end])
	}
	return all
}

// Parts splits a text. A part that was there before keeps its id, also when its
// words changed a little or text was added before it. The others get a new one.
func Parts(before []Part, content string, newID func() string) []Part {
	texts := split(content)
	ids := make([]string, len(texts))
	// What stayed the same holds its place. The rest is matched between those.
	from, to := 0, 0
	for _, pair := range append(same(before, texts), [2]int{len(before), len(texts)}) {
		alike(before[from:pair[0]], texts[to:pair[1]], ids[to:pair[1]])
		if pair[0] < len(before) {
			ids[pair[1]] = before[pair[0]].ID
		}
		from, to = pair[0]+1, pair[1]+1
	}
	moved(before, texts, ids)
	parts := make([]Part, len(texts))
	for i, text := range texts {
		if ids[i] == "" {
			ids[i] = newID()
		}
		parts[i] = Part{ID: ids[i], Text: text}
	}
	return parts
}

// same is the longest list of parts that are in both, in the same order.
func same(before []Part, texts []string) [][2]int {
	n, m := len(before), len(texts)
	long := make([][]int, n+1)
	for i := range long {
		long[i] = make([]int, m+1)
	}
	for i := n - 1; i >= 0; i-- {
		for j := m - 1; j >= 0; j-- {
			if before[i].Text == texts[j] {
				long[i][j] = long[i+1][j+1] + 1
			} else {
				long[i][j] = max(long[i+1][j], long[i][j+1])
			}
		}
	}
	var pairs [][2]int
	for i, j := 0, 0; i < n && j < m; {
		switch {
		case before[i].Text == texts[j]:
			pairs = append(pairs, [2]int{i, j})
			i, j = i+1, j+1
		case long[i+1][j] >= long[i][j+1]:
			i++
		default:
			j++
		}
	}
	return pairs
}

// alike gives the parts between two that stayed the id of the one before that is
// most like them. Their order stays.
func alike(before []Part, texts []string, ids []string) {
	from := 0
	for j, text := range texts {
		best, most := -1, 0.5
		for i := from; i < len(before); i++ {
			if score := likeness(before[i].Text, text); score >= most && (best < 0 || score > most) {
				best, most = i, score
			}
		}
		if best >= 0 {
			ids[j], from = before[best].ID, best+1
		}
	}
}

// moved finds parts that went to another place without a change.
func moved(before []Part, texts []string, ids []string) {
	for j, text := range texts {
		if ids[j] != "" {
			continue
		}
		i := slices.IndexFunc(before, func(p Part) bool { return p.Text == text && !slices.Contains(ids, p.ID) })
		if i >= 0 {
			ids[j] = before[i].ID
		}
	}
}

// likeness is the share of words that two texts have in common, from 0 to 1. A
// heading is never like a paragraph.
func likeness(a, b string) float64 {
	if heading.MatchString(a) != heading.MatchString(b) {
		return 0
	}
	left, right := strings.Fields(strings.ToLower(Plain(a))), strings.Fields(strings.ToLower(Plain(b)))
	if len(left)+len(right) == 0 {
		return 1
	}
	count := map[string]int{}
	for _, w := range left {
		count[w]++
	}
	both := 0
	for _, w := range right {
		if count[w] > 0 {
			count[w]--
			both++
		}
	}
	return 2 * float64(both) / float64(len(left)+len(right))
}

var (
	link  = regexp.MustCompile(`!?\[([^\]]*)\]\([^)]*\)`)
	start = regexp.MustCompile(`(?m)^\s*(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d{1,9}[.)]\s+|>\s?)`)
	marks = strings.NewReplacer("*", "", "`", "", "_", "", "~", "", "\\", "")
)

// Plain is a part as people read it: without the marks of Markdown, and with
// one space where there were more.
func Plain(text string) string {
	text = start.ReplaceAllString(link.ReplaceAllString(text, "$1"), "")
	return strings.Join(strings.Fields(marks.Replace(text)), " ")
}

// Has says whether words are still in a part.
func Has(part, words string) bool {
	words = Plain(words)
	return words != "" && strings.Contains(Plain(part), words)
}
