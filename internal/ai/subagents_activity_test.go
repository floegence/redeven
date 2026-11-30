package ai

import (
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/observation"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	aitools "github.com/floegence/redeven/internal/ai/tools"
)

func TestFloretSubagentCallActivityPreservesWaitTargets(t *testing.T) {
	t.Parallel()

	presentation := toolStartActivityPresentation("subagent_manage", map[string]any{
		"action": "wait",
		"ids":    []any{"thread-big-tech", "thread-models", "thread-policy"},
	})
	if presentation == nil || presentation.Renderer != fltools.ActivityRendererSubAgentOperation {
		t.Fatalf("presentation = %#v", presentation)
	}
	payload, ok := presentation.Payload.(fltools.SubAgentOperationActivityPayload)
	if !ok || payload.Action != fltools.SubAgentOperationWait || payload.Status != toolCallStatusRunning || payload.RequestedCount != 3 || len(payload.Targets) != 3 {
		t.Fatalf("payload = %#v", presentation.Payload)
	}
	got := []identity.ThreadID{payload.Targets[0].ThreadID, payload.Targets[1].ThreadID, payload.Targets[2].ThreadID}
	want := []identity.ThreadID{"thread-big-tech", "thread-models", "thread-policy"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("target order = %#v, want %#v", got, want)
	}
}

func TestFloretSubagentResultActivityPreservesEveryTargetAndOutcome(t *testing.T) {
	t.Parallel()

	presentation, err := floretActivityForToolResult(nil, ToolResult{
		ToolID: "tool-wait", ToolName: "subagent_manage", Status: toolResultStatusSuccess,
		Data: map[string]any{
			"action":        "wait",
			"ids":           []any{"thread-big-tech", "thread-models", "thread-policy"},
			"missing_count": 1,
			"timed_out":     true,
			"counts":        map[string]any{"completed": 2, "total": 2},
			"items": []any{
				map[string]any{"thread_id": "thread-models", "task_name": "AI Models and Products", "status": "completed"},
				map[string]any{"thread_id": "thread-big-tech", "task_name": "Big Tech AI News", "status": "completed"},
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if presentation == nil || presentation.Renderer != fltools.ActivityRendererSubAgentOperation {
		t.Fatalf("presentation = %#v", presentation)
	}
	payload, ok := presentation.Payload.(fltools.SubAgentOperationActivityPayload)
	if !ok || payload.Action != fltools.SubAgentOperationWait || payload.Status != toolResultStatusSuccess || payload.RequestedCount != 3 || payload.CompletedCount != 2 || payload.MissingCount != 1 || !payload.TimedOut || len(payload.Targets) != 3 {
		t.Fatalf("payload = %#v", presentation.Payload)
	}
	if payload.Targets[0].TaskName != "Big Tech AI News" || payload.Targets[1].TaskName != "AI Models and Products" || payload.Targets[2].ThreadID != "thread-policy" {
		t.Fatalf("ordered targets = %#v", payload.Targets)
	}
}

func TestFloretSubagentAwaitActivityKeepsSelectedChildren(t *testing.T) {
	args := map[string]any{"action": "await", "until": "all", "ids": []any{"thread-orca", "thread-t3"}}
	call := toolStartActivityPresentation("subagent_manage", args)
	if call == nil || call.Renderer != fltools.ActivityRendererSubAgentOperation {
		t.Fatalf("start=%+v", call)
	}
	if len(call.TargetRefs) != 0 {
		t.Fatalf("multi-target heading should carry only the count: %+v", call.TargetRefs)
	}
	single := toolStartActivityPresentation("subagent_manage", map[string]any{"action": "await", "ids": []any{"thread-t3"}})
	if single == nil || !reflect.DeepEqual(single.TargetRefs, []fltools.ActivityTargetRef{{Kind: "subagent", Label: "thread-t3", ResourceRef: "thread-t3"}}) {
		t.Fatalf("single wait heading lost its target: %+v", single)
	}
	started, ok := call.Payload.(fltools.SubAgentOperationActivityPayload)
	if !ok || started.Action != fltools.SubAgentOperationWait || started.RequestedCount != 2 || len(started.Targets) != 2 || started.Targets[1].ThreadID != "thread-t3" || started.TimedOut {
		t.Fatalf("start payload=%+v", started)
	}
	result, err := floretActivityForToolResult(nil, ToolResult{ToolID: "await-children", ToolName: "subagent_manage", Status: toolResultStatusSuccess, activityInput: args, Data: map[string]any{
		"action": "await", "ids": args["ids"], "requested_count": 2, "completed_count": 2,
		"items": []any{map[string]any{"thread_id": "thread-t3", "task_name": "T3", "status": "completed"}, map[string]any{"thread_id": "thread-orca", "task_name": "Orca", "status": "completed"}},
	}})
	if err != nil || result == nil {
		t.Fatalf("result=%+v %v", result, err)
	}
	finished, ok := result.Payload.(fltools.SubAgentOperationActivityPayload)
	if !ok || finished.Action != fltools.SubAgentOperationWait || len(finished.Targets) != 2 || finished.Targets[0].TaskName != "Orca" || finished.Targets[1].TaskName != "T3" || finished.TimedOut {
		t.Fatalf("result payload=%+v", finished)
	}
}

func TestFloretSubagentFailureActivityPreservesCallActionAndTargets(t *testing.T) {
	t.Parallel()

	presentation, err := floretActivityForToolResult(nil, ToolResult{
		ToolID: "tool-wait", ToolName: "subagent_manage", Status: toolResultStatusError,
		Error: &aitools.ToolError{Code: aitools.ErrorCodeUnknown, Message: "wait failed"},
		activityInput: map[string]any{
			"action": "wait",
			"ids":    []any{"thread-big-tech", "thread-models", "thread-policy"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	payload, ok := presentation.Payload.(fltools.SubAgentOperationActivityPayload)
	if !ok || payload.Action != fltools.SubAgentOperationWait || payload.Status != toolResultStatusError || payload.RequestedCount != 3 || len(payload.Targets) != 3 {
		t.Fatalf("payload = %#v", presentation.Payload)
	}
	if payload.Error == nil || payload.Error.Message != "wait failed" {
		t.Fatalf("error = %#v", payload.Error)
	}
}

func TestSelectSubagentSnapshotsPreservesRequestedOrder(t *testing.T) {
	t.Parallel()

	summaries := []flruntime.ThreadSummary{
		{ID: "thread-policy", ParentThreadID: "thread-parent", TaskName: "Policy"},
		{ID: "thread-big-tech", ParentThreadID: "thread-parent", TaskName: "Big Tech"},
		{ID: "thread-models", ParentThreadID: "thread-parent", TaskName: "Models"},
	}
	adapter, _ := newSubagentHandoffTestAdapter(t, summaries, nil)
	selected, err := adapter.selectedSnapshots(t.Context(), []string{"thread-big-tech", "thread-models", "thread-policy"})
	if err != nil || len(selected) != 3 {
		t.Fatalf("selected: %v, %v", selected, err)
	}
	got := []string{selected[0].ThreadID, selected[1].ThreadID, selected[2].ThreadID}
	want := []string{"thread-big-tech", "thread-models", "thread-policy"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("selected order = %#v, want %#v", got, want)
	}
}

func TestTypedThreadItemPreservesSubagentOperationAfterJSONReload(t *testing.T) {
	t.Parallel()

	presentation, err := floretActivityForToolResult(nil, ToolResult{
		ToolID: "tool-wait", ToolName: "subagent_manage", Status: toolResultStatusSuccess,
		Data: map[string]any{
			"action":          "wait",
			"ids":             []any{"thread-big-tech", "thread-models", "thread-policy"},
			"requested_count": 3,
			"completed_count": 3,
			"items": []any{
				map[string]any{"thread_id": "thread-policy", "task_name": "AI Policy and Business", "status": "completed"},
				map[string]any{"thread_id": "thread-big-tech", "task_name": "Big Tech AI News", "status": "completed"},
				map[string]any{"thread_id": "thread-models", "task_name": "AI Models and Products", "status": "completed"},
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	original := flruntime.ThreadItem{
		ID: "tool:wait", TurnID: "turn:wait", RunID: "run:wait", Ordinal: 1, Kind: flruntime.ThreadItemTool,
		CreatedAt: time.UnixMilli(1_700_000_000_000),
		Activity: &observation.ActivityItem{
			ItemID: "tool-wait", ToolID: "tool-wait", ToolName: "subagent_manage",
			Kind: observation.ActivityKindTool, Status: observation.ActivityStatusSuccess,
			Severity: observation.ActivitySeverityNormal, Presentation: presentation,
		},
	}
	persisted, err := json.Marshal(original)
	if err != nil {
		t.Fatal(err)
	}
	var reloaded flruntime.ThreadItem
	if err := json.Unmarshal(persisted, &reloaded); err != nil {
		t.Fatal(err)
	}
	messageJSON, ok, err := typedThreadItemMessage("thread-parent", reloaded)
	if err != nil || !ok {
		t.Fatalf("project reloaded item: ok=%v err=%v", ok, err)
	}
	var message struct {
		Blocks []struct {
			Items []struct {
				Presentation struct {
					Renderer string `json:"renderer"`
					Payload  struct {
						Action         string `json:"action"`
						RequestedCount int    `json:"requested_count"`
						Targets        []struct {
							ThreadID string `json:"thread_id"`
							TaskName string `json:"task_name"`
						} `json:"targets"`
					} `json:"payload"`
				} `json:"presentation"`
			} `json:"items"`
		} `json:"blocks"`
	}
	if err := json.Unmarshal(messageJSON, &message); err != nil {
		t.Fatal(err)
	}
	projected := message.Blocks[0].Items[0].Presentation
	if projected.Renderer != string(fltools.ActivityRendererSubAgentOperation) || projected.Payload.Action != "wait" || projected.Payload.RequestedCount != 3 {
		t.Fatalf("projected operation = %#v in %s", projected, messageJSON)
	}
	got := make([]string, 0, len(projected.Payload.Targets))
	for _, target := range projected.Payload.Targets {
		got = append(got, target.ThreadID+":"+target.TaskName)
	}
	want := []string{
		"thread-big-tech:Big Tech AI News",
		"thread-models:AI Models and Products",
		"thread-policy:AI Policy and Business",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("projected targets = %#v, want %#v", got, want)
	}
}
