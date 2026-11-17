package pluginflower

import (
	"encoding/json"
	"testing"
)

func TestProfileAndGrantsKeepRequestedCapabilitiesClosed(t *testing.T) {
	profile, err := DecodeProfile(json.RawMessage(`{"id":"board","instructions":"Inspect the board","methods":["board.status"],"host_tools":["terminal_exec"],"mcp_slots":[{"id":"manual","required":true,"description":"Device documentation"}],"mcp_components":[{"id":"docs","slot":"manual","transport":"streamable_http","url":"https://example.com/mcp"}]}`))
	if err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{
		`{"host_tools":["file_delete"]}`,
		`{"host_tools":["terminal_exec","terminal_exec"]}`,
		`{"skills":["skill-a","skill-a"]}`,
		`{"mcp":[{"slot":"foreign","id":"docs","revision":1,"resources":true}]}`,
		`{"mcp":[{"slot":"manual","id":"docs","revision":1,"resources":false,"access":{"resource_uris":["docs://private"]}}]}`,
		`{"mcp":[{"slot":"manual","id":"docs","revision":1,"tools":true,"access":{"tool_digests":{"tool":"invalid"}}}]}`,
		`{"mcp":[{"slot":"manual","id":"docs","revision":1,"resources":true,"access":{"resource_templates":[{"uri":"docs://{path","parameters":{}}]}}]}`,
		`{"arbitrary_scope":"all"}`,
	} {
		if _, err := DecodeGrants(json.RawMessage(raw), profile); err == nil {
			t.Fatalf("invalid grant accepted: %s", raw)
		}
	}
	if _, err := DecodeGrants(json.RawMessage(`{"host_tools":["terminal_exec"],"skills":["skill-a"],"mcp":[{"slot":"manual","id":"docs","revision":1,"resources":true,"access":{"resource_templates":[{"uri":"docs://{board}/{section}","parameters":{"board":["alpha"]}}]}}]}`), profile); err != nil {
		t.Fatal(err)
	}
}

func TestProfileRejectsCredentialAndTransportAmbiguity(t *testing.T) {
	for _, component := range []string{
		`{"id":"docs","slot":"manual","transport":"streamable_http","url":"https://user:password@example.com/mcp"}`,
		`{"id":"docs","slot":"manual","transport":"streamable_http","url":"file:///private"}`,
		`{"id":"docs","slot":"manual","transport":"stdio","command":"service","url":"https://example.com"}`,
		`{"id":"docs","slot":"manual","transport":"stdio","command":"service","credentials":[{"name":"TOKEN","secret_ref":"a"},{"name":"TOKEN","secret_ref":"b"}]}`,
	} {
		if _, err := DecodeProfile(json.RawMessage(`{"id":"board","instructions":"Inspect","methods":[],"mcp_slots":[{"id":"manual","required":true,"description":"Manual"}],"mcp_components":[` + component + `]}`)); err == nil {
			t.Fatalf("invalid component accepted: %s", component)
		}
	}
}

func TestMCPResourceTemplateScopeChecksExpandedParameters(t *testing.T) {
	access := MCPAccess{ResourceURIs: []string{"docs://common/index"}, ResourceTemplates: []MCPResourceTemplate{{URI: "docs://boards/{board}/{section}", Parameters: map[string][]string{"board": {"alpha"}, "section": {"status", "manual"}}}}}
	for _, uri := range []string{"docs://common/index", "docs://boards/alpha/status", "docs://boards/alpha/manual"} {
		if !access.AllowsResource(uri) {
			t.Fatalf("allowed URI rejected: %s", uri)
		}
	}
	for _, uri := range []string{"docs://common/private", "docs://boards/beta/status", "docs://boards/alpha/secrets", "docs://boards/alpha/status%2Fprivate", "https://boards/alpha/status"} {
		if access.AllowsResource(uri) {
			t.Fatalf("out-of-scope URI accepted: %s", uri)
		}
	}
}

func TestExecutionGrantsExcludeOnlyFutureConversationDefaults(t *testing.T) {
	base := json.RawMessage(`{"host_tools":["file_read"],"model_id":"model-a","permission_type":"readonly"}`)
	changed := json.RawMessage(`{"host_tools":["file_read"],"model_id":"model-b","permission_type":"full_access"}`)
	if ExecutionGrantsDigest(base) != ExecutionGrantsDigest(changed) {
		t.Fatal("future defaults revoked an admitted turn")
	}
	expanded := json.RawMessage(`{"host_tools":["file_read","terminal_exec"],"model_id":"model-a","permission_type":"readonly"}`)
	if ExecutionGrantsDigest(base) == ExecutionGrantsDigest(expanded) {
		t.Fatal("tool grant changes retained old execution evidence")
	}
}
