package documents

import (
	"slices"
	"strconv"
	"strings"
	"testing"
)

const text = `# Refunds

A refund can take **five days**.
Many shoppers do not wait.

- A shopper asks for a refund.
- Support says yes.
  A reason is needed.

  Also for small amounts.
- The money goes back.

` + "```go\nfunc a() {\n\n\t# no heading\n}\n```" + `

| A | B |
| --- | --- |
| 1 | 2 |
`

func counter() func() string {
	n := 0
	return func() string { n++; return "p" + strconv.Itoa(n) }
}

func texts(parts []Part) []string {
	all := []string{}
	for _, p := range parts {
		all = append(all, p.Text)
	}
	return all
}

func idOf(t *testing.T, parts []Part, words string) string {
	t.Helper()
	for _, p := range parts {
		if Has(p.Text, words) {
			return p.ID
		}
	}
	t.Fatalf("%q is in no part of %q", words, texts(parts))
	return ""
}

func TestSplit(t *testing.T) {
	want := []string{
		"# Refunds", "A refund can take **five days**.\nMany shoppers do not wait.",
		"- A shopper asks for a refund.", "- Support says yes.\n  A reason is needed.\n\n  Also for small amounts.",
		"- The money goes back.", "```go\nfunc a() {\n\n\t# no heading\n}\n```", "| A | B |\n| --- | --- |\n| 1 | 2 |",
	}
	if got := split(text); !slices.Equal(got, want) {
		t.Fatalf("%q", got)
	}
	if got := split("<!DOCTYPE html>\n<p>One</p>\n\n<p>Two</p>\n"); len(got) != 1 {
		t.Fatalf("a page is one part: %q", got)
	}
	if got := split("\n\n"); len(got) != 0 {
		t.Fatalf("%q", got)
	}
	if got := split("```\nnever closed\n\nstill"); len(got) != 1 {
		t.Fatalf("%q", got)
	}
}

func TestPartsKeepTheirIds(t *testing.T) {
	ids := counter()
	first := Parts(nil, text, ids)
	days, money := idOf(t, first, "five days"), idOf(t, first, "money goes back")
	// Text before it, a small change of it, and another order.
	changed := "New first line.\n\n" + strings.Replace(text, "**five days**", "up to five days", 1)
	second := Parts(first, changed, ids)
	if idOf(t, second, "five days") != days || idOf(t, second, "money goes back") != money || second[0].ID == first[0].ID {
		t.Fatalf("%+v", second)
	}
	moved := Parts(second, "- The money goes back.\n\n"+strings.Replace(changed, "- The money goes back.\n", "", 1), ids)
	if idOf(t, moved, "money goes back") != money {
		t.Fatalf("%+v", moved)
	}
	// Another text in its place is another part.
	other := Parts(first, strings.Replace(text, "- The money goes back.", "- Nobody is asked twice about it.", 1), ids)
	if idOf(t, other, "asked twice") == money {
		t.Fatal("a new item has the id of the old one")
	}
	seen := map[string]bool{}
	for _, p := range Parts(nil, "- a\n- a\n- a\n", ids) {
		if seen[p.ID] {
			t.Fatal("an id is used twice")
		}
		seen[p.ID] = true
	}
	twice := Parts(nil, "Same.\n\nSame.", counter())
	if again := Parts(twice, "Same.\n\nSame.\n\nSame.", counter()); again[0].ID != "p1" || again[1].ID != "p2" || again[2].ID != "p1" {
		// The third one gets the first id of the new counter.
		t.Fatalf("%+v", again)
	}
}

func TestHas(t *testing.T) {
	part := "- Read [the *guide*](https://example.com) and `run` it   twice."
	for words, is := range map[string]bool{"the guide and run it twice": true, "**guide**": true, "guides": false, "  ": false} {
		if Has(part, words) != is {
			t.Errorf("%q in %q", words, Plain(part))
		}
	}
}

func TestEdit(t *testing.T) {
	parts := Parts(nil, text, counter())
	says := func(words string) string { return idOf(t, parts, words) }
	got, ok := Replace(text, parts, says("Support says yes"), "- Nobody is asked.")
	if !ok || !strings.Contains(got, "refund.\n- Nobody is asked.\n- The money") || strings.Contains(got, "small amounts") {
		t.Fatal(got)
	}
	got, ok = Replace(text, parts, says("five days"), "")
	if !ok || !strings.HasPrefix(got, "# Refunds\n\n- A shopper") {
		t.Fatal(got)
	}
	got, ok = Replace("One.\n\nTwo.\n", Parts(nil, "One.\n\nTwo.\n", counter()), "p2", "")
	if !ok || got != "One.\n" {
		t.Fatalf("%q", got)
	}
	got, ok = After(text, parts, says("Support says yes"), "- It is written down.")
	if !ok || !strings.Contains(got, "amounts.\n- It is written down.\n- The money") {
		t.Fatal(got)
	}
	got, ok = After(text, parts, says("Refunds"), "Why.")
	if !ok || !strings.HasPrefix(got, "# Refunds\n\nWhy.\n\nA refund") {
		t.Fatal(got)
	}
	if got, ok = After("Old.\n", nil, "", "First."); !ok || got != "First.\n\nOld.\n" {
		t.Fatalf("%q", got)
	}
	if _, ok = Replace(text, parts, "gone", "x"); ok {
		t.Fatal("a part that is not there was changed")
	}
	if _, ok = Replace("Other text.", parts, parts[1].ID, "x"); ok {
		t.Fatal("parts of another text were used")
	}
}

func TestChanges(t *testing.T) {
	parts := Parts(nil, "# A\n\nOne two three four.\n\nGone with it.\n\nLast.\n", counter())
	got := Changes(parts, "# A\n\nOne two three five.\n\nLast.\n\nNew.\n\nNewer.\n")
	want := []Change{{"p3", "remove", ""}, {"p2", "change", "One two three five."}, {"p4", "add", "New.\n\nNewer."}}
	if !slices.Equal(got, want) {
		t.Fatalf("%+v", got)
	}
	if got := Changes(parts, "# A\n\nOne two three four.\n\nGone with it.\n\nLast.\n"); len(got) != 0 {
		t.Fatalf("%+v", got)
	}
}
