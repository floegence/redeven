package config

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	"github.com/floegence/redeven/internal/session"
)

type ProfileLink struct {
	Owner    session.PersonalDataOwner `json:"owner"`
	Label    string                    `json:"label"`
	Revision string                    `json:"revision"`
}

func (c *Config) ProfileLinkKey(meta *session.Meta) (string, bool) {
	runtimeID, ok := c.SessionRuntimeID(meta)
	if !ok || !meta.CanRead || meta.RestoredPersonalOwner != nil || meta.FloeApp != "com.floegence.redeven.agent" || meta.CodeSpaceID != "env-ui" {
		return "", false
	}
	actor := meta.PersonalOwner()
	if actor.User == "" || meta.LocalHostAccess != "" || meta.NativePersonalProfile {
		return "", false
	}
	var issuerKey string
	if meta.LocalAppSession {
		if meta.CloudSession != nil || meta.LocalLoginID == "" || meta.LocalLoginID == "trusted-desktop" || meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current() {
			return "", false
		}
	} else {
		if meta.CloudSession == nil || meta.CloudSession.Issuer != c.CloudOrigin || meta.CloudSession.Lifetime == nil || meta.CloudSession.Lifetime.Err() != nil {
			return "", false
		}
		issuerKey = c.CloudAssociation.PublicKeyB64u
	}
	encoded, _ := json.Marshal([]any{"preference-link-v1", runtimeID, actor, meta.CloudBinding, issuerKey})
	digest := sha256.Sum256(encoded)
	return hex.EncodeToString(digest[:]), true
}

func (c *Config) PreferenceProfile(meta *session.Meta) (session.PersonalDataOwner, string) {
	if key, ok := c.ProfileLinkKey(meta); ok {
		if link, found := c.ProfileLinks[key]; found && link.Revision != "" && link.Owner.User != "" && link.Owner.Environment == session.LocalEnvironmentEndpoint && link.Owner.Namespace == session.LocalEnvironmentNamespace {
			return link.Owner, link.Revision
		}
	}
	return meta.PersonalOwner(), ""
}
