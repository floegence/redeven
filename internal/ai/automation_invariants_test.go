package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/session"
)

func TestAutomationInvariantFixedDuplicate(t *testing.T) {
	ctx := t.Context()
	chk := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	var mu sync.Mutex
	calls := 0
	args := `{"file_path":"receipt.txt","content":"synthetic review evidence"}`
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		mu.Lock()
		calls++
		n := calls
		mu.Unlock()
		w.Header().Set("Content-Type", "text/event-stream")
		switch n % 3 {
		case 1:
			writeEncodingIntegrationCall(w, "file_write", "write", args)
		case 2:
			writeEncodingIntegrationCall(w, "automation_submit_result", "ok", `{"result_json":"{}"}`)
		default:
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Done.")
		}
	}))
	defer provider.Close()

	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	store, err := automation.Open(filepath.Join(t.TempDir(), "flow.sqlite"))
	chk(err)
	defer store.Close()
	meta := testSendTurnMeta()
	meta.FloeApp = "com.floegence.redeven.agent"
	meta.ChannelID = ""
	meta.SessionKind = "automation"
	o, err := automation.OwnerFromSession(meta)
	chk(err)
	opts.Automation = store
	opts.AutomationAuthorize = func(context.Context, automation.Owner, automation.Run) (*session.Meta, error) { return meta, nil }
	svc, err := NewService(opts)
	chk(err)
	defer svc.Close()
	task := automation.Node{ID: "work", Kind: "task", Title: "Write", Tool: "file_write", Parameters: json.RawMessage(args)}
	wait := automation.Node{ID: "wait", Kind: "wait", Title: "Check", Wait: &automation.Wait{Mode: "approval"}, DependsOn: []string{"work"}}
	d := automation.Definition{Format: 2, Title: "Inspection", Goal: "Write evidence then wait for approval", Model: "openai/gpt-5-mini", MaxConcurrent: 2, TimeoutSeconds: 60, Nodes: []automation.Node{task, wait}}
	tools := []string{"file_write"}
	chk(svc.ValidateAutomationPublication(ctx, meta, d, tools))
	w, err := store.Create(ctx, o, "demo", d)
	chk(err)
	pub, err := store.Publish(ctx, o, w.ID, w.Revision, automation.Grant{Enabled: true, Tools: tools, Model: d.Model, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: meta.NamespacePublicID, App: meta.FloeApp, Read: true, Write: true, Execute: true}})
	chk(err)
	r, err := store.CreateRun(ctx, o, w.ID, "run", pub.Version, "test", time.Now())
	chk(err)
	x := AutomationExecutor{Service: svc}
	e := automation.Engine{Store: store, Executor: x}
	settle := func() {
		for i := 0; i < 220; i++ {
			chk(e.Step(ctx, o, r.ID))
			r, err = store.Run(ctx, o, r.ID)
			chk(err)
			if r.Status == "review" || r.Status == "failed" || r.Status == "completed" {
				break
			}
			time.Sleep(15 * time.Millisecond)
		}
	}
	settle()
	t.Logf("first=%s task=%s", r.Status, r.Attempts[0].State)
	if r.Status != "review" {
		t.FailNow()
	}
	r, err = store.Contribute(ctx, o, r.ID, automation.Contribution{ID: "additional", Kind: "requirement", Text: "Use plain text in the report", Basis: r.ContextRevision, Data: json.RawMessage("{}")})
	chk(err)
	settle()
	t.Logf("changed=%s task=%s", r.Status, r.Attempts[0].State)
	_, err = store.Retry(ctx, o, r.ID, automation.RetryRequest{ID: "retry", Revision: r.Revision})
	if err == nil {
		t.Fatal("replay allowed")
	}
	settle()
	t.Logf("retried=%s", r.Status)
	writes := 0
	for _, a := range r.Attempts {
		if a.NodeID != "work" {
			continue
		}
		data, err := os.ReadFile(filepath.Join(a.Directory, "receipt.txt"))
		chk(err)
		if strings.Contains(string(data), "synthetic review evidence") {
			writes++
		}
		t.Logf("attempt=%d state=%s invalidated=%v actualFileBytes=%d fixedInvocation=%v", a.Number, a.State, a.Invalidated, len(data), a.FixedInvocation != nil)
	}
	if writes != 1 || r.Attempts[0].State != "completed" {
		t.Fail()
	}
	t.Logf("separate verified file writes=%d", writes)
}
func TestAutomationInvariantProvider(t *testing.T) {
	for _, mode := range []string{"progress", "largeItem", "largePage"} {
		t.Run(mode, func(t *testing.T) {
			var mu sync.Mutex
			calls := 0
			ctx := t.Context()
			chk := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}
			provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				var body map[string]any
				if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
					t.Error(err)
					return
				}
				raw, _ := json.Marshal(body)
				mu.Lock()
				calls++
				n := calls
				mu.Unlock()
				s := string(raw)
				t.Logf("req=%d bytes=%d goalMarker=%d evidenceMarker=%d inputMarker=%d revisionHeaders=%d hasMore=%v cursor=%v", n, len(raw), strings.Count(s, "alphaMarker"), strings.Count(s, "evidenceMarker"), strings.Count(s, "inputMarker"), strings.Count(s, "Shared context revision:"), strings.Contains(s, "has_more\\"), strings.Contains(s, "next_after_revision\\"))
				w.Header().Set("Content-Type", "text/event-stream")
				if mode == "progress" && n == 9 && (strings.Count(s, "alphaMarker") != 1 || strings.Count(s, "evidenceMarker") > 8) {
					t.Error("repeated history")
				}
				if mode == "largePage" && n == 2 && strings.Contains(s, "inputMarker") {
					t.Error("input leaked into index")
				}
				if mode == "progress" && n <= 8 {
					id := "finding" + string(rune(64+n))
					payload, _ := json.Marshal(map[string]any{"id": id, "kind": "finding", "basis": n + 1, "text": "evidenceMarker" + strings.Repeat("q", 1500), "data_json": "{}"})
					writeEncodingIntegrationCall(w, "automation_contribute", id, string(payload))
					return
				}
				if mode == "largeItem" && n == 1 {
					if !strings.Contains(s, "view=item") {
						t.Error("missing item reference")
					}
					writeEncodingIntegrationCall(w, "automation_read_context", "item", `{"after_revision":0,"limit":1,"view":"item"}`)
					return
				}
				if mode == "largeItem" && n > 2 {
					writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Done.")
					return
				}
				if mode == "largeItem" && n == 2 && !strings.Contains(s, strings.Repeat("i", 1000)) {
					t.Error("item was not read")
				}
				if n == 9 || mode == "largeItem" && n == 2 {
					writeEncodingIntegrationCall(w, "automation_submit_result", "ok", `{"result_json":"{}"}`)
					return
				}
				switch n {
				case 1:
					writeEncodingIntegrationCall(w, "automation_read_context", "read-one", `{"after_revision":0,"limit":1}`)
				case 2:
					writeEncodingIntegrationCall(w, "automation_contribute", "note", `{"id":"testnote","kind":"finding","basis":2,"text":"evidenceMarker","data_json":"{}"}`)
				case 3:
					writeEncodingIntegrationCall(w, "automation_read_context", "read-two", `{"after_revision":2,"limit":1}`)
				case 4:
					writeEncodingIntegrationCall(w, "automation_submit_result", "ok", `{"result_json":"{}"}`)
				default:
					writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Done.")
				}
			}))
			defer provider.Close()
			opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
			store, err := automation.Open(filepath.Join(t.TempDir(), "flow.sqlite"))
			chk(err)
			defer store.Close()
			meta := testSendTurnMeta()
			meta.FloeApp = "com.floegence.redeven.agent"
			meta.ChannelID = ""
			meta.SessionKind = "automation"
			o, err := automation.OwnerFromSession(meta)
			chk(err)
			opts.Automation = store
			opts.AutomationAuthorize = func(context.Context, automation.Owner, automation.Run) (*session.Meta, error) { return meta, nil }
			svc, err := NewService(opts)
			chk(err)
			defer svc.Close()
			task := automation.Node{ID: "work", Kind: "task", Title: "Work", Instruction: "Summarize input."}
			trigger := automation.Node{ID: "trigger", Kind: "trigger", Title: "Input", Trigger: &automation.Trigger{Mode: "manual", Capacity: 1, Overlap: "queue", QueueLimit: 1}}
			goal := "alphaMarker" + strings.Repeat("w", 6000)
			task.DependsOn = []string{"trigger"}
			d := automation.Definition{Format: 2, Title: "Inspection", Goal: goal, Model: "openai/gpt-5-mini", MaxConcurrent: 2, TimeoutSeconds: 60, Nodes: []automation.Node{trigger, task}}
			sz := 3000
			if mode == "largePage" {
				sz = 64000
			}
			if mode == "largeItem" {
				task.DependsOn = nil
				item, _ := json.Marshal(strings.Repeat("i", 52000))
				d.Nodes = []automation.Node{{ID: "each", Kind: "parallel", Title: "Group", Concurrency: 1, Items: []automation.Item{{ID: "i", Data: item}}, Steps: []automation.Node{task}}}
			}
			chk(svc.ValidateAutomationPublication(ctx, meta, d, nil))
			w, err := store.Create(ctx, o, "demo", d)
			chk(err)
			pub, err := store.Publish(ctx, o, w.ID, w.Revision, automation.Grant{Enabled: true, Model: d.Model, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: meta.NamespacePublicID, App: meta.FloeApp, Read: true, Write: true, Execute: true}})
			chk(err)
			input, _ := json.Marshal("inputMarker" + strings.Repeat("z", sz))
			r, err := store.CreateRunWithInput(ctx, o, w.ID, "run", pub.Version, "test", time.Now(), "", input)
			chk(err)
			x := AutomationExecutor{Service: svc}
			e := automation.Engine{Store: store, Executor: x}
			for i := 0; i < 180; i++ {
				chk(e.Step(ctx, o, r.ID))
				r, err = store.Run(ctx, o, r.ID)
				chk(err)
				if r.Status == "completed" || r.Status == "failed" {
					break
				}
				time.Sleep(15 * time.Millisecond)
			}
			mu.Lock()
			defer mu.Unlock()
			if r.Status != "completed" || calls == 0 {
				t.Fail()
			}
			t.Logf("finalRun=%s contributions=%d providerCalls=%d", r.Status, len(r.Contributions), calls)
		})
	}
}

func TestAutomationFixedPromptRejectsBeforeSubmission(t *testing.T) {
	args, _ := json.Marshal(map[string]string{"file_path": "out", "content": strings.Repeat("v", 51000)})
	node := automation.Node{ID: "task", Kind: "task", Tool: "file_write", Parameters: args}
	definition := automation.Definition{Format: automation.FlowFormat, Nodes: []automation.Node{node}}
	if _, err := automationTaskPrompt(automation.Run{Definition: definition}, automation.Attempt{NodeID: node.ID}, node); !errors.Is(err, automation.ErrAdmissionRejected) {
		t.Fatal(err)
	}
	if err := new(Service).ValidateAutomationPublication(t.Context(), testSendTurnMeta(), definition, []string{"file_write"}); !errors.Is(err, automation.ErrInvalid) {
		t.Fatal(err)
	}
}
