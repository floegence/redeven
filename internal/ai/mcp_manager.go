package ai

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/ai/agentplugins"
	"github.com/floegence/redeven/internal/ai/toolnames"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/mcpauth"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/sandbox"
	"github.com/floegence/redeven/internal/settings"
	"github.com/floegence/redevplugin/v3/pkg/mutation"
	"github.com/modelcontextprotocol/go-sdk/auth"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// MCP credentials are write-only through the management API. A nil secret map
// preserves existing values; an explicitly empty map clears them.
type MCPServerInput struct {
	Workspace    *MCPWorkspace `json:"workspace,omitempty"`
	cwd          string
	oauth        *settings.MCPOAuthCredential
	oauthNew     bool
	oauthHandler auth.OAuthHandler

	ID         string            `json:"id"`
	Revision   int64             `json:"revision"`
	Name       string            `json:"name"`
	Transport  string            `json:"transport"`
	URL        string            `json:"url,omitempty"`
	Command    string            `json:"command,omitempty"`
	Args       []string          `json:"args,omitempty"`
	Headers    map[string]string `json:"headers,omitempty"`
	Env        map[string]string `json:"env,omitempty"`
	Enabled    bool              `json:"enabled"`
	AuthMethod string            `json:"auth_method,omitempty"`
}

type mcpServerRecord struct {
	nativeConnect func(context.Context, *mcp.ClientOptions) (*mcp.ClientSession, error)
	nativeSlot    string
	pluginID      string
	componentKey  string
	pluginDigest  string
	credentialRef string

	MCPServerInput
	Icons         []ExtensionIcon `json:"icons,omitempty"`
	Tools         []mcpToolRecord `json:"tools"`
	CheckedAt     int64           `json:"checked_at"`
	CredentialRef string          `json:"credential_ref,omitempty"`
	HeaderKeys    []string        `json:"header_keys,omitempty"`
	EnvKeys       []string        `json:"env_keys,omitempty"`
}
type mcpToolRecord struct {
	Name         string          `json:"name"`
	Description  string          `json:"description"`
	Schema       json.RawMessage `json:"schema"`
	OutputSchema json.RawMessage `json:"output_schema,omitempty"`
}
type MCPServerView struct {
	Workspace        *MCPWorkspace `json:"workspace,omitempty"`
	WorkingDirectory string        `json:"working_directory,omitempty"`
	AuthMethod       string        `json:"auth_method,omitempty"`
	NativeSlot       string        `json:"native_slot,omitempty"`
	PluginID         string        `json:"plugin_id,omitempty"`

	Icons      []ExtensionIcon `json:"icons,omitempty"`
	ID         string          `json:"id"`
	Revision   int64           `json:"revision"`
	Name       string          `json:"name"`
	Transport  string          `json:"transport"`
	URL        string          `json:"url,omitempty"`
	Command    string          `json:"command,omitempty"`
	Args       []string        `json:"args,omitempty"`
	HeaderKeys []string        `json:"header_keys"`
	EnvKeys    []string        `json:"env_keys"`
	Enabled    bool            `json:"enabled"`
	Tools      []mcpToolRecord `json:"tools"`
	CheckedAt  int64           `json:"checked_at"`
}
type MCPCatalog struct {
	OAuthAvailable bool            `json:"oauth_available"`
	Servers        []MCPServerView `json:"servers"`
}
type mcpStore struct {
	SchemaVersion int               `json:"schema_version"`
	Revision      int64             `json:"revision"`
	Servers       []mcpServerRecord `json:"servers"`
}
type mcpManager struct {
	sandboxDirectory func(string) bool
	resolveWorkspace func(string) (string, error)
	oauth            *mcpauth.Client
	oauthLocks       sync.Map
	plugins          *agentplugins.Manager
	pluginSecrets    *settings.SecretsStore
	projectBase      *mcpManager
	projectRoleScope *projectRoleMCPScope

	mu       sync.RWMutex
	path     string
	servers  []mcpServerRecord
	revision int64
}

var mcpIDPattern = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,47}$`)
var mcpEnvPattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
var errMCPConflict = errors.New("MCP configuration changed; refresh and try again")
var errMCPEffectUnknown = mutation.Unknown(errors.New("MCP tool outcome is unknown; do not repeat the operation"))

func openMCPManager(stateDir string) (*mcpManager, error) {
	m := &mcpManager{path: filepath.Join(stateDir, "ai", "mcp.json"), servers: []mcpServerRecord{}, pluginSecrets: settings.NewSecretsStore(filepath.Join(stateDir, "secrets.json"))}
	data, err := os.ReadFile(m.path)
	if errors.Is(err, os.ErrNotExist) {
		return m, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read MCP configuration: %w", err)
	}
	if len(data) > 4<<20 {
		return nil, errors.New("MCP configuration exceeds size limit")
	}
	var version struct {
		SchemaVersion int `json:"schema_version"`
	}
	if json.Unmarshal(data, &version) != nil || (version.SchemaVersion < 1 || version.SchemaVersion > 5) {
		return nil, errors.New("unsupported MCP configuration; original file preserved")
	}
	if err := validateMCPStoredShape(data, version.SchemaVersion); err != nil {
		return nil, err
	}
	var store mcpStore
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	var decodeErr error
	if version.SchemaVersion == 1 {
		// Keep the exact v1 shape frozen: presentation fields belong only to v2.
		var legacy struct {
			SchemaVersion int   `json:"schema_version"`
			Revision      int64 `json:"revision"`
			Servers       []struct {
				MCPServerInput
				Tools     []mcpToolRecord `json:"tools"`
				CheckedAt int64           `json:"checked_at"`
			} `json:"servers"`
		}
		decodeErr = decoder.Decode(&legacy)
		store.SchemaVersion, store.Revision = legacy.SchemaVersion, legacy.Revision
		if legacy.Servers != nil {
			store.Servers = make([]mcpServerRecord, 0, len(legacy.Servers))
			for _, entry := range legacy.Servers {
				store.Servers = append(store.Servers, mcpServerRecord{MCPServerInput: entry.MCPServerInput, Tools: entry.Tools, CheckedAt: entry.CheckedAt})
			}
		}
	} else {
		decodeErr = decoder.Decode(&store)
	}
	if decodeErr != nil {
		return nil, errors.New("invalid MCP configuration; original file preserved")
	}
	if decoder.Decode(&struct{}{}) != io.EOF || store.Revision < 1 || store.Servers == nil || len(store.Servers) > 32 {
		return nil, errors.New("unsupported MCP configuration; original file preserved")
	}
	seen := map[string]bool{}
	for _, entry := range store.Servers {
		if err := validateMCPServer(entry.MCPServerInput); err != nil || entry.Revision < 1 || entry.Revision > store.Revision || entry.CheckedAt < 0 || entry.Tools == nil || seen[entry.ID] || validateMCPTools(entry.Tools) != nil || !validMCPCatalogIcons(entry.Icons) {
			return nil, errors.New("invalid MCP configuration; original file preserved")
		}
		if store.SchemaVersion >= 5 && entry.Transport == "stdio" && entry.Workspace == nil {
			return nil, errors.New("invalid MCP workspace; original configuration preserved")
		}
		if store.SchemaVersion >= 3 {
			if _, err := m.resolveMCPInput(entry); err != nil {
				return nil, errors.New("invalid MCP credential reference; original configuration preserved")
			}
		}
		seen[entry.ID] = true
	}
	if store.SchemaVersion < 3 {
		for index := range store.Servers {
			if err := m.migrateMCPCredential(&store.Servers[index]); err != nil {
				return nil, fmt.Errorf("upgrade MCP credentials: %w", err)
			}
		}
	}
	if store.SchemaVersion < 5 {
		for i := range store.Servers {
			entry := &store.Servers[i]
			if entry.Transport == "stdio" && entry.Workspace == nil {
				entry.Workspace = &MCPWorkspace{Mode: "managed"}
				if err := m.prepareMCPWorkspace(entry.MCPServerInput); err != nil {
					return nil, fmt.Errorf("migrate MCP workspace: %w", err)
				}
			}
		}

		if err := m.persistRevision(store.Servers, store.Revision); err != nil {
			return nil, fmt.Errorf("upgrade MCP configuration: %w", err)
		}
	}
	m.servers = store.Servers
	m.revision = store.Revision
	return m, nil
}

func validateMCPServer(input MCPServerInput) error {
	if err := validateMCPWorkspace(input); err != nil {
		return err
	}
	if input.AuthMethod != "" && input.AuthMethod != "headers" && input.AuthMethod != "oauth" || input.AuthMethod == "oauth" && (input.Transport != "http" || len(input.Headers) > 0 || len(input.Env) > 0) {
		return errors.New("invalid MCP authentication method")
	}
	if !mcpIDPattern.MatchString(input.ID) || strings.TrimSpace(input.Name) == "" || len(input.Name) > 120 {
		return errors.New("provide a name and a lowercase server ID")
	}
	if len(input.URL) > 8192 || len(input.Command) > 8192 {
		return errors.New("MCP endpoint or executable exceeds the field limit")
	}
	switch input.Transport {
	case "http":
		u, err := url.Parse(input.URL)
		if err != nil || u.Host == "" || u.User != nil || u.Fragment != "" || u.RawQuery != "" || (u.Scheme != "http" && u.Scheme != "https") || input.Command != "" || len(input.Args) > 0 || len(input.Env) > 0 {
			return errors.New("provide an HTTP endpoint without credentials, query, or command fields")
		}
		if u.Scheme == "http" && u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1" && u.Hostname() != "::1" {
			return errors.New("remote MCP endpoints require HTTPS")
		}
	case "stdio":
		if strings.TrimSpace(input.Command) == "" || strings.ContainsAny(input.Command, "\x00\r\n") || input.URL != "" || len(input.Headers) > 0 {
			return errors.New("provide a local executable without HTTP fields")
		}
	default:
		return errors.New("unsupported MCP transport")
	}
	if len(input.Args) > 64 || len(input.Headers) > 32 || len(input.Env) > 64 {
		return errors.New("MCP configuration exceeds field limits")
	}
	for _, arg := range input.Args {
		if len(arg) > 8192 || strings.ContainsRune(arg, 0) {
			return errors.New("invalid command argument")
		}
	}
	for key, value := range input.Headers {
		name := http.CanonicalHeaderKey(key)
		if !mcpEnvPattern.MatchString(strings.ReplaceAll(key, "-", "_")) || strings.ContainsAny(value, "\r\n\x00") || len(value) > 8192 || name == "Host" || name == "Content-Length" || name == "Connection" || strings.HasPrefix(name, "Mcp-") || name == "Content-Type" || name == "Accept" {
			return errors.New("invalid MCP HTTP header")
		}
	}
	for key, value := range input.Env {
		if !mcpEnvPattern.MatchString(key) || strings.ContainsRune(value, 0) || len(value) > 8192 {
			return errors.New("invalid MCP environment variable")
		}
	}
	return nil
}

func validateMCPTools(items []mcpToolRecord) error {
	if len(items) > 128 {
		return errors.New("MCP server exposes more than 128 tools")
	}
	names := map[string]bool{}
	for _, item := range items {
		var schema map[string]any
		if item.Name == "" || len(item.Name) > 128 || len(item.Description) > 16384 || names[item.Name] || len(item.Schema) > 32768 || json.Unmarshal(item.Schema, &schema) != nil || schema["type"] != "object" {
			return errors.New("MCP server returned an invalid tool definition")
		}
		if _, err := resolveMCPOutputSchema(item.OutputSchema); err != nil {
			return err
		}
		names[item.Name] = true
	}
	return nil
}

func (m *mcpManager) List() MCPCatalog {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := MCPCatalog{Servers: make([]MCPServerView, 0, len(m.servers))}
	for _, entry := range m.allServersLocked() {
		headers, env := append([]string{}, entry.HeaderKeys...), append([]string{}, entry.EnvKeys...)
		out.Servers = append(out.Servers, MCPServerView{Workspace: cloneMCPWorkspace(entry.Workspace), WorkingDirectory: m.workspacePath(entry.MCPServerInput), AuthMethod: entry.AuthMethod, PluginID: entry.pluginID, ID: entry.ID, Revision: entry.Revision, Name: entry.Name, Transport: entry.Transport, URL: entry.URL, Command: entry.Command, Args: append([]string{}, entry.Args...), HeaderKeys: headers, EnvKeys: env, Enabled: entry.Enabled, Tools: append([]mcpToolRecord{}, entry.Tools...), CheckedAt: entry.CheckedAt, Icons: append([]ExtensionIcon(nil), entry.Icons...)})
	}
	return out
}

// Dependency declarations refer to the administrator's exact server ID. A
// declaration is metadata, never authority to install or start an MCP server.
func (m *mcpManager) HasDependency(dependency SkillMCPDependency) bool {
	if m == nil || dependency.Name == "" {
		return false
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	for _, server := range m.allServersLocked() {
		if server.ID == dependency.Name && server.Enabled && server.CheckedAt > 0 {
			return (dependency.Transport == "" || dependency.Transport == server.Transport) &&
				(dependency.Command == "" || dependency.Command == server.Command) &&
				(dependency.URL == "" || dependency.URL == server.URL)
		}
	}
	return false
}

func (m *mcpManager) Save(ctx context.Context, input MCPServerInput) (MCPCatalog, error) {
	if input.ID == "" {
		if input.Revision != 0 {
			return MCPCatalog{}, errMCPConflict
		}
		input.ID = "mcp_" + strings.ToLower(rand.Text())
	}
	if strings.HasPrefix(input.ID, "ap_") {
		return MCPCatalog{}, errors.New("plugin_component_managed")
	}
	input.Name = strings.TrimSpace(input.Name)
	input.Headers = maps.Clone(input.Headers)
	input.Env = maps.Clone(input.Env)
	input.Args = append([]string{}, input.Args...)
	m.mu.RLock()
	var previous *mcpServerRecord
	for _, entry := range m.servers {
		if entry.ID == input.ID {
			copy := entry
			previous = &copy
			break
		}
	}
	m.mu.RUnlock()
	if (previous == nil && input.Revision != 0) || (previous != nil && input.Revision != previous.Revision) {
		return MCPCatalog{}, errMCPConflict
	}
	// Resolve the display name independently of the stable local identity.
	// Empty names on edits preserve the saved name; new connections may adopt
	// the server's initialize metadata during the existing explicit probe.
	automaticName := input.Name == "" && previous == nil
	if input.Name == "" {
		if previous != nil {
			input.Name = previous.Name
		} else if input.Transport == "http" {
			if endpoint, err := url.Parse(input.URL); err == nil {
				input.Name = mcpDisplayName(endpoint.Hostname())
			}
		} else if input.Transport == "stdio" {
			input.Name = mcpDisplayName(filepath.Base(input.Command))
		}
	}
	if input.Workspace == nil && input.Transport == "stdio" {
		if previous == nil {
			input.Workspace = &MCPWorkspace{Mode: "managed"}
		} else {
			input.Workspace = previous.Workspace
		}
	}
	if input.Workspace != nil {
		value := *input.Workspace
		input.Workspace = &value
	}
	if input.AuthMethod == "" && previous != nil && previous.Transport == input.Transport {
		input.AuthMethod = previous.AuthMethod
	}
	var previousInput MCPServerInput
	if previous != nil {
		var err error
		previousInput, err = m.resolveMCPInput(*previous)
		if err != nil {
			return MCPCatalog{}, err
		}
		if previous.Transport == input.Transport {
			if input.Headers == nil {
				input.Headers = maps.Clone(previousInput.Headers)
			}
			if input.Env == nil {
				input.Env = maps.Clone(previousInput.Env)
			}
		}
	}
	if input.AuthMethod == "oauth" {
		if input.oauth == nil && previous != nil && previous.URL == input.URL {
			input.oauth = previousInput.oauth
			input.oauthHandler = previousInput.oauthHandler
		}
		if input.oauth == nil || input.oauth.Resource != input.URL {
			return MCPCatalog{}, errors.New("MCP sign-in is required")
		}
		if input.oauthHandler == nil {
			input.oauthHandler = mcpStaticOAuth{token: &input.oauth.Token}
		}
	} else {
		input.oauth = nil
		input.oauthHandler = nil
	}
	if err := validateMCPServer(input); err != nil {
		return MCPCatalog{}, err
	}
	if input.Workspace != nil && input.Workspace.Mode == "directory" && (previous == nil || previous.Workspace == nil || *previous.Workspace != *input.Workspace) {
		canonical, err := m.canonicalExternalMCPDirectory(input.Workspace.Path)
		if err != nil {
			return MCPCatalog{}, err
		}
		input.Workspace.Path = canonical
	}
	if input.Transport == "stdio" && input.Workspace != nil && input.Workspace.Mode == "managed" && (previous == nil || previous.Workspace == nil || previous.Workspace.Mode != "managed") {
		if err := os.MkdirAll(filepath.Dir(m.path), 0700); err != nil {
			return MCPCatalog{}, err
		}
		if err := m.prepareMCPWorkspace(input); err != nil {
			return MCPCatalog{}, err
		}
	}
	next := mcpServerRecord{MCPServerInput: input, Tools: []mcpToolRecord{}}
	// Disabling remains possible while a server is unavailable.
	if input.Enabled {
		probeCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		session, err := m.connect(probeCtx, input)
		if err != nil {
			if errors.Is(err, errMCPWorkspaceUnavailable) {
				return MCPCatalog{}, err
			}
			return MCPCatalog{}, errors.New("MCP connection failed; check the endpoint, executable, and credentials")
		}
		defer session.Close()
		for tool, err := range discoveredMCPTools(probeCtx, session) {
			if err != nil {
				return MCPCatalog{}, errors.New("MCP tool discovery failed")
			}
			record, err := discoveredMCPTool(tool)
			if err != nil {
				return MCPCatalog{}, err
			}
			next.Tools = append(next.Tools, record)
			if len(next.Tools) > 128 {
				return MCPCatalog{}, errors.New("MCP server exposes more than 128 tools")
			}
		}
		if err := validateMCPTools(next.Tools); err != nil {
			return MCPCatalog{}, err
		}
		if initialized := session.InitializeResult(); initialized != nil && initialized.ServerInfo != nil {
			if automaticName {
				for _, candidate := range []string{initialized.ServerInfo.Title, initialized.ServerInfo.Name} {
					if name := mcpDisplayName(candidate); name != "" {
						next.Name = name
						break
					}
				}
			}
			next.Icons = mcpCatalogIcons(probeCtx, input, initialized.ServerInfo.Icons)
		}
		next.CheckedAt = time.Now().UnixMilli()
	} else if previous != nil && sameMCPConnection(input, previousInput) {
		next.Tools = previous.Tools
		next.Icons = previous.Icons
		next.CheckedAt = previous.CheckedAt
	}
	m.mu.Lock()
	found := -1
	for i, entry := range m.servers {
		if entry.ID == input.ID {
			found = i
			break
		}
	}
	if (found < 0 && input.Revision != 0) || (found >= 0 && m.servers[found].Revision != input.Revision) {
		m.mu.Unlock()
		return MCPCatalog{}, errMCPConflict
	}
	next.Revision = m.revision + 1
	entries := append([]mcpServerRecord{}, m.servers...)
	if found >= 0 {
		entries[found] = next
	} else {
		if len(entries) >= 32 {
			m.mu.Unlock()
			return MCPCatalog{}, errors.New("MCP server limit reached")
		}
		entries = append(entries, next)
	}
	if err := ctx.Err(); err != nil {
		m.mu.Unlock()
		return MCPCatalog{}, err
	}
	if err := m.storeMCPCredential(&next, previous); err != nil {
		m.mu.Unlock()
		return MCPCatalog{}, err
	}
	if found >= 0 {
		entries[found] = next
	} else {
		entries[len(entries)-1] = next
	}
	err := m.persist(entries)
	if err != nil && (previous == nil || next.CredentialRef != previous.CredentialRef) {
		// persist reports only failures before its atomic rename. The new
		// immutable reference is not reachable from committed configuration.
		_ = m.pluginSecrets.DeleteMCPCredential(next.CredentialRef)
	}
	if err == nil && previous != nil && previous.CredentialRef != next.CredentialRef {
		// The metadata commit succeeded. A failed cleanup leaves an unreachable
		// private value; it must never turn a committed edit into a retryable write.
		_ = m.pluginSecrets.DeleteMCPCredential(previous.CredentialRef)
	}
	m.mu.Unlock()
	if err != nil {
		return MCPCatalog{}, err
	}
	return m.List(), nil
}

// Remote presentation metadata is plain text, bounded by the persisted name
// contract. Never split UTF-8 or expose control characters in generated labels.
func mcpDisplayName(value string) string {
	value = strings.TrimSpace(value)
	if !utf8.ValidString(value) || strings.ContainsFunc(value, unicode.IsControl) {
		return ""
	}
	if len(value) > 120 {
		value = value[:120]
		for !utf8.ValidString(value) {
			value = value[:len(value)-1]
		}
	}
	return strings.TrimSpace(value)
}

func sameMCPConnection(a, b MCPServerInput) bool {
	a.Name, b.Name = "", ""
	a.Revision, b.Revision = 0, 0
	a.Enabled, b.Enabled = false, false
	left, _ := json.Marshal(a)
	right, _ := json.Marshal(b)
	return bytes.Equal(left, right)
}

func (m *mcpManager) Check(ctx context.Context, id string, revision int64) (MCPCatalog, error) {
	m.mu.RLock()
	var input *MCPServerInput
	for _, entry := range m.servers {
		if entry.ID == id && entry.Revision == revision {
			copy := entry.MCPServerInput
			input = &copy
		}
	}
	m.mu.RUnlock()
	if input == nil {
		return MCPCatalog{}, errMCPConflict
	}
	// An explicit check re-discovers only enabled servers; disabled entries must
	// be explicitly enabled before they can launch a process or provide tools.
	if !input.Enabled {
		return MCPCatalog{}, errors.New("enable the MCP server before checking its tools")
	}
	return m.Save(ctx, *input)
}

func (m *mcpManager) Delete(id string, revision int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	entries := make([]mcpServerRecord, 0, len(m.servers))
	found := false
	var credentialRef string
	for _, entry := range m.servers {
		if entry.ID == id {
			if entry.Revision != revision {
				return errMCPConflict
			}
			found = true
			credentialRef = entry.CredentialRef
		} else {
			entries = append(entries, entry)
		}
	}
	if !found {
		return errMCPConflict
	}
	if err := m.persist(entries); err != nil {
		return err
	}
	_ = m.pluginSecrets.DeleteMCPCredential(credentialRef)
	return nil
}

func (m *mcpManager) persist(entries []mcpServerRecord) error {
	return m.persistRevision(entries, m.revision+1)
}

func (m *mcpManager) persistRevision(entries []mcpServerRecord, revision int64) error {
	data, err := json.MarshalIndent(mcpStore{SchemaVersion: 5, Revision: revision, Servers: entries}, "", "  ")
	if err != nil {
		return err
	}
	if len(data) > 4<<20 {
		return errors.New("MCP configuration exceeds size limit")
	}
	if err := os.MkdirAll(filepath.Dir(m.path), 0700); err != nil {
		return err
	}
	file, err := os.CreateTemp(filepath.Dir(m.path), ".mcp-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err := file.Write(data); err != nil {
		_ = file.Close()
		return err
	}
	if err := file.Sync(); err != nil {
		_ = file.Close()
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	if err := os.Rename(file.Name(), m.path); err != nil {
		return err
	}
	m.servers = entries
	m.revision = revision
	return nil
}

type mcpHeaderTransport struct{ headers map[string]string }

func (t mcpHeaderTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	copy := req.Clone(req.Context())
	copy.Header = req.Header.Clone()
	for key, value := range t.headers {
		fold := strings.ToLower(key)
		if fold == "host" || fold == "connection" || fold == "content-length" || fold == "transfer-encoding" || strings.HasPrefix(fold, "mcp-") {
			continue
		}
		if _, generated := copy.Header[http.CanonicalHeaderKey(key)]; !generated {
			copy.Header.Set(key, value)
		}
	}
	return http.DefaultTransport.RoundTrip(copy)
}
func connectMCP(ctx context.Context, input MCPServerInput, options ...*mcp.ClientOptions) (*mcp.ClientSession, error) {
	var transport mcp.Transport
	if input.Transport == "stdio" {
		if !filepath.IsAbs(input.cwd) {
			return nil, errMCPWorkspaceUnavailable
		}
		workspace, err := os.OpenRoot(input.cwd)
		if err != nil {
			return nil, errMCPWorkspaceUnavailable
		}
		defer workspace.Close()
		command := exec.CommandContext(ctx, input.Command, input.Args...)
		if input.Workspace != nil && input.Workspace.Sandbox {
			if command.Err != nil {
				return nil, command.Err
			}
			policy := sandbox.Policy{Roots: []sandbox.Root{{Path: input.cwd, Write: true}}, Scratch: input.cwd}
			launch, err := policy.PrepareWithEnv(input.cwd, append([]string{command.Path}, input.Args...), input.Env)
			if err != nil {
				return nil, err
			}
			defer launch.Close()
			command = exec.CommandContext(ctx, launch.Cmd.Path, launch.Cmd.Args[1:]...)
			command.Dir, command.Env, command.ExtraFiles = launch.Cmd.Dir, launch.Cmd.Env, launch.Cmd.ExtraFiles
		} else {
			// Credentials from the parent process are not inherited by external tools.
			command.Dir = input.cwd
			environment := map[string]string{}
			keyFor := func(key string) string {
				if runtime.GOOS == "windows" {
					return strings.ToUpper(key)
				}
				return key
			}
			for _, key := range []string{"PATH", "HOME", "USERPROFILE", "SystemRoot", "TMPDIR", "TEMP", "LANG"} {
				if value, ok := os.LookupEnv(key); ok {
					environment[keyFor(key)] = value
				}
			}
			for key, value := range input.Env {
				environment[keyFor(key)] = value
			}
			keys := make([]string, 0, len(environment))
			for key := range environment {
				keys = append(keys, key)
			}
			sort.Strings(keys)
			command.Env = []string{}
			for _, key := range keys {
				command.Env = append(command.Env, key+"="+environment[key])
			}
		}
		transport = &mcp.CommandTransport{Command: command, TerminateDuration: time.Second}
	} else {
		transport = &mcp.StreamableClientTransport{Endpoint: input.URL, OAuthHandler: input.oauthHandler, HTTPClient: &http.Client{Transport: mcpHeaderTransport{headers: input.Headers}, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("MCP redirects are not allowed") }}, MaxRetries: -1, DisableStandaloneSSE: true, MaxEventSize: 48 << 20}
	}
	var clientOptions *mcp.ClientOptions
	if len(options) > 0 {
		clientOptions = options[0]
	}
	return mcp.NewClient(&mcp.Implementation{Name: "Redeven Flower", Version: "1"}, clientOptions).Connect(ctx, transport, nil)
}

func mcpToolName(server mcpServerRecord, tool mcpToolRecord) string {
	if server.pluginID != "" {
		return pluginMCPToolName(server, tool)
	}
	server.Revision = 0
	server.Headers, server.Env = nil, nil
	data, _ := json.Marshal(struct {
		Server        MCPServerInput
		CredentialRef string `json:",omitempty"`
		Tool          mcpToolRecord
	}{server.MCPServerInput, server.CredentialRef, tool})
	hash := sha256.Sum256(data)
	id := server.ID
	if len(id) > 32 {
		id = id[:32]
	}
	return toolnames.MCP("mcp_" + id + "_" + hex.EncodeToString(hash[:8]))
}

func (m *mcpManager) Tools() []ToolDef { return m.toolsForPermission("") }
func (m *mcpManager) toolsForPermission(mode FlowerPermissionType) []ToolDef {
	if m == nil {
		return nil
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	if mode == FlowerPermissionWorkspace {
		return nil
	}
	if mode == FlowerPermissionAutoApproval {
		var servers []mcpServerRecord
		for _, server := range m.servers {
			if server.sandboxed() {
				servers = append(servers, server)
			}
		}
		return mcpToolsForServers(servers)
	}
	return mcpToolsForServers(m.allServersLocked())
}

func mcpToolsForServers(servers []mcpServerRecord) []ToolDef {
	out := []ToolDef{}
	for _, server := range servers {
		if server.Enabled {
			for _, tool := range server.Tools {
				label := server.Name + " / " + tool.Name
				capabilities := []ToolCapabilityClass{ToolCapabilityMutation, ToolCapabilityOpenWorld}
				if server.Transport == "stdio" {
					capabilities = append(capabilities, ToolCapabilityShell)
				}
				out = append(out, ToolDef{Name: mcpToolName(server, tool), Description: label + ": " + tool.Description, InputSchema: tool.Schema, OutputSchema: tool.OutputSchema, Mutating: true, RequiresApproval: true, Visibility: ToolVisibilityStandard, Capabilities: capabilities, Source: "mcp", Namespace: server.ID, Presentation: aitools.ToolPresentationSpec{Kind: aitools.ToolPresentationMutation, Risk: "approval", Renderer: "structured", CallLabelFallback: label, ResultLabelFallback: label, Grouping: aitools.ToolGroupingPolicy{GroupKey: "mcp"}, SummaryVersion: 1}})
			}
		}
	}
	return out
}

func (m *mcpManager) Call(ctx context.Context, name string, args map[string]any) (json.RawMessage, error) {
	return m.call(ctx, name, args, nil)
}

func (m *mcpManager) call(ctx context.Context, name string, args map[string]any, images func(*mcp.CallToolResult) error) (json.RawMessage, error) {
	if m == nil {
		return nil, errors.New("MCP is unavailable")
	}
	m.mu.RLock()
	var config *MCPServerInput
	var toolName string
	var selected mcpServerRecord
	var selectedTool mcpToolRecord
	for _, server := range m.scopedServersLocked(ctx) {
		if server.Enabled {
			for _, tool := range server.Tools {
				if mcpToolName(server, tool) == name {
					input := server.MCPServerInput
					config = &input
					selected = server
					selectedTool = tool
					toolName = tool.Name
				}
			}
		}
	}
	m.mu.RUnlock()
	if snapshot, ok := toolAuthorizationSnapshotFromContext(ctx); ok && (snapshot.PermissionType == FlowerPermissionWorkspace || snapshot.PermissionType == FlowerPermissionAutoApproval && !selected.sandboxed()) {
		return nil, errMCPWorkspaceUnavailable
	}
	if config == nil {
		return nil, errors.New("MCP tool configuration changed or is disabled")
	}
	if args == nil {
		args = map[string]any{}
	}
	if err := validateMCPToolArguments(selectedTool, args); err != nil {
		return nil, err
	}
	var session *mcp.ClientSession
	var err error
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	if plugin, ok := ctx.Value(pluginMCPAuthorityKey{}).(*pluginFlowerRun); ok {
		var selection MCPConnectionSelection
		for _, grant := range plugin.grants.MCP {
			if grant.ID == selected.ID && grant.Revision == selected.Revision && grant.Tools && grant.Access.ToolDigests[name] == pluginflower.Digest(selectedTool.Schema) {
				selection = MCPConnectionSelection{ID: grant.ID, Revision: grant.Revision, Tools: true}
				break
			}
		}
		if selection.ID == "" {
			return nil, errors.New("MCP tool is not selected for this plugin Agent")
		}
		var release func()
		session, release, err = m.connectSelectedMCP(ctx, selection, mcpSessionHooks{authorize: plugin.authorize})
		if err != nil {
			return nil, err
		}
		defer release()
	} else {
		resolved, err := m.resolveMCPInput(selected)
		if err != nil {
			return nil, err
		}
		config = &resolved
		if selected.pluginID != "" {
			in, release, err := m.plugins.Acquire(selected.pluginID, selected.Revision, selected.componentKey)
			if err != nil {
				return nil, err
			}
			defer release()
			resolved, err := m.pluginMCPInput(in, selected.componentKey)
			if err != nil {
				return nil, err
			}
			config = &resolved
		}
		session, err = m.connect(ctx, *config)
		if err != nil {
			return nil, errors.New("MCP connection failed before tool execution")
		}
		defer session.Close()
	}
	// Re-discover on this exact protocol session: cached names do not authorize
	// a server that changed its schema without a host configuration edit.
	if err := verifyMCPToolContract(ctx, session, selectedTool); err != nil {
		return nil, err
	}
	// Connection setup can overlap an administrator edit. Recheck the exact
	// revision before dispatch; an already dispatched call retains its outcome.
	m.mu.RLock()
	available := false
	for _, server := range m.scopedServersLocked(ctx) {
		if server.ID == config.ID && server.Enabled && server.Revision == config.Revision {
			for _, tool := range server.Tools {
				if mcpToolName(server, tool) == name {
					available = true
					break
				}
			}
			break
		}
	}
	m.mu.RUnlock()
	if !available {
		return nil, errors.New("MCP tool configuration changed or is disabled")
	}
	if plugin, ok := ctx.Value(pluginMCPAuthorityKey{}).(*pluginFlowerRun); ok {
		if err := plugin.authorize(ctx); err != nil {
			return nil, err
		}
	}
	result, err := session.CallTool(ctx, &mcp.CallToolParams{Name: toolName, Arguments: args})
	if err != nil {
		return nil, errMCPEffectUnknown
	}

	if err := validateMCPToolOutput(selectedTool, result); err != nil {
		return json.RawMessage(`{"invocation_completed":true,"result_unavailable":true,"stage":"output_validation"}`), mutation.Committed(err)
	}
	if images != nil {
		if err := images(result); err != nil {
			return json.RawMessage("{\"invocation_completed\":true,\"result_unavailable\":true,\"stage\":\"image_preparation\"}"), mutation.Committed(fmt.Errorf("MCP tool completed, but image retention failed: %s; inspect current state before another action", err))
		}
	}
	data, err := json.Marshal(result)
	if err != nil {
		return json.RawMessage("{\"invocation_completed\":true,\"result_unavailable\":true,\"stage\":\"result_encoding\"}"), mutation.Committed(errors.New("MCP tool returned a result, but its output could not be encoded; inspect current state"))
	}
	if len(data) > 1<<20 {
		data = json.RawMessage(`{"message":"MCP result exceeded the display limit","truncated":true}`)
	}
	if result.IsError {
		return data, mutation.Committed(errors.New("MCP server reported a tool error"))
	}
	return data, nil
}

func (s *Service) ListMCPServers() (MCPCatalog, error) {
	if s == nil || s.mcpManager == nil {
		return MCPCatalog{}, errors.New("MCP is unavailable")
	}
	return s.mcpManager.List(), nil
}
func (s *Service) SaveMCPServer(ctx context.Context, input MCPServerInput) (MCPCatalog, error) {
	if _, err := s.ListMCPServers(); err != nil {
		return MCPCatalog{}, err
	}
	return s.mcpManager.Save(ctx, input)
}
func (s *Service) CheckMCPServer(ctx context.Context, id string, revision int64) (MCPCatalog, error) {
	if _, err := s.ListMCPServers(); err != nil {
		return MCPCatalog{}, err
	}
	return s.mcpManager.Check(ctx, id, revision)
}
func (s *Service) DeleteMCPServer(id string, revision int64) (MCPCatalog, error) {
	if _, err := s.ListMCPServers(); err != nil {
		return MCPCatalog{}, err
	}
	if err := s.mcpManager.Delete(id, revision); err != nil {
		return MCPCatalog{}, err
	}
	return s.mcpManager.List(), nil
}
