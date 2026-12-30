package documents

import (
	"regexp"
	"strconv"
	"strings"
)

// Point is a numbered line of the requirements.
type Point struct {
	Number int
	Text   string
}

const mustDo = "what it must do"

var (
	headed   = regexp.MustCompile(`^ {0,3}(#{1,6})\s+(.*)$`)
	numbered = regexp.MustCompile(`^ {0,3}(\d{1,9})[.)]\s+`)
)

// Points reads the numbered points of requirements: the ones in the section
// “What it must do”. It says false when the text has no such section.
func Points(content string) ([]Point, bool) {
	points, level := []Point{}, 0
	for _, text := range split(content) {
		if head := headed.FindStringSubmatch(text); head != nil {
			switch {
			case level > 0 && len(head[1]) <= level:
				return points, true
			case level == 0 && strings.Contains(strings.ToLower(head[2]), mustDo):
				level = len(head[1])
			}
			continue
		}
		found := numbered.FindStringSubmatch(text)
		if level == 0 || found == nil {
			continue
		}
		number, err := strconv.Atoi(found[1])
		if err != nil {
			continue
		}
		points = append(points, Point{Number: number, Text: strings.TrimSpace(text[len(found[0]):])})
	}
	return points, level > 0
}
