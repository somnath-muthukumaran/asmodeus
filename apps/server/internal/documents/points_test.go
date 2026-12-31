package documents

import (
	"reflect"
	"testing"
)

func TestPoints(t *testing.T) {
	text := "# Refunds\n\n1. Not a point\n\n## 4. What it must do\n\nAs before.\n\n1. Refund a part.\n   Shown at once.\n4) Give a reason\n\n- Not one\n\n### Below\n\n7. Say why\n\n## Business checks\n\n1. A check\n"
	got, there := Points(text)
	want := []Point{{1, "Refund a part.\n   Shown at once."}, {4, "Give a reason"}, {7, "Say why"}}
	if !there || !reflect.DeepEqual(got, want) {
		t.Errorf("%v %+v", there, got)
	}
	if _, there := Points("# Refunds\n\n1. One\n"); there {
		t.Error("a text without the section has points")
	}
}

func TestJourneys(t *testing.T) {
	text := "## What it must do\n\n1. Refund a part\n\n## Business checks\n\n1. A check\n\n### Journeys\n\n1. Refund: open an invoice (point 4 is later), refund half. (points 1, 3 and 4)\n2. Look: open the list. (Point 2)\n3. Free: open it.\n\n## Out of scope\n\n4. Journeys abroad\n"
	want := []Journey{
		{Point{1, "Refund: open an invoice (point 4 is later), refund half. (points 1, 3 and 4)"}, []int{1, 3, 4}},
		{Point{2, "Look: open the list. (Point 2)"}, []int{2}},
		{Point{3, "Free: open it."}, []int{}},
	}
	if got := Journeys(text); !reflect.DeepEqual(got, want) {
		t.Errorf("%+v", got)
	}
	if got := Journeys("## Business checks\n\n1. The journeys of a parcel\n"); len(got) != 0 {
		t.Errorf("%+v", got)
	}
}
