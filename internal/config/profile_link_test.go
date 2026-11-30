package config_test

import (
	"context"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
)

func TestProfileLinkRequiresCurrentIssuerBindingAndLiveLogin(t *testing.T) {
	association := cloudfixture.Association("runtime-one", "cloud-env")
	cfg := config.Config{LocalEnvironmentPublicID: "runtime-one", CloudAssociation: association, CloudID: association.CloudID, CloudOrigin: association.CloudOrigin, AccessPointOrigin: association.RegionOrigin, EnvironmentID: association.Binding.EnvPublicID, BindingGeneration: association.Binding.Generation}
	lifetime, cancel := context.WithCancel(t.Context())
	defer cancel()
	member := session.Meta{ChannelID: "channel", FloeApp: "com.floegence.redeven.agent", CodeSpaceID: "env-ui", CanRead: true, UserPublicID: "member", EndpointID: association.Binding.EnvPublicID, NamespacePublicID: association.NamespacePublicID, CloudBinding: association.Binding.BindingFence, CloudSession: &session.CloudSessionLease{Lifetime: lifetime, Issuer: cfg.CloudOrigin}}
	key, ok := cfg.ProfileLinkKey(&member)
	if !ok || key == "" {
		t.Fatal("active member has no profile link identity")
	}
	local := session.PersonalDataOwner{User: "user_local", Environment: session.LocalEnvironmentEndpoint, Namespace: session.LocalEnvironmentNamespace}
	cfg.ProfileLinks = map[string]config.ProfileLink{key: {Owner: local, Revision: "test"}}
	if owner, revision := cfg.PreferenceProfile(&member); owner != local || revision != "test" || member.PersonalOwner() == local {
		t.Fatal("link must select preferences without changing the actor")
	}
	for name, mutate := range map[string]func(*session.Meta){
		"other member": func(meta *session.Meta) { meta.UserPublicID = "another" },
		"other issuer": func(meta *session.Meta) {
			meta.CloudSession = &session.CloudSessionLease{Lifetime: lifetime, Issuer: "https://elsewhere.test"}
		},
		"other generation": func(meta *session.Meta) { meta.CloudBinding.Generation++ },
		"restored job":     func(meta *session.Meta) { meta.RestoredPersonalOwner = &local },
	} {
		t.Run(name, func(t *testing.T) {
			other := member
			mutate(&other)
			if candidate, ok := cfg.ProfileLinkKey(&other); ok && candidate == key {
				t.Fatal("reused a profile link")
			}
		})
	}
	delete(cfg.ProfileLinks, key)
	if owner, revision := cfg.PreferenceProfile(&member); owner != member.PersonalOwner() || revision != "" {
		t.Fatal("unlink did not restore original preference owner")
	}
	cancel()
	if _, ok := cfg.ProfileLinkKey(&member); ok {
		t.Fatal("expired session can still link")
	}
}
