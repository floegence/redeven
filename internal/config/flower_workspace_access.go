package config

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"

	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
)

var (
	ErrFlowerBindingUnavailable = errors.New("no verified Cloud binding")
	ErrFlowerAccessConflict     = errors.New("workspace access has changed")
	ErrFlowerAccessInvalid      = errors.New("invalid workspace access selection")
)

type FlowerAccessMode string

const (
	FlowerAccessOff         FlowerAccessMode = "off"
	FlowerAccessRead        FlowerAccessMode = "read"
	FlowerAccessCollaborate FlowerAccessMode = "collaborate"
)

type FlowerWorkspaceAccess struct {
	Binding     rc.BindingFence  `json:"binding"`
	CloudOrigin string           `json:"cloud_origin"`
	Mode        FlowerAccessMode `json:"mode"`
	CanGrant    bool             `json:"can_grant"`
	Version     string           `json:"version"`
}

func (c *Config) FlowerAccess() (FlowerWorkspaceAccess, error) {
	if c.ValidateRemoteBinding() != nil {
		return FlowerWorkspaceAccess{}, ErrFlowerBindingUnavailable
	}
	association := c.CloudAssociation
	binding := association.Binding
	access := FlowerWorkspaceAccess{Binding: binding.BindingFence, CloudOrigin: association.CloudOrigin, Mode: FlowerAccessOff,
		CanGrant: association.Enabled && association.ApprovalState == rc.ApprovalApproved && binding.IdentityExpiresAtUnixMS > time.Now().UnixMilli()}
	if c.matchesFlowerAudience(binding.BindingFence) {
		access.Mode = FlowerAccessRead
		if c.FlowerWorkspaceAudience != nil && *c.FlowerWorkspaceAudience == binding.BindingFence {
			access.Mode = FlowerAccessCollaborate
		}
	}
	payload, err := json.Marshal([]any{access, association.Revision, association.PublicKeyB64u, c.FlowerAudienceVersion})
	if err != nil {
		return FlowerWorkspaceAccess{}, err
	}
	sum := sha256.Sum256(payload)
	access.Version = hex.EncodeToString(sum[:])
	return access, nil
}

type FlowerAccessUpdate struct {
	ExpectedVersion string           `json:"expected_version"`
	Mode            FlowerAccessMode `json:"mode"`
}

func (c *Config) ApplyFlowerAccess(request FlowerAccessUpdate) error {
	current, err := c.FlowerAccess()
	if err != nil {
		return err
	}
	if request.ExpectedVersion != current.Version {
		return ErrFlowerAccessConflict
	}
	if request.Mode != FlowerAccessOff && !current.CanGrant {
		return ErrFlowerBindingUnavailable
	}
	if request.Mode == current.Mode {
		return nil
	}
	switch request.Mode {
	case FlowerAccessOff:
		c.ClearFlowerAudience()
		return nil
	case FlowerAccessRead:
		return c.SetFlowerHistoryAudience(current.Binding.PublicID, current.Binding.Generation)
	case FlowerAccessCollaborate:
		return c.SetFlowerWorkspaceAudience(current.Binding.PublicID, current.Binding.Generation)
	default:
		return ErrFlowerAccessInvalid
	}
}
