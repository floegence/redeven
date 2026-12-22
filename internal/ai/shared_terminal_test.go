package ai

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	termgo "github.com/floegence/floeterm/terminal-go"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/toolnames"
	aitools "github.com/floegence/redeven/internal/ai/tools"
)

func TestSharedTerminalPolicy(t *testing.T) {
	for _, d := range sharedTerminalDefinitions() {
		for _, mode := range []FlowerPermissionType{FlowerPermissionWorkspace, FlowerPermissionAutoApproval, FlowerPermissionReadonly, FlowerPermissionApprovalRequired, FlowerPermissionFullAccess} {
			want := ApprovalDecisionDeny
			switch mode {
			case FlowerPermissionFullAccess:
				want = ApprovalDecisionAllow
			case FlowerPermissionApprovalRequired:
				want = ApprovalDecisionAsk
				if d.Name == "shared_terminal_observe_screen" {
					want = ApprovalDecisionAllow
				}
			case FlowerPermissionReadonly:
				if d.Name == "shared_terminal_observe_screen" {
					want = ApprovalDecisionAllow
				}
			}
			if got := permissionDecisionForTool(mode, d); got != want {
				t.Fatalf("%s %s: %v", mode, d.Name, got)
			}
		}
		for _, key := range []string{"cols", "rows", "resize", "shell", "env", "command", "raw"} {
			if strings.Contains(string(d.InputSchema), "\""+key+"\"") {
				t.Fatalf("unexpected %s in %s", key, d.Name)
			}
		}
	}
}

func TestSharedTerminalSemanticInput(t *testing.T) {
	for _, args := range []map[string]any{{}, {"text": ""}, {"text": "bad\n"}, {"text": "a\x1b"}, {"paste": "\x00"}, {"paste": "\r"}, {"key": "Escape", "submit": true}, {"text": "a", "paste": "b"}, {"key": "/"}, {"text": "a", "ctrl": true}, {"paste": strings.Repeat("x", 4097)}} {
		if _, _, err := sharedIntent(args); err == nil {
			t.Errorf("accepted %v", args)
		}
	}
	i, submit, e := sharedIntent(map[string]any{"key": "KeyC", "ctrl": true})
	if e != nil || i.Code != "KeyC" || submit || i.Modifiers != termgo.SemanticModifierControl {
		t.Fatal(i, e)
	}
	i, submit, e = sharedIntent(map[string]any{"paste": "one\ntwo\t"})
	if e != nil || submit || string(i.Data) != "one\ntwo\t" {
		t.Fatal(i, e)
	}
}

func sharedScreen(p termgo.SemanticPresentation, frame termgo.SemanticFrame, offset int) map[string]any {
	return projectScreen(p, frame, offset, nil)
}

func TestSharedTerminalColorCoverage(t *testing.T) {
	for _, colors := range []int{1, 136} {
		p := termgo.SemanticPresentation{Sequence: 204}
		p.Geometry.Cols, p.Geometry.Rows = 74, 50
		p.Frame.BufferKind = "alternate"
		p.Frame.Cursor = termgo.SemanticCursor{Visible: true, Shape: "block", X: 2, Y: 46}
		var want []string
		for y := range 50 {
			line := strings.Repeat(" ", 74)
			if y >= 17 && y < 32 {
				line = strings.Repeat(" ", 22) + strings.Repeat("⣿", 30) + strings.Repeat(" ", 22)
			}
			if y == 46 {
				line = "› INPUT" + strings.Repeat(" ", 67)
			}
			want = append(want, strings.TrimRight(line, " "))
			row := termgo.SemanticRow{}
			for x, ch := range []rune(line) {
				cell := termgo.SemanticCell{Width: 1, Text: string(ch)}
				if ch == '⣿' {
					cell.Style.Foreground = fmt.Sprintf("rgb:%06x", 0x883300+(((y-17)*30+(x-22))%colors)*257)
				}
				row.Cells = append(row.Cells, cell)
			}
			p.Frame.Rows = append(p.Frame.Rows, row)
		}
		frame := sharedScreen(p, p.Frame, -1)
		got := frame["screen"].([]string)
		if strings.Join(got, "\n") != strings.Join(want, "\n") || frame["truncated"] == true {
			t.Fatalf("%d colors: got %d/50 rows, %v omitted, cursor row 46", colors, len(got), frame["omitted_rows"])
		}
	}
}

func TestSharedTerminalDenseDetails(t *testing.T) {
	for _, bg := range []bool{false, true} {
		p := termgo.SemanticPresentation{Sequence: 44}
		p.Geometry.Cols, p.Geometry.Rows = 160, 40
		for y := range 40 {
			row := termgo.SemanticRow{}
			for x := range 160 {
				cell := termgo.SemanticCell{Width: 1, Text: "X"}
				color := fmt.Sprintf("rgb:%06x", y*160+x)
				if bg {
					cell.Style.Background = color
				} else {
					cell.Style.Foreground = color
				}
				if y == 38 && x < 2 {
					if x == 0 {
						cell.Text = "界"
						cell.Width = 2
						cell.Hyperlink = "https://hidden.invalid"
					} else {
						cell = termgo.SemanticCell{}
					}
				}
				row.Cells = append(row.Cells, cell)
			}
			p.Frame.Rows = append(p.Frame.Rows, row)
		}
		out := sharedScreen(p, p.Frame, -1)
		wire, _ := json.Marshal(out)
		if len(wire) > screenPayloadBytes || out["screen_complete"] != true || out["cell_widths"] == nil || out["linked_cells"] == nil || strings.Contains(string(wire), "hidden.invalid") {
			t.Fatalf("color background %t lost cell metadata or exposed URL at %d bytes", bg, len(wire))
		}
		if !bg && (out["foreground_rgb"] == nil || out["style_fidelity"] != "compact") {
			t.Fatal("truecolor should fit losslessly")
		}
		if bg && out["style_details_omitted"] != true {
			t.Fatal("dense background must report omitted details")
		}
	}
}

func TestSharedTerminalSingleRowOverflow(t *testing.T) {
	p := termgo.SemanticPresentation{Sequence: 1}
	p.Geometry.Cols, p.Geometry.Rows = 1, 1
	p.Frame.Rows = []termgo.SemanticRow{{Cells: []termgo.SemanticCell{{Width: 1, Text: strings.Repeat("&", screenPayloadBytes)}}}}
	out := sharedScreen(p, p.Frame, -1)
	g := terminalGrant{observation: "old"}
	g.finishObservationLocked(out, p, nil, true, true)
	if out["row_too_large"] != true || out["next_row"] != nil || out["observation_ref"] != nil || g.observation != "" {
		t.Fatal("unreadable row permitted input or an endless review")
	}
}

func TestSharedTerminalReviewAuthority(t *testing.T) {
	p := termgo.SemanticPresentation{Sequence: 204}
	p.Geometry.Cols, p.Geometry.Rows = 500, 100
	p.Frame.Cursor = termgo.SemanticCursor{Y: 96, Visible: true}
	for range 100 {
		row := termgo.SemanticRow{}
		for range 500 {
			row.Cells = append(row.Cells, termgo.SemanticCell{Width: 1, Text: "<"})
		}
		p.Frame.Rows = append(p.Frame.Rows, row)
	}
	for _, kind := range []string{"current", "advanced", "graphics", "readonly"} {
		t.Run(kind, func(t *testing.T) {
			presentation := p
			if kind == "graphics" {
				presentation.Frame.Graphics.Images = []termgo.SemanticGraphicImage{{}}
			}
			g := terminalGrant{observation: "previous"}
			out := sharedScreen(presentation, presentation.Frame, -1)
			g.finishObservationLocked(out, presentation, nil, true, kind != "readonly")
			if out["next_row"] != 0 || out["screen_complete"] != false || out["row_start"].(int)+len(out["screen"].([]string)) != 100 || g.observation != "" {
				t.Fatal("wrong live window or premature input")
			}
			ref := out["screen_ref"]
			for _, args := range []map[string]any{{"row_start": 0}, {"screen_ref": ref}, {"row_count": 3}, {"screen_ref": "unknown", "row_start": 0}, {"screen_ref": ref, "row_start": -1}, {"screen_ref": ref, "row_start": 100}, {"screen_ref": ref, "row_start": 0, "row_count": 0}, {"screen_ref": ref, "row_start": 0, "history_offset": 0}, {"screen_ref": ref, "row_start": 0, "wait_ms": 0}} {
				if _, _, err := g.detailLocked(args); err == nil {
					t.Fatalf("accepted %v", args)
				}
			}
			read := func(start int) map[string]any {
				page, w, err := g.detailLocked(map[string]any{"screen_ref": ref, "row_start": start, "row_count": 12})
				if err != nil {
					t.Fatal(err)
				}
				data := projectScreen(page.presentation, page.presentation.Frame, -1, w)
				g.finishObservationLocked(data, page.presentation, page, kind != "advanced", kind != "readonly")
				wire, _ := json.Marshal(data)
				if len(wire) > 64<<10 || kind == "graphics" && data["graphics_omitted"] != true {
					t.Fatal("page budget or image omission")
				}
				return data
			}
			for _, start := range []int{24, 24, 12} {
				if page := read(start); page["next_row"] != 0 || page["observation_ref"] != nil {
					t.Fatal("overlapping or skipped rows unlocked input")
				}
			}
			for i := 0; i < 10 && g.page != nil; i++ {
				out = read(out["next_row"].(int))
			}
			if out["frame_reviewed"] != true || (out["observation_ref"] != nil) != (kind == "current") || (out["screen_changed"] == true) != (kind == "advanced") || g.page != nil {
				t.Fatal("wrong final review authority")
			}
			if _, _, err := g.detailLocked(map[string]any{"screen_ref": ref, "row_start": 0}); err == nil {
				t.Fatal("completed review retained")
			}
			history := sharedScreen(p, p.Frame, 1)
			g.finishObservationLocked(history, p, nil, true, true)
			if g.observation != "" || g.page != nil || history["observation_ref"] != nil {
				t.Fatal("history granted input")
			}
		})
	}
}

func TestSharedTerminalFrame(t *testing.T) {
	f := termgo.SemanticFrame{BufferKind: "alternate", Cursor: termgo.SemanticCursor{Visible: true, X: 2}, Rows: []termgo.SemanticRow{{Cells: []termgo.SemanticCell{{Width: 2, Text: "界", Hyperlink: "https://private.invalid", Style: termgo.SemanticStyle{Bold: true}}, {}, {Width: 1}, {Width: 1, Text: "a"}}}, {}}}
	p := termgo.SemanticPresentation{Frame: f, Sequence: 20}
	p.Geometry.Cols = 4
	p.Geometry.Rows = 2
	screen := sharedScreen(p, f, -1)
	wire, _ := json.Marshal(screen)
	for _, field := range []string{`"screen":["界 a",""]`, `"cell_widths":[[0,0,2]]`, `"buffer":"alternate"`, `"bold":true`, `"cursor":`, `"linked_cells":[[0,0]]`} {
		if !strings.Contains(string(wire), field) {
			t.Fatalf("%s missing from %s", field, wire)
		}
	}
	if strings.Contains(string(wire), "private.invalid") {
		t.Fatal("link destination exposed")
	}
	for range 200 {
		f.Rows = append(f.Rows, termgo.SemanticRow{Cells: []termgo.SemanticCell{{Text: strings.Repeat("A", 500), Width: 1}}})
	}
	history := sharedScreen(p, f, 0)
	if history["truncated"] != true || history["cursor"] != nil || history["history_offset"] != 0 || history["omitted_rows"] == nil {
		t.Fatal("unbounded history or false cursor")
	}
}

func TestSharedTerminalCallableFamilies(t *testing.T) {
	want := map[string]string{
		"command_run": "builtin.command", "command_read_output": "builtin.command", "command_write_stdin": "builtin.command", "command_terminate": "builtin.command",
		"shared_terminal_create": "builtin.shared_terminal", "shared_terminal_observe_screen": "builtin.shared_terminal", "shared_terminal_send_input": "builtin.shared_terminal",
	}
	for _, def := range builtInToolDefinitions() {
		if !strings.HasPrefix(def.Name, "command_") && !strings.HasPrefix(def.Name, "shared_terminal_") {
			continue
		}
		if ns, ok := want[def.Name]; !ok || def.Namespace != ns || !toolnames.IsFirstParty(def.Name) || toolnames.IsSharedTerminal(def.Name) != (ns == "builtin.shared_terminal") {
			t.Errorf("unexpected terminal declaration %s (%s)", def.Name, def.Namespace)
		}
		delete(want, def.Name)
	}
	if len(want) > 0 {
		t.Errorf("missing tools: %v", want)
	}
	for _, old := range []string{"terminal_create_session", "terminal_observe", "terminal_input", "terminal_exec", "terminal_read", "terminal_write", "terminal_terminate", "floeterm_create_session", "floeterm_observe_screen", "floeterm_send_input"} {
		if _, ok := aitools.LookupDefinition(old); ok || toolnames.IsCommand(old) || toolnames.IsSharedTerminal(old) || toolnames.IsFirstParty(old) {
			t.Errorf("historical tool is still active: %s", old)
		}
	}
}

func TestSharedTerminalLargeObservationReachesModelIntact(t *testing.T) {
	screen := strings.Repeat("界", modelToolPreviewBytes)
	res, err := floretToolResultFromFlower(nil, ToolResult{ToolID: "observe", ToolName: "shared_terminal_observe_screen", Status: toolResultStatusSuccess, Data: map[string]any{"terminal_ref": "shell", "screen": []string{screen}, "observation_ref": "frame", "wait_ms": 100, "wait_expired": true}})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(res.Text, screen) || res.FullOutput != nil || res.OutputPolicy == nil || res.OutputPolicy.Strategy != fltools.OutputHead || res.OutputPolicy.VisibleMaxBytes < len(res.Text) {
		t.Errorf("shared screen unexpectedly re-projected (%d bytes)", len(res.Text))
	}
	if res.BoundedWait == nil || !res.BoundedWait.TimedOut {
		t.Error("lost bounded wait")
	}
}
