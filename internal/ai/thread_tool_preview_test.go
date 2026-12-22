package ai

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/florettest"
	"github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
)

type previewTestRuntime struct {
	flruntime.ThreadService
	result flruntime.ThreadToolResult
	lookup flruntime.LookupToolResultInput
	calls  int
	found  bool
}

func (r *previewTestRuntime) LookupToolResult(_ context.Context, input flruntime.LookupToolResultInput) (flruntime.ThreadToolResult, bool, error) {
	r.lookup = input
	r.calls++
	return r.result, r.found, nil
}

func TestReadFlowerToolPreviewUsesHistoricalCanonicalResultAndCurrentAuthorization(t *testing.T) {
	svc := newTestService(t, &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{ID: "openai", Name: "OpenAI", Type: "openai", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}}}}})
	meta := testSendTurnMeta()
	meta.NamespacePublicID = "preview-namespace"
	thread, err := svc.CreateThread(t.Context(), meta, "Saved query", "", "", svc.agentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	runtime := &previewTestRuntime{found: true, result: flruntime.ThreadToolResult{ToolName: "thread_query", Arguments: `{"object":"messages","filter":{"text":{"contains":"release"}}}`, Status: "success", Content: `{"status":"success","data":{"records":[{"ref":"opaque","thread_id":"other-thread","title":"Release plan","snippet":"Ready to ship"}],"total":1}}`}}
	svc.threadRuntime = runtime
	request := FlowerToolPreviewRequest{ThreadID: thread.ThreadID, TurnID: "historical-turn", RunID: "historical-run", ToolCallID: "historical-call"}
	preview, err := svc.ReadFlowerToolPreview(t.Context(), meta, request)
	if err != nil || len(preview.Rows) != 1 || preview.Rows[0].Content != "Ready to ship" || preview.Total == nil || *preview.Total != 1 {
		t.Fatalf("preview=%+v err=%v", preview, err)
	}
	if runtime.lookup.ThreadID.String() != thread.ThreadID || runtime.lookup.TurnID.String() != request.TurnID || runtime.lookup.RunID.String() != request.RunID || runtime.lookup.ToolCallID != request.ToolCallID {
		t.Fatalf("incorrect identity: %+v", runtime.lookup)
	}
	raw, _ := json.Marshal(preview)
	for _, private := range []string{"opaque", "other-thread", "historical-call"} {
		if strings.Contains(string(raw), private) {
			t.Fatalf("private identity leaked: %s", raw)
		}
	}
	for _, mutate := range []func(){func() { meta.CanRead = false }, func() { meta.CanRead = true; meta.NamespacePublicID = "other" }, func() { meta.NamespacePublicID = "preview-namespace"; meta.EndpointID = "other" }} {
		mutate()
		calls := runtime.calls
		if _, err := svc.ReadFlowerToolPreview(t.Context(), meta, request); !errors.Is(err, ErrFlowerToolPreviewNotFound) {
			t.Fatalf("unauthorized err=%v", err)
		}
		if runtime.calls != calls {
			t.Fatal("unauthorized request reached canonical read")
		}
	}
}

type terminalPreviewTestRuntime struct {
	*previewTestRuntime
	flruntime.ThreadHostWorkService
	work flruntime.HostWork
}

func (r *terminalPreviewTestRuntime) ListHostWork(context.Context, identity.ThreadID) ([]flruntime.HostWork, error) {
	return []flruntime.HostWork{r.work}, nil
}

func TestTerminalPreviewDescribesSettledOutputWithoutReadingPages(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Saved output", "", "", svc.agentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	request := FlowerToolPreviewRequest{ThreadID: thread.ThreadID, TurnID: "turn", RunID: "run", ToolCallID: "call", DescribeOutput: true}
	ref := fltools.OutputReference{ThreadID: identity.ThreadID(thread.ThreadID), ID: "work", Kind: "host_work"}
	content, _ := json.Marshal(map[string]any{"data": map[string]any{"output_ref": ref.String(), "retention": flruntime.ToolOutputRetention{RetainedBytes: 10}}})
	reader := &terminalPreviewTestRuntime{previewTestRuntime: &previewTestRuntime{found: true, result: flruntime.ThreadToolResult{ToolName: "command_run", Content: string(content)}}, work: flruntime.HostWork{WorkID: "work", TurnID: "turn", RunID: "run", ToolCallID: "call"}}
	svc.threadRuntime = reader
	for i, size := range []int64{0, 10, 16000} {
		reader.result.ToolName = []string{"terminal.exec", "terminal_exec", "command_run"}[i]
		reader.work.Result, _ = json.Marshal(commandProcessSnapshot{ProcessID: "work", TurnID: "turn", RunID: "run", ToolID: "call", Retention: &flruntime.ToolOutputRetention{RetainedBytes: size, Reason: "output_limit"}})
		info, err := svc.ReadFlowerToolPreview(t.Context(), meta, request)
		if err != nil || info.TerminalRetainedBytes == nil || *info.TerminalRetainedBytes != size || info.Output != nil || len(info.Rows) != 0 || info.OutputUnavailable != "output_limit" {
			t.Fatalf("metadata: %+v %v", info, err)
		}
	}
	reader.work.ToolCallID = "other"
	if _, err := svc.ReadFlowerToolPreview(t.Context(), meta, request); !errors.Is(err, ErrFlowerToolPreviewNotFound) {
		t.Fatalf("mismatched identity: %v", err)
	}
}

func TestContentReadKeepsPrivateSourcesOutOfActivity(t *testing.T) {
	for _, tc := range []struct{ source, operation string }{
		{(fltools.OutputReference{ThreadID: "thread", ID: "process", Kind: "host_work"}).String(), "read_command_output"},
		{(fltools.OutputReference{ThreadID: "thread", ID: "result", Kind: "artifact"}).String(), "read_tool_output"},
		{"field:v1:private", "read_conversation"},
	} {
		args := map[string]any{"source": tc.source, "start_byte": 1, "end_byte": 9, "description": "Inspect " + tc.source}
		call := floretActivityForToolCall("content_read", args)
		result, err := floretActivityForToolResult(nil, ToolResult{ToolName: "content_read", Status: "success", activityInput: args, Data: map[string]any{"text": "PRIVATE", "description": "untrusted"}})
		if err != nil {
			t.Fatal(err)
		}
		for _, activity := range []*fltools.ActivityPresentation{call, result} {
			raw, err := json.Marshal(activity)
			if err != nil || activity.Label != "" || activity.Payload.(fltools.StructuredActivityPayload).Operation != tc.operation || strings.Contains(string(raw), tc.source) || strings.Contains(string(raw), "PRIVATE") {
				t.Fatalf("unexpected saved read Activity: %s %v", raw, err)
			}
		}
	}
}

func TestContentReadPreviewKeepsTheSavedPageWithoutFollowingForeignSources(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Saved page", "", "", svc.agentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	ref := fltools.OutputReference{ThreadID: "other-thread", Kind: "host_work", ID: "private-process"}
	args, _ := json.Marshal(map[string]any{"source": ref.String(), "start_byte": 0, "end_byte": 8000})
	text := strings.Repeat("界", 2400)
	content, _ := json.Marshal(map[string]any{"status": "success", "data": map[string]any{"text": text}})
	reader := &terminalPreviewTestRuntime{previewTestRuntime: &previewTestRuntime{found: true, result: flruntime.ThreadToolResult{
		ToolName: "content_read", Status: "success", Arguments: string(args), Content: string(content),
	}}, work: flruntime.HostWork{WorkID: ref.ID, ToolName: "command_run", StreamingOutput: true}}
	svc.threadRuntime = reader
	preview, err := svc.ReadFlowerToolPreview(t.Context(), meta, FlowerToolPreviewRequest{ThreadID: thread.ThreadID, TurnID: "turn", RunID: "run", ToolCallID: "read"})
	if err != nil || reader.calls != 1 || len(preview.Inputs) != 0 || len(preview.Rows) != 1 || preview.Rows[0].Content != text || preview.HasMore || preview.Rows[0].Truncated {
		t.Fatalf("unexpected saved preview: calls=%d inputs=%v rows=%d more=%t err=%v", reader.calls, preview.Inputs, len(preview.Rows), preview.HasMore, err)
	}
}

func TestThreadToolPreviewPreservesReadableChunksAndPagination(t *testing.T) {
	result := flruntime.ThreadToolResult{ToolName: "thread_read", Status: "success", Content: `{"status":"success","data":{"record":{"ref":"hidden","title":"Plan"},"chunks":[{"field":"body","offset":0,"text":"  Hello\n"},{"field":"body","offset":8,"text":"世界  "},{"field":"body","offset":40,"text":"another fragment"},{"field":"context","text":"PRIVATE_CONTEXT"},{"field":"references","text":"PRIVATE_REFERENCE"}],"next_cursor":"opaque-cursor"}}`}
	preview, err := threadToolPreview(result)
	if err != nil || len(preview.Rows) != 2 || preview.Rows[0].Content != "  Hello\n世界  " || preview.Rows[1].Content != "another fragment" || !preview.HasMore {
		t.Fatalf("preview=%+v err=%v", preview, err)
	}
	raw, _ := json.Marshal(preview)
	if strings.Contains(string(raw), "PRIVATE") || strings.Contains(string(raw), "opaque-cursor") {
		t.Fatalf("leaked: %s", raw)
	}
}

func TestThreadToolPreviewEmptyAndAggregateResults(t *testing.T) {
	for _, name := range []string{"thread_query", "threads.aggregate"} {
		result := flruntime.ThreadToolResult{ToolName: name, Status: "success", Arguments: `{"object":"threads"}`, Content: `{"status":"success","data":{"records":[],"groups":[],"total":0}}`}
		preview, err := threadToolPreview(result)
		if err != nil || preview.Total == nil || *preview.Total != 0 || preview.Rows == nil || len(preview.Rows) != 0 {
			t.Fatalf("preview=%+v err=%v", preview, err)
		}
	}
	result := flruntime.ThreadToolResult{ToolName: "threads.aggregate", Status: "success", Arguments: `{"object":"messages","group_by":"role"}`, Content: `{"status":"success","data":{"groups":[{"key":"assistant","count":27}],"total":27}}`}
	preview, err := threadToolPreview(result)
	if err != nil || preview.Rows[0].Title != "assistant" || preview.Rows[0].Content != "27" || *preview.Total != 27 {
		t.Fatalf("preview=%+v err=%v", preview, err)
	}
	for _, invalid := range []flruntime.ThreadToolResult{{ToolName: "command_run", Status: "success", Content: `{"status":"success","data":{}}`}, {ToolName: "thread_read", Status: "error", Content: `{"status":"error"}`}, {ToolName: "thread_query", Status: "success", Content: `broken`}} {
		if _, err := threadToolPreview(invalid); err == nil {
			t.Fatal("accepted invalid result")
		}
	}
}

func TestReadFlowerToolPreviewAfterRestartDoesNotDispatchOrChangeCanonicalView(t *testing.T) {
	svc := newTestService(t, &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{ID: "openai", Type: "openai", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}}}}})
	meta := testSendTurnMeta()
	meta.NamespacePublicID = "preview-restart"
	var dispatches atomic.Int32
	definition, err := floretToolDefinitionForSnapshot(builtInThreadQueryToolDefinitions()[0], buildPermissionSnapshot(FlowerPermissionFullAccess, builtInThreadQueryToolDefinitions(), nil))
	if err != nil {
		t.Fatal(err)
	}
	definition.Activity = func(inv fltools.Invocation[any]) (*fltools.ActivityPresentation, error) {
		return floretActivityForToolCall("thread_query", inv.Args.(map[string]any)), nil
	}
	tool := fltools.Define[map[string]any](definition, nil, nil, func(_ context.Context, inv fltools.Invocation[map[string]any]) (fltools.Result, error) {
		dispatches.Add(1)
		data := map[string]any{"records": []map[string]any{{"title": "Saved release", "snippet": "Historical result"}}, "total": 1}
		activity, err := floretActivityForToolResult(nil, ToolResult{ToolName: "thread_query", Status: "success", activityInput: inv.Args, Data: data})
		if err != nil {
			return fltools.Result{}, err
		}
		content, err := json.Marshal(map[string]any{"status": "success", "data": data})
		return fltools.Result{Text: string(content), Activity: activity}, err
	})
	gateway := florettest.NewScriptedGateway(flprovider.Identity{Provider: "test", Model: "preview", StateCompatibilityKey: "test:preview:v1"}, flprovider.Capabilities{Reasoning: flprovider.ReasoningUnsupported},
		florettest.Step{Events: []flprovider.Event{{Type: flprovider.EventToolCalls, ToolCalls: []flprovider.ToolCall{{ID: "saved-call", Name: "thread_query", Args: `{"object":"messages","description":"Find release discussions"}`}}}, {Type: flprovider.EventDone, Reason: "tool_calls"}}},
		florettest.Step{Events: []flprovider.Event{{Type: flprovider.EventDelta, Text: "Done"}, {Type: flprovider.EventDone, Reason: "stop"}}})
	agent, err := flruntime.NewAgent(flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "preview", Name: "Preview"}, SystemPrompt: "Test saved previews.", Context: flconfig.ContextPolicy{ContextWindowTokens: flconfig.DefaultContextWindowTokens}}, gateway, flruntime.WithAgentTools(tool), flruntime.WithAgentEffectAuthorization(floretAllowTestEffect))
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "saved.sqlite")
	open := func() (*flruntime.Host, flruntime.ThreadService) {
		host, err := flruntime.Open(t.Context(), flruntime.Options{Storage: storage.SQLite(path)})
		if err != nil {
			t.Fatal(err)
		}
		service, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) { return agent, nil }))
		if err != nil {
			t.Fatal(err)
		}
		return host, service
	}
	host, service := open()
	created, err := service.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "create-preview"})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.threadsDB.CreateThreadSettings(t.Context(), threadstore.ThreadSettings{ThreadID: created.ThreadID.String(), EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, PermissionType: string(FlowerPermissionReadonly)}); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Send(t.Context(), flruntime.SendInput{ThreadID: created.ThreadID, RequestKey: "send-preview", Input: flruntime.UserInput{Text: "Search"}}); err != nil {
		t.Fatal(err)
	}
	var view flruntime.ThreadView
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		view, err = service.View(t.Context(), created.ThreadID)
		if err == nil && view.Activity == flruntime.ThreadActivityIdle && dispatches.Load() == 1 {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if dispatches.Load() != 1 || view.Activity != flruntime.ThreadActivityIdle {
		raw, _ := json.Marshal(view)
		t.Fatalf("tool did not settle: %s dispatches=%d", raw, dispatches.Load())
	}
	if err := host.Shutdown(t.Context()); err != nil {
		t.Fatal(err)
	}
	host, service = open()
	defer func() { _ = host.Shutdown(context.Background()) }()
	svc.threadRuntime = service
	before, err := service.View(t.Context(), created.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	ordinary, _ := json.Marshal(before)
	if strings.Contains(string(ordinary), "Historical result") {
		t.Fatal("fixture unexpectedly stored the private result in ordinary Activity")
	}
	public, _ := json.Marshal(publicFloretThreadView(before))
	if !strings.Contains(string(public), "Find release discussions") {
		t.Fatal("canonical restart lost invocation intent")
	}
	request := FlowerToolPreviewRequest{ThreadID: created.ThreadID.String(), TurnID: before.Turns[0].TurnID.String(), RunID: before.Turns[0].RunID.String(), ToolCallID: "saved-call"}
	for range 2 {
		preview, err := svc.ReadFlowerToolPreview(t.Context(), meta, request)
		if err != nil || len(preview.Rows) != 1 || preview.Rows[0].Content != "Historical result" {
			t.Fatalf("preview=%+v err=%v", preview, err)
		}
	}
	after, err := service.View(t.Context(), created.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	a, _ := json.Marshal(before)
	b, _ := json.Marshal(after)
	if string(a) != string(b) || dispatches.Load() != 1 {
		t.Fatal("preview mutated canonical state or reran the tool")
	}
	request.RunID = "wrong-run"
	if _, err := svc.ReadFlowerToolPreview(t.Context(), meta, request); !errors.Is(err, ErrFlowerToolPreviewNotFound) {
		t.Fatalf("wrong identity err=%v", err)
	}
}

func TestThreadToolPreviewReadsToolContentWithoutDumpingEnvelopes(t *testing.T) {
	for _, field := range []string{"arguments", "result"} {
		content := `{"command":"printf ready","description":"Inspect setup","internal":"PRIVATE"}`
		if field == "result" {
			content = `{"status":"success","data":{"output":"ready","process_id":"PRIVATE"},"metadata":"PRIVATE"}`
		}
		rows := threadToolContentRows("command_run", field, content)
		if len(rows) == 0 {
			t.Fatalf("missing %s preview", field)
		}
		raw, _ := json.Marshal(rows)
		if strings.Contains(string(raw), "PRIVATE") {
			t.Fatalf("raw metadata leaked: %s", raw)
		}
	}
}

func TestThreadToolPreviewBoundsAndEffectiveQueryParameters(t *testing.T) {
	records := make([]map[string]any, 30)
	for i := range records {
		records[i] = map[string]any{"title": strings.Repeat("界", 300), "snippet": strings.Repeat("界", 4000), "role": "assistant"}
	}
	content, _ := json.Marshal(map[string]any{"status": "success", "data": map[string]any{"records": records, "total": 30}})
	result := flruntime.ThreadToolResult{ToolName: "thread_query", Status: "success", Arguments: `{"object":"messages","filter":{"text":{"contains":"release"}},"sort":{"descending":false}}`, Content: string(content)}
	preview, err := threadToolPreview(result)
	if err != nil || len(preview.Rows) > 10 || !preview.HasMore || !preview.Rows[0].Truncated {
		t.Fatalf("unbounded preview: rows=%d more=%v err=%v", len(preview.Rows), preview.HasMore, err)
	}
	for _, row := range preview.Rows {
		if len([]rune(row.Content)) > 1200 || len([]rune(row.Title)) > 160 {
			t.Fatal("unbounded row")
		}
	}
	values := map[string]string{}
	for _, row := range preview.Inputs {
		values[row.Title] = row.Content
	}
	if values["limit"] != "50" || values["sort"] != "time ↑" {
		t.Fatalf("missing effective parameters: %v", values)
	}
	result.Arguments = `{"object":"threads"}`
	preview, err = threadToolPreview(result)
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range preview.Inputs {
		if row.Title == "sort" {
			t.Fatal("invented ordering for an ambiguous historical call")
		}
	}
	result.Arguments = `{}`
	preview, err = threadToolPreview(result)
	if err != nil {
		t.Fatal(err)
	}
	values = map[string]string{}
	for _, row := range preview.Inputs {
		values[row.Title] = row.Content
	}
	if values["sort"] != "updated ↓" || values["object"] != "threads" {
		t.Fatalf("wrong browsing defaults: %v", values)
	}

}

func TestThreadReadPreviewBoundsUTF8Chunks(t *testing.T) {
	chunks := []map[string]any{{"field": "body", "offset": 0, "text": strings.Repeat("界", 4000)}, {"field": "body", "offset": 12000, "text": strings.Repeat("界", 4000)}}
	content, _ := json.Marshal(map[string]any{"status": "success", "data": map[string]any{"record": map[string]any{"object": "messages", "role": "assistant", "title": "Release"}, "chunks": chunks}})
	preview, err := threadToolPreview(flruntime.ThreadToolResult{ToolName: "thread_read", Status: "success", Content: string(content)})
	if err != nil || len(preview.Rows) != 1 || len([]rune(preview.Rows[0].Content)) > 1200 || !preview.Rows[0].Truncated || !preview.HasMore {
		t.Fatalf("unbounded read: rows=%d more=%v err=%v", len(preview.Rows), preview.HasMore, err)
	}
}

func TestSharedTerminalPreviewPreservesHistoricalIdentity(t *testing.T) {
	svc := newTestService(t, &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{ID: "openai", Name: "OpenAI", Type: "openai", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}}}}})
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Saved terminal", "", "", svc.agentHomeDir)
	if err != nil {
		t.Fatal(err)
	}
	reader := &previewTestRuntime{found: true}
	svc.threadRuntime = reader
	req := FlowerToolPreviewRequest{ThreadID: thread.ThreadID, TurnID: "turn", RunID: "run", ToolCallID: "call"}
	for _, name := range []string{"terminal_create_session", "terminal_observe", "terminal_input", "floeterm_create_session", "floeterm_observe_screen", "floeterm_send_input"} {
		reader.result = flruntime.ThreadToolResult{ToolName: name, Status: "success", Arguments: `{"text":"pwd","observation_ref":"hidden"}`, Content: `{"status":"success","data":{"terminal_ref":"original","screen":["ready"]}}`}
		got, err := svc.ReadFlowerToolPreview(t.Context(), meta, req)
		if err != nil || got.ToolName != name || got.TerminalRef != "original" {
			t.Fatalf("%s: %+v %v", name, got, err)
		}
		if (name == "terminal_observe" || name == "floeterm_observe_screen") && (len(got.Rows) != 1 || got.Rows[0].Content != reader.result.Content) {
			t.Fatal("missing original frame")
		}
		if (name == "terminal_input" || name == "floeterm_send_input") && (len(got.Inputs) != 1 || got.Inputs[0].Content != `{"text":"pwd"}`) {
			t.Fatal("input projection changed")
		}
	}
}
