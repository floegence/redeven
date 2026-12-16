package ai

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func TestAutomationManagedOutputsCanonicalDeliveryAndRelocation(t *testing.T) {
	const taskModel = "gpt-6.2-sol"
	var calls atomic.Int32
	var output string
	png := imageReadFixture(t, "png")
	prepared, _, e := prepareModelImage(t.Context(), ContentPart{Type: "image", MimeType: "image/png", FileURI: "data:image/png;base64," + base64.StdEncoding.EncodeToString(png)})
	if e != nil {
		t.Fatal(e)
	}
	native, e := modelImageBytes(prepared)
	if e != nil {
		t.Fatal(e)
	}
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		switch calls.Add(1) {
		case 1:
			var request struct {
				Model     string
				Reasoning struct{ Effort string }
				Input     json.RawMessage
				Tools     []struct {
					Name, Description string
					Parameters        json.RawMessage
				}
			}
			if e := json.NewDecoder(req.Body).Decode(&request); e != nil || request.Model != taskModel || request.Reasoning.Effort != "low" || !strings.Contains(string(request.Input), "chart.png") || !strings.Contains(string(request.Input), "Linked context file") {
				t.Errorf("incorrect node admission: model=%s reasoning=%s contains attachment=%t error=%v", request.Model, request.Reasoning.Effort, strings.Contains(string(request.Input), "chart.png"), e)
			}
			var present string
			for _, tool := range request.Tools {
				if tool.Name == "file_present" {
					present = tool.Description + string(tool.Parameters)
				}
			}
			if strings.Count(present, "outputs/") < 2 || strings.Contains(present, "scratch") {
				t.Errorf("wrong execution output contract: %s", present)
			}
			location := regexp.MustCompile(`/[^"\\\s]+/inputs/reference_[a-zA-Z0-9_-]+`).FindString(string(request.Input))
			args, _ := json.Marshal(map[string]string{"file_path": location})
			writeEncodingIntegrationCall(w, "image_read", "read-chart", string(args))
		case 2:
			body, e := io.ReadAll(req.Body)
			if e != nil || !strings.Contains(string(body), `"type":"input_image"`) || !strings.Contains(string(body), base64.StdEncoding.EncodeToString(native)) {
				var request struct {
					Input []struct {
						CallID string `json:"call_id"`
						Output string
					}
				}
				_ = json.Unmarshal(body, &request)
				for _, item := range request.Input {
					if item.CallID == "read-chart" {
						t.Logf("image read receipt: %.1500s", item.Output)
					}
				}
				t.Error("linked PNG did not reach the provider as the expected native image")
			}
			args, _ := json.Marshal(map[string]any{"file_path": output, "content": "<h1>Managed report</h1>"})
			writeEncodingIntegrationCall(w, "file_write", "write-report", string(args))
		case 3:
			args, _ := json.Marshal(map[string]any{"file_path": output, "title": "Report"})
			writeEncodingIntegrationCall(w, "file_present", "present-report", string(args))
		case 4:
			writeEncodingIntegrationCall(w, "automation_submit_result", "result", `{"result_json":"{\"files\":[\"outputs/report.html\"]}"}`)
		default:
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Report delivered.")
		}
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	model, ok := config.AIModelCatalogEntry("openai", taskModel)
	if !ok {
		t.Fatalf("missing reviewed model %s", taskModel)
	}
	opts.Config.CurrentModelID = "openai/" + taskModel
	opts.Config.Providers[0].Models = []config.AIProviderModel{model, {ModelName: "gpt-6.2-astra"}}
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
	d := automation.Definition{Format: 2, Title: "Report", Goal: "Create a report", Model: "openai/gpt-6.2-astra", ReasoningLevel: "high", WorkingDirectory: opts.AgentHomeDir, MaxConcurrent: 1, TimeoutSeconds: 60, Nodes: []automation.Node{{ID: "work", Kind: "task", Title: "Work", Instruction: "Write and present a report.", Model: "openai/" + taskModel, ReasoningLevel: "low"}}}
	chart := filepath.Join(opts.AgentHomeDir, "chart.png")
	if e := os.WriteFile(chart, png, 0600); e != nil {
		t.Fatal(e)
	}
	d.Attachments = []automation.Reference{{ID: "chart", Kind: "file", Mode: "fixed", Label: "chart.png", Value: chart}}
	d.Nodes[0].AttachmentIDs = []string{"chart"}
	if e := svc.ValidateAutomationPublication(t.Context(), meta, d, []string{"file_present", "file_write"}); e != nil {
		t.Fatal(e)
	}
	bad := d
	bad.Nodes = append([]automation.Node{}, d.Nodes...)
	bad.Nodes[0].ReasoningLevel = "unsupported"
	if e := svc.ValidateAutomationPublication(t.Context(), meta, bad, nil); e == nil {
		t.Fatal("accepted unsupported task reasoning")
	}
	workflow, err := store.Create(t.Context(), owner, "report", d)
	if err != nil {
		t.Fatal(err)
	}
	published, err := store.Publish(t.Context(), owner, workflow.ID, workflow.Revision, automation.Grant{Enabled: true, Model: d.Model, WorkingDirectory: d.WorkingDirectory, Tools: []string{"file_write", "file_present", "image_read"}, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: meta.NamespacePublicID, App: meta.FloeApp, Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	current, err := store.CreateRun(t.Context(), owner, workflow.ID, "report-run", published.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	output = filepath.Join(current.Directory, "outputs", "report.html")
	if err := os.Remove(chart); err != nil {
		t.Fatal(err)
	}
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
	view, err := svc.GetThread(t.Context(), meta, thread)
	if err != nil || view.WorkingDir != current.Attempts[0].Directory || view.ProjectDir != "" {
		t.Fatalf("attempt workspace: %+v, %v", view, err)
	}
	presentations, err := svc.AutomationPresentations(t.Context(), meta, current)
	if err != nil || len(presentations) != 1 || presentations[0].Path != "outputs/report.html" || presentations[0].NodeID != "work" || presentations[0].Title != "Report" {
		t.Fatalf("canvas receipts: %+v %v", presentations, err)
	}
	other := current
	other.ID = "another-run"
	if got, e := svc.AutomationPresentations(t.Context(), meta, other); e != nil || len(got) != 0 {
		t.Fatalf("foreign delivery projected: %+v %v", got, e)
	}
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
	if err := worker.bindAutomationWorkspace(t.Context()); err != nil {
		t.Fatal(err)
	}
	attemptFile := filepath.Join(worker.workingDir, "draft.txt")
	if err := os.WriteFile(attemptFile, []byte("draft"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := worker.presentFile(t.Context(), attemptFile, ""); err == nil || tools.ClassifyError(err).Code != tools.ErrorCodeInvalidPath || tools.ClassifyError(err).Meta["reason"] != "automation_output_required" {
		t.Fatalf("attempt delivery: %v", err)
	}
	outside := filepath.Join(svc.agentHomeDir, "unselected.txt")
	if err := os.WriteFile(outside, []byte("private"), 0600); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(worker.workingDir, "link")
	if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}
	for _, target := range []string{outside, link} {
		if _, err := worker.toolFileRead(t.Context(), FileReadArgs{FilePath: target}); err == nil {
			t.Fatal("unselected source was readable")
		}
		if _, err := worker.toolFileWrite(t.Context(), FileWriteArgs{FilePath: target, Content: "changed"}); err == nil {
			t.Fatal("unselected source was writable")
		}
	}
	if _, err := worker.toolFileWrite(t.Context(), FileWriteArgs{FilePath: filepath.Join(current.Directory, "inputs", "input.json"), Content: "changed"}); err == nil {
		t.Fatal("captured input was writable")
	}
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
