package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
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
)

func TestRetainedOutputAuthorizedPagesSearchRestartAndFork(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	source := "BEGIN-SOURCE" + strings.Repeat("世界 alpha ", 12000) + "MIDDLE-NEEDLE" + strings.Repeat(" beta 🌸", 12000) + "END-SOURCE"
	result := ToolResult{ToolID: "saved-call", ToolName: "output_fixture", Status: toolResultStatusSuccess, Data: map[string]any{"text": source}}
	encoded, err := encodeModelToolResult(result)
	if err != nil || encoded.fullOutput == nil {
		t.Fatalf("missing source: %v", err)
	}
	want := encoded.fullOutput.Text
	sum := sha256.Sum256([]byte(want))
	var dispatches atomic.Int32
	tool := fltools.Define[map[string]any](fltools.Definition{Name: "output_fixture", Description: "Return retained output", ReadOnly: true, InputSchema: map[string]any{"type": "object", "properties": map[string]any{}, "additionalProperties": false}}, nil, nil, func(context.Context, fltools.Invocation[map[string]any]) (fltools.Result, error) {
		dispatches.Add(1)
		return floretToolResultFromFlower(nil, result)
	})
	gateway := florettest.NewScriptedGateway(flprovider.Identity{Provider: "test", Model: "output", StateCompatibilityKey: "output-test"}, flprovider.Capabilities{Reasoning: flprovider.ReasoningUnsupported},
		florettest.Step{Events: []flprovider.Event{{Type: flprovider.EventToolCalls, ToolCalls: []flprovider.ToolCall{{ID: "saved-call", Name: "output_fixture", Args: `{}`}}}, {Type: flprovider.EventDone, Reason: "tool_calls"}}},
		florettest.Step{Events: []flprovider.Event{{Type: flprovider.EventDelta, Text: "Done"}, {Type: flprovider.EventDone, Reason: "stop"}}})
	agent, err := flruntime.NewAgent(flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "output", Name: "Output"}, SystemPrompt: "Test retained output.", Context: flconfig.ContextPolicy{ContextWindowTokens: flconfig.DefaultContextWindowTokens}}, gateway, flruntime.WithAgentTools(tool), flruntime.WithAgentEffectAuthorization(floretAllowTestEffect))
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "output.sqlite")
	open := func() (*flruntime.Host, flruntime.ThreadService) {
		host, err := flruntime.Open(t.Context(), flruntime.Options{Storage: storage.SQLite(file)})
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
	defer func() { _ = host.Shutdown(context.Background()) }()
	svc.threadRuntime = service
	thread, err := service.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "output"})
	if err != nil {
		t.Fatal(err)
	}
	addSettings := func(id identity.ThreadID) {
		t.Helper()
		if err := svc.threadsDB.CreateThreadSettings(t.Context(), threadstore.ThreadSettings{ThreadID: id.String(), EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, PermissionType: string(FlowerPermissionReadonly)}); err != nil {
			t.Fatal(err)
		}
	}
	addSettings(thread.ThreadID)
	if _, err := service.Send(t.Context(), flruntime.SendInput{ThreadID: thread.ThreadID, RequestKey: "run", Input: flruntime.UserInput{Text: "Get the output"}}); err != nil {
		t.Fatal(err)
	}
	var view flruntime.ThreadView
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); {
		view, err = service.View(t.Context(), thread.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		if dispatches.Load() == 1 && view.Activity == flruntime.ThreadActivityIdle {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if dispatches.Load() != 1 || view.Activity != flruntime.ThreadActivityIdle {
		t.Fatalf("execution incomplete: %+v", view)
	}
	in := flruntime.LookupToolResultInput{ThreadID: thread.ThreadID, TurnID: view.Turns[0].TurnID, RunID: view.Turns[0].RunID, ToolCallID: "saved-call"}
	saved, found, err := service.(flruntime.ThreadToolResultReader).LookupToolResult(t.Context(), in)
	if err != nil || !found || saved.OutputRef == "" || !saved.PreviewOmitted || saved.OriginalBytes != len(want) {
		t.Fatalf("retention missing: %+v %v", saved, err)
	}
	request := FlowerToolPreviewRequest{ThreadID: in.ThreadID.String(), TurnID: in.TurnID.String(), RunID: in.RunID.String(), ToolCallID: in.ToolCallID, RetainedOutput: true}
	description := request
	description.RetainedOutput, description.DescribeOutput = false, true
	info, err := svc.ReadFlowerToolPreview(t.Context(), meta, description)
	if err != nil || !info.CanReadOutput || info.Output != nil || len(info.Rows) != 0 {
		t.Fatalf("metadata must confirm omission without returning content: %+v %v", info, err)
	}
	var got strings.Builder
	for {
		page, err := svc.ReadFlowerToolPreview(t.Context(), meta, request)
		if err != nil || page.Output == nil {
			t.Fatalf("page: %+v %v", page, err)
		}
		if len(page.Output.Text) > 8000 || page.Output.Offset != request.Offset || !page.Output.Complete {
			t.Fatal("invalid bounded page")
		}
		got.WriteString(page.Output.Text)
		if !page.Output.HasMore {
			break
		}
		request.Offset = page.Output.NextOffset
	}
	if got.String() != want {
		t.Fatal("saved full source differs")
	}
	value, err := svc.execThreadQueryTool(t.Context(), meta, "tool_output_search", map[string]any{"ref": saved.OutputRef, "literal": "MIDDLE-NEEDLE"})
	if err != nil {
		t.Fatal(err)
	}
	matches := value.(flruntime.ToolOutputSearchResult)
	if len(matches.Matches) != 1 {
		t.Fatalf("matches=%+v", matches)
	}
	offset := matches.Matches[0].Offset
	middle, err := svc.execThreadQueryTool(t.Context(), meta, "thread_read", map[string]any{"ref": saved.OutputRef, "offset": offset, "max_bytes": 64})
	raw, _ := json.Marshal(middle)
	if err != nil || !strings.Contains(string(raw), "MIDDLE-NEEDLE") {
		t.Fatalf("middle=%s %v", raw, err)
	}
	request.Offset = 0
	for _, mutate := range []func(){func() { meta.CanRead = false }, func() { meta.CanRead = true; meta.NamespacePublicID = "foreign" }} {
		mutate()
		if _, err := svc.ReadFlowerToolPreview(t.Context(), meta, request); !errors.Is(err, ErrFlowerToolPreviewNotFound) {
			t.Fatalf("UI authorization: %v", err)
		}
		if _, err := svc.execThreadQueryTool(t.Context(), meta, "thread_read", map[string]any{"ref": saved.OutputRef}); err == nil {
			t.Fatal("output ref granted access")
		}
	}
	meta = testSendTurnMeta()
	if err := host.Shutdown(t.Context()); err != nil {
		t.Fatal(err)
	}
	host, service = open()
	svc.threadRuntime = service
	page, err := svc.ReadFlowerToolPreview(t.Context(), meta, request)
	if err != nil || page.Output == nil || page.Output.SHA256 != hex.EncodeToString(sum[:]) {
		t.Fatalf("restart lost source: %+v %v", page, err)
	}
	fork, err := service.Fork(t.Context(), flruntime.ForkThreadInput{SourceThreadID: thread.ThreadID, RequestKey: "output-fork"})
	if err != nil {
		t.Fatal(err)
	}
	addSettings(fork.ThreadID)
	in.ThreadID = fork.ThreadID
	inherited, found, err := service.(flruntime.ThreadToolResultReader).LookupToolResult(t.Context(), in)
	if err != nil || !found {
		t.Fatalf("fork result: %v", err)
	}
	ref, err := fltools.ParseOutputReference(inherited.OutputRef)
	if err != nil || ref.ThreadID != fork.ThreadID {
		t.Fatal("fork reference retained source authority")
	}
	output, err := service.(flruntime.ThreadOutputService).ReadToolOutput(t.Context(), flruntime.ToolOutputReadInput{ThreadID: fork.ThreadID, Ref: inherited.OutputRef, Offset: offset, MaxBytes: 64})
	if err != nil || !strings.HasPrefix(output.Text, "MIDDLE-NEEDLE") {
		t.Fatalf("fork output: %+v %v", output, err)
	}
	if dispatches.Load() != 1 {
		t.Fatal("read replayed execution")
	}
}
