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
	"github.com/floegence/floret/v7/threadquery"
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
		host, err := flruntime.Open(t.Context(), flruntime.Options{Storage: storage.ThreadSQLite(file)})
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
	matches := value.(outputMatches)
	if len(matches.Matches) != 1 {
		t.Fatalf("matches=%+v", matches)
	}
	offset := matches.Matches[0].Offset
	read := matches.Matches[0].Read
	middle, err := svc.execThreadQueryTool(t.Context(), meta, "content_read", map[string]any{"source": read.Source, "start_byte": read.StartByte, "end_byte": read.EndByte})
	raw, _ := json.Marshal(middle)
	if err != nil || !strings.Contains(string(raw), "MIDDLE-NEEDLE") {
		t.Fatalf("middle=%s %v", raw, err)
	}
	request.Offset = 0
	value, err = svc.execThreadQueryTool(t.Context(), meta, "thread_query", map[string]any{"object": "messages", "thread_id": thread.ThreadID.String()})
	if err != nil {
		t.Fatal(err)
	}
	var body threadquery.ContentRange
	for _, row := range value.(threadquery.Page).Records {
		if row.Role == "user" && row.Content != nil {
			for _, f := range *row.Content {
				if f.Field == "body" {
					body = f.Read
				}
			}
		}
	}
	if body.Source == "" {
		t.Fatal("missing user message read arguments")
	}
	args := func(r threadquery.ContentRange) map[string]any {
		return map[string]any{"source": r.Source, "start_byte": r.StartByte, "end_byte": r.EndByte}
	}
	model, err := modelToolResultPayload(ToolResult{ToolName: "thread_query", Status: "success", Data: value})
	if err != nil {
		t.Fatal(err)
	}
	wire, _ := json.Marshal(model)
	if strings.Contains(string(wire), `"ref":`) || !strings.Contains(string(wire), body.Source) {
		t.Fatal("query wire lost field source or leaked legacy ref")
	}
	for _, mutate := range []func(){func() { meta.CanRead = false }, func() { meta.CanRead = true; meta.NamespacePublicID = "foreign" }} {
		mutate()
		if _, err := svc.ReadFlowerToolPreview(t.Context(), meta, request); !errors.Is(err, ErrFlowerToolPreviewNotFound) {
			t.Fatalf("UI authorization: %v", err)
		}
		if _, err := svc.execThreadQueryTool(t.Context(), meta, "thread_read", map[string]any{"ref": saved.OutputRef}); err == nil {
			t.Fatal("output ref granted access")
		}
		for _, r := range []threadquery.ContentRange{body, read} {
			if _, err := svc.execThreadQueryTool(t.Context(), meta, "content_read", args(r)); err == nil {
				t.Fatal("saved source granted access")
			}
		}
	}
	meta = testSendTurnMeta()
	if err := host.Shutdown(t.Context()); err != nil {
		t.Fatal(err)
	}
	host, service = open()
	svc.threadRuntime = service
	for _, test := range []struct {
		r    threadquery.ContentRange
		text string
	}{{body, "Get the output"}, {read, want[read.StartByte:read.EndByte]}} {
		v, e := svc.execThreadQueryTool(t.Context(), meta, "content_read", args(test.r))
		if e != nil {
			t.Fatal(e)
		}
		if p := v.(threadquery.ContentPage); p.Text != test.text || p.NextRead != nil {
			t.Fatal("restart changed content")
		}
	}
	firstRune := int64(strings.Index(want, "世"))
	for _, interval := range [][2]int64{{firstRune + 1, firstRune + 1}, {firstRune, firstRune + 1}, {0, int64(len(want)) + 1}, {-1, 0}, {2, 1}} {
		if _, e := svc.execThreadQueryTool(t.Context(), meta, "content_read", args(threadquery.ContentRange{Source: read.Source, StartByte: interval[0], EndByte: interval[1]})); e == nil {
			t.Fatalf("accepted invalid interval %v", interval)
		}
	}
	for _, interval := range [][2]int64{{firstRune, firstRune}, {firstRune, firstRune + 3}, {0, int64(len(want))}} {
		r := threadquery.ContentRange{Source: read.Source, StartByte: interval[0], EndByte: interval[1]}
		for {
			v, e := svc.execThreadQueryTool(t.Context(), meta, "content_read", args(r))
			if e != nil {
				t.Fatal(e)
			}
			p := v.(threadquery.ContentPage)
			next := r.StartByte + int64(len(p.Text))
			if next > r.EndByte || len(p.Text) > 8000 || p.Text != want[r.StartByte:next] {
				t.Fatal("noncontiguous content page")
			}
			if next == r.EndByte {
				if p.NextRead != nil {
					t.Fatal("unexpected continuation")
				}
				break
			}
			if next == r.StartByte {
				t.Fatal("empty continuation")
			}
			r.StartByte = next
			if p.NextRead == nil || *p.NextRead != r {
				t.Fatal("incorrect continuation")
			}
		}
	}
	page, err := svc.ReadFlowerToolPreview(t.Context(), meta, request)
	if err != nil || page.Output == nil || page.Output.SHA256 != hex.EncodeToString(sum[:]) {
		t.Fatalf("restart lost source: %+v %v", page, err)
	}
	var answer string
	for _, item := range view.Items {
		if item.Kind == flruntime.ThreadItemAssistant && item.Text == "Done" {
			answer = item.ID
		}
	}
	if answer == "" {
		t.Fatal("missing selected assistant answer")
	}
	fork, err := service.Fork(t.Context(), flruntime.ForkThreadInput{SourceThreadID: thread.ThreadID, SourceItemID: answer, RequestKey: "output-fork"})
	if err != nil {
		t.Fatal(err)
	}
	addSettings(fork.ThreadID)
	if err := host.Shutdown(t.Context()); err != nil {
		t.Fatal(err)
	}
	host, service = open()
	svc.threadRuntime = service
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
