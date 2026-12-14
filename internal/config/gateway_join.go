package config

import (
	"github.com/floegence/redeven/internal/gatewaymembership"
	gp "github.com/floegence/redeven/internal/runtimegateway/protocol"
)

// PrepareGatewayJoin adds local access only. Cloud authority is unchanged.
func (c *Config) PrepareGatewayJoin(invitation gp.EnrollmentDescriptor, metadata gp.MemberMetadata) (*Config, error) {
	if c == nil {
		return nil, gatewaymembership.ErrState
	}
	if current := c.RuntimeAttachment(invitation.GatewayID); current != nil {
		if current.Leaving || current.Delegation.InvitationID != invitation.InvitationID {
			return nil, gatewaymembership.ErrConflict
		}
		next := *c
		return &next, nil
	}
	if len(c.Gateways) >= 16 {
		return nil, gatewaymembership.ErrCapacity
	}
	next := *c
	if err := next.EnsureRuntimeIDs(); err != nil {
		return nil, err
	}
	member, err := gatewaymembership.PrepareRuntime(invitation, next.LocalEnvironmentPublicID, metadata)
	if err != nil {
		return nil, err
	}
	next.SetRuntimeAttachment(invitation.GatewayID, member)
	return &next, nil
}

// Replacement is retained only as an explicit single-member operation.
func (c *Config) PrepareGatewayReplacement(invitation gp.EnrollmentDescriptor, metadata gp.MemberMetadata) (*Config, error) {
	if c == nil || len(c.Gateways) != 1 {
		return nil, gatewaymembership.ErrConflict
	}
	if c.Gateways[0].Delegation.InvitationID == invitation.InvitationID {
		return c.PrepareGatewayJoin(invitation, metadata)
	}
	if len(c.GatewayRemovalOutbox) >= 16 {
		return nil, gatewaymembership.ErrCapacity
	}
	next := *c
	next.GatewayRemovalOutbox = append(append([]gatewaymembership.RemovalDelivery(nil), c.GatewayRemovalOutbox...), c.Gateways[0].RemovalDelivery())
	next.Gateways = nil
	return next.PrepareGatewayJoin(invitation, metadata)
}

// AcknowledgeGatewayRemoval removes only the delivered generation, retaining
// unrelated configuration changes committed while the request was in flight.
func (c *Config) AcknowledgeGatewayRemoval(delivered gatewaymembership.RemovalDelivery) *Config {
	for i, item := range c.GatewayRemovalOutbox {
		if item.AttachmentID == delivered.AttachmentID && item.AttachmentVersion == delivered.AttachmentVersion {
			next := *c
			next.GatewayRemovalOutbox = append(append([]gatewaymembership.RemovalDelivery(nil), c.GatewayRemovalOutbox[:i]...), c.GatewayRemovalOutbox[i+1:]...)
			return &next
		}
	}
	return nil
}
