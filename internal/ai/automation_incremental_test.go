package ai

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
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
			writeEncodingIntegrationCall(w, "automation_read_schema", "schema", `{}`)
		case 2:
			writeEncodingIntegrationCall(w, "automation_read_definition", "outline", `{}`)
		case 3:
			writeEncodingIntegrationCall(w, "automation_read_definition", "field", `{"revision":1,"view":"field","target":{"node_path":["block","work"]},"path":"/instruction"}`)
		case 4:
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
	if err != nil || len(retained.Changes) != 2 || got.Definition.Nodes[0].Concurrency != 5 {
		t.Fatal(retained, err)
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
