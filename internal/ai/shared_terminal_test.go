package ai

import (
	"encoding/json"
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
				if d.Name == "floeterm_observe_screen" {
					want = ApprovalDecisionAllow
				}
			case FlowerPermissionReadonly:
				if d.Name == "floeterm_observe_screen" {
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
		"terminal_exec": "builtin.terminal", "terminal_read": "builtin.terminal", "terminal_write": "builtin.terminal", "terminal_terminate": "builtin.terminal",
		"floeterm_create_session": "builtin.floeterm", "floeterm_observe_screen": "builtin.floeterm", "floeterm_send_input": "builtin.floeterm",
	}
	for _, def := range builtInToolDefinitions() {
		if !strings.HasPrefix(def.Name, "terminal_") && !strings.HasPrefix(def.Name, "floeterm_") {
			continue
		}
		if ns, ok := want[def.Name]; !ok || def.Namespace != ns || !toolnames.IsFirstParty(def.Name) || sharedTerminalTool(def.Name) != (ns == "builtin.floeterm") {
			t.Errorf("unexpected terminal declaration %s (%s)", def.Name, def.Namespace)
		}
		delete(want, def.Name)
	}
	if len(want) > 0 {
		t.Errorf("missing tools: %v", want)
	}
	for _, old := range []string{"terminal_create_session", "terminal_observe", "terminal_input"} {
		if _, ok := aitools.LookupDefinition(old); ok || sharedTerminalTool(old) || continuedTerminalTool(old) || toolnames.IsFirstParty(old) {
			t.Errorf("historical tool is still active: %s", old)
		}
	}
}

func TestSharedTerminalLargeObservationReachesModelIntact(t *testing.T) {
	screen := strings.Repeat("界", modelToolPreviewBytes)
	res, err := floretToolResultFromFlower(nil, ToolResult{ToolID: "observe", ToolName: "floeterm_observe_screen", Status: toolResultStatusSuccess, Data: map[string]any{"terminal_ref": "shell", "screen": []string{screen}, "observation_ref": "frame", "wait_ms": 100, "wait_expired": true}})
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
