// Package mcpauth owns bounded, explicit local MCP sign-in attempts. Discovery,
// registration, PKCE, issuer/state validation and token exchange belong to the
// official MCP SDK; credentials are committed by the connection owner only.
package mcpauth

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"net"
	"net/http"
	"net/url"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/authbrowser"
	"github.com/floegence/redeven/internal/settings"
	"github.com/modelcontextprotocol/go-sdk/auth"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/modelcontextprotocol/go-sdk/oauthex"
	"golang.org/x/oauth2"
)

type Status struct {
	ConnectionID string `json:"connection_id,omitempty"`
	ID           string `json:"id"`
	State        string `json:"state"`
	ErrorCode    string `json:"error_code,omitempty"`
}
type Request struct {
	ID           string
	Identity     string
	ConnectionID string
	Owner        string
	Endpoint     string
	ClientID     string
	Validate     func(context.Context) error
	Commit       func(context.Context, settings.MCPOAuthCredential) error
}
type attempt struct {
	mu       sync.Mutex
	status   Status
	owner    string
	identity string
	expires  time.Time
	cancel   context.CancelFunc
}
type Client struct {
	mu          sync.Mutex
	ctx         context.Context
	cancel      context.CancelFunc
	workers     sync.WaitGroup
	attempts    map[string]*attempt
	OpenBrowser func(context.Context, string) error
	HTTP        *http.Client
}

func New(parent context.Context) *Client {
	ctx, cancel := context.WithCancel(parent)
	return &Client{ctx: ctx, cancel: cancel, attempts: map[string]*attempt{}, OpenBrowser: authbrowser.Open, HTTP: &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

func (c *Client) Close() { c.mu.Lock(); c.cancel(); c.mu.Unlock(); c.workers.Wait() }

func (c *Client) Start(request Request) (Status, error) {
	parsed, err := url.Parse(request.Endpoint)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.Fragment != "" || parsed.RawQuery != "" || parsed.Scheme != "https" && !(parsed.Scheme == "http" && (parsed.Hostname() == "localhost" || parsed.Hostname() == "127.0.0.1" || parsed.Hostname() == "::1")) || request.Owner == "" || request.Validate == nil || request.Commit == nil {
		return Status{}, errors.New("invalid MCP sign-in request")
	}
	if request.ID == "" {
		request.ID = rand.Text()
	}
	if len(request.ID) > 128 {
		return Status{}, errors.New("invalid MCP sign-in identity")
	}
	replay := func(prior *attempt) (Status, error) {
		prior.mu.Lock()
		defer prior.mu.Unlock()
		if prior.owner != request.Owner || prior.identity != request.Identity && !(prior.identity == "" && prior.status.State == "cancelled") {
			return Status{}, errors.New("MCP sign-in identity conflicts")
		}
		return prior.status, nil
	}
	c.mu.Lock()
	prior := c.attempts[request.ID]
	c.mu.Unlock()
	if prior != nil {
		return replay(prior)
	}
	if err := request.Validate(c.ctx); err != nil {
		return Status{}, err
	}
	ctx, cancel := context.WithTimeout(c.ctx, 5*time.Minute)
	a := &attempt{status: Status{ID: request.ID, State: "preparing", ConnectionID: request.ConnectionID}, owner: request.Owner, identity: request.Identity, expires: time.Now().Add(5 * time.Minute), cancel: cancel}
	c.mu.Lock()
	if c.ctx.Err() != nil {
		c.mu.Unlock()
		cancel()
		return Status{}, errors.New("MCP sign-in is closed")
	}
	if prior := c.attempts[request.ID]; prior != nil {
		c.mu.Unlock()
		cancel()
		return replay(prior)
	}
	for id, prior := range c.attempts {
		if time.Now().After(prior.expires) {
			prior.cancel()
			delete(c.attempts, id)
		}
	}
	if len(c.attempts) >= 16 {
		c.mu.Unlock()
		cancel()
		return Status{}, errors.New("too many MCP sign-in attempts")
	}
	for _, prior := range c.attempts {
		if prior.owner == request.Owner {
			prior.cancel()
		}
	}
	c.attempts[a.status.ID] = a
	c.workers.Add(1)
	c.mu.Unlock()
	initial := a.status
	go func() { defer c.workers.Done(); defer cancel(); c.run(ctx, a, request) }()
	return initial, nil
}

func (c *Client) Status(owner, id string) (Status, error) {
	c.mu.Lock()
	a := c.attempts[id]
	c.mu.Unlock()
	if a == nil || a.owner != owner {
		return Status{}, errors.New("MCP sign-in is unavailable")
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.status, nil
}

func (c *Client) Cancel(owner, id string) error {
	c.mu.Lock()
	a := c.attempts[id]
	if a == nil && owner != "" && id != "" && len(id) <= 128 && len(c.attempts) < 16 {
		// A cancelled request can arrive before a lost start response or the
		// corresponding start admission. Reserve its identity without work.
		a = &attempt{status: Status{ID: id, State: "cancelled"}, owner: owner, expires: time.Now().Add(5 * time.Minute), cancel: func() {}}
		c.attempts[id] = a
	}
	c.mu.Unlock()
	if a == nil || a.owner != owner {
		return errors.New("MCP sign-in is unavailable")
	}
	a.cancel()
	// The same lock guards the final owner commit. Cancel either wins before
	// commit, or observes a completed commit; it cannot relabel saved state.
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.status.State != "completed" && a.status.State != "failed" {
		a.status.State = "cancelled"
	}
	return nil
}

func (c *Client) run(ctx context.Context, a *attempt, request Request) {
	fail := func(code string) {
		a.mu.Lock()
		defer a.mu.Unlock()
		if a.status.State == "completed" || a.status.State == "cancelled" {
			return
		}
		if ctx.Err() != nil {
			a.status.State = "cancelled"
			return
		}
		a.status.State = "failed"
		a.status.ErrorCode = code
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fail("callback_unavailable")
		return
	}
	defer listener.Close()
	redirect := "http://" + listener.Addr().String() + "/mcp/callback"
	result := make(chan *auth.AuthorizationResult, 1)
	var callbackMu sync.Mutex
	expectedState := ""
	consumed := false
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if r.Method != "GET" || r.URL.Path != "/mcp/callback" || r.Host != listener.Addr().String() || len(r.URL.RawQuery) > 16384 {
			w.WriteHeader(400)
			return
		}
		query := r.URL.Query()
		for _, name := range []string{"state", "code", "iss", "error"} {
			if len(query[name]) > 1 {
				w.WriteHeader(400)
				return
			}
		}
		callbackMu.Lock()
		defer callbackMu.Unlock()
		if ctx.Err() != nil || consumed || expectedState == "" || subtle.ConstantTimeCompare([]byte(query.Get("state")), []byte(expectedState)) != 1 {
			w.WriteHeader(400)
			return
		}
		if query.Get("error") != "" {
			consumed = true
			writeCallbackPage(w, r)
			if flush, ok := w.(http.Flusher); ok {
				flush.Flush()
			}
			a.cancel()
			return
		}
		if query.Get("code") == "" || len(query.Get("code")) > 8192 {
			w.WriteHeader(400)
			return
		}
		consumed = true
		result <- &auth.AuthorizationResult{Code: query.Get("code"), State: query.Get("state"), Iss: query.Get("iss")}
		writeCallbackPage(w, r)
	})
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second, MaxHeaderBytes: 16384}
	served := make(chan struct{})
	go func() { defer close(served); _ = server.Serve(listener) }()
	stop := context.AfterFunc(ctx, func() { _ = server.Close() })
	defer func() { stop(); _ = server.Close(); <-served }()
	var credential *settings.MCPOAuthCredential
	configuration := &auth.AuthorizationCodeHandlerConfig{RedirectURL: redirect, Client: c.HTTP, RequestRefreshToken: true, AuthorizationCodeFetcher: func(ctx context.Context, args *auth.AuthorizationArgs) (*auth.AuthorizationResult, error) {
		address, err := url.Parse(args.URL)
		if err != nil {
			return nil, err
		}
		callbackMu.Lock()
		expectedState = address.Query().Get("state")
		callbackMu.Unlock()
		if err := request.Validate(ctx); err != nil {
			return nil, err
		}
		a.mu.Lock()
		if ctx.Err() == nil {
			a.status.State = "waiting"
		}
		a.mu.Unlock()
		if err := c.OpenBrowser(ctx, args.URL); err != nil {
			return nil, err
		}
		select {
		case reply := <-result:
			return reply, nil
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}, NewTokenSource: func(_ context.Context, config *oauth2.Config, token *oauth2.Token) (oauth2.TokenSource, error) {
		if err := request.Validate(ctx); err != nil {
			return nil, err
		}
		credential = &settings.MCPOAuthCredential{Resource: request.Endpoint, Config: *config, Token: *token}
		return oauth2.StaticTokenSource(token), nil
	}}
	if request.ClientID != "" {
		configuration.PreregisteredClient = &oauthex.ClientCredentials{ClientID: request.ClientID}
	} else {
		configuration.DynamicClientRegistrationConfig = &auth.DynamicClientRegistrationConfig{Metadata: &oauthex.ClientRegistrationMetadata{ClientName: "Redeven Flower", RedirectURIs: []string{redirect}, GrantTypes: []string{"authorization_code", "refresh_token"}, ResponseTypes: []string{"code"}, TokenEndpointAuthMethod: "none"}}
	}
	oauth, err := auth.NewAuthorizationCodeHandler(configuration)
	if err != nil {
		fail("authorization_unavailable")
		return
	}
	connection, err := mcp.NewClient(&mcp.Implementation{Name: "Redeven Flower", Version: "1"}, nil).Connect(ctx, &mcp.StreamableClientTransport{Endpoint: request.Endpoint, HTTPClient: c.HTTP, OAuthHandler: oauth, MaxRetries: -1, DisableStandaloneSSE: true, MaxEventSize: 1 << 20}, nil)
	if err != nil {
		fail("authorization_failed")
		return
	}
	_ = connection.Close()
	if credential == nil {
		fail("authorization_not_required")
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if ctx.Err() != nil || a.status.State == "cancelled" {
		a.status.State = "cancelled"
		return
	}
	if err := request.Validate(ctx); err != nil {
		a.status.State = "failed"
		a.status.ErrorCode = "connection_changed"
		return
	}
	if err := request.Commit(ctx, *credential); err != nil {
		if ctx.Err() != nil {
			a.status.State = "cancelled"
			return
		}
		a.status.State = "failed"
		a.status.ErrorCode = "connection_save_failed"
		return
	}
	a.status.State = "completed"
}
