package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/session"
)

func TestAutomationGenericFixedToolUsesCanonicalEffectAndRunFiles(t *testing.T) {
	for _, changed := range []bool{false, true} {
		name := "exact"
		if changed {
			name = "changed_arguments_denied"
		}
		t.Run(name, func(t *testing.T) { testAutomationFixedToolBoundary(t, changed, false) })
	}
}
func TestAutomationFixedToolRetainsCommittedResultAfterModelFailure(t *testing.T) {
	testAutomationFixedToolBoundary(t, false, true)
}
func testAutomationFixedToolBoundary(t *testing.T, changed, failedTail bool) {
	var mu sync.Mutex
	calls := 0
	captured := ""
	args := `{"file_path":"intermediate.txt","content":"retained intermediate evidence"}`
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if json.NewDecoder(r.Body).Decode(&body) != nil {
			t.Error("invalid model request")
			return
		}
		raw, _ := json.Marshal(body)
		mu.Lock()
		calls++
		n := calls
		captured += string(raw)
		mu.Unlock()
		if failedTail && n > 1 {
			http.Error(w, `{"error":{"message":"fixture terminal response rejected","type":"invalid_request_error"}}`, http.StatusBadRequest)
			return
		}
		switch n {
		case 1:
			actual := args
			if changed {
				actual = `{"file_path":"intermediate.txt","content":"unauthorized substitution"}`
			}
			writeEncodingIntegrationCall(w, "file_write", "exact-write", actual)
		case 2:
			writeEncodingIntegrationCall(w, "automation_submit_result", "submit", `{"result_json":"{\"claimed\":true}"}`)
		default:
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "The file is saved.")
		}
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	store, err := automation.Open(filepath.Join(t.TempDir(), "workflow.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := testSendTurnMeta()
	meta.FloeApp = "com.floegence.redeven.agent"
	meta.ChannelID = ""
	meta.SessionKind = "automation"
	owner, _ := automation.OwnerFromSession(meta)
	opts.Automation = store
	opts.AutomationAuthorize = func(ctx context.Context, o automation.Owner, r automation.Run) (*session.Meta, error) {
		g, e := store.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
		if e != nil || !g.Enabled {
			return nil, automation.ErrUnauthorized
		}
		return meta, nil
	}
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	d := automation.Definition{Format: automation.FlowFormat, Title: "Write evidence", Goal: "Persist arbitrary intermediate files", Model: "openai/gpt-5-mini", MaxConcurrent: 1, TimeoutSeconds: 30, References: []automation.Reference{{ID: "style", Label: "Editorial guidance", Kind: "text", Mode: "fixed", Value: "Keep observed evidence separate from assumptions."}}, Nodes: []automation.Node{{ID: "write", Title: "Write evidence", Kind: "task", Tool: "file_write", Parameters: json.RawMessage(args)}}}
	flow, err := store.Create(t.Context(), owner, "create", d)
	if err != nil {
		t.Fatal(err)
	}
	publication, err := store.Publish(t.Context(), owner, flow.ID, flow.Revision, automation.Grant{Enabled: true, Model: d.Model, WorkingDirectory: d.WorkingDirectory, Tools: []string{"file_write"}, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: meta.NamespacePublicID, App: meta.FloeApp, Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	current, err := store.CreateRun(t.Context(), owner, flow.ID, "run", publication.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	engine := &automation.Engine{Store: store, Executor: AutomationExecutor{Service: svc}}
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	for current.Status != "completed" {
		if err = engine.Step(ctx, owner, current.ID); err != nil {
			t.Fatal(err)
		}
		current, err = store.Run(ctx, owner, current.ID)
		if err != nil {
			t.Fatal(err)
		}
		if current.Status == "failed" {
			if changed {
				break
			}
			t.Fatalf("canonical execution failed: %+v", current.Attempts)
		}
		select {
		case <-ctx.Done():
			t.Fatalf("timeout: %+v", current)
		case <-time.After(15 * time.Millisecond):
		}
	}
	attempt := current.Attempts[0]
	// The same launch receipt must not change its creation settings or rerun tools.
	replayed, replayErr := (AutomationExecutor{Service: svc}).Start(t.Context(), owner, current, attempt)
	if replayErr != nil || replayed != attempt.ThreadID {
		t.Fatalf("replayed attempt: %q %v", replayed, replayErr)
	}
	thread, err := svc.GetThread(t.Context(), meta, attempt.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	if thread.WorkingDir != attempt.Directory || thread.WorkingDir == d.WorkingDirectory {
		t.Fatal("execution did not use its attempt cwd")
	}
	data, err := os.ReadFile(filepath.Join(thread.WorkingDir, "intermediate.txt"))
	if changed {
		if !os.IsNotExist(err) || current.Status != "failed" || attempt.FixedInvocation != nil {
			t.Fatal("changed arguments reached the effect boundary", current.Status, attempt, err)
		}
		return
	}
	if err != nil || string(data) != "retained intermediate evidence" {
		t.Fatal("run file missing", string(data), err)
	}
	var result struct {
		ToolName   string `json:"tool_name"`
		Status     string `json:"status"`
		Arguments  string `json:"arguments"`
		ResultFile string `json:"result_file"`
	}
	if json.Unmarshal(attempt.Result, &result) != nil || result.ToolName != "file_write" || result.Status != "success" {
		t.Fatal("model claim replaced canonical effect receipt", string(attempt.Result))
	}
	retained, err := os.ReadFile(filepath.Join(current.Directory, result.ResultFile))
	if err != nil || !strings.Contains(string(retained), "retained intermediate evidence") {
		t.Fatal("complete canonical receipt not retained", err)
	}
	mu.Lock()
	requestText := captured
	mu.Unlock()
	if !strings.Contains(requestText, current.Directory) || !strings.Contains(requestText, "references.json") || !strings.Contains(requestText, "Editorial guidance") {
		t.Fatal("workspace/reference absent at final model boundary")
	}
	view, err := svc.threadRuntime.View(ctx, identity.ThreadID(attempt.ThreadID))
	if err != nil || view.Context == nil || view.Context.ModelContext == nil || view.Context.ModelContext.UsedAt == nil {
		t.Fatal("missing canonical context receipt", err)
	}
}

func TestAutomationDesignerReopenRetainsBoundThreadSettings(t *testing.T) {
	opts := encodingIntegrationOptions(t, "http://127.0.0.1:1", &encodingComputerExecutor{})
	store, err := automation.Open(filepath.Join(t.TempDir(), "workflow.sqlite"))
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
	owner, err := automation.OwnerFromSession(meta)
	if err != nil {
		t.Fatal(err)
	}
	d := automation.Definition{Format: automation.FlowFormat, Title: "Original", Goal: "Design arbitrary work", Model: "openai/gpt-5-mini", WorkingDirectory: opts.AgentHomeDir, MaxConcurrent: 1, TimeoutSeconds: 60}
	flow, err := store.Create(t.Context(), owner, "designer", d)
	if err != nil {
		t.Fatal(err)
	}
	first, err := svc.PrepareAutomationDesigner(t.Context(), meta, flow.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err = svc.SetThreadPermissionType(t.Context(), meta, first.ThreadID, string(FlowerPermissionFullAccess)); err != nil {
		t.Fatal(err)
	}
	if first.ProjectDir != "" || first.WorkingDir == opts.AgentHomeDir {
		t.Fatal("designer inherited a project directory")
	}
	settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, first.ThreadID)
	if err != nil || settings.WorkingDir != "" {
		t.Fatal("a project directory was persisted", err)
	}
	admitted, err := svc.workspaceForAdmission(t.Context(), meta, SendUserTurnRequest{ThreadID: first.ThreadID, Options: RunOptions{PermissionType: string(FlowerPermissionFullAccess)}})
	if err != nil {
		t.Fatal(err)
	}
	facts := collectPromptEnvironmentFacts(admitted, FlowerPermissionFullAccess)
	if facts.WorkingDir != first.WorkingDir || facts.AgentHomeDir != "" || len(facts.FilesystemRoots) != 1 || facts.FilesystemRoots[0].Path != first.WorkingDir {
		t.Fatal("ambient workspace in model context", facts)
	}
	for _, tool := range []string{"terminal_exec", "computer_exec", "subagent_manage"} {
		if err := admitted.authorizeAutomationTool(t.Context(), tool); err == nil {
			t.Fatal("designer allowed unconfined tool", tool)
		}
	}
	d.Title = "Revised workflow"
	if _, err = store.Save(t.Context(), owner, flow.ID, flow.Revision, d); err != nil {
		t.Fatal(err)
	}
	next, err := svc.PrepareAutomationDesigner(t.Context(), meta, flow.ID)
	if err != nil || next.ThreadID != first.ThreadID {
		t.Fatal("bound designer replaced or rejected", err)
	}
}

func TestAutomationDesignerSubmissionBindsPendingComposerAndAttachments(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "design", "Ready to design the workflow.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	store, err := automation.Open(filepath.Join(t.TempDir(), "workflow.sqlite"))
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
	flow, err := store.Create(t.Context(), owner, "pending-designer", automation.Definition{Format: automation.FlowFormat, Title: "Pending starter", Goal: "Design", Model: "openai/gpt-5-mini", WorkingDirectory: opts.AgentHomeDir, MaxConcurrent: 1, TimeoutSeconds: 60})
	if err != nil {
		t.Fatal(err)
	}
	requestID := "first-designer-submission"
	uploadOwner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	scope, err := svc.CreateUploadStagingScope(t.Context(), uploadOwner, requestID)
	if err != nil {
		t.Fatal(err)
	}
	content, name := "Reference for the pending workflow.", "reference.txt"
	upload, err := svc.SaveUpload(t.Context(), SaveUploadRequest{Owner: uploadOwner, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Reader: strings.NewReader(content), DisplayName: name, UploadRequestID: "designer-reference", ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(content))), ExpectedSizeBytes: int64(len(content)), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
	if err != nil {
		t.Fatal(err)
	}
	req := SendUserTurnRequest{StorageGeneration: svc.StorageGeneration(), Create: &CreateThreadRequest{ClientRequestID: requestID}, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Input: RunInput{Text: "Use this reference", Attachments: []RunAttachmentIn{{AttachmentID: upload.AttachmentID}}}}
	other := *meta
	other.UserPublicID = "another-user"
	if _, err = svc.SendAutomationDesignerTurn(t.Context(), &other, flow.ID, req); !errors.Is(err, automation.ErrNotFound) {
		t.Fatalf("cross-owner: %v", err)
	}
	bad := req
	bad.StorageGeneration = "stale"
	if _, err = svc.SendAutomationDesignerTurn(t.Context(), meta, flow.ID, bad); !errors.Is(err, ErrFlowerStorageRestored) {
		t.Fatalf("stale generation: %v", err)
	}
	if _, err = store.ThreadForWork(t.Context(), owner, flow.ID, "", ""); !errors.Is(err, automation.ErrNotFound) {
		t.Fatalf("rejected preview created a designer: %v", err)
	}
	first, err := svc.SendAutomationDesignerTurn(t.Context(), meta, flow.ID, req)
	if err != nil {
		t.Fatal(err)
	}
	bound, err := store.ThreadForWork(t.Context(), owner, flow.ID, "", "")
	if err != nil || bound != first.ThreadID {
		t.Fatalf("designer binding: %s %+v %v", bound, first, err)
	}
	if _, err = svc.OpenCanonicalLiveAttachmentForTurn(t.Context(), uploadOwner, first.ThreadID, first.TurnID, upload.AttachmentID); err != nil {
		t.Fatalf("reference missing: %v", err)
	}
	again, err := svc.SendAutomationDesignerTurn(t.Context(), meta, flow.ID, req)
	if err != nil || again.TurnID != first.TurnID {
		t.Fatalf("duplicate admission: %+v %v", again, err)
	}
	changed := req
	changed.Input.Text = "Different request"
	if _, err = svc.SendAutomationDesignerTurn(t.Context(), meta, flow.ID, changed); !errors.Is(err, ErrTurnIdempotencyConflict) {
		t.Fatalf("changed replay: %v", err)
	}
	continuation, err := svc.SendAutomationDesignerTurn(t.Context(), meta, flow.ID, SendUserTurnRequest{StorageGeneration: svc.StorageGeneration(), ClientRequestID: "designer-followup", Input: RunInput{Text: "Continue refining"}})
	if err != nil || continuation.ThreadID != bound {
		t.Fatalf("continuation: %+v %v", continuation, err)
	}
}
