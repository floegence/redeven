package ai

import (
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"strconv"

	"github.com/floegence/redeven/internal/settings"
	"github.com/google/uuid"
)

// Validate the released shape before touching either durable file. A legacy
// marker cannot smuggle newer fields into an otherwise valid migration.
func validateMCPStoredShape(data []byte, version int) error {
	var raw struct {
		Servers []map[string]json.RawMessage `json:"servers"`
	}
	if json.Unmarshal(data, &raw) != nil {
		return errors.New("invalid MCP configuration; original file preserved")
	}
	for _, server := range raw.Servers {
		if _, exists := server["workspace"]; exists && version < 4 {
			return errors.New("invalid legacy MCP workspace; original file preserved")
		}
		for _, key := range []string{"credential_ref", "header_keys", "env_keys", "auth_method"} {
			if _, ok := server[key]; ok && version < 3 {
				return errors.New("invalid legacy MCP credentials; original file preserved")
			}
		}
		for _, key := range []string{"headers", "env"} {
			if _, ok := server[key]; ok && version >= 3 {
				return errors.New("MCP credentials must use a secret reference; original file preserved")
			}
		}
		if version < 3 {
			var tools []map[string]json.RawMessage
			if json.Unmarshal(server["tools"], &tools) != nil {
				return errors.New("invalid MCP tools; original file preserved")
			}
			for _, tool := range tools {
				if _, ok := tool["output_schema"]; ok {
					return errors.New("invalid legacy MCP tool; original file preserved")
				}
			}
		}
	}
	return nil
}

func (m *mcpManager) resolveMCPInput(record mcpServerRecord) (MCPServerInput, error) {
	input := record.MCPServerInput
	if record.pluginID != "" || record.nativeConnect != nil {
		return input, nil
	} // Agent Plugin credentials have their own owner.
	if input.Headers != nil || input.Env != nil {
		return MCPServerInput{}, errors.New("inline MCP credentials are unavailable")
	}
	var value settings.MCPCredential
	if record.CredentialRef != "" {
		var err error
		value, err = m.pluginSecrets.MCPCredential(record.CredentialRef)
		if err != nil {
			return MCPServerInput{}, errors.New("MCP credentials are unavailable")
		}
	}
	if !slices.Equal(record.HeaderKeys, slices.Sorted(maps.Keys(value.Headers))) || !slices.Equal(record.EnvKeys, slices.Sorted(maps.Keys(value.Env))) {
		return MCPServerInput{}, errors.New("MCP credential fields changed")
	}
	input.Headers, input.Env = value.Headers, value.Env
	input.oauth = value.OAuth
	if (input.AuthMethod == "oauth") != (value.OAuth != nil) || value.OAuth != nil && value.OAuth.Resource != input.URL {
		return MCPServerInput{}, errors.New("MCP authorization does not match the connection")
	}
	if value.OAuth != nil {
		input.oauthHandler = m.managedMCPOAuth(record)
	}
	if err := validateMCPServer(input); err != nil {
		return MCPServerInput{}, err
	}
	return input, nil
}

func (m *mcpManager) migrateMCPCredential(record *mcpServerRecord) error {
	// Deterministic metadata identity makes retry after a config-write failure
	// idempotent. No public reference is derived from credential bytes.
	ref := uuid.NewSHA1(uuid.NameSpaceURL, []byte(m.path+"\x00"+record.ID+"\x00"+strconv.FormatInt(record.Revision, 10))).String()
	return m.writeMCPCredential(record, ref)
}

func (m *mcpManager) storeMCPCredential(record *mcpServerRecord, previous *mcpServerRecord) error {
	ref := uuid.NewString()
	if previous != nil {
		prior, err := m.resolveMCPInput(*previous)
		if err != nil {
			return err
		}
		if maps.Equal(prior.Headers, record.Headers) && maps.Equal(prior.Env, record.Env) && previous.CredentialRef != "" && !record.oauthNew && prior.AuthMethod == record.AuthMethod {
			record.CredentialRef = previous.CredentialRef
			record.HeaderKeys = previous.HeaderKeys
			record.EnvKeys = previous.EnvKeys
			record.Headers, record.Env, record.oauth, record.oauthHandler = nil, nil, nil, nil
			record.oauthNew = false
			return nil
		}
	}
	return m.writeMCPCredential(record, ref)
}

func (m *mcpManager) writeMCPCredential(record *mcpServerRecord, ref string) error {
	value := settings.MCPCredential{Headers: record.Headers, Env: record.Env, OAuth: record.oauth}
	if len(value.Headers) > 0 || len(value.Env) > 0 || value.OAuth != nil {
		if err := m.pluginSecrets.PutMCPCredential(ref, value); err != nil {
			return err
		}
		record.CredentialRef = ref
	}
	record.HeaderKeys = slices.Sorted(maps.Keys(value.Headers))
	record.EnvKeys = slices.Sorted(maps.Keys(value.Env))
	record.Headers, record.Env, record.oauth, record.oauthHandler = nil, nil, nil, nil
	record.oauthNew = false
	return nil
}
