package ai

import (
	"errors"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/ai/agentplugins"
	"github.com/floegence/redeven/internal/session"
)

func TestOfficialAgentPluginIsListedAndInstalledOffline(t *testing.T) {
	t.Setenv("REDEVEN_AGENT_AI_PLUGIN_CATALOGS", "")
	state := t.TempDir()
	svc := &Service{stateDir: state, skillManager: newSkillManager(state, state), mcpManager: &mcpManager{}}
	svc.skillManager.userHome = t.TempDir()
	if err := svc.initializeAgentPlugins(); err != nil {
		t.Fatal(err)
	}
	defer svc.agentPlugins.Close()
	meta := &session.Meta{NamespacePublicID: "namespace", EndpointID: "environment", UserPublicID: "user", CanRead: true, CanAdmin: true}
	listing, err := svc.ListAgentPlugins(meta)
	if err != nil || len(listing.Official) != 1 || listing.Official[0].ID != "cli-agents" || listing.Official[0].Version != "1.1.0" || listing.Official[0].InstalledID != "" {
		t.Fatalf("offline official listing %+v: %v", listing, err)
	}
	if len(listing.Sources) != 0 {
		t.Fatalf("unexpected remote catalogs: %+v", listing.Sources)
	}
	if _, err := svc.InstallOfficialAgentPlugin(t.Context(), &session.Meta{CanRead: true}, "cli-agents"); err == nil {
		t.Fatal("installation bypassed administrator permission")
	}
	if _, err := svc.InstallOfficialAgentPlugin(t.Context(), meta, "other"); !errors.Is(err, agentplugins.ErrUnavailable) {
		t.Fatalf("unknown package error=%v", err)
	}
	installed, err := svc.InstallOfficialAgentPlugin(t.Context(), meta, "cli-agents")
	if err != nil || installed.Package.Manifest.Name != "cli-agents" || !installed.Enabled || !installed.Components["skill:cli-agents"].Enabled {
		t.Fatalf("offline install %+v: %v", installed, err)
	}
	listing, err = svc.ListAgentPlugins(meta)
	if err != nil || len(listing.Official) != 1 || listing.Official[0].InstalledID != installed.ID || listing.Official[0].UpdateAvailable || !listing.Official[0].Enabled {
		t.Fatalf("offline installed listing %+v: %v", listing, err)
	}
	name := "cli-agents@" + installed.ID + "/cli-agents"
	activated, _, err := svc.skillManager.Activate(t.Context(), name, "full_access", false)
	if err != nil || !strings.Contains(activated.Content, "terminal_exec") || !strings.Contains(activated.Content, "Antigravity") || !strings.Contains(activated.Content, "opencode run --format json") {
		t.Fatalf("installed Skill unavailable: %v", err)
	}
	off := false
	disabled, err := svc.ChangeAgentPlugin(meta, agentplugins.Change{ID: installed.ID, Revision: installed.Revision, Enabled: &off})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.InstallOfficialAgentPlugin(t.Context(), meta, "cli-agents"); err == nil || err.Error() != "source_already_installed" {
		t.Fatalf("duplicate install: %v", err)
	}
	listing, err = svc.ListAgentPlugins(meta)
	if err != nil || len(listing.Items) != 1 || listing.Items[0].Enabled || listing.Items[0].Revision != disabled.Revision {
		t.Fatalf("duplicate changed a disabled plugin: %+v %v", listing, err)
	}
	if err := svc.RemoveAgentPlugin(meta, disabled.ID, disabled.Revision, false); err != nil {
		t.Fatal(err)
	}
	listing, err = svc.ListAgentPlugins(meta)
	if err != nil || len(listing.Items) != 0 || len(listing.Official) != 1 || listing.Official[0].InstalledID != "" {
		t.Fatalf("official gallery after removal: %+v %v", listing, err)
	}
}
