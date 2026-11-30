package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/lockfile"
	"github.com/floegence/redeven/internal/storagecontract"
)

func TestEnvFlowerScopeInventoryRequiresStoppedRuntime(t *testing.T) {
	root := t.TempDir()
	layout, err := config.LocalEnvironmentStateLayout(root)
	if err != nil {
		t.Fatal(err)
	}
	flowerDir := storagecontract.LocationPath(layout.StateDir, "flower")
	if err := os.MkdirAll(flowerDir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := config.Save(layout.ConfigPath, &config.Config{LocalEnvironmentPublicID: "le_fixture", AgentInstanceID: "agent_fixture"}); err != nil {
		t.Fatal(err)
	}
	store, err := threadstore.Open(filepath.Join(flowerDir, "threads.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	var out, diagnostic bytes.Buffer
	command := &cli{stdout: &out, stderr: &diagnostic}
	args := []string{"env", "flower-scopes", "--state-root", root}
	lock, err := lockfile.Acquire(layout.LockPath)
	if err != nil {
		t.Fatal(err)
	}
	status := command.run(args)
	if err := lock.Release(); err != nil {
		t.Fatal(err)
	}
	if status == 0 || out.Len() != 0 {
		t.Fatalf("active Runtime returned %d, %s", status, out.String())
	}
	if status := command.run(args); status != 0 {
		t.Fatalf("status %d: %s", status, diagnostic.String())
	}
	var result struct {
		RuntimeID string `json:"runtime_public_id"`
		Scopes    []threadstore.ScopeInventoryRow
	}
	if err := json.Unmarshal(out.Bytes(), &result); err != nil || result.RuntimeID != "le_fixture" || result.Scopes == nil || len(result.Scopes) != 0 {
		t.Fatalf("inventory: %s, error: %v", out.String(), err)
	}
}

func TestEnvHasNoFeatureSharingCommands(t *testing.T) {
	for _, name := range []string{"flower-history-access", "plugin-access"} {
		var stdout, stderr bytes.Buffer
		command := &cli{stdout: &stdout, stderr: &stderr}
		if status := command.run([]string{"env", name}); status != 2 || !bytes.Contains(stderr.Bytes(), []byte("unknown env command")) {
			t.Fatalf("unexpected %s result: %d %s", name, status, stderr.String())
		}
	}
}
