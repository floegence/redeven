package session_test

import (
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
)

func TestPersonalOwnerSeparatesIndependentLoginsAndCloudIssuers(t *testing.T) {
	local := session.Meta{UserPublicID: "user_local", EndpointID: session.LocalEnvironmentEndpoint, NamespacePublicID: session.LocalEnvironmentNamespace, ChannelID: "first", LocalAppSession: true, LocalLoginID: "login-one"}
	first := local.PersonalOwner()
	local.ChannelID = "resumed"
	if first.User == "" || local.PersonalOwner() != first {
		t.Fatal("a resumed login lost its personal scope")
	}
	local.LocalLoginID = "login-two"
	if local.PersonalOwner() == first {
		t.Fatal("independent local logins share personal state")
	}
	local.LocalHostAccess = "verified"
	if local.PersonalOwner().User != local.UserPublicID {
		t.Fatal("verified host lost the existing local profile")
	}
	cloud := cloudfixture.Association("runtime-one", "remote-env")
	remote := session.Meta{UserPublicID: local.UserPublicID, EndpointID: cloud.Binding.EnvPublicID, NamespacePublicID: cloud.NamespacePublicID, ChannelID: "cloud", CloudBinding: cloud.Binding.BindingFence, CloudSession: &session.CloudSessionLease{Lifetime: t.Context(), Issuer: cloud.CloudOrigin}}
	member := remote.PersonalOwner()
	if member.User == "" || member == first || member == local.PersonalOwner() {
		t.Fatal("a matching user label granted access to another profile")
	}
	remote.CloudSession.Issuer = "https://other.example"
	if remote.PersonalOwner() == member {
		t.Fatal("different issuers share personal state")
	}
}
