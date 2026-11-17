package ai

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/session"
)

func TestAutomationManagedOutputsCanonicalDeliveryAndRelocation(t *testing.T) {
	var calls atomic.Int32
	var output string
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		switch calls.Add(1) {
		case 1:
			args, _ := json.Marshal(map[string]any{"file_path": output, "content": "<h1>Managed report</h1>"})
			writeEncodingIntegrationCall(w, "file_write", "write-report", string(args))
		case 2:
			args, _ := json.Marshal(map[string]any{"file_path": output, "title": "Report"})
			writeEncodingIntegrationCall(w, "file_present", "present-report", string(args))
		case 3:
			writeEncodingIntegrationCall(w, "automation_submit_result", "result", `{"result_json":"{\"files\":[\"outputs/report.html\"]}"}`)
		default:
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Report delivered.")
		}
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	// The managed Environment is deliberately outside the authorized project/Home.
	store, err := automation.Open(filepath.Join(opts.StateDir, "apps", "automation", "workflows.sqlite"))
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
	opts.AutomationAuthorize = func(context.Context, automation.Owner, automation.Run) (*session.Meta, error) { return meta, nil }
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	d := automation.Definition{Format: 2, Title: "Report", Goal: "Create a report", Model: "openai/gpt-5-mini", WorkingDirectory: opts.AgentHomeDir, MaxConcurrent: 1, TimeoutSeconds: 60, Nodes: []automation.Node{{ID: "work", Kind: "task", Title: "Work", Instruction: "Write and present a report."}}}
	workflow, err := store.Create(t.Context(), owner, "report", d)
	if err != nil {
		t.Fatal(err)
	}
	published, err := store.Publish(t.Context(), owner, workflow.ID, workflow.Revision, automation.Grant{Enabled: true, Model: d.Model, WorkingDirectory: d.WorkingDirectory, Tools: []string{"file_write", "file_present"}, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: meta.NamespacePublicID, App: meta.FloeApp, Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	current, err := store.CreateRun(t.Context(), owner, workflow.ID, "report-run", published.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	output = filepath.Join(current.Directory, "outputs", "report.html")
	engine := automation.Engine{Store: store, Executor: AutomationExecutor{Service: svc}}
	deadline := time.Now().Add(20 * time.Second)
	for current.Status != "completed" && time.Now().Before(deadline) {
		if err = engine.Step(t.Context(), owner, current.ID); err != nil {
			t.Fatal(err)
		}
		current, err = store.Run(t.Context(), owner, current.ID)
		if err != nil || current.Status == "failed" {
			t.Fatalf("run failed: %+v %v", current, err)
		}
		time.Sleep(10 * time.Millisecond)
	}
	if current.Status != "completed" {
		t.Fatalf("run did not finish: %+v", current)
	}
	thread := current.Attempts[0].ThreadID
	check := func(path string) {
		t.Helper()
		file, err := svc.OpenTaskFile(t.Context(), meta, thread, path, false)
		if err != nil {
			t.Fatal(err)
		}
		defer file.Close()
		bytes, err := io.ReadAll(file)
		if err != nil || string(bytes) != "<h1>Managed report</h1>" {
			t.Fatal(string(bytes), err)
		}
		files, err := svc.GetTaskFiles(t.Context(), meta, thread, "")
		if err != nil || len(files.Files) != 1 || files.Files[0].Status != "available" {
			t.Fatalf("delivered files: %+v %v", files, err)
		}
	}
	check(output)
	worker := &run{stateDir: svc.stateDir, threadID: thread, agentHomeDir: svc.agentHomeDir, workingDir: svc.agentHomeDir, scope: svc.scope, sessionMeta: meta, host: runHostCapabilities{automation: store, authorityThreadID: thread}}
	scoped, err := worker.runPathScope()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := scoped.ResolveTargetPath(filepath.Join(filepath.Dir(current.Directory), "another-run", "outputs", "report.html")); err == nil {
		t.Fatal("sibling run exposed")
	}
	space, err := worker.prepareTaskFiles()
	if err != nil {
		t.Fatal(err)
	}
	temporary := filepath.Join(space.Scratch, "temporary.txt")
	if err := os.WriteFile(temporary, []byte("temporary"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := worker.presentFile(t.Context(), temporary, ""); err == nil {
		t.Fatal("scratch presented as final")
	}
	foreign := *meta
	foreign.UserPublicID = "foreign"
	if _, err := svc.OpenTaskFile(t.Context(), &foreign, thread, output, false); err == nil {
		t.Fatal("foreign owner read output")
	}
	if _, _, _, err := openAutomationOutput(t.Context(), store, meta, thread, filepath.Join(current.Directory, "inputs/input.json")); err == nil {
		t.Fatal("input accepted as delivery")
	}
	// Read-side remapping preserves canonical old tool results after an offline move.
	previous := current.Directory
	moved := filepath.Join(filepath.Dir(previous), "relocated-"+current.ID)
	if err := os.Rename(previous, moved); err != nil {
		t.Fatal(err)
	}
	current, err = store.UpdateRun(t.Context(), owner, current.ID, func(r *automation.Run) error { r.PreviousDirectory = previous; r.Directory = moved; return nil })
	if err != nil {
		t.Fatal(err)
	}
	check(output)
	files, err := svc.GetTaskFiles(t.Context(), meta, thread, "")
	if err != nil || !strings.HasPrefix(files.Files[0].FilePath, moved) {
		t.Fatal(files, err)
	}
	// Temporary-file cleanup has a different owner and cannot remove the report.
	if err := svc.CleanTaskFiles(t.Context(), meta, thread); err != nil {
		t.Fatal(err)
	}
	check(output)
}
