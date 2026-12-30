package contracts

import (
	"errors"
	"fmt"
	"slices"
)

// CheckSplit returns nil if every point has a ticket and every ticket names
// points that exist. Otherwise it names each problem. Cancelled tickets do not
// count.
func CheckSplit(points []Point, tickets []Ticket) error {
	exists, covered := map[int]bool{}, map[int]bool{}
	for _, p := range points {
		exists[p.Number] = true
	}
	var problems []error
	for _, t := range tickets {
		if t.State == TicketStateCancelled {
			continue
		}
		for _, number := range t.Covers.Points {
			covered[number] = true
			if !exists[number] {
				problems = append(problems, fmt.Errorf("Ticket %s names point %d, which does not exist.", t.Number, number))
			}
		}
	}
	for _, p := range points {
		if !covered[p.Number] {
			problems = append(problems, fmt.Errorf("Point %d “%s” has no ticket.", p.Number, p.Text))
		}
	}
	return errors.Join(problems...)
}

// CheckMap returns nil if every row of a screen map has an id of its own.
func CheckMap(rows []MapRow) error {
	seen := map[string]bool{}
	for _, row := range rows {
		if seen[row.Id] {
			return fmt.Errorf("Two screens have the id %s.", row.Id)
		}
		seen[row.Id] = true
	}
	return nil
}

// CheckScreens returns nil if every row of the map is in a ticket. drafts are
// the tickets that are new: they may only name what the map has.
func CheckScreens(rows []MapRow, stay, drafts []Ticket) error {
	exists, covered := map[string]bool{}, map[string]bool{}
	for _, row := range rows {
		exists[row.Id] = true
	}
	var problems []error
	for _, t := range stay {
		for _, id := range t.Covers.ScreenIds {
			covered[id] = true
		}
	}
	for _, t := range drafts {
		for _, id := range t.Covers.ScreenIds {
			covered[id] = true
			if !exists[id] {
				problems = append(problems, fmt.Errorf("Ticket %s names screen %s, which is not in the map.", t.Number, id))
			}
		}
	}
	for _, row := range rows {
		if !covered[row.Id] {
			problems = append(problems, fmt.Errorf("Screen %s “%s” has no ticket.", row.Id, row.Name))
		}
	}
	return errors.Join(problems...)
}

// PointList is the points of the requirements or of a note, with the highest
// number ever given.
type PointList struct {
	Points    []Point
	LastPoint int
}

// CheckPoints returns nil if after keeps the numbering of before: a number
// stays with its point and is never used again.
func CheckPoints(before, after PointList) error {
	if after.LastPoint < before.LastPoint {
		return fmt.Errorf("The highest point number cannot go down from %d to %d.", before.LastPoint, after.LastPoint)
	}
	seen := map[int]bool{}
	for _, p := range after.Points {
		kept := slices.ContainsFunc(before.Points, func(old Point) bool { return old.Number == p.Number })
		switch {
		case seen[p.Number]:
			return fmt.Errorf("Two points have the number %d.", p.Number)
		case !kept && p.Number <= before.LastPoint:
			return fmt.Errorf("A new point needs a number above %d, not %d. A number is never used again.", before.LastPoint, p.Number)
		case p.Number > after.LastPoint:
			return fmt.Errorf("Point %d is above the highest point number, %d.", p.Number, after.LastPoint)
		}
		seen[p.Number] = true
	}
	return nil
}

// CheckChange returns nil if the document may still be changed.
func CheckChange(document Document) error {
	if document.State == DocumentStateSigned {
		return fmt.Errorf("Version %d is signed and is never changed. A change starts version %d.", document.Version, document.Version+1)
	}
	return nil
}
