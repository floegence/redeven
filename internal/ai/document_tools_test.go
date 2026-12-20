package ai

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/documents"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

func TestDocumentJointResult(t *testing.T) {
	turn := DocumentTurn{Request: "revise", Sources: []documents.Passage{{Position: 0, Edit: true}, {Position: 1}, {Position: 2, Edit: true}}}
	for _, raw := range []string{`[]`, `[[0,"a"]]`, `[[0,"a"],[1,"b"]]`, `[[0,"a"],[0,"b"],[2,"b"]]`, `[[null,"a"],[2,"b"]]`, `[[0,"a"],[2,""]]`, `[[0,"a"],[2,"b",0]]`, `[[0,"a"],[2,"b"]] trailing`} {
		if _, _, err := turn.JointResult(raw); err == nil {
			t.Fatal(raw)
		}
	}
	_, drafts, err := turn.JointResult(`[[2,"b"],[0,"a"]]`)
	if err != nil || drafts[0] != "a" || drafts[2] != "b" {
		t.Fatal(drafts, err)
	}
}

func TestDocumentToolResults(t *testing.T) {
	ctx := t.Context()
	s, err := documents.Open(filepath.Join(t.TempDir(), "docs.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	actor := documents.Owner{User: "a", Namespace: "ns", Environment: "runtime"}
	origin := documents.Origin{Thread: "thread", Run: "run"}
	call := func(name string, args map[string]any) map[string]any {
		t.Helper()
		result, err := dispatchDocumentTool(ctx, s, actor, origin, name, args)
		if err != nil {
			t.Fatal(name, err)
		}
		return result.(map[string]any)
	}
	body := strings.Repeat("界", 4000) + " AAA toward the end"
	create := map[string]any{"request_id": "first", "title": "System design", "markdown": body}
	id := call("docs_create", create)["document_id"]
	if id != call("docs_create", create)["document_id"] {
		t.Fatal("retried create duplicated document")
	}
	if v := call("docs_find", map[string]any{"query": "DESIGN"}); v["result_count"] != 1 {
		t.Fatal(v)
	}
	found := call("docs_find", map[string]any{"query": "toward"})
	if found["result_count"] != 1 || !strings.Contains(found["documents"].([]map[string]any)[0]["snippet"].(string), "toward the end") {
		t.Fatal(found)
	}
	first := call("docs_read", map[string]any{"document_id": id})
	last := call("docs_read", map[string]any{"document_id": id, "offset": first["next_offset"], "revision": first["revision"]})
	if first["markdown"].(string)+last["markdown"].(string) != body {
		t.Fatal("split unicode")
	}
	input := map[string]any{"document_id": id, "revision": 1, "old_string": "AA", "new_string": "replacement"}
	if _, err := dispatchDocumentTool(ctx, s, actor, origin, "docs_propose", input); err == nil {
		t.Fatal("ambiguous patch")
	}
	input["old_string"] = "AAA"
	proposal := call("docs_propose", input)
	if proposal["applied"] != false || proposal["review_required"] != true {
		t.Fatal(proposal)
	}
	if _, err := dispatchDocumentTool(ctx, s, actor, origin, "docs_propose", input); !errors.Is(err, documents.ErrConflict) {
		t.Fatal(err)
	}
	input["old_string"], input["new_string"], input["replace_proposal_id"] = "replacement", "refinement", proposal["proposal_id"]
	revised := call("docs_propose", input)
	result := call("docs_read", map[string]any{"document_id": id, "proposal_id": revised["proposal_id"], "revision": 1, "offset": 4000})
	if result["markdown"] != " refinement toward the end" || result["revision"] != int64(1) {
		t.Fatal(result)
	}
	activity, err := floretActivityForToolResult(nil, ToolResult{ToolName: "docs_read", Data: result, Status: toolResultStatusSuccess})
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(activity)
	if len(activity.Chips) != 1 || activity.Chips[0].Kind != "document_id" || activity.Chips[0].Value != id {
		t.Fatal("missing Activity document link", string(raw))
	}
	if strings.Contains(string(raw), "refinement") {
		t.Fatal("body in activity", string(raw))
	}
	if v := call("docs_read", map[string]any{"document_id": id, "offset": 4000, "revision": 1}); v["markdown"] != last["markdown"] {
		t.Fatal("changed published body")
	}
	actor.User = "other"
	if _, err := dispatchDocumentTool(ctx, s, actor, origin, "docs_read", map[string]any{"document_id": id}); !errors.Is(err, documents.ErrMissing) {
		t.Fatal(err)
	}
	if v := call("docs_find", map[string]any{"query": ""}); v["result_count"] != 0 {
		t.Fatal(v)
	}
}

func TestDocumentApprovalRequiresSameLogin(t *testing.T) {
	meta := testSendTurnMeta()
	meta.ChannelID = "local-ui"
	meta.FloeApp = "com.floegence.redeven.agent"
	meta.EndpointID = session.LocalEnvironmentEndpoint
	meta.NamespacePublicID = session.LocalEnvironmentNamespace
	meta.LocalAppSession = true
	meta.LocalLoginID = "live"
	meta.LocalEntry = &session.LocalEntryLease{Current: func() bool { return true }}
	owner := meta.PersonalOwner()
	raw, _ := json.Marshal(frozenExecutionConfig{PersonalOwner: &owner})
	a := &threadstore.ExecutionAuthority{ChannelID: meta.ChannelID, EndpointID: meta.EndpointID, NamespacePublicID: meta.NamespacePublicID, UserPublicID: meta.UserPublicID, ExecutionConfigJSON: string(raw)}
	if !documentApprovalAllowed(meta, a) {
		t.Fatal("rejected initiating login")
	}
	meta.LocalLoginID = "independent"
	if documentApprovalAllowed(meta, a) {
		t.Fatal("another browser approved a private document change")
	}
	meta.LocalLoginID = "live"
	meta.LocalEntry.Current = func() bool { return false }
	if documentApprovalAllowed(meta, a) {
		t.Fatal("expired approval")
	}
}

func TestDocumentToolAuthority(t *testing.T) {
	root := t.TempDir()
	ctx := t.Context()
	store, err := projects.Open(filepath.Join(root, "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	docs, err := documents.Open(filepath.Join(root, "docs.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer docs.Close()
	for _, scenario := range []string{"ordinary", "automation", "subagent", "expired", "restored", "no-effect", "readonly", "sandbox", "project", "other-thread", "background", "unapproved", "detached"} {
		t.Run(scenario, func(t *testing.T) {
			meta := testSendTurnMeta()
			meta.ChannelID = "local-ui"
			meta.FloeApp = "com.floegence.redeven.agent"
			meta.EndpointID = session.LocalEnvironmentEndpoint
			meta.NamespacePublicID = session.LocalEnvironmentNamespace
			meta.LocalAppSession = true
			meta.LocalLoginID = "live"
			meta.LocalEntry = &session.LocalEntryLease{Current: func() bool { return scenario != "expired" }}
			r := newRun(runOptions{WorkingDir: root, ProjectDir: root, AgentHomeDir: root, ThreadID: "chat"})
			r.sessionMeta = meta
			r.endpointID = meta.EndpointID
			r.host.authorityThreadID = r.threadID
			r.host.documents = docs
			r.host.projectThreads = projectThreadDirectoryTestAdapter{store: store}
			if err := r.observeFloretCanonicalIdentity("run", r.threadID, "turn"); err != nil {
				t.Fatal(err)
			}
			ctx := ctx
			effect := "attempt"
			permission := FlowerPermissionApprovalRequired
			switch scenario {
			case "automation":
				r.isolatedAutomation = true
			case "subagent":
				r.subagentDepth = 1
			case "restored":
				owner := meta.PersonalOwner()
				meta.RestoredPersonalOwner = &owner
			case "no-effect":
				effect = ""
			case "readonly":
				permission = FlowerPermissionReadonly
			case "sandbox":
				permission = FlowerPermissionWorkspace
			case "project":
				ctx = WithProjectScope(ctx, "p", meta.PersonalOwner())
			case "other-thread":
				r.host.authorityThreadID = "other"
			case "background":
				r.noUserInteraction = true
			case "detached":
				r.host.documents = nil
			}
			snapshot, err := r.freezePermissionSnapshot(buildPermissionSnapshot(permission, filterToolsByNames(builtInToolDefinitions(), []string{"docs_create"}), nil))
			if err != nil {
				t.Fatal(err)
			}
			ctx = contextWithToolAuthorizationSnapshot(ctx, snapshot)
			ctx = contextWithFloretToolExecutionAuthorization(ctx, "call", "docs_create", effect, snapshot, ApprovalDecisionAsk, scenario != "unapproved", nil)
			_, err = r.executeDocumentTool(ctx, "call", "docs_create", map[string]any{"title": "First", "markdown": "body", "request_id": scenario})
			if (err == nil) != (scenario == "ordinary") {
				t.Fatal(err)
			}
		})
	}
}
