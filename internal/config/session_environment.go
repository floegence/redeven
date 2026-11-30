package config

import (
	"time"

	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
	"github.com/floegence/redeven/internal/session"
)

func (c *Config) CanReadRuntimeWorkspace(meta *session.Meta) bool {
	if _, current := c.SessionRuntimeID(meta); !current || !meta.CanRead {
		return false
	}
	if meta.LocalAppSession {
		return meta.CloudSession == nil
	}
	lease := meta.CloudSession
	return lease != nil && lease.Issuer == c.CloudOrigin && lease.BindingPublicKey == c.CloudAssociation.PublicKeyB64u && lease.Lifetime != nil && lease.Lifetime.Err() == nil
}

func (c *Config) CanReadLocalFlowerHistory(meta *session.Meta) bool {
	return meta != nil && !meta.LocalAppSession && c.CanReadRuntimeWorkspace(meta)
}

func (c *Config) CanWriteSharedFlowerWorkspace(meta *session.Meta) bool {
	return c.CanReadLocalFlowerHistory(meta) && meta.CanWrite && meta.CanExecute
}

func (c *Config) SessionRuntimeID(meta *session.Meta) (string, bool) {
	if c == nil || c.LocalEnvironmentPublicID == "" || meta == nil || meta.ChannelID == "" || meta.UserPublicID == "" {
		return "", false
	}
	if meta.LocalAppSession {
		if meta.CloudBinding != (rc.BindingFence{}) || meta.EndpointID != session.LocalEnvironmentEndpoint || meta.NamespacePublicID != session.LocalEnvironmentNamespace {
			return "", false
		}
		return c.LocalEnvironmentPublicID, true
	}
	if c.ValidateRemoteBinding() != nil {
		return "", false
	}
	association := c.CloudAssociation
	binding := association.Binding
	if !association.Enabled || association.ApprovalState != rc.ApprovalApproved || binding.IdentityExpiresAtUnixMS <= time.Now().UnixMilli() ||
		binding.BindingFence != meta.CloudBinding || binding.EnvPublicID != meta.EndpointID || binding.NamespacePublicID != meta.NamespacePublicID {
		return "", false
	}
	return c.LocalEnvironmentPublicID, true
}
