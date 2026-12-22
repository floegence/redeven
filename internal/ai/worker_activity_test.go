package ai

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestWorkerActivityOrderAndBounds(t *testing.T) {
	changes := 0
	a := &workerActivity{changed: func() { changes++ }}
	a.observe(workerStepEvent{tool: "bash", state: "running"})
	a.observe(workerStepEvent{key: "a", tool: "bash", state: "running", detail: "npm test"})
	a.observe(workerStepEvent{key: "b", tool: "read", state: "running", detail: "/private/test.go"})
	a.observe(workerStepEvent{key: "b", state: "completed", output: "private"})
	first := a.snapshot()
	a.observe(workerStepEvent{key: "a", state: "running", output: "halfway"})
	a.observe(workerStepEvent{key: "a", state: "running", output: "halfway"})
	a.observe(workerStepEvent{key: "a", state: "completed", output: strings.Repeat("界", 1024) + "last", exit: new(2)})
	a.observe(workerStepEvent{key: "a", state: "running", output: "stale"})
	got := a.snapshot().Steps
	if changes != 5 || len(got) != 2 || got[0].State != "failed" || !got[0].Clipped || !strings.HasSuffix(got[0].Output, "last") || !utf8.ValidString(got[0].Output) || len(got[0].Output) > 2048 || first.Steps[0].Output != "" || got[1].Detail != "test.go" || got[1].Output != "" {
		t.Fatal("bad merged view", changes, got)
	}
	for i := range workerActivityLimit {
		a.observe(workerStepEvent{key: fmt.Sprint(i), tool: "search", state: "completed"})
	}
	view := a.snapshot()
	if view.Omitted != 2 || len(view.Steps) != workerActivityLimit || view.Steps[0].Seq != 3 || view.Steps[workerActivityLimit-1].Seq != workerActivityLimit+2 {
		t.Fatal(view)
	}
}

func TestWorkerActivitySelectiveDisplay(t *testing.T) {
	a := &workerActivity{}
	a.piEvent("tool_execution_start", []byte(`{"toolCallId":"one","toolName":"bash","args":{"command":"echo $MY_API_TOKEN"}}`))
	a.piEvent("tool_execution_end", []byte(`{"toolCallId":"one","toolName":"bash","result":{"content":[{"type":"text","text":"private"}]},"isError":false}`))
	a.claudeEvent("assistant", []byte(`{"message":{"content":[{"type":"thinking","text":"private"},{"type":"tool_use","id":"two","name":"Bash","input":{"command":"echo test","stdin":"private"}},{"type":"tool_use","id":"three","name":"Read","input":{"file_path":"/private/main.ts"}}]}}`))
	a.claudeEvent("user", []byte(`{"message":{"content":[{"type":"tool_result","tool_use_id":"three","content":"private"},{"type":"tool_result","tool_use_id":"two","content":[{"type":"text","text":"Authorization: Bearer private"}]}]}}`))
	a.codexEvent("item.completed", []byte(`{"item":{"id":"four","type":"mcp_tool_call","server":"private","arguments":{"token":"private"},"result":"private"}}`))
	a.observe(workerStepEvent{key: "verification", tool: "verification", state: "running", detail: "private"})
	a.observe(workerStepEvent{key: "five", tool: "file_write", state: "completed", detail: "visible.txt", output: "private"})
	got := a.snapshot()
	raw, _ := json.Marshal(got)
	if len(got.Steps) != 5 || got.Steps[2].Detail != "main.ts" || got.Steps[1].Detail != "echo test" || got.Steps[0].Detail != "" || strings.Contains(string(raw), "private") {
		t.Fatal(string(raw))
	}
}

func TestWorkerActivityIndependentReports(t *testing.T) {
	for _, tc := range []struct{ worker, activity, answer string }{
		{"claude_code", `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","id":"x","input":{"command":"npm test"}}]}}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"x","content":"tests passed"}]}}
{"type":"assistant","message":{"content":42},"result":{}}`, `{"type":"result","subtype":"success","is_error":false,"result":"answer"}`},
		{"opencode", `{"type":"tool_use","part":{"tool":"shell","callID":"x","state":{"status":"completed","input":{"command":"npm test"},"output":"tests passed","metadata":{"exit":0}}}}
{"type":"tool_use","part":{"reason":[],"state":"changed"}}`, `{"type":"text","part":{"text":"answer"}}
{"type":"step_finish","part":{"reason":"stop"}}`},
		{"antigravity", `{"event":"step_update","step_update":{"step_index":1,"step_type":"tool","tool_name":"run_command","state":"DONE","tool_info":{"parameters":{"CommandLine":"npm test"},"output":"tests passed"}}}
{"event":"step_update","result":{},"step_update":false}`, `{"event":"result","result":{"status":"SUCCESS","response":"answer"}}`},
	} {
		t.Run(tc.worker, func(t *testing.T) {
			var answer strings.Builder
			stream := &workerJSONOutput{worker: tc.worker, stream: true, activity: &workerActivity{}, answer: &answer}
			for _, chunk := range strings.SplitAfter(tc.activity+"\n", "\n") {
				_, _ = stream.Write([]byte(chunk))
			}
			view := stream.activity.snapshot()
			if view == nil || len(view.Steps) != 1 || view.Steps[0].State != "completed" || view.Steps[0].Output != "tests passed" || answer.Len() != 0 {
				t.Fatalf("unexpected live result: %+v", view)
			}
			_, _ = stream.Write([]byte(tc.answer + "\n" + `{"event":"future","type":"future","result":42}` + "\n"))
			if !stream.completed() || answer.String() != "answer" {
				t.Fatal(answer.String())
			}
		})
	}
}

func TestWorkerActivityCodexReport(t *testing.T) {
	var answer strings.Builder
	out := &workerJSONOutput{worker: "codex", resultDir: t.TempDir(), activity: &workerActivity{}, answer: &answer}
	_, _ = out.Write([]byte(`{"type":"item.started","item":{"id":"x","type":"command_execution","command":"pwd"}}
invalid progress
{"type":"item.completed","item":{"id":"x","type":"command_execution","status":"completed","exit_code":0,"aggregated_output":"path"}}
{"type":"item.completed","item":{"type":"agent_message","text":"private"}}
`))
	if out.completed() || answer.Len() != 0 {
		t.Fatal("accepted missing report")
	}
	if err := os.WriteFile(filepath.Join(out.resultDir, "report"), []byte("answer"), 0600); err != nil {
		t.Fatal(err)
	}
	if !out.completed() || answer.String() != "answer" || out.activity.snapshot().Steps[0].Output != "path" {
		t.Fatal(answer.String())
	}
}

func TestWorkerLargeActivity(t *testing.T) {
	var answer strings.Builder
	stream := &workerJSONOutput{worker: "claude_code", stream: true, activity: &workerActivity{}, answer: &answer}
	_, _ = stream.Write([]byte(`{"type":"assistant","message":"`))
	_, _ = stream.Write([]byte(strings.Repeat("x", workerAgentMaxOutputBytes)))
	_, _ = stream.Write([]byte(`"}
{"type":"result","subtype":"success","is_error":false,"result":"answer"}
`))
	if !stream.completed() || answer.String() != "answer" {
		t.Fatal("large tool update broke report")
	}
}
