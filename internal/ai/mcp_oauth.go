package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/mcpauth"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/settings"
	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/auth"
	"golang.org/x/oauth2"
)

type mcpStaticOAuth struct{ token *oauth2.Token }

func (h mcpStaticOAuth) TokenSource(context.Context) (oauth2.TokenSource, error) {
	return oauth2.StaticTokenSource(h.token), nil
}
func (h mcpStaticOAuth) Authorize(context.Context, *http.Request, *http.Response) error {
	return errors.New("MCP sign-in is required")
}

type mcpManagedOAuth struct {
	manager *mcpManager
	record  mcpServerRecord
}

func (m *mcpManager) managedMCPOAuth(record mcpServerRecord) auth.OAuthHandler {
	if m.projectBase != nil {
		return m.projectBase.managedMCPOAuth(record)
	}
	return mcpManagedOAuth{m, record}
}
func (h mcpManagedOAuth) TokenSource(ctx context.Context) (oauth2.TokenSource, error) {
	return &mcpOAuthTokenSource{ctx, h}, nil
}
func (h mcpManagedOAuth) Authorize(context.Context, *http.Request, *http.Response) error {
	return errors.New("MCP sign-in is required")
}

func (h mcpManagedOAuth) available() bool {
	h.manager.mu.RLock()
	defer h.manager.mu.RUnlock()
	for _, current := range h.manager.servers {
		if current.ID == h.record.ID {
			return current.Revision == h.record.Revision && current.CredentialRef == h.record.CredentialRef && current.AuthMethod == "oauth"
		}
	}
	return false
}

type mcpOAuthTokenSource struct {
	ctx     context.Context
	handler mcpManagedOAuth
}

func (s *mcpOAuthTokenSource) Token() (*oauth2.Token, error) {
	h := s.handler
	mutex, _ := h.manager.oauthLocks.LoadOrStore(h.record.CredentialRef, new(sync.Mutex))
	lock := mutex.(*sync.Mutex)
	lock.Lock()
	defer lock.Unlock()
	if err := s.ctx.Err(); err != nil {
		return nil, err
	}
	if !h.available() {
		return nil, errMCPConflict
	}
	credential, err := h.manager.pluginSecrets.MCPCredential(h.record.CredentialRef)
	if err != nil || credential.OAuth == nil || credential.OAuth.Resource != h.record.URL {
		return nil, errors.New("MCP authorization is unavailable")
	}
	authorization := credential.OAuth
	if authorization.Token.Valid() {
		return &authorization.Token, nil
	}
	client := &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	ctx := context.WithValue(s.ctx, oauth2.HTTPClient, client)
	token, err := authorization.Config.TokenSource(ctx, &authorization.Token).Token()
	if err != nil {
		return nil, errors.New("MCP authorization refresh failed; sign in again")
	}
	if !h.available() {
		return nil, errMCPConflict
	}
	if err := h.manager.pluginSecrets.UpdateMCPOAuthToken(h.record.CredentialRef, authorization.Token, *token); err != nil {
		return nil, errors.New("MCP refreshed authorization could not be saved")
	}
	if err := s.ctx.Err(); err != nil {
		return nil, err
	}
	if !h.available() {
		return nil, errMCPConflict
	}
	return token, nil
}

type MCPOAuthRequest struct {
	ScopeID    string          `json:"scope_id"`
	AttemptID  string          `json:"attempt_id,omitempty"`
	ClientID   string          `json:"client_id,omitempty"`
	Connection *MCPServerInput `json:"connection,omitempty"`
}

func (s *Service) MCPOAuth(ctx context.Context, meta *session.Meta, action string, input MCPOAuthRequest) (mcpauth.Status, error) {
	if meta == nil || !meta.CanAdmin || meta.LocalHostAccess == "" || input.ScopeID == "" || len(input.ScopeID) > 128 || len(input.ClientID) > 8192 || s.mcpManager == nil || s.mcpManager.oauth == nil {
		return mcpauth.Status{}, errors.New("MCP sign-in must be managed on this device")
	}
	if err := requireRWX(meta); err != nil {
		return mcpauth.Status{}, err
	}
	owner := meta.LocalHostAccess + "\x00" + meta.ChannelID + "\x00" + meta.UserPublicID + "\x00" + meta.EndpointID + "\x00" + input.ScopeID
	m := s.mcpManager
	switch action {
	case "status":
		return m.oauth.Status(owner, input.AttemptID)
	case "cancel":
		if err := m.oauth.Cancel(owner, input.AttemptID); err != nil {
			return mcpauth.Status{}, err
		}
		return m.oauth.Status(owner, input.AttemptID)
	case "start":
		if _, err := uuid.Parse(input.AttemptID); err != nil {
			return mcpauth.Status{}, errors.New("MCP sign-in requires a stable request identity")
		}
		if input.Connection == nil {
			return mcpauth.Status{}, errors.New("MCP connection is required")
		}
		connection := *input.Connection
		if connection.Transport != "http" || len(connection.Headers) > 0 || len(connection.Env) > 0 {
			return mcpauth.Status{}, errors.New("OAuth requires an HTTP connection without inline credentials")
		}
		if connection.ID == "" {
			if connection.Revision != 0 {
				return mcpauth.Status{}, errMCPConflict
			}
			connection.ID = "mcp_" + strings.ReplaceAll(input.AttemptID, "-", "")
		}
		if strings.HasPrefix(connection.ID, "ap_") || strings.HasPrefix(connection.ID, "native_") {
			return mcpauth.Status{}, errors.New("plugin_component_managed")
		}
		connection.AuthMethod = "oauth"
		// Existing manual credentials are replaced only after the complete
		// OAuth session and discovery succeed.
		connection.Headers = map[string]string{}
		connection.Env = map[string]string{}
		probe := connection
		if probe.Name == "" {
			probe.Name = "MCP"
		}
		if err := validateMCPServer(probe); err != nil {
			return mcpauth.Status{}, err
		}
		validate := func(ctx context.Context) error {
			if err := ctx.Err(); err != nil {
				return err
			}
			m.mu.RLock()
			defer m.mu.RUnlock()
			for _, record := range m.servers {
				if record.ID == connection.ID {
					if record.Revision == connection.Revision {
						return nil
					}
					return errMCPConflict
				}
			}
			if connection.Revision != 0 {
				return errMCPConflict
			}
			return nil
		}
		identity, _ := json.Marshal(struct {
			Connection MCPServerInput
			ClientID   string
		}{connection, input.ClientID})
		return m.oauth.Start(mcpauth.Request{ID: input.AttemptID, Identity: pluginflower.Digest(identity), Owner: owner, Endpoint: connection.URL, ClientID: input.ClientID, ConnectionID: connection.ID, Validate: validate, Commit: func(ctx context.Context, credential settings.MCPOAuthCredential) error {
			connection.oauth = &credential
			connection.oauthNew = true
			_, err := m.Save(ctx, connection)
			return err
		}})
	default:
		return mcpauth.Status{}, errors.New("unsupported MCP sign-in operation")
	}
}
