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
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/tessiven"
)

// Opt-in real-provider qualification of the canonical canvas/profile boundary.
// The product browser runner separately qualifies navigation and process restart.
func TestE2E_TessivenRealProviderCreateEditRestart(t *testing.T) {
	if os.Getenv("REDEVEN_TESSIVEN_MODEL_E2E") != "1" {
		t.Skip("explicit real-provider qualification")
	}
	root := os.Getenv("REDEVEN_TESSIVEN_MODEL_REPORT_DIR")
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
		for name, hash := range originals {
			data, err := os.ReadFile(filepath.Join(profile, name))
			if err != nil || sha256.Sum256(data) != hash {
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
	libraryPath := filepath.Join(root, "canvases.sqlite")
	library, err := tessiven.Open(libraryPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if library != nil {
			_ = library.Close()
		}
	}()
	opts := Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: filepath.Join(root, "runtime"), AgentHomeDir: home, Shell: "/bin/sh", Tessiven: library, Config: &config.AIConfig{CurrentModelID: modelID, Providers: []config.AIProvider{provider}}, ResolveProviderAPIKey: func(id string) (string, bool, error) { return key, id == provider.ID, nil }, ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 2 * time.Minute, FirstOutputTimeout: time.Minute, IdleTimeout: time.Minute}}
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if svc != nil {
			_ = svc.Close()
		}
	}()
	meta := testSendTurnMeta()
	report := map[string]any{"real_model": true, "model": model.ModelName, "browser_verified": false, "runtime_management_verified": false}
	defer func() {
		report["passed"] = !t.Failed()
		data, _ := json.MarshalIndent(report, "", "  ")
		_ = os.WriteFile(filepath.Join(root, "report.json"), data, 0600)
	}()
	canvas, err := library.Create(t.Context(), "review-canvas", "Review canvas")
	if err != nil {
		t.Fatal(err)
	}
	report["canvas_id"] = canvas.Canvas.ID
	thread, err := svc.CreateThreadWithOptions(t.Context(), meta, CreateThreadRequest{ClientRequestID: "review-thread", Title: "Review canvas", ModelID: modelID, WorkingDir: new(home), PermissionType: config.AIPermissionFullAccess, TessivenCanvasID: canvas.Canvas.ID})
	if err != nil {
		t.Fatal(err)
	}
	report["thread_id"] = thread.ThreadID
	ctx, cancel := context.WithTimeout(t.Context(), 6*time.Minute)
	defer cancel()
	send := func(id, text string, mutate bool) *FlowerThreadDetail {
		t.Helper()
		allowed := []string{"content_read", "tool_output_search", "skill_use", "tessiven_read_schema", "tessiven_read_canvas", "tessiven_list_versions", "tessiven_validate_canvas", "tessiven_search_canvas"}
		if mutate {
			allowed = append(allowed, "tessiven_save_canvas", "tessiven_edit_canvas")
		}
		receipt, e := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{StorageGeneration: svc.StorageGeneration(), ThreadID: thread.ThreadID, ClientRequestID: id, Input: RunInput{Text: text}, Options: RunOptions{NoUserInteraction: true, MaxOutputTokens: 6000, ReasoningSelection: config.AIReasoningSelection{Level: config.AIReasoningLevelOff}, ToolAllowlist: allowed}})
		if e != nil {
			t.Fatal(e)
		}
		ticker := time.NewTicker(250 * time.Millisecond)
		defer ticker.Stop()
		for {
			detail, e := svc.GetFlowerThreadDetail(ctx, meta, thread.ThreadID)
			if e != nil {
				t.Fatal(e)
			}
			if detail.Current.TurnID.String() == receipt.TurnID && detail.Current.Activity == flruntime.ThreadActivityIdle && detail.Current.LastOutcome != nil {
				report[id] = detail
				results := qualificationCanonicalResults(t, ctx, svc, detail)
				report[id+"_receipts"] = results
				if *detail.Current.LastOutcome != flruntime.TurnOutcomeCompleted {
					t.Fatalf("%s outcome %s", id, *detail.Current.LastOutcome)
				}
				if len(results) == 0 {
					t.Fatal("no canonical tool receipts")
				}
				mc := detail.Current.Context
				if mc == nil || mc.ModelContext == nil || mc.ModelContext.UsedAt == nil {
					t.Fatal("missing canonical used model context")
				}
				raw, _ := json.Marshal(mc.ModelContext)
				if !strings.Contains(string(raw), "tessiven.design") {
					t.Fatal("missing scoped profile")
				}
				return detail
			}
			select {
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			case <-ticker.C:
			}
		}
	}
	send("create", fmt.Sprintf("This is an isolated canvas review. Read redeven-tessiven and the current schema. Populate existing canvas %s with title Review topology. Use one descriptive Runtime node id host, name Review host, runtimeRef local:local; one logical service id api, name Review API, kind api; and one instance id api-1, nodeRef host, serviceRef api, role standalone. These are user-provided illustrative data, not observed live services. Do not create resource bindings or claim runtime health. Read the current version, validate and save a new version to this same canvas. Do not create another canvas, delegate, execute commands or manage live runtimes. Report the saved version.", canvas.Canvas.ID), true)
	first, err := library.Version(ctx, canvas.Canvas.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	if first.Number <= 1 || first.Document.Metadata.Title != "Review topology" || len(first.Document.Nodes) != 1 || len(first.Document.Services) != 1 || len(first.Document.Instances) != 1 || first.Document.Instances[0].Binding != nil {
		t.Fatalf("wrong first canvas: %+v", first)
	}
	report["first_version"] = first
	send("edit", fmt.Sprintf("Read current canvas %s and change only the title to Review topology revised. Preserve all node, service and instance IDs, all placements and other fields. Save a new immutable version using tessiven_edit_canvas. Verify the saved version.", canvas.Canvas.ID), true)
	second, err := library.Version(ctx, canvas.Canvas.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	expected := *first.Document
	expected.Metadata.Title = "Review topology revised"
	want, _ := json.Marshal(expected)
	got, _ := json.Marshal(second.Document)
	if second.Number <= first.Number || string(got) != string(want) {
		t.Fatalf("exact edit changed unrelated data or failed: %s", got)
	}
	prior, err := library.Version(ctx, canvas.Canvas.ID, first.Number)
	if err != nil || prior.Digest != first.Digest {
		t.Fatal("historical version changed", err)
	}
	report["second_version"] = second
	if err = svc.Close(); err != nil {
		t.Fatal(err)
	}
	svc = nil
	if err = library.Close(); err != nil {
		t.Fatal(err)
	}
	library = nil
	library, err = tessiven.Open(libraryPath)
	if err != nil {
		t.Fatal(err)
	}
	opts.Tessiven = library
	svc, err = NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	detail := send("restart_read", fmt.Sprintf("After a host restart, read the same canvas %s and report the current title and previous title from version %d. Verify with tools. Do not edit anything. Finish with RESTORED.", canvas.Canvas.ID, first.Number), false)
	text := ollamaTaskText(detail.Current)
	if !strings.Contains(text, "Review topology revised") || !strings.Contains(text, "RESTORED") {
		t.Fatalf("restart reply missed evidence: %s", text)
	}
	latest, err := library.Version(ctx, canvas.Canvas.ID, 0)
	if err != nil || latest.Digest != second.Digest {
		t.Fatal("readonly restart changed canvas", err)
	}
	active, err := library.Canvas(ctx, canvas.Canvas.ID)
	if err != nil || active.FlowerThreadID != thread.ThreadID {
		t.Fatal("thread ownership lost", err)
	}
	report["same_thread_restart_verified"] = true
}
