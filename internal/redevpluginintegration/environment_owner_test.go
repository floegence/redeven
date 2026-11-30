package redevpluginintegration

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/sessionctx"
)

func TestPluginOwnerUsesVerifiedRuntimeAndPreservesPrivateSubjects(t *testing.T) {
	association := cloudfixture.Association("runtime-a", "cloud-a")
	cfg := &config.Config{LocalEnvironmentPublicID: "runtime-a", CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: "cloud-a", BindingGeneration: 1}
	local := &session.Meta{LocalAppSession: true, LocalHostAccess: "verified", ChannelID: "direct", EndpointID: session.LocalEnvironmentEndpoint, NamespacePublicID: session.LocalEnvironmentNamespace, UserPublicID: "member", CanRead: true}
	cloud := &session.Meta{ChannelID: "cloud", EndpointID: cfg.EnvironmentID, NamespacePublicID: association.NamespacePublicID, CloudBinding: association.Binding.BindingFence, UserPublicID: "member", CanRead: true}
	lifetime, cancel := context.WithCancel(t.Context())
	defer cancel()
	cloud.CloudSession = &session.CloudSessionLease{Lifetime: lifetime, Issuer: association.CloudOrigin}
	legacy := hashID("env", local.EndpointID)
	storage, err := selectPluginStorageOwner(cfg.LocalEnvironmentPublicID, "", "", []string{legacy})
	if err != nil || storage.ownerHash != legacy {
		t.Fatalf("local installation owner: %+v, %v", storage, err)
	}
	first, err := storage.sessionContext(local.ChannelID, local, cfg)
	if err != nil || first.OwnerUserHash != hashID("user", local.UserPublicID) {
		t.Fatalf("local subject: %+v, %v", first, err)
	}
	if _, err := storage.sessionContext(cloud.ChannelID, cloud, cfg); !errors.Is(err, sessionctx.ErrSessionRequired) {
		t.Fatalf("ungranted binding: %v", err)
	}
	if err := cfg.SetPluginAudience(cloud.CloudBinding.PublicID, cloud.CloudBinding.Generation); err != nil {
		t.Fatal(err)
	}
	second, err := storage.sessionContext(cloud.ChannelID, cloud, cfg)
	if err != nil || second.OwnerEnvHash != first.OwnerEnvHash || second.OwnerUserHash == first.OwnerUserHash || second.SessionChannelIDHash == first.SessionChannelIDHash || second.OwnerSessionHash == first.OwnerSessionHash {
		t.Fatalf("Cloud owner scope: %+v, %v", second, err)
	}
	cfg.PluginAudience = nil
	if _, err := storage.sessionContext(cloud.ChannelID, cloud, cfg); !errors.Is(err, sessionctx.ErrSessionRequired) {
		t.Fatalf("withdrawn audience: %v", err)
	}
	cancel()
	closed, err := storage.sessionIdentity(cloud.ChannelID, cloud)
	if err != nil || closed != second {
		t.Fatalf("terminal cleanup lost the original subject after revocation: %+v, %v", closed, err)
	}
}

func TestPluginStorageOwnerSelectsOnlyProvenPartitions(t *testing.T) {
	local := hashID("env", session.LocalEnvironmentEndpoint)
	durable := hashID("env", "runtime-a")
	for _, tc := range []struct {
		name, bound, hash string
		partitions        []string
		want              string
	}{
		{"new", "", "", nil, durable},
		{"local upgrade", "", "", []string{local}, local},
		{"local reopen", "runtime-a", local, []string{local}, local},
		{"new reopen", "runtime-a", durable, nil, durable},
		{"other runtime", "runtime-b", local, []string{local}, ""},
		{"unverified cloud history", "", "", []string{hashID("env", "cloud-a")}, ""},
		{"conflicting owners", "", "", []string{local, hashID("env", "cloud-a")}, ""},
		{"binding conflicts with inventory", "runtime-a", durable, []string{local}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			storage, err := selectPluginStorageOwner("runtime-a", tc.bound, tc.hash, tc.partitions)
			if tc.want == "" && err == nil || tc.want != "" && (err != nil || storage.ownerHash != tc.want) {
				t.Fatalf("storage owner: %+v, %v", storage, err)
			}
		})
	}
}

func TestRuntimePluginStorageOpensOnceForTheConfiguredEnvironment(t *testing.T) {
	state := t.TempDir()
	options := ownerScopeTestOptions(t, state)
	path := filepath.Join(state, "config.json")
	cfg := &config.Config{LocalEnvironmentPublicID: "runtime-a", PermissionPolicy: options.PermissionPolicy}
	if err := config.Save(path, cfg); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		integration, err := OpenRuntime(t.Context(), options, path)
		if err != nil {
			t.Fatal(err)
		}
		if err := integration.Close(); err != nil {
			t.Fatal(err)
		}
	}
	cfg.LocalEnvironmentPublicID = "runtime-b"
	if err := config.Save(path, cfg); err != nil {
		t.Fatal(err)
	}
	if unexpected, err := OpenRuntime(t.Context(), options, path); err == nil {
		_ = unexpected.Close()
		t.Fatal("another Runtime adopted the bound store")
	}
	inventory, err := host.InspectEnvironmentStorage(t.Context(), storagecontract.PluginRoot(state))
	if err != nil || inventory.Binding == nil || inventory.Binding.EnvironmentID != "runtime-a" || inventory.Binding.OwnerEnvHash != hashID("env", "runtime-a") {
		t.Fatalf("unexpected binding after rejected open: %+v, %v", inventory, err)
	}
}

func TestBoundPluginSessionRechecksCurrentHostPolicy(t *testing.T) {
	meta := &session.Meta{LocalAppSession: true, LocalLoginID: "login", ChannelID: "direct", EndpointID: session.LocalEnvironmentEndpoint, NamespacePublicID: session.LocalEnvironmentNamespace, UserPublicID: "member", CanRead: true, CanWrite: true, CanExecute: true}
	policy := &config.PermissionPolicy{SchemaVersion: 1, LocalMax: &config.PermissionSet{Read: true, Write: true, Execute: true}}
	adapter, err := newSessionAdapter(func(channel string) (*session.Meta, bool) { return meta, channel == meta.ChannelID }, policy)
	if err != nil {
		t.Fatal(err)
	}
	resolver := adapter.resolver
	cfg := &config.Config{LocalEnvironmentPublicID: "runtime-a", PermissionPolicy: policy}
	resolver.loadConfig = func() (*config.Config, error) { return cfg, nil }
	owner, err := selectPluginStorageOwner(cfg.LocalEnvironmentPublicID, "", "", nil)
	if err != nil {
		t.Fatal(err)
	}
	resolver.storageOwner = &owner
	issued, err := resolver.ResolveSession(t.Context(), meta.ChannelID)
	if err != nil || !issued.CanWrite {
		t.Fatalf("initial access: %+v, %v", issued, err)
	}
	policy.LocalMax = &config.PermissionSet{Read: true}
	if _, ok := resolver.cache.Get(issued); ok {
		t.Fatal("old writable plugin session survived a host policy change")
	}
	renewed, err := resolver.ResolveSession(t.Context(), meta.ChannelID)
	if err != nil || !renewed.CanRead || renewed.CanWrite {
		t.Fatalf("updated host policy: %+v, %v", renewed, err)
	}
}
