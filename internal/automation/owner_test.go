package automation

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
)

func TestPrivateWorkflowFollowsLoginAndSeparatesOtherLocalEntries(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "workflows.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	meta := session.Meta{ChannelID: "first", EndpointID: session.LocalEnvironmentEndpoint, NamespacePublicID: session.LocalEnvironmentNamespace, UserPublicID: "user_local", LocalAppSession: true, LocalLoginID: "first-login", CanRead: true}
	owner, err := OwnerFromSession(&meta)
	if err != nil {
		t.Fatal(err)
	}
	workflow, err := store.Create(t.Context(), owner, "private", Definition{Format: FlowFormat, Title: "Private workflow", Goal: "Read private records", MaxConcurrent: 1, TimeoutSeconds: 60})
	if err != nil {
		t.Fatal(err)
	}
	meta.ChannelID = "resumed"
	resumed, err := OwnerFromSession(&meta)
	if err != nil || resumed != owner {
		t.Fatal("renewed login lost its workflow", err)
	}
	meta.LocalLoginID = "second-login"
	other, err := OwnerFromSession(&meta)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Get(t.Context(), other, workflow.ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("independent login could read the private workflow", err)
	}
	meta.LocalHostAccess = "verified"
	host, err := OwnerFromSession(&meta)
	if err != nil || host.User != meta.UserPublicID || host == owner {
		t.Fatal("private host lost its original workflow owner", err)
	}
}

func TestPublicationRejectsRestoredOwnersAndRechecksCloudGrant(t *testing.T) {
	association := cloudfixture.Association("runtime", "remote")
	cfg := &config.Config{LocalEnvironmentPublicID: association.RuntimePublicID, CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: association.Binding.EnvPublicID, BindingGeneration: association.Binding.Generation}
	path := filepath.Join(t.TempDir(), "config.json")
	if err := config.Save(path, cfg); err != nil {
		t.Fatal(err)
	}
	lifetime, cancel := context.WithCancel(t.Context())
	defer cancel()
	meta := session.Meta{ChannelID: "cloud", UserPublicID: "member", EndpointID: cfg.EnvironmentID, NamespacePublicID: association.NamespacePublicID, FloeApp: "env", CloudBinding: association.Binding.BindingFence, CloudSession: &session.CloudSessionLease{Issuer: cfg.CloudOrigin, Lifetime: lifetime}, CanRead: true, CanWrite: true, CanExecute: true}
	owner, err := OwnerFromSession(&meta)
	if err != nil {
		t.Fatal(err)
	}
	authority, err := PublicationAuthority(&meta, path)
	if err != nil || authority.Publisher == nil {
		t.Fatal("live Cloud publication rejected", err)
	}
	resolve := func(channel string) (*session.Meta, bool) { return &meta, channel == meta.ChannelID }
	current := func() bool { return authority.Publisher.Current(cfg, owner, authority, nil, resolve) }
	if !current() || authority.Publisher.User == owner.User || authority.Publisher.Current(cfg, owner, authority, nil, nil) {
		t.Fatal("invalid initial Cloud authority")
	}
	meta.CanWrite = false
	if current() {
		t.Fatal("accepted downgraded Cloud member")
	}
	meta.CanWrite = true
	cfg.CloudAssociation.Binding.Generation++
	if current() {
		t.Fatal("accepted replaced binding")
	}
	cfg.CloudAssociation.Binding.Generation--
	personal := meta.PersonalOwner()
	meta.RestoredPersonalOwner = &personal
	if _, err := PublicationAuthority(&meta, path); !errors.Is(err, ErrUnauthorized) || current() {
		t.Fatal("restored personal owner granted execution", err)
	}
	meta.RestoredPersonalOwner = nil
	cancel()
	if current() {
		t.Fatal("accepted expired Cloud session")
	}
}
