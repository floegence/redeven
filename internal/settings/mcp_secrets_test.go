package settings

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
)

func TestMCPCredentialMigrationAndImmutableReferences(t *testing.T) {
	path := filepath.Join(t.TempDir(), "secrets.json")
	legacy := []byte(`{"schema_version":4,"ai":{"provider_api_keys":{"model":"model-secret"}},"agent_plugins":{"existing":{"key":"plugin-secret"}}}`)
	if err := os.WriteFile(path, legacy, 0600); err != nil {
		t.Fatal(err)
	}
	store := NewSecretsStore(path)
	ref := uuid.NewString()
	value := MCPCredential{Headers: map[string]string{"Authorization": "Bearer private"}}
	if err := store.PutMCPCredential(ref, value); err != nil {
		t.Fatal(err)
	}
	if err := store.PutMCPCredential(ref, value); err != nil {
		t.Fatal(err)
	}
	value.Headers["Authorization"] = "replacement"
	if err := store.PutMCPCredential(ref, value); err == nil {
		t.Fatal("immutable reference overwritten")
	}
	reopened := NewSecretsStore(path)
	got, err := reopened.MCPCredential(ref)
	if err != nil || got.Headers["Authorization"] != "Bearer private" {
		t.Fatal("secret lost on reopen")
	}
	got.Headers["Authorization"] = "mutated clone"
	got, err = store.MCPCredential(ref)
	if err != nil || got.Headers["Authorization"] != "Bearer private" {
		t.Fatal("read exposed mutable state")
	}
	data, _ := os.ReadFile(path)
	var migrated secretsFile
	if json.Unmarshal(data, &migrated) != nil || migrated.SchemaVersion != 5 || migrated.AI.ProviderAPIKeys["model"] != "model-secret" || migrated.AgentPlugins["existing"]["key"] != "plugin-secret" {
		t.Fatal("migration lost unrelated secrets")
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("secrets file is not private")
	}
	if err := reopened.DeleteMCPCredential(ref); err != nil {
		t.Fatal(err)
	}
	if _, err := store.MCPCredential(ref); err == nil {
		t.Fatal("deleted reference readable")
	}
}

func TestMCPCredentialUnsupportedFilesRemainUnchanged(t *testing.T) {
	for _, raw := range []string{
		`{"schema_version":6,"mcp":{}}`,
		`{"schema_version":4,"mcp":null}`,
		`{"schema_version":5,"mcp":{"invalid":{"env":{"SECRET":"private"}}}}`,
	} {
		path := filepath.Join(t.TempDir(), "secrets.json")
		if err := os.WriteFile(path, []byte(raw), 0600); err != nil {
			t.Fatal(err)
		}
		store := NewSecretsStore(path)
		if err := store.PutMCPCredential(uuid.NewString(), MCPCredential{Env: map[string]string{"KEY": "secret"}}); err == nil {
			t.Fatal("unsupported secret file accepted")
		}
		after, _ := os.ReadFile(path)
		if !bytes.Equal(after, []byte(raw)) {
			t.Fatal("unsupported file changed")
		}
	}
}
