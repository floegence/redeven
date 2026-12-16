package agentplugins

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestOfficialPluginAssetsMatchPublishedSource(t *testing.T) {
	plugins, err := OfficialPlugins()
	if err != nil || len(plugins) != 1 {
		t.Fatal(plugins, err)
	}
	plugin := plugins[0]
	if plugin.Manifest.Name != "cli-agents" || plugin.Source != officialSource() || plugin.Manifest.Version != "1.1.0" {
		t.Fatalf("unexpected official package %+v", plugin)
	}
	for path, want := range map[string]string{
		"official/cli-agents/plugin.json":                "d7ee9d6add619063fc8ef2fb960551fe5d5e1faa548a2e888abf6a70b6ca3c9c",
		"official/cli-agents/skills/cli-agents/SKILL.md": "0cfb4ba961ed433b33ca8dcd86b19e904f0f47a318c42545480e94791c634bc9",
	} {
		data, err := officialPackages.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		digest := sha256.Sum256(data)
		if got := hex.EncodeToString(digest[:]); got != want {
			t.Errorf("%s digest %s, want %s", path, got, want)
		}
	}
}

func TestOfficialPluginInstallsAndRestoresWithoutNetwork(t *testing.T) {
	state := t.TempDir()
	manager, err := OpenWithCatalogs(state, []CatalogConfig{{ID: "team", Name: "Team", URL: "https://catalog.example.com/plugins.json"}})
	if err != nil {
		t.Fatal(err)
	}
	defer manager.Close()
	calls := 0
	manager.http = &http.Client{Transport: updateTransport(func(*http.Request) (*http.Response, error) {
		calls++
		return nil, errors.New("network is unavailable")
	})}
	plugins, err := OfficialPlugins()
	if err != nil {
		t.Fatal(err)
	}
	plugin := plugins[0]
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	op, err := manager.Prepare(ctx, "namespace/endpoint/user", PrepareRequest{RequestID: "offline-install", Source: plugin.Source})
	if err != nil || op.Status != "ready" || op.Package == nil || len(op.Package.Skills) != 1 || op.Package.Skills[0].Key != "skill:cli-agents" || len(op.Package.MCP) != 0 {
		t.Fatalf("offline prepare status=%s package=%+v err=%v", op.Status, op.Package, err)
	}
	installed, err := manager.Commit("namespace/endpoint/user", CommitRequest{OperationID: op.ID, Digest: op.Digest, Enabled: true, Components: []string{"skill:cli-agents"}})
	if err != nil || !installed.Enabled || !installed.Components["skill:cli-agents"].Enabled || installed.AutoCheck {
		t.Fatalf("offline install %+v %v", installed, err)
	}
	if calls != 0 {
		t.Fatalf("offline installation contacted network %d times", calls)
	}
	update, err := manager.Prepare(ctx, "namespace/endpoint/user", PrepareRequest{RequestID: "offline-update", Source: plugin.Source, InstallID: installed.ID, Revision: installed.Revision})
	if err != nil || update.Kind != "update" || update.Status != "ready" || update.Package == nil || calls != 0 {
		t.Fatalf("offline update preparation status=%s kind=%s network calls=%d err=%v", update.Status, update.Kind, calls, err)
	}
	installed, err = manager.Commit("namespace/endpoint/user", CommitRequest{OperationID: update.ID, Digest: update.Digest, Enabled: true, Components: []string{"skill:cli-agents"}})
	if err != nil || installed.Revision != 2 || calls != 0 {
		t.Fatalf("offline update %+v network calls=%d err=%v", installed, calls, err)
	}
	if _, err := manager.ReadCatalog(ctx, "configured:team"); err == nil || err.Error() != "catalog_unreachable" || calls != 1 {
		t.Fatalf("explicitly requested offline catalog: %v, calls=%d", err, calls)
	}
	if err := manager.Close(); err != nil {
		t.Fatal(err)
	}
	manager, err = Open(state)
	if err != nil {
		t.Fatal(err)
	}
	defer manager.Close()
	items, _ := manager.List()
	if len(items) != 1 || items[0].Source.Key() != plugin.Source.Key() || items[0].Digest != installed.Digest || items[0].Enabled != installed.Enabled || items[0].AutoCheck {
		t.Fatalf("offline restore %+v", items)
	}
	lease, release, err := manager.Acquire(installed.ID, installed.Revision, "skill:cli-agents")
	if err != nil {
		t.Fatal(err)
	}
	release()
	if got := lease.Package.Skills[0].Name; got != "cli-agents" || !strings.Contains(lease.Package.Skills[0].Description, "Antigravity") {
		t.Fatalf("restored skill unavailable %+v", lease.Package.Skills)
	}
}

func TestBuiltinSourceRejectsUnlistedPackage(t *testing.T) {
	for _, source := range []Source{
		{Type: "builtin", Repository: officialRepository, Ref: officialCommit, Commit: officialCommit, Path: "plugins/other"},
		{Type: "builtin", Repository: "other/plugins", Ref: officialCommit, Commit: officialCommit, Path: officialPluginPath},
		{Type: "builtin", Repository: officialRepository, Ref: strings.Repeat("!", 40), Commit: strings.Repeat("!", 40), Path: officialPluginPath},
	} {
		if _, err := source.Normalize(); err == nil {
			t.Errorf("accepted unsupported source %+v", source)
		}
	}
}

func TestBuiltinSourceNormalizesPriorEmbeddedRevision(t *testing.T) {
	previous := "90528e8c87e162b7c8dac11df35e9d9c9f83014c"
	source := Source{Type: "builtin", Repository: officialRepository, Ref: previous, Commit: previous, Path: officialPluginPath}
	normalized, err := source.Normalize()
	if err != nil {
		t.Fatal(err)
	}
	if normalized != officialSource() {
		t.Fatalf("prior embedded source did not resolve to current snapshot: %+v", normalized)
	}
}

func TestBuiltinSourceRejectedInLegacyRegistry(t *testing.T) {
	state := t.TempDir()
	manager, err := Open(state)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(manager.root, "registry.sqlite")
	op, err := manager.Prepare(t.Context(), "owner", PrepareRequest{RequestID: "legacy-receipt", Source: officialSource()})
	if err != nil || op.Status != "ready" {
		t.Fatal(op, err)
	}
	if err := manager.Close(); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("PRAGMA user_version=2"); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if m, err := Open(state); err == nil {
		m.Close()
		t.Fatal("accepted a built-in receipt in a v2 registry")
	}
	after, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(before, after) {
		t.Fatal("rejection altered the legacy registry", err)
	}
}
