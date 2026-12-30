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
