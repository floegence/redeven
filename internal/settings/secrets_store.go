package settings

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/google/uuid"
)

// SecretsStore persists user-managed secrets to a local file.
//
// It is intentionally separate from config.json:
// - config.json contains runtime metadata and the runtime-managed one-shot control artifact pool
// - secrets.json contains user-provided provider keys
//
// Secrets must never be returned back to the UI in plaintext. The UI should only see
// derived status fields such as "api_key_set".
type SecretsStore struct {
	path string
	mu   *sync.Mutex
}

var secretsStoreLocks sync.Map

func NewSecretsStore(path string) *SecretsStore {
	cleanPath := filepath.Clean(strings.TrimSpace(path))
	lock, _ := secretsStoreLocks.LoadOrStore(cleanPath, &sync.Mutex{})
	return &SecretsStore{path: cleanPath, mu: lock.(*sync.Mutex)}
}

func (s *SecretsStore) Path() string {
	if s == nil {
		return ""
	}
	return strings.TrimSpace(s.path)
}

type secretsFile struct {
	SandboxNetwork *SandboxNetworkProfile       `json:"sandbox_network,omitempty"`
	MCP            map[string]MCPCredential     `json:"mcp,omitempty"`
	AgentPlugins   map[string]map[string]string `json:"agent_plugins,omitempty"`
	SchemaVersion  int                          `json:"schema_version"`
	AI             *aiSecrets                   `json:"ai,omitempty"`
	WebSearch      *webSearchSecrets            `json:"web_search,omitempty"`
	ChatGPT        *chatGPTSecrets              `json:"chatgpt,omitempty"`
}

type aiSecrets struct {
	ProviderAPIKeys map[string]string `json:"provider_api_keys,omitempty"`
}

type webSearchSecrets struct {
	ProviderAPIKeys map[string]string `json:"provider_api_keys,omitempty"`
}

func (s *SecretsStore) getAIProviderKey(providerID string) (string, bool, error) {
	return s.providerKey(providerID, s.loadLocked)
}

func (s *SecretsStore) SnapshotAIProviderKey(providerID string) (string, bool, error) {
	return s.providerKey(providerID, func() (*secretsFile, error) { return s.readSnapshot(false) })
}

func (s *SecretsStore) providerKey(providerID string, read func() (*secretsFile, error)) (string, bool, error) {
	if s == nil {
		return "", false, errors.New("nil secrets store")
	}
	providerID = strings.TrimSpace(providerID)
	if providerID == "" {
		return "", false, errors.New("missing provider id")
	}

	sf, err := read()
	if err != nil {
		return "", false, err
	}
	if sf == nil || sf.AI == nil || len(sf.AI.ProviderAPIKeys) == 0 {
		return "", false, nil
	}
	v, ok := sf.AI.ProviderAPIKeys[providerID]
	if !ok {
		return "", false, nil
	}
	v = strings.TrimSpace(v)
	if v == "" {
		return "", false, nil
	}
	return v, true, nil
}

func (s *SecretsStore) getWebSearchProviderKey(providerID string) (string, bool, error) {
	if s == nil {
		return "", false, errors.New("nil secrets store")
	}
	providerID = strings.TrimSpace(providerID)
	if providerID == "" {
		return "", false, errors.New("missing provider id")
	}

	sf, err := s.loadLocked()
	if err != nil {
		return "", false, err
	}
	if sf == nil || sf.WebSearch == nil || len(sf.WebSearch.ProviderAPIKeys) == 0 {
		return "", false, nil
	}
	v, ok := sf.WebSearch.ProviderAPIKeys[providerID]
	if !ok {
		return "", false, nil
	}
	v = strings.TrimSpace(v)
	if v == "" {
		return "", false, nil
	}
	return v, true, nil
}

func (s *SecretsStore) HasAIProviderAPIKey(providerID string) (bool, error) {
	unlock, err := s.lock(context.Background())
	if err != nil {
		return false, err
	}
	defer unlock()
	_, ok, err := s.getAIProviderKey(providerID)
	return ok, err
}

func (s *SecretsStore) GetAIProviderAPIKey(providerID string) (string, bool, error) {
	unlock, err := s.lock(context.Background())
	if err != nil {
		return "", false, err
	}
	defer unlock()
	return s.getAIProviderKey(providerID)
}

func (s *SecretsStore) HasWebSearchProviderAPIKey(providerID string) (bool, error) {
	unlock, err := s.lock(context.Background())
	if err != nil {
		return false, err
	}
	defer unlock()
	_, ok, err := s.getWebSearchProviderKey(providerID)
	return ok, err
}

func (s *SecretsStore) GetWebSearchProviderAPIKey(providerID string) (string, bool, error) {
	unlock, err := s.lock(context.Background())
	if err != nil {
		return "", false, err
	}
	defer unlock()
	return s.getWebSearchProviderKey(providerID)
}

func (s *SecretsStore) ListAIProviderAPIKeyIDs() ([]string, error) {
	if s == nil {
		return nil, errors.New("nil secrets store")
	}
	unlock, err := s.lock(context.Background())
	if err != nil {
		return nil, err
	}
	defer unlock()
	sf, err := s.loadLocked()
	if err != nil {
		return nil, err
	}
	var keys map[string]string
	if sf != nil && sf.AI != nil {
		keys = sf.AI.ProviderAPIKeys
	}
	out := make([]string, 0, len(keys))
	for id, value := range keys {
		id = strings.TrimSpace(id)
		if id != "" && strings.TrimSpace(value) != "" {
			out = append(out, id)
		}
	}
	return out, nil
}

func (s *SecretsStore) ListWebSearchProviderAPIKeyIDs() ([]string, error) {
	if s == nil {
		return nil, errors.New("nil secrets store")
	}
	unlock, err := s.lock(context.Background())
	if err != nil {
		return nil, err
	}
	defer unlock()
	sf, err := s.loadLocked()
	if err != nil {
		return nil, err
	}
	var keys map[string]string
	if sf != nil && sf.WebSearch != nil {
		keys = sf.WebSearch.ProviderAPIKeys
	}
	out := make([]string, 0, len(keys))
	for id, value := range keys {
		id = strings.TrimSpace(id)
		if id != "" && strings.TrimSpace(value) != "" {
			out = append(out, id)
		}
	}
	return out, nil
}

func (s *SecretsStore) SetAIProviderAPIKey(providerID string, apiKey string) error {
	if s == nil {
		return errors.New("nil secrets store")
	}
	providerID = strings.TrimSpace(providerID)
	if providerID == "" {
		return errors.New("missing provider id")
	}
	apiKey = strings.TrimSpace(apiKey)
	if apiKey == "" {
		return errors.New("missing api key")
	}

	return s.ApplyAIProviderAPIKeyPatches([]AIProviderAPIKeyPatch{{ProviderID: providerID, APIKey: &apiKey}})
}

func (s *SecretsStore) ClearAIProviderAPIKey(providerID string) error {
	if s == nil {
		return errors.New("nil secrets store")
	}
	providerID = strings.TrimSpace(providerID)
	if providerID == "" {
		return errors.New("missing provider id")
	}

	return s.ApplyAIProviderAPIKeyPatches([]AIProviderAPIKeyPatch{{ProviderID: providerID, APIKey: nil}})
}

type AIProviderAPIKeyPatch struct {
	ProviderID string
	// APIKey is the new key to set. If nil, the key is cleared.
	APIKey *string
}

type WebSearchProviderAPIKeyPatch struct {
	ProviderID string
	// APIKey is the new key to set. If nil, the key is cleared.
	APIKey *string
}

func (s *SecretsStore) ApplyAIProviderAPIKeyPatches(patches []AIProviderAPIKeyPatch) error {
	if s == nil {
		return errors.New("nil secrets store")
	}
	if len(patches) == 0 {
		return nil
	}

	unlock, err := s.lock(context.Background())
	if err != nil {
		return err
	}
	defer unlock()

	sf, err := s.loadLocked()
	if err != nil {
		return err
	}
	if sf == nil {
		sf = &secretsFile{SchemaVersion: 4}
	}
	if sf.SchemaVersion == 0 {
		sf.SchemaVersion = 1
	}
	if sf.AI == nil {
		sf.AI = &aiSecrets{}
	}
	if sf.AI.ProviderAPIKeys == nil {
		sf.AI.ProviderAPIKeys = make(map[string]string)
	}

	for i := range patches {
		p := patches[i]
		providerID := strings.TrimSpace(p.ProviderID)
		if providerID == "" {
			return errors.New("missing provider id")
		}
		if p.APIKey == nil {
			delete(sf.AI.ProviderAPIKeys, providerID)
			continue
		}
		key := strings.TrimSpace(*p.APIKey)
		if key == "" {
			return errors.New("missing api key")
		}
		sf.AI.ProviderAPIKeys[providerID] = key
	}

	if len(sf.AI.ProviderAPIKeys) == 0 {
		sf.AI.ProviderAPIKeys = nil
	}
	return s.saveLocked(sf)
}

func (s *SecretsStore) ApplyWebSearchProviderAPIKeyPatches(patches []WebSearchProviderAPIKeyPatch) error {
	if s == nil {
		return errors.New("nil secrets store")
	}
	if len(patches) == 0 {
		return nil
	}

	unlock, err := s.lock(context.Background())
	if err != nil {
		return err
	}
	defer unlock()

	sf, err := s.loadLocked()
	if err != nil {
		return err
	}
	if sf == nil {
		sf = &secretsFile{SchemaVersion: 4}
	}
	if sf.SchemaVersion == 0 {
		sf.SchemaVersion = 1
	}
	if sf.WebSearch == nil {
		sf.WebSearch = &webSearchSecrets{}
	}
	if sf.WebSearch.ProviderAPIKeys == nil {
		sf.WebSearch.ProviderAPIKeys = make(map[string]string)
	}

	for i := range patches {
		p := patches[i]
		providerID := strings.TrimSpace(p.ProviderID)
		if providerID == "" {
			return errors.New("missing provider id")
		}
		if p.APIKey == nil {
			delete(sf.WebSearch.ProviderAPIKeys, providerID)
			continue
		}
		key := strings.TrimSpace(*p.APIKey)
		if key == "" {
			return errors.New("missing api key")
		}
		sf.WebSearch.ProviderAPIKeys[providerID] = key
	}

	if len(sf.WebSearch.ProviderAPIKeys) == 0 {
		sf.WebSearch.ProviderAPIKeys = nil
	}
	return s.saveLocked(sf)
}

func (s *SecretsStore) GetAIProviderAPIKeySet(providerIDs []string) (map[string]bool, error) {
	if s == nil {
		return nil, errors.New("nil secrets store")
	}
	out := make(map[string]bool, len(providerIDs))

	unlock, err := s.lock(context.Background())
	if err != nil {
		return nil, err
	}
	defer unlock()
	sf, err := s.loadLocked()
	if err != nil {
		return nil, err
	}

	var keys map[string]string
	if sf != nil && sf.AI != nil {
		keys = sf.AI.ProviderAPIKeys
	}
	for _, id := range providerIDs {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		v := strings.TrimSpace(keys[id])
		out[id] = v != ""
	}
	return out, nil
}

func (s *SecretsStore) GetWebSearchProviderAPIKeySet(providerIDs []string) (map[string]bool, error) {
	if s == nil {
		return nil, errors.New("nil secrets store")
	}
	out := make(map[string]bool, len(providerIDs))

	unlock, err := s.lock(context.Background())
	if err != nil {
		return nil, err
	}
	defer unlock()
	sf, err := s.loadLocked()
	if err != nil {
		return nil, err
	}

	var keys map[string]string
	if sf != nil && sf.WebSearch != nil {
		keys = sf.WebSearch.ProviderAPIKeys
	}
	for _, id := range providerIDs {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		v := strings.TrimSpace(keys[id])
		out[id] = v != ""
	}
	return out, nil
}

func (s *SecretsStore) loadLocked() (*secretsFile, error) {
	return s.readSnapshot(true)
}

func (s *SecretsStore) readSnapshot(publishMigration bool) (*secretsFile, error) {
	path := strings.TrimSpace(s.path)
	if path == "" {
		return nil, errors.New("missing secrets path")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return &secretsFile{SchemaVersion: 6}, nil
		}
		return nil, err
	}
	var sf secretsFile
	if err := json.Unmarshal(b, &sf); err != nil {
		return nil, err
	}
	if sf.SchemaVersion < 0 || sf.SchemaVersion > 6 || sf.SchemaVersion < 5 && sf.MCP != nil || sf.SchemaVersion < 6 && sf.SandboxNetwork != nil {
		return nil, errors.New("unsupported secrets schema")
	}
	if sf.SchemaVersion < 6 {
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(b, &fields); err != nil {
			return nil, err
		}
		if _, exists := fields["sandbox_network"]; exists {
			return nil, errors.New("unsupported secrets schema")
		}
		if _, exists := fields["mcp"]; exists && sf.SchemaVersion < 5 {
			return nil, errors.New("unsupported secrets schema")
		}
	}
	for ref, value := range sf.MCP {
		if _, err := uuid.Parse(ref); err != nil {
			return nil, errors.New("invalid MCP credential reference")
		}
		if err := validateMCPCredential(value); err != nil {
			return nil, err
		}
	}
	migrated := sf.SchemaVersion < 6
	// Keep every contiguous migration edge; existing API keys remain intact.
	if sf.SchemaVersion == 0 {
		sf.SchemaVersion = 1
	}
	if sf.SchemaVersion == 1 {
		sf.SchemaVersion = 2
	}
	if sf.SchemaVersion == 2 {
		// The registration and token bytes remain unchanged; lifecycle fields are
		// initially absent. Future writes record explicit logout and terminal facts.
		sf.SchemaVersion = 3
	}
	if sf.SchemaVersion == 3 {
		sf.SchemaVersion = 4
	}
	if sf.SchemaVersion == 4 {
		sf.SchemaVersion = 5
	}
	if sf.SchemaVersion == 5 {
		// No network profile selects the existing system resolver and host route.
		sf.SchemaVersion = 6
	}
	if migrated && publishMigration {
		if err := s.saveLocked(&sf); err != nil {
			return nil, err
		}
	}
	return &sf, nil
}

func (s *SecretsStore) saveLocked(sf *secretsFile) error {
	if sf == nil {
		return errors.New("nil secrets")
	}
	path := strings.TrimSpace(s.path)
	if path == "" {
		return errors.New("missing secrets path")
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}

	b, err := json.MarshalIndent(sf, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')

	tmp, err := os.CreateTemp(dir, ".secrets-*.tmp")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	defer func() { _ = os.Remove(tmpPath) }()
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return err
	}
	if _, err := tmp.Write(b); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpPath, path)
}
