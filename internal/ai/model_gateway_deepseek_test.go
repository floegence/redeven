package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	flprovider "github.com/floegence/floret/v7/provider"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/config"
)

func TestDeepSeekResponsesReplaysHistoricalSearchWithoutEnablingIt(t *testing.T) {
	var bodies []map[string]json.RawMessage
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/responses" {
			t.Errorf("route=%s", r.URL.Path)
		}
		var body map[string]json.RawMessage
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		bodies = append(bodies, body)
		// Historical response items remain readable even though current tools ignore hosted search.
		output := `[{"type":"reasoning","content":[{"type":"reasoning_text","text":"checking"}]},{"type":"web_search_call","id":"ws1","status":"completed","opaque_results":"receipt","action":{"type":"search","query":"docs"}},{"type":"function_call","id":"item1","call_id":"call1","name":"okf_get_index","arguments":"{}"}]`
		if len(bodies) > 1 {
			output = `[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"done"}]}]`
		}
		fmt.Fprintf(w, "data: {\"type\":\"response.completed\",\"response\":{\"id\":\"resp\",\"status\":\"completed\",\"output\":%s}}\n\n", output)
	}))
	defer server.Close()
	base, err := newProviderAdapter("deepseek", server.URL, "secret", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := base.(*deepSeekProvider); !ok {
		t.Fatal("DeepSeek did not use Floret transport")
	}
	controls := ProviderControls{ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelOff}, ReasoningCapability: config.AIReasoningCapabilityForModel("deepseek", "deepseek-v4-pro")}
	adapter := newFloretProviderAdapter(base, "deepseek", "deepseek-v4-pro", controls, TurnBudgets{}, providerWebSearchModeDisabled)
	req := flprovider.Request{RunID: "run", PromptScopeID: "scope", Reasoning: controls.ReasoningSelection, Messages: []flprovider.Message{{Role: flprovider.RoleUser, Text: "docs?"}}}
	// Use the same canonical dotted tool name the runtime exposes.
	req.Tools = deepSeekTestTools()
	stream, err := adapter.Stream(context.Background(), req)
	if err != nil {
		t.Fatal(err)
	}
	var state *flprovider.State
	var starts, results int
	var call flprovider.ToolCall
	for e := range stream {
		if e.Err != nil {
			t.Fatal(e.Err)
		}
		switch e.Type {
		case flprovider.EventHostedToolCall:
			starts++
		case flprovider.EventHostedToolResult:
			results++
		case flprovider.EventToolCalls:
			if len(e.ToolCalls) != 1 {
				t.Fatal(e)
			}
			call = e.ToolCalls[0]
		case flprovider.EventDone:
			state = e.ResponseState
		}
	}
	if starts != 1 || results != 1 || state == nil || call.Name != "okf_get_index" || call.Args != "{}" {
		t.Fatalf("search=%d/%d state=%v call=%+v", starts, results, state != nil, call)
	}
	req.PreviousState = state
	req.Messages = append(req.Messages, flprovider.Message{Role: flprovider.RoleAssistant, Reasoning: "checking", ToolCalls: []flprovider.ToolCall{call}}, flprovider.Message{Role: flprovider.RoleTool, ToolResult: &flprovider.ToolResult{CallID: call.ID, ToolName: call.Name, Text: "index"}})
	stream, err = adapter.Stream(context.Background(), req)
	if err != nil {
		t.Fatal(err)
	}
	for e := range stream {
		if e.Err != nil {
			t.Fatal(e.Err)
		}
	}
	req.ReusePolicy = &flprovider.RequestReusePolicy{ProviderStateAllowed: true}
	req.Messages = append(req.Messages, flprovider.Message{Role: flprovider.RoleUser, Text: "Summarize the history."})
	summary, err := adapter.PrepareCompaction(t.Context(), req, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer summary.Close()
	stream, err = summary.Stream(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for event := range stream {
		if event.Err != nil || event.ResponseState != nil {
			t.Fatalf("unexpected summary error or continuation: %v", event.Err)
		}
	}
	// Floret preserves local-only selection and rejects tool events in the
	// writer. Only an active hosted declaration needs wire isolation.
	if len(bodies) != 3 || !bytes.Equal(bodies[1]["tools"], bodies[2]["tools"]) || string(bodies[1]["tool_choice"]) != `"auto"` || !bytes.Equal(bodies[1]["tool_choice"], bodies[2]["tool_choice"]) {
		t.Fatal("summary changed the local-only tool surface")
	}
	head := bytes.TrimSuffix(bodies[1]["input"], []byte("]"))
	if len(head) == 0 || !bytes.HasPrefix(bodies[2]["input"], append(bytes.Clone(head), ',')) {
		t.Fatal("summary changed reasoning, historical search, call or result")
	}
	for _, body := range bodies {
		var tools []struct {
			Type string `json:"type"`
		}
		if err := json.Unmarshal(body["tools"], &tools); err != nil {
			t.Fatal(err)
		}
		for _, tool := range tools {
			if tool.Type != "function" {
				t.Fatalf("unexpected hosted tool: %s", tool.Type)
			}
		}
		if _, ok := body["messages"]; ok {
			t.Fatal("used chat")
		}
		if _, ok := body["previous_response_id"]; ok {
			t.Fatal("used server continuation")
		}
		if _, ok := body["enable_search"]; ok {
			t.Fatal("used chat search")
		}
		if string(body["reasoning"]) != `{"effort":"none"}` {
			t.Fatalf("reasoning=%s", body["reasoning"])
		}
	}
	if !strings.Contains(string(bodies[1]["input"]), `"opaque_results":"receipt"`) {
		t.Fatalf("lost search receipt: %s", bodies[1]["input"])
	}
}

func deepSeekTestTools() []fltools.ToolDefinition {
	return []fltools.ToolDefinition{{Name: "okf_get_index", InputSchema: map[string]any{"type": "object", "properties": map[string]any{}, "additionalProperties": false}}}
}

func TestDeepSeekSummaryDisablesActiveHostedSearch(t *testing.T) {
	var body struct {
		Tools  json.RawMessage
		Choice string `json:"tool_choice"`
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		fmt.Fprintln(w, `data: {"type":"response.completed","response":{"id":"resp","status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"summary"}]}]}}`)
		fmt.Fprintln(w)
	}))
	defer server.Close()
	base, err := newProviderAdapter("deepseek", server.URL, "fixture", nil)
	if err != nil {
		t.Fatal(err)
	}
	model := "deepseek-v4-pro"
	cap, _ := flprovider.DeepSeekModelCapabilities(model)
	adapter := newFloretProviderAdapter(base, "deepseek", model, ProviderControls{}, TurnBudgets{}, cap.HostedWebSearchWireShape)
	req := flprovider.Request{RunID: "run", PromptScopeID: "scope", ReusePolicy: &flprovider.RequestReusePolicy{}, Messages: []flprovider.Message{{Role: flprovider.RoleUser, Text: "docs?"}, {Role: flprovider.RoleUser, Text: "summarize"}}, Tools: deepSeekTestTools(), HostedTools: []flprovider.HostedToolDefinition{{Name: "web_search", Type: "web_search"}}}
	summary, err := adapter.PrepareCompaction(t.Context(), req, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer summary.Close()
	stream, err := summary.Stream(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for event := range stream {
		if event.Err != nil || event.ResponseState != nil {
			t.Fatalf("unexpected summary: %+v", event)
		}
	}
	if body.Choice != "none" || !bytes.Contains(body.Tools, []byte("web_search")) || !bytes.Contains(body.Tools, []byte("okf_get_index")) {
		t.Fatalf("summary choice %q, tools %s", body.Choice, body.Tools)
	}
}

func TestDeepSeekShortRequestDoesNotEnableSearch(t *testing.T) {
	adapter := newFloretProviderAdapter(&deepSeekProvider{}, "deepseek", "deepseek-v4-pro", ProviderControls{}, TurnBudgets{}, providerWebSearchModeDisabled)
	request, err := adapter.turnRequest(context.Background(), flprovider.Request{Messages: []flprovider.Message{{Role: flprovider.RoleUser, Text: "title"}}})
	if err != nil {
		t.Fatal(err)
	}
	if request.WebSearchMode != providerWebSearchModeDisabled {
		t.Fatalf("unexpected title search: %s", request.WebSearchMode)
	}
}

func TestDeepSeekVisionReasoningSelectionWireContract(t *testing.T) {
	for _, model := range []string{"deepseek-flash", "deepseek-v4-pro", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp"} {
		t.Run(model, func(t *testing.T) {
			for _, tc := range []struct {
				name  string
				level config.AIReasoningLevel
				want  string
			}{
				{name: "unspecified"},
				{name: "default", level: config.AIReasoningLevelDefault},
				{name: "off", level: config.AIReasoningLevelOff, want: `{"effort":"none"}`},
				{name: "low", level: config.AIReasoningLevelLow, want: `{"effort":"low"}`},
				{name: "high", level: config.AIReasoningLevelHigh, want: `{"effort":"high"}`},
				{name: "max", level: config.AIReasoningLevelMax, want: `{"effort":"max"}`},
			} {
				t.Run(tc.name, func(t *testing.T) {
					var body map[string]json.RawMessage
					server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
						if r.URL.Path != "/responses" {
							t.Errorf("route = %s", r.URL.Path)
						}
						if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
							t.Error(err)
						}
						w.Header().Set("Content-Type", "text/event-stream")
						fmt.Fprint(w, "data: {\"type\":\"response.completed\",\"response\":{\"id\":\"resp\",\"status\":\"completed\",\"output\":[]}}\n\n")
					}))
					defer server.Close()
					base, err := newProviderAdapter("deepseek", server.URL, "test-key", nil)
					if err != nil {
						t.Fatal(err)
					}
					selection := config.AIReasoningSelection{Level: tc.level}
					capability := config.AIReasoningCapabilityForModel("deepseek", model)
					if !capability.SupportsLevel(tc.level) {
						t.Fatalf("catalog rejects %q", tc.level)
					}
					adapter := newFloretProviderAdapter(base, "deepseek", model, ProviderControls{ReasoningSelection: selection, ReasoningCapability: capability}, TurnBudgets{}, providerWebSearchModeDisabled)
					stream, err := adapter.Stream(context.Background(), flprovider.Request{
						RunID: "run", PromptScopeID: "scope", Reasoning: selection,
						Messages: []flprovider.Message{{Role: flprovider.RoleUser, Text: "hello"}},
					})
					if err != nil {
						t.Fatal(err)
					}
					for event := range stream {
						if event.Err != nil {
							t.Fatal(event.Err)
						}
					}
					if string(body["model"]) != `"`+model+`"` {
						t.Fatalf("model = %s", body["model"])
					}
					if body == nil {
						t.Fatal("provider request was not sent")
					}
					if got := string(body["reasoning"]); got != tc.want {
						t.Fatalf("reasoning = %s, want %s", got, tc.want)
					}
				})
			}

		})
	}
}

func TestDeepSeekVisionUsesPreparedImageAndPreservesToolContinuation(t *testing.T) {
	for _, model := range []string{"deepseek-flash", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp"} {
		t.Run(model, func(t *testing.T) {
			var bodies []string
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body json.RawMessage
				if r.URL.Path != "/responses" {
					t.Errorf("route = %s", r.URL.Path)
				}
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
				}
				if !strings.Contains(string(body), `"model":"`+model+`"`) {
					t.Errorf("model changed: %s", body)
				}
				bodies = append(bodies, string(body))
				output := `[{"type":"function_call","id":"vision-item","call_id":"vision-call","name":"inspect","arguments":"{}"}]`
				if len(bodies) > 1 {
					output = `[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"image inspected"}]}]`
				}
				w.Header().Set("Content-Type", "text/event-stream")
				fmt.Fprintf(w, "data: {\"type\":\"response.completed\",\"response\":{\"id\":\"vision\",\"status\":\"completed\",\"output\":%s}}\n\n", output)
			}))
			defer server.Close()
			gateway, err := newProviderAdapter("deepseek", server.URL, "test", nil)
			if err != nil {
				t.Fatal(err)
			}
			request := ModelGatewayRequest{Model: model, Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "Inspect this image"}, {Type: "image", FileURI: testModelImageURI(t), MimeType: "image/png"}}}}, Tools: []ToolDef{{Name: "inspect", InputSchema: json.RawMessage(`{"type":"object","properties":{}}`)}}}
			first, err := gateway.StreamTurn(context.Background(), request, nil)
			if err != nil {
				t.Fatal(err)
			}
			if len(first.ToolCalls) != 1 || first.ProviderState == nil || !strings.Contains(bodies[0], `"type":"input_image"`) || !strings.Contains(bodies[0], testModelImageURI(t)) {
				t.Fatalf("missing vision/tool response: %+v %v", first, bodies)
			}
			state, _ := json.Marshal(first.ProviderState)
			if strings.Contains(string(state), "base64") {
				t.Fatal("image bytes leaked into opaque state")
			}
			request.PreviousState = first.ProviderState
			request.Messages = append(request.Messages, Message{Role: "assistant", Content: []ContentPart{{Type: "tool_call", ToolName: "inspect", ToolCallID: "vision-call", ArgsJSON: "{}"}}}, Message{Role: "tool", Content: []ContentPart{{Type: "tool_result", ToolCallID: "vision-call", Text: "ready"}}})
			result, err := gateway.StreamTurn(context.Background(), request, nil)
			if err != nil || result.Text != "image inspected" {
				t.Fatalf("vision continuation failed: %+v %v", result, err)
			}
			request.Model = "deepseek-v4-pro"
			request.PreviousState = nil
			if _, err = gateway.StreamTurn(context.Background(), request, nil); err == nil {
				t.Fatal("pure text DeepSeek model accepted an image")
			}

		})
	}
}

func TestDeepSeekAdapterPreservesToolResultImages(t *testing.T) {
	_, attachment, imagePart := screenshotPreparationFixture(t)
	var imageOutput bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Input []struct {
				Type   string          `json:"type"`
				Output json.RawMessage `json:"output"`
			} `json:"input"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		for _, item := range body.Input {
			if item.Type == "function_call_output" && strings.Contains(string(item.Output), `"type":"input_image"`) {
				imageOutput = true
			}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"type\":\"response.completed\",\"response\":{\"id\":\"vision\",\"status\":\"completed\",\"output\":[{\"type\":\"message\",\"role\":\"assistant\",\"content\":[{\"type\":\"output_text\",\"text\":\"inspected\"}]}]}}\n\n")
	}))
	defer server.Close()
	base, err := newProviderAdapter("deepseek", server.URL, "test", nil)
	if err != nil {
		t.Fatal(err)
	}
	adapter := newFloretProviderAdapter(base, "deepseek", "deepseek-v4-flash-vision-exp", ProviderControls{}, TurnBudgets{}, providerWebSearchModeDisabled)
	adapter.supportsImageInput = true
	adapter.attachmentResolver = func(context.Context, flprovider.Attachment) (ContentPart, error) {
		return imagePart, nil
	}
	req := flprovider.Request{Messages: []flprovider.Message{
		{Role: flprovider.RoleAssistant, ToolCalls: []flprovider.ToolCall{{ID: "screen", Name: "computer_capture_screenshot", Args: "{}"}}},
		{Role: flprovider.RoleTool, ToolResult: &flprovider.ToolResult{CallID: "screen", ToolName: "computer_capture_screenshot", Text: "captured",
			Attachments: []flprovider.Attachment{attachment}}},
	}}
	prepared, err := adapter.turnRequest(context.Background(), req)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := base.StreamTurn(context.Background(), prepared, nil); err != nil {
		t.Fatal(err)
	}
	if !imageOutput {
		t.Fatal("production provider adapter lost tool-result image before DeepSeek function_call_output")
	}
}

func TestDeepSeekGatewayPreservesNativeOutputPartsAcrossTerminalSuffix(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		for _, event := range []string{
			`{"type":"response.reasoning_text.delta","item_id":"reason","output_index":0,"content_index":0,"delta":"think"}`,
			`{"type":"response.output_item.added","output_index":1,"item":{"type":"web_search_call","id":"search","action":{"type":"search","query":"docs"}}}`,
			`{"type":"response.output_text.delta","item_id":"message","output_index":2,"content_index":0,"delta":"ans"}`,
			`{"type":"response.output_item.added","output_index":3,"item":{"type":"function_call","id":"function","call_id":"call","name":"okf_get_index","arguments":""}}`,
			`{"type":"response.function_call_arguments.delta","item_id":"function","output_index":3,"delta":"{}"}`,
			`{"type":"response.output_item.done","output_index":3,"item":{"type":"function_call","id":"function","call_id":"call","name":"okf_get_index","arguments":"{}"}}`,
			`{"type":"response.completed","response":{"id":"response","status":"completed","output":[{"type":"reasoning","id":"reason","content":[{"type":"reasoning_text","text":"thinking"}]},{"type":"web_search_call","id":"search","status":"completed","action":{"type":"search","query":"docs"}},{"type":"message","id":"message","role":"assistant","content":[{"type":"output_text","text":"answer"}]},{"type":"function_call","id":"function","call_id":"call","name":"okf_get_index","arguments":"{}"}]}}`,
		} {
			fmt.Fprintf(w, "data: %s\n\n", event)
		}
	}))
	defer server.Close()
	base, err := newProviderAdapter("deepseek", server.URL, "fixture", nil)
	if err != nil {
		t.Fatal(err)
	}
	adapter := newFloretProviderAdapter(base, "deepseek", "deepseek-v4-pro", ProviderControls{}, TurnBudgets{}, providerWebSearchModeDisabled)
	events, err := adapter.Stream(t.Context(), flprovider.Request{RunID: "run", PromptScopeID: "scope", Messages: []flprovider.Message{{Role: flprovider.RoleUser, Text: "inspect"}}, Tools: deepSeekTestTools()})
	if err != nil {
		t.Fatal(err)
	}
	counts := map[flprovider.EventType]int{}
	for event := range events {
		if event.Err != nil {
			t.Fatal(event.Err)
		}
		item, index := "", 0
		switch event.Type {
		case flprovider.EventReasoning:
			item = "reason"
		case flprovider.EventDelta:
			item, index = "message", 2
		case flprovider.EventToolCallStart, flprovider.EventToolCallDelta, flprovider.EventToolCallEnd:
			item, index = "function", 3
		case flprovider.EventHostedToolCall, flprovider.EventHostedToolResult:
			item, index = "search", 1
		default:
			continue
		}
		counts[event.Type]++
		want := flprovider.OutputPart{ItemID: item, OutputIndex: index, ContentIndex: 0}
		if event.OutputPart == nil || *event.OutputPart != want {
			t.Errorf("event %s lost native part: got %+v want %+v", event.Type, event.OutputPart, want)
		}
	}
	if counts[flprovider.EventReasoning] != 2 || counts[flprovider.EventDelta] != 2 || counts[flprovider.EventToolCallStart] != 1 || counts[flprovider.EventToolCallEnd] != 1 {
		t.Fatalf("event coverage: %v", counts)
	}
}
