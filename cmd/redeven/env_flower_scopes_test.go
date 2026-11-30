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
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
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

func TestFlowerHistoryAccessBindsExactStoppedRuntimeGeneration(t *testing.T) {
	root := t.TempDir()
	layout, err := config.LocalEnvironmentStateLayout(root)
	if err != nil {
		t.Fatal(err)
	}
	association := cloudfixture.Association("runtime", "cloud-env")
	cfg := config.Config{LocalEnvironmentPublicID: "runtime", AgentInstanceID: "agent", CloudOrigin: association.CloudOrigin, CloudID: association.CloudID, AccessPointOrigin: association.RegionOrigin, EnvironmentID: "cloud-env", BindingGeneration: 1, CloudAssociation: association}
	if err := config.Save(layout.ConfigPath, &cfg); err != nil {
		t.Fatal(err)
	}
	var stdout, stderr bytes.Buffer
	command := &cli{stdout: &stdout, stderr: &stderr}
	run := func(status int, args ...string) {
		t.Helper()
		stdout.Reset()
		stderr.Reset()
		if got := command.run(append([]string{"env", "flower-history-access", "--state-root", root}, args...)); got != status {
			t.Fatalf("exit %d, want %d: %s", got, status, stderr.String())
		}
		if bytes.Contains(stdout.Bytes(), []byte(association.PrivateKeyB64u)) {
			t.Fatal("credential in command output")
		}
	}
	run(0)
	run(2, "--workspace")
	run(2, "--workspace", "--revoke")
	run(1, "--grant", association.Binding.PublicID, "--generation", "2")
	lock, err := lockfile.Acquire(layout.LockPath)
	if err != nil {
		t.Fatal(err)
	}
	run(1, "--grant", association.Binding.PublicID, "--generation", "1")
	if err := lock.Release(); err != nil {
		t.Fatal(err)
	}
	run(0, "--grant", association.Binding.PublicID, "--generation", "1", "--workspace")
	granted, err := config.Load(layout.ConfigPath)
	if err != nil || granted.FlowerHistoryAudience == nil || *granted.FlowerHistoryAudience != association.Binding.BindingFence || granted.FlowerWorkspaceAudience == nil || *granted.FlowerWorkspaceAudience != association.Binding.BindingFence {
		t.Fatalf("grant not persisted: %v", err)
	}
	run(0, "--grant", association.Binding.PublicID, "--generation", "1")
	granted, err = config.Load(layout.ConfigPath)
	if err != nil || granted.FlowerHistoryAudience == nil || granted.FlowerWorkspaceAudience != nil {
		t.Fatalf("downgrade not persisted: %v", err)
	}
	run(0, "--grant", association.Binding.PublicID, "--generation", "1", "--workspace")
	run(0, "--revoke")
	granted, err = config.Load(layout.ConfigPath)
	if err != nil || granted.FlowerHistoryAudience != nil || granted.FlowerWorkspaceAudience != nil {
		t.Fatalf("revocation not persisted: %v", err)
	}
}
func TestPluginAccessIsIndependentAndBoundToCurrentEnvironment(t *testing.T) {
	root := t.TempDir()
	layout, err := config.LocalEnvironmentStateLayout(root)
	if err != nil {
		t.Fatal(err)
	}
	association := cloudfixture.Association("runtime", "cloud-env")
	cfg := config.Config{LocalEnvironmentPublicID: "runtime", AgentInstanceID: "agent", CloudOrigin: association.CloudOrigin, CloudID: association.CloudID, AccessPointOrigin: association.RegionOrigin, EnvironmentID: "cloud-env", BindingGeneration: 1, CloudAssociation: association}
	if err := config.Save(layout.ConfigPath, &cfg); err != nil {
		t.Fatal(err)
	}
	var stdout, stderr bytes.Buffer
	command := &cli{stdout: &stdout, stderr: &stderr}
	run := func(status int, args ...string) {
		t.Helper()
		stdout.Reset()
		stderr.Reset()
		if got := command.run(append([]string{"env", "plugin-access", "--state-root", root}, args...)); got != status {
			t.Fatalf("exit %d, want %d: %s", got, status, stderr.String())
		}
		if bytes.Contains(stdout.Bytes(), []byte(association.PrivateKeyB64u)) {
			t.Fatal("credential in output")
		}
	}
	run(0)
	run(1, "--grant", association.Binding.PublicID, "--generation", "2")
	run(2, "--grant", association.Binding.PublicID, "--generation", "1", "--workspace")
	lock, err := lockfile.Acquire(layout.LockPath)
	if err != nil {
		t.Fatal(err)
	}
	run(1, "--grant", association.Binding.PublicID, "--generation", "1")
	if err := lock.Release(); err != nil {
		t.Fatal(err)
	}
	run(0, "--grant", association.Binding.PublicID, "--generation", "1")
	if !bytes.Contains(stdout.Bytes(), []byte(`"plugin_audience":{"public_id":`)) {
		t.Fatal("missing plugin grant")
	}
	granted, err := config.Load(layout.ConfigPath)
	if err != nil || granted.FlowerHistoryAudience != nil || granted.FlowerWorkspaceAudience != nil {
		t.Fatalf("plugin grant changed Flower access: %v", err)
	}
	run(0, "--revoke")
	if !bytes.Contains(stdout.Bytes(), []byte(`"plugin_audience":null`)) {
		t.Fatal("plugin access was not revoked")
	}
}
