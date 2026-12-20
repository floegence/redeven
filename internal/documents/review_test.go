package documents

import (
	"errors"
	"strings"
	"testing"
)

func TestDocumentReviewAlignment(t *testing.T) {
	cases := [][2]string{
		{"", "draft"}, {"old", ""}, {"a\n\nb\n\nc", "a\n\nc"},
		{"a\n\nc", "a\n\nb\n\nc"}, {"top\r\n\r\nend", "first\r\n\r\nlast"},
		{"a\n\nb\n\na\n\nc", "b\n\na\n\na\n\nb"}, {"old\n\nend", "a\n\nb\n\nend"},
		{strings.Repeat("same\n\n", 2000), strings.Repeat("new\n\n", 2000)},
		{strings.Repeat("old\n\n", 280), strings.Repeat("new\n\n", 280)},
	}
	for _, pair := range cases {
		base, next := Content{Markdown: pair[0]}, Content{Markdown: pair[1]}
		var selected []int
		var original strings.Builder
		for i, p := range ReviewPlan(base, next) {
			original.WriteString(p.Before)
			if p.After != nil {
				selected = append(selected, i)
			}
		}
		got, err := applySelected(base, next, selected)
		if err != nil || got != next || original.String() != pair[0] || len(selected) > 256 {
			t.Fatalf("invalid round trip (%d parts): %v", len(selected), err)
		}
	}
}

func TestDocumentReviewSelections(t *testing.T) {
	a := Content{Title: "Brief", Markdown: "one\n\nunchanged\n\n~~~go\nx\n\ny\n~~~\n\nlast"}
	b := Content{Title: "New", Markdown: "two\n\nunchanged\n\n~~~go\na\n\nb\n~~~\n\nend"}
	parts := ReviewPlan(a, b)
	if len(parts) != 5 || !parts[0].Title || parts[2].After != nil || parts[3].Before != "~~~go\nx\n\ny\n~~~\n\n" {
		t.Fatalf("unexpected plan: %+v", parts)
	}
	got, err := applySelected(a, b, []int{0, 3})
	if err != nil || got.Title != b.Title || got.Markdown != "one\n\nunchanged\n\n~~~go\na\n\nb\n~~~\n\nlast" {
		t.Fatalf("wrong subset: %+v %v", got, err)
	}
	for _, bad := range [][]int{{}, {-1}, {2}, {1, 1}, {4, 3}, {20}} {
		if _, err := applySelected(a, b, bad); !errors.Is(err, ErrInvalid) {
			t.Fatalf("accepted invalid subset %v", bad)
		}
	}
	b.Markdown = a.Markdown
	if got, err := applySelected(a, b, []int{0}); err != nil || got != b {
		t.Fatal("title-only review dropped the body")
	}
}
