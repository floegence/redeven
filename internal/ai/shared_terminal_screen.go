package ai

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"

	termgo "github.com/floegence/floeterm/terminal-go"
	"github.com/google/uuid"
)

// Reserve room for observation identity and the tool envelope. Charge actual
// JSON bytes, including escaped characters, never estimates per colored cell.
const screenPayloadBytes = (64 << 10) - 1024

type screenWindow struct{ start, count int }

// Keep physical rows and cell coordinates, including blank lines. Never send
// image pixels, OSC destinations or raw VT bytes. A history page is not live.
func projectScreen(p termgo.SemanticPresentation, frame termgo.SemanticFrame, offset int, detail *screenWindow) map[string]any {
	total := len(frame.Rows)
	header := map[string]any{"sequence": p.Sequence, "cols": p.Geometry.Cols, "rows": p.Geometry.Rows, "buffer": p.Frame.BufferKind, "content_epoch": p.State.ContentEpoch, "geometry_generation": p.Geometry.Generation}
	if offset < 0 {
		header["cursor"] = frame.Cursor
	} else {
		header["history_offset"] = offset
		header["history_page_rows"] = total
	}
	if len(frame.Graphics.Placements) > 0 || len(frame.Graphics.Images) > 0 {
		header["graphics_omitted"] = true
	}
	lines := make([]string, total)
	costs := make([]int, total)
	for y, row := range frame.Rows {
		var text strings.Builder
		for _, c := range row.Cells {
			if c.Width == 0 {
				continue
			}
			if c.Text == "" {
				text.WriteString(strings.Repeat(" ", int(c.Width)))
			} else {
				text.WriteString(c.Text)
			}
		}
		lines[y] = strings.TrimRight(text.String(), " ")
		encoded, _ := json.Marshal(lines[y])
		costs[y] = len(encoded) + 1
	}
	// Always allocate the text first. Oversized live views start around the
	// cursor and grow toward the footer, then upward. History pages grow forward.
	start, end := 0, total
	if detail != nil {
		start = detail.start
		end = min(total, start+detail.count)
	}
	budget := screenPayloadBytes - 512
	if detail == nil && offset < 0 && total > 0 {
		start = total - 1
		if frame.Cursor.Visible && frame.Cursor.Y >= 0 && frame.Cursor.Y < total {
			start = frame.Cursor.Y
		}
	}
	last := start
	for last < end && costs[last] <= budget {
		budget -= costs[last]
		last++
	}
	if detail == nil && offset < 0 && last > start {
		for start > 0 && costs[start-1] <= budget {
			start--
			budget -= costs[start]
		}
	}
	// Explicit detail pages are always lossless. Reduce the number of rows on
	// them, never on a normal text observation, to fit dense formatting.
	for {
		out := make(map[string]any, len(header)+10)
		for k, v := range header {
			out[k] = v
		}
		out["screen"] = lines[start:last]
		out["screen_complete"] = offset < 0 && last-start == total && total == p.Geometry.Rows && total > 0
		if start != 0 || detail != nil {
			out["row_start"] = start
		}
		if last-start < total {
			out["truncated"] = true
			out["omitted_rows"] = total - (last - start)
		}
		rows := frame.Rows[start:last]
		if len(rows) > 0 {
			addCellGeometry(out, rows, start)
			for _, mode := range []string{"palette", "rgb", "structural"} {
				if mode == "structural" && (detail != nil || offset >= 0) {
					break
				}
				if styled, ok := screenStyles(out, rows, start, mode); ok {
					return styled
				}
			}
		}
		if (detail != nil || offset >= 0) && last-start > 1 {
			last = start + (last-start)/2
			continue
		}
		out["style_fidelity"] = "simplified"
		out["style_details_omitted"] = true
		// Drop locations only if the locations themselves overflow, keeping
		// physical widths ahead of link decoration.
		for _, field := range []string{"linked_cells", "cell_widths"} {
			if _, present := out[field]; !present {
				continue
			}
			if data, _ := json.Marshal(out); len(data) <= screenPayloadBytes {
				break
			}
			delete(out, field)
			out[field+"_omitted"] = true
		}
		if len(rows) == 0 || detail != nil || offset >= 0 {
			out["row_too_large"] = true
		}
		return out
	}
}

// A flat array of half-open spans avoids repeating field names. In dense
// truecolor regions store six hex digits per cell outside the palette. The
// structural fallback never merges attribute or background distinctions.
func screenStyles(base map[string]any, rows []termgo.SemanticRow, start int, mode string) (map[string]any, bool) {
	out := make(map[string]any, len(base)+8)
	for k, v := range base {
		out[k] = v
	}
	var palette []termgo.SemanticStyle
	ids := map[termgo.SemanticStyle]int{}
	var runs [][4]int
	type stripe struct {
		Row   int    `json:"row"`
		Start int    `json:"start"`
		RGB   string `json:"rgb"`
	}
	var stripes []stripe
	for i, row := range rows {
		y := i + start
		var rgb strings.Builder
		x0 := 0
		flush := func() {
			if rgb.Len() > 0 {
				stripes = append(stripes, stripe{y, x0, rgb.String()})
				rgb.Reset()
			}
		}
		for x, c := range row.Cells {
			w := int(c.Width)
			if w == 0 {
				continue
			}
			st := c.Style
			if st.Foreground == "default" {
				st.Foreground = ""
			}
			if st.Background == "default" {
				st.Background = ""
			}
			if mode != "palette" && len(st.Foreground) == 10 && strings.HasPrefix(st.Foreground, "rgb:") {
				if mode == "rgb" {
					if rgb.Len() == 0 {
						x0 = x
					}
					for range w {
						rgb.WriteString(st.Foreground[4:])
					}
				}
				st.Foreground = ""
			} else {
				flush()
			}
			if st == (termgo.SemanticStyle{}) {
				continue
			}
			id, ok := ids[st]
			if !ok {
				id = len(palette)
				ids[st] = id
				palette = append(palette, st)
			}
			if n := len(runs); n > 0 && runs[n-1][0] == y && runs[n-1][2] == x && runs[n-1][3] == id {
				runs[n-1][2] += w
			} else {
				runs = append(runs, [4]int{y, x, x + w, id})
			}
		}
		flush()
		// Lower bounds on JSON arrays prevent allocating unbounded metadata
		// before the exact size check. These never decide which text rows to keep.
		if len(runs)*10+len(palette)*32+len(stripes)*28 > screenPayloadBytes {
			return nil, false
		}
	}
	out["style_fidelity"] = "exact"
	if len(runs) > 0 {
		out["styles"] = palette
		out["style_runs"] = runs
		out["style_fidelity"] = "compact"
	}
	if len(stripes) > 0 {
		out["foreground_rgb"] = stripes
		out["style_fidelity"] = "compact"
	}
	if mode == "structural" {
		out["style_fidelity"] = "simplified"
		out["foreground_rgb_omitted"] = true
	}
	data, err := json.Marshal(out)
	return out, err == nil && len(data) <= screenPayloadBytes
}

func addCellGeometry(out map[string]any, rows []termgo.SemanticRow, start int) {
	var widths, links [][]int
	for i, row := range rows {
		for x, c := range row.Cells {
			if c.Width == 0 {
				continue
			}
			if c.Width != 1 {
				widths = appendCellRun(widths, i+start, x, int(c.Width), true)
			}
			if c.Hyperlink != "" {
				links = appendCellRun(links, i+start, x, 1, false)
			}
		}
	}
	if len(widths) > 0 {
		out["cell_widths"] = widths
	}
	if len(links) > 0 {
		out["linked_cells"] = links
	}
}

// A final exclusive column is present only for a contiguous run.
func appendCellRun(spans [][]int, row, col, width int, wide bool) [][]int {
	n := 2
	if wide {
		n = 3
	}
	if len(spans) > 0 {
		prev := spans[len(spans)-1]
		end := prev[1] + 1
		if wide {
			end = prev[1] + prev[2]
		}
		if len(prev) > n {
			end = prev[n]
		}
		if prev[0] == row && end == col && (!wide || prev[2] == width) {
			spans[len(spans)-1] = append(prev[:n], col+width)
			return spans
		}
	}
	span := []int{row, col}
	if wide {
		span = append(span, width)
	}
	return append(spans, span)
}

// At most one immutable screen per live grant. Only the coverage bitmap changes,
// under terminalSharing.mu. Never page across two PTY presentations.
type screenRead struct {
	ref          string
	presentation termgo.SemanticPresentation
	graphics     bool
	seen         []bool
}

func (g *terminalGrant) detailLocked(args map[string]any) (*screenRead, *screenWindow, error) {
	_, ref := args["screen_ref"]
	_, start := args["row_start"]
	_, count := args["row_count"]
	if !ref && !start && !count {
		return nil, nil, nil
	}
	_, history := args["history_offset"]
	_, wait := args["wait_ms"]
	_, after := args["after_sequence"]
	if !ref || !start || history || wait || after {
		return nil, nil, errors.New("use screen_ref with row_start and optional row_count only, without wait or history")
	}
	page := g.page
	if page == nil || page.ref != anyToString(args["screen_ref"]) {
		return nil, nil, errors.New("screen_ref expired; observe the live screen again")
	}
	first := readInt64Field(args, "row_start")
	n := int64(len(page.seen))
	if count {
		n = readInt64Field(args, "row_count")
	}
	if first < 0 || first >= int64(len(page.seen)) || n <= 0 || n > 200 {
		return nil, nil, errors.New("row_start must be within the screen and row_count between 1 and 200")
	}
	return page, &screenWindow{int(first), int(n)}, nil
}

// A fresh live or history read replaces the previous review. Detail reads
// accumulate only rows delivered losslessly. A stale snapshot remains readable
// but completing it must never unlock input on a different live screen.
func (g *terminalGrant) finishObservationLocked(out map[string]any, p termgo.SemanticPresentation, page *screenRead, current, writable bool) {
	if page != nil && page.graphics {
		out["graphics_omitted"] = true
	}
	g.observation = ""
	g.page = nil
	if _, history := out["history_offset"]; history || p.Sequence == 0 || len(p.Frame.Rows) != p.Geometry.Rows || p.Geometry.Rows == 0 || out["row_too_large"] == true {
		return
	}
	if page == nil && (out["truncated"] == true || out["style_fidelity"] == "simplified") {
		p.Frame.Graphics = termgo.SemanticGraphics{}
		page = &screenRead{ref: uuid.NewString(), presentation: p, graphics: out["graphics_omitted"] == true, seen: make([]bool, len(p.Frame.Rows))}
	}
	if page != nil {
		if !current {
			out["screen_changed"] = true
		}
		if out["style_fidelity"] != "simplified" {
			start, _ := out["row_start"].(int)
			for i := range out["screen"].([]string) {
				page.seen[start+i] = true
			}
		}
		if next := slices.Index(page.seen, false); next >= 0 {
			g.page = page
			out["screen_ref"] = page.ref
			out["next_row"] = next
			return
		}
		out["frame_reviewed"] = true
	}
	if writable && current && out["graphics_omitted"] != true && (out["screen_complete"] == true || out["frame_reviewed"] == true) {
		g.sequence = p.Sequence
		g.observation = uuid.NewString()
		out["observation_ref"] = g.observation
	}
}
