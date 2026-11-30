package config_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
)

func workspaceMember(t *testing.T) (*config.Config, *session.Meta) {
	association := cloudfixture.Association("runtime-a", "cloud-a")
	cfg := &config.Config{LocalEnvironmentPublicID: association.RuntimePublicID, CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: association.Binding.EnvPublicID, BindingGeneration: association.Binding.Generation}
	meta := &session.Meta{ChannelID: "channel", UserPublicID: "member", CanRead: true, CloudBinding: association.Binding.BindingFence, EndpointID: cfg.EnvironmentID, NamespacePublicID: association.NamespacePublicID, CloudSession: &session.CloudSessionLease{Issuer: cfg.CloudOrigin, BindingPublicKey: cfg.CloudAssociation.PublicKeyB64u, Lifetime: t.Context()}}
	return cfg, meta
}

func TestMemberReadsRuntimeDataWithoutFeatureGrants(t *testing.T) {
	cfg, meta := workspaceMember(t)
	for _, read := range []bool{false, true} {
		for _, write := range []bool{false, true} {
			for _, execute := range []bool{false, true} {
				meta.CanRead, meta.CanWrite, meta.CanExecute = read, write, execute
				if cfg.CanReadLocalFlowerHistory(meta) != read || cfg.CanReadRuntimeWorkspace(meta) != read || cfg.CanWriteSharedFlowerWorkspace(meta) != (read && write && execute) {
					t.Fatalf("workspace ignored member permissions: read=%t write=%t execute=%t", read, write, execute)
				}
			}
		}
	}
}

func TestMemberWorkspaceRequiresCurrentBindingAndSession(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*config.Config, *session.Meta)
	}{
		{"disabled", func(cfg *config.Config, _ *session.Meta) { cfg.CloudAssociation.Enabled = false }},
		{"expired", func(cfg *config.Config, _ *session.Meta) {
			cfg.CloudAssociation.Binding.IdentityExpiresAtUnixMS = time.Now().Add(-time.Minute).UnixMilli()
		}},
		{"no longer approved", func(cfg *config.Config, _ *session.Meta) { cfg.CloudAssociation.ApprovalState = rc.ApprovalPending }},
		{"previous generation", func(_ *config.Config, meta *session.Meta) { meta.CloudBinding.Generation++ }},
		{"another namespace", func(_ *config.Config, meta *session.Meta) { meta.NamespacePublicID += "-other" }},
		{"another environment", func(_ *config.Config, meta *session.Meta) { meta.EndpointID += "-other" }},
		{"another runtime", func(cfg *config.Config, _ *session.Meta) { cfg.LocalEnvironmentPublicID += "-other" }},
		{"unattributed channel", func(_ *config.Config, meta *session.Meta) { meta.CloudBinding = rc.BindingFence{} }},
		{"conflicting origins", func(_ *config.Config, meta *session.Meta) { meta.LocalAppSession = true }},
		{"missing lease", func(_ *config.Config, meta *session.Meta) { meta.CloudSession = nil }},
		{"another issuer", func(_ *config.Config, meta *session.Meta) { meta.CloudSession.Issuer += "-other" }},
		{"another identity key", func(_ *config.Config, meta *session.Meta) { meta.CloudSession.BindingPublicKey += "-other" }},
		{"missing lifetime", func(_ *config.Config, meta *session.Meta) { meta.CloudSession.Lifetime = nil }},
		{"closed channel", func(_ *config.Config, meta *session.Meta) {
			lifetime, cancel := context.WithCancel(meta.CloudSession.Lifetime)
			cancel()
			meta.CloudSession.Lifetime = lifetime
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg, meta := workspaceMember(t)
			meta.CanWrite, meta.CanExecute = true, true
			tc.change(cfg, meta)
			if cfg.CanReadRuntimeWorkspace(meta) || cfg.CanReadLocalFlowerHistory(meta) || cfg.CanWriteSharedFlowerWorkspace(meta) {
				t.Fatal("stale or mismatched identity admitted")
			}
		})
	}
}

func TestLegacyFeatureGrantsAreDiscardedWithoutChangingBinding(t *testing.T) {
	cfg, meta := workspaceMember(t)
	path := filepath.Join(t.TempDir(), "config.json")
	original, err := json.Marshal(cfg)
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(original, &fields); err != nil {
		t.Fatal(err)
	}
	retired := []string{"flower_history_audience", "flower_workspace_audience", "flower_audience_origin", "flower_audience_public_key", "flower_audience_version", "plugin_audience"}
	for _, key := range retired {
		fields[key] = json.RawMessage(`null`)
	}
	fields["plugin_audience"] = json.RawMessage(`{"public_id":"old-binding"}`)
	legacy, err := json.Marshal(fields)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, legacy, 0600); err != nil {
		t.Fatal(err)
	}
	loaded, err := config.Load(path)
	if err != nil || !loaded.CanReadRuntimeWorkspace(meta) || !loaded.CanReadLocalFlowerHistory(meta) {
		t.Fatalf("existing binding lost after upgrade: %v", err)
	}
	if err := config.Save(path, loaded); err != nil {
		t.Fatal(err)
	}
	updated, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	fields = nil
	if err := json.Unmarshal(updated, &fields); err != nil {
		t.Fatal(err)
	}
	for _, key := range retired {
		if _, found := fields[key]; found {
			t.Fatalf("retired setting %s persisted", key)
		}
	}
	fields["unknown_workspace_setting"] = json.RawMessage(`true`)
	unknown, err := json.Marshal(fields)
	if err != nil {
		t.Fatal(err)
	}
	if json.Unmarshal(unknown, &config.Config{}) == nil {
		t.Fatal("unexpected field accepted")
	}
}
