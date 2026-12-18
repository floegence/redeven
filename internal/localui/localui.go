package localui

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
	"github.com/floegence/flowersec/flowersec-go/v8/controlplane"
	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/agent"
	"github.com/floegence/redeven/internal/codeapp/appserver"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/diagnostics"
	envui "github.com/floegence/redeven/internal/envapp/ui"
	"github.com/floegence/redeven/internal/portforward"
	"github.com/floegence/redeven/internal/runtimeidentity"
	"github.com/floegence/redeven/internal/runtimemanagement"
	"github.com/floegence/redeven/internal/runtimeservice"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionhop"
	"github.com/floegence/redeven/internal/webbinding"
)

const (
	// LocalEnvPublicID is the fixed env_public_id used for Local UI mode.
	LocalEnvPublicID = session.LocalEnvironmentEndpoint

	localAccessResumeHeader       = "X-Redeven-Access-Resume"
	localDesktopBridgeTokenHeader = "X-Redeven-Desktop-Bridge-Token"
	localBridgeAuthorityHeader    = "X-Redeven-Bridge-Authority"

	localNamespacePublicID = session.LocalEnvironmentNamespace
	localUserPublicID      = "user_local"
	localUserEmail         = "local@redeven"

	defaultPluginSessionReadyTimeout = 15 * time.Second
)

type Options struct {
	WebBindings              *webbinding.Store
	Logger                   *slog.Logger
	Bind                     BindSpec
	Protocol                 string
	ConfiguredBind           BindSpec
	AllowDefaultPortFallback bool

	DisableSelfUpgrade bool
	EffectiveRunMode   string
	RemoteEnabled      bool
	AccessPointOrigin  string
	CloudID            string
	EnvPublicID        string

	// AppServer is the Env App local API and proxy handler mounted under /_redeven_proxy/*.
	AppServer *appserver.Server

	// Agent serves direct sessions (RPC/streams) after a successful E2EE handshake.
	Agent *agent.Agent

	// ConfigPath is the absolute path to the runtime config file.
	// It is used to compute the local permission cap and to render Settings consistently.
	ConfigPath string
	StateRoot  string

	RuntimeControlSocketPath string

	// Version is the runtime build version (used by /api/local/agent/version/latest).
	Version string

	// Diagnostics stores structured debug-only request timing events.
	Diagnostics *diagnostics.Store

	// AccessGate protects the local browser entry when password mode is enabled.
	AccessGate *accessgate.Gate

	// deviceCA is supplied only by package tests. Production startup always
	// loads and validates the explicitly generated serving identity from StateDir.
	deviceCA *deviceCA
}

type Server struct {
	webBindings       *webbinding.Store
	closeMu           sync.Mutex
	nativeBridges     sync.Map // *nativeRuntimeBridge -> context.CancelFunc
	nativeBridgeCount atomic.Int32
	nativeAccess      sync.Map // *nativeCodeAccess -> access-session cancellation
	log               *slog.Logger

	bind                     BindSpec
	configuredBind           BindSpec
	allowDefaultPortFallback bool
	defaultPortFallbackUsed  bool
	protocol                 string
	configPath               string
	stateRoot                string
	stateDir                 string
	runtimeControlSockPath   string
	version                  string
	selfUpgradeDisabled      bool
	effectiveRunMode         string
	remoteEnabled            bool
	controlplaneBaseURL      string
	controlplaneProviderID   string
	envPublicID              string
	localPermissionCap       *config.PermissionSet

	appServer *appserver.Server
	a         *agent.Agent
	diag      *diagnostics.Store

	accessGate *accessgate.Gate
	exposure   runtimemanagement.LocalUIExposure

	latestVersionResolver latestVersionResolver

	// Lock order is pendingMu -> directMu when both admission and active state
	// must change atomically. authMu is never held with either lock.
	pendingMu                 sync.Mutex
	pending                   map[string]pendingDirect
	directMu                  sync.Mutex
	directClosing             bool
	pluginAccess              map[string]*pluginAccessSession
	activePluginSession       map[string]activePluginSessionBinding
	pluginSessionReadyTimeout time.Duration

	authorityMu           sync.RWMutex
	publicAccess          *publicAccessSnapshot
	publicBound           []netip.Addr
	publicPort            int
	addressRefreshMu      sync.Mutex
	addressRefreshClosed  bool
	addressRefreshCancel  context.CancelFunc
	addressRefreshDone    chan struct{}
	resolveAccessHosts    func(BindSpec) ([]netip.Addr, error)
	signAccessCertificate func(*deviceCA, []string) (tls.Certificate, string, error)

	listeners []net.Listener
	deviceCA  *deviceCA
	tlsConfig *tls.Config

	networkServers []*flowersec.WebSocketHTTPServer

	desktopBridgeListener  net.Listener
	desktopBridgeServer    *http.Server
	desktopBridgeDirect    http.Handler
	localUIBridgeURL       string
	localUIBridgeToken     string
	desktopBrowserHandoffs desktopBrowserHandoffStore

	runtimeControl *runtimeControlServer
	runtimeStatus  *runtimemanagement.Server
	acceptor       *flowersec.Acceptor
	authMu         sync.Mutex
	handlerCleanup map[string]func()
	authStore      *localAuthorizationStore
}

type pendingDirect struct {
	webCarrierBinding         webbinding.Binding
	entryScope                string
	externalOrigin            string
	pluginCredentialHash      [sha256.Size]byte
	accessSessionID           string
	initExpireAtUnixS         int64
	meta                      session.Meta
	traceID                   string
	connectArtifactIssuedAtMs int64
	// settled is shared with the eventual active binding so readiness requests
	// can wait while Flowersec is still promoting this pending channel.
	settled    chan struct{}
	activation *session.LocalActivation
}

type pluginAccessState uint8

const (
	pluginAccessActive pluginAccessState = iota + 1
	pluginAccessClosing
	pluginAccessClosed
)

type pluginAccessSession struct {
	state     pluginAccessState
	expiresAt time.Time
	pending   map[string]struct{}
	issuing   int
}

type activePluginSessionBinding struct {
	accessSessionID string
	session         flowersec.Session
	credentialHash  [sha256.Size]byte
	state           pluginSessionBindingState
	settled         chan struct{}
	activation      *session.LocalActivation
}

type pluginSessionBindingState uint8

const (
	pluginSessionBindingInitializing pluginSessionBindingState = iota + 1
	pluginSessionBindingReady
	pluginSessionBindingClosed
)

type localAccessSessionContextKey struct{}

type localAccessSessionContext struct {
	accessSessionID string
	expiresAt       time.Time
}

func (s *Server) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/", s.handleRoot)
	mux.HandleFunc(localRuntimeBrowserMintPath, s.handleLocalRuntimeBrowserMint)
	mux.HandleFunc("/cs/", s.handleCodeSpace)
	mux.HandleFunc("/api/local/codespaces/", s.handleNativeCodeSpace)
	mux.HandleFunc(webApplicationPath, s.handleWebApplication)
	mux.HandleFunc("/pf/", s.handlePortForward)
	// Browsers may request these root-level assets regardless of the actual SPA base path.
	// Keep them available to avoid noisy 404s in Local UI mode.
	mux.HandleFunc("/favicon.ico", s.handleFavicon)
	mux.HandleFunc("/logo.png", s.handleLogo)
	mux.HandleFunc("/api/local/access/status", s.handleAccessStatus)
	mux.HandleFunc("/api/local/runtime/health", s.handleRuntimeHealth)
	mux.HandleFunc("/api/local/access/unlock", s.handleAccessUnlock)
	mux.HandleFunc("/api/local/access/logout", s.handleAccessLogout)
	mux.HandleFunc("/api/local/runtime", s.handleRuntime)
	mux.HandleFunc("/api/local/direct/connect_artifact", s.handleConnectArtifact)
	mux.HandleFunc("/api/local/direct/artifact/spend", s.handleArtifactSpend)
	mux.HandleFunc("/api/local/app/session/ready", s.handlePluginSessionReady)
	mux.HandleFunc("/api/local/environment", s.handleEnvironment)
	mux.HandleFunc("/api/local/agent/version/latest", s.handleLatestVersion)
	mux.HandleFunc("/_redevplugin/api/plugins", s.handlePluginPlatform)
	mux.HandleFunc("/_redevplugin/api/plugins/", s.handlePluginPlatform)
	// Reuse the existing app server for Env App UI and management APIs.
	mux.HandleFunc("/_redeven_proxy/", s.handleEnvAppProxy)
	var handler http.Handler = s.withLocalRuntimeBrowserAccess(mux)
	if s.diag != nil {
		handler = s.withDiagnostics(handler)
	}
	secured := withLocalUISecurityHeaders(handler)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Native editor responses own their CSP and embedding policy. The listener,
		// resource permission, generation, and AccessGate checks still apply.
		if strings.HasPrefix(r.URL.Path, "/api/local/codespaces/") || strings.HasPrefix(r.URL.Path, webApplicationPath) {
			handler.ServeHTTP(w, r)
			return
		}
		secured.ServeHTTP(w, r)
	})
}

func (s *Server) HandlerForDesktopBridge() http.Handler {
	if s == nil {
		return http.NotFoundHandler()
	}
	next := s.handler()
	var listenerAuthority string
	if s.desktopBridgeListener != nil {
		listenerAuthority = s.desktopBridgeListener.Addr().String()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r == nil {
			http.Error(w, "invalid Local UI request", http.StatusBadRequest)
			return
		}
		forwarded := r.Header.Values(localBridgeAuthorityHeader)
		r.Header.Del(localBridgeAuthorityHeader)
		if origin, ok := desktopPluginWebOrigin(r.Host); ok {
			s.servePluginWebSurface(w, r, origin)
			return
		}
		forwardID, portForwardOrigin := desktopBridgePortForwardAuthority(r.Host)
		bridgeAuthority := ""
		if !portForwardOrigin {
			var err error
			bridgeAuthority, err = canonicalLoopbackAuthority(r.Host)
			if err != nil {
				http.Error(w, "invalid Local UI bridge authority", http.StatusMisdirectedRequest)
				return
			}
		} else {
			var ok bool
			bridgeAuthority, ok = canonicalDesktopBridgePortForwardAuthority(r.Host, forwardID)
			if !ok {
				http.Error(w, "invalid Local UI bridge authority", http.StatusMisdirectedRequest)
				return
			}
			if s.redeemDesktopBrowserHandoff(w, r, bridgeAuthority, forwardID) {
				return
			}
		}
		expectedToken := strings.TrimSpace(s.localUIBridgeToken)
		presentedToken := strings.TrimSpace(r.Header.Get(localDesktopBridgeTokenHeader))
		bridgeAuthorized := expectedToken != "" && len(presentedToken) == len(expectedToken) && subtle.ConstantTimeCompare([]byte(presentedToken), []byte(expectedToken)) == 1
		browserAuthorized := portForwardOrigin && s.desktopBrowserHandoffs.authorize(bridgeAuthority, forwardID, r.Cookies())
		if !bridgeAuthorized && !browserAuthorized {
			http.Error(w, "Desktop-only Local UI bridge; open this Environment from Desktop", http.StatusUnauthorized)
			return
		}
		if r.Body != nil {
			r.Body = http.MaxBytesReader(w, r.Body, localUIBodyLimit)
		}
		trustedRequest := withTrustedLocalUIBridge(r)
		trustedRequest.Header.Del(localDesktopBridgeTokenHeader)
		if bridgeAuthorized && !portForwardOrigin && s.appServer != nil {
			trustedRequest = s.appServer.WithTessivenDesktopSource(trustedRequest, r.Header.Get("X-Redeven-Tessiven-Source"))
		}
		trustedRequest.Header.Del("X-Redeven-Tessiven-Source")
		if bridgeAuthorized && !portForwardOrigin && r.Header.Get("X-Redeven-Host-Access") == "local_host" {
			trustedRequest = appserver.WithVerifiedLocalHost(trustedRequest, s.localUIBridgeToken)
		}
		trustedRequest.Header.Del("X-Redeven-Host-Access")
		if portForwardOrigin {
			if s.appServer == nil {
				http.NotFound(w, trustedRequest)
				return
			}
			appserver.StripLocalUIPortForwardBrowserSessionCookie(trustedRequest)
			s.appServer.ServeHTTP(w, appserver.WithLocalUIPortForwardOrigin(trustedRequest, forwardID))
			return
		}
		if r.URL.Path == desktopBrowserHandoffMintPath {
			s.handleDesktopBrowserHandoffMint(w, trustedRequest, bridgeAuthority)
			return
		}
		if r.URL.Path == flowersec.WebSocketDirectPath {
			if s.desktopBridgeDirect == nil {
				http.Error(w, "Flowersec private bridge is unavailable", http.StatusServiceUnavailable)
				return
			}
			handler := s.desktopBridgeDirect
			if len(forwarded) > 0 {
				if len(forwarded) != 1 || forwarded[0] != bridgeAuthority || listenerAuthority == "" {
					http.Error(w, "invalid Desktop bridge binding", http.StatusForbidden)
					return
				}
				var err error
				handler, err = s.acceptor.PrivateLoopbackHandler(flowersec.PrivateLoopbackHandlerOptions{
					AuthorizeRequest: isTrustedLocalUIBridge,
					Forward: &flowersec.PrivateLoopbackForward{
						BrowserAuthority: bridgeAuthority, ListenerAuthority: listenerAuthority,
					},
				})
				if err != nil {
					http.Error(w, "invalid Desktop bridge binding", http.StatusForbidden)
					return
				}
			}
			handler.ServeHTTP(w, trustedRequest)
			return
		}
		next.ServeHTTP(w, trustedRequest)
	})
}

func desktopBridgePortForwardAuthority(raw string) (string, bool) {
	value := strings.TrimSpace(raw)
	if value == "" || strings.ContainsAny(value, "@/?#%") {
		return "", false
	}
	host, portRaw, err := net.SplitHostPort(value)
	if err != nil || portRaw == "" {
		return "", false
	}
	port, err := strconv.Atoi(portRaw)
	if err != nil || port <= 0 || port > 65535 || portRaw != strconv.Itoa(port) {
		return "", false
	}
	host = strings.ToLower(strings.TrimSpace(host))
	const prefix = "pf-"
	const suffix = ".localhost"
	if !strings.HasPrefix(host, prefix) || !strings.HasSuffix(host, suffix) {
		return "", false
	}
	forwardID := strings.TrimSuffix(strings.TrimPrefix(host, prefix), suffix)
	if !portforward.IsValidForwardID(forwardID) {
		return "", false
	}
	return forwardID, true
}

func canonicalDesktopBridgePortForwardAuthority(raw, forwardID string) (string, bool) {
	value := strings.TrimSpace(raw)
	host, portRaw, err := net.SplitHostPort(value)
	if err != nil || portRaw == "" {
		return "", false
	}
	port, err := strconv.Atoi(portRaw)
	if err != nil || port <= 0 || port > 65535 || portRaw != strconv.Itoa(port) {
		return "", false
	}
	expectedHost := "pf-" + strings.ToLower(strings.TrimSpace(forwardID)) + ".localhost"
	if !strings.EqualFold(strings.TrimSpace(host), expectedHost) {
		return "", false
	}
	return net.JoinHostPort(expectedHost, strconv.Itoa(port)), true
}

func (s *Server) LocalUIBridgeURLForDesktop() string {
	if s == nil {
		return ""
	}
	return s.localUIBridgeURL
}

func (s *Server) LocalUIBridgeTokenForDesktop() string {
	if s == nil {
		return ""
	}
	return s.localUIBridgeToken
}

func newLocalUIHTTPServer(handler http.Handler) *http.Server {
	return &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       2 * time.Minute,
		WriteTimeout:      30 * time.Minute,
		IdleTimeout:       2 * time.Minute,
		MaxHeaderBytes:    localUIMaxHeaderBytes,
	}
}

func New(opts Options) (*Server, error) {
	if opts.Agent == nil {
		return nil, errors.New("missing Agent")
	}
	if opts.AppServer == nil {
		return nil, errors.New("missing AppServer")
	}
	if strings.TrimSpace(opts.ConfigPath) == "" {
		return nil, errors.New("missing ConfigPath")
	}
	bind := opts.Bind
	if bind.Host() == "" && bind.Port() == 0 {
		var err error
		bind, err = ParseBind(DefaultBind)
		if err != nil {
			return nil, err
		}
	}

	logger := opts.Logger
	configuredBind := opts.ConfiguredBind
	if configuredBind.Host() == "" {
		configuredBind = bind
	}
	if logger == nil {
		logger = slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	}

	configPath := strings.TrimSpace(opts.ConfigPath)
	localPermissionCap := config.ResolvePermissionCapFromConfigPath(
		configPath,
		localUserPublicID,
		agent.FloeAppRedevenAgent,
		config.PermissionSet{Read: true, Write: false, Execute: true},
	)
	if err := config.ValidateLocalUIProtocol(opts.Protocol); err != nil {
		return nil, err
	}
	if opts.AccessGate != nil && opts.AccessGate.TwoFactorEnabled() && opts.Protocol != config.LocalUIProtocolHTTPS {
		return nil, errors.New("two-factor authentication requires an HTTPS public listener")
	}
	exposure := runtimemanagement.NewLocalUIExposure(opts.Protocol, bind.IsNetworkExposure(), opts.AccessGate != nil && opts.AccessGate.Enabled())
	if err := exposure.Validate(); err != nil {
		return nil, err
	}
	stateRoot := strings.TrimSpace(opts.StateRoot)
	if stateRoot == "" {
		stateRoot = filepath.Dir(configPath)
	}
	authStore, err := openLocalAuthorizationStore(localAuthorizationDatabasePath(stateRoot))
	if err != nil {
		return nil, fmt.Errorf("open Local UI authorization store: %w", err)
	}
	return &Server{
		log:                       logger,
		bind:                      bind,
		configuredBind:            configuredBind,
		allowDefaultPortFallback:  opts.AllowDefaultPortFallback,
		protocol:                  opts.Protocol,
		configPath:                configPath,
		stateRoot:                 stateRoot,
		stateDir:                  filepath.Dir(configPath),
		runtimeControlSockPath:    strings.TrimSpace(opts.RuntimeControlSocketPath),
		version:                   strings.TrimSpace(opts.Version),
		selfUpgradeDisabled:       opts.DisableSelfUpgrade,
		effectiveRunMode:          strings.TrimSpace(opts.EffectiveRunMode),
		remoteEnabled:             opts.RemoteEnabled,
		controlplaneBaseURL:       strings.TrimSpace(opts.AccessPointOrigin),
		controlplaneProviderID:    strings.TrimSpace(opts.CloudID),
		envPublicID:               strings.TrimSpace(opts.EnvPublicID),
		localPermissionCap:        &localPermissionCap,
		appServer:                 opts.AppServer,
		a:                         opts.Agent,
		diag:                      opts.Diagnostics,
		accessGate:                opts.AccessGate,
		webBindings:               opts.WebBindings,
		exposure:                  exposure,
		pending:                   make(map[string]pendingDirect),
		pluginAccess:              make(map[string]*pluginAccessSession),
		activePluginSession:       make(map[string]activePluginSessionBinding),
		pluginSessionReadyTimeout: defaultPluginSessionReadyTimeout,
		handlerCleanup:            make(map[string]func()),
		authStore:                 authStore,
		resolveAccessHosts:        resolveNetworkAccessHosts,
		deviceCA:                  opts.deviceCA,
	}, nil
}

func (s *Server) ensureAuthorizationStore() error {
	if s == nil {
		return errors.New("missing Local UI server")
	}
	if s.authStore != nil {
		return s.authStore.ensureOpen()
	}
	root := strings.TrimSpace(s.stateRoot)
	if root == "" {
		root = filepath.Dir(strings.TrimSpace(s.configPath))
	}
	if root == "" || root == "." {
		return errors.New("missing Local UI state root")
	}
	store, err := openLocalAuthorizationStore(localAuthorizationDatabasePath(root))
	if err != nil {
		return fmt.Errorf("open Local UI authorization store: %w", err)
	}
	s.authStore = store
	return nil
}

func (s *Server) configureAcceptor() error {
	if s == nil {
		return errors.New("missing Local UI server")
	}
	if err := s.ensureAuthorizationStore(); err != nil {
		return err
	}
	acceptor, err := flowersec.NewAcceptor(flowersec.AcceptorOptions{
		CheckOrigin:       s.authorizePublicWebSocketRequest,
		MaxInboundStreams: 32,
		Authorize: func(ctx context.Context, request controlplane.RuntimeAuthorizationRequest) (controlplane.AuthorizationResponse, error) {
			reserved, err := s.authStore.reserve(request)
			if err != nil {
				return controlplane.RejectRuntime("permission_denied", false)
			}
			if !webAuthorizationMatches(ctx, reserved.Binding.EntryScope, reserved.AccessSessionID) {
				_ = s.authStore.burn(reserved.LookupKey, reserved.LeaseID)
				return controlplane.RejectRuntime("permission_denied", false)
			}
			response, err := controlplane.AuthorizeRuntime(request, reserved.Record, reserved.LeaseID)
			if err != nil {
				_ = s.authStore.burn(reserved.LookupKey, reserved.LeaseID)
				return controlplane.RejectRuntime("permission_denied", false)
			}
			if err := s.authStore.markLeased(reserved.LookupKey, reserved.LeaseID); err != nil {
				_ = s.authStore.burn(reserved.LookupKey, reserved.LeaseID)
				return controlplane.RejectRuntime("permission_denied", false)
			}
			return response, nil
		},
		ResolveHandlers: func(_ context.Context, request controlplane.RuntimeAuthorizationRequest) (*flowersec.SessionHandlers, error) {
			lookupKey := request.LookupKey()
			pending, channelID, ok := s.authStore.bindingByLookup(lookupKey)
			if !ok {
				return nil, errors.New("local session authorization is unavailable")
			}
			// Authority comes from the store; only the in-memory lifecycle owns
			// the settlement signal shared with OnSession. It is not persisted.
			s.pendingMu.Lock()
			livePending := s.pending[channelID]
			ready := livePending.settled
			s.pendingMu.Unlock()
			// The store remains authorization authority; the private source is
			// an ephemeral attribution from this exact fresh acquisition only.
			pending.meta.LocalEntry = livePending.meta.LocalEntry
			pending.meta.DesktopSource = livePending.meta.DesktopSource
			pending.meta.LocalHostAccess = livePending.meta.LocalHostAccess
			pending.meta.NativePersonalProfile = livePending.meta.NativePersonalProfile
			if ready == nil || livePending.activation == nil {
				return nil, errors.New("local session lifecycle is unavailable")
			}
			handlers, cleanup, err := s.a.NewLocalSessionHandlers(&pending.meta, pending.externalOrigin, livePending.activation, ready)
			if err != nil {
				if cleanupErr := s.authStore.burnLeased(lookupKey); cleanupErr != nil && s.log != nil {
					s.log.Error("terminate local authorization after handler failure", "error", cleanupErr)
				}
				if s.log != nil {
					s.log.Error("create local handlers failed", "error", err)
				}
				return nil, err
			}
			s.authMu.Lock()
			if s.handlerCleanup == nil {
				s.handlerCleanup = make(map[string]func())
			}
			s.handlerCleanup[channelID] = cleanup
			s.authMu.Unlock()
			return handlers, nil
		},
		OnSession: func(ctx context.Context, current flowersec.Session, endpointID string) error {
			// Direct artifacts use their channel ID as the accepted endpoint ID.
			// Flowersec owns the carrier lifecycle; Redeven records only the
			// public session needed to revoke product access on logout or expiry.
			channelID := strings.TrimSpace(endpointID)
			if err := s.authStore.markActivated(channelID); err != nil {
				s.recordPluginSessionDiagnostic("activation_rejected", channelID, "authorization activation failed", nil)
				s.releaseAcceptedSessionAuthorization(channelID)
				if s.log != nil {
					s.log.Warn("reject local Flowersec session activation", "endpoint_id", channelID, "error", err)
				}
				return errors.New("local session activation is unavailable")
			}
			pending, ok := s.activateAcceptedSession(channelID, current)
			if !ok {
				s.recordPluginSessionDiagnostic("activation_rejected", channelID, "accepted session metadata unavailable", nil)
				s.releaseAcceptedSession(channelID)
				if s.log != nil {
					s.log.Warn("reject accepted local Flowersec session", "endpoint_id", channelID)
				}
				return errors.New("local session metadata is unavailable")
			}
			metaCopy := pending.meta
			defer pending.activation.Settle(false)
			accessGateSessionID := pending.accessSessionID
			if strings.HasPrefix(pending.accessSessionID, "native:") {
				var active bool
				accessGateSessionID, active = s.nativeAccessOwner(pending.accessSessionID)
				if !active {
					s.releaseAcceptedSession(channelID)
					return errors.New("native bridge session has closed")
				}
			}
			err := s.a.ServeLocalDirectSession(ctx, current, &metaCopy, agent.LocalDirectSessionOptions{
				TraceID:                   pending.traceID,
				ConnectArtifactIssuedAtMs: pending.connectArtifactIssuedAtMs,
				PluginCredentialHash:      pending.pluginCredentialHash,
				HasPluginCredential:       true,
				AccessSessionID:           pending.accessSessionID,
				AccessGateSessionID:       accessGateSessionID,
				TrustedManagement:         pending.accessSessionID == "trusted-desktop",
				OnSessionReady:            func() { pending.activation.Settle(true) },
				OnPluginSessionReady: func() {
					s.markAcceptedPluginSessionReady(channelID, pending.accessSessionID, pending.pluginCredentialHash)
				},
			})
			if err != nil {
				s.recordPluginSessionDiagnostic("session_ended", channelID, "local direct session ended", nil)
				if s.log != nil {
					s.log.Warn("local Flowersec session ended with an error", "channel_id", channelID, "error", err)
				}
			}
			return err
		},
		Release: func(_ context.Context, leaseID string) {
			if s.authStore == nil {
				return
			}
			artifactChannelID, err := s.authStore.releaseLease(leaseID)
			if err != nil {
				if s.log != nil {
					s.log.Error("release local Flowersec authorization lease", "error", err)
				}
				return
			}
			if artifactChannelID == "" {
				if s.log != nil {
					s.log.Warn("ignore unknown local Flowersec authorization lease")
				}
				return
			}
			s.releaseAcceptedSession(artifactChannelID)
		},
	})
	if err != nil {
		return err
	}
	s.configureWebBindings()
	s.acceptor = acceptor
	return nil
}

func (s *Server) configureDesktopBridgeDirectHandler() error {
	if s == nil || s.acceptor == nil {
		return errors.New("flowersec acceptor is not configured")
	}
	handler, err := s.acceptor.PrivateLoopbackHandler(flowersec.PrivateLoopbackHandlerOptions{
		AuthorizeRequest: isTrustedLocalUIBridge,
	})
	if err != nil {
		return fmt.Errorf("configure Flowersec private loopback handler: %w", err)
	}
	s.desktopBridgeDirect = handler
	return nil
}

func (s *Server) appliedAccessBind() BindSpec {
	if s.configuredBind.Host() != "" {
		return s.configuredBind
	}
	return s.bind
}

func (s *Server) Start(ctx context.Context) error {
	if s == nil || s.desktopBridgeServer != nil {
		return nil
	}
	bind, listeners, switched, err := listenPublicAddressesWithDefaultFallback(s.bind, s.allowDefaultPortFallback, net.Listen)
	if err != nil {
		return err
	}
	s.bind, s.defaultPortFallbackUsed = bind, switched
	if err := s.StartOnListeners(ctx, listeners, nil); err != nil {
		closeNetworkListeners(listeners)
		return err
	}
	return nil
}

func (s *Server) StartOnListeners(ctx context.Context, listeners []net.Listener, runtimeControlListener net.Listener) error {
	if s == nil {
		return nil
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if s.desktopBridgeServer != nil {
		return nil
	}
	if err := s.ensureAuthorizationStore(); err != nil {
		return err
	}
	if len(listeners) == 0 {
		return errors.New("missing Local UI listeners")
	}
	s.listeners = append([]net.Listener(nil), listeners...)
	if err := s.prepareNetwork(listeners); err != nil {
		_ = s.Close()
		return err
	}

	if err := s.prepareDesktopBridgeListener(); err != nil {
		_ = s.Close()
		return fmt.Errorf("start trusted Local UI bridge listener: %w", err)
	}
	if err := s.configureAcceptor(); err != nil {
		_ = s.Close()
		return err
	}
	if err := s.configureDesktopBridgeDirectHandler(); err != nil {
		_ = s.Close()
		return err
	}
	if err := s.startDesktopBridgeServer(); err != nil {
		_ = s.Close()
		return fmt.Errorf("start trusted Local UI bridge server: %w", err)
	}
	if err := s.createNetworkServers(); err != nil {
		_ = s.Close()
		return err
	}

	go s.sweepLoop(ctx)

	s.serveNetwork()

	runtimeControl, err := newRuntimeControlServer(s.a, s.appServer, s.log, nil)
	if err != nil {
		_ = s.Close()
		return fmt.Errorf("init runtime-control: %w", err)
	}
	accessLayout, err := config.LocalEnvironmentStateLayout(s.stateRoot)
	if err != nil {
		_ = s.Close()
		return err
	}
	runtimeControl.accessLayout = &accessLayout
	runtimeControl.accessGate = s.accessGate
	runtimeControl.afterSecurityChange = func() {
		s.directMu.Lock()
		ids := make([]string, 0, len(s.pluginAccess))
		for id := range s.pluginAccess {
			if id != "trusted-desktop" {
				ids = append(ids, id)
			}
		}
		s.directMu.Unlock()
		for _, id := range ids {
			s.closePluginAccessSession(id)
		}
		for _, expired := range s.accessGate.TakeExpiredLocalSessions(time.Now()) {
			s.closePluginAccessSession(expired.AccessSessionID)
		}
	}

	runtimeControl.accessCertificateFingerprint = deviceIdentityServingFingerprint(s.deviceCA)
	runtimeControl.accessCurrent = config.EnvironmentCatalogAccess{
		LocalUIBind: s.appliedAccessBind().ListenLabel(), LocalUIProtocol: s.protocol, LocalUIPasswordConfigured: s.accessEnabled(),
	}
	runtimeControl.accessPasswordHash, err = accessgate.ReadPasswordHash(accessLayout.StateDir)
	if err != nil {
		_ = s.Close()
		return err
	}
	if runtimeControlListener != nil {
		if err := runtimeControl.StartOnListener(ctx, runtimeControlListener); err != nil {
			_ = s.Close()
			return fmt.Errorf("start runtime-control: %w", err)
		}
	} else if err := runtimeControl.Start(ctx); err != nil {
		_ = s.Close()
		return fmt.Errorf("start runtime-control: %w", err)
	}
	s.runtimeControl = runtimeControl

	if err := s.startRuntimeStatusServer(ctx); err != nil {
		_ = s.Close()
		return fmt.Errorf("start runtime management socket: %w", err)
	}
	s.startPublicAddressRefresh(ctx)
	if err := s.a.StartGatewayAttachment(ctx, s.gatewayMemberApplication); err != nil {
		_ = s.Close()
		return err
	}

	go func() {
		<-ctx.Done()
		_ = s.Close()
	}()

	s.log.Info("local ui listening", "bind", s.ListenLabel())
	return nil
}

func (s *Server) prepareDesktopBridgeListener() error {
	if s == nil || s.desktopBridgeListener != nil {
		return nil
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	addr, ok := listener.Addr().(*net.TCPAddr)
	if !ok || addr == nil || addr.Port <= 0 || !addr.IP.IsLoopback() {
		_ = listener.Close()
		return errors.New("trusted Local UI bridge listener must use loopback TCP")
	}
	bridgeToken, err := randomB64u(32)
	if err != nil {
		_ = listener.Close()
		return fmt.Errorf("generate trusted Local UI bridge authorization: %w", err)
	}
	s.localUIBridgeToken = bridgeToken
	s.desktopBridgeListener = listener
	s.localUIBridgeURL = formatHTTPURL(addr.IP.String(), addr.Port)
	return nil
}

func (s *Server) startDesktopBridgeServer() error {
	if s == nil || s.desktopBridgeServer != nil {
		return nil
	}
	if s.desktopBridgeListener == nil || s.desktopBridgeDirect == nil {
		return errors.New("trusted Local UI bridge is not configured")
	}
	server := newLocalUIHTTPServer(s.HandlerForDesktopBridge())
	s.desktopBridgeServer = server
	listener := s.desktopBridgeListener
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			s.log.Error("trusted Local UI bridge server stopped", "error", err)
		}
	}()
	return nil
}

func (s *Server) startRuntimeStatusServer(ctx context.Context) error {
	if s == nil {
		return nil
	}
	if s.runtimeStatus != nil || strings.TrimSpace(s.runtimeControlSockPath) == "" {
		return nil
	}
	statusServer, err := runtimemanagement.NewServer(s.runtimeControlSockPath, func(context.Context) (runtimemanagement.RuntimeAttachStatus, error) {
		return s.RuntimeAttachStatus(), nil
	})
	if err != nil {
		return err
	}
	statusServer.NativeBridge = http.HandlerFunc(s.handleNativeRuntimeBridge)
	if s.runtimeControl != nil {
		s.runtimeControl.webBindings = s.webBindings
		statusServer.Control = s.runtimeControl.ownerSocketHandler()
	}
	if err := statusServer.Start(ctx); err != nil {
		return err
	}
	s.runtimeStatus = statusServer
	return nil
}

func runtimeControlEndpoint(srv *runtimeControlServer) *runtimemanagement.RuntimeControlEndpoint {
	if srv == nil {
		return nil
	}
	return srv.Endpoint()
}

func (s *Server) RuntimeControlEndpointForDesktopBridge() *runtimemanagement.RuntimeControlEndpoint {
	if s == nil {
		return nil
	}
	return runtimeControlEndpoint(s.runtimeControl)
}

func (s *Server) RuntimeAttachStatus() runtimemanagement.RuntimeAttachStatus {
	if s == nil {
		return runtimemanagement.RuntimeAttachStatus{State: runtimemanagement.AttachStateNotRunning}
	}
	runtimeService := s.runtimeServiceSnapshot()
	access := s.publicAccessSnapshot()
	return runtimemanagement.RuntimeAttachStatus{
		RuntimePlatform:          runtimemanagement.RuntimePlatform(),
		RuntimeLinuxDistribution: runtimemanagement.RuntimeLinuxDistribution(),
		State:                    runtimemanagement.AttachStateReady,
		Identity: runtimemanagement.RuntimeInstanceIdentity{
			InstanceID:      s.a.InstanceID(),
			StateRoot:       s.stateRoot,
			StateDir:        s.stateDir,
			PID:             os.Getpid(),
			StartedAtUnixMS: s.a.ProcessStartedAtUnixMS(),
			RuntimeVersion:  s.a.Version(),
			RuntimeCommit:   s.a.Commit(),
			BinaryPath:      s.a.BinaryPath(),
		},
		Endpoint: &runtimemanagement.RuntimeAttachEndpoint{
			LocalUIURL:           firstNonEmptyString(access.urls),
			LocalUIURLs:          access.publicURLs(),
			LocalUIAddressIssues: access.issues,
			LocalUIBridgeURL:     s.localUIBridgeURL,
			LocalUIBridgeToken:   s.localUIBridgeToken,
			RuntimeControl:       runtimeControlEndpoint(s.runtimeControl),
			PasswordRequired:     s.accessEnabled(),
			Exposure:             s.LocalUIExposure(),
		},
		RuntimeService: runtimeService,
		Diagnostics: runtimemanagement.RuntimeAttachDiagnostics{
			ControlSocketPath: s.runtimeControlSockPath,
		},
	}
}

func (s *Server) RuntimeServiceSnapshotForDesktopBridge() runtimeservice.Snapshot {
	if s == nil {
		return runtimeservice.UnknownSnapshot()
	}
	return s.runtimeServiceSnapshot()
}

func (s *Server) Close() error {
	if s == nil {
		return nil
	}
	s.closeMu.Lock()
	defer s.closeMu.Unlock()
	s.a.CloseGatewayAttachment()
	s.closeNativeRuntimeBridges()
	s.stopPublicAddressRefresh()
	s.closeNativeCodeAccess("")
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	for _, directSession := range s.beginDirectShutdown() {
		_ = directSession.Close()
	}
	for _, directServer := range s.networkServers {
		if directServer != nil {
			_ = directServer.Shutdown(ctx)
		}
	}
	if s.desktopBridgeServer != nil {
		_ = s.desktopBridgeServer.Shutdown(ctx)
	}
	if s.runtimeControl != nil {
		_ = s.runtimeControl.Close()
	}
	if s.runtimeStatus != nil {
		_ = s.runtimeStatus.Close()
	}
	for _, ln := range s.listeners {
		_ = ln.Close()
	}
	if s.desktopBridgeListener != nil {
		_ = s.desktopBridgeListener.Close()
	}
	s.listeners = nil
	s.networkServers = nil
	s.tlsConfig = nil
	s.authorityMu.Lock()
	s.publicAccess = nil
	s.authorityMu.Unlock()
	s.desktopBridgeServer = nil
	s.desktopBridgeListener = nil
	s.desktopBridgeDirect = nil
	s.localUIBridgeURL = ""
	s.localUIBridgeToken = ""
	s.desktopBrowserHandoffs.reset()
	s.runtimeControl = nil
	s.runtimeStatus = nil
	if s.authStore != nil {
		_ = s.authStore.close()
		s.authStore = nil
	}
	return nil
}

func (s *Server) Port() int {
	if s == nil {
		return 0
	}
	for _, ln := range s.listeners {
		if ln == nil {
			continue
		}
		if addr, ok := ln.Addr().(*net.TCPAddr); ok && addr.Port > 0 {
			return addr.Port
		}
	}
	return s.bind.Port()
}

func (s *Server) ListenLabel() string {
	if s == nil {
		return ""
	}
	if len(s.listeners) == 0 {
		return ""
	}
	return s.bind.ListenLabelForPort(s.Port())
}

func (s *Server) DisplayURLs() []string {
	if s == nil {
		return nil
	}
	return s.publicAccessSnapshot().publicURLs()
}

func (s *Server) LocalUIAddressIssues() []runtimemanagement.LocalUIAddressIssue {
	if s == nil {
		return nil
	}
	return append([]runtimemanagement.LocalUIAddressIssue(nil), s.publicAccessSnapshot().issues...)
}

type apiResp struct {
	OK    bool      `json:"ok"`
	Error *apiError `json:"error,omitempty"`
	Data  any       `json:"data,omitempty"`
}

type apiError struct {
	Code           string `json:"code,omitempty"`
	Message        string `json:"message"`
	Retryable      bool   `json:"retryable,omitempty"`
	RedactedDetail string `json:"redacted_detail,omitempty"`
	RetryAfterMs   int64  `json:"retry_after_ms,omitempty"`
}

type accessStatusResp struct {
	PasswordRequired     bool                                    `json:"password_required"`
	Unlocked             bool                                    `json:"unlocked"`
	Exposure             runtimemanagement.LocalUIExposure       `json:"exposure"`
	URLs                 []string                                `json:"urls"`
	LocalUIAddressIssues []runtimemanagement.LocalUIAddressIssue `json:"local_ui_address_issues,omitempty"`
}

type runtimeHealthResp struct {
	RuntimePlatform          string                                  `json:"runtime_platform,omitempty"`
	RuntimeLinuxDistribution string                                  `json:"runtime_linux_distribution,omitempty"`
	AccessIdentity           *runtimeidentity.AccessIdentityProof    `json:"access_identity,omitempty"`
	Status                   string                                  `json:"status"`
	LocalUIURL               string                                  `json:"local_ui_url,omitempty"`
	LocalUIURLs              []string                                `json:"local_ui_urls"`
	LocalUIAddressIssues     []runtimemanagement.LocalUIAddressIssue `json:"local_ui_address_issues,omitempty"`
	PasswordRequired         bool                                    `json:"password_required"`
	Exposure                 runtimemanagement.LocalUIExposure       `json:"exposure"`
	StartedAtUnixMS          int64                                   `json:"started_at_unix_ms,omitempty"`
	RuntimeService           runtimeservice.Snapshot                 `json:"runtime_service"`
}

type accessUnlockReq = accessgate.AuthenticationRequest

func (s *Server) accessEnabled() bool {
	return s != nil && s.accessGate != nil && s.accessGate.Enabled()
}

func (s *Server) LocalUIExposure() runtimemanagement.LocalUIExposure {
	if s == nil {
		return runtimemanagement.NewLocalUIExposure("https", false, false)
	}
	if err := s.exposure.Validate(); err == nil {
		return s.exposure
	}
	return runtimemanagement.NewLocalUIExposure(s.protocol, s.bind.IsNetworkExposure(), s.accessEnabled())
}

func localAccessResumeMeta() session.Meta {
	return session.Meta{
		EndpointID:        LocalEnvPublicID,
		FloeApp:           agent.FloeAppRedevenAgent,
		CodeSpaceID:       "env-ui",
		SessionKind:       "envapp_rpc",
		UserPublicID:      localUserPublicID,
		UserEmail:         localUserEmail,
		NamespacePublicID: localNamespacePublicID,
	}
}

func (s *Server) localAccessToken(r *http.Request) string {
	if s == nil || r == nil {
		return ""
	}
	c, err := r.Cookie(localAccessCookieName(r))
	if err != nil || c == nil {
		return ""
	}
	return strings.TrimSpace(c.Value)
}

func (s *Server) localAccessResumeToken(r *http.Request) string {
	if s == nil || r == nil {
		return ""
	}
	if token := strings.TrimSpace(r.Header.Get(localAccessResumeHeader)); token != "" {
		return token
	}
	return ""
}

func unlockAttemptSubject(r *http.Request) string {
	if r == nil {
		return ""
	}
	// Use the direct peer address for throttling. Trusting forwarded headers here
	// would let untrusted clients rotate the subject and sidestep the cooldown.
	host, _, err := net.SplitHostPort(strings.TrimSpace(r.RemoteAddr))
	if err == nil && strings.TrimSpace(host) != "" {
		return strings.TrimSpace(host)
	}
	return strings.TrimSpace(r.RemoteAddr)
}

func writeUnlockError(w http.ResponseWriter, err error) {
	if w == nil || err == nil {
		return
	}
	retryAfter := accessgate.RetryAfter(err)
	if retryAfter > 0 {
		w.Header().Set("Retry-After", strconv.FormatInt(int64((retryAfter+time.Second-1)/time.Second), 10))
		writeJSON(w, http.StatusTooManyRequests, apiResp{
			OK: false,
			Error: &apiError{
				Code:         "ACCESS_PASSWORD_RETRY_LATER",
				Message:      fmt.Sprintf("Too many incorrect password attempts. Retry in %s.", retryAfter.Round(time.Second)),
				RetryAfterMs: retryAfter.Milliseconds(),
			},
		})
		return
	}
	writeJSON(w, http.StatusUnauthorized, apiResp{
		OK: false,
		Error: &apiError{
			Code:    accessgate.AuthenticationErrorCode(err),
			Message: err.Error(),
		},
	})
}

func (s *Server) hasLocalAccess(r *http.Request) bool {
	if !s.accessEnabled() {
		return true
	}
	token := s.localAccessToken(r)
	if _, _, valid := s.accessGate.ResolveLocalSessionForScope(token, webEntryScope(r)); token != "" && valid {
		return true
	}
	return s.accessGate.CanResumeMetaForScope(s.localAccessResumeToken(r), localAccessResumeMeta(), webEntryScope(r)) || (token == "" && isTrustedLocalUIBridge(r))
}

func (s *Server) ensureLocalAccessHTTPResponse(w http.ResponseWriter, r *http.Request) bool {
	if !s.accessEnabled() {
		return true
	}
	if s == nil || w == nil || r == nil {
		return false
	}

	if _, _, valid := s.accessGate.ResolveLocalSessionForScope(s.localAccessToken(r), webEntryScope(r)); valid {
		return true
	}

	resumeToken := s.localAccessResumeToken(r)
	if resumeToken == "" {
		return s.localAccessToken(r) == "" && isTrustedLocalUIBridge(r)
	}

	var result *accessgate.LocalSessionResult
	var err error
	resume := func() error {
		result, err = s.accessGate.MintLocalSessionFromResumeTokenForScope(resumeToken, localAccessResumeMeta(), webEntryScope(r))
		return err
	}
	if lease := webEntry(r); lease != nil {
		err = s.webBindings.WithCurrent(lease.Binding, resume)
	} else {
		err = resume()
	}
	if err != nil || result == nil || strings.TrimSpace(result.SessionToken) == "" || result.SessionExpiresAtUnix <= 0 {
		return false
	}

	s.setLocalAccessCookie(w, r, result.SessionToken, result.SessionExpiresAtUnix)
	*r = *r.WithContext(context.WithValue(r.Context(), localAccessSessionContextKey{}, localAccessSessionContext{
		accessSessionID: strings.TrimSpace(result.AccessSessionID),
		expiresAt:       time.UnixMilli(result.SessionExpiresAtUnix),
	}))
	return true
}

func (s *Server) activeLocalAccessSession(r *http.Request) (string, time.Time, bool) {
	id, expires, ok := s.resolveLocalAccessSession(r)
	if bridge := nativeRuntimeRequest(r); ok && bridge != nil {
		id = bridge.bindAccess(id)
	}
	return id, expires, ok
}

func (s *Server) resolveLocalAccessSession(r *http.Request) (string, time.Time, bool) {
	if s == nil {
		return "", time.Time{}, false
	}
	if !s.accessEnabled() {
		return "", time.Time{}, true
	}
	if resumed, ok := r.Context().Value(localAccessSessionContextKey{}).(localAccessSessionContext); ok && strings.TrimSpace(resumed.accessSessionID) != "" && !resumed.expiresAt.IsZero() {
		return strings.TrimSpace(resumed.accessSessionID), resumed.expiresAt, true
	}
	token := s.localAccessToken(r)
	if token == "" && isTrustedLocalUIBridge(r) {
		return "trusted-desktop", time.Time{}, true
	}
	accessSessionID, expiresAt, ok := s.accessGate.ResolveLocalSessionForScope(token, webEntryScope(r))
	if !ok {
		return "", time.Time{}, false
	}
	return accessSessionID, expiresAt, true
}

func (s *Server) requireLocalAccessAPI(w http.ResponseWriter, r *http.Request) bool {
	if s.ensureLocalAccessHTTPResponse(w, r) {
		return true
	}
	writeJSON(w, http.StatusLocked, apiResp{OK: false, Error: &apiError{
		Code:    "ACCESS_PASSWORD_REQUIRED",
		Message: "access password required",
	}})
	return false
}

func (s *Server) isPublicEnvAppRequest(r *http.Request) bool {
	if r == nil {
		return false
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return false
	}
	p := strings.TrimSpace(r.URL.Path)
	return p == "/_redeven_proxy/env" || p == "/_redeven_proxy/env/" || strings.HasPrefix(p, "/_redeven_proxy/env/")
}

func (s *Server) handleEnvAppProxy(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if s.appServer == nil {
		http.NotFound(w, r)
		return
	}
	if s.accessEnabled() && !s.isPublicEnvAppRequest(r) {
		if !s.ensureLocalAccessHTTPResponse(w, r) {
			if envui.ServeAccessPage(w, r, true) {
				return
			}
			http.Error(w, "access password required", http.StatusLocked)
			return
		}
	}
	loginID, _, _, current := s.localEnvEntry(r)
	request := appserver.WithLiveLocalUIEnvRoute(r, loginID, current)
	if isTrustedLocalUIBridge(r) {
		request = appserver.WithPrivateWindowTransport(request)
	}
	s.appServer.ServeHTTP(w, request)
}

func (s *Server) localEnvEntry(r *http.Request) (string, time.Time, bool, func() bool) {
	// Revalidate this entry for asynchronous operations without retaining the request or cookies.
	id, expires, admitted := s.resolveLocalAccessSession(r)
	entryScope, native, lease := webEntryScope(r), nativeRuntimeRequest(r), webEntry(r)
	protected, trusted := s.accessEnabled(), isTrustedLocalUIBridge(r)
	loginID := id
	if native != nil && admitted {
		loginID = native.bindAccess(id)
	}
	return loginID, expires, admitted, func() bool {
		if !admitted || protected != s.accessEnabled() || (!expires.IsZero() && !time.Now().Before(expires)) {
			return false
		}
		if native != nil {
			native.mu.Lock()
			alive := !native.closed && time.Now().Before(native.expires)
			native.mu.Unlock()
			if !alive {
				return false
			}
		}
		if lease != nil && s.webBindings.WithCurrent(lease.Binding, func() error { return nil }) != nil {
			return false
		}
		return !protected || (trusted && id == "trusted-desktop") || s.accessGate.LocalEntryCurrent(id, entryScope)
	}
}

func (s *Server) handlePluginPlatform(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if s.appServer == nil || !s.appServer.PluginPlatformEnabled() {
		http.NotFound(w, r)
		return
	}
	if s.accessEnabled() && !s.ensureLocalAccessHTTPResponse(w, r) {
		http.Error(w, "access password required", http.StatusLocked)
		return
	}
	credential := strings.TrimSpace(r.Header.Get(sessionhop.HeaderAppSessionCredential))
	channelID, ok := s.a.ResolvePluginSessionCredential(credential)
	if !ok || !s.pluginAccessAllowsRequest(r, channelID) {
		http.Error(w, "plugin session unavailable", http.StatusForbidden)
		return
	}
	next := r.Clone(r.Context())
	next.Header = r.Header.Clone()
	next.Header.Del(sessionhop.HeaderAppSessionCredential)
	next.Header.Del(sessionhop.HeaderChannelID)
	s.appServer.ServeHTTP(w, appserver.WithLocalUIPluginRoute(next, channelID))
	if _, stillActive := s.a.ResolvePluginSessionCredential(credential); !stillActive {
		s.removeActivePluginSessionBinding(channelID)
	}
}

type pluginSessionReadyRequest struct {
	ChannelID string `json:"channel_id"`
}

func (s *Server) handlePluginSessionReady(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if !s.requireLocalAccessAPI(w, r) {
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var request pluginSessionReadyRequest
	if err := decoder.Decode(&request); err != nil {
		writePluginSessionReadyError(w, http.StatusBadRequest, "INVALID_APP_SESSION_READY_REQUEST", "Invalid app session readiness request.")
		return
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		writePluginSessionReadyError(w, http.StatusBadRequest, "INVALID_APP_SESSION_READY_REQUEST", "Invalid app session readiness request.")
		return
	}
	credential := strings.TrimSpace(r.Header.Get(sessionhop.HeaderAppSessionCredential))
	accessSessionID, _, ok := s.activeLocalAccessSession(r)
	if !ok {
		writePluginSessionReadyError(w, http.StatusForbidden, "LOCAL_APP_SESSION_UNAVAILABLE", "App session is unavailable.")
		return
	}
	state, settled := s.pluginSessionReadiness(request.ChannelID, credential, accessSessionID)
	switch state {
	case pluginSessionBindingReady:
		w.WriteHeader(http.StatusNoContent)
		return
	case pluginSessionBindingInitializing:
		// Continue below without holding the session-state lock.
	default:
		s.recordPluginSessionDiagnostic("readiness_rejected", request.ChannelID, "plugin session readiness binding unavailable", map[string]any{
			"state": pluginSessionBindingStateName(state),
		})
		writePluginSessionReadyError(w, http.StatusForbidden, "LOCAL_APP_SESSION_UNAVAILABLE", "App session is unavailable.")
		return
	}

	timeout := s.pluginSessionReadyTimeout
	if timeout <= 0 {
		timeout = defaultPluginSessionReadyTimeout
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-r.Context().Done():
		return
	case <-timer.C:
		writePluginSessionReadyError(w, http.StatusServiceUnavailable, "LOCAL_APP_SESSION_STARTING", "App session is still starting.")
		return
	case <-settled:
	}

	state, _ = s.pluginSessionReadiness(request.ChannelID, credential, accessSessionID)
	if state == pluginSessionBindingReady {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	writePluginSessionReadyError(w, http.StatusGone, "LOCAL_APP_SESSION_CLOSED", "App session closed before it became ready.")
}

func (s *Server) recordPluginSessionDiagnostic(kind, channelID, message string, detail map[string]any) {
	if s == nil || s.diag == nil {
		return
	}
	if detail == nil {
		detail = make(map[string]any)
	}
	detail["channel_id"] = strings.TrimSpace(channelID)
	s.diag.Append(diagnostics.Event{
		Scope:   diagnostics.ScopeDirectSession,
		Kind:    kind,
		Message: message,
		Detail:  detail,
	})
}

func pluginSessionBindingStateName(state pluginSessionBindingState) string {
	switch state {
	case pluginSessionBindingInitializing:
		return "initializing"
	case pluginSessionBindingReady:
		return "ready"
	case pluginSessionBindingClosed:
		return "closed"
	default:
		return "unknown"
	}
}

func writePluginSessionReadyError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, apiResp{OK: false, Error: &apiError{
		Code:      code,
		Message:   message,
		Retryable: status == http.StatusServiceUnavailable,
	}})
}

func (s *Server) pluginSessionReadiness(channelID, credential, requestAccessSessionID string) (pluginSessionBindingState, <-chan struct{}) {
	if s == nil {
		return pluginSessionBindingClosed, nil
	}
	channelID = strings.TrimSpace(channelID)
	credential = strings.TrimSpace(credential)
	requestAccessSessionID = strings.TrimSpace(requestAccessSessionID)
	if channelID == "" || credential == "" {
		return pluginSessionBindingClosed, nil
	}
	candidate := sha256.Sum256([]byte(credential))
	// Flowersec may complete the browser-side connect promise before its
	// acceptor callback promotes the pending channel into activePluginSession.
	// Inspect both maps under the established pending -> direct lock order so
	// readiness can wait through that short promotion window.
	s.pendingMu.Lock()
	defer s.pendingMu.Unlock()
	s.directMu.Lock()
	defer s.directMu.Unlock()
	binding, active := s.activePluginSession[channelID]
	accessSessionID := ""
	var settled <-chan struct{}
	if active {
		if subtle.ConstantTimeCompare(candidate[:], binding.credentialHash[:]) != 1 {
			return pluginSessionBindingClosed, nil
		}
		accessSessionID = binding.accessSessionID
		settled = binding.settled
	} else {
		pending, pendingOK := s.pending[channelID]
		if !pendingOK || subtle.ConstantTimeCompare(candidate[:], pending.pluginCredentialHash[:]) != 1 {
			return pluginSessionBindingClosed, nil
		}
		accessSessionID = pending.accessSessionID
		settled = pending.settled
	}
	access := s.pluginAccess[accessSessionID]
	if access == nil || access.state != pluginAccessActive ||
		(!access.expiresAt.IsZero() && !time.Now().Before(access.expiresAt)) ||
		(requestAccessSessionID != "" && requestAccessSessionID != accessSessionID) {
		return pluginSessionBindingClosed, nil
	}
	if active {
		return binding.state, settled
	}
	return pluginSessionBindingInitializing, settled
}

func (s *Server) markAcceptedPluginSessionReady(
	channelID string,
	accessSessionID string,
	credentialHash [sha256.Size]byte,
) {
	if s == nil {
		return
	}
	channelID = strings.TrimSpace(channelID)
	if channelID == "" {
		return
	}
	s.directMu.Lock()
	binding, ok := s.activePluginSession[channelID]
	if ok && binding.state == pluginSessionBindingInitializing && binding.settled != nil &&
		binding.accessSessionID == strings.TrimSpace(accessSessionID) &&
		subtle.ConstantTimeCompare(binding.credentialHash[:], credentialHash[:]) == 1 {
		binding.state = pluginSessionBindingReady
		close(binding.settled)
		s.activePluginSession[channelID] = binding
	}
	s.directMu.Unlock()
}

func (s *Server) closeActivePluginSessionBindingLocked(channelID string) (activePluginSessionBinding, bool) {
	channelID = strings.TrimSpace(channelID)
	binding, ok := s.activePluginSession[channelID]
	if !ok {
		return activePluginSessionBinding{}, false
	}
	binding.activation.Settle(false)
	if binding.state == pluginSessionBindingInitializing && binding.settled != nil {
		binding.state = pluginSessionBindingClosed
		close(binding.settled)
	}
	delete(s.activePluginSession, channelID)
	return binding, true
}

func (s *Server) handleCodeSpace(w http.ResponseWriter, r *http.Request) {
	if webEntry(r) != nil {
		http.Error(w, "CENTER_APPLICATION_ORIGIN_REQUIRED", http.StatusForbidden)
		return
	}
	if s == nil || w == nil || r == nil {
		return
	}
	if s.appServer == nil {
		http.NotFound(w, r)
		return
	}
	codeSpaceID, basePath, ok := localCodeSpaceRoute(r.URL.Path)
	if !ok {
		http.NotFound(w, r)
		return
	}
	if r.URL.Path == basePath {
		target := basePath + "/"
		if rawQuery := strings.TrimSpace(r.URL.RawQuery); rawQuery != "" {
			target += "?" + rawQuery
		}
		http.Redirect(w, r, target, http.StatusFound)
		return
	}
	if s.accessEnabled() {
		if !s.ensureLocalAccessHTTPResponse(w, r) {
			if envui.ServeAccessPage(w, r, true) {
				return
			}
			http.Error(w, "access password required", http.StatusLocked)
			return
		}
	}
	s.appServer.ServeHTTP(w, appserver.WithLocalUICodeSpaceRoute(r, codeSpaceID))
}

func (s *Server) handlePortForward(w http.ResponseWriter, r *http.Request) {
	if webEntry(r) != nil {
		http.Error(w, "CENTER_APPLICATION_ORIGIN_REQUIRED", http.StatusForbidden)
		return
	}
	if s == nil || w == nil || r == nil {
		return
	}
	if s.appServer == nil {
		http.NotFound(w, r)
		return
	}
	forwardID, basePath, ok := localPortForwardRoute(r.URL.Path)
	if !ok {
		http.NotFound(w, r)
		return
	}
	if r.URL.Path == basePath {
		target := basePath + "/"
		if rawQuery := strings.TrimSpace(r.URL.RawQuery); rawQuery != "" {
			target += "?" + rawQuery
		}
		http.Redirect(w, r, target, http.StatusFound)
		return
	}
	if s.accessEnabled() {
		if !s.ensureLocalAccessHTTPResponse(w, r) {
			if envui.ServeAccessPage(w, r, true) {
				return
			}
			http.Error(w, "access password required", http.StatusLocked)
			return
		}
	}
	if s.handleWindowTransport(w, r, forwardID, basePath) {
		return
	}
	if strings.HasPrefix(strings.TrimPrefix(r.URL.Path, basePath), "/_redeven_desktop/") {
		accessID, _, active := s.activeLocalAccessSession(r)
		if !active {
			http.Error(w, "access expired", http.StatusLocked)
			return
		}
		lifetime, release := s.trackLocalAccessLifetime(r.Context(), accessID)
		defer release()
		if _, _, active = s.activeLocalAccessSession(r); !active {
			http.Error(w, "access expired", http.StatusLocked)
			return
		}
		r = r.WithContext(lifetime)
	}
	request := appserver.WithLocalUIPortForwardRoute(r, forwardID)
	if isTrustedLocalUIBridge(r) {
		request = appserver.WithPrivateWindowTransport(request)
	}
	s.appServer.ServeHTTP(w, request)
}

func localCodeSpaceRoute(path string) (codeSpaceID string, basePath string, ok bool) {
	p := strings.TrimSpace(path)
	if !strings.HasPrefix(p, "/cs/") {
		return "", "", false
	}
	rest := strings.TrimPrefix(p, "/cs/")
	if rest == "" {
		return "", "", false
	}
	codeSpaceID, _, _ = strings.Cut(rest, "/")
	codeSpaceID = strings.TrimSpace(codeSpaceID)
	if codeSpaceID == "" {
		return "", "", false
	}
	return codeSpaceID, "/cs/" + codeSpaceID, true
}

func localPortForwardRoute(path string) (forwardID string, basePath string, ok bool) {
	p := strings.TrimSpace(path)
	if !strings.HasPrefix(p, "/pf/") {
		return "", "", false
	}
	rest := strings.TrimPrefix(p, "/pf/")
	if rest == "" {
		return "", "", false
	}
	forwardID, _, _ = strings.Cut(rest, "/")
	forwardID = strings.TrimSpace(forwardID)
	if !portforward.IsValidForwardID(forwardID) {
		return "", "", false
	}
	return forwardID, "/pf/" + forwardID, true
}

func (s *Server) handleAccessStatus(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	access := s.publicAccessSnapshot()
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: accessStatusResp{
		PasswordRequired:     s.accessEnabled(),
		Unlocked:             s.hasLocalAccess(r),
		Exposure:             s.LocalUIExposure(),
		URLs:                 access.publicURLs(),
		LocalUIAddressIssues: access.issues,
	}})
}

func (s *Server) handleRuntimeHealth(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var proof *runtimeidentity.AccessIdentityProof
	if challenge := r.Header.Get("X-Redeven-Runtime-Identity-Challenge"); challenge != "" {
		value, err := s.a.ProveAccessIdentity(challenge)
		if err != nil {
			http.Error(w, "invalid Runtime identity challenge", http.StatusBadRequest)
			return
		}
		proof = &value
	}
	w.Header().Set("Cache-Control", "no-store")
	access := s.publicAccessSnapshot()
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: runtimeHealthResp{
		RuntimePlatform:          runtimemanagement.RuntimePlatform(),
		RuntimeLinuxDistribution: runtimemanagement.RuntimeLinuxDistribution(),
		Status:                   "online",
		AccessIdentity:           proof,
		LocalUIURL:               firstNonEmptyString(access.urls),
		LocalUIURLs:              access.publicURLs(),
		LocalUIAddressIssues:     access.issues,
		PasswordRequired:         s.accessEnabled(),
		Exposure:                 s.LocalUIExposure(),
		StartedAtUnixMS:          s.a.ProcessStartedAtUnixMS(),
		RuntimeService:           s.runtimeServiceSnapshot(),
	}})
}

func (s *Server) handleAccessUnlock(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if !s.accessEnabled() {
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"unlocked": true}})
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, localUIJSONBodyLimit)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	var req accessUnlockReq
	if err := dec.Decode(&req); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeJSON(w, http.StatusRequestEntityTooLarge, apiResp{OK: false, Error: &apiError{Message: "request body too large"}})
			return
		}
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: &apiError{Message: "invalid json"}})
		return
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: &apiError{Message: "invalid json"}})
		return
	}
	if s.accessGate.TwoFactorEnabled() && r.TLS == nil && !isTrustedLocalUIBridge(r) && nativeRuntimeRequest(r) == nil {
		http.Error(w, "HTTPS is required for two-factor authentication", http.StatusForbidden)
		return
	}
	binding := ""
	if cookie, err := r.Cookie(localAuthCookieName(r, localChallengeCookiePrefix)); err == nil {
		binding = cookie.Value
	}
	if req.ChallengeID == "" && s.accessGate.TwoFactorEnabled() {
		raw := make([]byte, 32)
		if _, err := rand.Read(raw); err != nil {
			http.Error(w, "authentication unavailable", http.StatusServiceUnavailable)
			return
		}
		binding = base64.RawURLEncoding.EncodeToString(raw)
		http.SetCookie(w, &http.Cookie{Name: localAuthCookieName(r, localChallengeCookiePrefix), Value: binding, Path: "/api/local/access", Secure: r.TLS != nil, HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: 300})
	}
	result, err := s.authenticateLocalEntry(r, req, binding)
	if err != nil {
		writeUnlockError(w, err)
		return
	}
	s.setLocalAccessCookie(w, r, result.SessionToken, result.SessionExpiresAtUnix)
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: result})
}

func (s *Server) handleAccessLogout(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if s.accessEnabled() {
		if token := s.localAccessToken(r); token != "" {
			if _, _, valid := s.accessGate.ResolveLocalSessionForScope(token, webEntryScope(r)); !valid {
				s.clearLocalAccessCookie(w, r)
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			if accessSessionID, ok := s.accessGate.TakeLocalSession(token); ok {
				s.closePluginAccessSession(accessSessionID)
			}
		}
		if resumeToken := s.localAccessResumeToken(r); resumeToken != "" && s.accessGate.CanResumeMetaForScope(resumeToken, localAccessResumeMeta(), webEntryScope(r)) {
			if accessSessionID, ok := s.accessGate.TakeAccessSessionByResumeToken(resumeToken); ok {
				s.closePluginAccessSession(accessSessionID)
			}
		}
	}
	s.clearLocalAccessCookie(w, r)
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"ok": true}})
}

func (s *Server) handleRoot(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	http.Redirect(w, r, "/_redeven_proxy/env/", http.StatusFound)
}

func (s *Server) handleFavicon(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	// The Env App ships its own favicon under the embedded app-server base path.
	http.Redirect(w, r, "/_redeven_proxy/env/favicon.svg", http.StatusFound)
}

func (s *Server) handleLogo(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	// Keep the root-level logo URL stable so UI code doesn't need to special-case Local UI mode.
	http.Redirect(w, r, "/_redeven_proxy/env/logo.png", http.StatusFound)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Server) withDiagnostics(next http.Handler) http.Handler {
	if s == nil || s.diag == nil || next == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set(diagnostics.EnabledHeader, strconv.FormatBool(s.diag.Enabled()))
		if r == nil {
			next.ServeHTTP(w, r)
			return
		}
		path := strings.TrimSpace(r.URL.Path)
		if !s.diag.Enabled() || !shouldTraceLocalUIPath(path) || shouldSkipLocalUIDiagnosticsPath(path) {
			next.ServeHTTP(w, r)
			return
		}
		traceID := localUITraceID(r)
		if traceID == "" {
			traceID = diagnostics.NewTraceID()
		}
		if traceID != "" {
			r = r.WithContext(diagnostics.WithTraceID(r.Context(), traceID))
			w.Header().Set(diagnostics.TraceHeader, traceID)
		}
		startedAt := time.Now()
		rw := diagnostics.NewStatusWriter(w)
		next.ServeHTTP(rw, r)
		s.diag.Append(diagnostics.Event{
			Scope:      diagnostics.ScopeLocalUIHTTP,
			Kind:       "request",
			TraceID:    traceID,
			Method:     r.Method,
			Path:       path,
			StatusCode: rw.StatusCode(),
			DurationMs: time.Since(startedAt).Milliseconds(),
			Detail: map[string]any{
				"route_kind": localUIDiagnosticsRouteKind(path),
			},
		})
	})
}

func localUITraceID(r *http.Request) string {
	if r == nil {
		return ""
	}
	if traceID := diagnostics.TraceIDFromContext(r.Context()); traceID != "" {
		return traceID
	}
	return strings.TrimSpace(r.Header.Get(diagnostics.TraceHeader))
}

func shouldTraceLocalUIPath(path string) bool {
	path = strings.TrimSpace(path)
	switch {
	case strings.HasPrefix(path, "/api/local/"):
		return true
	case strings.HasPrefix(path, "/_redeven_proxy/"):
		return true
	default:
		return false
	}
}

func shouldSkipLocalUIDiagnosticsPath(path string) bool {
	path = strings.TrimSpace(path)
	return strings.HasPrefix(path, "/_redeven_proxy/api/debug/diagnostics")
}

func localUIDiagnosticsRouteKind(path string) string {
	path = strings.TrimSpace(path)
	switch {
	case strings.HasPrefix(path, "/api/local/"):
		return "local_api"
	case strings.HasPrefix(path, "/_redeven_proxy/"):
		return "env_app_proxy_entry"
	default:
		return "other"
	}
}

type runtimeResp struct {
	WebEntry         string                  `json:"web_entry,omitempty"`
	Mode             string                  `json:"mode"`
	EnvPublicID      string                  `json:"env_public_id"`
	EffectiveRunMode string                  `json:"effective_run_mode,omitempty"`
	RemoteEnabled    bool                    `json:"remote_enabled,omitempty"`
	RuntimeService   runtimeservice.Snapshot `json:"runtime_service"`
}

func (s *Server) handleRuntime(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if !s.requireLocalAccessAPI(w, r) {
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	writeJSON(w, http.StatusOK, runtimeResp{
		Mode:             "local",
		EnvPublicID:      LocalEnvPublicID,
		EffectiveRunMode: s.resolvedEffectiveRunMode(),
		RemoteEnabled:    s.remoteEnabled,
		RuntimeService:   s.runtimeServiceSnapshot(),
		WebEntry:         verifiedWebEntryProfile(r),
	})
}

func (s *Server) runtimeServiceSnapshot() runtimeservice.Snapshot {
	if s == nil {
		return runtimeservice.UnknownSnapshot()
	}
	snapshot := runtimeservice.UnknownSnapshot()
	if s.a != nil {
		snapshot = s.a.RuntimeServiceSnapshot()
	}
	snapshot = runtimeservice.NormalizeSnapshotForEndpoint(snapshot, s.resolvedEffectiveRunMode(), s.remoteEnabled)
	if snapshot.OpenReadiness.State == runtimeservice.OpenReadinessOpenable && (s.appServer == nil || !s.appServer.EnvAppShellReady()) {
		snapshot.OpenReadiness = runtimeservice.EnvAppShellUnavailableReadiness()
		return runtimeservice.NormalizeSnapshot(snapshot)
	}
	return snapshot
}

func (s *Server) directWSURLFromRequest(r *http.Request) (string, error) {
	if r == nil {
		return "", errors.New("nil request")
	}
	if bridge := nativeRuntimeRequest(r); bridge != nil {
		return bridge.endpoint, nil
	}
	if origin := gatewayMemberOrigin(r); origin != "" && r.TLS != nil && origin == "https://"+r.Host {
		return "wss://" + r.Host + flowersec.WebSocketDirectPath, nil
	}
	requestAuthority, err := canonicalPublicAuthority(r.Host, s.protocol)
	if err != nil {
		return "", errors.New("invalid Local UI authority")
	}
	if !s.isAllowedPublicAuthority(r.Host) {
		return "", errors.New("local UI endpoint is unavailable")
	}
	scheme := "ws"
	if s.protocol == config.LocalUIProtocolHTTPS {
		scheme = "wss"
	}
	return (&url.URL{Scheme: scheme, Host: publicURLAuthority(requestAuthority, s.protocol), Path: flowersec.WebSocketDirectPath}).String(), nil
}

func privateLoopbackWSURLFromRequest(r *http.Request) (string, error) {
	if r == nil || !isTrustedLocalUIBridge(r) {
		return "", errors.New("private Local UI bridge authorization required")
	}
	authority, err := canonicalLoopbackAuthority(r.Host)
	if err != nil {
		return "", errors.New("invalid private Local UI bridge authority")
	}
	return (&url.URL{Scheme: "ws", Host: authority, Path: flowersec.WebSocketDirectPath}).String(), nil
}

func randomB64u(n int) (string, error) {
	if n <= 0 {
		return "", errors.New("invalid length")
	}
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

type connectArtifactEnvelope struct {
	Version                     int             `json:"v"`
	ConnectArtifact             json.RawMessage `json:"-"`
	CriticalScopeProjectionJSON string          `json:"critical_scope_projection_json"`
	SpendScope                  localSpendScope `json:"spend_scope"`
	ChannelID                   string          `json:"channel_id"`
	PluginSessionCredential     string          `json:"app_session_credential"`
}

type localSpendScope struct {
	Version              int             `json:"v"`
	Receipt              string          `json:"receipt"`
	ArtifactDigestB64u   string          `json:"artifact_digest_b64u"`
	ProjectionDigestB64u string          `json:"projection_digest_b64u"`
	LauncherOrigin       string          `json:"launcher_origin"`
	RuntimeOrigin        string          `json:"runtime_origin"`
	AppOrigin            string          `json:"app_origin"`
	Consumer             string          `json:"consumer"`
	TargetBinding        json.RawMessage `json:"target_binding"`
	ExpiresAt            string          `json:"expires_at"`
}

func (envelope connectArtifactEnvelope) MarshalJSON() ([]byte, error) {
	type wire struct {
		Version                     int             `json:"v"`
		ConnectArtifact             string          `json:"connect_artifact"`
		CriticalScopeProjectionJSON string          `json:"critical_scope_projection_json"`
		SpendScope                  localSpendScope `json:"spend_scope"`
		ChannelID                   string          `json:"channel_id"`
		PluginSessionCredential     string          `json:"app_session_credential"`
	}
	return json.Marshal(wire{
		Version: envelope.Version, ConnectArtifact: string(envelope.ConnectArtifact),
		CriticalScopeProjectionJSON: envelope.CriticalScopeProjectionJSON,
		SpendScope:                  envelope.SpendScope, ChannelID: envelope.ChannelID,
		PluginSessionCredential: envelope.PluginSessionCredential,
	})
}

func (envelope *connectArtifactEnvelope) UnmarshalJSON(data []byte) error {
	if envelope == nil {
		return errors.New("nil connect artifact envelope")
	}
	type wire struct {
		Version                     int             `json:"v"`
		ConnectArtifact             json.RawMessage `json:"connect_artifact"`
		CriticalScopeProjectionJSON string          `json:"critical_scope_projection_json"`
		SpendScope                  localSpendScope `json:"spend_scope"`
		ChannelID                   string          `json:"channel_id"`
		PluginSessionCredential     string          `json:"app_session_credential"`
	}
	var decoded wire
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	artifact := decoded.ConnectArtifact
	if len(artifact) > 0 && artifact[0] == '"' {
		var text string
		if err := json.Unmarshal(artifact, &text); err != nil {
			return err
		}
		artifact = json.RawMessage(text)
	}
	*envelope = connectArtifactEnvelope{
		Version: decoded.Version, ConnectArtifact: artifact,
		CriticalScopeProjectionJSON: decoded.CriticalScopeProjectionJSON,
		SpendScope:                  decoded.SpendScope, ChannelID: decoded.ChannelID,
		PluginSessionCredential: decoded.PluginSessionCredential,
	}
	return nil
}

type localIssuedPending struct {
	Artifact         json.RawMessage
	PluginCredential string
	ChannelID        string
	ProjectionJSON   string
	Receipt          string
	SpendOrigin      string
	ExpiresAt        time.Time
}

func (s *Server) mintPending(meta session.Meta, wsURL, spendOrigin, traceID, accessSessionID string, accessExpiresAt time.Time, privateLoopback bool, entryScope string, lease *webbinding.Lease) (localIssuedPending, error) {
	if s == nil {
		return localIssuedPending{}, errors.New("server not ready")
	}
	if err := s.ensureAuthorizationStore(); err != nil {
		return localIssuedPending{}, err
	}
	channelID, err := randomB64u(24)
	if err != nil {
		return localIssuedPending{}, err
	}
	pluginCredential, err := randomB64u(32)
	if err != nil {
		return localIssuedPending{}, err
	}
	pluginCredentialHash := sha256.Sum256([]byte(pluginCredential))
	// Flowersec control-plane artifacts are limited to a five-minute lifetime;
	// keep the local admission window below that limit so issuance remains valid.
	now := time.Now()
	expiresAt := now.Add(4 * time.Minute)

	meta.ChannelID = channelID
	meta.LocalAppSession = true
	accessSessionID = strings.TrimSpace(accessSessionID)
	if accessSessionID == "" && privateLoopback {
		accessSessionID = "trusted-desktop"
	}
	if accessSessionID == "" {
		accessSessionID = "direct:" + channelID
	}
	meta.LocalLoginID = accessSessionID
	pending := pendingDirect{
		entryScope:                entryScope,
		pluginCredentialHash:      pluginCredentialHash,
		accessSessionID:           accessSessionID,
		initExpireAtUnixS:         expiresAt.Unix(),
		meta:                      meta,
		traceID:                   strings.TrimSpace(traceID),
		connectArtifactIssuedAtMs: now.UnixMilli(),
		settled:                   make(chan struct{}),
		activation:                session.NewLocalActivation(),
	}
	if lease != nil {
		pending.webCarrierBinding = lease.Binding
		pending.externalOrigin = spendOrigin
	}

	// Admission state is checked before issuance, then checked again before the
	// post-commit cache is published. The cache never authorizes a request.
	s.pendingMu.Lock()
	s.directMu.Lock()
	if s.directClosing {
		s.directMu.Unlock()
		s.pendingMu.Unlock()
		return localIssuedPending{}, errors.New("plugin session admission is closed")
	}
	if s.pluginAccess == nil {
		s.pluginAccess = make(map[string]*pluginAccessSession)
	}
	if s.activePluginSession == nil {
		s.activePluginSession = make(map[string]activePluginSessionBinding)
	}
	access := s.pluginAccess[accessSessionID]
	if access == nil {
		access = &pluginAccessSession{
			state:     pluginAccessActive,
			expiresAt: accessExpiresAt,
			pending:   make(map[string]struct{}),
		}
		s.pluginAccess[accessSessionID] = access
	}
	if access.state != pluginAccessActive || (!access.expiresAt.IsZero() && !time.Now().Before(access.expiresAt)) {
		s.directMu.Unlock()
		s.pendingMu.Unlock()
		return localIssuedPending{}, errors.New("local access session is unavailable")
	}
	if !accessExpiresAt.IsZero() && (access.expiresAt.IsZero() || accessExpiresAt.After(access.expiresAt)) {
		access.expiresAt = accessExpiresAt
	}
	access.issuing++
	issuingAccess := access
	s.directMu.Unlock()
	s.pendingMu.Unlock()
	defer func() {
		s.directMu.Lock()
		defer s.directMu.Unlock()
		issuingAccess.issuing--
		if s.pluginAccess[accessSessionID] == issuingAccess {
			s.removePluginAccessIfUnusedLocked(accessSessionID)
		}
	}()

	endpointURL, err := url.Parse(strings.TrimSpace(wsURL))
	if err != nil || endpointURL == nil || strings.TrimSpace(endpointURL.Host) == "" {
		return localIssuedPending{}, errors.New("invalid direct endpoint authority")
	}
	upstreamAddress := endpointURL.Host
	if endpointURL.Port() == "" {
		port := "443"
		if endpointURL.Scheme == "ws" {
			port = "80"
		}
		upstreamAddress = net.JoinHostPort(endpointURL.Hostname(), port)
	}
	payload, projection, target := localSessionProxyScope(meta, spendOrigin)
	metadata := controlplane.ArtifactMetadata{Scopes: []controlplane.Scope{{
		Name: "proxy.runtime", Version: 2, Critical: true, Payload: json.RawMessage(payload),
	}}}
	if trace := strings.TrimSpace(traceID); trace != "" {
		metadata.CorrelationTags = map[string]string{"trace_id": trace}
	}
	sessionOptions := controlplane.SessionOptions{
		ChannelID:         channelID,
		ExpiresAt:         expiresAt,
		IdleTimeout:       2 * time.Minute,
		MaxInboundStreams: 32,
	}
	var artifact json.RawMessage
	var authorizationRecord controlplane.AuthorizationRecord
	if privateLoopback {
		issued, issueErr := controlplane.NewIssuer().IssuePrivateLoopbackDirect(controlplane.PrivateLoopbackIssueOptions{
			Session:           sessionOptions,
			Endpoint:          strings.TrimSpace(wsURL),
			RendezvousGroupID: "local-ui-" + channelID,
			ListenerAudience:  "redeven-local-ui",
			UpstreamAddress:   upstreamAddress,
			Metadata:          metadata,
		})
		if issueErr != nil {
			return localIssuedPending{}, issueErr
		}
		artifact = json.RawMessage(issued.ArtifactJSON())
		authorizationRecord = issued.AuthorizationRecord()
	} else if endpointURL.Scheme == "ws" {
		issued, issueErr := controlplane.NewIssuer().IssueHTTPDirect(controlplane.HTTPDirectIssueOptions{
			Session: sessionOptions, Endpoint: strings.TrimSpace(wsURL),
			RendezvousGroupID: "local-ui-" + channelID, ListenerAudience: "redeven-local-ui",
			UpstreamAddress: upstreamAddress, Metadata: metadata,
		})
		if issueErr != nil {
			return localIssuedPending{}, issueErr
		}
		artifact = json.RawMessage(issued.ArtifactJSON())
		authorizationRecord = issued.AuthorizationRecord()
	} else {
		endpoints, endpointsErr := controlplane.NewEndpointSet(controlplane.EndpointConfig{
			ID: "websocket", URL: strings.TrimSpace(wsURL), TLS: controlplane.CAPolicy(),
		})
		if endpointsErr != nil {
			return localIssuedPending{}, endpointsErr
		}
		issued, issueErr := controlplane.NewIssuer().IssueDirect(controlplane.DirectIssueOptions{
			Session:           sessionOptions,
			Endpoints:         endpoints,
			RendezvousGroupID: "local-ui-" + channelID,
			ListenerAudience:  "redeven-local-ui",
			UpstreamAddress:   upstreamAddress,
			Metadata:          metadata,
		})
		if issueErr != nil {
			return localIssuedPending{}, issueErr
		}
		artifact = json.RawMessage(issued.ArtifactJSON())
		authorizationRecord = issued.AuthorizationRecord()
	}
	receipt, err := s.authStore.issue(
		authorizationRecord, pending, channelID, accessSessionID, expiresAt,
		digestB64u(artifact), digestB64u([]byte(projection)), spendOrigin, target,
	)
	if err != nil {
		return localIssuedPending{}, err
	}

	s.pendingMu.Lock()
	s.directMu.Lock()
	access = s.pluginAccess[accessSessionID]
	if s.directClosing || access != issuingAccess || access.state != pluginAccessActive || (!access.expiresAt.IsZero() && !time.Now().Before(access.expiresAt)) {
		s.directMu.Unlock()
		s.pendingMu.Unlock()
		_ = s.authStore.releaseChannel(channelID)
		return localIssuedPending{}, errors.New("local access session closed during artifact issuance")
	}
	if s.pending == nil {
		s.pending = make(map[string]pendingDirect)
	}
	s.pending[channelID] = pending
	access.pending[channelID] = struct{}{}
	s.directMu.Unlock()
	s.pendingMu.Unlock()

	return localIssuedPending{Artifact: artifact, PluginCredential: pluginCredential, ChannelID: channelID, ProjectionJSON: projection, Receipt: receipt, SpendOrigin: spendOrigin, ExpiresAt: expiresAt}, nil
}

func (s *Server) handleConnectArtifact(w http.ResponseWriter, r *http.Request) {
	s.handleConnectArtifactWithMeta(w, r, nil)
}

func (s *Server) handleConnectArtifactWithMeta(w http.ResponseWriter, r *http.Request, windowMeta *session.Meta) {
	if s == nil || w == nil || r == nil {
		return
	}
	if !s.requireLocalAccessAPI(w, r) {
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if r.TLS == nil && s.protocol != config.LocalUIProtocolHTTP && !isTrustedLocalUIBridge(r) && nativeRuntimeRequest(r) == nil {
		http.Error(w, "This Runtime requires HTTPS for public connections", http.StatusForbidden)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, localUIJSONBodyLimit)
	// Only accept empty body to keep the endpoint stable; reject unknown inputs.
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&struct{}{}); err != nil && err != io.EOF {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			http.Error(w, "request body too large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "invalid json", http.StatusBadRequest)
		return
	}

	privateLoopback := isTrustedLocalUIBridge(r)
	wsURL, err := s.directWSURLFromRequest(r)
	if privateLoopback {
		wsURL, err = privateLoopbackWSURLFromRequest(r)
	}
	if err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	spendOrigin, err := s.localSpendOriginFromRequest(r)
	if err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}

	cap := s.resolveLocalCap()
	meta := localAccessResumeMeta()
	meta.ChannelID = ""
	meta.CanRead = cap.Read
	meta.CanWrite = cap.Write
	meta.CanExecute = cap.Execute
	meta.CanAdmin = true
	meta.CreatedAtUnixMs = time.Now().UnixMilli()
	if windowMeta != nil {
		meta = *windowMeta
		meta.ChannelID = ""
	}

	if windowMeta == nil {
		meta.LocalHostAccess = appserver.VerifiedLocalHost(r)
	}
	if windowMeta == nil && privateLoopback && s.appServer != nil {
		meta.NativePersonalProfile = true
		meta.DesktopSource = s.appServer.TessivenDesktopSource(r)
		meta.LocalHostAccess = appserver.VerifiedLocalHost(r)
	}
	traceID := localUITraceID(r)
	accessSessionID, accessExpiresAt, ok, current := s.localEnvEntry(r)
	if windowMeta == nil {
		meta.LocalEntry = &session.LocalEntryLease{Current: current}
	}
	if !ok {
		http.Error(w, "local access session unavailable", http.StatusLocked)
		return
	}
	bridge := nativeRuntimeRequest(r)
	var acquisition localIssuedPending
	issue := func() error {
		var issueErr error
		acquisition, issueErr = s.mintPending(meta, wsURL, spendOrigin, traceID, accessSessionID, accessExpiresAt, privateLoopback, webArtifactScope(r), webEntry(r))
		return issueErr
	}
	if lease := webEntry(r); lease != nil {
		err = s.webBindings.WithCurrent(lease.Binding, issue)
	} else {
		err = issue()
	}
	if err != nil {
		if s.log != nil {
			s.log.Error("failed to mint connect artifact", "error", err)
		}
		status := http.StatusInternalServerError
		if errors.Is(err, errLocalAuthorizationCapacity) {
			status = http.StatusServiceUnavailable
		}
		http.Error(w, "failed to mint connect artifact", status)
		return
	}
	if bridge != nil && !bridge.register(acquisition.ChannelID) {
		s.releaseAcceptedSession(acquisition.ChannelID)
		http.Error(w, "native session closed", http.StatusGone)
		return
	}
	if len(acquisition.Artifact) == 0 {
		http.Error(w, "failed to mint connect artifact", http.StatusInternalServerError)
		return
	}

	if s.diag != nil {
		s.diag.Append(diagnostics.Event{
			Scope:   diagnostics.ScopeDirectSession,
			Kind:    "connect_artifact_issued",
			TraceID: traceID,
			Message: "issued direct connect artifact",
			Detail: map[string]any{
				"channel_id":    acquisition.ChannelID,
				"floe_app":      meta.FloeApp,
				"code_space_id": meta.CodeSpaceID,
			},
		})
	}

	_, _, target := localSessionProxyScope(meta, spendOrigin)
	envelope := connectArtifactEnvelope{
		Version:                     1,
		ConnectArtifact:             acquisition.Artifact,
		CriticalScopeProjectionJSON: acquisition.ProjectionJSON,
		SpendScope: localSpendScope{
			Version: 1, Receipt: acquisition.Receipt,
			ArtifactDigestB64u:   digestB64u(acquisition.Artifact),
			ProjectionDigestB64u: digestB64u([]byte(acquisition.ProjectionJSON)),
			LauncherOrigin:       acquisition.SpendOrigin, RuntimeOrigin: acquisition.SpendOrigin, AppOrigin: acquisition.SpendOrigin,
			Consumer: "trusted", TargetBinding: json.RawMessage(target),
			ExpiresAt: acquisition.ExpiresAt.UTC().Format(time.RFC3339Nano),
		},
		ChannelID:               acquisition.ChannelID,
		PluginSessionCredential: acquisition.PluginCredential,
	}
	if windowMeta != nil {
		// The published acquisition contract is exact. Window viewers receive
		// neither Env metadata nor a plugin-management credential.
		writeJSON(w, http.StatusOK, map[string]any{
			"v": envelope.Version, "connect_artifact": string(envelope.ConnectArtifact),
			"critical_scope_projection_json": envelope.CriticalScopeProjectionJSON,
			"spend_scope":                    envelope.SpendScope,
		})
		return
	}
	writeJSON(w, http.StatusOK, envelope)
}

func (s *Server) localSpendOriginFromRequest(r *http.Request) (string, error) {
	if s == nil || r == nil || !s.isTrustedOrAllowedAuthority(r) {
		return "", errors.New("invalid Local UI authority")
	}
	authority, err := canonicalRequestAuthority(r, r.Host)
	if err != nil {
		return "", errors.New("invalid Local UI authority")
	}
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	return (&url.URL{Scheme: scheme, Host: publicURLAuthority(authority, scheme)}).String(), nil
}

func (s *Server) handleArtifactSpend(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if !s.requireLocalAccessAPI(w, r) {
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if err := s.ensureAuthorizationStore(); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: &apiError{Code: "LOCAL_AUTHORITY_UNAVAILABLE", Message: "Local artifact authority is unavailable."}})
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, localUIJSONBodyLimit)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var request localSpendRequest
	if err := decoder.Decode(&request); err != nil {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: &apiError{Code: "INVALID_SPEND_REQUEST", Message: "Invalid artifact spend request."}})
		return
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: &apiError{Code: "INVALID_SPEND_REQUEST", Message: "Invalid artifact spend request."}})
		return
	}
	spend := func() error { return s.authStore.spend(request) }
	if lease := webEntry(r); lease != nil {
		accessID, _, ok := s.activeLocalAccessSession(r)
		if !ok {
			writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: &apiError{Code: "SPEND_OWNER_MISMATCH", Message: "Artifact spend requires its issuing session."}})
			return
		}
		spend = func() error {
			return s.webBindings.WithCurrent(lease.Binding, func() error {
				return s.authStore.spendOwned(request, &localSpendOwner{AccessSessionID: accessID, EntryScope: webArtifactScope(r)})
			})
		}
	}
	if err := spend(); err != nil {
		var spendErr *localSpendError
		if !errors.As(err, &spendErr) {
			spendErr = &localSpendError{Status: http.StatusServiceUnavailable, Code: "local_authority_unavailable"}
		}
		writeJSON(w, spendErr.Status, apiResp{OK: false, Error: &apiError{Code: strings.ToUpper(spendErr.Code), Message: "Artifact spend could not be committed."}})
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type environmentResp struct {
	PublicID          string `json:"public_id"`
	Name              string `json:"name"`
	Description       string `json:"description,omitempty"`
	NamespacePublicID string `json:"namespace_public_id"`
	Status            string `json:"status"`
	LifecycleStatus   string `json:"lifecycle_status"`
	Agent             *struct {
		OS       string `json:"os,omitempty"`
		Arch     string `json:"arch,omitempty"`
		Hostname string `json:"hostname,omitempty"`
		LastSeen string `json:"last_seen,omitempty"`
	} `json:"agent,omitempty"`
	Permissions *struct {
		CanRead    bool `json:"can_read"`
		CanWrite   bool `json:"can_write"`
		CanExecute bool `json:"can_execute"`
		CanAdmin   bool `json:"can_admin"`
		IsOwner    bool `json:"is_owner"`
	} `json:"permissions,omitempty"`
}

func (s *Server) handleEnvironment(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if !s.requireLocalAccessAPI(w, r) {
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	cap := s.resolveLocalCap()

	host, _ := os.Hostname()
	now := time.Now().UTC().Format(time.RFC3339)

	writeJSON(w, http.StatusOK, environmentResp{
		PublicID:          LocalEnvPublicID,
		Name:              "Local Environment",
		NamespacePublicID: localNamespacePublicID,
		Status:            "online",
		LifecycleStatus:   "running",
		Agent: &struct {
			OS       string `json:"os,omitempty"`
			Arch     string `json:"arch,omitempty"`
			Hostname string `json:"hostname,omitempty"`
			LastSeen string `json:"last_seen,omitempty"`
		}{
			OS:       runtime.GOOS,
			Arch:     runtime.GOARCH,
			Hostname: strings.TrimSpace(host),
			LastSeen: now,
		},
		Permissions: &struct {
			CanRead    bool `json:"can_read"`
			CanWrite   bool `json:"can_write"`
			CanExecute bool `json:"can_execute"`
			CanAdmin   bool `json:"can_admin"`
			IsOwner    bool `json:"is_owner"`
		}{
			CanRead:    cap.Read,
			CanWrite:   cap.Write,
			CanExecute: cap.Execute,
			CanAdmin:   true,
			IsOwner:    true,
		},
	})
}

type latestVersionResp struct {
	CurrentVersion     string `json:"current_version"`
	LatestVersion      string `json:"latest_version,omitempty"`
	RecommendedVersion string `json:"recommended_version,omitempty"`
	UpgradePolicy      string `json:"upgrade_policy"`
	ReleasePageURL     string `json:"release_page_url,omitempty"`
	SourceReleaseTag   string `json:"source_release_tag,omitempty"`
	ManifestETag       string `json:"manifest_etag,omitempty"`
	Source             string `json:"source,omitempty"`
	Stale              bool   `json:"stale,omitempty"`
	FetchedAtMs        int64  `json:"fetched_at_ms,omitempty"`
	CacheTTLMS         int64  `json:"cache_ttl_ms,omitempty"`
	Message            string `json:"message,omitempty"`
	EffectiveRunMode   string `json:"effective_run_mode,omitempty"`
	RemoteEnabled      bool   `json:"remote_enabled,omitempty"`
}

func (s *Server) resolvedLatestVersionResolver() latestVersionResolver {
	if s != nil && s.latestVersionResolver != nil {
		return s.latestVersionResolver
	}
	return defaultLatestVersionResolver
}

func (s *Server) handleLatestVersion(w http.ResponseWriter, r *http.Request) {
	if s == nil || w == nil || r == nil {
		return
	}
	if !s.requireLocalAccessAPI(w, r) {
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	v := strings.TrimSpace(s.version)
	if v == "" {
		v = "unknown"
	}

	resp := latestVersionResp{
		CurrentVersion:   v,
		UpgradePolicy:    "manual",
		Message:          localLatestVersionUnavailableMessage,
		EffectiveRunMode: s.resolvedEffectiveRunMode(),
		RemoteEnabled:    s.remoteEnabled,
	}
	if s.selfUpgradeDisabled {
		resp.UpgradePolicy = "desktop_release"
		resp.Message = localLatestVersionSupervisorManagedMessage
	}

	loadResult, err := s.resolvedLatestVersionResolver().Load(r.Context())
	if err == nil {
		resp.LatestVersion = loadResult.snapshot.latest
		resp.RecommendedVersion = loadResult.snapshot.recommended
		resp.ReleasePageURL = loadResult.snapshot.releasePageURL
		resp.SourceReleaseTag = loadResult.snapshot.sourceReleaseTag
		resp.ManifestETag = loadResult.snapshot.etag
		resp.Source = loadResult.source
		resp.Stale = loadResult.stale
		resp.FetchedAtMs = loadResult.snapshot.fetchedAt.UnixMilli()
		resp.CacheTTLMS = int64(loadResult.snapshot.ttl / time.Millisecond)
		if !s.selfUpgradeDisabled {
			resp.UpgradePolicy = "self_upgrade"
			resp.Message = strings.TrimSpace(loadResult.message)
		}
	}

	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) resolvedEffectiveRunMode() string {
	if s == nil {
		return ""
	}
	mode := strings.TrimSpace(s.effectiveRunMode)
	if mode != "" {
		return mode
	}
	if s.remoteEnabled {
		return "hybrid"
	}
	return "local"
}

func (s *Server) resolveLocalCap() config.PermissionSet {
	if s == nil || s.localPermissionCap == nil {
		return config.PermissionSet{Read: true, Write: false, Execute: true}
	}
	return *s.localPermissionCap
}

func (s *Server) releaseAcceptedSessionAuthorization(channelID string) {
	if s == nil {
		return
	}
	id := strings.TrimSpace(channelID)
	if id == "" {
		return
	}
	if s.authStore != nil {
		_ = s.authStore.releaseChannel(id)
	}
	if s.appServer != nil {
		s.appServer.CancelChatGPTForChannel(id)
	}
	s.clearAuthorizationCache([]string{id})
}

// clearAuthorizationCache removes only the short-lived handler projections.
// Durable authorization state is transitioned by the authority store before
// this cache is cleared.
func (s *Server) clearAuthorizationCache(channelIDs []string) {
	if s == nil || len(channelIDs) == 0 {
		return
	}
	wanted := make(map[string]struct{}, len(channelIDs))
	for _, channelID := range channelIDs {
		if id := strings.TrimSpace(channelID); id != "" {
			wanted[id] = struct{}{}
		}
	}
	if len(wanted) == 0 {
		return
	}
	s.authMu.Lock()
	cleanups := make([]func(), 0)
	for channelID, cleanup := range s.handlerCleanup {
		if _, ok := wanted[channelID]; !ok {
			continue
		}
		delete(s.handlerCleanup, channelID)
		if cleanup != nil {
			cleanups = append(cleanups, cleanup)
		}
	}
	s.authMu.Unlock()
	for _, cleanup := range cleanups {
		cleanup()
	}
}

func (s *Server) releaseAcceptedSession(channelID string) {
	if s == nil {
		return
	}
	id := strings.TrimSpace(channelID)
	if id == "" {
		return
	}
	s.releaseAcceptedSessionAuthorization(id)
	var accessSessionID string
	s.pendingMu.Lock()
	s.directMu.Lock()
	if pending, ok := s.pending[id]; ok {
		delete(s.pending, id)
		pending.activation.Settle(false)
		if pending.settled != nil {
			close(pending.settled)
		}
		accessSessionID = pending.accessSessionID
		if access := s.pluginAccess[pending.accessSessionID]; access != nil {
			delete(access.pending, id)
		}
	}
	if binding, ok := s.activePluginSession[id]; ok {
		binding, _ = s.closeActivePluginSessionBindingLocked(id)
		accessSessionID = binding.accessSessionID
	}
	if accessSessionID != "" {
		s.removePluginAccessIfUnusedLocked(accessSessionID)
	}
	s.directMu.Unlock()
	s.pendingMu.Unlock()
}

func (s *Server) activateAcceptedSession(channelID string, current flowersec.Session) (pendingDirect, bool) {
	if s == nil || current == nil {
		return pendingDirect{}, false
	}
	id := strings.TrimSpace(channelID)
	if id == "" {
		return pendingDirect{}, false
	}
	now := time.Now()
	s.pendingMu.Lock()
	s.directMu.Lock()
	defer s.directMu.Unlock()
	defer s.pendingMu.Unlock()
	pending, ok := s.pending[id]
	if !ok {
		return pendingDirect{}, false
	}
	access := s.pluginAccess[pending.accessSessionID]
	if pending.initExpireAtUnixS <= 0 || now.Unix() > pending.initExpireAtUnixS || s.directClosing ||
		access == nil || access.state != pluginAccessActive || (!access.expiresAt.IsZero() && !now.Before(access.expiresAt)) {
		delete(s.pending, id)
		pending.activation.Settle(false)
		if pending.settled != nil {
			close(pending.settled)
		}
		if access != nil {
			delete(access.pending, id)
			s.removePluginAccessIfUnusedLocked(pending.accessSessionID)
		}
		return pendingDirect{}, false
	}
	if _, exists := s.activePluginSession[id]; exists {
		delete(s.pending, id)
		pending.activation.Settle(false)
		delete(access.pending, id)
		if pending.settled != nil {
			close(pending.settled)
		}
		return pendingDirect{}, false
	}
	delete(s.pending, id)
	delete(access.pending, id)
	s.activePluginSession[id] = activePluginSessionBinding{
		accessSessionID: pending.accessSessionID,
		session:         current,
		credentialHash:  pending.pluginCredentialHash,
		state:           pluginSessionBindingInitializing,
		settled:         pending.settled,
		activation:      pending.activation,
	}
	return pending, true
}

func (s *Server) beginDirectShutdown() []flowersec.Session {
	if s == nil {
		return nil
	}
	s.directMu.Lock()
	s.directClosing = true
	sessions := make([]flowersec.Session, 0, len(s.activePluginSession))
	accessSessionIDs := make([]string, 0, len(s.pluginAccess))
	for accessSessionID, access := range s.pluginAccess {
		if access == nil {
			continue
		}
		accessSessionIDs = append(accessSessionIDs, accessSessionID)
		access.state = pluginAccessClosing
	}
	for channelID, binding := range s.activePluginSession {
		if binding.session != nil {
			sessions = append(sessions, binding.session)
		}
		s.closeActivePluginSessionBindingLocked(channelID)
	}
	s.pluginAccess = make(map[string]*pluginAccessSession)
	s.activePluginSession = make(map[string]activePluginSessionBinding)
	s.directMu.Unlock()

	s.pendingMu.Lock()
	for _, pending := range s.pending {
		pending.activation.Settle(false)
		if pending.settled != nil {
			close(pending.settled)
		}
	}
	s.pending = make(map[string]pendingDirect)
	s.pendingMu.Unlock()

	s.authMu.Lock()
	cleanups := make([]func(), 0, len(s.handlerCleanup))
	for _, cleanup := range s.handlerCleanup {
		if cleanup != nil {
			cleanups = append(cleanups, cleanup)
		}
	}
	s.handlerCleanup = make(map[string]func())
	s.authMu.Unlock()

	if s.a != nil {
		for _, accessSessionID := range accessSessionIDs {
			if s.authStore != nil {
				_ = s.authStore.revokeAccessSession(accessSessionID)
			}
			s.a.EndPluginAccessSession(accessSessionID)
		}
	}
	for _, cleanup := range cleanups {
		cleanup()
	}
	return sessions
}

func (s *Server) removePendingAccessBinding(accessSessionID, channelID string) {
	if s == nil {
		return
	}
	s.directMu.Lock()
	defer s.directMu.Unlock()
	access := s.pluginAccess[strings.TrimSpace(accessSessionID)]
	if access == nil {
		return
	}
	delete(access.pending, strings.TrimSpace(channelID))
	s.removePluginAccessIfUnusedLocked(accessSessionID)
}

func (s *Server) removeActivePluginSessionBinding(channelID string) {
	if s == nil {
		return
	}
	channelID = strings.TrimSpace(channelID)
	if channelID == "" {
		return
	}
	s.directMu.Lock()
	binding, ok := s.closeActivePluginSessionBindingLocked(channelID)
	if ok {
		s.removePluginAccessIfUnusedLocked(binding.accessSessionID)
	}
	s.directMu.Unlock()
}

func (s *Server) pluginAccessHasActiveLocked(accessSessionID string) bool {
	accessSessionID = strings.TrimSpace(accessSessionID)
	for _, binding := range s.activePluginSession {
		if binding.accessSessionID == accessSessionID {
			return true
		}
	}
	return false
}

func (s *Server) removePluginAccessIfUnusedLocked(accessSessionID string) {
	accessSessionID = strings.TrimSpace(accessSessionID)
	access := s.pluginAccess[accessSessionID]
	if access == nil || access.issuing != 0 || len(access.pending) != 0 || s.pluginAccessHasActiveLocked(accessSessionID) {
		return
	}
	access.state = pluginAccessClosed
	delete(s.pluginAccess, accessSessionID)
}

func (s *Server) pluginAccessAllowsRequest(r *http.Request, channelID string) bool {
	if s == nil {
		return false
	}
	requestAccessSessionID, _, ok := s.activeLocalAccessSession(r)
	if !ok {
		return false
	}
	id := strings.TrimSpace(channelID)
	s.directMu.Lock()
	defer s.directMu.Unlock()
	binding, exists := s.activePluginSession[id]
	if !exists || binding.state != pluginSessionBindingReady {
		return false
	}
	access := s.pluginAccess[binding.accessSessionID]
	if access == nil || access.state != pluginAccessActive || (!access.expiresAt.IsZero() && !time.Now().Before(access.expiresAt)) {
		return false
	}
	return requestAccessSessionID == "" || requestAccessSessionID == binding.accessSessionID
}

func (s *Server) closePluginAccessSession(accessSessionID string) {
	if s == nil || strings.TrimSpace(accessSessionID) == "" {
		return
	}
	s.closeNativeRuntimeAccess(accessSessionID)
	s.closeNativeCodeAccess(accessSessionID)
	accessSessionID = strings.TrimSpace(accessSessionID)
	if accessSessionID == "" {
		return
	}
	s.directMu.Lock()
	access := s.pluginAccess[accessSessionID]
	if access == nil || access.state == pluginAccessClosed {
		s.directMu.Unlock()
		return
	}
	access.state = pluginAccessClosing
	pending := make([]string, 0, len(access.pending))
	for channelID := range access.pending {
		pending = append(pending, channelID)
	}
	sessions := make([]flowersec.Session, 0)
	channels := append([]string(nil), pending...)
	for channelID, binding := range s.activePluginSession {
		if binding.accessSessionID != accessSessionID {
			continue
		}
		if binding.session != nil {
			sessions = append(sessions, binding.session)
		}
		channels = append(channels, channelID)
		s.closeActivePluginSessionBindingLocked(channelID)
	}
	s.directMu.Unlock()
	if s.a != nil {
		if s.authStore != nil {
			_ = s.authStore.revokeAccessSession(accessSessionID)
		}
		s.a.EndPluginAccessSession(accessSessionID)
	}
	s.clearAuthorizationCache(channels)

	s.pendingMu.Lock()
	for _, channelID := range pending {
		if current, ok := s.pending[channelID]; ok && current.accessSessionID == accessSessionID {
			delete(s.pending, channelID)
			current.activation.Settle(false)
			if current.settled != nil {
				close(current.settled)
			}
		}
	}
	s.pendingMu.Unlock()

	s.directMu.Lock()
	if current := s.pluginAccess[accessSessionID]; current != nil {
		for _, channelID := range pending {
			delete(current.pending, channelID)
		}
		s.removePluginAccessIfUnusedLocked(accessSessionID)
	}
	s.directMu.Unlock()
	for _, current := range sessions {
		_ = current.Close()
	}
}

func firstNonEmptyString(values []string) string {
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" {
			return value
		}
	}
	return ""
}

func (s *Server) sweepLoop(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.sweepExpired()
		}
	}
}

func (s *Server) sweepExpired() {
	s.sweepExpiredAt(time.Now())
}

func (s *Server) sweepExpiredAt(now time.Time) {
	if s == nil {
		return
	}
	if s.authStore != nil {
		if err := s.authStore.maintain(now); err != nil && s.log != nil {
			s.log.Error("maintain Local UI authorization store", "error", err)
		}
	}
	nowUnix := now.Unix()

	expiredChannels := make([]string, 0)
	s.pendingMu.Lock()
	for k, v := range s.pending {
		if v.initExpireAtUnixS > 0 && nowUnix > v.initExpireAtUnixS {
			delete(s.pending, k)
			v.activation.Settle(false)
			if v.settled != nil {
				close(v.settled)
			}
			s.removePendingAccessBinding(v.accessSessionID, k)
			expiredChannels = append(expiredChannels, k)
		}
	}
	s.pendingMu.Unlock()
	for _, channelID := range expiredChannels {
		s.releaseAcceptedSessionAuthorization(channelID)
	}

	if s.accessGate != nil {
		for _, expired := range s.accessGate.TakeExpiredLocalSessions(now) {
			s.closePluginAccessSession(expired.AccessSessionID)
		}
	}
}
