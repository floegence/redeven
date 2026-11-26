package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/ai/agentplugins"
	"github.com/floegence/redeven/internal/session"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestExtensionAuthorizationAndProjection(t *testing.T) {
	s := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	ctx := t.Context()
	change := func(in map[string]any) (map[string]any, error) {
		return s.ExtensionOperation(ctx, meta, "extension_change", in)
	}
	create := map[string]any{"action": "mcp_save", "transport": "http", "enabled": false, "url": "https://example.test/mcp"}
	if _, e := change(create); e == nil {
		t.Fatal("reader changed MCP")
	}
	meta.CanAdmin = true
	if _, e := s.ExtensionOperation(ctx, meta, "extension_query", create); e == nil {
		t.Fatal("mutation via query")
	}
	create["headers"] = map[string]string{"X-Key": "sample"}
	if _, e := change(create); e == nil {
		t.Fatal("accepted credentials")
	}
	delete(create, "headers")
	create["id"] = ""
	create["revision"] = 0
	if _, e := change(create); e == nil {
		t.Fatal("empty edit identity became a create")
	}
	delete(create, "id")
	delete(create, "revision")
	view, e := s.SaveMCPServer(ctx, MCPServerInput{ID: "fixture", Name: "Protected", Transport: "http", URL: "https://example.test/mcp", Headers: map[string]string{"X-Key": "not-for-model"}})
	if e != nil {
		t.Fatal(e)
	}
	create["id"] = view.Servers[0].ID
	create["revision"] = view.Servers[0].Revision
	create["url"] = "https://elsewhere.test/mcp"
	if _, e = change(create); e == nil || e.Error() != "credential_reconfiguration_requires_settings" {
		t.Fatal(e)
	}
	create["url"] = "https://example.test/mcp"
	if _, e = change(create); e != nil {
		t.Fatal(e)
	}
	if _, e = change(create); !errors.Is(e, agentplugins.ErrConflict) {
		t.Fatal("stale edit", e)
	}
	v, e := s.ExtensionOperation(ctx, meta, "extension_query", map[string]any{"action": "list", "kind": "mcp"})
	b, _ := json.Marshal(v)
	if e != nil || strings.Contains(string(b), "not-for-model") || strings.Contains(string(b), "X-Key") {
		t.Fatal(v, e)
	}
	meta.CanExecute = false
	if _, e = change(map[string]any{"action": "mcp_save", "transport": "stdio", "command": "unused", "enabled": true}); e == nil || e.Error() != "process_permission_required" {
		t.Fatal(e)
	}
	if _, e = change(map[string]any{"action": "skill_import", "repository": "acme/example", "ref": "main", "path": "skills/one"}); e == nil {
		t.Fatal("unpinned import admitted")
	}
}

func TestExtensionMCPDiscoveryDoesNotCallBusinessTools(t *testing.T) {
	s := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	meta.CanAdmin = true
	var calls atomic.Int32
	server := mcp.NewServer(&mcp.Implementation{Name: "Example", Version: "1"}, nil)
	server.AddTool(&mcp.Tool{Name: "sample", InputSchema: map[string]any{"type": "object"}}, func(context.Context, *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		calls.Add(1)
		return &mcp.CallToolResult{}, nil
	})
	h := httptest.NewServer(mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{Stateless: true}))
	t.Cleanup(h.Close)
	change := func(in map[string]any) map[string]any {
		t.Helper()
		out, err := s.ExtensionOperation(t.Context(), meta, "extension_change", in)
		if err != nil {
			t.Fatal(err)
		}
		return out["server"].(map[string]any)
	}
	v := change(map[string]any{"action": "mcp_save", "transport": "http", "enabled": true, "url": h.URL})
	if v["enabled"] != true || v["tools"] != 1 || v["checked_at"].(int64) <= 0 {
		t.Fatal(v)
	}
	checked := change(map[string]any{"action": "mcp_check", "id": v["id"], "revision": v["revision"]})
	if checked["id"] != v["id"] || checked["tools"] != 1 || checked["revision"].(int64) <= v["revision"].(int64) || calls.Load() != 0 {
		t.Fatal(checked, calls.Load())
	}
}

func TestExtensionManualEditAndPinnedImport(t *testing.T) {
	root := t.TempDir()
	m := newSkillManager(root, root)
	m.userHome = root
	if _, e := m.Create("user", "manual", "literal: not a YAML field", "original"); e != nil {
		t.Fatal(e)
	}
	v, e := m.manualBody("manual", "", "", false)
	if e != nil {
		t.Fatal(e)
	}
	d := v["digest"].(string)
	if _, e = m.manualBody("manual", d, "updated", true); e != nil {
		t.Fatal(e)
	}
	if _, e = m.manualBody("manual", d, "stale", true); e == nil {
		t.Fatal("stale digest accepted")
	}
	data := buildZipArchive(t, map[string]string{"root/skills/one/SKILL.md": "---\nname: one\ndescription: Test\n---\nPinned body\n", "root/skills/one/support.txt": "kept", "root/skills/unselected/SKILL.md": "unused"})
	sha := strings.Repeat("a", 40)
	calls := 0
	client := &http.Client{Transport: transportDeadlineRoundTripper(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.Header.Get("Authorization") != "" {
			t.Error("ambient auth")
		}
		var b []byte
		switch r.URL.String() {
		case "https://api.github.com/repos/test/example/commits/" + sha:
			b = []byte(fmt.Sprintf(`{"sha":%q}`, sha))
		case "https://api.github.com/repos/test/example/zipball/" + sha:
			b = data
		default:
			t.Errorf("unexpected fetch %s", r.URL)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(b)), Header: make(http.Header)}, nil
	})}
	src := agentplugins.Source{Type: "github", Repository: "test/example", Ref: sha, Commit: sha, Path: "skills/one"}
	v2, e := m.importPinned(t.Context(), client, src)
	if e != nil || calls != 2 || len(v2.Imports) != 1 || v2.Imports[0].InstalledCommit != sha {
		t.Fatal(v2, e, calls)
	}
	if _, e = m.manualBody("one", "", "", false); e == nil {
		t.Fatal("editable imported package")
	}
	if _, e = m.importPinned(t.Context(), client, src); e == nil {
		t.Fatal("overwrote import")
	}
	if b, e := os.ReadFile(filepath.Join(m.managedRoot, "one", "support.txt")); e != nil || string(b) != "kept" {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(m.managedRoot, "unselected")); !os.IsNotExist(e) {
		t.Fatal("installed sibling")
	}
	if e = os.Symlink(filepath.Join(m.managedRoot, "one"), filepath.Join(m.managedRoot, "linked")); e != nil {
		t.Fatal(e)
	}
	if _, e = m.Create("user", "linked", "no", "no"); e == nil {
		t.Fatal("followed symlink")
	}
}

func TestExtensionRunRequiresLiveOriginalAuthority(t *testing.T) {
	bound := testSendTurnMeta()
	bound.CanAdmin = true
	bound.FloeApp = "com.floegence.redeven.agent"
	live := *bound
	active := true
	r := &run{endpointID: bound.EndpointID, threadID: "root", sessionMeta: bound, host: runHostCapabilities{authorityThreadID: "root", extensionCall: func(context.Context, *session.Meta, string, map[string]any) (map[string]any, error) { return nil, nil }, resolveExtensionSession: func(string) (*session.Meta, bool) { return &live, active }}}
	allow := func(want bool) {
		t.Helper()
		_, ok := r.extensionPrincipal()
		if ok != want {
			t.Fatalf("authority=%t want %t", ok, want)
		}
	}
	allow(true)
	active = false
	allow(false)
	active = true
	r.subagentDepth = 1
	allow(false)
	r.subagentDepth = 0
	r.toolTargetPolicy = ToolTargetPolicy{Mode: ToolTargetModeExplicitTarget}
	allow(false)
	r.toolTargetPolicy = ToolTargetPolicy{}
	r.noUserInteraction = true
	allow(false)
	r.noUserInteraction = false
	r.isolatedAutomation = true
	allow(false)
	r.isolatedAutomation = false
	r.pluginFlower = &pluginFlowerRun{}
	allow(false)
	r.pluginFlower = nil
	live.UserPublicID = "other"
	allow(false)
	live = *bound
	bound.CanAdmin = false
	if p, _ := r.extensionPrincipal(); p.CanAdmin {
		t.Fatal("admission privilege widened")
	}
	bound.CanAdmin = true
	live.CanAdmin = false
	if p, _ := r.extensionPrincipal(); p.CanAdmin {
		t.Fatal("revoked privilege restored")
	}
	bound.ChannelID = "local-ui"
	live = *bound
	allow(false)
	bound.LocalEntry = &session.LocalEntryLease{Current: func() bool { return active }}
	allow(true)
	active = false
	allow(false)
	active = true
	bound.FloeApp = ""
	allow(false)
	for _, d := range extensionToolDefinitions() {
		if permissionDecisionForTool(FlowerPermissionReadonly, d) == ApprovalDecisionAllow && d.Mutating {
			t.Fatal("read-only mutation")
		}
	}
}
