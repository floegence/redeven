package ai

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/automation"
)

func TestAutomationIncrementalDesignerCanonicalProviderBoundary(t *testing.T) {
	var mu sync.Mutex
	calls := 0
	var captured []string
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		raw, _ := json.Marshal(body)
		mu.Lock()
		calls++
		n := calls
		captured = append(captured, string(raw))
		mu.Unlock()
		switch n {
		case 1:
			if !strings.Contains(string(raw), "redeven-automation-authoring") {
				t.Error("designer did not receive the authoring skill in the initial model context")
			}
			writeEncodingIntegrationCall(w, "skill_use", "authoring", `{"name":"redeven-automation-authoring"}`)
		case 2:
			messages, _ := json.Marshal(body["input"])
			if !strings.Contains(string(messages), "defensive verification, validation or audit") || !strings.Contains(string(messages), "automation_read_schema") {
				t.Error("activated workflow design instructions did not reach the provider")
			}
			for _, phrase := range []string{"assigned attempt directory", "read-only", "automation_read_context", "run-relative path", "every requested deliverable under `outputs/`", "Reserve `attachment_ids`"} {
				if !strings.Contains(string(messages), phrase) {
					t.Errorf("missing workspace guidance: %s", phrase)
				}
			}
			writeEncodingIntegrationCall(w, "automation_read_schema", "schema", `{}`)
		case 3:
			messages, _ := json.Marshal(body["input"])
			if !strings.Contains(string(messages), "one insert per new node") || !strings.Contains(string(messages), "value_json") {
				t.Error("missing structural batch rules at the provider boundary")
			}
			writeEncodingIntegrationCall(w, "automation_read_definition", "invalid-outline", `{"view":"outline","request_id":"outline-1"}`)
		case 4:
			messages, _ := json.Marshal(body["input"])
			if !strings.Contains(string(messages), "INVALID_ARGUMENTS") || !strings.Contains(string(messages), "Omit request_id") {
				t.Error("provider did not receive a field-specific correction for the rejected outline read")
			}
			writeEncodingIntegrationCall(w, "automation_read_definition", "outline", `{}`)
		case 5:
			messages, _ := json.Marshal(body["input"])
			if !strings.Contains(string(messages), "unsupported_override") {
				t.Error("draft read did not identify the invalid task reasoning override")
			}
			if !strings.Contains(string(messages), "node_outline") || !strings.Contains(string(messages), `\"revision\":1`) {
				t.Error("corrected outline did not expose the unchanged draft revision and nodes")
			}
			writeEncodingIntegrationCall(w, "automation_read_definition", "field", `{"revision":1,"view":"field","target":{"node_path":["block","work"]},"path":"/instruction"}`)
		case 6:
			writeEncodingIntegrationCall(w, "automation_edit_definition", "edit", `{"request_id":"precise","expected_revision":1,"summary":"Extend the evidence window","operations":[{"op":"replace_text","target":{"node_path":["block","work"]},"path":"/instruction","old_string":"24 hours","new_string":"48 hours"},{"op":"set","target":{"node_path":["block"]},"path":"/concurrency","value_json":"5"}]}`)
		default:
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "The evidence window is now 48 hours and concurrency is 5. Other fields are retained.")
		}
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	store, err := automation.Open(filepath.Join(t.TempDir(), "flow.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	opts.Automation = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := testSendTurnMeta()
	owner, _ := automation.OwnerFromSession(meta)
	d := automation.Definition{Format: 2, Title: "Precise editing", Goal: "Retain evidence", Model: "openai/gpt-5-mini", WorkingDirectory: opts.AgentHomeDir, MaxConcurrent: 2, TimeoutSeconds: 300, Nodes: []automation.Node{{ID: "block", Title: "Inspect targets", Kind: "parallel", Concurrency: 2, Steps: []automation.Node{{ID: "work", Title: "Observe", Kind: "task", Instruction: "Inspect the last 24 hours. Keep original sources.", Parameters: json.RawMessage(`{"unchanged":9007199254740993}`)}}}}}
	d.ReasoningLevel = "default"
	d.Nodes[0].Steps[0].ReasoningLevel = "unsupported"
	flow, err := store.Create(t.Context(), owner, "create", d)
	if err != nil {
		t.Fatal(err)
	}
	thread, err := svc.PrepareAutomationDesigner(t.Context(), meta, flow.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err = svc.SetThreadPermissionType(t.Context(), meta, thread.ThreadID, string(FlowerPermissionFullAccess)); err != nil {
		t.Fatal(err)
	}
	receipt, err := svc.SendUserTurn(t.Context(), meta, SendUserTurnRequest{StorageGeneration: svc.StorageGeneration(), ThreadID: thread.ThreadID, ClientRequestID: "incremental-turn", Input: RunInput{Text: "Extend the evidence window to 48 hours and concurrency to 5; retain other fields."}, Options: RunOptions{PermissionType: string(FlowerPermissionFullAccess), NoUserInteraction: true, MaxOutputTokens: 4000}})
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(15 * time.Second)
	for {
		detail, err := svc.GetFlowerThreadDetail(t.Context(), meta, thread.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		if detail.Current.TurnID.String() == receipt.TurnID && detail.Current.Activity == flruntime.ThreadActivityIdle && detail.Current.LastOutcome != nil {
			if *detail.Current.LastOutcome != flruntime.TurnOutcomeCompleted {
				t.Fatal(*detail.Current.LastOutcome)
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("designer did not settle")
		}
		time.Sleep(15 * time.Millisecond)
	}
	got, err := store.Get(t.Context(), owner, flow.ID)
	if err != nil || got.Revision != 2 || got.PublishedVersion != 0 || got.Definition.Nodes[0].Steps[0].Instruction != "Inspect the last 48 hours. Keep original sources." || string(got.Definition.Nodes[0].Steps[0].Parameters) != string(d.Nodes[0].Steps[0].Parameters) {
		t.Fatal(got, err)
	}
	mu.Lock()
	requests := append([]string{}, captured...)
	mu.Unlock()
	if len(requests) < 5 {
		t.Fatal("missing tool roundtrips")
	}
	if strings.Contains(requests[0], `"name":"automation_save_definition"`) || !strings.Contains(requests[0], `"name":"automation_edit_definition"`) {
		t.Fatal("wrong provider tool inventory")
	}
	if !strings.Contains(requests[len(requests)-1], `base_revision`) || !strings.Contains(requests[len(requests)-1], `precise`) {
		t.Fatal("receipt missing at model boundary")
	}
	retained, err := store.EditReceipt(t.Context(), owner, flow.ID, "precise")
	if !strings.Contains(string(rawJSONForAutomationTest(retained.Validation)), `"code":"unsupported_override"`) {
		t.Error("edit receipt lost the outstanding task reasoning issue")
	}
	if err != nil || len(retained.Changes) != 2 || got.Definition.Nodes[0].Concurrency != 5 {
		t.Fatal(retained, err)
	}
}

func TestAutomationGuidedDesignerTurnsAnswerIntoUnpublishedDraft(t *testing.T) {
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request map[string]any
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if tools, _ := request["tools"].([]any); len(tools) == 0 {
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "title", "Guided workflow")
			return
		}
		switch calls.Add(1) {
		case 1:
			tools, _ := json.Marshal(request["tools"])
			for _, name := range []string{"user_ask", "automation_edit_definition"} {
				if !strings.Contains(string(tools), `"name":"`+name+`"`) {
					t.Errorf("designer lacks %s", name)
				}
			}
			writeEncodingIntegrationCall(w, "skill_use", "authoring", `{"name":"redeven-automation-authoring"}`)
		case 2:
			raw, _ := json.Marshal(request["input"])
			if !strings.Contains(string(raw), "Design the smallest useful workflow") {
				t.Error("designer did not receive the bundled workflow guide")
			}
			writeEncodingIntegrationCall(w, "user_ask", "ask-goal", `{"evidence_refs":[],"questions":[{"id":"goal","header":"Goal","question":"What should this workflow do?","response_mode":"write","is_secret":false,"write_label":"Outcome","write_placeholder":"Describe the outcome"}]}`)
		case 3:
			raw, _ := json.Marshal(request["input"])
			if !requestContainsPairedToolHistory(request, "user_ask") || !strings.Contains(string(raw), "Extract decisions") {
				t.Error("designer did not receive the answer")
			}
			writeEncodingIntegrationCall(w, "automation_read_schema", "schema", `{}`)
		case 4:
			writeEncodingIntegrationCall(w, "automation_read_definition", "outline", `{}`)
		case 5:
			writeEncodingIntegrationCall(w, "automation_edit_definition", "draft", `{"request_id":"after-answer","expected_revision":1,"summary":"Create the requested draft","operations":[{"op":"set","target":{"node_path":[]},"path":"/title","value_json":"\"Decision list\""},{"op":"insert","target":{"node_path":[]},"path":"/nodes","value_json":"{\"id\":\"extract\",\"kind\":\"task\",\"title\":\"Extract decisions\",\"instruction\":\"Extract decisions from the supplied notes.\"}"}]}`)
		default:
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "The draft is saved.")
		}
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	store, err := automation.Open(filepath.Join(t.TempDir(), "workflows.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	opts.Automation = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := testSendTurnMeta()
	owner, _ := automation.OwnerFromSession(meta)
	flow, err := store.Create(t.Context(), owner, "guided", automation.Definition{Format: 2, Title: "Workflow", Goal: "Goal", Model: "openai/gpt-5-mini", WorkingDirectory: opts.AgentHomeDir, MaxConcurrent: 3, TimeoutSeconds: 1800})
	if err != nil {
		t.Fatal(err)
	}
	thread, err := svc.PrepareAutomationDesigner(t.Context(), meta, flow.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.SetThreadPermissionType(t.Context(), meta, thread.ThreadID, string(FlowerPermissionApprovalRequired)); err != nil {
		t.Fatal(err)
	}
	_, err = svc.SendAutomationDesignerTurn(t.Context(), meta, flow.ID, SendUserTurnRequest{StorageGeneration: svc.StorageGeneration(), ClientRequestID: "begin-interview", Input: RunInput{Text: "Ask what I want to accomplish, then create a draft."}})
	if err != nil {
		t.Fatal(err)
	}
	waiting := waitForAskUserIntegrationThread(t, svc, meta, thread.ThreadID, func(view *ThreadView) bool {
		return view.WaitingPrompt != nil || view.ApprovalPendingCount != 0
	})
	if waiting.WaitingPrompt == nil || waiting.ApprovalPendingCount != 0 {
		t.Fatal("reading the bundled guide blocked the interview on approval")
	}
	_, err = svc.SubmitRequestUserInputResponse(t.Context(), meta, SubmitRequestUserInputResponseRequest{ThreadID: thread.ThreadID, Response: RequestUserInputResponse{PromptID: waiting.WaitingPrompt.PromptID, Answers: map[string]RequestUserInputAnswer{"goal": {Text: "Extract decisions"}}}})
	if err != nil {
		t.Fatal(err)
	}
	waitForAskUserIntegrationThread(t, svc, meta, thread.ThreadID, func(view *ThreadView) bool { return view.ApprovalPendingCount == 1 })
	detail, err := svc.GetFlowerThreadDetail(t.Context(), meta, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	for _, interaction := range detail.Current.Interactions {
		if interaction.Resolved || interaction.Approval == nil {
			continue
		}
		if interaction.Approval.ToolName != "automation_edit_definition" {
			t.Fatalf("unexpected approval for %s", interaction.Approval.ToolName)
		}
		if _, err = svc.SubmitFlowerApproval(meta, SubmitFlowerApprovalRequest{ThreadID: thread.ThreadID, InteractionID: interaction.ID, Approved: true}); err != nil {
			t.Fatal(err)
		}
	}
	waitForAskUserIntegrationThread(t, svc, meta, thread.ThreadID, func(view *ThreadView) bool { return view.RunStatus == "success" })
	saved, err := store.Get(t.Context(), owner, flow.ID)
	if err != nil || saved.Definition.Title != "Decision list" || len(saved.Definition.Nodes) != 1 || saved.Definition.Nodes[0].ID != "extract" || saved.PublishedVersion != 0 || len(saved.TriggerStates) != 0 {
		t.Fatalf("unexpected guided draft: %+v, %v", saved, err)
	}
}

func TestAutomationEditPortableValueSchemaAndAdapter(t *testing.T) {
	var schema map[string]any
	for _, def := range builtInAutomationToolDefinitions() {
		if def.Name == "automation_edit_definition" {
			if err := json.Unmarshal(def.InputSchema, &schema); err != nil {
				t.Fatal(err)
			}
		}
	}
	for _, value := range []string{`5`, `9007199254740993`, `true`, `null`, `"A quoted string"`, `[]`, `{"nested":[null,false,9007199254740993]}`} {
		t.Run(value, func(t *testing.T) {
			raw, _ := json.Marshal(map[string]any{"request_id": "portable", "expected_revision": 1, "summary": "One field", "operations": []any{map[string]any{"op": "set", "target": map[string]any{"node_path": []string{"work"}}, "path": "/parameters/value", "value_json": value, "expect": map[string]any{"exists": true, "value_json": value}}}})
			args, err := fltools.Validate(schema, raw)
			if err != nil {
				t.Fatal("published runtime rejects tool schema", err)
			}
			var req automation.EditRequest
			if err = decodeAutomationEditArgs(args, &req); err != nil {
				t.Fatal(err)
			}
			if string(req.Operations[0].Value) != value || string(req.Operations[0].Expect.Value) != value {
				t.Fatal("value changed", req)
			}
		})
	}
}
