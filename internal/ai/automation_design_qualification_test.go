package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

// Explicit real-provider acceptance of the same bound design surface used by the canvas.
func TestE2E_AutomationRealProviderDesignEditRestart(t *testing.T) {
	if os.Getenv("REDEVEN_AUTOMATION_DESIGN_MODEL_E2E") != "1" {
		t.Skip("explicit real-provider qualification")
	}
	root := os.Getenv("REDEVEN_AUTOMATION_DESIGN_REPORT_DIR")
	if root == "" {
		t.Fatal("fresh report directory required")
	}
	if err := os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	profile := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	originals := map[string][32]byte{}
	for _, name := range []string{"config.json", "secrets.json"} {
		data, err := os.ReadFile(filepath.Join(profile, name))
		if err != nil {
			t.Fatal(err)
		}
		originals[name] = sha256.Sum256(data)
	}
	t.Cleanup(func() {
		for name, digest := range originals {
			data, err := os.ReadFile(filepath.Join(profile, name))
			if err != nil || sha256.Sum256(data) != digest {
				t.Errorf("source profile changed: %s", name)
			}
		}
	})
	provider, model, key := loadPromptQualificationProfile(t)
	provider.ModelSelection = nil
	provider.Models = []config.AIProviderModel{model}
	modelID := provider.ID + "/" + model.ModelName
	home := filepath.Join(root, "home")
	if err := os.Mkdir(home, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "workflows.sqlite")
	store, err := automation.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if store != nil {
			_ = store.Close()
		}
	}()
	meta := testSendTurnMeta()
	meta.FloeApp = "com.floegence.redeven.agent"
	owner, err := automation.OwnerFromSession(meta)
	if err != nil {
		t.Fatal(err)
	}
	flow, err := store.Create(t.Context(), owner, "design", automation.Definition{Format: automation.FlowFormat, Title: "Untitled workflow", Goal: "Define the work to automate", Model: modelID, WorkingDirectory: home, MaxConcurrent: 3, TimeoutSeconds: 300, Nodes: []automation.Node{}})
	if err != nil {
		t.Fatal(err)
	}
	opts := Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: filepath.Join(root, "runtime"), AgentHomeDir: home, Shell: "/bin/sh", Automation: store, Config: &config.AIConfig{CurrentModelID: modelID, Providers: []config.AIProvider{provider}}, ResolveProviderAPIKey: func(id string) (string, bool, error) { return key, id == provider.ID, nil }, ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 2 * time.Minute, FirstOutputTimeout: time.Minute, IdleTimeout: time.Minute}}
	opts.AutomationAuthorize = func(ctx context.Context, o automation.Owner, r automation.Run) (*session.Meta, error) {
		grant, e := store.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
		if o != owner || e != nil || !grant.Enabled || !grant.ExpiresAt.After(time.Now()) {
			return nil, automation.ErrUnauthorized
		}
		delegated := *meta
		delegated.ChannelID, delegated.SessionKind = "", "automation"
		return &delegated, nil
	}
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if svc != nil {
			_ = svc.Close()
		}
	}()
	thread, err := svc.PrepareAutomationDesigner(t.Context(), meta, flow.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.SetThreadPermissionType(t.Context(), meta, thread.ThreadID, string(FlowerPermissionFullAccess)); err != nil {
		t.Fatal(err)
	}
	report := map[string]any{"model": model.ModelName, "thread_id": thread.ThreadID, "workflow_id": flow.ID}
	defer func() {
		report["passed"] = !t.Failed()
		data, _ := json.MarshalIndent(report, "", "  ")
		_ = os.WriteFile(filepath.Join(root, "report.json"), data, 0600)
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 12*time.Minute)
	defer cancel()
	send := func(id, text string, mutate bool) {
		t.Helper()
		tools := []string{"skill_use", "automation_read_schema", "automation_read_definition", "content_read", "tool_output_search"}
		if mutate {
			tools = append(tools, "automation_edit_definition")
		}
		receipt, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{StorageGeneration: svc.StorageGeneration(), ThreadID: thread.ThreadID, ClientRequestID: id, Input: RunInput{Text: text}, Options: RunOptions{PermissionType: string(FlowerPermissionFullAccess), NoUserInteraction: true, MaxOutputTokens: 8000, ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelOff}, ToolAllowlist: tools}})
		if err != nil {
			t.Fatal(err)
		}
		ticker := time.NewTicker(250 * time.Millisecond)
		defer ticker.Stop()
		for {
			detail, err := svc.GetFlowerThreadDetail(ctx, meta, thread.ThreadID)
			if err != nil {
				t.Fatal(err)
			}
			report[id+"_last_detail"] = detail
			if detail.Current.TurnID.String() == receipt.TurnID && detail.Current.Activity == flruntime.ThreadActivityIdle && detail.Current.LastOutcome != nil {
				results := qualificationCanonicalResults(t, ctx, svc, detail)
				report[id] = results
				if detail.Current.Context != nil {
					report[id+"_usage"] = detail.Current.Context.UsageTotals
				}
				t.Logf("%s: %d tool receipts", id, len(results))
				if *detail.Current.LastOutcome != flruntime.TurnOutcomeCompleted {
					t.Fatalf("%s outcome %s", id, *detail.Current.LastOutcome)
				}
				raw, _ := json.Marshal(detail.Current.Context)
				if !strings.Contains(string(raw), "automation.design") {
					t.Fatal("missing design work profile at model boundary")
				}
				return
			}
			select {
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			case <-ticker.C:
			}
		}
	}
	send("minimal", "When I start this workflow manually, write today's date to a text file named date.txt.", true)
	minimal, err := store.Get(ctx, owner, flow.ID)
	if err != nil {
		t.Fatal(err)
	}
	counts := map[string]int{}
	for _, node := range minimal.Definition.Nodes {
		counts[node.Kind]++
	}
	if counts["trigger"] != 1 || counts["task"] != 1 || len(minimal.Definition.Nodes) != 2 || len(minimal.Definition.Validate()) != 0 {
		t.Fatalf("single deliverable acquired unnecessary steps or is not ready: %+v", minimal.Definition.Nodes)
	}
	report["minimal_draft"] = minimal
	send("create", "Replace the current workflow with a format 2 draft titled Evidence review, goal Inspect user-provided targets and create files. Keep the current model, working and output directories, concurrency and timeout. Use exactly three top-level nodes: start (manual trigger), inspect (parallel block depending on start, concurrency 2, static items alpha and beta), finish (task depending on inspect). The inspect block must contain two task steps read then verify, where verify depends on read. Tasks should use Flower instructions, no fixed tools. Read should save observed data in the run directory; verify reads those files; finish produces any chosen document in outputs and reports its path. Attach a shared fixed text reference named Editorial guidance: Separate observed facts from uncertainty. This is draft design only. Do not publish, enable triggers, run work, or ask questions. Save with the exact read revision and verify it.", true)
	first, err := store.Get(ctx, owner, flow.ID)
	if err != nil {
		t.Fatal(err)
	}
	if first.Definition.Format != automation.FlowFormat || first.Definition.Title != "Evidence review" || len(first.Definition.Nodes) != 3 || len(first.Definition.References) != 1 || len(first.Definition.Validate()) != 0 {
		t.Fatalf("invalid designed workflow: %+v", first.Definition)
	}
	var block *automation.Node
	for i := range first.Definition.Nodes {
		if first.Definition.Nodes[i].ID == "inspect" {
			block = &first.Definition.Nodes[i]
		}
	}
	if block == nil || block.Kind != "parallel" || len(block.Steps) != 2 || len(block.Items) != 2 || len(block.Steps[1].DependsOn) != 1 {
		t.Fatal("missing multistep parallel block")
	}
	if first.PublishedVersion != 0 || len(first.TriggerStates) != 0 {
		t.Fatal("design granted execution")
	}
	report["created"] = first
	send("edit", "Read the current workflow. Change only its title to Evidence review revised. Preserve every other field and all node IDs, nested steps, references, settings and directories exactly. Save with the current revision, then verify. Do not publish or run.", true)
	second, err := store.Get(ctx, owner, flow.ID)
	if err != nil {
		t.Fatal(err)
	}
	expected := first.Definition
	expected.Title = "Evidence review revised"
	if second.Revision <= first.Revision || !reflect.DeepEqual(second.Definition, expected) {
		t.Fatal("edit changed unrelated workflow fields")
	}
	report["edited"] = second
	restart := func() {
		t.Helper()
		if err := svc.Close(); err != nil {
			t.Fatal(err)
		}
		svc = nil
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
		store = nil
		store, err = automation.Open(path)
		if err != nil {
			t.Fatal(err)
		}
		opts.Automation = store
		svc, err = NewService(opts)
		if err != nil {
			t.Fatal(err)
		}
	}
	restart()
	restored, err := svc.PrepareAutomationDesigner(ctx, meta, flow.ID)
	if err != nil || restored.ThreadID != thread.ThreadID {
		t.Fatal("lost bound designer", err)
	}
	send("restart", "Read the current workflow and report its title and nested steps. Do not change anything.", false)
	latest, err := store.Get(ctx, owner, flow.ID)
	if err != nil || !reflect.DeepEqual(latest, second) {
		t.Fatal("readonly restart changed draft", err)
	}
	report["restart_verified"] = true
	send("delivery", "Replace the whole draft with a manual workflow titled Ticket receipt. Keep the current model. Use exactly one manual trigger and one Flower task without a fixed tool. Remove the old shared references. Accept an object with a required string field ticket as workflow input. Instruct the task to read that input with automation_read_context, write only the exact ticket value to outputs/receipt.txt in the run workspace using file_write, present it via file_present and submit the run-relative path with automation_submit_result. Save and verify the draft only.", true)
	draft, err := store.Get(ctx, owner, flow.ID)
	if err != nil || draft.Revision <= latest.Revision || draft.PublishedVersion != 0 || len(draft.Definition.Nodes) != 2 || len(draft.Definition.References) != 0 || len(draft.Definition.InputSchema) == 0 || draft.Definition.Title != "Ticket receipt" {
		t.Fatalf("delivery draft: %+v %v", draft, err)
	}
	send("rename", "Change the requested file name from receipt.txt to ticket.txt everywhere in this draft. Keep all other requirements, workflow title, node IDs and settings. Verify the saved draft. Do not publish or run.", true)
	final, err := store.Get(ctx, owner, flow.ID)
	if err != nil || final.Revision <= draft.Revision || final.PublishedVersion != 0 || len(final.Definition.Nodes) != 2 || final.Definition.Title != draft.Definition.Title || !reflect.DeepEqual(final.Definition.InputSchema, draft.Definition.InputSchema) {
		t.Fatalf("renamed draft: %+v %v", final, err)
	}
	for i, n := range final.Definition.Nodes {
		if n.ID != draft.Definition.Nodes[i].ID || n.Kind != draft.Definition.Nodes[i].Kind || n.Tool != "" || n.Kind == "task" && !strings.Contains(n.Instruction, "ticket.txt") {
			t.Fatalf("unexpected edited step: %+v", n)
		}
	}
	report["publication_draft"] = final
	// Publication is a distinct user action. Pass the exact saved revision to the store.
	allowed := []string{"file_read", "file_write", "file_present"}
	if err := svc.ValidateAutomationPublication(ctx, meta, final.Definition, allowed); err != nil {
		t.Fatal(err)
	}
	pub, err := store.Publish(ctx, owner, flow.ID, final.Revision, automation.Grant{Enabled: true, Model: modelID, Tools: allowed, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: meta.NamespacePublicID, App: meta.FloeApp, Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	deliveries := map[string]string{}
	for i := range 2 {
		ticket := fmt.Sprintf("T-%d-%d", i, time.Now().UnixNano())
		input, _ := json.Marshal(map[string]string{"ticket": ticket})
		r, err := store.CreateRunWithInput(ctx, owner, flow.ID, ticket, pub.Version, "live", time.Now(), "", input)
		if err != nil {
			t.Fatal(err)
		}
		r = waitForQualificationRun(t, ctx, svc, store, owner, r)
		if r.Status != "completed" {
			t.Fatalf("delivery %s: %+v", r.Status, r.Attempts)
		}
		deliveries[r.ID] = ticket
	}
	restart()
	for id, ticket := range deliveries {
		r, err := store.Run(ctx, owner, id)
		if err != nil {
			t.Fatal(err)
		}
		files, err := svc.AutomationPresentations(ctx, meta, r)
		if err != nil || len(files) != 1 || files[0].Path != "outputs/ticket.txt" {
			t.Fatalf("canvas files: %+v %v", files, err)
		}
		var threadID string
		for _, a := range r.Attempts {
			if a.NodeID == files[0].NodeID {
				threadID = a.ThreadID
			}
		}
		f, err := svc.OpenTaskFile(ctx, meta, threadID, filepath.Join(r.Directory, files[0].Path), false)
		if err != nil {
			t.Fatal(err)
		}
		content, err := io.ReadAll(io.LimitReader(f, 1024))
		f.Close()
		if err != nil || strings.TrimSpace(string(content)) != ticket {
			t.Fatalf("wrong delivered file for %s: %q %v", id, content, err)
		}
		t.Logf("reopened delivery %s %s %x", id, files[0].Path, sha256.Sum256(content))
	}
	if len(deliveries) != 2 {
		t.Fatal("distinct inputs shared a run")
	}
	report["verified_deliveries"] = len(deliveries)
}
