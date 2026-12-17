package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/observation"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	flstorage "github.com/floegence/floret/v7/storage"
	fltools "github.com/floegence/floret/v7/tools"
)

func TestCompactionResponsesNativeWire(t *testing.T) {
	bodies := make(chan frozenWireFields, 8)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var q frozenWireFields
		if err := json.NewDecoder(r.Body).Decode(&q); err != nil {
			t.Error(err)
			return
		}
		bodies <- q
		output := `[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"checkpoint"}]}]`
		if !bytes.Contains(q["input"], []byte("task-summary")) {
			output = `[{"type":"web_search_call","id":"search1","status":"completed","opaque_results":"search-receipt-123","action":{"type":"search","query":"fixture"}},{"type":"function_call","id":"item1","call_id":"call1","name":"inspect","arguments":"{}","status":"completed"}]`
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, "data: {\"type\":\"response.completed\",\"response\":{\"id\":\"resp1\",\"status\":\"completed\",\"output\":%s}}\n\n", output)
	}))
	defer srv.Close()
	base, err := newProviderAdapter("openai", srv.URL, "fixture", nil)
	if err != nil {
		t.Fatal(err)
	}
	p := base.(*openAIProvider)
	p.transportIdentity.Account = "synthetic-account"
	p.responsesContinuation = true
	msg := func(role, content string) Message {
		return Message{Role: role, Content: []ContentPart{{Type: "text", Text: content}}}
	}
	q := ModelGatewayRequest{
		Model: "bps/gpt-6.3-astra", Protocol: "openai-responses",
		WebSearchMode: providerWebSearchModeOpenAIResponsesBuiltin,
		Messages:      []Message{msg("system", "fixture-system"), msg("user", "fixture-user")},
		Tools:         []ToolDef{{Name: "inspect", Description: "observe", InputSchema: []byte(`{"type":"object","properties":{}}`)}},
		ReusePolicy: &flprovider.RequestReusePolicy{
			ProviderStateAllowed: true, PromptCacheEnabled: true, PromptCacheNamespace: "design",
		},
	}
	first, err := base.StreamTurn(t.Context(), q, nil)
	if err != nil || first.ProviderState == nil {
		t.Fatal("first", err)
	}
	<-bodies
	q.PreviousState = first.ProviderState
	q.Messages = append(q.Messages, Message{Role: "assistant", Content: []ContentPart{{Type: "tool_call", ToolCallID: "call1", ToolName: "inspect", ArgsJSON: "{}"}}}, Message{Role: "tool", Content: []ContentPart{{Type: "tool_result", ToolCallID: "call1", Text: "fixture-result"}}})
	prepare := func(r ModelGatewayRequest) *preparedModelWire {
		u, e := p.prepareTurn(t.Context(), r)
		if e != nil {
			t.Fatal(e)
		}
		t.Cleanup(func() { u.Close() })
		return u.(*preparedModelWire)
	}
	fields := func(w *preparedModelWire) frozenWireFields {
		f, e := readFrozenWireFields(w.payload)
		if e != nil {
			t.Fatal(e)
		}
		return f
	}
	items := func(f frozenWireFields) []json.RawMessage {
		var x []json.RawMessage
		if e := json.Unmarshal(f["input"], &x); e != nil {
			t.Fatal(e)
		}
		return x
	}
	w := prepare(q)
	original := fields(w)
	ref := items(original)
	if w.InputMeasurementPrefix().Fingerprint == "" {
		t.Fatal("missing test account binding")
	}
	if len(ref) != 4 || !bytes.Contains(original["input"], []byte("search-receipt-123")) {
		t.Fatalf("base shape %d", len(ref))
	}
	q.Messages = append(q.Messages, msg("user", "task-summary"))
	q.Budgets.MaxOutputToken = 20000
	q.Compaction = true
	for _, official := range []bool{false, true} {
		if !official {
			local := q
			local.WebSearchMode = providerWebSearchModeDisabled
			wire := fields(prepare(local))
			if wire["tool_choice"] != nil || bytes.Contains(wire["tools"], []byte("web_search")) || !bytes.Contains(wire["input"], []byte("search-receipt-123")) {
				t.Fatal("disabled search changed native receipts or exposed a hosted tool")
			}
		}
		p.officialOpenAI = official
		proto := prepare(q)
		if _, ok := proto.MeasurementSuffix(w.InputMeasurementPrefix()); ok {
			t.Fatal("tool policy change reused measurement")
		}
		result, err := proto.StreamTurn(t.Context(), nil)
		if err != nil || result.ProviderState != nil {
			t.Fatalf("summary state or error: %+v %v", result.ProviderState, err)
		}
		received := <-bodies
		arr := items(received)
		if len(arr) != len(ref)+1 || !bytes.Contains(arr[len(ref)], []byte("task-summary")) || !bytes.Contains(arr[len(ref)], []byte(`"role":"developer"`)) || received["previous_response_id"] != nil || !bytes.Equal(received["instructions"], original["instructions"]) {
			t.Fatal("wrong input shape")
		}
		for j := range ref {
			if !bytes.Equal(arr[j], ref[j]) {
				t.Fatal("prefix changed", j)
			}
		}
		if string(received["tool_choice"]) != "\"none\"" {
			t.Fatalf("tool execution allowed: %s", received["tool_choice"])
		}
		if !bytes.Equal(received["tools"], original["tools"]) || !bytes.Equal(received["include"], original["include"]) || !bytes.Contains(received["tools"], []byte("web_search")) {
			t.Fatal("summary changed tool declarations or native search settings")
		}
		t.Logf("HTTP verified official=%v, matching native prefix items=%d", official, len(ref))
	}
	// A later batch validates its preceding input but sends only the previous
	// candidate plus the new exchange and its native search receipt.
	next := q
	next.CompactionConsumed = q.Messages[1:2]
	next.Messages = append([]Message{q.Messages[0], msg("user", "prior-checkpoint")}, q.Messages[2:]...)
	wire := fields(prepare(next))
	if bytes.Contains(wire["input"], []byte("fixture-user")) || !bytes.Contains(wire["input"], []byte("prior-checkpoint")) || !bytes.Contains(wire["input"], []byte("search-receipt-123")) {
		t.Fatal("later batch replayed history or lost receipt")
	}
	short := q
	short.Messages = []Message{q.Messages[0], q.Messages[1], q.Messages[len(q.Messages)-1]}
	sent := fields(prepare(short))
	if len(items(sent)) != 2 || bytes.Contains(sent["input"], []byte("search-receipt-123")) {
		t.Fatal("receipt after cut leaked into summary")
	}
}

func TestCompactionAdapterPreservesToolsDisablesExecutionAndFreezesReplay(t *testing.T) {
	for _, official := range []bool{false, true} {
		base, err := newProviderAdapter("openai", "https://example.invalid/v1", "fixture", nil)
		if err != nil {
			t.Fatal(err)
		}
		base.(*openAIProvider).officialOpenAI = official
		adapter := newFloretProviderAdapter(base, "openai", "gpt-6.2-sol", ProviderControls{}, TurnBudgets{}, providerWebSearchModeOpenAIResponsesBuiltin)
		req := flprovider.Request{
			RunID: "compact", PromptScopeID: "scope", MaxOutputTokens: 2000,
			Messages: []flprovider.Message{
				{Role: flprovider.RoleUser, Text: "history"},
				{Role: flprovider.RoleUser, Text: "summarize"},
			},
			ReusePolicy: &flprovider.RequestReusePolicy{ProviderStateAllowed: true},
			HostedTools: []flprovider.HostedToolDefinition{{Type: "web_search", Name: "web_search"}},
			Tools:       []fltools.ToolDefinition{{Name: "inspect", InputSchema: map[string]any{"type": "object", "properties": map[string]any{}}}},
		}
		prepared, err := adapter.PrepareCompaction(t.Context(), req, nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		fields, err := readFrozenWireFields(prepared.(*preparedFloretModelRequest).transport.(*preparedModelWire).payload)
		if err != nil {
			t.Fatal(err)
		}
		if !req.ReusePolicy.ProviderStateAllowed || len(req.HostedTools) != 1 || !bytes.Contains(fields["tools"], []byte("web_search")) || string(fields["tool_choice"]) != "\"none\"" {
			t.Fatal("tool permissions or immutable request changed")
		}
		if err := prepared.Close(); err != nil {
			t.Fatal(err)
		}
		req.AttemptEpoch = 2
		req.AttemptID = "retry"
		replay, err := prepared.(*preparedFloretModelRequest).PrepareRetry(t.Context(), req)
		if err != nil {
			t.Fatal(err)
		}
		if replay.RenderedPayloadFingerprint() != prepared.RenderedPayloadFingerprint() {
			t.Fatal("frozen retry changed model input")
		}
		replay.Close()
		req.ReusePolicy.PreferContinuation = true
		if _, err := adapter.PrepareCompaction(t.Context(), req, nil, nil); err == nil {
			t.Fatal("continued previous response")
		}
	}
}

func TestCompactionCannotChangeToolDecisionOrContinuation(t *testing.T) {
	decisions := 0
	adapter := &floretProviderAdapter{onToolDecision: func([]flprovider.Message) { decisions++ }}
	req := flprovider.Request{Tools: []fltools.ToolDefinition{{Name: "inspect"}}}
	stream := adapter.streamPreparedTurn(t.Context(), req, true, func(context.Context, func(StreamEvent)) (ModelGatewayResult, error) {
		return ModelGatewayResult{
			ResponseID: "not-a-continuation", FinishReason: "tool_calls",
			ToolCalls: []ToolCall{{ID: "call", Name: "inspect", Args: map[string]any{}}},
		}, nil
	})
	observed := false
	for ev := range stream {
		if ev.Type == flprovider.EventToolCalls {
			observed = true
		}
		if ev.Type == flprovider.EventError || ev.ResponseID != "" || ev.ResponseState != nil {
			t.Fatalf("writer leaked state or hid the unexpected tool request: %+v", ev)
		}
	}
	if !observed || decisions != 0 {
		t.Fatalf("writer tool event=%v business decisions=%d", observed, decisions)
	}
}

func TestCompactionDiagnosticExcludesTranscript(t *testing.T) {
	facts := summaryDiagnostic(flruntime.Event{
		CompactionDebug: &observation.CompactionDebugEvent{OperationID: "run", SummaryPhase: "stream_finished", SummaryBatch: 2, SummaryAttempt: 3},
		Metadata:        map[string]any{"summary_first_text_ms": int64(45), "summary_cache_read_tokens": int64(0), "summary_cache_read_reported": true, "summary_content": "private", "prompt": "private", "history": "private"},
	})
	raw, err := json.Marshal(facts)
	if err != nil || bytes.Contains(raw, []byte("private")) || facts["batch"] != 2 || facts["attempt"] != 3 || facts["summary_first_text_ms"] != int64(45) || facts["summary_cache_read_tokens"] != int64(0) || facts["summary_cache_read_reported"] != true {
		t.Fatal("invalid summary diagnostic projection")
	}
}

func TestHostedCompactionThroughFlowerRuntime(t *testing.T) {
	for _, scenario := range []string{"complete", "interrupted_summary", "rejected", "hosted_call", "hosted_progress"} {
		t.Run(scenario, func(t *testing.T) { runHostedCompaction(t, scenario) })
	}
}

func runHostedCompaction(t *testing.T, scenario string) {
	interrupt := scenario == "interrupted_summary"
	var sent atomic.Int32
	bodies := make(chan frozenWireFields, 8)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/responses/input_tokens") {
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"object":"response.input_tokens","input_tokens":2500}`)
			return
		}
		var wire frozenWireFields
		if err := json.NewDecoder(r.Body).Decode(&wire); err != nil {
			t.Error(err)
			return
		}
		index := sent.Add(1)
		if index > int32(cap(bodies)) {
			t.Error("unexpected extra provider requests")
			http.Error(w, "excess requests", 400)
			return
		}
		bodies <- wire
		if index == 4 {
			switch scenario {
			case "rejected":
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusBadRequest)
				fmt.Fprint(w, `{"error":{"code":"unsupported_value","param":"tool_choice","message":"unsupported selection"}}`)
				return
			case "hosted_progress":
				w.Header().Set("Content-Type", "text/event-stream")
				writeOpenAISSEJSON(w, w.(http.Flusher), map[string]any{"type": "response.web_search_call.searching", "item_id": "ws_2", "output_index": 0})
			}
		}
		if interrupt && index == 4 {
			w.Header().Set("Content-Type", "text/event-stream")
			writeOpenAISSEJSON(w, w.(http.Flusher), map[string]any{"type": "response.output_text.delta", "delta": "partial draft to discard"})
			writeOpenAISSEJSON(w, w.(http.Flusher), map[string]any{"type": "response.failed", "response": map[string]any{"error": map[string]any{"code": "upstream_http2_stream_error", "message": "Stream closed"}}})
			return
		}
		var output []any
		if index == 1 || index == 4 && scenario == "hosted_call" {
			output = append(output, map[string]any{
				"type": "web_search_call", "id": "ws_1", "status": "completed", "opaque_results": "historical-search-proof",
				"action": map[string]any{"type": "search", "query": "synthetic"},
			})
		}
		output = append(output, map[string]any{
			"type": "message", "role": "assistant", "id": fmt.Sprintf("message_%d", index), "status": "completed",
			"content": []any{map[string]any{"type": "output_text", "text": fmt.Sprintf("Confirmed fact %d.", index)}},
		})
		w.Header().Set("Content-Type", "text/event-stream")
		writeOpenAISSEJSON(w, w.(http.Flusher), map[string]any{
			"type": "response.completed", "response": map[string]any{
				"id": fmt.Sprintf("resp_%d", index), "status": "completed", "output": output,
			},
		})
	}))
	defer server.Close()
	base, err := newProviderAdapter("openai", server.URL, "fixture", nil)
	if err != nil {
		t.Fatal(err)
	}
	const model = "bps/gpt-6.3-astra"
	gw := newFloretProviderAdapter(base, "openai", model, ProviderControls{}, TurnBudgets{}, providerWebSearchModeOpenAIResponsesBuiltin)
	gw.identity = flprovider.Identity{Provider: "openai", Model: model, StateCompatibilityKey: "test:hosted"}
	tool := fltools.Define[struct{}](fltools.Definition{
		Name: "inspect", InputSchema: fltools.StrictObject(nil, nil), ReadOnly: true,
		Permission: fltools.PermissionSpec{Mode: fltools.PermissionAllow},
	}, nil, nil, func(context.Context, fltools.Invocation[struct{}]) (fltools.Result, error) {
		t.Error("local tool dispatched during summary")
		return fltools.Result{}, nil
	})
	policy := flruntime.DefaultProviderRetryPolicy()
	policy.BaseDelay, policy.MaxDelay = time.Millisecond, time.Millisecond
	agent, err := flruntime.NewAgent(flconfig.AgentConfig{
		Profile: flconfig.AgentProfile{ID: "hosted", Name: "Hosted"}, SystemPrompt: "Preserve confirmed facts.",
		Context: flconfig.ContextPolicy{ContextWindowTokens: 256000, CompactedContextTargetTokens: 2000,
			RecentTailTokens: 100, RecentUserTokens: 100, ReservedSummaryTokens: 1000},
	}, gw, flruntime.WithAgentTools(tool), flruntime.WithAgentEffectAuthorization(floretAllowTestEffect), flruntime.WithAgentProviderRetryPolicy(policy),
		flruntime.WithAgentHostedTools(flprovider.HostedToolDefinition{Name: "web_search", Type: "web_search"}))
	if err != nil {
		t.Fatal(err)
	}
	host, err := flruntime.Open(t.Context(), flruntime.Options{Storage: flstorage.SQLite(filepath.Join(t.TempDir(), "threads.sqlite"))})
	if err != nil {
		t.Fatal(err)
	}
	defer host.Shutdown(context.Background())
	service, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) {
		return agent, nil
	}))
	if err != nil {
		t.Fatal(err)
	}
	created, err := service.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: "create"})
	if err != nil {
		t.Fatal(err)
	}
	var ordinary frozenWireFields
	for i := range 3 {
		_, err = service.Send(t.Context(), flruntime.SendInput{
			ThreadID: created.ThreadID, RequestKey: flruntime.RequestKey(fmt.Sprintf("seed-%d", i)),
			Input: flruntime.UserInput{Text: fmt.Sprintf("seed-%d ", i) + strings.Repeat("synthetic evidence ", 500)},
		})
		if err != nil {
			t.Fatal(err)
		}
		if v := waitDesktopContinuation(t, service, created.ThreadID); v.Failure != nil || len(bodies) != 1 {
			t.Fatalf("ordinary turn %d failed or repeated: %+v requests=%d", i, v.Failure, len(bodies))
		}
		ordinary = <-bodies
	}
	if _, err := service.(flruntime.ThreadContextCompactor).CompactContext(t.Context(), flruntime.CompactContextInput{
		ThreadID: created.ThreadID, RequestKey: "compact",
	}); err != nil {
		t.Fatal(err)
	}
	if scenario == "rejected" || scenario == "hosted_call" || scenario == "hosted_progress" {
		view := waitDesktopContinuation(t, service, created.ThreadID)
		if view.Failure == nil || len(bodies) != 1 || view.Failure.Message == runErrorCodeHostedToolsConflict {
			t.Fatalf("expected one dispatched, failed summary: failure=%v requests=%d", view.Failure, len(bodies))
		}
		if writer := <-bodies; string(writer["tool_choice"]) != `"none"` || !bytes.Equal(ordinary["tools"], writer["tools"]) {
			t.Fatal("rejected request changed declarations or execution policy")
		}
		if _, err = service.Send(t.Context(), flruntime.SendInput{ThreadID: created.ThreadID, RequestKey: "resume", Input: flruntime.UserInput{Text: "continue"}}); err != nil {
			t.Fatal(err)
		}
		if v := waitDesktopContinuation(t, service, created.ThreadID); v.Failure != nil || len(bodies) != 1 {
			t.Fatal("ordinary continuation unavailable")
		}
		if input := (<-bodies)["input"]; !bytes.Contains(input, []byte("seed-0")) || bytes.Contains(input, []byte("Confirmed fact 4.")) {
			t.Fatal("failed summary replaced history")
		}
		return
	}
	want := 1
	if interrupt {
		want++
	}
	if v := waitDesktopContinuation(t, service, created.ThreadID); v.Failure != nil || len(bodies) != want {
		t.Fatalf("compaction failed or repeated: %+v requests=%d", v.Failure, len(bodies))
	}
	writer := <-bodies
	if interrupt {
		retry := <-bodies
		if !reflect.DeepEqual(writer, retry) {
			t.Fatal("interrupted summary changed the frozen provider payload")
		}
		if _, err := service.Send(t.Context(), flruntime.SendInput{ThreadID: created.ThreadID, RequestKey: "follow", Input: flruntime.UserInput{Text: "Continue from the checkpoint."}}); err != nil {
			t.Fatal(err)
		}
		if v := waitDesktopContinuation(t, service, created.ThreadID); v.Failure != nil || len(bodies) != 1 {
			t.Fatalf("continuation failed: %+v", v.Failure)
		}
		input := (<-bodies)["input"]
		if bytes.Contains(input, []byte("partial draft to discard")) || !bytes.Contains(input, []byte("Confirmed fact 5.")) {
			t.Fatal("continuation did not use only the completed summary")
		}
	}
	if !bytes.Contains(ordinary["tools"], []byte("web_search")) || !bytes.Equal(ordinary["tools"], writer["tools"]) ||
		!bytes.Contains(writer["tools"], []byte("inspect")) || string(writer["tool_choice"]) != `"none"` || writer["previous_response_id"] != nil {
		t.Fatal("compatible endpoint did not restrict tools and continuation before dispatch")
	}
	var before, after []json.RawMessage
	if json.Unmarshal(ordinary["input"], &before) != nil || json.Unmarshal(writer["input"], &after) != nil || len(after) < 4 || len(after)-1 > len(before) {
		t.Fatalf("invalid history lengths %d -> %d", len(before), len(after))
	}
	for i, item := range after[:len(after)-1] {
		if !bytes.Equal(before[i], item) {
			t.Fatalf("native history item %d changed", i)
		}
	}
	if bytes.Count(writer["input"], []byte("historical-search-proof")) != 1 || !bytes.Contains(after[len(after)-1], []byte("Summarize only")) ||
		!bytes.Equal(writer["instructions"], ordinary["instructions"]) {
		t.Fatal("summary lost the search receipt, system prompt or trailing directive")
	}
	t.Logf("verified %d exact native items and one writer directive in %d requests", len(after)-1, sent.Load())
}

func TestDesktopCompactionPreservesNativeInput(t *testing.T) {
	for _, tc := range []struct{ provider, model string }{{"deepseek", "deepseek-flash"}, {"openai", "gpt-5-mini"}, {"google", "gemini-3.8-flash"}} {
		t.Run(tc.provider, func(t *testing.T) {
			bodies := make(chan frozenWireFields, 4)
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body frozenWireFields
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
					return
				}
				bodies <- body
				w.Header().Set("Content-Type", "text/event-stream")
				if tc.provider == "google" {
					fmt.Fprint(w, `data: {"event_type":"interaction.completed","interaction":{"id":"i","status":"completed","steps":[{"type":"thought","signature":"signed-1"},{"type":"model_output","content":[{"type":"text","text":"answer"}]}]}}`+"\n\n")
					return
				}
				fmt.Fprint(w, `data: {"type":"response.completed","response":{"id":"resp","status":"completed","output":[{"type":"message","id":"signed-1","role":"assistant","content":[{"type":"output_text","text":"answer"}]}]}}`+"\n\n")
			}))
			defer srv.Close()
			base := srv.URL
			if tc.provider == "google" {
				base += "/v1beta"
			}
			gw := desktopContinuationGateway(t, tc.provider, tc.model, base, false)
			user := func(text string) flprovider.Message { return flprovider.Message{Role: flprovider.RoleUser, Text: text} }
			req := flprovider.Request{RunID: "compact", PromptScopeID: "scope", MaxOutputTokens: 2048, ReusePolicy: &flprovider.RequestReusePolicy{ProviderStateAllowed: true}, Messages: []flprovider.Message{user("original")}, Tools: []fltools.ToolDefinition{{Name: "inspect", Description: "inspect the target", InputSchema: fltools.StrictObject(map[string]any{}, []string{})}}}
			if tc.provider == "openai" {
				req.HostedTools = []flprovider.HostedToolDefinition{{Type: "web_search", Name: "web_search", Options: map[string]any{"wire_shape": providerWebSearchModeOpenAIResponsesBuiltin}}}
				invalid := req
				invalid.Messages = append(req.Messages, user("summary"))
				invalid.HostedTools = []flprovider.HostedToolDefinition{{Type: "web_search", Name: "web_search", Options: map[string]any{"wire_shape": providerWebSearchModeKimiBuiltin}}}
				if _, err := gw.PrepareCompaction(t.Context(), invalid, nil, nil); err == nil || len(bodies) != 0 {
					t.Fatal("Desktop accepted an unauthorized declaration")
				}
			}
			send := func(summary bool, consumed []flprovider.Message) frozenWireFields {
				t.Helper()
				var prepared flprovider.PreparedRequest
				var err error
				if summary {
					prepared, err = gw.PrepareCompaction(t.Context(), req, consumed, nil)
				} else {
					prepared, err = gw.Prepare(t.Context(), req)
				}
				if err != nil {
					t.Fatal(err)
				}
				defer prepared.Close()
				events, err := prepared.Stream(t.Context())
				if err != nil {
					t.Fatal(err)
				}
				for ev := range events {
					if ev.Err != nil {
						t.Fatal(ev.Err)
					}
					if ev.ResponseState != nil {
						if summary {
							t.Fatal("summary published state")
						}
						req.PreviousState = ev.ResponseState
					}
				}
				return <-bodies
			}
			send(false, nil)
			if req.PreviousState == nil {
				t.Fatal("missing native fixture")
			}
			req.Messages = append(req.Messages, flprovider.Message{Role: flprovider.RoleAssistant, Text: "answer"}, user("retained"))
			normal := send(false, nil)
			req.Messages[2] = user("summary directive")
			first := send(true, nil)
			req.Messages[0] = user("checkpoint")
			later := send(true, []flprovider.Message{user("original")})
			choice := normal["tool_choice"]
			if tc.provider == "openai" {
				if !bytes.Contains(normal["tools"], []byte("web_search")) || normal["tool_choice"] != nil {
					t.Fatal("missing ordinary Desktop search")
				}
				choice = json.RawMessage(`"none"`)
			}
			var expected []json.RawMessage
			if err := json.Unmarshal(normal["input"], &expected); err != nil || len(expected) < 3 || !bytes.Contains(normal["input"], []byte("signed-1")) {
				t.Fatal("missing native ordinary input")
			}
			for i, q := range []frozenWireFields{first, later} {
				if !bytes.Equal(choice, q["tool_choice"]) || !bytes.Equal(normal["generation_config"], q["generation_config"]) || !bytes.Equal(normal["reasoning"], q["reasoning"]) || len(q["tools"]) == 0 || !bytes.Equal(normal["tools"], q["tools"]) || q["previous_response_id"] != nil {
					t.Fatal("RPC changed the effective prefix")
				}
				var got []json.RawMessage
				if err := json.Unmarshal(q["input"], &got); err != nil || len(got) != len(expected) || !reflect.DeepEqual(got[i:len(got)-1], expected[i:len(expected)-1]) || !bytes.Contains(got[len(got)-1], []byte("summary directive")) {
					t.Fatalf("RPC changed native range for batch %d", i+1)
				}
				if i == 1 && (!bytes.Contains(got[0], []byte("checkpoint")) || bytes.Contains(q["input"], []byte("original"))) {
					t.Fatal("consumed input leaked into later batch")
				}
			}
		})
	}
}

func TestCompactionChatPreservesToolCatalogAndHistory(t *testing.T) {
	for _, providerType := range []string{"openai_compatible", "moonshot", "chatglm"} {
		t.Run(providerType, func(t *testing.T) {
			gateway, err := newProviderAdapter(providerType, "https://example.invalid/v1", "fixture", nil)
			if err != nil {
				t.Fatal(err)
			}
			prepare := func(req ModelGatewayRequest) frozenWireFields {
				t.Helper()
				turn, err := gateway.(modelGatewayRequestPreparer).prepareTurn(t.Context(), req)
				if err != nil {
					t.Fatal(err)
				}
				defer turn.Close()
				fields, err := readFrozenWireFields(turn.(*preparedModelWire).payload)
				if err != nil {
					t.Fatal(err)
				}
				return fields
			}
			q := ModelGatewayRequest{
				Model: "fixture", Protocol: "openai-chat-completions",
				ReusePolicy: &flprovider.RequestReusePolicy{},
				Messages: []Message{
					{Role: "system", Content: []ContentPart{{Type: "text", Text: "system"}}},
					{Role: "user", Content: []ContentPart{{Type: "text", Text: "project"}}},
				},
				Tools: []ToolDef{
					{Name: "inspect", Description: "read", InputSchema: []byte(`{"type":"object","properties":{}}`)},
					{Name: "describe", Description: "explain", InputSchema: []byte(`{"type":"object","properties":{}}`)},
				},
			}
			if providerType == "moonshot" || providerType == "chatglm" {
				hosted := q
				hosted.WebSearchMode = providerWebSearchModeKimiBuiltin
				if providerType == "chatglm" {
					hosted.WebSearchMode = providerWebSearchModeGLMWebSearchTool
				}
				normal := prepare(hosted)
				hosted.Compaction = true
				hosted.Messages = append(hosted.Messages, Message{Role: "user", Content: []ContentPart{{Type: "text", Text: "summary"}}})
				frozen := prepare(hosted)
				if !bytes.Equal(frozen["tools"], normal["tools"]) || !bytes.Contains(frozen["tools"], []byte("web_search")) || string(frozen["tool_choice"]) != `"none"` || normal["tool_choice"] != nil {
					t.Fatal("lost hosted chat declaration or execution control")
				}
			}
			ordinary := prepare(q)
			q.Compaction = true
			q.Messages = append(q.Messages, Message{Role: "user", Content: []ContentPart{{Type: "text", Text: "summary"}}})
			summary := prepare(q)
			if !bytes.Contains(ordinary["tools"], []byte("inspect")) || !bytes.Equal(ordinary["tools"], summary["tools"]) || string(ordinary["tool_choice"]) == `"none"` || !bytes.Equal(ordinary["tool_choice"], summary["tool_choice"]) {
				t.Fatal("tool definitions or execution policy changed")
			}
			head := bytes.TrimSuffix(ordinary["messages"], []byte("]"))
			if len(head) == 0 || !bytes.HasPrefix(summary["messages"], append(bytes.Clone(head), ',')) {
				t.Fatal("summary changed the original chat messages")
			}
		})
	}
}
