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

// Journey is a way that somebody takes through the app. Points are what it needs.
type Journey struct {
	Point
	Points []int
}

var (
	journeys = regexp.MustCompile(`(?i)^\s*(?:\d+[.)]\s*)?journeys\s*$`)
	needs    = regexp.MustCompile(`(?i)\(points?\s+(\d+(?:\s*(?:,|and|,\s*and)\s*\d+)*)\)`)
	digits   = regexp.MustCompile(`\d+`)
)

// Journeys reads the numbered lines under the heading “Journeys”. Each ends with
// the points that it needs, such as “(points 1, 3)”.
func Journeys(content string) []Journey {
	found, _ := numberedUnder(content, journeys.MatchString)
	all := []Journey{}
	for _, one := range found {
		j := Journey{Point: one, Points: []int{}}
		if named := needs.FindAllStringSubmatch(one.Text, -1); named != nil {
			for _, n := range digits.FindAllString(named[len(named)-1][1], -1) {
				if number, err := strconv.Atoi(n); err == nil {
					j.Points = append(j.Points, number)
				}
			}
		}
		all = append(all, j)
	}
	return all
}

// Points reads the numbered points of requirements: the ones in the section
// “What it must do”. It says false when the text has no such section.
func Points(content string) ([]Point, bool) {
	return numberedUnder(content, func(heading string) bool {
		return strings.Contains(strings.ToLower(heading), mustDo)
	})
}

// numberedUnder reads the numbered lines under a heading and those below it.
func numberedUnder(content string, wanted func(heading string) bool) ([]Point, bool) {
	points, level := []Point{}, 0
	for _, text := range split(content) {
		if head := headed.FindStringSubmatch(text); head != nil {
			switch {
			case level > 0 && len(head[1]) <= level:
				return points, true
			case level == 0 && wanted(head[2]):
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
