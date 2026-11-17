package ai

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

type pluginWorkspaceCoordinator struct{ calls int }

func (c *pluginWorkspaceCoordinator) CoordinateFilesystemMutation(_ context.Context, e gitruntime.FilesystemEffect, fn func() error) error {
	if !e.ChangesTopology || len(e.Paths) != 1 {
		return errors.New("invalid filesystem coordination")
	}
	c.calls++
	return fn()
}

func TestPluginFlowerWorkspaceEnforcesReviewedFilesAndScope(t *testing.T) {
	meta := testSendTurnMeta()
	home := t.TempDir()
	outside := t.TempDir()
	scope, err := filesystemscope.NewRegistry(&config.Config{AgentHomeDir: home, FilesystemScope: &config.FilesystemScope{SchemaVersion: config.FilesystemScopeSchemaVersionV1, DefaultRootID: "home", Roots: []config.FilesystemRootPolicy{{ID: "home", Label: "Home", Path: home, Kind: config.FilesystemRootHome, Permissions: config.FilesystemPermissionSet{Read: true, Write: true}}}}})
	if err != nil {
		t.Fatal(err)
	}
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	coordinator := &pluginWorkspaceCoordinator{}
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) {
		o.PluginFlower = store
		o.AgentHomeDir = home
		o.FilesystemScope = scope
		o.FilesystemMutationCoordinator = coordinator
	})
	defer svc.Close()
	host := &pluginFlowerTestHost{}
	svc.SetPluginFlowerHost(host)
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin"}
	b, err := store.Bind(t.Context(), owner, "one", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"Help","methods":[],"host_tools":["file_read","file_write"]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	call := func(effect, operation string, input any) (json.RawMessage, error) {
		raw, _ := json.Marshal(input)
		return svc.PluginFlowerClient(t.Context(), meta, owner, b.ID, capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fingerprint", Effect: capability.Effect(effect)}, PluginFlowerClientProtocol, effect, operation, raw)
	}
	if _, err := call("read", "workspace.context", pluginEmpty{}); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("unreviewed scope disclosed: %v", err)
	}
	b, err = store.SetGrants(t.Context(), owner, b.ID, b.Revision, json.RawMessage(`{"host_tools":["file_read","file_write"],"permission_type":"approval_required"}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := call("read", "workspace.context", pluginEmpty{}); err != nil {
		t.Fatal(err)
	}
	filename := filepath.Join(home, "firmware.bin")
	content := []byte{0, 255, 17, 0}
	if err := os.WriteFile(filename, content, 0600); err != nil {
		t.Fatal(err)
	}
	raw, err := call("read", "workspace.file.read", map[string]any{"path": filename, "offset": 0})
	if err != nil {
		t.Fatal(err)
	}
	var chunk FlowerFileChunk
	if err := json.Unmarshal(raw, &chunk); err != nil || string(chunk.Bytes) != string(content) {
		t.Fatalf("binary preview: %s %v", raw, err)
	}
	if err := os.Symlink(outside, filepath.Join(home, "escape")); err != nil {
		t.Fatal(err)
	}
	if _, err := call("read", "workspace.list", map[string]any{"path": filepath.Join(home, "escape"), "show_hidden": false}); err == nil {
		t.Fatal("symlink escaped scope")
	}
	directory := filepath.Join(home, "generated")
	if _, err := call("write", "workspace.directory.create", map[string]any{"path": directory}); err == nil {
		t.Fatal("approval-required UI bypassed authorization")
	}
	if coordinator.calls != 0 {
		t.Fatal("unauthorized write reached coordinator")
	}
	b, err = store.SetGrants(t.Context(), owner, b.ID, b.Revision, json.RawMessage(`{"host_tools":["file_read","file_write"],"permission_type":"full_access"}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := call("write", "workspace.directory.create", map[string]any{"path": directory}); err != nil {
		t.Fatal(err)
	}
	if coordinator.calls != 1 {
		t.Fatal("write bypassed topology coordinator")
	}
	if _, err := call("write", "workspace.favorite.set", map[string]any{"path": directory, "favorite": true}); err != nil {
		t.Fatal(err)
	}
	other, err := store.Bind(t.Context(), owner, "two", "assistant", "fingerprint", b.Profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	favorites, err := store.DirectoryFavorites(t.Context(), owner, other.ID)
	if err != nil || len(favorites.Paths) != 0 {
		t.Fatal("favorites escaped binding", err)
	}
	host.revoked.Store(true)
	if _, err := call("read", "workspace.file.read", map[string]any{"path": filename, "offset": 0}); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatal("revoked file read", err)
	}
}
