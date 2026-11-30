package config

import (
	"crypto/rand"
	"errors"
	"time"

	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
	"github.com/floegence/redeven/internal/session"
)

func (c *Config) SetFlowerHistoryAudience(bindingID string, generation int64) error {
	return c.setFlowerAudience(bindingID, generation, false)
}

func (c *Config) SetFlowerWorkspaceAudience(bindingID string, generation int64) error {
	return c.setFlowerAudience(bindingID, generation, true)
}

func (c *Config) setFlowerAudience(bindingID string, generation int64, collaborate bool) error {
	if c.ValidateRemoteBinding() != nil || !c.CloudAssociation.Enabled || c.CloudAssociation.ApprovalState != rc.ApprovalApproved {
		return errors.New("an active Cloud binding is required")
	}
	binding := c.CloudAssociation.Binding
	if binding.PublicID != bindingID || binding.Generation != generation || binding.IdentityExpiresAtUnixMS <= time.Now().UnixMilli() {
		return errors.New("the selected Cloud binding has changed or expired")
	}
	fence := binding.BindingFence
	c.FlowerHistoryAudience = &fence
	c.FlowerWorkspaceAudience = nil
	if collaborate {
		c.FlowerWorkspaceAudience = &fence
	}
	c.FlowerAudienceOrigin = c.CloudAssociation.CloudOrigin
	c.FlowerAudienceKey = c.CloudAssociation.PublicKeyB64u
	c.FlowerAudienceVersion = rand.Text()
	return nil
}

func (c *Config) ClearFlowerAudience() {
	c.FlowerHistoryAudience, c.FlowerWorkspaceAudience = nil, nil
	c.FlowerAudienceOrigin, c.FlowerAudienceKey = "", ""
	c.FlowerAudienceVersion = rand.Text()
}

func (c *Config) matchesFlowerAudience(fence rc.BindingFence) bool {
	return c.CloudAssociation != nil && c.FlowerHistoryAudience != nil && *c.FlowerHistoryAudience == fence &&
		c.FlowerAudienceOrigin == c.CloudAssociation.CloudOrigin && c.FlowerAudienceKey == c.CloudAssociation.PublicKeyB64u
}

func (c *Config) CanWriteSharedFlowerWorkspace(meta *session.Meta) bool {
	return c.CanReadLocalFlowerHistory(meta) && c.FlowerWorkspaceAudience != nil && *c.FlowerWorkspaceAudience == meta.CloudBinding && meta.CanWrite && meta.CanExecute
}

func (c *Config) CanReadLocalFlowerHistory(meta *session.Meta) bool {
	if c == nil || meta == nil || !meta.CanRead || meta.LocalAppSession || !c.matchesFlowerAudience(meta.CloudBinding) {
		return false
	}
	_, current := c.SessionRuntimeID(meta)
	return current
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
