package session

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
)

type PersonalDataOwner struct {
	User        string `json:"user"`
	Environment string `json:"environment"`
	Namespace   string `json:"namespace"`
}

func personalSubject(parts ...string) string {
	encoded, _ := json.Marshal(parts)
	digest := sha256.Sum256(encoded)
	return "principal_" + hex.EncodeToString(digest[:])
}

func (meta *Meta) PersonalOwner() PersonalDataOwner {
	if meta == nil || meta.UserPublicID == "" || meta.EndpointID == "" {
		return PersonalDataOwner{}
	}
	if meta.RestoredPersonalOwner != nil {
		return *meta.RestoredPersonalOwner
	}
	owner := PersonalDataOwner{User: meta.UserPublicID, Environment: meta.EndpointID, Namespace: meta.NamespacePublicID}
	if meta.LocalAppSession {
		if meta.CloudBinding != (rc.BindingFence{}) || meta.CloudSession != nil || meta.EndpointID != LocalEnvironmentEndpoint || meta.NamespacePublicID != LocalEnvironmentNamespace {
			return PersonalDataOwner{}
		}
		if meta.LocalHostAccess == "" && !meta.NativePersonalProfile {
			switch {
			case meta.LocalLoginID != "" && meta.LocalLoginID != "trusted-desktop":
				owner.User = personalSubject("local-login", meta.LocalLoginID)
			case meta.ChannelID != "" && meta.ChannelID != "local-ui":
				owner.User = personalSubject("local-channel", meta.ChannelID)
			default:
				return PersonalDataOwner{}
			}
		}
	} else if meta.CloudSession != nil || meta.CloudBinding != (rc.BindingFence{}) {
		binding := meta.CloudBinding
		if meta.CloudSession == nil || meta.CloudSession.Issuer == "" || !binding.Valid() || binding.EnvPublicID != meta.EndpointID || binding.NamespacePublicID != meta.NamespacePublicID {
			return PersonalDataOwner{}
		}
		owner = PersonalDataOwner{User: personalSubject("cloud", meta.CloudSession.Issuer, binding.CloudID, meta.NamespacePublicID, meta.UserPublicID), Environment: LocalEnvironmentEndpoint, Namespace: LocalEnvironmentNamespace}
	}
	return owner
}
