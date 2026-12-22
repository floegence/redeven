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
	if plugin.Manifest.Name != "cli-agents" || plugin.Source != officialSource() || plugin.Manifest.Version != "1.1.1" {
		t.Fatalf("unexpected official package %+v", plugin)
	}
	for path, want := range map[string]string{
		"official/cli-agents/plugin.json":                "fddc8555ba0722f153129f614cb6a3254cc706dc4a8254382ed320692dd886b8",
		"official/cli-agents/skills/cli-agents/SKILL.md": "771eabad9c6659d07c6ee7d18013c22dda12b4cef9731fe4e4ee6582623683a3",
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

func TestBuiltinCommandSkillUpgrade(t *testing.T) {
	for _, tc := range []struct {
		name                  string
		enabled, skill, drift bool
	}{
		{"enabled", true, true, false}, {"disabled", false, true, false}, {"disabled-skill", true, false, false}, {"changed-source", true, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			state := t.TempDir()
			m, err := Open(state)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { m.Close() })
			// Reconstruct the exact two-file 1.1.0 package. Check its pinned digest
			// before inserting the historical installation into a fresh registry.
			dir := filepath.Join(m.root, "packages", "2ddf5aa20bf047e52f6495b4038d2c9ab2571cabe8827b4bb0f05b5b9444e1db")
			if err := snapshotBuiltin(t.Context(), dir); err != nil {
				t.Fatal(err)
			}
			for _, name := range []string{"plugin.json", "skills/cli-agents/SKILL.md"} {
				path := filepath.Join(dir, name)
				data, err := os.ReadFile(path)
				if err != nil {
					t.Fatal(err)
				}
				old := strings.NewReplacer("1.1.1", "1.1.0", "command_run", "terminal_exec", "command_read_output", "terminal_read", "command_terminate", "terminal_terminate").Replace(string(data))
				if err := os.WriteFile(path, []byte(old), 0600); err != nil {
					t.Fatal(err)
				}
			}
			digest, err := Digest(dir)
			if err != nil || digest != filepath.Base(dir) {
				t.Fatal(digest, err)
			}
			pkg, err := Load(dir)
			if err != nil {
				t.Fatal(err)
			}
			src := officialSource()
			src.Commit = "5ac2d6fde9beeac5bdc705bda9bda7646b300ce4"
			src.Ref = src.Commit
			in := Install{Source: src, Package: pkg, ID: "fa4cb721-87bb-48fa-bf26-570a59fc242e", Revision: 4, Digest: digest, Enabled: tc.enabled, Components: map[string]ComponentState{"skill:cli-agents": {Enabled: tc.skill}}}
			next := cloneState(m.state)
			next.Installs = []Install{in}
			if err := m.saveLocked(next); err != nil {
				t.Fatal(err)
			}
			if err := m.Close(); err != nil {
				t.Fatal(err)
			}
			if tc.drift {
				if err := os.WriteFile(filepath.Join(dir, "extra"), []byte("changed"), 0600); err != nil {
					t.Fatal(err)
				}
				if restored, err := Open(state); err == nil {
					restored.Close()
					t.Fatal("accepted changed source")
				}
				if err := os.Remove(filepath.Join(dir, "extra")); err != nil {
					t.Fatal(err)
				}
			}
			for range 2 {
				restored, err := Open(state)
				if err != nil {
					t.Fatal(err)
				}
				got, err := restored.Get(in.ID)
				if err != nil || got.Revision != 5 || got.Source != officialSource() || got.Enabled != tc.enabled || got.Components["skill:cli-agents"].Enabled != tc.skill || got.Package.Manifest.Version != "1.1.1" {
					t.Fatalf("unexpected updated installation %+v", got)
				}
				if d, err := Digest(restored.Root(got)); err != nil || d != got.Digest {
					t.Fatal(d, err)
				}
				if err := restored.Close(); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}
