package work

import (
	"io"
	"slices"
	"strings"

	"golang.org/x/net/html"

	"github.com/somnath-muthukumaran/asmodeus/packages/contracts"
)

// unseen are the elements whose text nobody sees on the screen.
var unseen = []string{"script", "style", "title", "noscript", "template", "textarea"}

// pictures are the elements that show something without a text.
var pictures = []string{"img", "svg", "input", "button", "canvas", "textarea", "select", "hr", "progress", "meter"}

func oneLine(words string) string { return strings.Join(strings.Fields(words), " ") }

// eachText walks through a file. It tells of each text that people see, and of
// each element. What see gives back stands there afterwards.
func eachText(file string, see func(raw, words string) string, element func(name string)) (string, error) {
	var now strings.Builder
	tokens, hidden := html.NewTokenizer(strings.NewReader(file)), ""
	for {
		kind := tokens.Next()
		if kind == html.ErrorToken {
			if err := tokens.Err(); err != io.EOF {
				return "", err
			}
			now.Write(tokens.Raw())
			return now.String(), nil
		}
		raw := string(tokens.Raw())
		switch kind {
		case html.TextToken:
			if words := oneLine(html.UnescapeString(raw)); hidden == "" && words != "" {
				raw = see(raw, words)
			}
		case html.StartTagToken, html.SelfClosingTagToken, html.EndTagToken:
			tag, _ := tokens.TagName()
			name := string(tag)
			if kind == html.EndTagToken {
				if name == hidden {
					hidden = ""
				}
				break
			}
			element(name)
			if hidden == "" && kind == html.StartTagToken && slices.Contains(unseen, name) {
				hidden = name
			}
		}
		now.WriteString(raw)
	}
}

// brokenWhy says why a file shows nothing, or nothing when it does.
func brokenWhy(file string) string {
	shows, program := false, false
	if _, err := eachText(file, func(raw, _ string) string { shows = true; return raw }, func(name string) {
		shows = shows || slices.Contains(pictures, name)
		program = program || name == "script"
	}); err != nil {
		return "It cannot be read as HTML."
	}
	switch {
	case shows:
		return ""
	case program:
		return "It shows nothing without a program, and no program runs here."
	}
	return "It shows nothing."
}

// changeText puts other words in the place of the nth text that says before.
func changeText(file, before string, nth int, after string) (string, bool) {
	seen, found := 0, false
	now, err := eachText(file, func(raw, words string) string {
		if words != oneLine(before) {
			return raw
		}
		seen++
		if seen != nth+1 {
			return raw
		}
		found = true
		front := raw[:len(raw)-len(strings.TrimLeft(raw, " \t\r\n\f"))]
		end := raw[len(strings.TrimRight(raw, " \t\r\n\f")):]
		return front + html.EscapeString(after) + end
	}, func(string) {})
	return now, found && err == nil
}

// newTexts are the texts that a file has and the one before it had not.
func newTexts(before, now string) (texts []contracts.ChangedText) {
	left, seen := map[string]int{}, map[string]int{}
	keep := func(string) {}
	if _, err := eachText(before, func(raw, words string) string { left[words]++; return raw }, keep); err != nil {
		return nil
	}
	if _, err := eachText(now, func(raw, words string) string {
		if left[words]--; left[words] < 0 {
			texts = append(texts, contracts.ChangedText{Text: words, Nth: seen[words]})
		}
		seen[words]++
		return raw
	}, keep); err != nil {
		return nil
	}
	return texts
}
