package mcpauth

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/settings"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func oauthFixture(t *testing.T) *httptest.Server {
	t.Helper()
	protocol := mcp.NewServer(&mcp.Implementation{Name: "Authorized tools", Version: "1"}, nil)
	handler := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return protocol }, &mcp.StreamableHTTPOptions{Stateless: true})
	var origin string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/mcp":
			if r.Header.Get("Authorization") != "Bearer test-access" {
				w.Header().Set("WWW-Authenticate", `Bearer resource_metadata="`+origin+`/.well-known/oauth-protected-resource"`)
				w.WriteHeader(401)
				return
			}
			handler.ServeHTTP(w, r)
		case "/.well-known/oauth-protected-resource":
			_ = json.NewEncoder(w).Encode(map[string]any{"resource": origin + "/mcp", "authorization_servers": []string{origin}, "scopes_supported": []string{"tools.read", "offline_access"}})
		case "/.well-known/oauth-authorization-server":
			_ = json.NewEncoder(w).Encode(map[string]any{"issuer": origin, "authorization_endpoint": origin + "/authorize", "token_endpoint": origin + "/token", "registration_endpoint": origin + "/register", "response_types_supported": []string{"code"}, "grant_types_supported": []string{"authorization_code", "refresh_token"}, "token_endpoint_auth_methods_supported": []string{"none"}, "code_challenge_methods_supported": []string{"S256"}, "scopes_supported": []string{"tools.read", "offline_access"}, "authorization_response_iss_parameter_supported": true})
		case "/register":
			var body map[string]any
			if json.NewDecoder(r.Body).Decode(&body) != nil {
				t.Error("invalid registration")
			}
			body["client_id"] = "test-client"
			w.WriteHeader(201)
			_ = json.NewEncoder(w).Encode(body)
		case "/authorize":
			q := r.URL.Query()
			if q.Get("code_challenge_method") != "S256" || q.Get("code_challenge") == "" || q.Get("resource") != origin+"/mcp" || q.Get("client_id") != "test-client" {
				t.Error("authorization did not bind PKCE, resource and client")
			}
			callback, _ := url.Parse(q.Get("redirect_uri"))
			values := callback.Query()
			values.Set("code", "test-code")
			values.Set("state", q.Get("state"))
			values.Set("iss", origin)
			callback.RawQuery = values.Encode()
			http.Redirect(w, r, callback.String(), 302)
		case "/token":
			if err := r.ParseForm(); err != nil {
				t.Error(err)
			}
			if r.Form.Get("grant_type") != "authorization_code" || r.Form.Get("code") != "test-code" || r.Form.Get("code_verifier") == "" || r.Form.Get("resource") != origin+"/mcp" {
				t.Error("token exchange lost authorization binding")
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "test-access", "token_type": "Bearer", "refresh_token": "test-refresh", "expires_in": 3600, "scope": "tools.read offline_access"})
		default:
			w.WriteHeader(404)
		}
	}))
	origin = server.URL
	t.Cleanup(server.Close)
	return server
}

func waitStatus(t *testing.T, c *Client, owner, id, state string) Status {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	tick := time.NewTicker(10 * time.Millisecond)
	defer tick.Stop()
	for {
		status, err := c.Status(owner, id)
		if err != nil {
			t.Fatal(err)
		}
		if status.State == state {
			return status
		}
		if status.State == "failed" || status.State == "completed" || status.State == "cancelled" {
			t.Fatalf("unexpected sign-in state: %+v", status)
		}
		select {
		case <-ctx.Done():
			t.Fatalf("sign-in did not reach %s: %+v", state, status)
		case <-tick.C:
		}
	}
}

func TestOfficialSDKAuthorizationCommitsOnlyTheValidatedConnection(t *testing.T) {
	server := oauthFixture(t)
	c := New(t.Context())
	defer c.Close()
	c.OpenBrowser = func(ctx context.Context, address string) error {
		// An unrelated callback cannot consume the pending sign-in.
		authURL, _ := url.Parse(address)
		callback, _ := url.Parse(authURL.Query().Get("redirect_uri"))
		q := callback.Query()
		q.Set("state", "wrong-state")
		q.Set("code", "unrelated")
		callback.RawQuery = q.Encode()
		resp, err := http.Get(callback.String())
		if err != nil {
			return err
		}
		_ = resp.Body.Close()
		if resp.StatusCode != 400 {
			t.Error("unrelated callback accepted")
		}
		for _, kind := range []string{"host", "state", "code", "iss", "error"} {
			probe, _ := http.NewRequestWithContext(ctx, "GET", callback.String(), nil)
			values := url.Values{"state": {authURL.Query().Get("state")}, "code": {"unused"}}
			if kind == "host" {
				probe.Host = "other.example"
			} else {
				values.Set(kind, "first")
				values.Add(kind, "ambiguous")
			}
			probe.URL.RawQuery = values.Encode()
			response, err := http.DefaultClient.Do(probe)
			if err != nil {
				return err
			}
			_ = response.Body.Close()
			if response.StatusCode != 400 {
				t.Errorf("accepted %s callback", kind)
			}
		}
		req, _ := http.NewRequestWithContext(ctx, "GET", address, nil)
		req.Header.Set("Accept-Language", "zh-TW")
		resp, err = http.DefaultClient.Do(req)
		if err != nil {
			return err
		}
		body, readErr := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if readErr != nil {
			return readErr
		}
		if resp.StatusCode != 200 || !strings.Contains(string(body), "請返回 Redeven 查看登入結果") || !strings.Contains(resp.Header.Get("Content-Security-Policy"), "default-src 'none'") {
			t.Error("callback did not return the scoped completion page")
		}
		return nil
	}
	var committed atomic.Int32
	start, err := c.Start(Request{Owner: "owner-one", Endpoint: server.URL + "/mcp", ConnectionID: "tools", Validate: func(context.Context) error { return nil }, Commit: func(_ context.Context, credential settings.MCPOAuthCredential) error {
		if credential.Resource != server.URL+"/mcp" || credential.Config.ClientID != "test-client" || credential.Token.AccessToken != "test-access" || credential.Token.RefreshToken != "test-refresh" {
			return errors.New("authorization was not retained")
		}
		committed.Add(1)
		return nil
	}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Status("other-owner", start.ID); err == nil {
		t.Fatal("foreign owner observed sign-in")
	}
	if err := c.Cancel("other-owner", start.ID); err == nil {
		t.Fatal("foreign owner cancelled sign-in")
	}
	completed := waitStatus(t, c, "owner-one", start.ID, "completed")
	if committed.Load() != 1 || completed.ConnectionID != "tools" {
		t.Fatal("connection not committed exactly once")
	}
	if err := c.Cancel("owner-one", start.ID); err != nil {
		t.Fatal(err)
	}
	state, _ := c.Status("owner-one", start.ID)
	if state.State != "completed" {
		t.Fatal("late cancel relabelled saved connection")
	}
	raw, _ := json.Marshal(state)
	if strings.Contains(string(raw), "test-access") || strings.Contains(string(raw), "test-refresh") {
		t.Fatal("status exposed credentials")
	}
}

func TestCancelAndChangedConnectionRejectLateAuthorization(t *testing.T) {
	for _, mode := range []string{"cancel", "changed"} {
		t.Run(mode, func(t *testing.T) {
			server := oauthFixture(t)
			c := New(t.Context())
			defer c.Close()
			address := make(chan string, 1)
			c.OpenBrowser = func(_ context.Context, value string) error { address <- value; return nil }
			var changed atomic.Bool
			var committed atomic.Int32
			start, err := c.Start(Request{Owner: "owner", Endpoint: server.URL + "/mcp", Validate: func(context.Context) error {
				if changed.Load() {
					return errors.New("connection changed")
				}
				return nil
			}, Commit: func(context.Context, settings.MCPOAuthCredential) error { committed.Add(1); return nil }})
			if err != nil {
				t.Fatal(err)
			}
			var target string
			select {
			case target = <-address:
			case <-time.After(5 * time.Second):
				t.Fatal("browser was not opened")
			}
			if mode == "cancel" {
				if err := c.Cancel("owner", start.ID); err != nil {
					t.Fatal(err)
				}
			} else {
				changed.Store(true)
			}
			resp, err := http.Get(target)
			if err == nil {
				_ = resp.Body.Close()
			}
			want := "failed"
			if mode == "cancel" {
				want = "cancelled"
			}
			waitStatus(t, c, "owner", start.ID, want)
			c.Close()
			if committed.Load() != 0 {
				t.Fatal("late callback committed a connection")
			}
		})
	}
}

func TestCancelledRequestCannotBeStartedLate(t *testing.T) {
	c := New(t.Context())
	defer c.Close()
	if err := c.Cancel("owner", "cancelled-request"); err != nil {
		t.Fatal(err)
	}
	var validations atomic.Int32
	status, err := c.Start(Request{ID: "cancelled-request", Identity: "exact-request", Owner: "owner", Endpoint: "https://example.com/mcp", Validate: func(context.Context) error { validations.Add(1); return nil }, Commit: func(context.Context, settings.MCPOAuthCredential) error {
		t.Error("cancelled request committed")
		return nil
	}})
	if err != nil || status.State != "cancelled" || validations.Load() != 0 {
		t.Fatal("late start revived a cancelled request")
	}
}

func TestCallbackMessagesCoverEveryShippedLocaleWithoutCredentialData(t *testing.T) {
	if len(callbackMessages) != 10 {
		t.Fatal("missing callback locale")
	}
	for _, locale := range callbackLocales {
		request := httptest.NewRequest("GET", "http://127.0.0.1/mcp/callback?code=private-code&state=private-state", nil)
		request.Header.Set("Accept-Language", locale)
		response := httptest.NewRecorder()
		writeCallbackPage(response, request)
		body := response.Body.String()
		if !strings.Contains(body, callbackMessages[locale].Body) || !strings.Contains(body, `lang="`+locale+`"`) || strings.Contains(body, "private-") {
			t.Errorf("invalid callback page for %s", locale)
		}
	}
}
