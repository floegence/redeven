package config_test

import (
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
)

func TestSessionRuntimeIDAndHistoryAudienceFollowCurrentBinding(t *testing.T) {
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
	} {
		t.Run(tc.name, func(t *testing.T) {
			association := cloudfixture.Association("runtime-a", "cloud-a")
			cfg := config.Config{LocalEnvironmentPublicID: association.RuntimePublicID, CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: association.Binding.EnvPublicID, BindingGeneration: association.Binding.Generation}
			meta := session.Meta{ChannelID: "channel", UserPublicID: "member", CanRead: true, CanWrite: true, CanExecute: true, CloudBinding: association.Binding.BindingFence, EndpointID: cfg.EnvironmentID, NamespacePublicID: association.NamespacePublicID}
			if cfg.CanReadLocalFlowerHistory(&meta) {
				t.Fatal("binding alone opened local history")
			}
			if err := cfg.SetFlowerHistoryAudience(meta.CloudBinding.PublicID, meta.CloudBinding.Generation); err != nil || !cfg.CanReadLocalFlowerHistory(&meta) || cfg.CanWriteSharedFlowerWorkspace(&meta) {
				t.Fatalf("active audience: %v", err)
			}
			if err := cfg.SetFlowerWorkspaceAudience(meta.CloudBinding.PublicID, meta.CloudBinding.Generation); err != nil || !cfg.CanWriteSharedFlowerWorkspace(&meta) {
				t.Fatalf("workspace audience: %v", err)
			}
			if cfg.CanAccessRuntimePlugins(&meta) {
				t.Fatal("Flower collaboration opened the installed plugins")
			}
			if err := cfg.SetPluginAudience(meta.CloudBinding.PublicID, meta.CloudBinding.Generation); err != nil || !cfg.CanAccessRuntimePlugins(&meta) {
				t.Fatalf("plugin audience: %v", err)
			}
			noRead := meta
			noRead.CanRead = false
			if cfg.CanAccessRuntimePlugins(&noRead) {
				t.Fatal("plugin grant replaced the channel read permission")
			}
			readOnly := meta
			readOnly.CanWrite = false
			if !cfg.CanReadLocalFlowerHistory(&readOnly) || cfg.CanWriteSharedFlowerWorkspace(&readOnly) {
				t.Fatal("workspace grant changed the reader's effective permissions")
			}
			tc.change(&cfg, &meta)
			if _, ok := cfg.SessionRuntimeID(&meta); ok || cfg.CanReadLocalFlowerHistory(&meta) || cfg.CanWriteSharedFlowerWorkspace(&meta) || cfg.CanAccessRuntimePlugins(&meta) {
				t.Fatal("stale or mismatched identity admitted")
			}
		})
	}
}
