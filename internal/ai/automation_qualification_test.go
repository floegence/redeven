package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

// This opt-in qualification uses the configured real provider in a disposable
// local state. Fixtures contain task data, never credentials or production writes.
func TestE2E_AutomationRealProviderSharedContext(t *testing.T) {
	if os.Getenv("REDEVEN_AUTOMATION_REAL_MODEL") != "1" {
		t.Skip("requires explicit real-model qualification")
	}
	provider, model, key := loadPromptQualificationProfile(t)
	var audit *usageAudit
	if os.Getenv("REDEVEN_AUTOMATION_USAGE_AUDIT") == "1" {
		audit = startUsageAudit(t)
	}
	root := t.TempDir()
	home := filepath.Join(root, "home")
	if err := os.MkdirAll(home, 0700); err != nil {
		t.Fatal(err)
	}
	provider.ModelSelection = nil
	provider.Models = []config.AIProviderModel{model}
	modelID := provider.ID + "/" + model.ModelName
	store, err := automation.Open(filepath.Join(root, "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := testSendTurnMeta()
	owner, _ := automation.OwnerFromSession(meta)
	opts := Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: filepath.Join(root, "ai"), AgentHomeDir: home, Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: modelID, Providers: []config.AIProvider{provider}}, ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 2 * time.Minute, FirstOutputTimeout: time.Minute, IdleTimeout: time.Minute}, ResolveProviderAPIKey: func(id string) (string, bool, error) { return key, id == provider.ID, nil }, Automation: store, AutomationAuthorize: func(ctx context.Context, o automation.Owner, r automation.Run) (*session.Meta, error) {
		g, e := store.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
		if e != nil || !g.Enabled || !g.ExpiresAt.After(time.Now()) {
			return nil, automation.ErrUnauthorized
		}
		return meta, nil
	}}
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = svc.Close() }()
	nodes := []automation.Node{
		{ID: "inspect", Title: "Inspect clusters", Kind: "parallel", Concurrency: 2, Instruction: "Read your assigned item. Report its cluster_id and observed health exactly. Submit JSON with cluster_id and healthy. Do not infer unobserved facts.", Items: []automation.Item{{ID: "alpha", Label: "Alpha", Data: json.RawMessage(`{"cluster_id":"alpha","healthy":true}`)}, {ID: "beta", Label: "Beta", Data: json.RawMessage(`{"cluster_id":"beta","healthy":false}`)}}, OutputSchema: json.RawMessage(`{"type":"object","required":["cluster_id","healthy"],"properties":{"cluster_id":{"type":"string"},"healthy":{"type":"boolean"}},"additionalProperties":false}`)},
		{ID: "summary", Title: "Summarize shared observations", Kind: "agent", DependsOn: []string{"inspect"}, Instruction: "Use automation_read_context to index the inspection results and read each result body. Count the confirmed observations and submit integer counts for total, healthy and unhealthy.", OutputSchema: json.RawMessage(`{"type":"object","required":["total","healthy","unhealthy"],"properties":{"total":{"type":"integer"},"healthy":{"type":"integer"},"unhealthy":{"type":"integer"}},"additionalProperties":false}`)},
		{ID: "report", Title: "Inspection report", Kind: "render", DependsOn: []string{"summary"}, Template: `<h1>{{.Title}}</h1>{{range index .Inputs "summary"}}<p>Coverage {{.total}}; healthy {{.healthy}}; unhealthy {{.unhealthy}}</p>{{end}}`},
		{ID: "save", Title: "Save report", Kind: "deliver", DependsOn: []string{"report"}, Tool: "artifact.save"},
	}
	// Extra model calls are opt-in. Put the observation beyond the inline item limit.
	expected := map[string]bool{"alpha": true, "beta": false}
	if audit != nil {
		for _, id := range []string{"gamma", "delta"} {
			expected[id] = true
			data, _ := json.Marshal(map[string]any{"cluster_id": id, "healthy": true})
			nodes[0].Items = append(nodes[0].Items, automation.Item{ID: id, Label: id, Data: data})
		}
		nodes[0].Concurrency = 4
		second := nodes[1]
		second.ID = "verify"
		second.Title = "Independent verification"
		nodes[2].DependsOn = append(nodes[2].DependsOn, second.ID)
		nodes = append(nodes, second)
	} else if os.Getenv("REDEVEN_AUTOMATION_LARGE_BATCH") == "1" {
		for i := range 10 {
			id := fmt.Sprintf("cluster-%02d", i)
			expected[id] = i%3 == 0
			data, _ := json.Marshal(struct {
				ID      string `json:"cluster_id"`
				Notes   string `json:"notes"`
				Healthy bool   `json:"healthy"`
			}{id, strings.Repeat("observation ", 400), expected[id]})
			nodes[0].Items = append(nodes[0].Items, automation.Item{ID: id, Label: id, Data: data})
		}
		nodes[0].Concurrency = 4
	}
	definition := automation.Definition{Title: "Real-model inspection qualification", Goal: "Inspect every cluster using shared evidence and save the report", Model: modelID, WorkingDirectory: home, MaxConcurrent: nodes[0].Concurrency, TimeoutSeconds: 480, Nodes: nodes}
	w, err := store.Create(t.Context(), owner, "qualification", definition)
	if err != nil {
		t.Fatal(err)
	}
	pub, err := store.Publish(t.Context(), owner, w.ID, w.Revision, automation.Grant{Enabled: true, Model: modelID, WorkingDirectory: home, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: meta.NamespacePublicID, App: "qualification", Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	run, err := store.CreateRun(t.Context(), owner, w.ID, "qualification-run", pub.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 9*time.Minute)
	defer cancel()
	run = waitForQualificationRun(t, ctx, svc, store, owner, run)
	if run.Status != "completed" || len(run.Artifacts) != 1 {
		t.Fatalf("qualification status %s: %+v", run.Status, run.Attempts)
	}
	// The expected counts belong to the oracle, never to model-visible inputs.
	verified := map[string]bool{}
	var reads []int64
	for _, a := range run.Attempts {
		if a.NodeID == "summary" {
			reads = a.EvidenceRevisions
		}
		if a.NodeID == "inspect" {
			var result struct {
				ID      string `json:"cluster_id"`
				Healthy *bool  `json:"healthy"`
			}
			want, ok := expected[a.ItemID()]
			if json.Unmarshal(a.Result, &result) != nil || !ok || verified[a.ItemID()] || result.ID != a.ItemID() || result.Healthy == nil || *result.Healthy != want {
				t.Fatalf("incorrect inspection for %s: %s", a.ItemID(), a.Result)
			}
			verified[a.ItemID()] = true
		}
	}
	seen := 0
	for _, c := range run.Contributions {
		if c.NodeID == "inspect" && c.Kind == "result" && slices.Contains(reads, c.Revision) {
			seen++
		}
	}
	healthy := 0
	for _, ok := range expected {
		if ok {
			healthy++
		}
	}
	want := fmt.Sprintf("Coverage %d; healthy %d; unhealthy %d", len(expected), healthy, len(expected)-healthy)
	if len(verified) != len(expected) || seen != len(expected) || !strings.Contains(run.Artifacts[0].Content, want) {
		t.Fatalf("unexpected inspection evidence or counts: revisions=%v report=%s", reads, run.Artifacts[0].Content)
	}
	if audit != nil {
		before := audit.verify(t, ctx, svc, meta, run)
		if err := svc.Close(); err != nil {
			t.Fatal(err)
		}
		reopened, err := NewService(opts)
		if err != nil {
			t.Fatal(err)
		}
		svc = reopened
		after := audit.verify(t, ctx, svc, meta, run)
		if before.Input != after.Input || before.Read != after.Read {
			t.Fatal("usage changed after restart")
		}
		saveUsageAudit(t, after)
	}
	if out := os.Getenv("REDEVEN_AUTOMATION_REPORT_DIR"); out != "" {
		if err := os.MkdirAll(out, 0700); err != nil {
			t.Fatal(err)
		}
		raw, _ := json.MarshalIndent(run, "", "  ")
		if err := os.WriteFile(filepath.Join(out, "real-provider-inspection.json"), raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
}

func waitForQualificationRun(t *testing.T, ctx context.Context, svc *Service, store *automation.Store, owner automation.Owner, run automation.Run) automation.Run {
	t.Helper()
	engine := &automation.Engine{Store: store, Executor: AutomationExecutor{Service: svc}}
	var err error
	for ctx.Err() == nil {
		if err := engine.Step(ctx, owner, run.ID); err != nil {
			t.Fatal(err)
		}
		run, err = store.Run(ctx, owner, run.ID)
		if err != nil {
			t.Fatal(err)
		}
		if run.Status == "completed" || run.Status == "failed" || run.Status == "partial" || run.Status == "canceled" {
			break
		}
		select {
		case <-ctx.Done():
		case <-time.After(250 * time.Millisecond):
		}
	}
	for _, a := range run.Attempts {
		if a.ThreadID == "" {
			continue
		}
		view, err := svc.threadRuntime.View(ctx, identity.ThreadID(a.ThreadID))
		if err != nil {
			t.Fatal(err)
		}
		if view.Context != nil {
			usage, _ := json.Marshal(view.Context.UsageTotals)
			t.Logf("%s/%s usage=%s", a.NodeID, a.ItemID(), usage)
		}
	}
	return run
}
