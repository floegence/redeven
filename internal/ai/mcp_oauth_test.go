package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/settings"
	"golang.org/x/oauth2"
)

func seedMCPOAuth(t *testing.T, tokenURL string) (*mcpManager, MCPServerInput) {
	t.Helper()
	manager, err := openMCPManager(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	input := MCPServerInput{ID: "authorized", Name: "Authorized", Transport: "http", URL: "https://tools.example.com/mcp", AuthMethod: "oauth", oauthNew: true, oauth: &settings.MCPOAuthCredential{Resource: "https://tools.example.com/mcp", Config: oauth2.Config{ClientID: "client", Endpoint: oauth2.Endpoint{AuthURL: "https://login.example.com/auth", TokenURL: tokenURL, AuthStyle: oauth2.AuthStyleInParams}, RedirectURL: "http://127.0.0.1:1234/mcp/callback"}, Token: oauth2.Token{AccessToken: "old-access", RefreshToken: "old-refresh", TokenType: "Bearer", Expiry: time.Now().Add(-time.Minute)}}}
	view, err := manager.Save(t.Context(), input)
	if err != nil {
		t.Fatal(err)
	}
	input.Revision = view.Servers[0].Revision
	return manager, input
}

func TestMCPOAuthRefreshSerializesAndPreservesConnectionIdentity(t *testing.T) {
	var refreshes atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			t.Error(err)
		}
		if r.Form.Get("grant_type") != "refresh_token" || r.Form.Get("refresh_token") != "old-refresh" {
			t.Error("wrong refresh authority")
		}
		refreshes.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "new-access", "refresh_token": "new-refresh", "token_type": "Bearer", "expires_in": 3600})
	}))
	defer server.Close()
	manager, input := seedMCPOAuth(t, server.URL)
	before, _ := os.ReadFile(manager.path)
	handler := manager.managedMCPOAuth(manager.servers[0])
	var workers sync.WaitGroup
	for range 8 {
		workers.Go(func() {
			source, err := handler.TokenSource(t.Context())
			if err != nil {
				t.Error(err)
				return
			}
			token, err := source.Token()
			if err != nil || token.AccessToken != "new-access" {
				t.Errorf("refresh failed: %v", err)
			}
		})
	}
	workers.Wait()
	if refreshes.Load() != 1 {
		t.Fatal("concurrent callers repeated a token refresh")
	}
	after, _ := os.ReadFile(manager.path)
	if !bytes.Equal(before, after) {
		t.Fatal("refresh changed connection revision or tool identity")
	}
	credential, err := manager.pluginSecrets.MCPCredential(manager.servers[0].CredentialRef)
	if err != nil || credential.OAuth.Token.RefreshToken != "new-refresh" {
		t.Fatal("rotated refresh token was not saved")
	}
	public, _ := json.Marshal(manager.List())
	if bytes.Contains(public, []byte("new-access")) || bytes.Contains(public, []byte("new-refresh")) || bytes.Contains(public, []byte(manager.servers[0].CredentialRef)) {
		t.Fatal("public catalog leaked authorization")
	}
	if err := manager.Delete(input.ID, input.Revision); err != nil {
		t.Fatal(err)
	}
	source, _ := handler.TokenSource(t.Context())
	if _, err := source.Token(); err == nil {
		t.Fatal("deleted connection returned cached authorization")
	}
}

func TestMCPOAuthRefreshFailureRetainsCredentialsAndLateRefreshCannotOverwriteLogin(t *testing.T) {
	for _, mode := range []string{"failure", "replaced"} {
		t.Run(mode, func(t *testing.T) {
			started := make(chan struct{}, 1)
			resume := make(chan struct{})
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				started <- struct{}{}
				if mode == "replaced" {
					select {
					case <-resume:
					case <-r.Context().Done():
						return
					}
				}
				w.Header().Set("Content-Type", "application/json")
				if mode == "failure" {
					w.WriteHeader(400)
					_, _ = w.Write([]byte(`{"error":"invalid_grant","error_description":"private-upstream-detail"}`))
					return
				}
				_, _ = w.Write([]byte(`{"access_token":"late-access","refresh_token":"late-refresh","expires_in":3600,"token_type":"Bearer"}`))
			}))
			defer server.Close()
			manager, input := seedMCPOAuth(t, server.URL)
			before, _ := os.ReadFile(manager.pluginSecrets.Path())
			source, _ := manager.managedMCPOAuth(manager.servers[0]).TokenSource(t.Context())
			out := make(chan error, 1)
			go func() { _, err := source.Token(); out <- err }()
			select {
			case <-started:
			case <-time.After(3 * time.Second):
				t.Fatal("refresh did not start")
			}
			if mode == "replaced" {
				input.oauth.Token = oauth2.Token{AccessToken: "replacement-access", RefreshToken: "replacement-refresh", TokenType: "Bearer", Expiry: time.Now().Add(time.Hour)}
				if _, err := manager.Save(t.Context(), input); err != nil {
					t.Fatal(err)
				}
				close(resume)
			}
			select {
			case err := <-out:
				if err == nil || bytes.Contains([]byte(err.Error()), []byte("private-upstream-detail")) {
					t.Fatal("failed refresh was accepted or exposed server data")
				}
			case <-time.After(3 * time.Second):
				t.Fatal("refresh did not finish")
			}
			if mode == "failure" {
				after, _ := os.ReadFile(manager.pluginSecrets.Path())
				if !bytes.Equal(before, after) {
					t.Fatal("refresh failure rewrote authorization")
				}
			} else {
				credential, err := manager.pluginSecrets.MCPCredential(manager.servers[0].CredentialRef)
				if err != nil || credential.OAuth.Token.AccessToken != "replacement-access" {
					t.Fatal("late refresh replaced the new login")
				}
			}
		})
	}
}

func TestMCPOAuthDoesNotStartFromRemoteOrPluginSettings(t *testing.T) {
	svc := newSendTurnTestServiceWithActivation(t, true)
	defer svc.Close()
	meta := testSendTurnMeta()
	_, err := svc.MCPOAuth(context.Background(), meta, "start", MCPOAuthRequest{ScopeID: "remote", Connection: &MCPServerInput{Transport: "http", URL: "https://example.com/mcp"}})
	if err == nil {
		t.Fatal("remote metadata opened local sign-in")
	}
}
