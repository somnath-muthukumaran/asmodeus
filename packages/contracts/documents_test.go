package contracts

import "testing"

func message(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func TestCheckSplit(t *testing.T) {
	points := []Point{{Number: 1, Text: "Sign in"}, {Number: 3, Text: "Sign out"}, {Number: 4, Text: "Reset"}}
	covering := func(number string, points ...int) Ticket {
		return Ticket{Number: number, Covers: TicketCovers{Points: points}}
	}
	for name, c := range map[string]struct {
		tickets []Ticket
		want    string
	}{
		"all covered": {[]Ticket{covering("APP-1", 1, 3), covering("APP-2", 3, 4)}, ""},
		"two left over": {
			[]Ticket{covering("APP-1", 1)},
			"Point 3 “Sign out” has no ticket.\nPoint 4 “Reset” has no ticket.",
		},
		"unknown point": {
			[]Ticket{covering("APP-1", 1, 2, 3, 4)},
			"Ticket APP-1 names point 2, which does not exist.",
		},
		"only a cancelled ticket": {
			[]Ticket{covering("APP-1", 1, 4), {Number: "APP-2", State: TicketStateCancelled, Covers: TicketCovers{Points: []int{3}}}},
			"Point 3 “Sign out” has no ticket.",
		},
		"no tickets": {nil, "Point 1 “Sign in” has no ticket.\nPoint 3 “Sign out” has no ticket.\nPoint 4 “Reset” has no ticket."},
	} {
		if got := message(CheckSplit(points, c.tickets)); got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
}

func TestCheckPoints(t *testing.T) {
	numbered := func(last int, numbers ...int) PointList {
		r := PointList{LastPoint: last}
		for _, n := range numbers {
			r.Points = append(r.Points, Point{Number: n})
		}
		return r
	}
	before := numbered(3, 1, 3)
	for name, c := range map[string]struct {
		after PointList
		want  string
	}{
		"same":           {numbered(3, 1, 3), ""},
		"one removed":    {numbered(3, 1), ""},
		"one added":      {numbered(4, 1, 3, 4), ""},
		"added, removed": {numbered(5, 1, 5), ""},
		"old number":     {numbered(3, 1, 2, 3), "A new point needs a number above 3, not 2. A number is never used again."},
		"twice":          {numbered(4, 1, 4, 4), "Two points have the number 4."},
		"last too low":   {numbered(2, 1), "The highest point number cannot go down from 3 to 2."},
		"last behind":    {numbered(3, 1, 4), "Point 4 is above the highest point number, 3."},
	} {
		if got := message(CheckPoints(before, c.after)); got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
}

func TestCheckChange(t *testing.T) {
	for state, want := range map[DocumentState]string{
		DocumentStateWriting:  "",
		DocumentStateInReview: "",
		DocumentStateSigned:   "Version 2 is signed and is never changed. A change starts version 3.",
	} {
		if got := message(CheckChange(Document{Version: 2, State: state})); got != want {
			t.Errorf("%s: %q, want %q", state, got, want)
		}
	}
}

func TestCheckMapAndScreens(t *testing.T) {
	row := func(id string) MapRow { return MapRow{Id: id, Name: "Screen " + id, Change: MapRowChangeNew, Why: "x"} }
	if got := message(CheckMap([]MapRow{row("S1"), row("S2")}, nil)); got != "" {
		t.Error(got)
	}
	if got := message(CheckMap([]MapRow{row("S1"), row("S1")}, nil)); got != "Two screens have the id S1." {
		t.Error(got)
	}
	covering := func(number string, screens ...string) []Ticket {
		return []Ticket{{Number: number, Covers: TicketCovers{ScreenIds: screens}}}
	}
	rows := []MapRow{row("S1"), row("S2")}
	for name, c := range map[string]struct {
		stay, drafts []Ticket
		want         string
	}{
		"all covered":     {nil, covering("a", "S1", "S2"), ""},
		"one that stays":  {covering("APP-1", "S1"), covering("a", "S2"), ""},
		"an old screen":   {covering("APP-1", "S1", "S9"), covering("a", "S2"), ""},
		"one is missing":  {nil, covering("a", "S1"), "Screen S2 “Screen S2” has no ticket."},
		"an unknown one":  {nil, covering("a", "S1", "S2", "S3"), "Ticket a names screen S3, which is not in the map."},
		"nobody says any": {nil, nil, "Screen S1 “Screen S1” has no ticket.\nScreen S2 “Screen S2” has no ticket."},
	} {
		if got := message(CheckScreens(rows, c.stay, c.drafts)); got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
}

func TestAMapFitsTheScreensOfToday(t *testing.T) {
	menu := []MenuScreen{{Id: "M1", Name: "Payments"}, {Id: "M2", Name: "Refunds", Under: new("M1")}}
	added := func(id, under string) MapRow {
		return MapRow{Id: id, Name: id, Change: MapRowChangeNew, Why: "W", Under: &under}
	}
	changed := func(id, of string) MapRow {
		return MapRow{Id: id, Name: id, Change: MapRowChangeChanged, Why: "W", Of: &of}
	}
	moved := func(id, of, under string) MapRow {
		row := changed(id, of)
		row.Under = &under
		return row
	}
	for name, one := range map[string]struct {
		rows []MapRow
		want string
	}{
		"below today and below a new one": {[]MapRow{added("S1", "M1"), added("S2", "S1"), changed("S3", "M2")}, ""},
		"moved below a new one":           {[]MapRow{added("S1", "M1"), moved("S2", "M2", "S1")}, ""},
		"below nothing":                   {[]MapRow{added("S1", "M9")}, "A screen stands under M9, which does not exist."},
		"changes nothing":                 {[]MapRow{changed("S1", "M9")}, "Screen S1 “S1” changes M9, which the app does not have."},
		"changes a new one":               {[]MapRow{added("S1", "M1"), changed("S2", "S1")}, "Screen S2 “S2” changes S1, which the app does not have."},
		"not in the list":                 {[]MapRow{{Id: "S1", Name: "Pay", Change: MapRowChangeChanged}}, ""},
		"new and changed": {[]MapRow{{Id: "S1", Name: "Pay", Change: MapRowChangeNew, Of: new("M1")}},
			"Screen S1 “Pay” is new, so it changes no screen of today."},
		"twice":           {[]MapRow{changed("S1", "M2"), changed("S2", "M2")}, "S1 and S2 change the same screen. Make it one row."},
		"below itself":    {[]MapRow{moved("S1", "M2", "S1")}, "Screen M2 stands under itself."},
		"below its child": {[]MapRow{moved("S1", "M1", "M2")}, "Screen M1 stands under itself."},
	} {
		if err := CheckMap(one.rows, menu); (err == nil) != (one.want == "") || err != nil && err.Error() != one.want {
			t.Errorf("%s: %v", name, err)
		}
	}
	if err := CheckMenu(append(menu, menu[0])); err == nil {
		t.Error("the same screen twice")
	}
}
