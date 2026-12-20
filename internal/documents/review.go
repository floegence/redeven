package documents

import (
	"context"
	"strings"
)

// A nil replacement is unchanged context. A pointer to an empty string is a
// deletion. Indices always refer to the full plan, including context.
type ReviewPart struct {
	Before string  `json:"before"`
	After  *string `json:"after,omitempty"`
	Title  bool    `json:"title,omitempty"`
}

type Review struct {
	Proposal
	Parts []ReviewPart `json:"parts"`
}

func (s *Store) Review(ctx context.Context, o Owner, id, expected string) (Review, error) {
	p, err := s.Proposal(ctx, o, id, expected)
	if err != nil {
		return Review{}, err
	}
	base, err := s.Read(ctx, o, id, p.Base)
	if err != nil {
		return Review{}, err
	}
	return Review{Proposal: p, Parts: ReviewPlan(Content{Title: base.Title, Markdown: base.Markdown}, p.Content)}, nil
}

// Preserve original delimiters and fenced blocks. Limit the alignment matrix
// independently of the document byte limit, including for all-blank input.
func paragraphs(text string) []string {
	var blocks []string
	start, end := 0, 0
	var fence string
	blank := false
	for line := range strings.SplitAfterSeq(text, "\n") {
		trimmed := strings.TrimSpace(line)
		if fence == "" {
			if blank && trimmed != "" {
				blocks = append(blocks, text[start:end])
				start = end
				if len(blocks) >= 1024 {
					return []string{text}
				}
			}
			blank = trimmed == ""
			if strings.HasPrefix(trimmed, "~~~") || strings.HasPrefix(trimmed, "```") {
				fence = strings.Repeat(trimmed[:1], len(trimmed)-len(strings.TrimLeft(trimmed, trimmed[:1])))
			}
		} else if strings.HasPrefix(trimmed, fence) && strings.Trim(trimmed, fence[:1]) == "" {
			fence = ""
		}
		end += len(line)
	}
	if start < len(text) {
		blocks = append(blocks, text[start:])
	}
	return blocks
}

// Align unchanged paragraphs first. Pair adjacent rewrites one-to-one only
// when the counts match. A split or join is one indivisible replacement.
func ReviewPlan(base, next Content) []ReviewPart {
	var parts []ReviewPart
	add := func(a, b string, title bool) {
		p := ReviewPart{Before: a, Title: title}
		if a != b {
			p.After = &b
		}
		parts = append(parts, p)
	}
	if base.Title != next.Title {
		add(base.Title, next.Title, true)
	}
	if base.Markdown == next.Markdown {
		return parts
	}
	a, b := paragraphs(base.Markdown), paragraphs(next.Markdown)
	width := len(b) + 1
	lcs := make([]uint16, (len(a)+1)*width)
	for i := len(a) - 1; i >= 0; i-- {
		for j := len(b) - 1; j >= 0; j-- {
			k := i*width + j
			if a[i] == b[j] {
				lcs[k] = 1 + lcs[k+width+1]
			} else {
				lcs[k] = max(lcs[k+1], lcs[k+width])
			}
		}
	}
	gap := func(left, right []string) {
		if len(left) != len(right) {
			add(strings.Join(left, ""), strings.Join(right, ""), false)
			return
		}
		for k := range left {
			add(left[k], right[k], false)
		}
	}
	i, j := 0, 0
	for i < len(a) || j < len(b) {
		from := i
		for i < len(a) && j < len(b) && a[i] == b[j] {
			i++
			j++
		}
		if i > from {
			parts = append(parts, ReviewPart{Before: strings.Join(a[from:i], "")})
		}
		from, to := i, j
		for i < len(a) || j < len(b) {
			if i < len(a) && j < len(b) && a[i] == b[j] {
				break
			}
			k := i*width + j
			if j == len(b) || i < len(a) && lcs[k+width] >= lcs[k+1] {
				i++
			} else {
				j++
			}
		}
		gap(a[from:i], b[to:j])
		if len(parts) > 256 {
			parts = nil
			if base.Title != next.Title {
				add(base.Title, next.Title, true)
			}
			add(base.Markdown, next.Markdown, false)
			break
		}
	}
	return parts
}

// Rebuild the exact reviewed subset from immutable inputs inside the save
// transaction. Clients may identify changes, never supply their replacements.
func applySelected(base, next Content, selected []int) (Content, error) {
	return selectParts(base, ReviewPlan(base, next), selected)
}
func selectParts(base Content, parts []ReviewPart, selected []int) (Content, error) {
	if len(selected) == 0 || len(selected) > 256 {
		return Content{}, ErrInvalid
	}
	var body strings.Builder
	out := base
	hasBody := false
	for i, p := range parts {
		value := p.Before
		if len(selected) > 0 && selected[0] == i && p.After != nil {
			value = *p.After
			selected = selected[1:]
		}
		if p.Title {
			out.Title = value
		} else {
			hasBody = true
			body.WriteString(value)
		}
	}
	if hasBody {
		out.Markdown = body.String()
	}
	if len(selected) != 0 || out == base || !out.valid() {
		return Content{}, ErrInvalid
	}
	return out, nil
}
