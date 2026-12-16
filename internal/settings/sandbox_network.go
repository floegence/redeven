package settings

import (
	"context"
	"encoding/json"
	"errors"
)

// Keep proxy authentication and the endpoint it belongs to in one private
// atomic write. The public settings view never serializes this record.
type SandboxNetworkProfile struct {
	Revision      string          `json:"revision"`
	Configuration json.RawMessage `json:"configuration"`
	Password      string          `json:"password,omitempty"`
}

func (s *SecretsStore) SandboxNetwork() (*SandboxNetworkProfile, error) {
	sf, err := s.readSnapshot(false)
	if err != nil {
		return nil, err
	}
	return sf.SandboxNetwork, nil
}

func (s *SecretsStore) SaveSandboxNetwork(ctx context.Context, expected string, next SandboxNetworkProfile) error {
	unlock, err := s.lock(ctx)
	if err != nil {
		return err
	}
	defer unlock()
	sf, err := s.readSnapshot(false)
	if err != nil {
		return err
	}
	current := ""
	if sf.SandboxNetwork != nil {
		current = sf.SandboxNetwork.Revision
	}
	if current != expected || next.Revision == "" || next.Revision == current {
		return errors.New("sandbox network changed")
	}
	sf.SandboxNetwork = &next
	if err := ctx.Err(); err != nil {
		return err
	}
	return s.saveLocked(sf)
}
