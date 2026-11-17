package ai

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMCPCredentialMigrationRetryAndMetadataRejection(t *testing.T) {
	for _, version := range []int{1, 2} {
		dir := t.TempDir()
		path := filepath.Join(dir, "ai", "mcp.json")
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		raw := strings.Replace(mcpV1Configuration, `"schema_version":1`, `"schema_version":`+string(rune('0'+version)), 1)
		if err := os.WriteFile(path, []byte(raw), 0600); err != nil {
			t.Fatal(err)
		}
		first, err := openMCPManager(dir)
		if err != nil {
			t.Fatal(err)
		}
		ref := first.servers[0].CredentialRef
		// Simulate the only cross-file failure window: vault write succeeded,
		// while the metadata still contains the previously released bytes.
		if err := os.WriteFile(path, []byte(raw), 0600); err != nil {
			t.Fatal(err)
		}
		retried, err := openMCPManager(dir)
		if err != nil || retried.servers[0].CredentialRef != ref {
			t.Fatalf("migration retry changed reference: %v", err)
		}
		view, _ := json.Marshal(retried.List())
		metadata, _ := os.ReadFile(path)
		for _, secret := range []string{"private-token", "private-env", ref} {
			if bytes.Contains(view, []byte(secret)) {
				t.Fatal("public view exposed a secret or vault handle")
			}
		}
		if bytes.Contains(metadata, []byte("private-token")) || bytes.Contains(metadata, []byte("private-env")) {
			t.Fatal("metadata retained credentials")
		}
	}
	for _, raw := range []string{
		strings.Replace(mcpV1Configuration, `"schema_version":1`, `"schema_version":3`, 1),
		strings.Replace(mcpV1Configuration, `"tools":[]`, `"credential_ref":null,"tools":[]`, 1),
	} {
		dir := t.TempDir()
		path := filepath.Join(dir, "ai", "mcp.json")
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(raw), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := openMCPManager(dir); err == nil {
			t.Fatal("mixed credential schemas accepted")
		}
		after, _ := os.ReadFile(path)
		if string(after) != raw {
			t.Fatal("rejected metadata modified")
		}
		if _, err := os.Stat(filepath.Join(dir, "secrets.json")); !os.IsNotExist(err) {
			t.Fatal("rejected migration wrote secrets")
		}
	}
}

func TestMCPCredentialRotationAndDelete(t *testing.T) {
	m, err := openMCPManager(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	input := MCPServerInput{ID: "private", Name: "Private", Transport: "http", URL: "https://example.com/mcp", Headers: map[string]string{"Authorization": "first"}}
	if _, err := m.Save(t.Context(), input); err != nil {
		t.Fatal(err)
	}
	first := m.servers[0].CredentialRef
	input.Revision = m.servers[0].Revision
	input.Headers = nil
	if _, err := m.Save(t.Context(), input); err != nil {
		t.Fatal(err)
	}
	if m.servers[0].CredentialRef != first {
		t.Fatal("unchanged credentials rotated")
	}
	input.Revision = m.servers[0].Revision
	input.Headers = map[string]string{"Authorization": "second"}
	if _, err := m.Save(t.Context(), input); err != nil {
		t.Fatal(err)
	}
	second := m.servers[0].CredentialRef
	if first == second {
		t.Fatal("changed credentials kept old identity")
	}
	if _, err := m.pluginSecrets.MCPCredential(first); err == nil {
		t.Fatal("replaced credentials retained")
	}
	if err := m.Delete(input.ID, m.servers[0].Revision); err != nil {
		t.Fatal(err)
	}
	if _, err := m.pluginSecrets.MCPCredential(second); err == nil {
		t.Fatal("deleted credentials retained")
	}
}
