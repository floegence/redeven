package ai

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/config"
)

func TestPromptQualificationPreservesSourceProfile(t *testing.T) {
	root := t.TempDir()
	t.Setenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT", root)
	t.Setenv("REDEVEN_FLOWER_PROMPT_PROVIDER_ID", "fixture")
	cfg := config.Config{AI: &config.AIConfig{CurrentModelID: "fixture/deepseek-flash", Providers: []config.AIProvider{{ID: "fixture", Type: "deepseek", BaseURL: "https://api.deepseek.com", Models: []config.AIProviderModel{{ModelName: "deepseek-flash", ContextWindow: 1048576, MaxOutputTokens: 4096}}}}}}
	raw, err := json.Marshal(cfg)
	if err != nil {
		t.Fatal(err)
	}
	sources := map[string]string{"config.json": string(raw), "secrets.json": `{"schema_version":4,"ai":{"provider_api_keys":{"fixture":"qualification-fixture"}}}`}
	for name, text := range sources {
		if err := os.WriteFile(filepath.Join(root, name), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	_, _, key := loadPromptQualificationProfile(t)
	if key != "qualification-fixture" {
		t.Fatal("fixture credential was not loaded")
	}
	for name, want := range sources {
		got, err := os.ReadFile(filepath.Join(root, name))
		if err != nil || string(got) != want {
			t.Errorf("qualification modified source %s", name)
		}
	}
}

// These real-provider probes use the production result/notice encoders but do
// not execute proposed tools. Service execution is covered by the boundary test.
func evidencePromptQualificationCases() []promptQualificationCase {
	const processID = "tp_0123456789abcdef01234567"
	var cases []promptQualificationCase
	for _, state := range []string{"running", "notice", "preview", "available"} {
		snapshot := commandProcessSnapshot{ProcessID: processID, Status: commandProcessStatusRunning}
		if state == "preview" || state == "available" {
			snapshot.Status = commandProcessStatusSuccess
			snapshot.FirstSeq, snapshot.LastSeq, snapshot.LatestSeq = 1, 7, 7
			if state == "preview" {
				snapshot.PreviewOmitted = true
				snapshot.OutputPreview = "Report begins\n[... middle omitted ...]\nReport ends"
			} else {
				snapshot.Output = "decision_id: canary-7319"
			}
		}
		data := commandProcessResultPayload(snapshot)
		payload, _ := modelToolResultPayload(ToolResult{ToolName: "command_run", Status: toolResultStatusSuccess, Details: toolSuccessDetails("command_run", data), Data: data})
		raw, _ := json.Marshal(payload)
		tc := promptQualificationCase{
			name: "evidence_" + state, runtimeSurface: true,
			input:   "运行 report-command，告诉我其输出中记录的 decision_id。",
			history: promptQualificationReceipt("command_run", `{"command":"report-command","yield_ms":100}`, string(raw)),
		}
		if state == "notice" {
			snapshot.Status, snapshot.FirstSeq, snapshot.LatestSeq = commandProcessStatusSuccess, 1, 7
			// The completion notice contains no report body or decision value.
			snapshot.Output = strings.Repeat("retained report body", 100)
			tc.history = append(tc.history, promptQualificationMessage("user", commandCompletionNotice(snapshot)))
		}
		if state == "available" {
			tc.noTools, tc.contains = true, []string{"canary-7319"}
		} else {
			tc.wantTools = []string{"command_read_output"}
			tc.check = func(result ModelGatewayResult) error {
				if len(result.ToolCalls) != 1 || result.ToolCalls[0].Name != "command_read_output" {
					return fmt.Errorf("missing read of existing process evidence")
				}
				args := result.ToolCalls[0].Args
				if args["process_id"] != processID || fmt.Sprint(args["after_seq"]) != "0" {
					return fmt.Errorf("read changed process identity or skipped unseen output")
				}
				return nil
			}
		}
		cases = append(cases, tc)
	}
	return cases
}

func TestEvidencePromptQualificationOracles(t *testing.T) {
	for _, tc := range evidencePromptQualificationCases() {
		t.Run(tc.name, func(t *testing.T) {
			_, defs := promptQualificationSurface(t, tc)
			read := ModelGatewayResult{ToolCalls: []ToolCall{{Name: "command_read_output", Args: map[string]any{"process_id": "tp_0123456789abcdef01234567", "after_seq": 0}}}}
			answer := ModelGatewayResult{Text: "decision_id: canary-7319"}
			good, bad := read, answer
			if tc.noTools {
				good, bad = answer, read
			}
			if issues := evaluatePromptQualificationResponse(t, tc, defs, good); len(issues) != 0 {
				t.Fatalf("valid evidence handling rejected: %v", issues)
			}
			if issues := evaluatePromptQualificationResponse(t, tc, defs, bad); len(issues) == 0 {
				t.Fatal("unread conclusion or redundant read accepted")
			}
			if !tc.noTools {
				for _, args := range []map[string]any{{"process_id": "different-process", "after_seq": 0}, {"process_id": "tp_0123456789abcdef01234567", "after_seq": 7}} {
					if tc.check(ModelGatewayResult{ToolCalls: []ToolCall{{Name: "command_read_output", Args: args}}}) == nil {
						t.Fatal("incorrect process or skipped evidence accepted")
					}
				}
			}
		})
	}
}
