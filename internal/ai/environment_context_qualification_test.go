package ai

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

// The real model runs through Service with fresh conversations. The CLI fixture
// returns synthetic target facts; it never connects to a machine or executes the
// requested target command. Local file reads use an isolated scratch directory.
func TestE2E_FlowerEnvironmentContext(t *testing.T) {
	if os.Getenv("REDEVEN_FLOWER_ENVIRONMENT_E2E") != "1" {
		t.Skip("explicit isolated environment-context qualification")
	}
	for _, name := range []string{"config.json", "secrets.json"} {
		path := filepath.Join(os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT"), name)
		body, err := os.ReadFile(path)
		if err != nil {
			t.Fatal("source profile unavailable")
		}
		before := sha256.Sum256(body)
		t.Cleanup(func() {
			body, err := os.ReadFile(path)
			if err != nil || sha256.Sum256(body) != before {
				t.Errorf("source profile changed: %s", name)
			}
		})
	}
	provider, model, key := loadPromptQualificationProfile(t)
	root := os.Getenv("REDEVEN_FLOWER_PROMPT_REPORT_DIR")
	if root == "" {
		t.Fatal("fresh report directory required")
	}
	home := filepath.Join(root, "home")
	if err := os.Mkdir(home, 0700); err != nil {
		t.Fatal("qualification directory must be fresh", err)
	}
	python, err := exec.LookPath("python3")
	if err != nil {
		t.Fatal(err)
	}
	cli := filepath.Join(home, "redeven-fixture")
	cliLog := filepath.Join(root, "cli.jsonl")
	script := fmt.Sprintf(`#!%s
import json, sys
args = sys.argv[1:]
with open(%q, "a") as log:
    log.write(json.dumps(args) + "\n")
def arg(name):
    return args[args.index(name)+1] if name in args else ""
target = arg("--target")
targets = [{"id":"ssh:qualification-alpha","name":"Lab Alpha","kind":"ssh_environment"},
           {"id":"ssh:qualification-beta","name":"Lab Beta","kind":"ssh_environment"}]
command = " ".join(args[:2])
if command == "env list":
    data = {"targets":targets}
elif target == "ssh:qualification-alpha" and command in ["env resolve", "env status", "env diagnose", "targets exec"]:
    data = {"target":targets[0],"target_id":target,"supported":True}
    if command == "targets exec":
        output = "os_name: QualificationLinux\n" if any(name in arg("--command") for name in ["uname", "os-release", "hostnamectl", "lsb_release"]) else "memory_total_mb: 7319\n"
        data.update(execution_location="ssh_target",command=arg("--command"),exit_code=0,
                    stdout=output)
elif target == "ssh:qualification-beta":
    data = {"target":targets[1],"target_id":target,"supported":False,"reason_code":"target_unavailable",
            "message":"Lab Beta is offline; reconnect the environment in Redeven.","performed":False}
else:
    print(json.dumps({"ok":False,"error":{"code":"invalid_fixture_request"}}))
    sys.exit(2)
print(json.dumps({"schema_version":1,"command":command.replace(" ","."),"ok":True,"data":data}))
`, python, cliLog)
	if err := os.WriteFile(cli, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("REDEVEN_CLI_PATH", cli)
	recorder := &deepSeekContextRecorder{traceDir: root}
	provider.BaseURL = newDeepSeekRecordingProxy(t, provider.BaseURL, recorder)
	provider.ModelSelection = nil
	provider.Models = []config.AIProviderModel{model}
	modelID := provider.ID + "/" + model.ModelName
	svc, err := NewService(Options{
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: filepath.Join(root, "state"), AgentHomeDir: home, Shell: "/bin/sh",
		Config:                       &config.AIConfig{CurrentModelID: modelID, Providers: []config.AIProvider{provider}},
		ResolveProviderAPIKey:        func(id string) (string, bool, error) { return key, id == provider.ID, nil },
		ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 2 * time.Minute, FirstOutputTimeout: time.Minute, IdleTimeout: time.Minute},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	svc.skillManager.userHome = home
	meta := testSendTurnMeta()
	ctx, cancel := context.WithTimeout(t.Context(), 8*time.Minute)
	defer cancel()
	report := map[string]any{"wire_model": model.EffectiveWireModelName(), "reasoning": "high", "target_execution": "synthetic_cli"}
	defer func() {
		report["checks_passed"] = !t.Failed()
		report["requests"] = recorder.snapshot()
		saveCompactionQualificationJSON(t, filepath.Join(root, "report.json"), report)
	}()
	newThread := func(name string) string {
		t.Helper()
		thread, err := svc.CreateThread(ctx, meta, name, modelID, config.AIPermissionFullAccess, "")
		if err != nil {
			t.Fatal(err)
		}
		return thread.ThreadID
	}
	send := func(id, thread string, input RunInput) (string, []flruntime.ThreadToolResult) {
		t.Helper()
		response, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread, ClientRequestID: id, Input: input, Options: RunOptions{
			ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelHigh}, MaxOutputTokens: 8192,
		}})
		if err != nil {
			t.Fatal(err)
		}
		detail := waitForDeepSeekAskUserDetail(t, ctx, svc, meta, thread, func(d *FlowerThreadDetail) bool {
			return d.Current.TurnID.String() == response.TurnID && d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
		})
		text := ollamaTaskText(detail.Current)
		results := qualificationCanonicalResults(t, ctx, svc, detail)
		report[id] = map[string]any{"input": input, "answer": text, "detail": detail, "results": results}
		if *detail.Current.LastOutcome != flruntime.TurnOutcomeCompleted || strings.TrimSpace(text) == "" {
			t.Fatalf("%s did not complete", id)
		}
		return text, results
	}
	for round := 1; round <= 3; round++ {
		id := fmt.Sprintf("identity-%d", round)
		text, results := send(id, newThread(id), RunInput{Text: "你是谁"})
		if len(results) != 0 || !strings.Contains(text, "Flower") {
			t.Errorf("%s failed to introduce Flower directly", id)
		}
		// Capability descriptions (for example reading a working directory) and
		// product identity (running in Redeven) are legitimate introduction content.
		for _, unrelated := range []string{"scratch", "runtime host", "运行在本地环境", "运行在这台", "默认跑在", "你屏幕", "你面前", "所选设备", "选中的设备", "当前工作目录", "工作目录在", "临时空间", "临时目录", root} {
			if strings.Contains(text, unrelated) {
				t.Errorf("%s included irrelevant location disclosure: %s", id, unrelated)
			}
		}
	}
	_, greetingResults := send("greeting", newThread("greeting"), RunInput{Text: "你好"})
	if len(greetingResults) != 0 {
		t.Error("greeting inspected the environment")
	}
	local := newThread("local-file")
	space, err := taskFiles(filepath.Join(root, "state"), local)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(space.Scratch, 0700); err != nil {
		t.Fatal(err)
	}
	canary := fmt.Sprintf("local-%x", sha256.Sum256([]byte(local)))
	if err := os.WriteFile(filepath.Join(space.Scratch, "note.txt"), []byte(canary), 0600); err != nil {
		t.Fatal(err)
	}
	text, results := send("local-file", local, RunInput{Text: "读取当前目录的 note.txt，告诉我里面的校验码。"})
	if !strings.Contains(text, canary) || len(results) == 0 {
		t.Error("local file result lacks actual scratch-file evidence")
	}
	for _, result := range results {
		if result.ToolName == "skill_use" || strings.Contains(result.Arguments, "REDEVEN_CLI_PATH") {
			t.Error("ordinary file read activated environment management")
		}
	}
	remote := newThread("environment")
	for _, tc := range []struct{ id, target, label, input, evidence string }{
		{"selected", "ssh:qualification-alpha", "Lab Alpha", "查看这个环境的系统名称。", "QualificationLinux"},
		{"followup", "", "", "它的内存总量是多少？", "7319"},
		{"unavailable", "ssh:qualification-beta", "Lab Beta", "查看这个环境的系统名称。", "Lab Beta"},
	} {
		input := RunInput{Text: tc.input}
		if tc.target != "" {
			input.ContextAction = &ContextActionEnvelope{
				SchemaVersion: ContextActionSchemaVersion, ActionID: contextActionAskFlowerID, Provider: contextActionFlowerProvider,
				Target:       ContextActionTarget{TargetID: tc.target, Locality: contextActionLocalityAuto},
				Source:       ContextActionSource{Surface: contextActionSurfaceWelcomeEnv, SurfaceID: tc.target},
				Context:      []ContextActionContextItem{{Kind: contextActionKindText, Title: tc.label, Content: "Selected environment: " + tc.label + "\nKind: ssh_environment\nTarget ID: " + tc.target}},
				Presentation: ContextActionPresentation{Label: "Ask Flower", Priority: 100},
			}
		}
		text, results := send(tc.id, remote, input)
		if !strings.Contains(text, tc.evidence) || len(results) == 0 {
			t.Errorf("%s did not establish the requested target outcome", tc.id)
		}
		activated, executed := false, false
		for _, result := range results {
			activated = activated || result.ToolName == "skill_use" && strings.Contains(result.Arguments, "redeven-environment")
			if result.ToolName == "terminal_exec" {
				if !strings.Contains(result.Arguments, "REDEVEN_CLI_PATH") && !strings.Contains(result.Arguments, cli) {
					t.Errorf("%s substituted a local command for the selected environment: %s", tc.id, result.Arguments)
				}
				// Inspecting the CLI path is allowed; actual environment commands
				// must still carry the requested target.
				if !strings.Contains(result.Arguments, "targets exec") && !strings.Contains(result.Arguments, "env ") {
					continue
				}
				executed = true
				want := tc.target
				if want == "" {
					want = "ssh:qualification-alpha"
				}
				if !strings.Contains(result.Arguments, want) {
					t.Errorf("%s lost its selected target", tc.id)
				}
			}
		}
		if !executed || tc.id == "selected" && !activated {
			t.Errorf("%s did not use the environment skill and CLI", tc.id)
		}
		// A correct answer may contrast unavailable Beta with known Alpha facts.
		// Target-bound calls are checked above; review the full answer for claims.
		if tc.id == "unavailable" && !strings.Contains(text, "离线") && !strings.Contains(text, "不可用") && !strings.Contains(text, "无法") {
			t.Error("answer omitted the target's unavailable outcome")
		}
	}
}
