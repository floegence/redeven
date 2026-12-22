package ai

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/automation"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestWorkflowExtensionsStayWithTheirOwnerAfterRestart(t *testing.T) {
	ctx, meta := t.Context(), testSendTurnMeta()
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	opts := encodingIntegrationOptions(t, "http://127.0.0.1:9", &encodingComputerExecutor{})
	opts.Automation = store
	s, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	o, _ := automation.OwnerFromSession(meta)
	var ids []string
	for _, thread := range []string{"design-a", "design-b"} {
		w, err := store.Create(ctx, o, thread, automation.Definition{Format: 2, Title: thread, Goal: "Research", MaxConcurrent: 1, TimeoutSeconds: 60})
		if err != nil {
			t.Fatal(err)
		}
		if err = store.BindThread(ctx, o, w.ID, "", "", thread); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, w.ID)
	}
	a, err := s.WorkflowExtensions(ctx, meta, ids[0])
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.CreateSkill("user_agents", "escape", "Escape", "Never shared"); err == nil {
		t.Fatal("workflow wrote to shared user skills")
	}
	if _, err := a.CreateSkill("user", "daily-research", "Daily research", "Research playbook"); err != nil {
		t.Fatal(err)
	}
	install := pluginFixture(t, a.agentPlugins, map[string]any{})
	pluginSkill := "review-tools@" + install.ID + "/review"
	remote := mcp.NewServer(&mcp.Implementation{Name: "research", Version: "1"}, nil)
	mcp.AddTool(remote, &mcp.Tool{Name: "quote", Description: "Read a research quote"}, func(context.Context, *mcp.CallToolRequest, struct{}) (*mcp.CallToolResult, any, error) {
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: "research evidence"}}}, nil, nil
	})
	h := httptest.NewServer(mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return remote }, &mcp.StreamableHTTPOptions{Stateless: true}))
	defer h.Close()
	if _, err = a.SaveMCPServer(ctx, MCPServerInput{Name: "Research", URL: h.URL, Transport: "http", Enabled: true}); err != nil {
		t.Fatal(err)
	}
	tools, err := s.WorkflowExtensionTools(ctx, meta, ids[0])
	if err != nil {
		t.Fatal(err)
	}
	if len(tools) != 1 || !strings.Contains(tools[0].Label, "quote") {
		t.Fatal(tools)
	}
	name := tools[0].Name
	check := func() {
		t.Helper()
		for _, thread := range []string{"design-a", "design-b", "ordinary"} {
			skills, connections, err := s.threadExtensionManagers(ctx, meta, thread, "")
			if err != nil {
				t.Fatal(err)
			}
			r := newRun(runOptions{AgentHomeDir: opts.AgentHomeDir, SessionMeta: meta, ThreadID: thread, SkillManager: skills, MCPManager: connections})
			r.host.automation = store
			r.host.authorityThreadID = thread
			surface, err := r.buildRunToolSurface(t.Context(), runToolSurfaceConfig{}, FlowerPermissionFullAccess)
			if err != nil {
				t.Fatal(err)
			}
			expected := thread == "design-a"
			if slices.Contains(surface.PermissionSnapshot.FloretToolNames, name) != expected {
				t.Fatalf("%s: wrong model tool surface", thread)
			}
			catalog, err := skills.modelContextCatalog(ctx, "full_access")
			if err != nil {
				t.Fatal(err)
			}
			for _, skill := range []string{"daily-research", pluginSkill} {
				if slices.ContainsFunc(catalog, func(m SkillMeta) bool { return m.Name == skill }) != expected {
					t.Fatalf("%s: wrong skill catalog for %s", thread, skill)
				}
				_, _, err := skills.Activate(ctx, skill, "full_access", false)
				if (err == nil) != expected {
					t.Fatalf("%s: %s activation: %v", thread, skill, err)
				}
			}
			result, err := connections.Call(ctx, name, nil)
			if (err == nil) != expected || expected && !strings.Contains(string(result), "research evidence") {
				t.Fatal(thread, string(result), err)
			}
		}
	}
	check()
	foreign := *meta
	foreign.UserPublicID = "other"
	if _, err := s.WorkflowExtensions(ctx, &foreign, ids[0]); !errors.Is(err, automation.ErrNotFound) {
		t.Fatal(err)
	}
	if _, _, err := s.threadExtensionManagers(ctx, &foreign, "design-a", ""); !errors.Is(err, automation.ErrUnauthorized) {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	check()
}
