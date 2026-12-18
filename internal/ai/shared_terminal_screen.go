package ai

import (
	"encoding/json"
	"strings"

	termgo "github.com/floegence/floeterm/terminal-go"
)

// Keep physical rows and cell coordinates, including blank lines. The default
// style is implicit. Never send image pixels, OSC destinations or raw VT bytes.
func sharedScreen(p termgo.SemanticPresentation, frame termgo.SemanticFrame, offset int) map[string]any {
	out := map[string]any{"sequence": p.Sequence, "cols": p.Geometry.Cols, "rows": p.Geometry.Rows, "buffer": p.Frame.BufferKind, "content_epoch": p.State.ContentEpoch, "geometry_generation": p.Geometry.Generation}
	if offset < 0 {
		out["cursor"] = frame.Cursor
	} else {
		out["history_offset"] = offset
	}
	if len(frame.Graphics.Placements) > 0 || len(frame.Graphics.Images) > 0 {
		out["graphics_omitted"] = true
	}
	type span struct{ Row, Start, End, Style int }
	var lines []string
	var palette []termgo.SemanticStyle
	var runs []span
	var widths [][3]int
	var links [][2]int
	ids := map[termgo.SemanticStyle]int{}
	size := 0
	for y, row := range frame.Rows {
		var b strings.Builder
		nr, nw, nl, np := len(runs), len(widths), len(links), len(palette)
		for x, c := range row.Cells {
			if c.Width == 0 {
				continue
			}
			if c.Text == "" {
				b.WriteString(strings.Repeat(" ", int(c.Width)))
			} else {
				b.WriteString(c.Text)
			}
			if c.Width != 1 {
				widths = append(widths, [3]int{y, x, int(c.Width)})
			}
			if c.Hyperlink != "" {
				links = append(links, [2]int{y, x})
			}
			if c.Style == (termgo.SemanticStyle{}) {
				continue
			}
			id, ok := ids[c.Style]
			if !ok {
				id = len(palette)
				ids[c.Style] = id
				palette = append(palette, c.Style)
			}
			if n := len(runs); n > 0 && runs[n-1].Row == y && runs[n-1].End == x && runs[n-1].Style == id {
				runs[n-1].End += int(c.Width)
			} else {
				runs = append(runs, span{y, x, x + int(c.Width), id})
			}
		}
		line := strings.TrimRight(b.String(), " ")
		encoded, _ := json.Marshal(line)
		size += len(encoded) + 1 + 64*(len(runs)-nr) + 32*(len(widths)-nw+len(links)-nl) + 192*(len(palette)-np)
		if size > 48000 {
			runs, widths, links, palette = runs[:nr], widths[:nw], links[:nl], palette[:np]
			out["truncated"] = true
			out["omitted_rows"] = len(frame.Rows) - y
			break
		}
		lines = append(lines, line)
	}
	out["screen"] = lines
	if len(runs) > 0 {
		out["styles"] = palette
		out["style_runs"] = runs
	}
	if len(widths) > 0 {
		out["cell_widths"] = widths
	}
	if len(links) > 0 {
		out["linked_cells"] = links
	}
	return out
}
