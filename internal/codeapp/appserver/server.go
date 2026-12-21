package appserver

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"database/sql"
	"encoding/base32"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	stdfs "io/fs"
	"log/slog"
	"mime"
	"net"
	"net/http"
	"net/http/httputil"
	"net/netip"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/auditlog"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/chatgpt"
	"github.com/floegence/redeven/internal/codeapp/codeserver"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/containerresource"
	"github.com/floegence/redeven/internal/diagnostics"
	"github.com/floegence/redeven/internal/directoryfavorites"
	"github.com/floegence/redeven/internal/documents"
	"github.com/floegence/redeven/internal/filesystemscope"
	runtimefs "github.com/floegence/redeven/internal/fs"
	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/hostapps"
	"github.com/floegence/redeven/internal/managedwebservice"
	"github.com/floegence/redeven/internal/pathutil"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/pluginmarket"
	"github.com/floegence/redeven/internal/portforward"
	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
	"github.com/floegence/redeven/internal/projectchannels"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/redevpluginintegration"
	"github.com/floegence/redeven/internal/remotedesktop"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionhop"
	"github.com/floegence/redeven/internal/settings"
	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/floegence/redeven/internal/terminal"
	"github.com/floegence/redeven/internal/tessiven"
	"github.com/floegence/redeven/internal/workbenchlayout"
)

// A reading window carries up to 150 canonical IDs, including longer retry
// and tool identities. Single-item/body locators keep their smaller 8 KiB cap.
const flowerHistoryRequestMaxBytes = 64 << 10

type Options struct {
	ThemeCommandRuntime  func(string) (string, string, error)
	ChatGPT              *chatgpt.Client
	Logger               *slog.Logger
	ListenAddr           string
	DistFS               stdfs.FS
	Backend              Backend
	PortForward          PortForwardBackend
	ManagedWebServices   managedwebservice.Backend
	HostApplications     hostapps.Backend
	RemoteDesktop        *remotedesktop.Manager
	ContainerResources   *containerresource.Service
	AIServiceProvider    AIServiceProvider
	BrowserRuntime       *ai.ComputerUseRuntime
	Documents            *documents.Store
	DirectoryFavorites   *directoryfavorites.Store
	Projects             *projects.Store
	ProjectChannelsFile  string
	WorkbenchLayout      *workbenchlayout.Service
	Automation           *automation.Store
	AutomationSchedules  *automation.Schedules
	PluginCreation       *plugincreation.Service
	Tessiven             *tessiven.Service
	TessivenResources    *tessiven.ResourceBackend
	Terminal             *terminal.Manager
	Audit                *auditlog.Store
	Diagnostics          *diagnostics.Store
	ResolveSessionMeta   func(channelID string) (*session.Meta, bool)
	AcquirePluginSession func(channelID string) (*session.Meta, func(), bool)
	EndPluginSession     func(channelID string)
	// ConfigPath is the absolute path to the runtime config file.
	// It is used to read and persist settings updates initiated from the Env App UI.
	ConfigPath string
	StateRoot  string
	// SecretsStore holds user-managed secrets (such as AI provider API keys).
	// If nil, the app server will derive a default secrets path from ConfigPath.
	SecretsStore *settings.SecretsStore
	// PluginPlatform is the released ReDevPlugin HTTP handler mounted behind Redeven routes.
	PluginPlatform        http.Handler
	PluginWebSurface      http.Handler
	AppMarketSnapshot     func(context.Context) (pluginmarket.Snapshot, error)
	PluginMarketRefresh   func(context.Context) (pluginmarket.Snapshot, error)
	PluginMarketSubscribe func(context.Context, int64) ([]pluginmarket.RefreshEvent, <-chan pluginmarket.RefreshEvent, error)
	AppMarketDetail       func(context.Context, string) (pluginmarket.AppDetail, int64, error)
	AppMarketIcon         func(context.Context, string, string) (pluginmarket.IconAsset, error)
	// AgentHomeDir is the canonical absolute path to the default home directory.
	AgentHomeDir                  string
	FilesystemScope               *filesystemscope.Registry
	FilesystemMutationCoordinator gitruntime.FilesystemMutationCoordinator
}

type Backend interface {
	ListSpaces(ctx context.Context) ([]SpaceStatus, error)
	CreateSpace(ctx context.Context, req CreateSpaceRequest) (*SpaceStatus, error)
	UpdateSpace(ctx context.Context, codeSpaceID string, req UpdateSpaceRequest) (*SpaceStatus, error)
	DeleteSpace(ctx context.Context, codeSpaceID string) error
	StartSpace(ctx context.Context, codeSpaceID string) (*SpaceStatus, error)
	StopSpace(ctx context.Context, codeSpaceID string) error
	ResolveCodeServerPort(ctx context.Context, codeSpaceID string) (int, error)
	BindRunningCodeSpace(ctx context.Context, codeSpaceID string) (NativeCodeSpaceBinding, error)
	CodeRuntimeStatus(ctx context.Context) (CodeRuntimeStatus, error)
	CreateCodeRuntimeSetupOperation(ctx context.Context, operationID string, installMethod codeserver.BrowserEditorInstallMethod, manifest *CodeRuntimeArtifactManifest) (CodeRuntimeSetupOperation, error)
	AppendCodeRuntimeSetupChunk(ctx context.Context, operationID string, chunkIndex int64, body io.Reader) (CodeRuntimeSetupChunkResult, error)
	CompleteCodeRuntimeSetupOperation(ctx context.Context, operationID string) (CodeRuntimeStatus, error)
	CancelCodeRuntimeSetupOperation(ctx context.Context, operationID string) (CodeRuntimeStatus, error)
	SelectCodeRuntimeVersion(ctx context.Context, version string) (CodeRuntimeStatus, error)
	RemoveCodeRuntimeVersion(ctx context.Context, version string) (CodeRuntimeStatus, error)
	CancelCodeRuntimeOperation(ctx context.Context) (CodeRuntimeStatus, error)
}

type PortForwardBackend interface {
	ListForwards(ctx context.Context) ([]pfregistry.Forward, error)
	GetForward(ctx context.Context, forwardID string) (*pfregistry.Forward, error)
	OpenForwardSession(ctx context.Context, req portforward.OpenForwardSessionRequest) (*portforward.ForwardSession, error)
	SaveForwardSession(ctx context.Context, forwardID string, req portforward.SaveForwardSessionRequest) (*pfregistry.Forward, error)
	CreateForward(ctx context.Context, req portforward.CreateForwardRequest) (*pfregistry.Forward, error)
	UpdateForward(ctx context.Context, forwardID string, req portforward.UpdateForwardRequest) (*pfregistry.Forward, error)
	DeleteForward(ctx context.Context, forwardID string) error
	TouchLastOpened(ctx context.Context, forwardID string) (*pfregistry.Forward, error)
}

type workbenchTerminalSessionManager interface {
	CreateGroupTerminal(groupID string, name string, workingDir string, useGroupLauncher bool) (*terminal.SessionInfo, error)
	DeleteSession(sessionID string) error
	DeleteSessionForWidget(sessionID string, widgetID string) error
	AddSessionLifecycleHook(hook terminal.SessionLifecycleHook) func()
}

type containerExecTerminalSessionManager interface {
	CreateContainerExecSession(req terminal.ContainerExecSessionRequest) (*terminal.SessionInfo, error)
	DeleteContainerExecSession(sessionID string, ownerUserID string) error
}

const (
	portForwardProxyErrorHeader         = "X-Redeven-Proxy-Error"
	portForwardProxyReservedPath        = "port-forward-reserved-path"
	portForwardProxyUpstreamUnavailable = "port-forward-upstream-unavailable"
)

type SpaceStatus struct {
	CodeSpaceID        string `json:"code_space_id"`
	Name               string `json:"name"`
	Description        string `json:"description"`
	WorkspacePath      string `json:"workspace_path"`
	CodePort           int    `json:"code_port"`
	CreatedAtUnixMs    int64  `json:"created_at_unix_ms"`
	UpdatedAtUnixMs    int64  `json:"updated_at_unix_ms"`
	LastOpenedAtUnixMs int64  `json:"last_opened_at_unix_ms"`

	Running bool `json:"running"`
	PID     int  `json:"pid"`
}

type CreateSpaceRequest struct {
	Path        string `json:"path"`
	Name        string `json:"name"`
	Description string `json:"description"`
}

type UpdateSpaceRequest struct {
	Name        *string `json:"name,omitempty"`
	Description *string `json:"description,omitempty"`
}

type CodeRuntimeStatus = codeserver.RuntimeStatus
type CodeRuntimeArtifactManifest = codeserver.WorkspaceEngineArtifactManifest
type CodeRuntimeSetupOperation = codeserver.WorkspaceEngineSetupOperation
type CodeRuntimeSetupChunkResult = codeserver.WorkspaceEngineSetupChunkResult

type CodeRuntimeVersionRequest struct {
	Version string `json:"version"`
}

type CodeRuntimeSetupOperationRequest struct {
	OperationID   string                                `json:"operation_id"`
	InstallMethod codeserver.BrowserEditorInstallMethod `json:"install_method"`
	Manifest      *CodeRuntimeArtifactManifest          `json:"manifest,omitempty"`
}

const codeRuntimeOperationConflictErrorCode = "CODE_RUNTIME_OPERATION_CONFLICT"

func codeRuntimeSetupOperationIDFromPath(rawPath string, suffix string) string {
	const prefix = "/_redeven_proxy/api/code-runtime/setup-operations/"
	if !strings.HasPrefix(rawPath, prefix) {
		return ""
	}
	rest := strings.TrimPrefix(rawPath, prefix)
	if suffix != "" {
		index := strings.Index(rest, suffix)
		if index < 0 {
			return ""
		}
		rest = rest[:index]
	}
	rest = strings.Trim(rest, "/")
	if strings.Contains(rest, "/") {
		return ""
	}
	value, err := url.PathUnescape(rest)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(value)
}

func codeRuntimeSetupChunkIndexFromPath(rawPath string) (int64, bool) {
	const marker = "/chunks/"
	index := strings.Index(rawPath, marker)
	if index < 0 {
		return 0, false
	}
	rest := strings.Trim(strings.TrimPrefix(rawPath[index:], marker), "/")
	if rest == "" || strings.Contains(rest, "/") {
		return 0, false
	}
	value, err := strconv.ParseInt(rest, 10, 64)
	if err != nil || value < 0 {
		return 0, false
	}
	return value, true
}

type Server struct {
	roleHomeMu             sync.Mutex
	modelWriteMu           sync.Mutex
	automation             *automation.Store
	automationSchedules    *automation.Schedules
	hostAccessMu           sync.RWMutex
	profileLinks           preferenceLinkService
	log                    *slog.Logger
	lifecycleMu            sync.Mutex
	storageMu              sync.Mutex
	personalUIMu           sync.Mutex
	themeCommandRuntime    func(string) (string, string, error)
	storageInspector       *storagecontract.Inspector
	deviceStorageInspector *storagecontract.Inspector
	stateRoot              string

	backend            Backend
	pf                 PortForwardBackend
	managed            managedwebservice.Backend
	hostApps           hostapps.Backend
	remoteDesktop      *remotedesktop.Manager
	containers         *containerresource.Service
	aiProvider         AIServiceProvider
	browserRuntime     *ai.ComputerUseRuntime
	documents          *documents.Store
	directoryFavorites *directoryfavorites.Store
	projects           *projects.Store
	projectChannels    *projectchannels.Gateway
	layouts            *workbenchlayout.Service
	pluginCreation     *plugincreation.Service
	tessiven           *tessiven.Service
	tessivenResources  *tessiven.ResourceBackend
	term               workbenchTerminalSessionManager
	audit              *auditlog.Store
	diag               *diagnostics.Store

	resolveSessionMeta   func(channelID string) (*session.Meta, bool)
	acquirePluginSession func(channelID string) (*session.Meta, func(), bool)
	endPluginSession     func(channelID string)

	configPath            string
	stateDir              string
	sourceIconsOnce       sync.Once
	sourceIcons           *flowerIconCache
	localPermissionPolicy *config.PermissionPolicy
	localPermissionCap    *config.PermissionSet
	configUpdateMu        sync.RWMutex // Orders settings commits and live AI option publication.
	secrets               *settings.SecretsStore
	chatGPT               *chatgpt.Client
	pluginPlatform        http.Handler
	pluginWebSurface      http.Handler
	pluginMarketSnapshot  func(context.Context) (pluginmarket.Snapshot, error)
	pluginMarketRefresh   func(context.Context) (pluginmarket.Snapshot, error)
	pluginMarketSubscribe func(context.Context, int64) ([]pluginmarket.RefreshEvent, <-chan pluginmarket.RefreshEvent, error)
	pluginMarketDetail    func(context.Context, string) (pluginmarket.AppDetail, int64, error)
	pluginMarketIcon      func(context.Context, string, string) (pluginmarket.IconAsset, error)
	pluginConnMu          sync.Mutex
	pluginConns           map[*pluginAdmissionConn]struct{}

	agentHomeDir string
	scope        *filesystemscope.Registry

	distFS stdfs.FS
	fs     *runtimefs.Service

	ln   net.Listener
	srv  *http.Server
	addr string
}

var (
	envAppShellRootPattern          = regexp.MustCompile(`(?i)<div\b[^>]*\bid\s*=\s*["']root["'][^>]*>`)
	envAppShellAssetRefPattern      = regexp.MustCompile(`(?i)\b(?:src|href)\s*=\s*["']/_redeven_proxy/env/assets/([^"']+)["']`)
	envAppImmutableAssetPathPattern = regexp.MustCompile(`^env/assets/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|mjs|css|wasm|woff2?|ttf|otf)$`)
	pluginmarketPluginIDPattern     = regexp.MustCompile(`^[a-z][a-z0-9._-]{0,127}$`)
	pluginmarketIconDigestPattern   = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

const envAppImmutableAssetCacheControl = "private, max-age=31536000, immutable"

type localUIRouteKind int

const (
	localUIRouteNone localUIRouteKind = iota
	localUIRouteEnv
	localUIRouteCodeSpace
	localUIRoutePortForward
)

type localUIRoute struct {
	entry                  *session.LocalEntryLease
	loginID                string
	privateWindowTransport bool
	kind                   localUIRouteKind
	codeSpaceID            string
	forwardID              string
	proxyBasePath          string
	pluginChannelID        string
}

type localUIRouteContextKey struct{}

// LocalUIPortForwardBrowserSessionCookieName is reserved for Runtime-managed
// browser authorization and must never cross the Web Service proxy boundary.
const LocalUIPortForwardBrowserSessionCookieName = "__redeven_web_service_browser_session_v1"

func WithLocalUIEnvRoute(r *http.Request) *http.Request {
	return withLocalUIRoute(r, localUIRoute{kind: localUIRouteEnv})
}

func WithLiveLocalUIEnvRoute(r *http.Request, loginID string, current func() bool) *http.Request {
	return withLocalUIRoute(r, localUIRoute{kind: localUIRouteEnv, loginID: loginID, entry: &session.LocalEntryLease{Current: current}})
}

func WithLocalUIPluginRoute(r *http.Request, channelID string) *http.Request {
	return withLocalUIRoute(r, localUIRoute{
		kind:            localUIRouteEnv,
		pluginChannelID: strings.TrimSpace(channelID),
	})
}

func WithLocalUICodeSpaceRoute(r *http.Request, codeSpaceID string) *http.Request {
	return withLocalUIRoute(r, localUIRoute{
		kind:        localUIRouteCodeSpace,
		codeSpaceID: strings.TrimSpace(codeSpaceID),
	})
}

func WithLocalUIPortForwardRoute(r *http.Request, forwardID string) *http.Request {
	id := strings.TrimSpace(forwardID)
	return withLocalUIRoute(r, localUIRoute{
		kind:          localUIRoutePortForward,
		forwardID:     id,
		proxyBasePath: "/pf/" + id,
	})
}

func WithLocalUIPortForwardOrigin(r *http.Request, forwardID string) *http.Request {
	return withLocalUIRoute(r, localUIRoute{
		kind:      localUIRoutePortForward,
		forwardID: strings.TrimSpace(forwardID),
	})
}

// StripLocalUIPortForwardBrowserSessionCookie removes every Runtime browser
// authorization cookie before a request is forwarded to a user service.
func StripLocalUIPortForwardBrowserSessionCookie(r *http.Request) {
	if r == nil {
		return
	}
	values := r.Header.Values("Cookie")
	r.Header.Del("Cookie")
	for _, value := range values {
		parts := strings.Split(value, ";")
		kept := make([]string, 0, len(parts))
		for _, part := range parts {
			trimmed := strings.TrimSpace(part)
			name, _, found := strings.Cut(trimmed, "=")
			if found && strings.TrimSpace(name) == LocalUIPortForwardBrowserSessionCookieName {
				continue
			}
			if trimmed != "" {
				kept = append(kept, trimmed)
			}
		}
		if len(kept) > 0 {
			r.Header.Add("Cookie", strings.Join(kept, "; "))
		}
	}
}

func withLocalUIRoute(r *http.Request, route localUIRoute) *http.Request {
	if r == nil {
		return nil
	}
	return r.WithContext(context.WithValue(r.Context(), localUIRouteContextKey{}, route))
}

func localUIRouteFromRequest(r *http.Request) (localUIRoute, bool) {
	if r == nil {
		return localUIRoute{}, false
	}
	route, ok := r.Context().Value(localUIRouteContextKey{}).(localUIRoute)
	if !ok || route.kind == localUIRouteNone {
		return localUIRoute{}, false
	}
	return route, true
}

func New(opts Options) (*Server, error) {
	if opts.Backend == nil {
		return nil, errors.New("missing Backend")
	}
	if opts.DistFS == nil {
		return nil, errors.New("missing DistFS")
	}
	if strings.TrimSpace(opts.ConfigPath) == "" {
		return nil, errors.New("missing ConfigPath")
	}
	if opts.ResolveSessionMeta == nil {
		return nil, errors.New("missing ResolveSessionMeta")
	}
	channels, err := projectchannels.Load(opts.ProjectChannelsFile, opts.Projects)
	if err != nil {
		return nil, err
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	}
	addr := strings.TrimSpace(opts.ListenAddr)
	if addr == "" {
		addr = "127.0.0.1:0"
	}

	chatGPTClient := opts.ChatGPT
	secrets := opts.SecretsStore
	if secrets == nil {
		// Keep user-managed secrets in the same state dir as config.json.
		dir := filepath.Dir(strings.TrimSpace(opts.ConfigPath))
		secrets = settings.NewSecretsStore(filepath.Join(dir, "secrets.json"))
	}
	if chatGPTClient == nil && secrets != nil {
		chatGPTClient = chatgpt.New(secrets)
	}

	stateDir := filepath.Dir(strings.TrimSpace(opts.ConfigPath))
	localPermissionPolicy := loadLocalPermissionPolicySnapshot(strings.TrimSpace(opts.ConfigPath))
	scope := opts.FilesystemScope
	if scope == nil {
		var err error
		scope, err = filesystemscope.NewDefaultRegistry(opts.AgentHomeDir)
		if err != nil {
			return nil, err
		}
	}
	g := &Server{
		log:                   logger,
		agentHomeDir:          scope.HomePathAbs(),
		scope:                 scope,
		fs:                    runtimefs.NewServiceWithCoordinator(scope, opts.FilesystemMutationCoordinator),
		backend:               opts.Backend,
		pf:                    opts.PortForward,
		managed:               opts.ManagedWebServices,
		hostApps:              opts.HostApplications,
		remoteDesktop:         opts.RemoteDesktop,
		containers:            opts.ContainerResources,
		aiProvider:            opts.AIServiceProvider,
		browserRuntime:        opts.BrowserRuntime,
		documents:             opts.Documents,
		directoryFavorites:    opts.DirectoryFavorites,
		projects:              opts.Projects,
		projectChannels:       channels,
		layouts:               opts.WorkbenchLayout,
		automation:            opts.Automation,
		automationSchedules:   opts.AutomationSchedules,
		pluginCreation:        opts.PluginCreation,
		tessiven:              opts.Tessiven,
		tessivenResources:     opts.TessivenResources,
		term:                  opts.Terminal,
		audit:                 opts.Audit,
		diag:                  opts.Diagnostics,
		resolveSessionMeta:    opts.ResolveSessionMeta,
		acquirePluginSession:  opts.AcquirePluginSession,
		endPluginSession:      opts.EndPluginSession,
		configPath:            strings.TrimSpace(opts.ConfigPath),
		stateDir:              stateDir,
		themeCommandRuntime:   opts.ThemeCommandRuntime,
		stateRoot:             opts.StateRoot,
		localPermissionPolicy: localPermissionPolicy,
		secrets:               secrets,
		chatGPT:               chatGPTClient,
		pluginPlatform:        opts.PluginPlatform,
		pluginWebSurface:      opts.PluginWebSurface,
		pluginMarketSnapshot:  opts.AppMarketSnapshot,
		pluginMarketRefresh:   opts.PluginMarketRefresh,
		pluginMarketSubscribe: opts.PluginMarketSubscribe,
		pluginMarketDetail:    opts.AppMarketDetail,
		pluginMarketIcon:      opts.AppMarketIcon,
		pluginConns:           make(map[*pluginAdmissionConn]struct{}),
		distFS:                opts.DistFS,
		addr:                  addr,
	}
	if g.remoteDesktop != nil {
		g.remoteDesktop.SetDisplayPreference(func(id string) {
			_, err := g.updateConfigLocked(func(cfg *config.Config) error {
				if cfg.HostAccess != nil && cfg.HostAccess.Desktop == "unconfigured" {
					return nil
				}
				if cfg.RemoteDesktop == nil {
					cfg.RemoteDesktop = &config.RemoteDesktopConfig{}
				}
				cfg.RemoteDesktop.LastDisplayID = id
				return nil
			})
			if err != nil {
				g.log.Warn("save desktop display preference", "error", err)
			}
		})
		g.remoteDesktop.SetAudit(func(owner, id, event, reason string) {
			g.appendAudit(&session.Meta{UserPublicID: owner}, "remote_desktop_"+event, reason, map[string]any{"session_id": id}, nil)
		})
	}
	if strings.TrimSpace(g.configPath) != "" {
		cfg, err := g.loadConfigLocked()
		if err != nil {
			return nil, err
		}
		if cfg.HostAccess != nil {
			if err := g.applyHostAccess(context.Background(), false, cfg.HostAccess.Applications); err != nil {
				return nil, err
			}
			if err := g.applyHostAccess(context.Background(), true, cfg.HostAccess.Desktop); err != nil {
				return nil, err
			}
		}
	}
	return g, nil
}

func (g *Server) CodeRuntimeStatus(ctx context.Context) (CodeRuntimeStatus, error) {
	if g == nil || g.backend == nil {
		return CodeRuntimeStatus{}, errors.New("app server not ready")
	}
	return g.backend.CodeRuntimeStatus(ctx)
}

func (g *Server) Start(ctx context.Context) error {
	if g == nil {
		return nil
	}
	if ctx == nil {
		ctx = context.Background()
	}
	g.lifecycleMu.Lock()
	defer g.lifecycleMu.Unlock()
	if g.ln != nil {
		return nil
	}

	ln, err := net.Listen("tcp", g.addr)
	if err != nil {
		return err
	}
	if g.projectChannels != nil && g.aiProvider != nil {
		g.projectChannels.ModelReady = func() bool {
			state := g.aiReadinessSnapshot().State
			return state == AIReadinessReady || state == AIReadinessDegraded
		}
		g.projectChannels.AnswerModel = g.projectAnswerModel
		g.projectChannels.Develop = g.projectDevelopment
	}
	if err := g.projectChannels.Start(); err != nil {
		_ = ln.Close()
		return err
	}
	g.ln = ln
	g.storageMu.Lock()
	if g.storageInspector != nil {
		g.storageInspector.Close()
	}
	if g.deviceStorageInspector != nil {
		g.deviceStorageInspector.Close()
		g.deviceStorageInspector = nil
	}
	g.storageInspector = nil
	g.storageMu.Unlock()

	srv := &http.Server{
		Handler:           http.HandlerFunc(g.serveHTTP),
		ReadHeaderTimeout: 10 * time.Second,
	}
	g.srv = srv
	done := make(chan struct{})

	go func() {
		select {
		case <-ctx.Done():
			_ = g.closeServer(srv)
		case <-done:
		}
	}()

	go func() {
		defer close(done)
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			g.log.Warn("code app server stopped", "error", err)
		}
	}()

	g.log.Info("code app server listening", "addr", g.ln.Addr().String())
	return nil
}

func (g *Server) Close() error {
	return g.closeServer(nil)
}

// A retired context must never shut down a replacement listener.
func (g *Server) closeServer(expected *http.Server) error {
	if g == nil {
		return nil
	}
	g.lifecycleMu.Lock()
	defer g.lifecycleMu.Unlock()
	if expected != nil && g.srv != expected {
		return nil
	}
	g.projectChannels.Close()
	g.closePluginConnections()
	if g.srv != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = g.srv.Shutdown(ctx)
	}
	if g.ln != nil {
		_ = g.ln.Close()
	}
	g.storageMu.Lock()
	if g.storageInspector != nil {
		g.storageInspector.Close()
	}
	if g.deviceStorageInspector != nil {
		g.deviceStorageInspector.Close()
		g.deviceStorageInspector = nil
	}
	g.storageMu.Unlock()
	g.ln = nil
	g.srv = nil
	return nil
}

func (g *Server) URL() string {
	if g == nil {
		return ""
	}
	g.lifecycleMu.Lock()
	defer g.lifecycleMu.Unlock()
	if g.ln == nil {
		return ""
	}
	return "http://" + g.ln.Addr().String()
}

func loadLocalPermissionPolicySnapshot(configPath string) *config.PermissionPolicy {
	cfg, err := config.Load(strings.TrimSpace(configPath))
	if err != nil || cfg == nil || cfg.PermissionPolicy == nil {
		policy, presetErr := config.ParsePermissionPolicyPreset("execute_read")
		if presetErr != nil {
			return nil
		}
		return policy
	}
	return cfg.PermissionPolicy
}

func (g *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	g.serveHTTP(w, r)
}

func (g *Server) PluginPlatformEnabled() bool {
	return g != nil && g.pluginPlatform != nil
}

// EnvAppShellReadinessError validates that the embedded Env App shell can be
// opened by Desktop before the runtime advertises open-readiness.
func (g *Server) EnvAppShellReadinessError() error {
	if g == nil {
		return errors.New("app server not ready")
	}
	return validateEnvAppShellFS(g.distFS)
}

// EnvAppShellReady reports whether the embedded Env App shell is complete.
func (g *Server) EnvAppShellReady() bool {
	return g.EnvAppShellReadinessError() == nil
}

func (g *Server) serveHTTP(w http.ResponseWriter, r *http.Request) {
	if g == nil || r == nil {
		http.Error(w, "app server not ready", http.StatusServiceUnavailable)
		return
	}
	p := r.URL.Path

	localRoute, localUI := localUIRouteFromRequest(r)
	originRole := originRoleFromRequest(r)
	if !localUI && originRole == originRoleUnknown && g.resolveSessionMeta != nil {
		// Only the trusted internal hop may bind a local Env session. Public Local
		// UI routes strip this header before forwarding browser requests.
		channelID := strings.TrimSpace(r.Header.Get(sessionhop.HeaderChannelID))
		if channelID != "" {
			meta, ok := g.resolveSessionMeta(channelID)
			if ok && meta != nil && meta.EndpointID == localEnvPublicID {
				if meta.CodeSpaceID == "env-ui" && meta.FloeApp == localFloeAppAgent {
					originRole = originRoleEnv
				}
				if meta.FloeApp == localFloeAppPortForward && meta.CodeSpaceID != "" {
					originRole = originRolePortForward
					r = withWindowSessionRoute(r, meta.CodeSpaceID)
				}
			}
		}
	}
	if localUI {
		switch localRoute.kind {
		case localUIRouteEnv:
			originRole = originRoleEnv
		case localUIRouteCodeSpace:
			originRole = originRoleCodeSpace
		case localUIRoutePortForward:
			originRole = originRolePortForward
		default:
			originRole = originRoleUnknown
		}
	}

	// Dynamic documents and control remain uncached. The authorized public
	// Host Applications resource route explicitly selects immutable caching.
	w.Header().Set("Cache-Control", "no-store")

	if isPluginPlatformAPIPath(r) {
		if originRole != originRoleEnv {
			writeReservedProxyPathNotFound(w, originRole)
			return
		}
		if g.PluginPlatformEnabled() {
			g.servePluginPlatform(w, r)
			return
		}
		writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
		return
	}

	if strings.HasPrefix(p, hostapps.ClientAssetsPath) {
		g.serveHostApplicationAssets(w, r, originRole)
		return
	}
	if strings.HasPrefix(p, "/_redeven_proxy/api/") {
		// Hardening: only allow management APIs from the Env App trusted launcher origin
		// (env-<env_id>.<region>.<base-sandbox-domain>).
		// Do not expose them to codespace origins (code-server is untrusted).
		if originRole != originRoleEnv {
			writeReservedProxyPathNotFound(w, originRole)
			return
		}
		g.handleAPIWithDiagnostics(w, r, localUI)
		return
	}
	if strings.HasPrefix(p, "/_redeven_proxy/") {
		// Hardening: keep UI surfaces separated by origin.
		// - env-<env_id>.<region>.<base-sandbox-domain> serves Env App UI only
		// - cs-<id> and pf-<id> origins serve inject.js only (no Env App UI)
		switch {
		case strings.HasPrefix(p, "/_redeven_proxy/env"):
			if originRole != originRoleEnv {
				writeReservedProxyPathNotFound(w, originRole)
				return
			}
		case p == windowTransportScript:
			if originRole != originRolePortForward && !localUI {
				http.NotFound(w, r)
				return
			}
		case p == "/_redeven_proxy/inject.js":
			// inject.js installs the current Flowersec app bridge in untrusted
			// codespace and port-forward pages. Plugin and Env origins must not
			// receive application bridge helpers.
			if originRole != originRoleCodeSpace && originRole != originRolePortForward {
				http.Error(w, "not found", http.StatusNotFound)
				return
			}
		default:
			// Unknown dist path: do not serve anything else by default.
			writeReservedProxyPathNotFound(w, originRole)
			return
		}
		switch {
		case strings.HasPrefix(p, "/_redeven_proxy/env"):
			g.serveEnvAppDist(w, r)
		case p == windowTransportScript:
			g.serveDistFile(w, r, "window-transport.js")
		case p == "/_redeven_proxy/inject.js":
			g.serveDistFile(w, r, "inject.js")
		default:
			writeReservedProxyPathNotFound(w, originRole)
		}
		return
	}

	// UX: ensure code-server always opens the codespace's bound workspace directory.
	//
	// code-server decides the initial workspace based on ?folder/?workspace (first),
	// last-opened state, or CLI args. It does not know about the agent registry.
	// Redirecting here makes the "codespace workspace_path is strongly bound" rule
	// deterministic for all entry paths (open/refresh/bookmark).
	switch originRole {
	case originRoleCodeSpace:
		if localUI {
			if _, ok := g.requirePermission(w, r, requiredPermissionFull); !ok {
				return
			}
		}
		if g.maybeRedirectCodespaceRootToWorkspace(w, r) {
			return
		}
		g.handleCodeServerProxy(w, r)
		return
	case originRolePortForward:
		if localUI {
			if _, ok := g.requirePermission(w, r, requiredPermissionExecute); !ok {
				return
			}
		}
		g.handlePortForwardProxy(w, r)
		return
	default:
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
}

// Preserve route isolation while explaining a Runtime-owned rejection to the viewer.
// Application responses cannot mint this marker (see handlePortForwardProxy).
func writeReservedProxyPathNotFound(w http.ResponseWriter, role originRole) {
	if role == originRolePortForward {
		w.Header().Set(portForwardProxyErrorHeader, portForwardProxyReservedPath)
	}
	http.Error(w, "not found", http.StatusNotFound)
}

func (g *Server) servePluginPlatform(w http.ResponseWriter, r *http.Request) {
	if g == nil || g.pluginPlatform == nil || r == nil || r.URL == nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	next := r.Clone(r.Context())
	next.Header = r.Header.Clone()
	trustedOrigin, err := pluginPlatformTrustedOrigin(r)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	next, err = redevpluginintegration.WithTrustedOrigin(next, trustedOrigin)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	channelID, ok := g.pluginManagementChannelID(r)
	if !ok || g.acquirePluginSession == nil {
		next.Header.Del(sessionhop.HeaderChannelID)
		http.Error(w, "plugin session unavailable", http.StatusForbidden)
		return
	}
	_, release, ok := g.acquirePluginSession(channelID)
	if !ok || release == nil {
		next.Header.Del(sessionhop.HeaderChannelID)
		http.Error(w, "plugin session unavailable", http.StatusForbidden)
		return
	}
	next.Header.Set(sessionhop.HeaderChannelID, channelID)
	next = redevpluginintegration.WithRouteRole(next, redevpluginintegration.RouteRoleEnvTrusted)
	admissionWriter := &pluginAdmissionResponseWriter{
		ResponseWriter: w,
		server:         g,
		release:        release,
		channel:        channelID,
	}
	defer admissionWriter.releaseAfterServe()
	g.pluginPlatform.ServeHTTP(admissionWriter, next)
	admissionWriter.releaseAfterServe()
	if isPluginSessionEndRequest(r) && admissionWriter.committedSuccess() && g.endPluginSession != nil {
		g.endPluginSession(channelID)
	}
}

func isPluginSessionEndRequest(r *http.Request) bool {
	return r != nil && r.URL != nil && r.Method == http.MethodPost &&
		path.Clean(r.URL.Path) == "/_redevplugin/api/plugins/session/revoke-scope"
}

type pluginAdmissionResponseWriter struct {
	http.ResponseWriter
	server  *Server
	release func()
	channel string

	mu       sync.Mutex
	hijacked bool
	released bool
	status   int
}

func (w *pluginAdmissionResponseWriter) WriteHeader(status int) {
	w.mu.Lock()
	if w.status == 0 {
		w.status = status
	}
	w.mu.Unlock()
	w.ResponseWriter.WriteHeader(status)
}

func (w *pluginAdmissionResponseWriter) Write(body []byte) (int, error) {
	w.mu.Lock()
	if w.status == 0 {
		w.status = http.StatusOK
	}
	w.mu.Unlock()
	return w.ResponseWriter.Write(body)
}

func (w *pluginAdmissionResponseWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

func (w *pluginAdmissionResponseWriter) Flush() {
	if flusher, ok := w.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (w *pluginAdmissionResponseWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	hijacker, ok := w.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, errors.New("response writer does not support hijacking")
	}
	conn, rw, err := hijacker.Hijack()
	if err != nil {
		return nil, nil, err
	}
	w.mu.Lock()
	if w.released {
		w.mu.Unlock()
		_ = conn.Close()
		return nil, nil, errors.New("plugin admission already released")
	}
	w.hijacked = true
	tracked := &pluginAdmissionConn{Conn: conn, owner: w.server, release: w.release, channel: w.channel}
	w.mu.Unlock()
	if w.server != nil {
		w.server.trackPluginConnection(tracked)
		if w.server.acquirePluginSession == nil {
			_ = tracked.Close()
			return nil, nil, errors.New("plugin session admission is unavailable")
		}
		_, probeRelease, active := w.server.acquirePluginSession(w.channel)
		if !active || probeRelease == nil {
			_ = tracked.Close()
			return nil, nil, errors.New("plugin session retired during hijack")
		}
		probeRelease()
	}
	return tracked, rw, nil
}

func (w *pluginAdmissionResponseWriter) releaseAfterServe() {
	w.mu.Lock()
	if w.hijacked || w.released {
		w.mu.Unlock()
		return
	}
	w.released = true
	release := w.release
	w.mu.Unlock()
	if release != nil {
		release()
	}
}

func (w *pluginAdmissionResponseWriter) committedSuccess() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	status := w.status
	if status == 0 {
		status = http.StatusOK
	}
	return !w.hijacked && status >= 200 && status < 300
}

type pluginAdmissionConn struct {
	net.Conn
	owner   *Server
	release func()
	channel string
	once    sync.Once
}

func (c *pluginAdmissionConn) Close() error {
	if c == nil {
		return nil
	}
	err := c.Conn.Close()
	c.once.Do(func() {
		if c.owner != nil {
			c.owner.untrackPluginConnection(c)
		}
		if c.release != nil {
			c.release()
		}
	})
	return err
}

func (g *Server) trackPluginConnection(conn *pluginAdmissionConn) {
	if g == nil || conn == nil {
		return
	}
	g.pluginConnMu.Lock()
	g.pluginConns[conn] = struct{}{}
	g.pluginConnMu.Unlock()
}

func (g *Server) untrackPluginConnection(conn *pluginAdmissionConn) {
	if g == nil || conn == nil {
		return
	}
	g.pluginConnMu.Lock()
	delete(g.pluginConns, conn)
	g.pluginConnMu.Unlock()
}

func (g *Server) closePluginConnections() {
	g.closePluginConnectionsForChannel("")
}

func (g *Server) ClosePluginSessionConnections(channelID string) {
	g.closePluginConnectionsForChannel(strings.TrimSpace(channelID))
}

func (g *Server) closePluginConnectionsForChannel(channelID string) {
	if g == nil {
		return
	}
	g.pluginConnMu.Lock()
	connections := make([]*pluginAdmissionConn, 0, len(g.pluginConns))
	for conn := range g.pluginConns {
		if channelID != "" && conn.channel != channelID {
			continue
		}
		connections = append(connections, conn)
	}
	g.pluginConnMu.Unlock()
	for _, conn := range connections {
		_ = conn.Close()
	}
}

func pluginPlatformTrustedOrigin(r *http.Request) (string, error) {
	if r == nil {
		return "", errors.New("request is required")
	}
	host := strings.TrimSpace(r.Host)
	if host == "" || host != r.Host {
		return "", errors.New("request host is invalid")
	}
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	if r.URL != nil && r.URL.Scheme != "" {
		scheme = r.URL.Scheme
	}
	if forwarded := r.Header.Values("X-Forwarded-Proto"); len(forwarded) > 0 {
		if len(forwarded) != 1 || forwarded[0] != strings.TrimSpace(forwarded[0]) {
			return "", errors.New("forwarded protocol is invalid")
		}
		scheme = strings.ToLower(forwarded[0])
	}
	if scheme != "http" && scheme != "https" {
		return "", errors.New("request scheme is invalid")
	}
	return scheme + "://" + host, nil
}

func (g *Server) pluginManagementChannelID(r *http.Request) (string, bool) {
	if route, ok := localUIRouteFromRequest(r); ok {
		if channelID := strings.TrimSpace(route.pluginChannelID); channelID != "" {
			return channelID, true
		}
		meta := g.localSessionMeta(route)
		if meta == nil {
			return "", false
		}
		channelID := strings.TrimSpace(meta.ChannelID)
		return channelID, channelID != ""
	}
	channelID, err := channelIDFromRequest(r)
	if err != nil {
		return "", false
	}
	return channelID, true
}

func (g *Server) serveEnvAppDist(w http.ResponseWriter, r *http.Request) {
	if g == nil || r == nil {
		http.Error(w, "app server not ready", http.StatusServiceUnavailable)
		return
	}
	if !isDistRequestMethod(r.Method) {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	p := strings.TrimSpace(r.URL.Path)
	if p == "/_redeven_proxy/env" {
		target := "/_redeven_proxy/env/"
		if rawQuery := strings.TrimSpace(r.URL.RawQuery); rawQuery != "" {
			target += "?" + rawQuery
		}
		http.Redirect(w, r, target, http.StatusMovedPermanently)
		return
	}
	if p == "/_redeven_proxy/env/" || p == "/_redeven_proxy/env/index.html" {
		g.serveDistFile(w, r, "env/index.html")
		return
	}
	if !strings.HasPrefix(p, "/_redeven_proxy/env/") {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}

	distPath := strings.TrimPrefix(p, "/_redeven_proxy/")
	if isEnvAppCompressedAssetSidecarPath(cleanDistPath(distPath)) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if info, err := stdfs.Stat(g.distFS, distPath); err == nil {
		if info.IsDir() {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		g.serveDistFile(w, r, distPath)
		return
	}
	if shouldServeEnvAppShellForMissingPath(r, distPath) {
		g.serveDistFile(w, r, "env/index.html")
		return
	}
	http.Error(w, "not found", http.StatusNotFound)
}

func shouldServeEnvAppShellForMissingPath(r *http.Request, distPath string) bool {
	if r == nil {
		return false
	}
	if !isDistRequestMethod(r.Method) {
		return false
	}
	cleanPath := cleanDistPath(distPath)
	if cleanPath == "" || cleanPath == "env/assets" || strings.HasPrefix(cleanPath, "env/assets/") ||
		cleanPath == "env/browser" || strings.HasPrefix(cleanPath, "env/browser/") {
		return false
	}
	base := path.Base(cleanPath)
	if strings.Contains(base, ".") {
		return false
	}
	accept := strings.TrimSpace(r.Header.Get("Accept"))
	return accept == "" || strings.Contains(accept, "text/html") || strings.Contains(accept, "*/*")
}

func (g *Server) serveDistFile(w http.ResponseWriter, r *http.Request, distPath string) {
	if g == nil || r == nil {
		http.Error(w, "app server not ready", http.StatusServiceUnavailable)
		return
	}
	if !isDistRequestMethod(r.Method) {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	cleanPath := cleanDistPath(distPath)
	if cleanPath == "" {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if isEnvAppCompressedAssetSidecarPath(cleanPath) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	info, err := stdfs.Stat(g.distFS, cleanPath)
	if err != nil || info.IsDir() {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	data, err := stdfs.ReadFile(g.distFS, cleanPath)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if isImmutableEnvAppAssetRequest(r, cleanPath) {
		w.Header().Set("Cache-Control", envAppImmutableAssetCacheControl)
		w.Header().Set("Vary", "Accept-Encoding")
		if strings.TrimSpace(r.Header.Get("Range")) == "" {
			if g.serveCompressedDistFile(w, r, cleanPath, info.ModTime(), data) {
				return
			}
		}
	}
	http.ServeContent(w, r, path.Base(cleanPath), info.ModTime(), bytes.NewReader(data))
}

func cleanDistPath(raw string) string {
	cleanPath := strings.TrimPrefix(path.Clean("/"+strings.TrimSpace(raw)), "/")
	if cleanPath == "." || cleanPath == "" || !stdfs.ValidPath(cleanPath) {
		return ""
	}
	return cleanPath
}

func isDistRequestMethod(method string) bool {
	return method == http.MethodGet || method == http.MethodHead
}

func isImmutableEnvAppAssetRequest(r *http.Request, cleanPath string) bool {
	if r == nil || r.URL == nil {
		return false
	}
	if strings.TrimSpace(r.URL.RawQuery) != "" {
		return false
	}
	return envAppImmutableAssetPathPattern.MatchString(cleanPath)
}

func isEnvAppCompressedAssetSidecarPath(cleanPath string) bool {
	if !strings.HasPrefix(cleanPath, "env/assets/") {
		return false
	}
	return strings.HasSuffix(cleanPath, ".br") || strings.HasSuffix(cleanPath, ".gz")
}

func (g *Server) serveCompressedDistFile(w http.ResponseWriter, r *http.Request, cleanPath string, modTime time.Time, originalData []byte) bool {
	if g == nil || w == nil || r == nil {
		return false
	}
	for _, variant := range compressedDistVariantsForAcceptEncoding(r.Header.Get("Accept-Encoding")) {
		sidecarPath := cleanPath + variant.suffix
		info, err := stdfs.Stat(g.distFS, sidecarPath)
		if err != nil || info.IsDir() {
			continue
		}
		data, err := stdfs.ReadFile(g.distFS, sidecarPath)
		if err != nil {
			continue
		}
		w.Header().Set("Content-Type", distContentType(cleanPath, originalData))
		w.Header().Set("Content-Encoding", variant.encoding)
		w.Header().Set("Content-Length", strconv.FormatInt(int64(len(data)), 10))
		http.ServeContent(w, r, path.Base(cleanPath), modTime, bytes.NewReader(data))
		return true
	}
	return false
}

type compressedDistVariant struct {
	encoding string
	suffix   string
}

func compressedDistVariantsForAcceptEncoding(acceptEncoding string) []compressedDistVariant {
	if strings.TrimSpace(acceptEncoding) == "" {
		return nil
	}
	var variants []compressedDistVariant
	if acceptEncodingQuality(acceptEncoding, "br") > 0 {
		variants = append(variants, compressedDistVariant{encoding: "br", suffix: ".br"})
	}
	if acceptEncodingQuality(acceptEncoding, "gzip") > 0 {
		variants = append(variants, compressedDistVariant{encoding: "gzip", suffix: ".gz"})
	}
	return variants
}

func acceptEncodingQuality(acceptEncoding string, coding string) float64 {
	coding = strings.ToLower(strings.TrimSpace(coding))
	if coding == "" {
		return 0
	}
	var (
		exactQ   float64
		exactSet bool
		starQ    float64
		starSet  bool
	)
	for _, item := range strings.Split(acceptEncoding, ",") {
		parts := strings.Split(item, ";")
		name := strings.ToLower(strings.TrimSpace(parts[0]))
		if name == "" {
			continue
		}
		q := 1.0
		for _, param := range parts[1:] {
			key, value, ok := strings.Cut(strings.TrimSpace(param), "=")
			if !ok || !strings.EqualFold(strings.TrimSpace(key), "q") {
				continue
			}
			parsed, err := strconv.ParseFloat(strings.TrimSpace(value), 64)
			if err != nil {
				q = 0
				continue
			}
			switch {
			case parsed < 0:
				q = 0
			case parsed > 1:
				q = 1
			default:
				q = parsed
			}
		}
		switch name {
		case coding:
			exactQ = q
			exactSet = true
		case "*":
			starQ = q
			starSet = true
		}
	}
	if exactSet {
		return exactQ
	}
	if starSet {
		return starQ
	}
	return 0
}

func distContentType(cleanPath string, data []byte) string {
	switch strings.ToLower(path.Ext(cleanPath)) {
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".wasm":
		return "application/wasm"
	case ".woff":
		return "font/woff"
	case ".woff2":
		return "font/woff2"
	case ".ttf":
		return "font/ttf"
	case ".otf":
		return "font/otf"
	default:
		if ct := strings.TrimSpace(mime.TypeByExtension(path.Ext(cleanPath))); ct != "" {
			return ct
		}
		return http.DetectContentType(data)
	}
}

func validateEnvAppShellFS(distFS stdfs.FS) error {
	if distFS == nil {
		return errors.New("missing dist filesystem")
	}
	info, err := stdfs.Stat(distFS, "env/index.html")
	if err != nil {
		return fmt.Errorf("missing Env App shell: %w", err)
	}
	if info.IsDir() {
		return errors.New("env App shell points to a directory")
	}
	data, err := stdfs.ReadFile(distFS, "env/index.html")
	if err != nil {
		return fmt.Errorf("read Env App shell: %w", err)
	}
	if !envAppShellRootPattern.Match(data) {
		return errors.New("env App shell is missing its root mount")
	}
	matches := envAppShellAssetRefPattern.FindAllSubmatch(data, -1)
	if len(matches) == 0 {
		return errors.New("env App shell is missing bundled asset references")
	}
	for _, match := range matches {
		if len(match) < 2 {
			continue
		}
		assetPath := cleanDistPath("env/assets/" + string(match[1]))
		if assetPath == "" || !strings.HasPrefix(assetPath, "env/assets/") {
			return fmt.Errorf("env App shell references an invalid asset path: %q", string(match[1]))
		}
		assetInfo, err := stdfs.Stat(distFS, assetPath)
		if err != nil {
			return fmt.Errorf("env App shell references a missing asset %q: %w", assetPath, err)
		}
		if assetInfo.IsDir() {
			return fmt.Errorf("env App shell asset %q points to a directory", assetPath)
		}
	}
	return nil
}

type apiResp struct {
	OK           bool        `json:"ok"`
	Error        string      `json:"error,omitempty"`
	ErrorCode    string      `json:"error_code,omitempty"`
	ErrorDetails string      `json:"error_details,omitempty"`
	Meta         interface{} `json:"meta,omitempty"`
	Data         interface{} `json:"data,omitempty"`
}

const (
	uploadStagingScopeIDHeader    = "Upload-Staging-Scope-ID"
	uploadStagingCapabilityHeader = "Upload-Staging-Capability"
)

func exactUploadStagingHeaders(r *http.Request) (string, string, error) {
	if r == nil || len(r.Header.Values(uploadStagingScopeIDHeader)) != 1 || len(r.Header.Values(uploadStagingCapabilityHeader)) != 1 {
		return "", "", errors.New("upload staging authorization is required")
	}
	scopeID := strings.TrimSpace(r.Header.Get(uploadStagingScopeIDHeader))
	capability := strings.TrimSpace(r.Header.Get(uploadStagingCapabilityHeader))
	if scopeID == "" || capability == "" {
		return "", "", errors.New("upload staging authorization is required")
	}
	return scopeID, capability, nil
}

func optionalUploadStagingHeaders(r *http.Request) (string, string, error) {
	if r == nil {
		return "", "", nil
	}
	scopeValues := r.Header.Values(uploadStagingScopeIDHeader)
	capabilityValues := r.Header.Values(uploadStagingCapabilityHeader)
	if len(scopeValues) == 0 && len(capabilityValues) == 0 {
		return "", "", nil
	}
	return exactUploadStagingHeaders(r)
}

func decodeAIUserTurnRequest(reader io.Reader) (ai.SendUserTurnRequest, error) {
	var body ai.SendUserTurnRequest
	dec := json.NewDecoder(reader)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&body); err != nil {
		return ai.SendUserTurnRequest{}, err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		if err == nil {
			return ai.SendUserTurnRequest{}, errors.New("multiple json values")
		}
		return ai.SendUserTurnRequest{}, err
	}
	return body, nil
}

func writeUploadError(w http.ResponseWriter, err error) {
	status := http.StatusBadRequest
	code := ai.UploadErrorInvalidRequest
	retryable := false
	fallback := "attachment request failed"
	var maxBytesErr *http.MaxBytesError
	if errors.As(err, &maxBytesErr) {
		status = http.StatusRequestEntityTooLarge
		code = ai.UploadErrorTooLarge
		writeJSON(w, status, apiResp{OK: false, Error: fallback, ErrorCode: code, Data: map[string]any{"retryable": retryable}})
		return
	}
	var uploadErr *ai.UploadError
	if errors.As(err, &uploadErr) {
		code = uploadErr.Code
		retryable = uploadErr.Retryable
		switch code {
		case ai.UploadErrorTooLarge:
			status = http.StatusRequestEntityTooLarge
		case ai.UploadErrorUnsupportedMediaType:
			status = http.StatusUnsupportedMediaType
		case ai.UploadErrorInvalidTextEncoding:
			status = http.StatusUnprocessableEntity
		case ai.UploadErrorIdempotencyConflict, ai.UploadErrorIntegrityMismatch:
			status = http.StatusConflict
		case ai.UploadErrorInProgress:
			status = http.StatusConflict
		case ai.UploadErrorQuotaExceeded:
			status = http.StatusTooManyRequests
		case ai.UploadErrorNotFound:
			status = http.StatusNotFound
		case ai.UploadErrorStoreUnavailable:
			status = http.StatusServiceUnavailable
		}
	}
	writeJSON(w, status, apiResp{OK: false, Error: fallback, ErrorCode: code, Data: map[string]any{"retryable": retryable}})
}

func safeInlineAttachmentMediaType(raw string) (string, bool) {
	mediaType, params, err := mime.ParseMediaType(strings.TrimSpace(raw))
	if err != nil {
		return "", false
	}
	mediaType = strings.ToLower(strings.TrimSpace(mediaType))
	switch mediaType {
	case "text/plain":
		charset := strings.ToLower(strings.TrimSpace(params["charset"]))
		if charset != "" && charset != "utf-8" && charset != "utf8" {
			return "", false
		}
		return "text/plain; charset=utf-8", true
	case "image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf":
		if len(params) != 0 {
			return "", false
		}
		return mediaType, true
	default:
		return "", false
	}
}

func parseThreadDeleteForceQuery(rawQuery string) (bool, error) {
	switch rawQuery {
	case "":
		return false, nil
	case "force=true":
		return true, nil
	case "force=false":
		return false, nil
	default:
		return false, errors.New("invalid thread delete query")
	}
}

type settingsView struct {
	ConfigPath       string                           `json:"config_path"`
	AuthCapabilities authCapabilities                 `json:"auth_capabilities"`
	ChatGPTAccounts  map[string]chatgpt.AccountStatus `json:"chatgpt_accounts,omitempty"`

	Connection settingsConnectionView `json:"connection"`
	Runtime    settingsRuntimeView    `json:"runtime"`
	Logging    settingsLoggingView    `json:"logging"`
	Codespaces settingsCodespacesView `json:"codespaces"`

	PermissionPolicy *config.PermissionPolicy `json:"permission_policy"`
	AI               *config.AIConfig         `json:"ai"`
	AIModels         *ai.ModelsResponse       `json:"ai_models,omitempty"`
	AIRuntime        *ai.AIRuntimeStatus      `json:"ai_runtime,omitempty"`
	AIReadiness      AIReadinessSnapshot      `json:"ai_readiness"`
	AISecrets        *settingsAISecretsView   `json:"ai_secrets,omitempty"`
}

type settingsAIUpdateView struct {
	ApplyScope     string `json:"apply_scope"`
	ActiveRunCount int    `json:"active_run_count"`
}

type settingsUpdateView struct {
	Settings        settingsView            `json:"settings"`
	AIUpdate        *settingsAIUpdateView   `json:"ai_update,omitempty"`
	AccountSignOuts []chatgpt.SignOutResult `json:"account_sign_outs,omitempty"`
}

type settingsAISecretsView struct {
	ProviderAPIKeySet          map[string]bool `json:"provider_api_key_set"`
	WebSearchProviderAPIKeySet map[string]bool `json:"web_search_provider_api_key_set"`
}

type settingsConnectionView struct {
	AccessPointOrigin string             `json:"access_point_origin"`
	EnvironmentID     string             `json:"environment_id"`
	AgentInstanceID   string             `json:"agent_instance_id"`
	Direct            settingsDirectView `json:"direct"`
}

type settingsDirectView struct {
	ArtifactProvisioned bool  `json:"artifact_provisioned"`
	ExpiresAtUnixS      int64 `json:"expires_at_unix_s"`
}

type settingsRuntimeView struct {
	AgentHomeDir    string                  `json:"agent_home_dir"`
	Shell           string                  `json:"shell"`
	FilesystemScope *config.FilesystemScope `json:"filesystem_scope,omitempty"`
}

type settingsLoggingView struct {
	LogFormat string `json:"log_format"`
	LogLevel  string `json:"log_level"`
}

type settingsCodespacesView struct {
	CodeServerPortMin int `json:"code_server_port_min"`
	CodeServerPortMax int `json:"code_server_port_max"`
}

func decodeStrictJSON(body io.Reader, out any) error {
	decoder := json.NewDecoder(body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(out); err != nil {
		return err
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		return errors.New("invalid json")
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (g *Server) handleAPIWithDiagnostics(w http.ResponseWriter, r *http.Request, localUI bool) {
	if g != nil && g.diag != nil {
		w.Header().Set(diagnostics.EnabledHeader, strconv.FormatBool(g.diag.Enabled()))
	}
	if g == nil || g.diag == nil || !g.diag.Enabled() || shouldSkipDiagnosticsPath(r) {
		g.handleAPI(w, r)
		return
	}
	traceID := diagnostics.TraceIDFromContext(r.Context())
	if traceID == "" {
		traceID = strings.TrimSpace(r.Header.Get(diagnostics.TraceHeader))
	}
	if traceID == "" {
		traceID = diagnostics.NewTraceID()
	}
	if traceID != "" {
		r = r.WithContext(diagnostics.WithTraceID(r.Context(), traceID))
		w.Header().Set(diagnostics.TraceHeader, traceID)
	}
	startedAt := time.Now()
	rw := diagnostics.NewStatusWriter(w)
	g.handleAPI(rw, r)
	detail := map[string]any{"local_ui": localUI}
	if rw.ErrorCode != "" {
		detail["error_code"] = rw.ErrorCode
	}
	if len(rw.ReadMetrics) != 0 {
		detail["reading"] = rw.ReadMetrics
	}
	g.diag.Append(diagnostics.Event{
		Scope:      diagnostics.ScopeLocalAPI,
		Kind:       "request",
		TraceID:    traceID,
		Method:     r.Method,
		Path:       strings.TrimSpace(r.URL.Path),
		StatusCode: rw.StatusCode(),
		DurationMs: time.Since(startedAt).Milliseconds(),
		Detail:     detail,
	})
}

func shouldSkipDiagnosticsPath(r *http.Request) bool {
	if r == nil {
		return false
	}
	return strings.HasPrefix(strings.TrimSpace(r.URL.Path), "/_redeven_proxy/api/debug/diagnostics")
}

func writeAISkillError(w http.ResponseWriter, fallbackStatus int, err error) {
	status := fallbackStatus
	code := ""
	if se, ok := ai.AsSkillError(err); ok {
		status = se.HTTPStatus()
		code = se.Code()
	}
	writeJSON(w, status, apiResp{OK: false, Error: err.Error(), ErrorCode: code})
}

func writeAIApprovalError(w http.ResponseWriter, err error) {
	status := http.StatusBadRequest
	code := ""
	if errors.Is(err, ai.ErrApprovalConflict) || errors.Is(err, ai.ErrRunChanged) {
		status = http.StatusConflict
		code = ai.ApprovalConflictErrorCode
	}
	writeJSON(w, status, apiResp{OK: false, Error: err.Error(), ErrorCode: code})
}

// A rejected frozen path may be retried against the current canonical path.
// Authorization, transport and unrelated read errors retain their own meaning.
func flowerParentEventReadErrorCode(leafID string, err error) string {
	if leafID != "" && errors.Is(err, flruntime.ErrJournalInvariant) {
		return "history_source_changed"
	}
	return ""
}

// All user-turn entrypoints expose the same stable recovery contract.
func writeAIUserTurnError(w http.ResponseWriter, err error) {
	response := apiResp{OK: false, Error: err.Error()}
	switch {
	case errors.Is(err, ai.ErrTerminalShareUnavailable):
		response.ErrorCode = "TERMINAL_SHARE_UNAVAILABLE"
	case errors.Is(err, ai.ErrSideCreationDisabled):
		response.ErrorCode = "SIDE_CREATION_DISABLED"
	case errors.Is(err, ai.ErrSideParentWorkspaceBusy):
		response.ErrorCode = "SIDE_PARENT_WORKSPACE_BUSY"
	case errors.Is(err, ai.ErrSideWorkingFilesNotPrepared):
		response.ErrorCode = "SIDE_WORKING_FILES_NOT_PREPARED"
	case errors.Is(err, ai.ErrSidePassageChanged):
		response.ErrorCode = "SIDE_PASSAGE_CHANGED"
		var changed *ai.SidePassageChangedError
		if errors.As(err, &changed) {
			response.Data = map[string]int{"passage_index": changed.Index}
		}
	case errors.Is(err, ai.ErrThreadWorkspaceUnavailable):
		response.Error = ai.ErrThreadWorkspaceUnavailable.Error()
		response.ErrorCode = "THREAD_WORKSPACE_UNAVAILABLE"
	case errors.Is(err, ai.ErrPluginWorkspaceUnavailable):
		response.Error = ai.ErrPluginWorkspaceUnavailable.Error()
		response.ErrorCode = "PLUGIN_WORKSPACE_UNAVAILABLE"
	case errors.Is(err, ai.ErrFlowerStorageRestored):
		response.ErrorCode = "AI_STORAGE_RESTORED"
	case errors.Is(err, ai.ErrLongTextAttachmentRequired):
		response.ErrorCode = ai.LongTextAttachmentRequiredErrorCode
	}
	writeJSON(w, aiThreadActionHTTPStatus(err), response)
}

// A delivered receipt can contain a confirmed prefix without confirming the
// whole Stop. Preserve that distinction in both the HTTP body and the audit.
func (g *Server) writeAIStopReceipt(w http.ResponseWriter, meta *session.Meta, threadID string, resp ai.StopThreadResponse, err error) {
	if err != nil {
		g.appendAudit(meta, "ai_thread_cancel", "failure", map[string]any{"thread_id": threadID}, err)
		writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
		return
	}
	outcome := "success"
	if !resp.OK {
		outcome = "partial"
	}
	g.appendAudit(meta, "ai_thread_cancel", outcome, map[string]any{"thread_id": threadID, "status": resp.Status}, nil)
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: resp})
}

func writeFlowerRetryError(w http.ResponseWriter, err error) {
	if errors.Is(err, ai.ErrThreadContinuationRetryUnavailable) {
		writeJSON(w, http.StatusConflict, apiResp{OK: false, ErrorCode: "THREAD_RETRY_UNAVAILABLE", Error: "This reply can no longer be retried."})
		return
	}
	writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
}

func writeFlowerHistoryError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ai.ErrFlowerHistoryObserverUnavailable):
		writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: err.Error(), ErrorCode: "flower_history_observer_unavailable"})
	case errors.Is(err, flruntime.ErrThreadUpdateInvalidated), errors.Is(err, flruntime.ErrThreadUpdateOverflow):
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "Reading observation is unavailable", ErrorCode: "flower_history_rebuilding"})
	default:
		writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
	}
}

func aiThreadActionHTTPStatus(err error) int {
	switch {
	case err == nil:
		return http.StatusOK
	case errors.Is(err, ai.ErrMessageEditUnconfirmed):
		return http.StatusServiceUnavailable
	case errors.Is(err, ai.ErrSideCreationDisabled):
		return http.StatusForbidden
	case errors.Is(err, sql.ErrNoRows), errors.Is(err, pluginflower.ErrUnavailable), errors.Is(err, ai.ErrProjectThreadScope), errors.Is(err, projects.ErrMissing):
		return http.StatusNotFound
	case errors.Is(err, projects.ErrConflict), errors.Is(err, projects.ErrArchived):
		return http.StatusConflict
	case errors.Is(err, ai.ErrThreadWorkspaceUnavailable),
		errors.Is(err, ai.ErrSideThreadsRequireConfirmation),
		errors.Is(err, ai.ErrSideParentWorkspaceBusy),
		errors.Is(err, ai.ErrSideWorkingFilesNotPrepared),
		errors.Is(err, ai.ErrSidePassageChanged),
		errors.Is(err, ai.ErrPluginWorkspaceUnavailable),
		errors.Is(err, flruntime.ErrRequestConflict),
		errors.Is(err, tessiven.ErrFlowerThreadBusy),
		errors.Is(err, tessiven.ErrFlowerThreadInactive),
		errors.Is(err, flruntime.ErrThreadBusy),
		errors.Is(err, ai.ErrFlowerStorageRestored),
		errors.Is(err, ai.ErrThreadBusy),
		errors.Is(err, ai.ErrWorkspaceProcesses),
		errors.Is(err, ai.ErrRunChanged),
		errors.Is(err, ai.ErrWaitingPromptChanged),
		errors.Is(err, ai.ErrTerminalShareUnavailable),
		errors.Is(err, ai.ErrTurnIdempotencyConflict),
		errors.Is(err, ai.ErrInitialTurnStateConflict),
		errors.Is(err, ai.ErrThreadContinuationRetryUnavailable):
		return http.StatusConflict
	}
	msg := strings.ToLower(strings.TrimSpace(err.Error()))
	if strings.Contains(msg, "thread not found") || strings.Contains(msg, "run not found") {
		return http.StatusNotFound
	}
	if strings.Contains(msg, "permission denied") {
		return http.StatusForbidden
	}
	return http.StatusBadRequest
}

func aiCanonicalReferenceOpenHTTPError(err error) (int, string) {
	switch {
	case errors.Is(err, ai.ErrFlowerCanonicalReferenceInvalid):
		return http.StatusBadRequest, ai.FlowerCanonicalReferenceInvalidErrorCode
	case errors.Is(err, ai.ErrFlowerCanonicalReferenceNotFound):
		return http.StatusNotFound, ai.FlowerCanonicalReferenceNotFoundErrorCode
	case errors.Is(err, ai.ErrFlowerCanonicalReferenceDenied):
		return http.StatusForbidden, ai.FlowerCanonicalReferenceDeniedErrorCode
	case errors.Is(err, ai.ErrFlowerCanonicalReferenceType):
		return http.StatusConflict, ai.FlowerCanonicalReferenceTypeErrorCode
	default:
		return http.StatusServiceUnavailable, ai.FlowerCanonicalReferenceUnavailableErrorCode
	}
}

type aiProviderBundleSecretSnapshot struct {
	hasValue bool
	value    string
}

type aiProviderBundleSaveError struct {
	status int
	err    error
}

func (e aiProviderBundleSaveError) Error() string {
	if e.err == nil {
		return "provider bundle save failed"
	}
	return e.err.Error()
}

func (e aiProviderBundleSaveError) Unwrap() error {
	return e.err
}

func (g *Server) saveAIProviderBundle(
	aiSvc *ai.Service,
	modelProfile config.AIModelProfile,
	aiKeyPatches []settings.AIProviderAPIKeyPatch,
	webSearchKeyPatches []settings.WebSearchProviderAPIKeyPatch,
	allowChatGPTAuthentication bool,
) (*config.Config, error) {
	prevConfig, err := g.loadConfigLocked()
	if err != nil {
		return nil, aiProviderBundleSaveError{status: http.StatusInternalServerError, err: err}
	}
	if err := validateAIProviderBundleCredentials(modelProfile, prevConfig.AI, g.secrets, aiKeyPatches, webSearchKeyPatches); err != nil {
		return nil, aiProviderBundleSaveError{status: http.StatusBadRequest, err: err}
	}
	prevAIKeys, err := snapshotAIProviderAPIKeys(g.secrets, aiKeyPatches)
	if err != nil {
		return nil, aiProviderBundleSaveError{status: http.StatusInternalServerError, err: err}
	}
	prevWebSearchKeys, err := snapshotWebSearchProviderAPIKeys(g.secrets, webSearchKeyPatches)
	if err != nil {
		return nil, aiProviderBundleSaveError{status: http.StatusInternalServerError, err: err}
	}

	restore := func() error {
		return errors.Join(
			g.restoreAIProviderBundleModelProfile(aiSvc, prevConfig.AI),
			restoreAIProviderAPIKeys(g.secrets, prevAIKeys),
			restoreWebSearchProviderAPIKeys(g.secrets, prevWebSearchKeys),
		)
	}

	var updated *config.Config
	persist := func(nextAI *config.AIConfig) error {
		cfg, err := g.updateConfigLocked(func(c *config.Config) error {
			if !allowChatGPTAuthentication && !preservesChatGPTBindings(c.AI, modelProfile) {
				return errChatGPTLocalOnly
			}
			c.AI = nextAI
			return nil
		})
		if err != nil {
			return err
		}
		updated = cfg
		return nil
	}
	if err := aiSvc.SetModelProfile(&modelProfile, persist); err != nil {
		if errors.Is(err, errChatGPTLocalOnly) {
			return nil, aiProviderBundleSaveError{status: http.StatusForbidden, err: err}
		}
		return nil, aiProviderBundleSaveError{status: http.StatusBadRequest, err: err}
	}
	if err := g.secrets.ApplyAIProviderAPIKeyPatches(aiKeyPatches); err != nil {
		if restoreErr := restore(); restoreErr != nil {
			return nil, aiProviderBundleSaveError{status: http.StatusInternalServerError, err: errors.Join(err, restoreErr)}
		}
		return nil, aiProviderBundleSaveError{status: http.StatusBadRequest, err: err}
	}
	if err := g.secrets.ApplyWebSearchProviderAPIKeyPatches(webSearchKeyPatches); err != nil {
		if restoreErr := restore(); restoreErr != nil {
			return nil, aiProviderBundleSaveError{status: http.StatusInternalServerError, err: errors.Join(err, restoreErr)}
		}
		return nil, aiProviderBundleSaveError{status: http.StatusBadRequest, err: err}
	}
	aiSvc.RefreshModelCatalogConnections()
	return updated, nil
}

func (g *Server) restoreAIProviderBundleModelProfile(aiSvc *ai.Service, prevAI *config.AIConfig) error {
	var profile *config.AIModelProfile
	if prevAI.HasModelProfile() {
		value := prevAI.ModelProfile()
		profile = &value
	}
	return aiSvc.SetModelProfile(profile, func(nextAI *config.AIConfig) error {
		_, err := g.updateConfigLocked(func(c *config.Config) error {
			c.AI = nextAI
			return nil
		})
		return err
	})
}

func snapshotAIProviderAPIKeys(store *settings.SecretsStore, patches []settings.AIProviderAPIKeyPatch) (map[string]aiProviderBundleSecretSnapshot, error) {
	out := make(map[string]aiProviderBundleSecretSnapshot)
	for _, patch := range patches {
		id := strings.TrimSpace(patch.ProviderID)
		if id == "" {
			continue
		}
		if _, ok := out[id]; ok {
			continue
		}
		value, ok, err := store.GetAIProviderAPIKey(id)
		if err != nil {
			return nil, err
		}
		out[id] = aiProviderBundleSecretSnapshot{hasValue: ok, value: value}
	}
	return out, nil
}

func snapshotWebSearchProviderAPIKeys(store *settings.SecretsStore, patches []settings.WebSearchProviderAPIKeyPatch) (map[string]aiProviderBundleSecretSnapshot, error) {
	out := make(map[string]aiProviderBundleSecretSnapshot)
	for _, patch := range patches {
		id := strings.TrimSpace(patch.ProviderID)
		if id == "" {
			continue
		}
		if _, ok := out[id]; ok {
			continue
		}
		value, ok, err := store.GetWebSearchProviderAPIKey(id)
		if err != nil {
			return nil, err
		}
		out[id] = aiProviderBundleSecretSnapshot{hasValue: ok, value: value}
	}
	return out, nil
}

func restoreAIProviderAPIKeys(store *settings.SecretsStore, snapshots map[string]aiProviderBundleSecretSnapshot) error {
	patches := make([]settings.AIProviderAPIKeyPatch, 0, len(snapshots))
	for id, snap := range snapshots {
		if snap.hasValue {
			value := snap.value
			patches = append(patches, settings.AIProviderAPIKeyPatch{ProviderID: id, APIKey: &value})
			continue
		}
		patches = append(patches, settings.AIProviderAPIKeyPatch{ProviderID: id, APIKey: nil})
	}
	return store.ApplyAIProviderAPIKeyPatches(patches)
}

func restoreWebSearchProviderAPIKeys(store *settings.SecretsStore, snapshots map[string]aiProviderBundleSecretSnapshot) error {
	patches := make([]settings.WebSearchProviderAPIKeyPatch, 0, len(snapshots))
	for id, snap := range snapshots {
		if snap.hasValue {
			value := snap.value
			patches = append(patches, settings.WebSearchProviderAPIKeyPatch{ProviderID: id, APIKey: &value})
			continue
		}
		patches = append(patches, settings.WebSearchProviderAPIKeyPatch{ProviderID: id, APIKey: nil})
	}
	return store.ApplyWebSearchProviderAPIKeyPatches(patches)
}

func appendProviderSecretCleanupPatches(
	store *settings.SecretsStore,
	providerIDs map[string]struct{},
	patches []settings.AIProviderAPIKeyPatch,
) ([]settings.AIProviderAPIKeyPatch, error) {
	keyIDs, err := store.ListAIProviderAPIKeyIDs()
	if err != nil {
		return nil, err
	}
	keySet, err := store.GetAIProviderAPIKeySet(keyIDs)
	if err != nil {
		return nil, err
	}
	patched := make(map[string]struct{}, len(patches))
	for _, patch := range patches {
		if id := strings.TrimSpace(patch.ProviderID); id != "" {
			patched[id] = struct{}{}
		}
	}
	for id, hasKey := range keySet {
		if !hasKey {
			continue
		}
		if _, ok := providerIDs[id]; ok {
			continue
		}
		if _, ok := patched[id]; ok {
			continue
		}
		patches = append(patches, settings.AIProviderAPIKeyPatch{ProviderID: id, APIKey: nil})
	}
	return patches, nil
}

func appendWebSearchSecretCleanupPatches(
	store *settings.SecretsStore,
	providers []config.AIProvider,
	patches []settings.WebSearchProviderAPIKeyPatch,
) ([]settings.WebSearchProviderAPIKeyPatch, error) {
	keyIDs, err := store.ListWebSearchProviderAPIKeyIDs()
	if err != nil {
		return nil, err
	}
	keySet, err := store.GetWebSearchProviderAPIKeySet(keyIDs)
	if err != nil {
		return nil, err
	}
	retainedProviders := make(map[string]struct{}, len(providers))
	for _, provider := range providers {
		retainedProviders[strings.TrimSpace(provider.ID)] = struct{}{}
	}
	patched := make(map[string]struct{}, len(patches))
	for _, patch := range patches {
		if id := strings.TrimSpace(patch.ProviderID); id != "" {
			patched[id] = struct{}{}
		}
	}
	for id, hasKey := range keySet {
		if !hasKey {
			continue
		}
		if _, ok := retainedProviders[id]; ok {
			continue
		}
		if _, ok := patched[id]; ok {
			continue
		}
		patches = append(patches, settings.WebSearchProviderAPIKeyPatch{ProviderID: id, APIKey: nil})
	}
	return patches, nil
}

type diagnosticsView struct {
	Enabled      bool                      `json:"enabled"`
	StateDir     string                    `json:"state_dir,omitempty"`
	RecentEvents []diagnostics.Event       `json:"recent_events"`
	SlowSummary  []diagnostics.SummaryItem `json:"slow_summary"`
	Stats        diagnostics.Stats         `json:"stats"`
}

type diagnosticsExportView struct {
	Enabled       bool                 `json:"enabled"`
	StateDir      string               `json:"state_dir,omitempty"`
	ExportedAt    string               `json:"exported_at"`
	Snapshot      diagnostics.Snapshot `json:"snapshot"`
	AgentEvents   []diagnostics.Event  `json:"agent_events"`
	DesktopEvents []diagnostics.Event  `json:"desktop_events"`
}

type diagnosticsStreamEvent struct {
	Key   string            `json:"key"`
	Event diagnostics.Event `json:"event"`
}

var diagnosticsStreamPollInterval = 750 * time.Millisecond

func parseDiagnosticsLimit(r *http.Request, key string, defaultValue int, maxValue int) int {
	if defaultValue <= 0 {
		defaultValue = 100
	}
	if maxValue <= 0 {
		maxValue = defaultValue
	}
	if r == nil {
		return defaultValue
	}
	raw := strings.TrimSpace(r.URL.Query().Get(key))
	if raw == "" {
		return defaultValue
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value <= 0 {
		return defaultValue
	}
	if value > maxValue {
		return maxValue
	}
	return value
}

func (g *Server) loadDiagnosticsSource(source string, limit int) ([]diagnostics.Event, error) {
	if g == nil || strings.TrimSpace(g.stateDir) == "" {
		return nil, nil
	}
	return diagnostics.ListSource(g.stateDir, source, limit)
}

func (g *Server) loadDiagnosticsRecentEvents(sourceLimit int) ([]diagnostics.Event, error) {
	agentEvents, err := g.loadDiagnosticsSource(diagnostics.SourceAgent, sourceLimit)
	if err != nil {
		return nil, err
	}
	desktopEvents, err := g.loadDiagnosticsSource(diagnostics.SourceDesktop, sourceLimit)
	if err != nil {
		return nil, err
	}
	return diagnostics.MergeEvents(sourceLimit, agentEvents, desktopEvents), nil
}

func writeDiagnosticsSSEEvent(w io.Writer, ev diagnosticsStreamEvent) error {
	body, err := json.Marshal(ev)
	if err != nil {
		return err
	}
	if _, err := io.WriteString(w, "event: diagnostics_event\n"); err != nil {
		return err
	}
	if _, err := io.WriteString(w, "data: "); err != nil {
		return err
	}
	if _, err := w.Write(body); err != nil {
		return err
	}
	_, err = io.WriteString(w, "\n\n")
	return err
}

func (g *Server) buildDiagnosticsView(recentLimit int, sourceLimit int, summaryLimit int) (diagnosticsView, error) {
	view := diagnosticsView{Enabled: g != nil && g.diag != nil && g.diag.Enabled(), StateDir: strings.TrimSpace(g.stateDir)}
	if !view.Enabled {
		return view, nil
	}
	agentEvents, err := g.loadDiagnosticsSource(diagnostics.SourceAgent, sourceLimit)
	if err != nil {
		return diagnosticsView{}, err
	}
	desktopEvents, err := g.loadDiagnosticsSource(diagnostics.SourceDesktop, sourceLimit)
	if err != nil {
		return diagnosticsView{}, err
	}
	snapshot := diagnostics.BuildSnapshot(recentLimit, summaryLimit, agentEvents, desktopEvents)
	view.RecentEvents = snapshot.RecentEvents
	view.SlowSummary = snapshot.SlowSummary
	view.Stats = snapshot.Stats
	return view, nil
}

func (g *Server) buildDiagnosticsExportView(sourceLimit int, summaryLimit int) (diagnosticsExportView, error) {
	view := diagnosticsExportView{
		Enabled:    g != nil && g.diag != nil && g.diag.Enabled(),
		StateDir:   strings.TrimSpace(g.stateDir),
		ExportedAt: time.Now().UTC().Format(time.RFC3339Nano),
	}
	if !view.Enabled {
		view.Snapshot = diagnostics.BuildSnapshot(sourceLimit, summaryLimit)
		return view, nil
	}
	agentEvents, err := g.loadDiagnosticsSource(diagnostics.SourceAgent, sourceLimit)
	if err != nil {
		return diagnosticsExportView{}, err
	}
	desktopEvents, err := g.loadDiagnosticsSource(diagnostics.SourceDesktop, sourceLimit)
	if err != nil {
		return diagnosticsExportView{}, err
	}
	view.AgentEvents = agentEvents
	view.DesktopEvents = desktopEvents
	view.Snapshot = diagnostics.BuildSnapshot(sourceLimit, summaryLimit, agentEvents, desktopEvents)
	return view, nil
}

func (g *Server) toSettingsView(cfg *config.Config, aiSvc *ai.Service, access ...*session.Meta) settingsView {
	configPath := ""
	secrets := (*settings.SecretsStore)(nil)
	if g != nil {
		configPath = g.configPath
		secrets = g.secrets
	}
	direct := controlArtifactPoolSettingsView(cfg, time.Now().Unix())

	var out settingsView
	out.AuthCapabilities = localAuthCapabilities(nil)
	if len(access) > 0 {
		out.AuthCapabilities = localAuthCapabilities(access[0])
	}
	out.ChatGPTAccounts = map[string]chatgpt.AccountStatus{}
	if cfg != nil && cfg.AI != nil && g.chatGPT != nil && out.AuthCapabilities.OpenAIChatGPT.Available {
		for _, p := range cfg.AI.Providers {
			if p.EffectiveAuthMethod() == config.AIAuthChatGPT {
				if account, err := g.chatGPT.Status(p.AccountID); err == nil {
					out.ChatGPTAccounts[p.ID] = account
				}
			}
		}
	}
	out.ConfigPath = strings.TrimSpace(configPath)
	out.AIReadiness = g.aiReadinessSnapshot()
	if cfg != nil {
		out.Connection = settingsConnectionView{
			AccessPointOrigin: strings.TrimSpace(cfg.AccessPointOrigin),
			EnvironmentID:     strings.TrimSpace(cfg.EnvironmentID),
			AgentInstanceID:   strings.TrimSpace(cfg.AgentInstanceID),
			Direct:            direct,
		}
		out.Runtime = settingsRuntimeView{
			AgentHomeDir:    strings.TrimSpace(cfg.AgentHomeDir),
			Shell:           strings.TrimSpace(cfg.Shell),
			FilesystemScope: cfg.FilesystemScope,
		}
		out.Logging = settingsLoggingView{
			LogFormat: strings.TrimSpace(cfg.LogFormat),
			LogLevel:  strings.TrimSpace(cfg.LogLevel),
		}
		out.Codespaces = settingsCodespacesView{
			CodeServerPortMin: cfg.CodeServerPortMin,
			CodeServerPortMax: cfg.CodeServerPortMax,
		}
		out.PermissionPolicy = cfg.PermissionPolicy
		if cfg.AI != nil {
			active := *cfg.AI
			active.PreviousModels = nil
			active.RetiredModelBindings = nil
			out.AI = &active
		}
		if aiSvc != nil {
			out.AIRuntime = aiSvc.RuntimeStatusSnapshot()
			// Settings carry the same local projection as the directory route.
			// No provider discovery or session-scoped cloud access occurs here.
			out.AIModels, _ = aiSvc.ListModels()
		}

		if secrets != nil && cfg.AI != nil && len(cfg.AI.Providers) > 0 {
			ids := make([]string, 0, len(cfg.AI.Providers))
			for i := range cfg.AI.Providers {
				id := strings.TrimSpace(cfg.AI.Providers[i].ID)
				if id == "" {
					continue
				}
				ids = append(ids, id)
			}
			if len(ids) > 0 {
				providerSet, providerErr := secrets.GetAIProviderAPIKeySet(ids)
				webSearchSet, webSearchErr := secrets.GetWebSearchProviderAPIKeySet(ids)
				if providerErr == nil || webSearchErr == nil {
					out.AISecrets = &settingsAISecretsView{
						ProviderAPIKeySet:          map[string]bool{},
						WebSearchProviderAPIKeySet: map[string]bool{},
					}
					if providerErr == nil {
						out.AISecrets.ProviderAPIKeySet = providerSet
					}
					if webSearchErr == nil {
						out.AISecrets.WebSearchProviderAPIKeySet = webSearchSet
					}
				}
			}
		}
	}
	return out
}

func controlArtifactPoolSettingsView(cfg *config.Config, nowUnixS int64) settingsDirectView {
	var view settingsDirectView
	if cfg == nil || cfg.ControlArtifactPool == nil {
		return view
	}
	pool := cfg.ControlArtifactPool
	refreshCutoff := nowUnixS + pool.RefreshHorizonSeconds
	for index := range pool.Entries {
		entry := &pool.Entries[index]
		if entry.Spent || entry.Revoked || len(entry.ArtifactJSON) == 0 || entry.ExpiresAtUnixS <= refreshCutoff {
			continue
		}
		view.ArtifactProvisioned = true
		if entry.ExpiresAtUnixS > view.ExpiresAtUnixS {
			view.ExpiresAtUnixS = entry.ExpiresAtUnixS
		}
	}
	return view
}

func (g *Server) loadConfigLocked() (*config.Config, error) {
	if g == nil {
		return nil, errors.New("app server not ready")
	}
	path := strings.TrimSpace(g.configPath)
	if path == "" {
		return nil, errors.New("missing config path")
	}
	return config.Load(path)
}

func (g *Server) updateConfigLocked(mut func(cfg *config.Config) error) (*config.Config, error) {
	if g == nil {
		return nil, errors.New("app server not ready")
	}
	path := strings.TrimSpace(g.configPath)
	if path == "" {
		return nil, errors.New("missing config path")
	}
	g.configUpdateMu.Lock()
	defer g.configUpdateMu.Unlock()
	cfg, err := config.Update(path, func(cfg *config.Config) error {
		if mut != nil {
			return mut(cfg)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	g.updateAIServiceStartupOptions(cfg)
	return cfg, nil
}

func (g *Server) updateAIServiceStartupOptions(cfg *config.Config) {
	if g == nil || g.aiProvider == nil || cfg == nil {
		return
	}
	agentHomeDir := strings.TrimSpace(g.agentHomeDir)
	if configured := strings.TrimSpace(cfg.AgentHomeDir); configured != "" {
		agentHomeDir = configured
	}
	g.aiProvider.UpdateAIServiceStartupOptions(AIServiceStartupOptions{
		Config:          cfg.AI,
		AgentHomeDir:    agentHomeDir,
		Shell:           strings.TrimSpace(cfg.Shell),
		FilesystemScope: g.scope,
	})
}

type requiredPermission int

const (
	requiredPermissionRead requiredPermission = iota
	requiredPermissionWrite
	requiredPermissionExecute
	requiredPermissionAdmin
	requiredPermissionFull
	requiredPermissionReadExecute
)

func requireSessionPermission(w http.ResponseWriter, meta *session.Meta, perm requiredPermission) bool {
	switch perm {
	case requiredPermissionRead:
		if !meta.CanRead {
			writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "read permission denied"})
			return false
		}
	case requiredPermissionWrite:
		if !meta.CanWrite {
			writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "write permission denied"})
			return false
		}
	case requiredPermissionExecute:
		if !meta.CanExecute {
			writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "execute permission denied"})
			return false
		}
	case requiredPermissionAdmin:
		if !meta.CanAdmin {
			writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "admin permission denied"})
			return false
		}
	case requiredPermissionFull:
		if !meta.CanRead || !meta.CanWrite || !meta.CanExecute {
			writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "read/write/execute permission denied"})
			return false
		}
	case requiredPermissionReadExecute:
		if !meta.CanRead || !meta.CanExecute {
			writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "read/execute permission denied"})
			return false
		}
	default:
		writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "permission denied"})
		return false
	}
	return true
}

func (g *Server) requirePermission(w http.ResponseWriter, r *http.Request, perm requiredPermission) (*session.Meta, bool) {
	if g == nil || w == nil || r == nil {
		return nil, false
	}

	// Local UI mode: inject a fixed local session_meta so the Env App local APIs can work.
	// without the env-/ch- origin labels used in Standard Mode.
	if route, ok := localUIRouteFromRequest(r); ok {
		meta := g.localSessionMeta(route)
		if meta != nil {
			meta.DesktopSource = desktopSourceFromRequest(r)
			meta.LocalHostAccess = VerifiedLocalHost(r)
		}
		if meta == nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app server not ready"})
			return nil, false
		}
		if !requireSessionPermission(w, meta, perm) {
			return nil, false
		}
		acquireAIServiceAfterPermission(r.Context())
		return meta, true
	}

	if g.resolveSessionMeta == nil {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app server not ready"})
		return nil, false
	}

	channelID, err := channelIDFromRequest(r)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid session origin"})
		return nil, false
	}

	meta, ok := g.resolveSessionMeta(channelID)
	if !ok || meta == nil {
		writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "permission denied"})
		return nil, false
	}

	if !requireSessionPermission(w, meta, perm) {
		return nil, false
	}

	acquireAIServiceAfterPermission(r.Context())
	return meta, true
}

func (g *Server) requireLocalAppPermission(w http.ResponseWriter, r *http.Request, floeApp string, perm requiredPermission) (*session.Meta, bool) {
	if _, ok := localUIRouteFromRequest(r); !ok {
		return g.requirePermission(w, r, perm)
	}
	route := localUIRoute{kind: localUIRouteEnv}
	switch strings.TrimSpace(floeApp) {
	case localFloeAppCode:
		route.kind = localUIRouteCodeSpace
	case localFloeAppPortForward:
		route.kind = localUIRoutePortForward
	}
	meta := g.localSessionMeta(route)
	if meta == nil {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app server not ready"})
		return nil, false
	}
	if !requireSessionPermission(w, meta, perm) {
		return nil, false
	}
	acquireAIServiceAfterPermission(r.Context())
	return meta, true
}

const (
	// LocalUIChannelID is the synthetic session channel used by Local UI Env App requests.
	LocalUIChannelID        = "local-ui"
	localEnvPublicID        = session.LocalEnvironmentEndpoint
	localNamespacePublicID  = session.LocalEnvironmentNamespace
	localUserPublicID       = "user_local"
	localUserEmail          = "local@redeven"
	localFloeAppAgent       = "com.floegence.redeven.agent"
	localFloeAppCode        = "com.floegence.redeven.code"
	localFloeAppPortForward = "com.floegence.redeven.portforward"
)

// LocalEnvSessionMeta returns the synthetic Env App session used by Local UI routes.
func LocalEnvSessionMeta(configPath string) *session.Meta {
	cap := config.ResolvePermissionCapFromConfigPath(strings.TrimSpace(configPath), localUserPublicID, localFloeAppAgent, config.PermissionSet{Read: true, Write: false, Execute: true})
	return localSessionMetaForRoute(localUIRoute{kind: localUIRouteEnv}, cap)
}

func (g *Server) localSessionMeta(route localUIRoute) *session.Meta {
	floeApp := localFloeAppAgent
	switch route.kind {
	case localUIRouteCodeSpace:
		floeApp = localFloeAppCode
	case localUIRoutePortForward:
		floeApp = localFloeAppPortForward
	}

	cap := g.localPermissionCapForApp(floeApp)
	return localSessionMetaForRoute(route, cap)
}

func localSessionMetaForRoute(route localUIRoute, cap config.PermissionSet) *session.Meta {
	floeApp := localFloeAppAgent
	codeSpaceID := "env-ui"
	sessionKind := "envapp_rpc"
	switch route.kind {
	case localUIRouteCodeSpace:
		floeApp = localFloeAppCode
		codeSpaceID = strings.TrimSpace(route.codeSpaceID)
		sessionKind = "codeapp"
	case localUIRoutePortForward:
		floeApp = localFloeAppPortForward
		codeSpaceID = strings.TrimSpace(route.forwardID)
		sessionKind = "portforward"
	}

	return &session.Meta{
		ChannelID:             LocalUIChannelID,
		LocalAppSession:       true,
		NativePersonalProfile: route.kind == localUIRouteEnv && route.privateWindowTransport,
		LocalLoginID:          route.loginID,
		LocalEntry:            route.entry,
		EndpointID:            localEnvPublicID,
		FloeApp:               floeApp,
		CodeSpaceID:           codeSpaceID,
		SessionKind:           sessionKind,
		UserPublicID:          localUserPublicID,
		UserEmail:             localUserEmail,
		NamespacePublicID:     localNamespacePublicID,
		CanRead:               cap.Read,
		CanWrite:              cap.Write,
		CanExecute:            cap.Execute,
		CanAdmin:              true,
		CreatedAtUnixMs:       time.Now().UnixMilli(),
	}
}

func localPermissionCapFromPolicy(policy *config.PermissionPolicy, userPublicID string, floeApp string) config.PermissionSet {
	if policy == nil {
		return config.PermissionSet{Read: true, Write: false, Execute: true}
	}
	return policy.ResolveCap(userPublicID, floeApp)
}

func (g *Server) localPermissionCapForApp(floeApp string) config.PermissionSet {
	if g != nil && g.localPermissionCap != nil {
		return *g.localPermissionCap
	}
	var policy *config.PermissionPolicy
	if g != nil {
		policy = g.localPermissionPolicy
	}
	return localPermissionCapFromPolicy(policy, localUserPublicID, floeApp)
}

func sanitizeAuditError(err error) string {
	if err == nil {
		return ""
	}
	s := strings.TrimSpace(err.Error())
	s = strings.ReplaceAll(s, "\r", " ")
	s = strings.ReplaceAll(s, "\n", " ")
	if len(s) > 240 {
		s = s[:240] + "..."
	}
	return s
}

func truncateString(s string, max int) string {
	if max <= 0 {
		return ""
	}
	v := strings.TrimSpace(s)
	if len(v) <= max {
		return v
	}
	return v[:max] + "..."
}

func auditURLHost(raw string) (scheme string, host string) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u == nil {
		return "", ""
	}
	return strings.TrimSpace(u.Scheme), strings.TrimSpace(u.Host)
}

func terminalProcessAuditDetail(processID string, inputBytes *int) map[string]any {
	detail := map[string]any{
		"process_id": strings.TrimSpace(processID),
	}
	if inputBytes != nil {
		detail["input_bytes"] = *inputBytes
	}
	return detail
}

func parseOptionalInt64Query(r *http.Request, name string) (int64, error) {
	if r == nil {
		return 0, nil
	}
	raw := strings.TrimSpace(r.URL.Query().Get(name))
	if raw == "" {
		return 0, nil
	}
	return strconv.ParseInt(raw, 10, 64)
}

func (g *Server) appendAudit(meta *session.Meta, action string, status string, detail map[string]any, err error) {
	if g == nil || g.audit == nil || meta == nil {
		return
	}
	a := strings.TrimSpace(action)
	if a == "" {
		return
	}
	st := strings.TrimSpace(status)
	if st == "" {
		st = "success"
	}

	g.audit.Append(auditlog.Entry{
		Action:    a,
		Status:    st,
		Error:     sanitizeAuditError(err),
		ChannelID: strings.TrimSpace(meta.ChannelID),

		EnvPublicID:       strings.TrimSpace(meta.EndpointID),
		NamespacePublicID: strings.TrimSpace(meta.NamespacePublicID),

		UserPublicID: strings.TrimSpace(meta.UserPublicID),
		UserEmail:    strings.TrimSpace(meta.UserEmail),

		FloeApp:     strings.TrimSpace(meta.FloeApp),
		SessionKind: strings.TrimSpace(meta.SessionKind),
		CodeSpaceID: strings.TrimSpace(meta.CodeSpaceID),
		CanRead:     meta.CanRead,
		CanWrite:    meta.CanWrite,
		CanExecute:  meta.CanExecute,
		CanAdmin:    meta.CanAdmin,
		Detail:      detail,
	})
}

const (
	localAPIFileEndpointPath          = "/_redeven_proxy/api/fs/file"
	localAPIFSPathContextEndpointPath = "/_redeven_proxy/api/fs/path_context"
	localAPIFSListEndpointPath        = "/_redeven_proxy/api/fs/list"
)

var fsFileFallbackContentTypes = map[string]string{
	".aac":  "audio/aac",
	".flac": "audio/flac",
	".m4a":  "audio/mp4",
	".m4v":  "video/x-m4v",
	".mkv":  "video/x-matroska",
	".mov":  "video/quicktime",
	".mp3":  "audio/mpeg",
	".mp4":  "video/mp4",
	".oga":  "audio/ogg",
	".ogg":  "audio/ogg",
	".ogv":  "video/ogg",
	".opus": "audio/ogg",
	".wav":  "audio/wav",
	".webm": "video/webm",
}

const (
	htmlFilePreviewMaxBytes = 20 << 20
	inlineHTMLMaxBytes      = 2 << 20
	previewTextPageBytes    = 2 << 20
)

// A rune that straddles a page boundary belongs to the page where it starts.
// Validate both cuts, including the bytes before a nonzero offset.
func servePreviewTextPage(w http.ResponseWriter, f *os.File, size int64, raw []string) {
	offset, err := strconv.ParseInt(raw[0], 10, 64)
	if len(raw) != 1 || err != nil || offset < 0 || offset > 1<<53-1 || strconv.FormatInt(offset, 10) != raw[0] {
		http.Error(w, "invalid text offset", http.StatusBadRequest)
		return
	}
	if offset >= size {
		http.Error(w, "text offset out of range", http.StatusRequestedRangeNotSatisfiable)
		return
	}
	if offset%previewTextPageBytes != 0 {
		http.Error(w, "unaligned text offset", http.StatusBadRequest)
		return
	}
	if offset > 0 {
		// A printable suffix alone cannot establish that this is a text file.
		var prefix [4096]byte
		if _, err := f.ReadAt(prefix[:], 0); err != nil {
			http.Error(w, "preview read failed", http.StatusInternalServerError)
			return
		}
		end := len(prefix)
		for end > 0 && !utf8.RuneStart(prefix[end-1]) {
			end--
		}
		if end > 0 && !utf8.FullRune(prefix[end-1:]) {
			end--
		} else {
			end = len(prefix)
		}
		if !validPreviewText(prefix[:end]) {
			http.Error(w, "unsupported text preview", http.StatusUnsupportedMediaType)
			return
		}
	}
	start := max(int64(0), offset-3)
	end := min(size, offset+previewTextPageBytes)
	data := make([]byte, min(size, end+3)-start)
	if _, err = f.ReadAt(data, start); err != nil {
		http.Error(w, "preview read failed", http.StatusInternalServerError)
		return
	}
	cut := func(index int64) int64 {
		if index == int64(len(data)) || utf8.RuneStart(data[index]) {
			return index
		}
		pos := index
		for pos > 0 && index-pos < 3 && !utf8.RuneStart(data[pos]) {
			pos--
		}
		_, n := utf8.DecodeRune(data[pos:])
		if pos+int64(n) <= index {
			return -1
		}
		return pos + int64(n)
	}
	lo, hi := cut(offset-start), cut(end-start)
	if lo < 0 || hi < lo || !validPreviewText(data[lo:hi]) {
		http.Error(w, "unsupported text preview", http.StatusUnsupportedMediaType)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"size": size, "offset": offset, "text": string(data[lo:hi])}})
}

func validPreviewText(data []byte) bool {
	return utf8.Valid(data) && bytes.IndexFunc(data, func(char rune) bool { return char < ' ' && char != '\t' && char != '\r' && char != '\n' }) < 0
}

// handleFSServeFile serves a project file identified by the "path" query parameter.
// Security: uses filesystem_scope so local preview cannot bypass configured roots.
func (g *Server) handleFSServeFile(w http.ResponseWriter, r *http.Request) {
	userPath := strings.TrimSpace(r.URL.Query().Get("path"))
	if userPath == "" {
		http.Error(w, "missing path parameter", http.StatusBadRequest)
		return
	}

	resolved, err := g.scope.Resolve(userPath, filesystemscope.ResolveOptions{RequireExisting: true})
	if err != nil {
		status, message := fsListHTTPError(err)
		http.Error(w, message, status)
		return
	}
	resolvedPath := resolved.RealAbs

	ct := fsFileContentType(resolvedPath)
	preview := r.URL.Query().Get("preview") == "1"
	if preview {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
	}
	svgPreview := preview && strings.EqualFold(filepath.Ext(resolvedPath), ".svg")
	htmlPreview := preview && (strings.EqualFold(filepath.Ext(resolvedPath), ".html") || strings.EqualFold(filepath.Ext(resolvedPath), ".htm") || strings.EqualFold(filepath.Ext(resolvedPath), ".xhtml"))
	if htmlPreview {
		ct = "text/plain; charset=utf-8"
	}
	textPreview := preview && !htmlPreview && !svgPreview && (!isRenderableMime(ct) || strings.EqualFold(filepath.Ext(resolvedPath), ".ts"))
	if !textPreview && !htmlPreview && !svgPreview && !isRenderableMime(ct) {
		http.Error(w, "unsupported file type", http.StatusUnsupportedMediaType)
		return
	}
	if preview && r.URL.Query().Has("inline") && !htmlPreview {
		http.Error(w, "unsupported HTML preview", http.StatusUnsupportedMediaType)
		return
	}
	if preview {
		info, err := os.Stat(resolvedPath)
		if err != nil {
			status, message := fsListHTTPError(err)
			http.Error(w, message, status)
			return
		}
		if !info.Mode().IsRegular() {
			http.Error(w, "not a regular file", http.StatusConflict)
			return
		}
	}

	f, err := os.Open(resolvedPath)
	if err != nil {
		status, message := fsListHTTPError(err)
		http.Error(w, message, status)
		return
	}
	defer f.Close()

	st, err := f.Stat()
	if err != nil {
		status, message := fsListHTTPError(err)
		http.Error(w, message, status)
		return
	}
	if st.IsDir() {
		http.Error(w, "not a file", http.StatusConflict)
		return
	}
	if textPreview && strings.EqualFold(filepath.Ext(resolvedPath), ".ts") {
		var sample [512]byte
		count, readErr := f.ReadAt(sample[:], 0)
		if readErr != nil && readErr != io.EOF {
			http.Error(w, "preview read failed", http.StatusInternalServerError)
			return
		}
		if count > 188 && sample[0] == 0x47 && sample[188] == 0x47 && http.DetectContentType(sample[:count]) == "application/octet-stream" {
			ct = "video/mp2t"
			textPreview = false
		}
	}
	if preview && !st.Mode().IsRegular() {
		http.Error(w, "not a regular file", http.StatusConflict)
		return
	}
	if offsets, ok := r.URL.Query()["text_offset"]; ok {
		if !textPreview || r.URL.Query().Has("inline") {
			http.Error(w, "unsupported text preview", http.StatusUnsupportedMediaType)
			return
		}
		servePreviewTextPage(w, f, st.Size(), offsets)
		return
	}
	if textPreview {
		const maxTextBytes = previewTextPageBytes
		if st.Size() > maxTextBytes {
			writeJSON(w, http.StatusRequestEntityTooLarge, apiResp{ErrorCode: "text_preview_paged", Error: "Text requires paged preview"})
			return
		}
		data, err := io.ReadAll(io.LimitReader(f, maxTextBytes+1))
		if err != nil {
			http.Error(w, "preview read failed", http.StatusInternalServerError)
			return
		}
		if len(data) > maxTextBytes || !validPreviewText(data) {
			http.Error(w, "unsupported text preview", http.StatusUnsupportedMediaType)
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
		http.ServeContent(w, r, filepath.Base(resolvedPath), st.ModTime(), bytes.NewReader(data))
		return
	}
	if htmlPreview && st.Size() > htmlFilePreviewMaxBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, apiResp{ErrorCode: "html_preview_too_large", Error: "HTML preview exceeds 20 MiB", Data: map[string]int64{"size": st.Size()}})
		return
	}
	if htmlPreview && r.URL.Query().Get("inline") == "1" && st.Size() > inlineHTMLMaxBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, apiResp{ErrorCode: "html_preview_deferred", Error: "Open this HTML file to preview it", Data: map[string]int64{"size": st.Size()}})
		return
	}
	if svgPreview {
		// Read the authorized file once; never validate one generation then serve another.
		content, err := io.ReadAll(io.LimitReader(f, svgDocumentMaxBytes+1))
		if err != nil {
			http.Error(w, "preview read failed", http.StatusInternalServerError)
			return
		}
		if len(content) > svgDocumentMaxBytes {
			writeJSON(w, http.StatusRequestEntityTooLarge, apiResp{ErrorCode: "svg_preview_too_large", Error: "SVG preview exceeds 512 KiB"})
			return
		}
		if !validSVGDocument(content) {
			writeJSON(w, http.StatusUnsupportedMediaType, apiResp{ErrorCode: "svg_preview_unsupported", Error: "Unsupported SVG content"})
			return
		}
		w.Header().Set("Content-Type", "image/svg+xml")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'none'; script-src 'none'")
		http.ServeContent(w, r, filepath.Base(resolvedPath), st.ModTime(), bytes.NewReader(content))
		return
	}
	if preview && st.Size() > 64<<20 {
		http.Error(w, "preview is too large", http.StatusRequestEntityTooLarge)
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, no-store")
	if htmlPreview {
		// Do not serve bytes appended after the size check.
		http.ServeContent(w, r, filepath.Base(resolvedPath), st.ModTime(), io.NewSectionReader(f, 0, st.Size()))
		return
	}
	http.ServeContent(w, r, filepath.Base(resolvedPath), st.ModTime(), f)
}

func (g *Server) handleFSPathContext(w http.ResponseWriter, _ *http.Request) {
	if g == nil || g.fs == nil {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "filesystem service not ready"})
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: g.fs.PathContext()})
}

func (g *Server) handleFSList(w http.ResponseWriter, r *http.Request) {
	if g == nil || g.fs == nil {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "filesystem service not ready"})
		return
	}

	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	var body struct {
		Path       string `json:"path"`
		ShowHidden *bool  `json:"show_hidden,omitempty"`
	}
	if err := dec.Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
		return
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
		return
	}

	out, err := g.fs.ListDirectory(body.Path, body.ShowHidden != nil && *body.ShowHidden)
	if err != nil {
		status, message := fsListHTTPError(err)
		writeJSON(w, status, apiResp{OK: false, Error: message})
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
}

func fsListHTTPError(err error) (int, string) {
	switch {
	case errors.Is(err, filesystemscope.ErrPathOutsideScope):
		return http.StatusForbidden, "path outside filesystem scope"
	case errors.Is(err, filesystemscope.ErrReadDenied), os.IsPermission(err):
		return http.StatusForbidden, "read permission denied"
	case os.IsNotExist(err):
		return http.StatusNotFound, "not found"
	case errors.Is(err, filesystemscope.ErrPathNotDirectory):
		return http.StatusBadRequest, "path is not a directory"
	default:
		return http.StatusBadRequest, "invalid path"
	}
}

func fsFileContentType(path string) string {
	ext := strings.ToLower(filepath.Ext(strings.TrimSpace(path)))
	if ext == "" {
		return ""
	}
	if ct := fsFileFallbackContentTypes[ext]; ct != "" {
		return ct
	}
	if ct := strings.TrimSpace(mime.TypeByExtension(ext)); ct != "" {
		return ct
	}
	return ""
}

// isRenderableMime returns true for web-browser-renderable content types.
func isRenderableMime(ct string) bool {
	mediaType, _, err := mime.ParseMediaType(strings.TrimSpace(ct))
	if err == nil {
		ct = mediaType
	}
	ct = strings.ToLower(strings.TrimSpace(ct))
	if ct == "" {
		return false
	}
	switch {
	case strings.HasPrefix(ct, "image/"):
		return ct != "image/svg+xml"
	case strings.HasPrefix(ct, "video/"):
		return true
	case strings.HasPrefix(ct, "audio/"):
		return true
	case strings.HasPrefix(ct, "font/"):
		return true
	case ct == "application/pdf":
		return true
	default:
		return false
	}
}

func (g *Server) handleAPI(w http.ResponseWriter, r *http.Request) {
	if g.handleExtensionAPI(w, r) {
		return
	}
	if r.URL.Path == "/_redeven_proxy/api/flower/source-icon" {
		g.handleFlowerSourceIcon(w, r)
		return
	}
	if r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ui-cache-scope" {
		g.handleUICacheScope(w, r)
		return
	}
	if g.handleBrowserConnectionAPI(w, r) {
		return
	}
	if g.handleRemoteDesktopAPI(w, r) {
		return
	}
	if g.handleHostApplicationsAPI(w, r) {
		return
	}
	if g.handleAutomationAPI(w, r) {
		return
	}
	if g.handleAppCreationAPI(w, r) {
		return
	}
	if g.handleTessivenAPI(w, r) {
		return
	}
	if g.handleWorkbenchLayoutAPI(w, r) {
		return
	}
	if g.handleDirectoryFavoritesAPI(w, r) {
		return
	}
	if g.handleDocuments(w, r) {
		return
	}
	if g.handleProjectsAPI(w, r) {
		return
	}
	if strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/") {
		var scoped bool
		r, scoped = g.projectThreadScopeRequest(w, r)
		if !scoped {
			return
		}
	}
	if r.URL.Path == preferenceLinkPath {
		g.handlePreferenceLink(w, r)
		return
	}
	if r.URL.Path == personalUIPath || strings.HasPrefix(r.URL.Path, personalUIPath+"/client/") {
		g.handlePersonalUI(w, r)
		return
	}
	if g.handleManagedWebServicesAPI(w, r) {
		return
	}
	if g.handleTerminalColorsAPI(w, r) || g.handleTerminalHistoryRetentionAPI(w, r) {
		return
	}
	if g.handleContainerResourcesAPI(w, r) {
		return
	}
	var aiSvc *ai.Service
	releaseAI := func() {}
	aiAcquireAttempted := false
	routeNeedsAI := routeRequiresAIService(r)
	acquireAI := func() {
		if aiAcquireAttempted || g == nil || g.aiProvider == nil {
			return
		}
		aiAcquireAttempted = true
		service, leaseCtx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
		if err != nil || service == nil || leaseCtx == nil || release == nil {
			if release != nil {
				release()
			}
			return
		}
		aiSvc = service
		releaseAI = release
		r = r.WithContext(withAIService(leaseCtx, service))
	}
	r = r.WithContext(withAIServiceAcquireHook(r.Context(), func() {
		if routeNeedsAI {
			acquireAI()
		}
	}))
	defer func() { releaseAI() }()
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/app-market/catalog/events":
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		g.handlePluginMarketEventStream(w, r)
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/app-market/catalog/refresh":
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		if r.URL.RawQuery != "" || r.ContentLength != 0 {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid app market refresh request"})
			return
		}
		if g.pluginMarketRefresh == nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app market is unavailable"})
			return
		}
		snapshot, err := g.pluginMarketRefresh(r.Context())
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app market refresh failed"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: snapshot})
		return

	case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/app-market/apps/") && strings.HasSuffix(r.URL.Path, "/icon"):
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		prefix := "/_redeven_proxy/api/app-market/apps/"
		pluginID := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, prefix), "/icon")
		query, queryErr := url.ParseQuery(r.URL.RawQuery)
		digests := query["sha256"]
		if queryErr != nil || !pluginmarketPluginIDPattern.MatchString(pluginID) || len(query) != 1 || len(digests) != 1 || !pluginmarketIconDigestPattern.MatchString(digests[0]) {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid app icon request"})
			return
		}
		if g.pluginMarketIcon == nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app market icon is unavailable"})
			return
		}
		asset, err := g.pluginMarketIcon(r.Context(), pluginID, digests[0])
		if err != nil || len(asset.Data) == 0 || asset.SHA256 != digests[0] || (asset.MediaType != "image/png" && asset.MediaType != "image/webp") {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app market icon is unavailable"})
			return
		}
		w.Header().Set("Content-Type", asset.MediaType)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("ETag", `"sha256:`+asset.SHA256+`"`)
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(asset.Data)
		return

	case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/app-market/apps/"):
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		if g.pluginMarketDetail == nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app market is unavailable"})
			return
		}
		query, queryErr := url.ParseQuery(r.URL.RawQuery)
		generationValues := query["generation"]
		if queryErr != nil || len(query) != 1 || len(generationValues) != 1 {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid app market generation"})
			return
		}
		requestedGeneration, generationErr := strconv.ParseInt(generationValues[0], 10, 64)
		if generationErr != nil || requestedGeneration < 0 || strconv.FormatInt(requestedGeneration, 10) != generationValues[0] {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid app market generation"})
			return
		}
		pluginID := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/app-market/apps/")
		if !pluginmarketPluginIDPattern.MatchString(pluginID) {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid app id"})
			return
		}
		detail, generation, err := g.pluginMarketDetail(r.Context(), pluginID)
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app market detail is unavailable"})
			return
		}
		if generation < 0 {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app market detail generation is unavailable"})
			return
		}
		if generation != requestedGeneration {
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "app market generation changed"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Meta: struct {
			Generation int64 `json:"generation"`
		}{Generation: generation}, Data: detail})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/app-market/catalog":
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		if g.pluginMarketSnapshot == nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app market is unavailable"})
			return
		}
		snapshot, err := g.pluginMarketSnapshot(r.Context())
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "app market is unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: snapshot})
		return

	case r.Method == http.MethodGet && r.URL.Path == localAPIFSPathContextEndpointPath:
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		g.handleFSPathContext(w, r)
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/fs/mkdir":
		if _, ok := g.requirePermission(w, r, requiredPermissionWrite); !ok {
			return
		}
		g.handleFSMkdir(w, r)
		return

	case r.Method == http.MethodPost && r.URL.Path == localAPIFSListEndpointPath:
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		g.handleFSList(w, r)
		return

	case (r.Method == http.MethodGet || r.Method == http.MethodHead) && r.URL.Path == localAPIFileEndpointPath:
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		g.handleFSServeFile(w, r)
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/audit/logs":
		if _, ok := g.requirePermission(w, r, requiredPermissionAdmin); !ok {
			return
		}
		if g.audit == nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "audit log not configured"})
			return
		}
		limit := 200
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			if v, err := strconv.Atoi(raw); err == nil {
				limit = v
			}
		}
		entries, err := g.audit.List(limit)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "failed to read audit log"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"entries": entries}})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/debug/diagnostics":
		if _, ok := g.requirePermission(w, r, requiredPermissionAdmin); !ok {
			return
		}
		view, err := g.buildDiagnosticsView(
			parseDiagnosticsLimit(r, "limit", 60, 200),
			parseDiagnosticsLimit(r, "source_limit", 300, 1000),
			parseDiagnosticsLimit(r, "summary_limit", 12, 40),
		)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "failed to load diagnostics"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/debug/diagnostics/export":
		if _, ok := g.requirePermission(w, r, requiredPermissionAdmin); !ok {
			return
		}
		view, err := g.buildDiagnosticsExportView(
			parseDiagnosticsLimit(r, "limit", 500, 2000),
			parseDiagnosticsLimit(r, "summary_limit", 20, 50),
		)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "failed to export diagnostics"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/debug/diagnostics/stream":
		if _, ok := g.requirePermission(w, r, requiredPermissionAdmin); !ok {
			return
		}
		flusher, ok := w.(http.Flusher)
		if !ok {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "streaming not supported"})
			return
		}
		limit := parseDiagnosticsLimit(r, "limit", 200, 400)
		baseline, err := g.loadDiagnosticsRecentEvents(limit)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "failed to load diagnostics stream baseline"})
			return
		}
		seen := make(map[string]struct{}, len(baseline))
		order := make([]string, 0, len(baseline))
		for _, event := range baseline {
			key := diagnostics.EventKey(event)
			if _, ok := seen[key]; ok {
				continue
			}
			seen[key] = struct{}{}
			order = append(order, key)
		}
		trimSeen := func() {
			for len(order) > limit*4 {
				delete(seen, order[0])
				order = order[1:]
			}
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Connection", "keep-alive")

		keepAlive := time.NewTicker(20 * time.Second)
		poll := time.NewTicker(diagnosticsStreamPollInterval)
		defer keepAlive.Stop()
		defer poll.Stop()

		for {
			select {
			case <-r.Context().Done():
				return
			case <-keepAlive.C:
				if _, err := io.WriteString(w, ": keepalive\n\n"); err != nil {
					return
				}
				flusher.Flush()
			case <-poll.C:
				events, err := g.loadDiagnosticsRecentEvents(limit)
				if err != nil {
					continue
				}
				for i := len(events) - 1; i >= 0; i-- {
					event := events[i]
					key := diagnostics.EventKey(event)
					if _, ok := seen[key]; ok {
						continue
					}
					if err := writeDiagnosticsSSEEvent(w, diagnosticsStreamEvent{Key: key, Event: event}); err != nil {
						return
					}
					flusher.Flush()
					seen[key] = struct{}{}
					order = append(order, key)
					trimSeen()
				}
			}
		}

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/storage/locations":
		g.handleStorageLocations(w, r, func() *ai.Service { acquireAI(); return aiSvc })
		return
	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/storage/tasks":
		if _, ok := g.requirePermission(w, r, requiredPermissionAdmin); !ok {
			return
		}
		acquireAI()
		if !g.requireAIService(w, aiSvc) {
			return
		}
		g.handleStorageTasks(w, r, aiSvc)
		return
	case r.URL.Path == "/_redeven_proxy/api/storage/caches":
		g.handleStorageCaches(w, r)
		return
	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/storage":
		g.handleStorageInventory(w, r)
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/settings":
		meta, ok := g.requirePermission(w, r, requiredPermissionRead)
		if !ok {
			return
		}
		acquireAI()
		cfg, err := g.loadConfigLocked()
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: err.Error()})
			return
		}
		view := g.toSettingsView(cfg, aiSvc, meta)
		view.AuthCapabilities = localAuthCapabilities(meta)
		if view.AIRuntime != nil {
			view.AIRuntime.PlatformAvailable = aiSvc.PlatformAvailableForSession(meta)
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
		return

	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/settings":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		acquireAI()
		type settingsUpdateReq struct {
			AgentHomeDir    *string                 `json:"agent_home_dir,omitempty"`
			Shell           *string                 `json:"shell,omitempty"`
			FilesystemScope *config.FilesystemScope `json:"filesystem_scope,omitempty"`

			LogFormat *string `json:"log_format,omitempty"`
			LogLevel  *string `json:"log_level,omitempty"`

			CodeServerPortMin *int `json:"code_server_port_min,omitempty"`
			CodeServerPortMax *int `json:"code_server_port_max,omitempty"`

			PermissionPolicy json.RawMessage `json:"permission_policy,omitempty"`
		}

		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body settingsUpdateReq
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if body.AgentHomeDir == nil && body.Shell == nil && body.FilesystemScope == nil &&
			body.LogFormat == nil && body.LogLevel == nil &&
			body.CodeServerPortMin == nil && body.CodeServerPortMax == nil &&
			len(body.PermissionPolicy) == 0 {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing fields"})
			return
		}

		var nextPolicy *config.PermissionPolicy
		if len(body.PermissionPolicy) > 0 {
			raw := bytes.TrimSpace(body.PermissionPolicy)
			if !bytes.Equal(raw, []byte("null")) {
				var p config.PermissionPolicy
				ppDec := json.NewDecoder(bytes.NewReader(raw))
				ppDec.DisallowUnknownFields()
				if err := ppDec.Decode(&p); err != nil {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid permission_policy json"})
					return
				}
				if err := ppDec.Decode(&struct{}{}); err != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid permission_policy json"})
					return
				}
				if err := p.Validate(); err != nil {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: fmt.Sprintf("invalid permission_policy: %s", err.Error())})
					return
				}
				nextPolicy = &p
			}
		}

		auditDetail := map[string]any{}
		if body.AgentHomeDir != nil {
			auditDetail["agent_home_dir"] = strings.TrimSpace(*body.AgentHomeDir)
		}
		if body.Shell != nil {
			auditDetail["shell"] = strings.TrimSpace(*body.Shell)
		}
		if body.FilesystemScope != nil {
			auditDetail["filesystem_scope_updated"] = true
		}
		if body.LogFormat != nil {
			auditDetail["log_format"] = strings.TrimSpace(*body.LogFormat)
		}
		if body.LogLevel != nil {
			auditDetail["log_level"] = strings.TrimSpace(*body.LogLevel)
		}
		if body.CodeServerPortMin != nil {
			auditDetail["code_server_port_min"] = *body.CodeServerPortMin
		}
		if body.CodeServerPortMax != nil {
			auditDetail["code_server_port_max"] = *body.CodeServerPortMax
		}
		if len(body.PermissionPolicy) > 0 {
			auditDetail["permission_policy_updated"] = true
		}
		var updated *config.Config
		persist := func() error {
			cfg, err := g.updateConfigLocked(func(c *config.Config) error {
				if body.AgentHomeDir != nil {
					raw := strings.TrimSpace(*body.AgentHomeDir)
					if raw != "" {
						if _, err := pathutil.CanonicalizeExistingDirAbs(raw); err != nil {
							return err
						}
					}
					c.AgentHomeDir = raw
				}
				if body.Shell != nil {
					c.Shell = strings.TrimSpace(*body.Shell)
				}
				if body.FilesystemScope != nil {
					if err := body.FilesystemScope.Validate(); err != nil {
						return fmt.Errorf("invalid filesystem_scope: %w", err)
					}
					c.FilesystemScope = body.FilesystemScope
				}
				if body.LogFormat != nil {
					c.LogFormat = strings.TrimSpace(*body.LogFormat)
				}
				if body.LogLevel != nil {
					c.LogLevel = strings.TrimSpace(*body.LogLevel)
				}
				if body.CodeServerPortMin != nil {
					c.CodeServerPortMin = *body.CodeServerPortMin
				}
				if body.CodeServerPortMax != nil {
					c.CodeServerPortMax = *body.CodeServerPortMax
				}
				if len(body.PermissionPolicy) > 0 {
					c.PermissionPolicy = nextPolicy
				}
				return nil
			})
			if err != nil {
				return err
			}
			if body.AgentHomeDir != nil || body.FilesystemScope != nil {
				if g.scope == nil {
					scope, err := filesystemscope.NewRegistry(cfg)
					if err != nil {
						return fmt.Errorf("invalid filesystem_scope: %w", err)
					}
					g.scope = scope
				} else if err := g.scope.UpdateFromConfig(cfg); err != nil {
					return fmt.Errorf("invalid filesystem_scope: %w", err)
				}
				g.agentHomeDir = g.scope.HomePathAbs()
				if aiSvc != nil {
					if err := aiSvc.UpdateFilesystemScope(g.scope); err != nil {
						return err
					}
				}
				g.updateAIServiceStartupOptions(cfg)
			}
			updated = cfg
			return nil
		}

		err := persist()
		if err != nil {
			g.appendAudit(meta, "settings_update", "failure", auditDetail, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "settings_update", "success", auditDetail, nil)
		if len(body.PermissionPolicy) > 0 && g.remoteDesktop != nil {
			g.remoteDesktop.RevokeDisallowed(func(owner string) bool {
				for _, app := range []string{localFloeAppAgent, localFloeAppPortForward} {
					cap := config.ResolvePermissionCapFromConfigPath(g.configPath, owner, app, config.PermissionSet{Read: true, Write: false, Execute: true})
					if !cap.Read || !cap.Write || !cap.Execute {
						return false
					}
				}
				return true
			})
		}
		writeJSON(w, http.StatusOK, apiResp{
			OK: true,
			Data: settingsUpdateView{
				Settings: g.toSettingsView(updated, aiSvc, meta),
			},
		})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/code-runtime/status":
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		status, err := g.backend.CodeRuntimeStatus(r.Context())
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/code-runtime/setup-operations":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		var body CodeRuntimeSetupOperationRequest
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid request body"})
			return
		}
		var trailing any
		if err := dec.Decode(&trailing); !errors.Is(err, io.EOF) {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid request body"})
			return
		}
		operation, err := g.backend.CreateCodeRuntimeSetupOperation(r.Context(), body.OperationID, body.InstallMethod, body.Manifest)
		if err != nil {
			g.appendAudit(meta, "browser_editor_setup_create", "failure", map[string]any{
				"operation_id":   strings.TrimSpace(body.OperationID),
				"install_method": string(body.InstallMethod),
			}, err)
			statusCode := http.StatusBadRequest
			errorCode := ""
			var conflict *codeserver.BrowserEditorSetupOperationConflictError
			if errors.As(err, &conflict) {
				statusCode = http.StatusConflict
				errorCode = codeRuntimeOperationConflictErrorCode
			}
			writeJSON(w, statusCode, apiResp{OK: false, Error: err.Error(), ErrorCode: errorCode})
			return
		}
		g.appendAudit(meta, "browser_editor_setup_create", "success", map[string]any{
			"operation_id":   operation.OperationID,
			"install_method": string(operation.InstallMethod),
			"expected_bytes": operation.ExpectedBytes,
		}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: operation})
		return

	case r.Method == http.MethodPut && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/code-runtime/setup-operations/") && strings.Contains(r.URL.Path, "/chunks/"):
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		operationID := codeRuntimeSetupOperationIDFromPath(r.URL.Path, "/chunks/")
		if operationID == "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing operation id"})
			return
		}
		chunkIndex, ok := codeRuntimeSetupChunkIndexFromPath(r.URL.Path)
		if !ok {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid chunk index"})
			return
		}
		result, err := g.backend.AppendCodeRuntimeSetupChunk(r.Context(), operationID, chunkIndex, r.Body)
		if err != nil {
			g.appendAudit(meta, "browser_editor_setup_chunk", "failure", map[string]any{
				"operation_id": operationID,
				"chunk_index":  chunkIndex,
			}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: result})
		return

	case r.Method == http.MethodPost && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/code-runtime/setup-operations/") && strings.HasSuffix(r.URL.Path, "/complete"):
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		operationID := codeRuntimeSetupOperationIDFromPath(r.URL.Path, "/complete")
		if operationID == "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing operation id"})
			return
		}
		status, err := g.backend.CompleteCodeRuntimeSetupOperation(r.Context(), operationID)
		if err != nil {
			g.appendAudit(meta, "browser_editor_setup_complete", "failure", map[string]any{"operation_id": operationID}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "browser_editor_setup_complete", "success", map[string]any{
			"operation_id":    operationID,
			"operation_state": string(status.Operation.State),
			"version":         status.ManagedRuntimeVersion,
		}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
		return

	case r.Method == http.MethodPost && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/code-runtime/setup-operations/") && strings.HasSuffix(r.URL.Path, "/cancel"):
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		operationID := codeRuntimeSetupOperationIDFromPath(r.URL.Path, "/cancel")
		if operationID == "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing operation id"})
			return
		}
		status, err := g.backend.CancelCodeRuntimeSetupOperation(r.Context(), operationID)
		if err != nil {
			g.appendAudit(meta, "browser_editor_setup_cancel", "failure", map[string]any{"operation_id": operationID}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "browser_editor_setup_cancel", "success", map[string]any{
			"operation_id":    operationID,
			"operation_state": string(status.Operation.State),
		}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/code-runtime/select":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		var body CodeRuntimeVersionRequest
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid request body"})
			return
		}
		status, err := g.backend.SelectCodeRuntimeVersion(r.Context(), body.Version)
		if err != nil {
			g.appendAudit(meta, "code_runtime_select", "failure", map[string]any{"version": strings.TrimSpace(body.Version)}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "code_runtime_select", "success", map[string]any{
			"version":                strings.TrimSpace(body.Version),
			"managed_runtime_source": status.ManagedRuntimeSource,
			"source":                 status.ActiveRuntime.Source,
		}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/code-runtime/remove-version":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		var body CodeRuntimeVersionRequest
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid request body"})
			return
		}
		status, err := g.backend.RemoveCodeRuntimeVersion(r.Context(), body.Version)
		if err != nil {
			g.appendAudit(meta, "code_runtime_remove_version", "failure", map[string]any{"version": strings.TrimSpace(body.Version)}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "code_runtime_remove_version", "success", map[string]any{
			"version":         strings.TrimSpace(body.Version),
			"operation_state": string(status.Operation.State),
			"operation":       string(status.Operation.Action),
		}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/code-runtime/cancel":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		status, err := g.backend.CancelCodeRuntimeOperation(r.Context())
		if err != nil {
			g.appendAudit(meta, "code_runtime_cancel", "failure", nil, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "code_runtime_cancel", "success", map[string]any{
			"operation_state": string(status.Operation.State),
			"operation":       string(status.Operation.Action),
			"source":          status.ActiveRuntime.Source,
		}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/readiness":
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: g.aiReadinessSnapshot()})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/readiness/retry":
		if _, ok := g.requirePermission(w, r, requiredPermissionAdmin); !ok {
			return
		}
		if g == nil || g.aiProvider == nil {
			writeAIServiceUnavailable(w, g.aiReadinessSnapshot())
			return
		}
		if err := g.aiProvider.RetryAIReadiness(); err != nil {
			status := http.StatusServiceUnavailable
			code := AIServiceUnavailableErrorCode
			message := ErrAIServiceUnavailable.Error()
			if errors.Is(err, ErrAIRetryInProgress) {
				status = http.StatusConflict
				code = "AI_READINESS_RETRY_IN_PROGRESS"
				message = ErrAIRetryInProgress.Error()
			}
			writeJSON(w, status, apiResp{OK: false, Error: message, ErrorCode: code, Data: map[string]any{"readiness": g.aiReadinessSnapshot()}})
			return
		}
		writeJSON(w, http.StatusAccepted, apiResp{OK: true, Data: g.aiReadinessSnapshot()})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/readiness/stop":
		if _, ok := g.requirePermission(w, r, requiredPermissionAdmin); !ok {
			return
		}
		stopper, ok := g.aiProvider.(AIStartupStopper)
		if !ok {
			writeAIServiceUnavailable(w, g.aiReadinessSnapshot())
			return
		}
		if err := stopper.StopAIReadiness(); err != nil {
			writeAIServiceUnavailable(w, g.aiReadinessSnapshot())
			return
		}
		writeJSON(w, http.StatusAccepted, apiResp{OK: true, Data: g.aiReadinessSnapshot()})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/maintenance/orphan_roots":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		maintenance, ok := g.aiProvider.(AIOrphanRootMaintenanceProvider)
		if !ok {
			writeAIServiceUnavailable(w, g.aiReadinessSnapshot())
			return
		}
		review, err := maintenance.ReviewOrphanCanonicalRoots(r.Context())
		if err != nil {
			g.appendAudit(meta, "ai_orphan_root_review", "failure", nil, err)
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "failed to review Agent maintenance issues"})
			return
		}
		g.appendAudit(meta, "ai_orphan_root_review", "success", map[string]any{"issue_count": review.IssueCount}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: review})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/maintenance/orphan_roots/adopt":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		maintenance, ok := g.aiProvider.(AIOrphanRootMaintenanceProvider)
		if !ok {
			writeAIServiceUnavailable(w, g.aiReadinessSnapshot())
			return
		}
		var body struct {
			ThreadID          string `json:"thread_id"`
			EndpointID        string `json:"endpoint_id"`
			NamespacePublicID string `json:"namespace_public_id"`
			ModelID           string `json:"model_id"`
			PermissionType    string `json:"permission_type"`
			WorkingDir        string `json:"working_dir"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if strings.TrimSpace(body.EndpointID) != strings.TrimSpace(meta.EndpointID) {
			writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "environment identity mismatch"})
			return
		}
		if strings.TrimSpace(body.NamespacePublicID) != strings.TrimSpace(meta.NamespacePublicID) {
			writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "namespace identity mismatch"})
			return
		}
		request := ai.AdoptOrphanCanonicalRootRequest{
			ThreadID: strings.TrimSpace(body.ThreadID), EndpointID: strings.TrimSpace(body.EndpointID),
			NamespacePublicID: strings.TrimSpace(body.NamespacePublicID), ModelID: strings.TrimSpace(body.ModelID),
			PermissionType: strings.TrimSpace(body.PermissionType), WorkingDir: strings.TrimSpace(body.WorkingDir),
			OperatorPublicID: strings.TrimSpace(meta.UserPublicID), OperatorEmail: strings.TrimSpace(meta.UserEmail),
		}
		issueCount, err := maintenance.AdoptOrphanCanonicalRoot(r.Context(), request)
		auditDetail := map[string]any{"thread_id": request.ThreadID, "endpoint_id": request.EndpointID}
		if err != nil {
			g.appendAudit(meta, "ai_orphan_root_adopt", "failure", auditDetail, err)
			status := http.StatusConflict
			if !errors.Is(err, ai.ErrCanonicalRootNotOrphaned) && !errors.Is(err, ai.ErrCanonicalRootIdentityConflict) {
				status = http.StatusBadRequest
			}
			writeJSON(w, status, apiResp{OK: false, Error: "orphan Agent thread adoption was not applied"})
			return
		}
		g.appendAudit(meta, "ai_orphan_root_adopt", "success", map[string]any{"thread_id": request.ThreadID, "endpoint_id": request.EndpointID, "issue_count": issueCount}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"issue_count": issueCount}})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/maintenance/orphan_roots/delete":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		maintenance, ok := g.aiProvider.(AIOrphanRootMaintenanceProvider)
		if !ok {
			writeAIServiceUnavailable(w, g.aiReadinessSnapshot())
			return
		}
		var body struct {
			ThreadID string `json:"thread_id"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		request := ai.DeleteOrphanCanonicalRootRequest{ThreadID: strings.TrimSpace(body.ThreadID), OperatorPublicID: strings.TrimSpace(meta.UserPublicID)}
		issueCount, err := maintenance.DeleteOrphanCanonicalRoot(r.Context(), request)
		if err != nil {
			g.appendAudit(meta, "ai_orphan_root_delete", "failure", map[string]any{"thread_id": request.ThreadID}, err)
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "orphan Agent thread deletion was not applied"})
			return
		}
		g.appendAudit(meta, "ai_orphan_root_delete", "success", map[string]any{"thread_id": request.ThreadID, "issue_count": issueCount}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"issue_count": issueCount}})
		return

	case r.URL.Path == "/_redeven_proxy/api/ai/sandbox_network":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		err := handleSandboxNetwork(w, r, aiSvc)
		if r.Method == http.MethodPut || r.Method == http.MethodPost {
			status := "success"
			if err != nil {
				status = "failure"
			}
			g.appendAudit(meta, "ai_sandbox_network", status, map[string]any{"method": r.Method}, err)
		}
		return

	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/default_permission":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body struct {
			PermissionType string `json:"permission_type"`
		}
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}

		permissionType := strings.ToLower(strings.TrimSpace(body.PermissionType))
		activeRunCount := aiSvc.ActiveRunCount(strings.TrimSpace(meta.EndpointID))
		aiUpdate := &settingsAIUpdateView{
			ApplyScope:     "future_threads",
			ActiveRunCount: activeRunCount,
		}
		auditDetail := map[string]any{
			"permission_type":     permissionType,
			"ai_apply_scope":      aiUpdate.ApplyScope,
			"ai_active_run_count": activeRunCount,
		}
		var updated *config.Config
		persist := func(next *config.AIConfig) error {
			cfg, err := g.updateConfigLocked(func(c *config.Config) error {
				c.AI = next
				return nil
			})
			if err != nil {
				return err
			}
			updated = cfg
			return nil
		}
		if err := aiSvc.SetDefaultPermissionType(permissionType, persist); err != nil {
			g.appendAudit(meta, "ai_default_permission_update", "failure", auditDetail, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "ai_default_permission_update", "success", auditDetail, nil)
		writeJSON(w, http.StatusOK, apiResp{
			OK: true,
			Data: settingsUpdateView{
				Settings: g.toSettingsView(updated, aiSvc, meta),
				AIUpdate: aiUpdate,
			},
		})
		return

	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/computer_use":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body struct {
			Enabled *bool `json:"enabled"`
		}
		if err := dec.Decode(&body); err != nil || body.Enabled == nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		enabled := *body.Enabled
		var updated *config.Config
		persist := func(next *config.AIConfig) error {
			cfg, err := g.updateConfigLocked(func(c *config.Config) error {
				c.AI = next
				return nil
			})
			if err != nil {
				return err
			}
			updated = cfg
			return nil
		}
		if err := aiSvc.SetComputerUseEnabled(enabled, persist); err != nil {
			g.appendAudit(meta, "ai_computer_use_update", "failure", map[string]any{"enabled": enabled}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "ai_computer_use_update", "success", map[string]any{"enabled": enabled}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: settingsUpdateView{Settings: g.toSettingsView(updated, aiSvc, meta)}})
		return

	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/model_catalog_auto_update":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body struct {
			Enabled *bool `json:"enabled"`
		}
		if err := dec.Decode(&body); err != nil || body.Enabled == nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		enabled := *body.Enabled
		var updated *config.Config
		persist := func(next *config.AIConfig) error {
			cfg, err := g.updateConfigLocked(func(c *config.Config) error {
				c.AI = next
				return nil
			})
			if err != nil {
				return err
			}
			updated = cfg
			return nil
		}
		if err := aiSvc.SetAutoUpdateModelCatalog(enabled, persist); err != nil {
			g.appendAudit(meta, "ai_model_catalog_auto_update", "failure", map[string]any{"enabled": enabled}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "ai_model_catalog_auto_update", "success", map[string]any{"enabled": enabled}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: settingsUpdateView{Settings: g.toSettingsView(updated, aiSvc, meta)}})
		return

	case (r.Method == http.MethodGet || r.Method == http.MethodPost) && r.URL.Path == "/_redeven_proxy/api/ai/computer/managed/profiles":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var body struct {
			Name string `json:"name"`
		}
		if r.Method == http.MethodPost {
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
			dec.DisallowUnknownFields()
			if dec.Decode(&body) != nil || strings.TrimSpace(body.Name) == "" || dec.Decode(&struct{}{}) != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
		}
		profiles, err := aiSvc.ManagedBrowserProfiles(r.Context(), meta, body.Name)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "managed_browser_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: profiles})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/managed/lifecycle":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var input struct {
			ProfileID string `json:"profile_id"`
			Action    string `json:"action"`
		}
		if !decodeBrowserRequest(w, r, 1024, &input) {
			return
		}
		profiles, err := aiSvc.ManageBrowserProfile(r.Context(), meta, input.ProfileID, input.Action)
		if err != nil {
			code := "managed_browser_unavailable"
			if ai.IsManagedBrowserInUse(err) {
				code = "managed_browser_in_use"
			}
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: code})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: profiles})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/computer/managed/tabs":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		tabs, err := aiSvc.ManagedBrowserTabs(r.Context(), meta, r.URL.Query().Get("profile_id"))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "managed_browser_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: tabs})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/extension/setup":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var input struct {
			InstallationID string `json:"installation_id"`
		}
		if !decodeBrowserRequest(w, r, 1024, &input) {
			return
		}
		setup, err := aiSvc.SetupComputerExtension(r.Context(), meta, input.InstallationID)
		if err != nil {
			g.writeComputerExtensionFailure(w, err, "prepare")
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: setup})
		return
	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/extension/open":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var input struct {
			Action         string `json:"action"`
			InstallationID string `json:"installation_id"`
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
		dec.DisallowUnknownFields()
		if dec.Decode(&input) != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid_request"})
			return
		}
		if err := aiSvc.OpenComputerExtension(r.Context(), meta, input.Action, input.InstallationID); err != nil {
			g.writeComputerExtensionFailure(w, err, "open")
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true})
		return
	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/computer/extension/status":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		profiles, err := aiSvc.ComputerExtensionConnectionStatus(r.Context(), meta)
		if err != nil {
			g.writeComputerExtensionFailure(w, err, "check")
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: profiles})
		return
	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/computer/extension/tabs":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		tabs, err := aiSvc.ComputerExtensionTabs(r.Context(), meta, r.URL.Query().Get("profile_id"))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "browser_tabs_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: tabs})
		return

	case (r.Method == http.MethodGet || r.Method == http.MethodPut || r.Method == http.MethodPost) && r.URL.Path == "/_redeven_proxy/api/ai/computer/managed/browser":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		if r.Method == http.MethodGet {
			status, err := aiSvc.ComputerBrowserInstallation(r.Context(), meta)
			if err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "browser_installer_unavailable"})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
			return
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 360*1024))
		dec.DisallowUnknownFields()
		if r.Method == http.MethodPut {
			var body struct {
				Enabled *bool `json:"enabled"`
			}
			if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF || body.Enabled == nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			status, err := aiSvc.SetComputerBrowserEnabled(r.Context(), meta, *body.Enabled)
			if err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "browser_settings_failed"})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
			return
		}
		var body ai.ComputerBrowserInstallRequest
		if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		status, err := aiSvc.InstallComputerBrowser(r.Context(), meta, body)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "browser_installation_failed"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
		return
	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/computer/environment":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		environment, err := aiSvc.ComputerEnvironment(r.Context(), meta)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "computer_environment_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: environment})
		return
	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/desktop/verify":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
		var body map[string]json.RawMessage
		if dec.Decode(&body) != nil || body == nil || len(body) != 0 || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		result, err := aiSvc.VerifyComputerDesktop(r.Context(), meta)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "computer_desktop_verification_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: result})
		return
	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/candidates":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var body struct {
			ThreadID string `json:"thread_id"`
			CDPURL   string `json:"cdp_url"`
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384))
		dec.DisallowUnknownFields()
		if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		inventory, err := aiSvc.ComputerBrowserCandidates(r.Context(), meta, body.ThreadID, body.CDPURL)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "browser_tabs_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: inventory})
		return
	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/computer/candidates":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		query := r.URL.Query()
		if values, ok := query["browser_source"]; ok && (len(values) != 1 || values[0] != "system") {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid browser source"})
			return
		}
		inventory, err := aiSvc.ComputerCandidates(r.Context(), meta, query.Get("thread_id"), query.Get("browser_source"))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "computer_targets_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: inventory})
		return
	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/reveal":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var body struct {
			ThreadID string `json:"thread_id"`
			TargetID string `json:"target_id"`
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		dec.DisallowUnknownFields()
		if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := aiSvc.RevealComputerTarget(r.Context(), meta, body.ThreadID, body.TargetID); err != nil {
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "computer_reveal_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true})
		return
	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/select":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var body struct {
			ThreadID     string `json:"thread_id"`
			CandidateRef string `json:"candidate_ref"`
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		dec.DisallowUnknownFields()
		if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		target, err := aiSvc.SelectComputerCandidate(r.Context(), meta, body.ThreadID, body.CandidateRef)
		if err != nil {
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "computer_target_selection_failed", ErrorCode: ai.ComputerSelectionErrorCode(err)})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: target})
		return
	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/computer/targets":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		targets, err := aiSvc.ListComputerTargets(r.Context(), meta)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "computer_targets_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: targets})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/tabs":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var body struct {
			CDPURL string `json:"cdp_url"`
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		dec.DisallowUnknownFields()
		if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		tabs, err := aiSvc.ComputerBrowserTabs(r.Context(), meta, body.CDPURL)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "browser_tabs_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: tabs})
		return

	case (r.Method == http.MethodGet || r.Method == http.MethodPut) && r.URL.Path == "/_redeven_proxy/api/ai/computer/access":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		threadID := strings.TrimSpace(r.URL.Query().Get("thread_id"))
		if r.Method == http.MethodPut {
			var access ai.ComputerAccess
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768))
			dec.DisallowUnknownFields()
			if dec.Decode(&access) != nil || dec.Decode(&struct{}{}) != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := aiSvc.SetComputerAccess(r.Context(), meta, threadID, access); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "computer_access_update_failed"})
				return
			}
		}
		access, err := aiSvc.ComputerAccess(r.Context(), meta, threadID)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "computer_access_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: access})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/computer/target":
		meta, ok := g.requirePermission(w, r, requiredPermissionRead)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		target, err := aiSvc.ComputerTarget(r.Context(), meta, r.URL.Query().Get("thread_id"))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "computer_target_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]string{"target_id": target}})
		return
	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/computer/target":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var body struct {
			ThreadID string `json:"thread_id"`
			TargetID string `json:"target_id"`
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		dec.DisallowUnknownFields()
		if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := aiSvc.SelectComputerTarget(r.Context(), meta, body.ThreadID, body.TargetID); err != nil {
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "computer_target_selection_failed", ErrorCode: ai.ComputerSelectionErrorCode(err)})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/disconnect":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var body struct {
			TargetID string `json:"target_id"`
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		dec.DisallowUnknownFields()
		if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := aiSvc.DisconnectComputerBrowser(r.Context(), meta, body.TargetID); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "browser_disconnect_failed"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/connect":
		meta, ok := g.requirePermission(w, r, requiredPermissionWrite)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384))
		dec.DisallowUnknownFields()
		var body ai.ComputerBrowserConnection
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid browser connection"})
			return
		}
		if dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		target, err := aiSvc.ConnectComputerBrowser(r.Context(), meta, body)
		if err != nil {
			g.appendAudit(meta, "ai_computer_browser_connect", "failure", map[string]any{"target_kind": target.Kind}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "ai_computer_browser_connect", "success", map[string]any{"target_id": target.ID}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: target})
		return

	case strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/auth/chatgpt"):
		g.handleChatGPTAuth(w, r)
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/model-profile":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		data, status, err := g.modelFileRequest(aiSvc, r.Body, localAuthCapabilities(meta).OpenAIChatGPT.Available)
		if err != nil {
			writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
			return
		}
		if status == http.StatusCreated {
			g.appendAudit(meta, "ai_model_profile_apply", "success", nil, nil)
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: data})
		return
	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/provider_bundle":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		if g.secrets == nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "secrets store not ready"})
			return
		}
		type keyPatch struct {
			ProviderID string  `json:"provider_id"`
			APIKey     *string `json:"api_key"`
		}
		type reqBody struct {
			AuthSchemaVersion int                   `json:"auth_schema_version,omitempty"`
			ModelProfile      config.AIModelProfile `json:"model_profile"`

			ProviderAPIKeyPatches       []keyPatch `json:"provider_api_key_patches,omitempty"`
			WebSearchProviderKeyPatches []keyPatch `json:"web_search_provider_key_patches,omitempty"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body reqBody
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}

		modelProfile := body.ModelProfile
		g.modelWriteMu.Lock()
		defer g.modelWriteMu.Unlock()
		if err := modelProfile.Validate(); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: fmt.Sprintf("invalid ai model profile: %s", err.Error())})
			return
		}
		previous, err := g.loadConfigLocked()
		if err != nil {
			writeJSON(w, 500, apiResp{OK: false, Error: "configuration unavailable"})
			return
		}
		needsAuthContract := false
		for _, p := range modelProfile.Providers {
			needsAuthContract = needsAuthContract || p.EffectiveAuthMethod() == config.AIAuthChatGPT
		}
		if previous.AI != nil {
			for _, p := range previous.AI.Providers {
				needsAuthContract = needsAuthContract || p.EffectiveAuthMethod() == config.AIAuthChatGPT
			}
		}
		if !localAuthCapabilities(meta).OpenAIChatGPT.Available && !preservesChatGPTBindings(previous.AI, modelProfile) {
			writeJSON(w, 403, apiResp{OK: false, Error: "ChatGPT authentication must be managed on this device.", ErrorCode: "chatgpt_local_only"})
			return
		}
		if body.AuthSchemaVersion != 0 && body.AuthSchemaVersion != 1 || needsAuthContract && body.AuthSchemaVersion != 1 {
			writeJSON(w, 409, apiResp{OK: false, Error: "Update this client before saving ChatGPT authentication.", ErrorCode: "auth_client_update_required"})
			return
		}
		providerIDs := make(map[string]struct{}, len(modelProfile.Providers))
		for i := range modelProfile.Providers {
			id := strings.TrimSpace(modelProfile.Providers[i].ID)
			if id != "" {
				providerIDs[id] = struct{}{}
			}
		}

		aiKeyPatches := make([]settings.AIProviderAPIKeyPatch, 0, len(body.ProviderAPIKeyPatches))
		webSearchKeyPatches := make([]settings.WebSearchProviderAPIKeyPatch, 0, len(body.WebSearchProviderKeyPatches))
		for i := range body.ProviderAPIKeyPatches {
			p := body.ProviderAPIKeyPatches[i]
			id := strings.TrimSpace(p.ProviderID)
			if _, ok := providerIDs[id]; id == "" || !ok {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid provider_api_key_patches.provider_id"})
				return
			}
			var key *string
			if p.APIKey != nil {
				v := strings.TrimSpace(*p.APIKey)
				if v == "" {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing api key"})
					return
				}
				key = &v
			}
			aiKeyPatches = append(aiKeyPatches, settings.AIProviderAPIKeyPatch{ProviderID: id, APIKey: key})
		}
		for i := range body.WebSearchProviderKeyPatches {
			p := body.WebSearchProviderKeyPatches[i]
			id := strings.TrimSpace(p.ProviderID)
			if _, ok := providerIDs[id]; id == "" || !ok {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid web_search_provider_key_patches.provider_id"})
				return
			}
			var key *string
			if p.APIKey != nil {
				v := strings.TrimSpace(*p.APIKey)
				if v == "" {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing web search api key"})
					return
				}
				key = &v
			}
			webSearchKeyPatches = append(webSearchKeyPatches, settings.WebSearchProviderAPIKeyPatch{ProviderID: id, APIKey: key})
		}
		var cleanupErr error
		protectedProviders := slices.Clone(modelProfile.Providers)
		if previous.AI != nil {
			for id := range previous.AI.RetiredModelBindings {
				providerIDs[id] = struct{}{}
				protectedProviders = append(protectedProviders, config.AIProvider{ID: id})
			}
		}
		if previous.AI != nil && previous.AI.PreviousModels != nil {
			for _, p := range previous.AI.PreviousModels.Providers {
				providerIDs[p.ID] = struct{}{}
				protectedProviders = append(protectedProviders, p)
			}
		}
		aiKeyPatches, cleanupErr = appendProviderSecretCleanupPatches(g.secrets, providerIDs, aiKeyPatches)
		if cleanupErr != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: cleanupErr.Error()})
			return
		}
		webSearchKeyPatches, cleanupErr = appendWebSearchSecretCleanupPatches(g.secrets, protectedProviders, webSearchKeyPatches)
		if cleanupErr != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: cleanupErr.Error()})
			return
		}

		activeRunCount := aiSvc.ActiveRunCount(strings.TrimSpace(meta.EndpointID))
		aiUpdate := &settingsAIUpdateView{
			ApplyScope:     "future_runs",
			ActiveRunCount: activeRunCount,
		}
		auditDetail := map[string]any{
			"ai_updated":           true,
			"provider_key_count":   len(aiKeyPatches),
			"web_search_key_count": len(webSearchKeyPatches),
			"ai_apply_scope":       aiUpdate.ApplyScope,
			"ai_active_run_count":  activeRunCount,
		}

		updated, saveErr := g.saveAIProviderBundle(aiSvc, modelProfile, aiKeyPatches, webSearchKeyPatches, localAuthCapabilities(meta).OpenAIChatGPT.Available)
		if saveErr != nil {
			status := http.StatusBadRequest
			var bundleErr aiProviderBundleSaveError
			if errors.As(saveErr, &bundleErr) && bundleErr.status != 0 {
				status = bundleErr.status
			}
			g.appendAudit(meta, "ai_provider_bundle_update", "failure", auditDetail, saveErr)
			code := ""
			if errors.Is(saveErr, errChatGPTLocalOnly) {
				code = "chatgpt_local_only"
			}
			writeJSON(w, status, apiResp{OK: false, Error: saveErr.Error(), ErrorCode: code})
			return
		}
		accountSignOuts := g.signOutRemovedAccounts(previous.AI, updated.AI)
		g.appendAudit(meta, "ai_provider_bundle_update", "success", auditDetail, nil)
		writeJSON(w, http.StatusOK, apiResp{
			OK: true,
			Data: settingsUpdateView{
				Settings:        g.toSettingsView(updated, aiSvc, meta),
				AIUpdate:        aiUpdate,
				AccountSignOuts: accountSignOuts,
			},
		})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/provider_keys/status":
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		type reqBody struct {
			ProviderIDs []string `json:"provider_ids"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body reqBody
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		set, err := g.secrets.GetAIProviderAPIKeySet(body.ProviderIDs)
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "failed to load ai provider key status"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"provider_api_key_set": set}})
		return

	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/provider_keys":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		type patch struct {
			ProviderID string  `json:"provider_id"`
			APIKey     *string `json:"api_key"`
		}
		type reqBody struct {
			Patches []patch `json:"patches"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body reqBody
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if len(body.Patches) == 0 {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing patches"})
			return
		}

		converted := make([]settings.AIProviderAPIKeyPatch, 0, len(body.Patches))
		touched := make([]string, 0, len(body.Patches))
		for i := range body.Patches {
			p := body.Patches[i]
			id := strings.TrimSpace(p.ProviderID)
			if id == "" {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid provider_id"})
				return
			}
			var key *string
			if p.APIKey != nil {
				v := strings.TrimSpace(*p.APIKey)
				key = &v
			}
			converted = append(converted, settings.AIProviderAPIKeyPatch{ProviderID: id, APIKey: key})
			touched = append(touched, id)
		}

		if err := g.secrets.ApplyAIProviderAPIKeyPatches(converted); err != nil {
			g.appendAudit(meta, "ai_provider_key_update", "failure", map[string]any{"providers": touched}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		acquireAI()
		if aiSvc != nil {
			aiSvc.RefreshModelCatalogConnections()
		}

		set, err := g.secrets.GetAIProviderAPIKeySet(touched)
		if err != nil {
			g.appendAudit(meta, "ai_provider_key_update", "failure", map[string]any{"providers": touched}, err)
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "failed to load ai provider key status"})
			return
		}

		g.appendAudit(meta, "ai_provider_key_update", "success", map[string]any{"providers": touched}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"provider_api_key_set": set}})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/web_search_provider_keys/status":
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		type reqBody struct {
			ProviderIDs []string `json:"provider_ids"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body reqBody
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		set, err := g.secrets.GetWebSearchProviderAPIKeySet(body.ProviderIDs)
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "failed to load web search provider key status"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"web_search_provider_api_key_set": set}})
		return

	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/web_search_provider_keys":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		type patch struct {
			ProviderID string  `json:"provider_id"`
			APIKey     *string `json:"api_key"`
		}
		type reqBody struct {
			Patches []patch `json:"patches"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body reqBody
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if len(body.Patches) == 0 {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing patches"})
			return
		}

		converted := make([]settings.WebSearchProviderAPIKeyPatch, 0, len(body.Patches))
		touched := make([]string, 0, len(body.Patches))
		for i := range body.Patches {
			p := body.Patches[i]
			id := strings.TrimSpace(p.ProviderID)
			if id == "" {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid provider_id"})
				return
			}
			var key *string
			if p.APIKey != nil {
				v := strings.TrimSpace(*p.APIKey)
				key = &v
			}
			converted = append(converted, settings.WebSearchProviderAPIKeyPatch{ProviderID: id, APIKey: key})
			touched = append(touched, id)
		}

		if err := g.secrets.ApplyWebSearchProviderAPIKeyPatches(converted); err != nil {
			g.appendAudit(meta, "web_search_provider_key_update", "failure", map[string]any{"providers": touched}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}

		set, err := g.secrets.GetWebSearchProviderAPIKeySet(touched)
		if err != nil {
			g.appendAudit(meta, "web_search_provider_key_update", "failure", map[string]any{"providers": touched}, err)
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "failed to load web search provider key status"})
			return
		}

		g.appendAudit(meta, "web_search_provider_key_update", "success", map[string]any{"providers": touched}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"web_search_provider_api_key_set": set}})
		return

	case r.URL.Path == "/_redeven_proxy/api/apps/flower/selection":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		g.handlePluginFlowerSelection(w, r, aiSvc, meta)
		return
	case r.URL.Path == "/_redeven_proxy/api/apps/flower/configuration":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		g.handlePluginFlowerConfiguration(w, r, aiSvc, meta)
		return
	case r.URL.Path == "/_redeven_proxy/api/apps/flower/computer":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		g.handlePluginFlowerComputer(w, r, aiSvc, meta)
		return
	case r.URL.Path == "/_redeven_proxy/api/apps/flower/approval":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		g.handlePluginFlowerApproval(w, r, aiSvc, meta)
		return
	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/model_catalog":
		if _, ok := g.requirePermission(w, r, requiredPermissionAdmin); !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		var body ai.ModelCatalogRequest
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid model catalog request"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid model catalog request"})
			return
		}
		if body.AuthMethod == config.AIAuthChatGPT {
			meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
			if !ok {
				return
			}
			if !localAuthCapabilities(meta).OpenAIChatGPT.Available {
				writeJSON(w, 403, apiResp{OK: false, Error: "ChatGPT sign-in is available only on this device.", ErrorCode: "chatgpt_local_only"})
				return
			}
			if body.Type != "openai" || body.APIKey != "" || body.BaseURL != "" && strings.TrimRight(body.BaseURL, "/") != "https://api.openai.com/v1" {
				writeJSON(w, 400, apiResp{OK: false, Error: "ChatGPT requires the public OpenAI Responses endpoint."})
				return
			}
		}
		out, err := aiSvc.DiscoverModelCatalog(r.Context(), body)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, apiResp{OK: false, Error: err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/models":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		query := r.URL.Query()
		baseline := query.Get("mode") == "baseline"
		if r.URL.RawQuery != "" && (!baseline || len(query) != 1 || len(query["mode"]) != 1 || r.URL.RawQuery != "mode=baseline") {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid model directory mode"})
			return
		}
		var models *ai.ModelsResponse
		var err error
		if baseline {
			models, err = aiSvc.ListModelsBaselineForSession(r.Context(), meta)
		} else {
			models, err = aiSvc.ListModelsForSession(r.Context(), meta)
		}
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: models})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/flower/stream":
		meta, ok := g.requirePermission(w, r, requiredPermissionRead)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		serveAIFlowerLiveStream(w, r, aiSvc, meta)
		return

	case (r.Method == http.MethodGet || r.Method == http.MethodPut) && r.URL.Path == "/_redeven_proxy/api/ai/global_rules":
		permission := requiredPermissionRead
		if r.Method == http.MethodPut {
			permission = requiredPermissionFull
		}
		meta, ok := g.requirePermission(w, r, permission)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var doc ai.GlobalRulesDocument
		var err error
		if r.Method == http.MethodGet {
			doc, err = aiSvc.GlobalRules(meta)
		} else {
			var input struct {
				Text     *string `json:"text"`
				Revision string  `json:"revision"`
			}
			decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10))
			decoder.DisallowUnknownFields()
			if decoder.Decode(&input) != nil || decoder.Decode(&struct{}{}) != io.EOF || input.Text == nil || input.Revision == "" {
				writeJSON(w, 400, apiResp{OK: false, Error: "invalid global rules document"})
				return
			}
			doc, err = aiSvc.SaveGlobalRules(meta, input.Revision, *input.Text)
		}
		if err != nil {
			status := http.StatusBadRequest
			if errors.Is(err, ai.ErrGlobalRulesConflict) {
				status = http.StatusConflict
			}
			writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
			return
		}
		writeJSON(w, 200, apiResp{OK: true, Data: doc})
		return

	case (r.Method == http.MethodGet || r.Method == http.MethodPatch) && r.URL.Path == "/_redeven_proxy/api/ai/conversation_preferences":
		permission := requiredPermissionRead
		if r.Method == http.MethodPatch {
			permission = requiredPermissionFull
		}
		meta, ok := g.requirePermission(w, r, permission)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		if r.Method == http.MethodGet {
			preferences, err := aiSvc.GetConversationPreferences(r.Context(), meta)
			if err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: preferences})
			return
		}
		var patch ai.ConversationPreferencePatch
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		if err := dec.Decode(&patch); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		preferences, err := aiSvc.PatchConversationPreferences(r.Context(), meta, patch)
		if err != nil {
			status := http.StatusBadRequest
			if errors.Is(err, threadstore.ErrConversationPreferenceConflict) {
				status = http.StatusConflict
			}
			g.appendAudit(meta, "ai_conversation_preferences_update", "failure", nil, err)
			writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "ai_conversation_preferences_update", "success", nil, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: preferences})
		return

	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/current_model":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		if !aiSvc.EnabledForSession(meta) {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "ai not configured"})
			return
		}

		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body struct {
			ModelID string `json:"model_id"`
		}
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		modelID := strings.TrimSpace(body.ModelID)
		if modelID == "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing model_id"})
			return
		}

		persist := func(next *config.AIConfig) error {
			_, err := g.updateConfigLocked(func(c *config.Config) error {
				if c.AI == nil {
					return errors.New("ai not configured")
				}
				c.AI = next
				return nil
			})
			return err
		}

		if err := aiSvc.SetCurrentModelForSession(r.Context(), meta, modelID, persist); err != nil {
			g.appendAudit(meta, "ai_current_model_update", "failure", map[string]any{"model_id": modelID}, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		models, err := aiSvc.ListModelsForSession(r.Context(), meta)
		if err != nil {
			g.appendAudit(meta, "ai_current_model_update", "failure", map[string]any{"model_id": modelID}, err)
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: err.Error()})
			return
		}
		g.appendAudit(meta, "ai_current_model_update", "success", map[string]any{"model_id": modelID}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: models})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/validate_working_dir":
		_, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body struct {
			WorkingDir string `json:"working_dir"`
		}
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		cleaned, err := aiSvc.ValidateWorkingDir(body.WorkingDir)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"working_dir": cleaned}})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/terminal-sharing":
		meta, ok := g.requirePermission(w, r, requiredPermissionReadExecute)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var req ai.TerminalSharingRequest
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
		dec.DisallowUnknownFields()
		if dec.Decode(&req) != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid terminal sharing request"})
			return
		}
		data, err := aiSvc.TerminalSharing(r.Context(), meta, req)
		if err != nil {
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "terminal sharing unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: data})
		return
	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/threads":
		meta, ok := g.requirePermission(w, r, requiredPermissionRead)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}

		limit := 50
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			if v, err := strconv.Atoi(raw); err == nil {
				limit = v
			}
		}
		cursor := strings.TrimSpace(r.URL.Query().Get("cursor"))

		out, err := aiSvc.ListThreads(r.Context(), meta, limit, cursor)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		view, err := g.buildAIListThreadsView(r.Context(), meta, out)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/thread-goal":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		var body ai.ThreadGoalRequest
		if err := decoder.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := decoder.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		result, current, err := aiSvc.ManageThreadGoal(r.Context(), meta, body)
		if err != nil {
			code := ""
			status := aiThreadActionHTTPStatus(err)
			if errors.Is(err, ai.ErrFlowerStorageRestored) {
				code = "AI_STORAGE_RESTORED"
			}
			if errors.Is(err, ai.ErrThreadGoalOutcomeUnknown) {
				code, status = ai.ThreadGoalOutcomeUnknownErrorCode, http.StatusServiceUnavailable
			}
			writeJSON(w, status, apiResp{OK: false, Error: err.Error(), ErrorCode: code})
			return
		}
		public, err := aiSvc.MarshalFlowerHistoryCurrent(r.Context(), meta, current.ThreadID.String())
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: err.Error(), ErrorCode: ai.ThreadGoalOutcomeUnknownErrorCode})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"client_request_id": body.ClientRequestID, "thread_id": current.ThreadID, "current": public, "goal": result.Goal, "conflict": result.Conflict, "replayed": result.Replayed}})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/threads":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body ai.CreateThreadRequest
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}

		th, err := aiSvc.CreateThreadWithOptions(r.Context(), meta, body)
		if err != nil {
			status := http.StatusBadRequest
			if errors.Is(err, tessiven.ErrFlowerThreadBusy) {
				status = http.StatusConflict
			}
			writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
			return
		}
		view, err := g.buildAIThreadEnvelope(r.Context(), meta, th)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
			return
		}
		view.ClientRequestID = strings.TrimSpace(body.ClientRequestID)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/storage-generation":
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]string{"storage_generation": aiSvc.StorageGeneration()}})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/computer/input":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var request ai.ComputerUserInput
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768))
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&request); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid computer control request"})
			return
		}
		if err := decoder.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid computer control request"})
			return
		}
		// Input may contain passwords. Never echo, audit or log the body or raw
		// helper errors. These user-only pixels are not model attachments.
		if err := aiSvc.InputComputerControl(r.Context(), meta, request); err != nil {
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "computer control unavailable", ErrorCode: ai.ComputerControlErrorCode(err)})
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, apiResp{OK: true})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/computer/private-frame":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		query := r.URL.Query()
		revision, _ := strconv.ParseUint(query.Get("viewer_revision"), 10, 64)
		body, err := aiSvc.ReadPrivateComputerFrame(r.Context(), meta, ai.ComputerPrivateFrameRequest{ObserverID: query.Get("observer_id"), ViewerRevision: revision, ThreadID: query.Get("thread_id"), InteractionID: query.Get("interaction_id"), FrameID: query.Get("frame_id")})
		w.Header().Set("Cache-Control", "no-store")
		if err != nil {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "private computer frame unavailable"})
			return
		}
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body)
		return

	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/computer/view":
		meta, ok := g.requirePermission(w, r, requiredPermissionRead)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		var request ai.ComputerViewerRequest
		decoder := json.NewDecoder(io.LimitReader(r.Body, 4096))
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&request); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid computer viewer request"})
			return
		}
		if err := aiSvc.SetComputerViewer(r.Context(), meta, request); err != nil {
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "computer viewer unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true})
		return

	case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/threads/") && strings.Contains(r.URL.Path, "/computer-media/"):
		meta, ok := g.requirePermission(w, r, requiredPermissionRead)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		const prefix = "/_redeven_proxy/api/ai/threads/"
		rest := strings.TrimPrefix(r.URL.Path, prefix)
		parts := strings.Split(strings.TrimPrefix(rest, "/"), "/computer-media/")
		if len(parts) != 2 || strings.TrimSpace(parts[0]) == "" || strings.TrimSpace(parts[1]) == "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid computer media reference"})
			return
		}
		threadID, mediaPath := strings.TrimSpace(parts[0]), strings.Trim(strings.TrimSpace(parts[1]), "/")
		mediaParts := strings.Split(mediaPath, "/")
		if len(mediaParts) != 2 || strings.TrimSpace(mediaParts[0]) == "" || strings.TrimSpace(mediaParts[1]) == "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid computer media reference"})
			return
		}

		resourceRef := "computer://" + mediaParts[0] + "/" + mediaParts[1]
		body, err := aiSvc.ResolveTargetToolAttachmentForThread(r.Context(), meta, threadID, mediaParts[0], resourceRef)
		if err != nil {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "computer frame is unavailable"})
			return
		}
		digest := fmt.Sprintf("%x", sha256.Sum256(body))
		if digest != mediaParts[1] {
			writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "computer frame digest mismatch"})
			return
		}
		mime := "image/png"
		if strings.HasPrefix(mediaParts[0], "macos-window-") && http.DetectContentType(body) == "image/jpeg" {
			mime = "image/jpeg"
		}
		w.Header().Set("Content-Type", mime)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("ETag", `"`+digest+`"`)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body)
		return
	case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/threads/") && strings.Contains(r.URL.Path, "/tool-media/"):
		meta, ok := g.requirePermission(w, r, requiredPermissionRead)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		rest := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/ai/threads/")
		parts := strings.Split(rest, "/tool-media/")
		if len(parts) != 2 || strings.TrimSpace(parts[0]) == "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid tool media reference"})
			return
		}
		resourceRef := "image://" + parts[1]
		if strings.HasPrefix(parts[1], "locator/") {
			resourceRef = "media:v1:" + strings.TrimPrefix(parts[1], "locator/")
		}
		body, mimeType, err := aiSvc.ResolveToolImageForItem(r.Context(), meta, parts[0], r.URL.Query().Get("item_id"), resourceRef)
		if err != nil {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "tool image is unavailable"})
			return
		}
		w.Header().Set("Content-Type", mimeType)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("ETag", `"`+fmt.Sprintf("%x", sha256.Sum256(body))+`"`)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body)
		return
	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/turns":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		if !aiSvc.EnabledForSession(meta) {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "ai not configured"})
			return
		}
		body, err := decodeAIUserTurnRequest(r.Body)
		if err != nil || body.Create == nil || strings.TrimSpace(body.ThreadID) != "" || strings.TrimSpace(body.ClientRequestID) != "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		stagingScopeID, stagingCapability, headerErr := optionalUploadStagingHeaders(r)
		if headerErr != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "upload staging authorization is required"})
			return
		}
		if strings.TrimSpace(body.StagingScopeID) != stagingScopeID {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "upload staging scope mismatch"})
			return
		}
		body.StagingCapability = stagingCapability
		resp, err := aiSvc.SendUserTurn(r.Context(), meta, body)
		if err != nil {
			writeAIUserTurnError(w, err)
			return
		}
		g.appendAudit(meta, "ai_thread_turn", "accepted", map[string]any{
			"thread_id": strings.TrimSpace(resp.ThreadID),
			"run_id":    strings.TrimSpace(resp.RunID),
			"kind":      strings.TrimSpace(resp.Kind),
			"model":     strings.TrimSpace(body.Model),
		}, nil)
		writeJSON(w, http.StatusAccepted, apiResp{OK: true, Data: resp})
		return

	case strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/threads/"):
		rest := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/ai/threads/")
		rest = strings.TrimPrefix(rest, "/")
		if rest == "" {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}
		parts := strings.Split(rest, "/")
		threadID := strings.TrimSpace(parts[0])
		action := ""
		if len(parts) > 1 {
			action = strings.TrimSpace(parts[1])
		}

		if threadID == "" {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}

		if action == "side" {
			if parts[0] != threadID || parts[1] != action || r.URL.EscapedPath() != "/_redeven_proxy/api/ai/threads/"+rest {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				return
			}
			if len(parts) == 2 && r.Method == http.MethodGet {
				meta, ok := g.requirePermission(w, r, requiredPermissionRead)
				if !ok || !g.requireAIService(w, aiSvc) {
					return
				}
				limit, cursor, err := parseSidePageQuery(r.URL.RawQuery)
				if err != nil {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
					return
				}
				page, err := aiSvc.ListSideThreads(r.Context(), meta, threadID, limit, cursor)
				if err != nil {
					writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "side conversations unavailable"})
					return
				}
				view, err := g.buildAIListThreadsView(r.Context(), meta, page)
				if err != nil {
					writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "side conversation read state unavailable"})
					return
				}
				writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
				return
			}
			revisionRead := len(parts) == 4 && parts[3] == "message-edit" && r.Method == http.MethodGet
			if r.URL.RawQuery != "" && r.Method != http.MethodDelete && !revisionRead {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "unexpected side conversation query"})
				return
			}
			if len(parts) == 3 && parts[2] == "deletion" {
				meta, ok := g.requirePermission(w, r, requiredPermissionFull)
				if !ok || !g.requireAIService(w, aiSvc) {
					return
				}
				switch r.Method {
				case http.MethodGet:
					review, err := aiSvc.ReviewSideFamilyDeletion(r.Context(), meta, threadID)
					if err != nil {
						writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "deletion scope unavailable"})
						return
					}
					writeJSON(w, http.StatusOK, apiResp{OK: true, Data: review})
				case http.MethodPost:
					var body struct {
						Scope string `json:"scope"`
					}
					dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
					dec.DisallowUnknownFields()
					if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF || len(body.Scope) != 64 {
						writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid deletion scope"})
						return
					}
					if err := aiSvc.DeleteSideFamily(r.Context(), meta, threadID, body.Scope); err != nil {
						writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "could not delete the confirmed conversation scope", ErrorCode: "SIDE_DELETE_REVIEW_REQUIRED"})
						return
					}
					g.appendAudit(meta, "ai_thread_delete", "success", map[string]any{"thread_id": threadID}, nil)
					writeJSON(w, http.StatusOK, apiResp{OK: true})
				default:
					writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				}
				return
			}
			if len(parts) == 3 && parts[2] == "start" && r.Method == http.MethodPost {
				meta, ok := g.requirePermission(w, r, requiredPermissionFull)
				if !ok || !g.requireAIService(w, aiSvc) {
					return
				}
				if !aiSvc.EnabledForSession(meta) {
					writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "ai not configured"})
					return
				}
				dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20))
				dec.DisallowUnknownFields()
				var body ai.StartSideTurnRequest
				if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid side turn"})
					return
				}
				scope, capability, err := optionalUploadStagingHeaders(r)
				if err != nil || scope != body.StagingScopeID {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "upload staging scope mismatch"})
					return
				}
				body.StagingCapability = capability
				ack, err := aiSvc.StartSideTurn(r.Context(), meta, threadID, body)
				if err != nil {
					writeAIUserTurnError(w, err)
					return
				}
				g.appendAudit(meta, "ai_side_turn", "accepted", map[string]any{"parent_id": threadID, "thread_id": ack.ThreadID, "run_id": ack.RunID}, nil)
				writeJSON(w, http.StatusAccepted, apiResp{OK: true, Data: ack.SideAdmission(threadID)})
				return
			}
			if len(parts) < 3 || len(parts) > 4 || parts[2] == "" || parts[2] == "start" || parts[2] == "deletion" {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				return
			}
			child := parts[2]
			action = ""
			if len(parts) == 4 {
				action = parts[3]
				if action == "" {
					writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
					return
				}
			}
			permission := requiredPermissionRead
			switch {
			case (action == "" || action == "stream") && r.Method == http.MethodGet:
			case r.Method == http.MethodPost && (action == "reading-page" || action == "reading-locate" || action == "reading-details"):
			case r.Method == http.MethodPost && (action == "activity-structure" || action == "activity-field" || action == "activity-value"):
			case r.Method == http.MethodPost && (action == "history" || action == "history-page" || action == "history-release" || action == "history-item" || action == "history-body" || action == "turn-error" || action == "read"):
			case action == "message-edit" && (r.Method == http.MethodGet || r.Method == http.MethodPost):
				permission = requiredPermissionFull
			case (action == "" && r.Method == http.MethodDelete) || (r.Method == http.MethodPost && (action == "turns" || action == "cancel" || action == "retry" || action == "resume" || action == "reading-controls")):
				permission = requiredPermissionFull
			default:
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				return
			}
			meta, ok := g.requirePermission(w, r, permission)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			if r.Method == http.MethodDelete {
				force, err := parseThreadDeleteForceQuery(r.URL.RawQuery)
				if err != nil {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid delete query"})
					return
				}
				if err := aiSvc.DeleteSideConversation(r.Context(), meta, threadID, child, force); err != nil {
					writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "side conversation unavailable"})
					return
				}
				g.appendAudit(meta, "ai_thread_delete", "success", map[string]any{"thread_id": child, "parent_id": threadID}, nil)
				writeJSON(w, http.StatusOK, apiResp{OK: true})
				return
			}
			bound, err := aiSvc.OpenSideThread(r.Context(), meta, threadID, child)
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "side conversation unavailable"})
				return
			}
			r = r.WithContext(bound)
			if action == "retry" {
				var expected ai.ResumeThreadRequest
				if err := decodeStrictJSON(http.MaxBytesReader(w, r.Body, 4096), &expected); err != nil || expected.TurnID == "" || expected.RunID == "" || expected.ExpectedSettingsRevision != nil {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid retry target"})
					return
				}
				result, err := aiSvc.RetryThreadExecution(bound, meta, child, expected)
				if err != nil {
					writeFlowerRetryError(w, err)
					return
				}
				writeJSON(w, http.StatusOK, apiResp{OK: true, Data: result})
				return
			}
			if action == "cancel" {
				var body ai.StopThreadRequest
				if err := decodeStrictJSON(http.MaxBytesReader(w, r.Body, 64<<10), &body); err != nil {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid side stop request"})
					return
				}
				resp, err := aiSvc.StopThread(bound, meta, child, body)
				g.writeAIStopReceipt(w, meta, child, resp, err)
				return
			}
			if action == "stream" {
				if r.URL.RawQuery != "" || r.URL.ForceQuery {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "unexpected stream query"})
					return
				}
				serveAIFlowerLiveStream(w, r, aiSvc, meta)
				return
			}
			threadID = child
			parts = parts[2:]
		}

		switch {

		case action == "commands" && len(parts) == 2 && r.Method == http.MethodGet:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			commands, err := aiSvc.RunningCommands(r.Context(), meta, threadID)
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "commands unavailable"})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: commands})
			return
		case action == "commands" && len(parts) == 4 && parts[2] != "" && parts[3] != "" && r.Method == http.MethodDelete:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			_, err := aiSvc.TerminateTerminalProcess(r.Context(), meta, parts[2], parts[3], threadID)
			if err != nil {
				g.appendAudit(meta, "ai_terminal_process_terminate", "failure", terminalProcessAuditDetail(parts[3], nil), err)
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "command stop unconfirmed"})
				return
			}
			g.appendAudit(meta, "ai_terminal_process_terminate", "success", terminalProcessAuditDetail(parts[3], nil), nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true})
			return
		case action == "task-materials" && len(parts) == 2 && r.Method == http.MethodGet:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			page, err := aiSvc.GetTaskMaterials(r.Context(), meta, threadID, r.URL.Query().Get("cursor"))
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: page})
			return
		case action == "task-files" && len(parts) == 2 && (r.Method == http.MethodGet || r.Method == http.MethodDelete):
			permission := requiredPermissionRead
			if r.Method == http.MethodDelete {
				permission = requiredPermissionFull
			}
			meta, ok := g.requirePermission(w, r, permission)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			if r.Method == http.MethodDelete {
				err := aiSvc.CleanTaskFiles(r.Context(), meta, threadID)
				g.storageMu.Lock()
				if g.storageInspector != nil {
					g.storageInspector.Invalidate()
				}
				g.storageMu.Unlock()
				if errors.Is(err, ai.ErrThreadBusy) {
					writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "working files are in use", ErrorCode: "TASK_FILES_IN_USE"})
					return
				}
				if err != nil {
					writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
					return
				}
				writeJSON(w, http.StatusOK, apiResp{OK: true})
				return
			}
			files, err := aiSvc.GetTaskFiles(r.Context(), meta, threadID, r.URL.Query().Get("cursor"))
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: files})
			return
		case (action == "task-file-download" || action == "task-file-content") && len(parts) == 2 && r.Method == http.MethodGet:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			serveFlowerTaskFile(w, r, aiSvc, meta, threadID, action == "task-file-content")
			return

		case (action == "reading-page" || action == "reading-controls" || action == "reading-locate" || action == "reading-details" || action == "reading-children" || action == "reading-stop-scope") && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			switch action {
			case "reading-controls":
				serveFlowerNodeRead(w, r, meta, threadID, aiSvc.GetFlowerControlPage)
			case "reading-children":
				serveFlowerNodeRead(w, r, meta, threadID, aiSvc.GetFlowerChildPage)
			case "reading-stop-scope":
				serveFlowerNodeRead(w, r, meta, threadID, aiSvc.ReviewFlowerStop)
			case "reading-page":
				serveFlowerNodeRead(w, r, meta, threadID, aiSvc.GetFlowerNodePage)
			case "reading-locate":
				serveFlowerNodeRead(w, r, meta, threadID, aiSvc.LocateFlowerNode)
			case "reading-details":
				serveFlowerNodeRead(w, r, meta, threadID, aiSvc.GetFlowerNodeDetails)
			}
			return
		case action == "history-release" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			var input ai.FlowerHistoryRelease
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&input); err != nil || dec.Decode(&struct{}{}) != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid history release"})
				return
			}
			if err := aiSvc.ReleaseFlowerHistory(r.Context(), meta, threadID, input); err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true})
			return
		case (action == "activity-structure" || action == "activity-field" || action == "activity-value") && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10))
			dec.DisallowUnknownFields()
			var value any
			var err error
			if action == "activity-value" {
				var input flruntime.ThreadActivityValueInput
				if err := dec.Decode(&input); err != nil || input.ItemID == "" || input.ThreadID != "" || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid activity value request"})
					return
				}
				value, err = aiSvc.GetFlowerActivityValue(r.Context(), meta, threadID, input)
			} else if action == "activity-structure" {
				var input flruntime.ThreadActivityStructureInput
				if err := dec.Decode(&input); err != nil || input.ItemID == "" || input.ThreadID != "" || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid activity structure request"})
					return
				}
				value, err = aiSvc.GetFlowerActivityStructure(r.Context(), meta, threadID, input)
			} else {
				var input flruntime.ThreadActivityFieldInput
				if err := dec.Decode(&input); err != nil || input.ItemID == "" || input.ThreadID != "" || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid activity field request"})
					return
				}
				value, err = aiSvc.GetFlowerActivityField(r.Context(), meta, threadID, input)
			}
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: value})
			return
		case (action == "history" || action == "history-page" || action == "history-item" || action == "history-body" || action == "turn-error") && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			if action == "history-body" {
				serveFlowerBodyRead(w, r, meta, threadID, aiSvc.GetFlowerHistoryBody)
				return
			}
			requestLimit := int64(8 << 10)
			if action == "history" {
				requestLimit = flowerHistoryRequestMaxBytes
			}
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, requestLimit))
			dec.DisallowUnknownFields()
			if action == "history-page" {
				var input ai.FlowerReadingPageInput
				if err := dec.Decode(&input); err != nil || input.ThreadID != "" || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid history page"})
					return
				}
				page, err := aiSvc.GetFlowerReadingPage(r.Context(), meta, threadID, input)
				if err != nil {
					writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
					return
				}
				writeJSON(w, http.StatusOK, apiResp{OK: true, Data: page})
				return
			}

			if action == "turn-error" {
				var input flruntime.ThreadTurnFailureInput
				if err := dec.Decode(&input); err != nil || input.ThreadID != "" || input.TurnID == "" || input.RunID == "" || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid turn error request"})
					return
				}
				value, err := aiSvc.GetFlowerTurnError(r.Context(), meta, threadID, input)
				if err != nil {
					writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
					return
				}
				writeJSON(w, http.StatusOK, apiResp{OK: true, Data: value})
				return
			}

			if action == "history-item" {
				var input struct {
					ItemID string `json:"item_id"`
				}
				if err := dec.Decode(&input); err != nil || input.ItemID == "" || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid history item"})
					return
				}
				item, err := aiSvc.GetFlowerHistoryItem(r.Context(), meta, threadID, input.ItemID)
				if err != nil {
					writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
					return
				}
				writeJSON(w, http.StatusOK, apiResp{OK: true, Data: item})
				return
			}
			var input *ai.FlowerHistoryRequest
			if err := dec.Decode(&input); err != nil || input == nil || dec.Decode(&struct{}{}) != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid history window"})
				return
			}
			detail, err := aiSvc.GetFlowerThreadHistory(r.Context(), meta, threadID, *input)
			if err != nil {
				writeFlowerHistoryError(w, err)
				return
			}
			view, err := g.buildAIFlowerThreadDetailEnvelope(r.Context(), meta, detail)
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
			return
		case action == "" && r.Method == http.MethodGet:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			detail, err := aiSvc.GetFlowerThreadHistory(r.Context(), meta, threadID, ai.FlowerHistoryRequest{ReadingTail: true})
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			if detail == nil {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "thread not found"})
				return
			}
			view, err := g.buildAIFlowerThreadDetailEnvelope(r.Context(), meta, detail)
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
			return

		case action == "subagent-events" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok {
				return
			}
			var body *ai.ParentEventReadRequest
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
			dec.DisallowUnknownFields()
			if r.URL.RawQuery != "" || dec.Decode(&body) != nil || body == nil || dec.Decode(&struct{}{}) != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid parent event read"})
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			page, err := aiSvc.GetFlowerParentEvents(r.Context(), meta, threadID, *body)
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error(), ErrorCode: flowerParentEventReadErrorCode(body.LeafID, err)})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: page})
			return

		case action == "subagents" && r.Method == http.MethodPost && len(parts) == 4 && strings.TrimSpace(parts[3]) == "input":
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			var body ai.SubagentInputOperation
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			if r.URL.RawQuery != "" || dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid subagent input operation"})
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			detail, err := aiSvc.OperateFlowerSubagentInput(r.Context(), meta, threadID, strings.TrimSpace(parts[2]), body)
			if err != nil {
				code := ""
				if errors.Is(err, flruntime.ErrThreadBusy) {
					code = "subagent_input_busy"
				} else if errors.Is(err, flruntime.ErrRequestConflict) {
					code = "subagent_input_conflict"
				}
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error(), ErrorCode: code})
				return
			}
			writeJSON(w, http.StatusAccepted, apiResp{OK: true, Data: map[string]any{"detail": detail}})
			return

		case action == "subagents" && (r.Method == http.MethodGet || r.Method == http.MethodPost) && len(parts) == 4 && strings.TrimSpace(parts[3]) == "detail":
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok {
				return
			}
			if r.URL.RawQuery != "" {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "subagent detail query parameters are not supported"})
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			childID := strings.TrimSpace(parts[2])
			var resp *ai.FlowerSubagentDetailResponse
			var err error
			if r.Method == http.MethodPost {
				var input *ai.FlowerHistoryRequest
				dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, flowerHistoryRequestMaxBytes))
				dec.DisallowUnknownFields()
				if err = dec.Decode(&input); err != nil || input == nil || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid history request"})
					return
				}
				resp, err = aiSvc.GetFlowerSubagentHistory(r.Context(), meta, threadID, childID, *input)
			} else {
				resp, err = aiSvc.GetFlowerSubagentHistory(r.Context(), meta, threadID, childID, ai.FlowerHistoryRequest{ReadingTail: true})
			}
			if err != nil {
				writeFlowerHistoryError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"detail": resp}})
			return

		case action == "workspace-access" && len(parts) == 2 && (r.Method == http.MethodGet || r.Method == http.MethodPatch):
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			var change *ai.WorkspaceAccessChange
			if r.Method == http.MethodPatch {
				dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
				dec.DisallowUnknownFields()
				if dec.Decode(&change) != nil || change == nil || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid workspace change"})
					return
				}
			}
			view, err := aiSvc.WorkspaceAccess(r.Context(), meta, threadID, change)
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			if change != nil {
				g.appendAudit(meta, "ai_workspace_access", "success", map[string]any{"thread_id": threadID, "action": change.Action, "kind": change.Grant.Kind}, nil)
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
			return
		case action == "pin-position" && len(parts) == 2 && r.Method == http.MethodPatch:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			var body struct {
				AnchorThreadID string `json:"anchor_thread_id"`
				Placement      string `json:"placement"`
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			changes, err := aiSvc.MovePinnedThread(r.Context(), meta, threadID, body.AnchorThreadID, body.Placement)
			if err != nil {
				status := http.StatusBadRequest
				if errors.Is(err, sql.ErrNoRows) {
					status = http.StatusNotFound
				}
				if errors.Is(err, threadstore.ErrPinPositionConflict) {
					status = http.StatusConflict
				}
				writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"pins": changes}})
			return

		case action == "" && r.Method == http.MethodPatch:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.PatchThreadRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}

			if body.Title == nil && body.ModelID == nil && body.PermissionType == nil && body.Pinned == nil && body.ReasoningSelection == nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing fields"})
				return
			}
			if body.Title != nil {
				if err := aiSvc.RenameThread(r.Context(), meta, threadID, *body.Title); err != nil {
					status := http.StatusBadRequest
					if errors.Is(err, sql.ErrNoRows) {
						status = http.StatusNotFound
					}
					writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
					return
				}
			}
			if body.ModelID != nil {
				if err := aiSvc.SetThreadModel(r.Context(), meta, threadID, *body.ModelID); err != nil {
					status := http.StatusBadRequest
					if errors.Is(err, sql.ErrNoRows) {
						status = http.StatusNotFound
					} else if errors.Is(err, ai.ErrThreadBusy) {
						status = http.StatusConflict
					}
					writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
					return
				}
			}
			if body.PermissionType != nil {
				if err := aiSvc.SetThreadPermissionWithProcessStop(r.Context(), meta, threadID, *body.PermissionType, body.StopIncompatibleProcesses); err != nil {
					status := http.StatusBadRequest
					if errors.Is(err, sql.ErrNoRows) {
						status = http.StatusNotFound
					} else if errors.Is(err, ai.ErrThreadBusy) || errors.Is(err, ai.ErrWorkspaceProcesses) {
						status = http.StatusConflict
					}
					writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
					return
				}
			}
			if body.ReasoningSelection != nil {
				raw := bytes.TrimSpace(body.ReasoningSelection)
				var err error
				if bytes.Equal(raw, []byte("null")) {
					err = aiSvc.ClearThreadReasoningSelection(r.Context(), meta, threadID)
				} else {
					var selection config.AIReasoningSelection
					if len(raw) == 0 || raw[0] != '{' || json.Unmarshal(raw, &selection) != nil {
						writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid reasoning_selection"})
						return
					}
					err = aiSvc.SetThreadReasoningSelection(r.Context(), meta, threadID, selection)
				}
				if err != nil {
					status := http.StatusBadRequest
					if errors.Is(err, sql.ErrNoRows) {
						status = http.StatusNotFound
					}
					writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
					return
				}
			}
			if body.Pinned != nil {
				pinOnly := body.Title == nil && body.ModelID == nil && body.PermissionType == nil && body.ReasoningSelection == nil
				if pinOnly {
					pinnedThread, err := aiSvc.SetThreadPinned(r.Context(), meta, threadID, *body.Pinned)
					if err != nil {
						status := http.StatusBadRequest
						if errors.Is(err, sql.ErrNoRows) {
							status = http.StatusNotFound
						}
						writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
						return
					}
					writeJSON(w, http.StatusOK, apiResp{OK: true, Data: pinnedThread})
					return
				}
				if _, err := aiSvc.SetThreadPinned(r.Context(), meta, threadID, *body.Pinned); err != nil {
					status := http.StatusBadRequest
					if errors.Is(err, sql.ErrNoRows) {
						status = http.StatusNotFound
					}
					writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
					return
				}
			}
			detail, err := aiSvc.GetFlowerThreadHistory(r.Context(), meta, threadID, ai.FlowerHistoryRequest{})
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			if detail == nil {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "thread not found"})
				return
			}
			view, err := g.buildAIFlowerThreadDetailEnvelope(r.Context(), meta, detail)
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
			return

		case action == "fork" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.ForkThreadRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			th, err := aiSvc.ForkThreadWithOptions(r.Context(), meta, threadID, body)
			if err != nil {
				status := http.StatusBadRequest
				if errors.Is(err, sql.ErrNoRows) {
					status = http.StatusNotFound
				} else if errors.Is(err, ai.ErrPluginDraftFork) || errors.Is(err, ai.ErrThreadBusy) || errors.Is(err, ai.ErrThreadForkUnavailable) || errors.Is(err, tessiven.ErrFlowerThreadBusy) {
					status = http.StatusConflict
				}
				writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
				return
			}
			view, err := g.buildAIThreadEnvelope(r.Context(), meta, th)
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
				return
			}
			view.ClientRequestID = strings.TrimSpace(body.ClientRequestID)
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
			return

		case action == "fork" && r.Method == http.MethodPost:
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return

		case action == "read" && r.Method == http.MethodPost:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.FlowerMarkReadRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			resp, err := aiSvc.MarkFlowerRead(r.Context(), meta, threadID, body)
			if err != nil {
				switch {
				case errors.Is(err, ai.ErrInvalidFlowerReadSnapshot), errors.Is(err, ai.ErrFlowerReadSnapshotAhead):
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
				case errors.Is(err, ai.ErrFlowerReadThreadNotFound):
					writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: err.Error()})
				default:
					writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "failed to mark Redi thread read"})
				}
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: resp})
			return

		case action == "context" && r.Method == http.MethodPost && len(parts) == 3 && parts[2] == "compact":
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			if !aiSvc.EnabledForSession(meta) {
				writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "ai not configured"})
				return
			}
			decoder := json.NewDecoder(r.Body)
			decoder.DisallowUnknownFields()
			var body ai.CompactThreadContextRequest
			if err := decoder.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := decoder.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			current, err := aiSvc.CompactThreadContext(r.Context(), meta, threadID, body)
			if err != nil {
				code := ""
				if errors.Is(err, ai.ErrFlowerStorageRestored) {
					code = "AI_STORAGE_RESTORED"
				}
				if errors.Is(err, flruntime.ErrThreadBusy) {
					code = "context_compaction_busy"
				}
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error(), ErrorCode: code})
				return
			}
			public, err := aiSvc.MarshalFlowerHistoryCurrent(r.Context(), meta, current.ThreadID.String())
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusAccepted, apiResp{OK: true, Data: map[string]any{"client_request_id": body.ClientRequestID, "thread_id": threadID, "current": public}})
			return

		case action == "turns" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			if !aiSvc.EnabledForSession(meta) {
				writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "ai not configured"})
				return
			}
			body, err := decodeAIUserTurnRequest(r.Body)
			if err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if body.Create != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "create must use the initial turn endpoint"})
				return
			}
			if strings.TrimSpace(body.ThreadID) != "" {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "thread_id must be omitted from the request body"})
				return
			}
			body.ThreadID = threadID
			stagingScopeID, stagingCapability, headerErr := optionalUploadStagingHeaders(r)
			if headerErr != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "upload staging authorization is required"})
				return
			}
			if strings.TrimSpace(body.StagingScopeID) != stagingScopeID {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "upload staging scope mismatch"})
				return
			}
			body.StagingCapability = stagingCapability
			resp, err := aiSvc.SendUserTurn(r.Context(), meta, body)
			if err != nil {
				writeAIUserTurnError(w, err)
				return
			}
			g.appendAudit(meta, "ai_thread_turn", "accepted", map[string]any{
				"thread_id": threadID,
				"run_id":    strings.TrimSpace(resp.RunID),
				"kind":      strings.TrimSpace(resp.Kind),
				"model":     strings.TrimSpace(body.Model),
			}, nil)
			writeJSON(w, http.StatusAccepted, apiResp{OK: true, Data: resp})
			return

		case action == "approvals" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.SubmitFlowerApprovalRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			bodyThreadID := strings.TrimSpace(body.ThreadID)
			if bodyThreadID != "" && bodyThreadID != threadID {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "thread id mismatch"})
				return
			}
			body.ThreadID = threadID
			resp, err := aiSvc.SubmitFlowerApproval(meta, body)
			if err != nil {
				g.appendAudit(meta, "ai_tool_approval", "failure", map[string]any{
					"thread_id":       threadID,
					"interaction_id":  strings.TrimSpace(body.InteractionID),
					"interaction_ids": body.InteractionIDs,
					"approved":        body.Approved,
					"reject_all":      body.RejectAll,
				}, err)
				writeAIApprovalError(w, err)
				return
			}
			g.appendAudit(meta, "ai_tool_approval", "success", map[string]any{
				"thread_id":       threadID,
				"interaction_id":  strings.TrimSpace(body.InteractionID),
				"interaction_ids": body.InteractionIDs,
				"approved":        body.Approved,
				"reject_all":      body.RejectAll,
			}, nil)
			resp.PublicCurrent, err = aiSvc.MarshalFlowerHistoryCurrent(r.Context(), meta, resp.Current.ThreadID.String())
			if err != nil {
				writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: resp})
			return

		case action == "tool-preview" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.FlowerToolPreviewRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			body.ThreadID = threadID
			preview, err := aiSvc.ReadFlowerToolPreview(r.Context(), meta, body)
			if err != nil {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "tool preview is unavailable"})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: preview})
			return

		case action == "reference-open-target" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.FlowerCanonicalReferenceOpenRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json", ErrorCode: ai.FlowerCanonicalReferenceInvalidErrorCode})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json", ErrorCode: ai.FlowerCanonicalReferenceInvalidErrorCode})
				return
			}
			body.ThreadID = threadID
			target, err := aiSvc.ResolveFlowerCanonicalReferenceOpenTarget(r.Context(), meta, body)
			if err != nil {
				status, code := aiCanonicalReferenceOpenHTTPError(err)
				writeJSON(w, status, apiResp{OK: false, Error: err.Error(), ErrorCode: code})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: struct {
				Kind  string `json:"kind"`
				Label string `json:"label"`
				Path  string `json:"path"`
			}{Kind: target.Kind, Label: target.Label, Path: target.Path}})
			return

		case action == "input_response" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.SubmitRequestUserInputResponseRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			bodyThreadID := strings.TrimSpace(body.ThreadID)
			if bodyThreadID != "" && bodyThreadID != threadID {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "thread id mismatch"})
				return
			}
			body.ThreadID = threadID
			resp, err := aiSvc.SubmitRequestUserInputResponse(r.Context(), meta, body)
			if err != nil {
				if ai.ComputerControlErrorCode(err) == "computer_control_not_ready" {
					writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "The page still needs user attention.", ErrorCode: "computer_control_not_ready", Data: ai.ComputerControlErrorDetails(err)})
				} else {
					writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				}
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: resp})
			return

		case action == "confirm-finish" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			var body ai.ConfirmTurnFinishRequest
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&body); err != nil || dec.Decode(&struct{}{}) != io.EOF || body.TurnID == "" || body.RunID == "" {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid turn confirmation"})
				return
			}
			if err := aiSvc.ConfirmTurnFinish(r.Context(), meta, threadID, body); err != nil {
				g.appendAudit(meta, "ai_turn_finish_confirmation", "failure", map[string]any{"thread_id": threadID, "turn_id": body.TurnID, "run_id": body.RunID}, err)
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "turn completion not confirmed"})
				return
			}
			g.appendAudit(meta, "ai_turn_finish_confirmation", "success", map[string]any{"thread_id": threadID, "turn_id": body.TurnID, "run_id": body.RunID}, nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true})
			return

		case action == "resume" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			var body ai.ResumeThreadRequest
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&body); r.URL.RawQuery != "" || err != nil || dec.Decode(&struct{}{}) != io.EOF || body.TurnID == "" || body.RunID == "" {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid resume target"})
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			resp, err := aiSvc.ResumeThread(r.Context(), meta, threadID, body)
			if err != nil {
				g.appendAudit(meta, "ai_thread_resume", "failure", map[string]any{"thread_id": threadID}, err)
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			g.appendAudit(meta, "ai_thread_resume", "success", map[string]any{"thread_id": threadID, "turn_id": body.TurnID, "run_id": body.RunID}, nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: resp})
			return
		case action == "retry" && r.Method == http.MethodPost && len(parts) == 2:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			var body *ai.RetryThreadRequest
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&body); r.URL.RawQuery != "" || err != nil || dec.Decode(&struct{}{}) != io.EOF || body == nil || !body.Valid() {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid retry target"})
				return
			}
			resp, err := aiSvc.RetryThread(r.Context(), meta, threadID, *body)
			if err != nil {
				var required *ai.TerminalRetryRequired
				if errors.As(err, &required) {
					writeJSON(w, http.StatusConflict, apiResp{OK: false, ErrorCode: "TERMINAL_RETRY_REQUIRED", Error: required.Error(), Data: required})
					return
				}
				g.appendAudit(meta, "ai_thread_continuation_retry", "failure", map[string]any{"thread_id": threadID}, err)
				writeFlowerRetryError(w, err)
				return
			}
			g.appendAudit(meta, "ai_thread_continuation_retry", "success", map[string]any{"thread_id": threadID}, nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: resp})
			return

		case action == "cancel" && r.Method == http.MethodPost:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			var body ai.StopThreadRequest
			if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid stop request"})
				return
			}
			resp, err := aiSvc.StopThread(r.Context(), meta, threadID, body)
			g.writeAIStopReceipt(w, meta, threadID, resp, err)
			return

		case action == "" && r.Method == http.MethodDelete:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			force, err := parseThreadDeleteForceQuery(r.URL.RawQuery)
			if err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error(), ErrorCode: "invalid_thread_delete_query"})
				return
			}
			err = aiSvc.DeleteThread(r.Context(), meta, threadID, force)
			if err != nil {
				status := http.StatusBadRequest
				if errors.Is(err, ai.ErrThreadBusy) || errors.Is(err, ai.ErrSideThreadsRequireConfirmation) {
					status = http.StatusConflict
				} else if errors.Is(err, sql.ErrNoRows) {
					status = http.StatusNotFound
				}
				g.appendAudit(meta, "ai_thread_delete", "failure", map[string]any{"thread_id": threadID}, err)
				writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
				return
			}
			g.appendAudit(meta, "ai_thread_delete", "success", map[string]any{"thread_id": threadID}, nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true})
			return

		case action == "queue" && r.Method == http.MethodPatch && len(parts) == 3 && strings.TrimSpace(parts[2]) == "order":
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.ReorderQueueRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := aiSvc.ReorderQueue(r.Context(), meta, threadID, body); err != nil {
				status := http.StatusBadRequest
				writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true})
			return

		case action == "queue" && r.Method == http.MethodPost && len(parts) == 4 && (parts[3] == "prepare-edit" || parts[3] == "take-back"):
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.QueuedDraftRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			var data any
			var err error
			if parts[3] == "prepare-edit" {
				scopeID, capability, headerErr := optionalUploadStagingHeaders(r)
				if headerErr != nil || body.StagingScopeID != scopeID {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "upload staging scope mismatch"})
					return
				}
				body.StagingCapability = capability
				data, err = aiSvc.PrepareQueuedDraft(r.Context(), meta, threadID, parts[2], body)
			} else {
				var view flruntime.ThreadView
				view, err = aiSvc.TakeBackQueuedInput(r.Context(), meta, threadID, parts[2], body.ExpectedInputFingerprint)
				if err == nil {
					data, err = aiSvc.MarshalFlowerHistoryCurrent(r.Context(), meta, view.ThreadID.String())
				}
			}
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: data})
			return

		case action == "composer-prediction" && len(parts) == 2 && r.Method == http.MethodPost:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			var body ai.ComposerPredictionRequest
			// Allow escaped Unicode in a full inline draft and keep a bounded envelope.
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 640<<10))
			dec.DisallowUnknownFields()
			if r.URL.RawQuery != "" || dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid prediction request"})
				return
			}
			data, err := aiSvc.PredictComposer(r.Context(), meta, threadID, body)
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "composer prediction unavailable"})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: data})
			return

		case action == "message-edit" && len(parts) == 2 && (r.Method == http.MethodGet || r.Method == http.MethodPost):
			query, parseErr := url.ParseQuery(r.URL.RawQuery)
			if parseErr != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid message edit query"})
				return
			}
			if len(query) > 0 {
				keys := query["revision_request_key"]
				if r.Method != http.MethodGet || len(query) != 1 || len(keys) != 1 || strings.TrimSpace(keys[0]) == "" || len(keys[0]) > 512 {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid message edit query"})
					return
				}
			}
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok || !g.requireAIService(w, aiSvc) {
				return
			}
			var data any
			var err error
			if r.Method == http.MethodGet {
				if key := strings.TrimSpace(r.URL.Query().Get("revision_request_key")); key != "" {
					data, err = aiSvc.GetMessageEditHistory(r.Context(), meta, threadID, key)
				} else {
					data, err = aiSvc.GetMessageEditDraft(r.Context(), meta, threadID)
				}
			} else {
				var body ai.EditMessageRequest
				dec := json.NewDecoder(r.Body)
				dec.DisallowUnknownFields()
				if dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
					return
				}
				scope, capability, headerErr := optionalUploadStagingHeaders(r)
				if headerErr != nil || strings.TrimSpace(body.Content.StagingScopeID) != scope {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "upload staging scope mismatch"})
					return
				}
				body.Content.StagingCapability = capability
				data, err = aiSvc.EditLastUserMessage(r.Context(), meta, threadID, body)
			}
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: data})
			return

		case action == "queue" && r.Method == http.MethodPatch && len(parts) == 3:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body ai.EditQueuedInputRequest
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if body.Content != nil {
				scopeID, capability, headerErr := optionalUploadStagingHeaders(r)
				if headerErr != nil || strings.TrimSpace(body.Content.StagingScopeID) != scopeID {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "upload staging scope mismatch"})
					return
				}
				body.Content.StagingCapability = capability
			}
			view, err := aiSvc.EditQueuedInput(r.Context(), meta, threadID, parts[2], body)
			if err != nil {
				message := err.Error()
				if errors.Is(err, flruntime.ErrRequestConflict) {
					message = "This message has changed or already started. Refresh the queue and try again."
				}
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: message})
				return
			}
			public, err := aiSvc.MarshalFlowerHistoryCurrent(r.Context(), meta, view.ThreadID.String())
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: public})
			return

		case action == "queue" && r.Method == http.MethodPost && len(parts) == 4 && (strings.TrimSpace(parts[3]) == "promote" || strings.TrimSpace(parts[3]) == "send-now"):
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			queueID := strings.TrimSpace(parts[2])
			if queueID == "" {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				return
			}
			var view flruntime.ThreadView
			var err error
			if strings.TrimSpace(parts[3]) == "send-now" {
				view, err = aiSvc.SendQueuedInputNow(r.Context(), meta, threadID, queueID)
			} else {
				view, err = aiSvc.PromoteQueuedInput(r.Context(), meta, threadID, queueID)
			}
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
				return
			}
			public, err := aiSvc.MarshalFlowerHistoryCurrent(r.Context(), meta, view.ThreadID.String())
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusAccepted, apiResp{OK: true, Data: public})
			return

		case action == "queue" && r.Method == http.MethodDelete && len(parts) == 3:
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}
			queueID := strings.TrimSpace(parts[2])
			if queueID == "" {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				return
			}
			if err := aiSvc.DeleteQueuedInput(r.Context(), meta, threadID, queueID); err != nil {
				status := http.StatusBadRequest
				if errors.Is(err, sql.ErrNoRows) {
					status = http.StatusNotFound
				}
				writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true})
			return

		case action == "messages" && r.Method == http.MethodGet:
			meta, ok := g.requirePermission(w, r, requiredPermissionRead)
			if !ok {
				return
			}
			if !g.requireAIService(w, aiSvc) {
				return
			}

			limit := 200
			if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
				if v, err := strconv.Atoi(raw); err == nil {
					limit = v
				}
			}
			var beforeID int64
			if raw := strings.TrimSpace(r.URL.Query().Get("before_id")); raw != "" {
				if v, err := strconv.ParseInt(raw, 10, 64); err == nil {
					beforeID = v
				}
			}

			out, err := aiSvc.ListThreadMessages(r.Context(), meta, threadID, limit, beforeID)
			if err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
			return

		}

		writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
		return

	case (r.Method == http.MethodGet || r.Method == http.MethodPost) && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/runs/"):
		rest := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/ai/runs/")
		rest = strings.TrimPrefix(rest, "/")
		parts := strings.Split(rest, "/")
		if len(parts) != 4 || strings.TrimSpace(parts[0]) == "" || strings.TrimSpace(parts[1]) != "terminal" {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}
		runID := strings.TrimSpace(parts[0])
		processID := strings.TrimSpace(parts[2])
		terminalAction := strings.TrimSpace(parts[3])
		if processID == "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing process_id"})
			return
		}
		switch terminalAction {
		case "read":
			if r.Method != http.MethodGet {
				writeJSON(w, http.StatusMethodNotAllowed, apiResp{OK: false, Error: "method not allowed"})
				return
			}
		case "write", "terminate":
			if r.Method != http.MethodPost {
				writeJSON(w, http.StatusMethodNotAllowed, apiResp{OK: false, Error: "method not allowed"})
				return
			}
		default:
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}

		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		if !aiSvc.EnabledForSession(meta) {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "ai not configured"})
			return
		}
		channelID := strings.TrimSpace(meta.ChannelID)
		if channelID == "" {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid session"})
			return
		}

		switch terminalAction {
		case "read":
			query := r.URL.Query()
			if len(query) > 2 || len(query["thread_id"]) > 1 || len(query) == 2 && len(query["thread_id"]) != 1 || len(query["after_seq"]) != 1 || strings.TrimSpace(query.Get("after_seq")) == "" {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "after_seq is required"})
				return
			}
			afterSeq, err := parseOptionalInt64Query(r, "after_seq")
			if err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid after_seq"})
				return
			}
			out, err := aiSvc.ReadTerminalProcess(r.Context(), meta, runID, processID, afterSeq, query.Get("thread_id"))
			if err != nil {
				g.appendAudit(meta, "ai_terminal_process_read", "failure", terminalProcessAuditDetail(processID, nil), err)
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "terminal live output unavailable"})
				return
			}
			g.appendAudit(meta, "ai_terminal_process_read", "success", terminalProcessAuditDetail(processID, nil), nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
			return

		case "write":
			dec := json.NewDecoder(r.Body)
			dec.DisallowUnknownFields()
			var body struct {
				Input string `json:"input"`
			}
			if err := dec.Decode(&body); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if err := dec.Decode(&struct{}{}); err != io.EOF {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			out, err := aiSvc.WriteTerminalProcess(r.Context(), meta, runID, processID, body.Input)
			inputBytes := len(body.Input)
			if err != nil {
				g.appendAudit(meta, "ai_terminal_process_write", "failure", terminalProcessAuditDetail(processID, &inputBytes), err)
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "terminal action failed"})
				return
			}
			g.appendAudit(meta, "ai_terminal_process_write", "success", terminalProcessAuditDetail(processID, &inputBytes), nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
			return

		case "terminate":
			out, err := aiSvc.TerminateTerminalProcess(r.Context(), meta, runID, processID)
			if err != nil {
				g.appendAudit(meta, "ai_terminal_process_terminate", "failure", terminalProcessAuditDetail(processID, nil), err)
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "terminal action failed"})
				return
			}
			g.appendAudit(meta, "ai_terminal_process_terminate", "success", terminalProcessAuditDetail(processID, nil), nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
			return

		}

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/upload-staging-scopes":
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
		dec.DisallowUnknownFields()
		var body struct {
			TargetID string `json:"target_id"`
		}
		if err := dec.Decode(&body); err != nil || dec.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		owner, err := ai.NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
		if err != nil {
			writeUploadError(w, err)
			return
		}
		created, err := aiSvc.CreateUploadStagingScope(r.Context(), owner, body.TargetID)
		if err != nil {
			writeUploadError(w, err)
			return
		}
		w.Header().Set(uploadStagingCapabilityHeader, created.Capability)
		w.Header().Set("Access-Control-Expose-Headers", uploadStagingCapabilityHeader)
		writeJSON(w, http.StatusCreated, apiResp{OK: true, Data: created})
		return

	case r.Method == http.MethodPatch && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/upload-staging-scopes/"):
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		scopeID := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/ai/upload-staging-scopes/")
		var body struct {
			ExpectedTargetID string `json:"expected_target_id"`
			ThreadID         string `json:"thread_id"`
		}
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if scopeID == "" || strings.Contains(scopeID, "/") || len(r.Header.Values(uploadStagingCapabilityHeader)) != 1 || decoder.Decode(&body) != nil || decoder.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid staging binding request"})
			return
		}
		bound, err := aiSvc.BindDraftUploadStaging(r.Context(), meta, scopeID, r.Header.Get(uploadStagingCapabilityHeader), body.ExpectedTargetID, body.ThreadID)
		if err != nil {
			writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: bound})
		return

	case r.Method == http.MethodDelete && strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/upload-staging-scopes/"):
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok || !g.requireAIService(w, aiSvc) {
			return
		}
		scopeID := strings.TrimSpace(strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/ai/upload-staging-scopes/"))
		if scopeID == "" || strings.Contains(scopeID, "/") || len(r.Header.Values(uploadStagingCapabilityHeader)) != 1 {
			writeUploadError(w, ai.NewUploadError(ai.UploadErrorInvalidRequest, false, errors.New("upload staging authorization is required")))
			return
		}
		owner, err := ai.NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
		if err == nil {
			err = aiSvc.ReleaseUploadStagingScope(r.Context(), owner, scopeID, r.Header.Get(uploadStagingCapabilityHeader))
		}
		if err != nil {
			writeUploadError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"released": true}})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/attachments/capabilities":
		meta, ok := g.requirePermission(w, r, requiredPermissionRead)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		if !aiSvc.EnabledForSession(meta) {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "ai not configured"})
			return
		}
		modelID := strings.TrimSpace(r.URL.Query().Get("model_id"))
		if modelID == "" {
			writeUploadError(w, ai.NewUploadError(ai.UploadErrorInvalidRequest, false, errors.New("model_id is required")))
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: aiSvc.AttachmentCapabilitiesForSession(r.Context(), meta, modelID)})
		return

	case r.URL.Path == "/_redeven_proxy/api/ai/uploads":
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, apiResp{OK: false, Error: "method not allowed"})
			return
		}
		meta, ok := g.requirePermission(w, r, requiredPermissionFull)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		if !aiSvc.EnabledForSession(meta) {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "ai not configured"})
			return
		}
		stagingScopeID, stagingCapability, err := exactUploadStagingHeaders(r)
		if err != nil {
			writeUploadError(w, ai.NewUploadError(ai.UploadErrorInvalidRequest, false, err))
			return
		}
		const maxUploadBytes = int64(10 << 20)
		const multipartOverheadBytes = int64(64 << 10)
		r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes+multipartOverheadBytes)
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			writeUploadError(w, err)
			return
		}
		if r.MultipartForm != nil {
			form := r.MultipartForm
			defer func() { _ = form.RemoveAll() }()
		}
		if r.MultipartForm == nil || len(r.MultipartForm.File) != 1 || len(r.MultipartForm.File["file"]) != 1 || len(r.MultipartForm.Value) > 1 {
			writeUploadError(w, ai.NewUploadError(ai.UploadErrorInvalidRequest, false, errors.New("multipart body must contain exactly one file and optional source")))
			return
		}
		for key, values := range r.MultipartForm.Value {
			if key != "source" || len(values) != 1 || len(values[0]) > 32 {
				writeUploadError(w, ai.NewUploadError(ai.UploadErrorInvalidRequest, false, errors.New("multipart body contains an unsupported field")))
				return
			}
		}
		fh := r.MultipartForm.File["file"][0]
		f, err := fh.Open()
		if err != nil {
			writeUploadError(w, ai.NewUploadError(ai.UploadErrorInvalidRequest, false, errors.New("missing file")))
			return
		}
		defer f.Close()
		expectedSize, err := strconv.ParseInt(strings.TrimSpace(r.Header.Get("Upload-Content-Length")), 10, 64)
		if err != nil || expectedSize < 0 {
			writeUploadError(w, ai.NewUploadError(ai.UploadErrorInvalidRequest, false, errors.New("invalid Upload-Content-Length")))
			return
		}
		owner, err := ai.NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
		if err != nil {
			writeUploadError(w, err)
			return
		}
		source := "uploaded_file"
		if values := r.MultipartForm.Value["source"]; len(values) == 1 {
			source = values[0]
		}
		out, err := aiSvc.SaveUpload(r.Context(), ai.SaveUploadRequest{
			Owner: owner, StagingScopeID: stagingScopeID, StagingCapability: stagingCapability,
			Reader: f, DisplayName: fh.Filename, DeclaredMediaType: fh.Header.Get("Content-Type"),
			Source: source, UploadRequestID: r.Header.Get("Idempotency-Key"),
			ExpectedContentSHA256: r.Header.Get("Upload-Content-SHA256"), ExpectedSizeBytes: expectedSize,
			DisplayNameSHA256: r.Header.Get("Upload-Display-Name-SHA256"), MaxBytes: maxUploadBytes,
		})
		if err != nil {
			g.appendAudit(meta, "ai_upload", "failure", map[string]any{"source": strings.TrimSpace(source)}, err)
			writeUploadError(w, err)
			return
		}
		g.appendAudit(meta, "ai_upload", "success", map[string]any{
			"upload_id": strings.TrimSpace(out.AttachmentID),
			"mime_type": strings.TrimSpace(out.MimeType),
			"size":      out.SizeBytes,
		}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
		return

	case strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/uploads/"):
		rest := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/ai/uploads/")
		parts := strings.Split(rest, "/")
		if len(parts) < 1 || len(parts) > 2 || strings.TrimSpace(parts[0]) == "" || (len(parts) == 2 && parts[1] != "long_text") {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}
		readLongText := len(parts) == 2
		validMethod := r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodDelete
		if readLongText {
			validMethod = r.Method == http.MethodGet
		}
		if !validMethod {
			writeJSON(w, http.StatusMethodNotAllowed, apiResp{OK: false, Error: "method not allowed"})
			return
		}
		uploadID := strings.TrimSpace(parts[0])
		threadID := strings.TrimSpace(r.URL.Query().Get("thread_id"))
		turnID := strings.TrimSpace(r.URL.Query().Get("turn_id"))
		queueID := strings.TrimSpace(r.URL.Query().Get("queue_id"))
		admitted := !readLongText && r.Method != http.MethodDelete && threadID != "" && turnID != "" && queueID == ""
		permission := requiredPermissionFull
		if admitted {
			permission = requiredPermissionRead
		}
		meta, ok := g.requirePermission(w, r, permission)
		if !ok {
			return
		}
		if !g.requireAIService(w, aiSvc) {
			return
		}
		if !admitted && !aiSvc.EnabledForSession(meta) {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "ai not configured"})
			return
		}
		owner, err := ai.NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
		if err != nil {
			writeUploadError(w, err)
			return
		}
		if readLongText {
			stagingScopeID, stagingCapability, headerErr := exactUploadStagingHeaders(r)
			if headerErr != nil {
				writeUploadError(w, ai.NewUploadError(ai.UploadErrorInvalidRequest, false, headerErr))
				return
			}
			out, err := aiSvc.ReadStagingLongText(r.Context(), owner, stagingScopeID, stagingCapability, uploadID)
			if err != nil {
				writeUploadError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
			return
		}
		if r.Method == http.MethodDelete {
			stagingScopeID, stagingCapability, headerErr := exactUploadStagingHeaders(r)
			if headerErr != nil {
				writeUploadError(w, ai.NewUploadError(ai.UploadErrorInvalidRequest, false, headerErr))
				return
			}
			err = aiSvc.DeleteStagingScopeUpload(r.Context(), owner, stagingScopeID, stagingCapability, uploadID)
			if err != nil {
				writeUploadError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"attachment_id": uploadID, "deleted": true}})
			return
		}
		var opened *ai.OpenUploadResult
		readStarted := time.Now()
		readScope := "staging"
		if parents, hasParent := r.URL.Query()["side_parent_id"]; hasParent {
			if !admitted || len(parents) != 1 || parents[0] == "" {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "attachment not found"})
				return
			}
			bound, err := aiSvc.OpenSideThread(r.Context(), meta, parents[0], threadID)
			if err != nil {
				writeJSON(w, aiThreadActionHTTPStatus(err), apiResp{OK: false, Error: "side conversation unavailable"})
				return
			}
			r = r.WithContext(bound)
		}
		switch {
		case admitted:
			readScope = "turn"
			opened, err = aiSvc.OpenHistoryAttachment(r.Context(), meta, threadID, turnID, uploadID)
		case threadID != "" && turnID == "" && queueID != "":
			readScope = "queue"
			opened, err = aiSvc.OpenQueuedUpload(r.Context(), owner, threadID, queueID, uploadID)
		case threadID == "" && turnID == "" && queueID == "":
			stagingScopeID, stagingCapability, headerErr := exactUploadStagingHeaders(r)
			if headerErr == nil {
				opened, err = aiSvc.OpenStagingUpload(r.Context(), owner, stagingScopeID, stagingCapability, uploadID)
			} else {
				err = ai.NewUploadError(ai.UploadErrorNotFound, false, errors.New("attachment not found"))
			}
		default:
			err = ai.NewUploadError(ai.UploadErrorNotFound, false, errors.New("attachment not found"))
		}
		if err != nil {
			var failure *ai.UploadError
			if r.Context().Err() == nil && errors.As(err, &failure) {
				g.log.Warn("Redi attachment read failed", "scope", readScope, "code", failure.Code, "duration_ms", time.Since(readStarted).Milliseconds())
			}
			writeUploadError(w, err)
			return
		}

		f, err := os.Open(opened.FilePath)
		if err != nil {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}

		contentType := strings.TrimSpace(opened.Info.MimeType)
		disposition := "attachment"
		if r.URL.Query().Get("preview") == "1" {
			if previewType, ok := safeInlineAttachmentMediaType(contentType); ok {
				contentType = previewType
				disposition = "inline"
				w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'")
			} else {
				contentType = "application/octet-stream"
			}
		}
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Content-Disposition", mime.FormatMediaType(disposition, map[string]string{"filename": opened.Info.DisplayName}))
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "private, no-store")
		http.ServeContent(w, r, opened.Info.DisplayName, st.ModTime(), f)
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/spaces":
		if _, ok := g.requirePermission(w, r, requiredPermissionRead); !ok {
			return
		}
		spaces, err := g.backend.ListSpaces(r.Context())
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"spaces": spaces}})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/forwards":
		if _, ok := g.requireLocalAppPermission(w, r, localFloeAppPortForward, requiredPermissionExecute); !ok {
			return
		}
		if g.pf == nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "portforward not ready"})
			return
		}
		forwards, err := g.pf.ListForwards(r.Context())
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: err.Error()})
			return
		}
		views := make([]portForwardView, 0, len(forwards))
		for _, f := range forwards {
			views = append(views, portForwardView{
				ForwardID:          f.ForwardID,
				TargetURL:          f.TargetURL,
				DefaultAppPath:     f.DefaultAppPath,
				Name:               f.Name,
				Description:        f.Description,
				HealthPath:         f.HealthPath,
				InsecureSkipVerify: f.InsecureSkipVerify,
				AccessMode:         f.AccessMode,
				CreatedAtUnixMs:    f.CreatedAtUnixMs,
				UpdatedAtUnixMs:    f.UpdatedAtUnixMs,
				LastOpenedAtUnixMs: f.LastOpenedAtUnixMs,
				Health:             portForwardHealth{Status: "unknown"},
			})
		}

		// Best-effort health probing (bounded concurrency + tight timeout).
		sem := make(chan struct{}, 8)
		var wg sync.WaitGroup
		for i := range views {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				select {
				case sem <- struct{}{}:
				case <-r.Context().Done():
					return
				}
				defer func() { <-sem }()
				views[i].Health = probePortForwardHealth(r.Context(), views[i].TargetURL, views[i].HealthPath, views[i].InsecureSkipVerify)
			}(i)
		}
		wg.Wait()

		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"forwards": views}})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/forwards":
		meta, ok := g.requireLocalAppPermission(w, r, localFloeAppPortForward, requiredPermissionExecute)
		if !ok {
			return
		}
		if g.pf == nil {
			g.appendAudit(meta, "port_forward_create", "failure", nil, errors.New("portforward not ready"))
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "portforward not ready"})
			return
		}
		var req portforward.CreateForwardRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		scheme, host := auditURLHost(req.Target)
		auditDetail := map[string]any{
			"target_scheme":        scheme,
			"target_host":          host,
			"name":                 truncateString(req.Name, 80),
			"insecure_skip_verify": req.InsecureSkipVerify,
		}
		f, err := g.pf.CreateForward(r.Context(), req)
		if err != nil {
			g.appendAudit(meta, "port_forward_create", "failure", auditDetail, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		if f == nil {
			g.appendAudit(meta, "port_forward_create", "failure", auditDetail, errors.New("failed to create forward"))
			writeJSON(w, http.StatusInternalServerError, apiResp{OK: false, Error: "failed to create forward"})
			return
		}
		auditDetail["forward_id"] = f.ForwardID
		view := portForwardView{
			ForwardID:          f.ForwardID,
			TargetURL:          f.TargetURL,
			DefaultAppPath:     f.DefaultAppPath,
			Name:               f.Name,
			Description:        f.Description,
			HealthPath:         f.HealthPath,
			InsecureSkipVerify: f.InsecureSkipVerify,
			AccessMode:         f.AccessMode,
			CreatedAtUnixMs:    f.CreatedAtUnixMs,
			UpdatedAtUnixMs:    f.UpdatedAtUnixMs,
			LastOpenedAtUnixMs: f.LastOpenedAtUnixMs,
			Health:             probePortForwardHealth(r.Context(), f.TargetURL, f.HealthPath, f.InsecureSkipVerify),
		}
		g.appendAudit(meta, "port_forward_create", "success", auditDetail, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/forward-sessions":
		meta, ok := g.requireLocalAppPermission(w, r, localFloeAppPortForward, requiredPermissionExecute)
		if !ok {
			return
		}
		if g.pf == nil {
			writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "portforward not ready"})
			return
		}
		var req portforward.OpenForwardSessionRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		scheme, host := auditURLHost(req.Target)
		auditDetail := map[string]any{"target_scheme": scheme, "target_host": host}
		forwardSession, err := g.pf.OpenForwardSession(r.Context(), req)
		if err != nil {
			g.appendAudit(meta, "port_forward_session_open", "failure", auditDetail, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		auditDetail["forward_id"] = forwardSession.Forward.ForwardID
		auditDetail["ephemeral"] = forwardSession.Ephemeral
		g.appendAudit(meta, "port_forward_session_open", "success", auditDetail, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: forwardSession})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/spaces":
		meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
		if !ok {
			return
		}
		var req CreateSpaceRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		auditDetail := map[string]any{
			"path":        truncateString(req.Path, 160),
			"name":        truncateString(req.Name, 80),
			"description": truncateString(req.Description, 160),
		}
		s, err := g.backend.CreateSpace(r.Context(), req)
		if err != nil {
			g.appendAudit(meta, "codespace_create", "failure", auditDetail, err)
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
			return
		}
		if s != nil {
			auditDetail["code_space_id"] = s.CodeSpaceID
			auditDetail["workspace_path"] = truncateString(s.WorkspacePath, 160)
		}
		g.appendAudit(meta, "codespace_create", "success", auditDetail, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: s})
		return

	default:
		if strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/forward-sessions/") {
			meta, ok := g.requireLocalAppPermission(w, r, localFloeAppPortForward, requiredPermissionExecute)
			if !ok {
				return
			}
			if g.pf == nil {
				writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "portforward not ready"})
				return
			}
			rest := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/forward-sessions/")
			parts := strings.Split(strings.Trim(rest, "/"), "/")
			if r.Method != http.MethodPost || len(parts) != 2 || parts[1] != "save" {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				return
			}
			var req portforward.SaveForwardSessionRequest
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			auditDetail := map[string]any{"forward_id": parts[0]}
			if strings.TrimSpace(req.Target) != "" {
				scheme, host := auditURLHost(req.Target)
				auditDetail["target_scheme"] = scheme
				auditDetail["target_host"] = host
			}
			forward, err := g.pf.SaveForwardSession(r.Context(), parts[0], req)
			if err != nil {
				g.appendAudit(meta, "port_forward_session_save", "failure", auditDetail, err)
				status := http.StatusBadRequest
				if errors.Is(err, portforward.ErrForwardNotFound) {
					status = http.StatusNotFound
				}
				writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
				return
			}
			g.appendAudit(meta, "port_forward_session_save", "success", auditDetail, nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: forward})
			return
		}
		if strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/forwards/") {
			meta, ok := g.requireLocalAppPermission(w, r, localFloeAppPortForward, requiredPermissionExecute)
			if !ok {
				return
			}
			if g.pf == nil {
				writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "portforward not ready"})
				return
			}

			// /_redeven_proxy/api/forwards/<id>[/action]
			rest := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/forwards/")
			rest = strings.TrimPrefix(rest, "/")
			if rest == "" {
				writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
				return
			}
			parts := strings.Split(rest, "/")
			id := strings.TrimSpace(parts[0])
			action := ""
			if len(parts) > 1 {
				action = strings.TrimSpace(parts[1])
			}

			if r.Method == http.MethodDelete && action == "" {
				if err := g.pf.DeleteForward(r.Context(), id); err != nil {
					g.appendAudit(meta, "port_forward_delete", "failure", map[string]any{"forward_id": id}, err)
					status := http.StatusBadRequest
					if errors.Is(err, portforward.ErrForwardNotFound) {
						status = http.StatusNotFound
					}
					if errors.Is(err, pfregistry.ErrManagedForward) {
						status = http.StatusConflict
						writeJSON(w, status, apiResp{OK: false, Error: err.Error(), ErrorCode: "MANAGED_FORWARD_PROTECTED"})
						return
					}
					writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
					return
				}
				g.appendAudit(meta, "port_forward_delete", "success", map[string]any{"forward_id": id}, nil)
				writeJSON(w, http.StatusOK, apiResp{OK: true})
				return
			}

			if r.Method == http.MethodPatch && action == "" {
				var req portforward.UpdateForwardRequest
				if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
					return
				}
				if req.Target == nil && req.Name == nil && req.Description == nil && req.HealthPath == nil && req.InsecureSkipVerify == nil && req.AccessMode == nil {
					writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing fields"})
					return
				}
				auditDetail := map[string]any{"forward_id": id}
				if req.Target != nil {
					scheme, host := auditURLHost(*req.Target)
					auditDetail["target_scheme"] = scheme
					auditDetail["target_host"] = host
				}
				if req.Name != nil {
					auditDetail["name"] = truncateString(*req.Name, 80)
				}
				if req.InsecureSkipVerify != nil {
					auditDetail["insecure_skip_verify"] = *req.InsecureSkipVerify
				}
				f, err := g.pf.UpdateForward(r.Context(), id, req)
				if err != nil {
					g.appendAudit(meta, "port_forward_update", "failure", auditDetail, err)
					status := http.StatusBadRequest
					if errors.Is(err, portforward.ErrForwardNotFound) {
						status = http.StatusNotFound
					}
					writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
					return
				}
				if f == nil {
					g.appendAudit(meta, "port_forward_update", "failure", auditDetail, errors.New("not found"))
					writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
					return
				}
				view := portForwardView{
					ForwardID:          f.ForwardID,
					TargetURL:          f.TargetURL,
					DefaultAppPath:     f.DefaultAppPath,
					Name:               f.Name,
					Description:        f.Description,
					HealthPath:         f.HealthPath,
					InsecureSkipVerify: f.InsecureSkipVerify,
					AccessMode:         f.AccessMode,
					CreatedAtUnixMs:    f.CreatedAtUnixMs,
					UpdatedAtUnixMs:    f.UpdatedAtUnixMs,
					LastOpenedAtUnixMs: f.LastOpenedAtUnixMs,
					Health:             probePortForwardHealth(r.Context(), f.TargetURL, f.HealthPath, f.InsecureSkipVerify),
				}
				g.appendAudit(meta, "port_forward_update", "success", auditDetail, nil)
				writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
				return
			}

			if r.Method == http.MethodPost && action == "touch" {
				f, err := g.pf.TouchLastOpened(r.Context(), id)
				if err != nil {
					g.appendAudit(meta, "port_forward_open", "failure", map[string]any{"forward_id": id}, err)
					status := http.StatusBadRequest
					if errors.Is(err, portforward.ErrForwardNotFound) {
						status = http.StatusNotFound
					}
					writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
					return
				}
				if f == nil {
					g.appendAudit(meta, "port_forward_open", "failure", map[string]any{"forward_id": id}, errors.New("not found"))
					writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
					return
				}
				scheme, host := auditURLHost(f.TargetURL)
				g.appendAudit(meta, "port_forward_open", "success", map[string]any{
					"forward_id":    f.ForwardID,
					"target_scheme": scheme,
					"target_host":   host,
				}, nil)
				view := portForwardView{
					ForwardID:          f.ForwardID,
					TargetURL:          f.TargetURL,
					DefaultAppPath:     f.DefaultAppPath,
					Name:               f.Name,
					Description:        f.Description,
					HealthPath:         f.HealthPath,
					InsecureSkipVerify: f.InsecureSkipVerify,
					AccessMode:         f.AccessMode,
					CreatedAtUnixMs:    f.CreatedAtUnixMs,
					UpdatedAtUnixMs:    f.UpdatedAtUnixMs,
					LastOpenedAtUnixMs: f.LastOpenedAtUnixMs,
					Health:             probePortForwardHealth(r.Context(), f.TargetURL, f.HealthPath, f.InsecureSkipVerify),
				}
				writeJSON(w, http.StatusOK, apiResp{OK: true, Data: view})
				return
			}

			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}

		if !strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/spaces/") {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}

		// /_redeven_proxy/api/spaces/<id>[/action]
		rest := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/spaces/")
		rest = strings.TrimPrefix(rest, "/")
		if rest == "" {
			writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
			return
		}
		parts := strings.Split(rest, "/")
		id := strings.TrimSpace(parts[0])
		action := ""
		if len(parts) > 1 {
			action = strings.TrimSpace(parts[1])
		}

		if r.Method == http.MethodDelete && action == "" {
			meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
			if !ok {
				return
			}
			if err := g.backend.DeleteSpace(r.Context(), id); err != nil {
				g.appendAudit(meta, "codespace_delete", "failure", map[string]any{"code_space_id": id}, err)
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
				return
			}
			g.appendAudit(meta, "codespace_delete", "success", map[string]any{"code_space_id": id}, nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true})
			return
		}
		if r.Method == http.MethodPatch && action == "" {
			meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
			if !ok {
				return
			}
			var req UpdateSpaceRequest
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
				return
			}
			if req.Name == nil && req.Description == nil {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing fields"})
				return
			}
			auditDetail := map[string]any{"code_space_id": id}
			if req.Name != nil {
				auditDetail["name"] = truncateString(*req.Name, 80)
			}
			if req.Description != nil {
				auditDetail["description"] = truncateString(*req.Description, 160)
			}
			s, err := g.backend.UpdateSpace(r.Context(), id, req)
			if err != nil {
				g.appendAudit(meta, "codespace_update", "failure", auditDetail, err)
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
				return
			}
			g.appendAudit(meta, "codespace_update", "success", auditDetail, nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: s})
			return
		}
		if r.Method == http.MethodPost && action == "start" {
			// code-server is a "full environment" capability; require read+write+execute.
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			s, err := g.backend.StartSpace(r.Context(), id)
			if err != nil {
				g.appendAudit(meta, "codespace_start", "failure", map[string]any{"code_space_id": id}, err)
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
				return
			}
			auditDetail := map[string]any{"code_space_id": id}
			if s != nil {
				auditDetail["code_port"] = s.CodePort
			}
			g.appendAudit(meta, "codespace_start", "success", auditDetail, nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true, Data: s})
			return
		}
		if r.Method == http.MethodPost && action == "stop" {
			meta, ok := g.requirePermission(w, r, requiredPermissionFull)
			if !ok {
				return
			}
			if err := g.backend.StopSpace(r.Context(), id); err != nil {
				g.appendAudit(meta, "codespace_stop", "failure", map[string]any{"code_space_id": id}, err)
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
				return
			}
			g.appendAudit(meta, "codespace_stop", "success", map[string]any{"code_space_id": id}, nil)
			writeJSON(w, http.StatusOK, apiResp{OK: true})
			return
		}

		writeJSON(w, http.StatusNotFound, apiResp{OK: false, Error: "not found"})
		return
	}
}

func isPluginPlatformAPIPath(r *http.Request) bool {
	if r == nil || r.URL == nil {
		return false
	}
	p := strings.TrimSpace(r.URL.Path)
	return p == "/_redevplugin/api/plugins" || strings.HasPrefix(p, "/_redevplugin/api/plugins/")
}

func (g *Server) handleCodeServerProxy(w http.ResponseWriter, r *http.Request) {
	// VS Code Web uses `vsda` (WASM) for signing during the remote connection handshake.
	//
	// In Redeven, code-server is an external dependency and some distributions do not ship
	// the `vsda` web artifacts under /static/node_modules/vsda/..., which results in 404s
	// and delays during startup/reconnect loops.
	//
	// To keep codespace UX deterministic, we serve a minimal, compatible shim here.
	// Security note: this does not provide real signing; it matches the current behavior
	// when vsda is missing (the client falls back to no-op signing).
	if maybeServeVSDAWebShim(w, r) {
		return
	}

	extScheme, extHost, err := externalOriginFromRequest(r)
	if err != nil {
		http.Error(w, "missing external origin", http.StatusBadRequest)
		return
	}
	codeSpaceID, ok := codeSpaceIDFromRequest(r)
	if !ok {
		http.Error(w, "not a codespace origin", http.StatusNotFound)
		return
	}
	localPrefix := localCodeSpaceBasePath(r)

	port, err := g.backend.ResolveCodeServerPort(r.Context(), codeSpaceID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	target := &url.URL{Scheme: "http", Host: fmt.Sprintf("127.0.0.1:%d", port)}
	origin := fmt.Sprintf("%s://%s", extScheme, extHost)

	proxy := &httputil.ReverseProxy{
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(target)
			if localPrefix != "" {
				pr.Out.URL.Path = stripCodeSpaceProxyPrefix(pr.In.URL.Path, localPrefix)
				if pr.In.URL.RawPath != "" {
					pr.Out.URL.RawPath = stripCodeSpaceProxyPrefix(pr.In.URL.RawPath, localPrefix)
				} else {
					pr.Out.URL.RawPath = ""
				}
				pr.Out.URL.RawQuery = pr.In.URL.RawQuery
			}
			// code-server enforces host == origin.
			pr.Out.Host = extHost
			pr.Out.Header.Set("Origin", origin)
			// Hardening: ensure code-server getHost() is not polluted by forwarded headers.
			// (code-server prefers Forwarded/X-Forwarded-Host over Host)
			pr.Out.Header.Del("Forwarded")
			pr.Out.Header.Del("X-Forwarded-Host")
			pr.Out.Header.Del("X-Forwarded-Proto")
			pr.Out.Header.Del("X-Forwarded-For")
			pr.Out.Header.Del("X-Forwarded-Port")
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, e error) {
			http.Error(w, "upstream unavailable", http.StatusBadGateway)
		},
	}
	proxy.ServeHTTP(w, r)
}

func codeSpaceIDFromRequest(r *http.Request) (string, bool) {
	if route, ok := localUIRouteFromRequest(r); ok && route.kind == localUIRouteCodeSpace {
		id := strings.TrimSpace(route.codeSpaceID)
		if id == "" {
			return "", false
		}
		return id, true
	}
	_, host, err := externalOriginFromRequest(r)
	if err != nil {
		return "", false
	}
	return codeSpaceIDFromExternalHost(host)
}

func localCodeSpaceBasePath(r *http.Request) string {
	route, ok := localUIRouteFromRequest(r)
	if !ok || route.kind != localUIRouteCodeSpace {
		return ""
	}
	codeSpaceID := strings.TrimSpace(route.codeSpaceID)
	if codeSpaceID == "" {
		return ""
	}
	return "/cs/" + codeSpaceID
}

func portForwardIDFromRequest(r *http.Request) (string, bool) {
	if id := windowSessionRoute(r); id != "" {
		return id, true
	}
	if route, ok := localUIRouteFromRequest(r); ok && route.kind == localUIRoutePortForward {
		id := strings.TrimSpace(route.forwardID)
		if id == "" {
			return "", false
		}
		return id, true
	}
	_, host, err := externalOriginFromRequest(r)
	if err != nil {
		return "", false
	}
	return forwardIDFromExternalHost(host)
}

func localPortForwardBasePath(r *http.Request) string {
	route, ok := localUIRouteFromRequest(r)
	if !ok || route.kind != localUIRoutePortForward {
		return ""
	}
	return strings.TrimRight(strings.TrimSpace(route.proxyBasePath), "/")
}

func codespaceRequestRootPath(r *http.Request) string {
	if base := localCodeSpaceBasePath(r); base != "" {
		return base + "/"
	}
	return "/"
}

func stripCodeSpaceProxyPrefix(path string, prefix string) string {
	p := strings.TrimSpace(path)
	if p == "" {
		return "/"
	}
	if prefix == "" {
		return p
	}
	out := strings.TrimPrefix(p, prefix)
	if out == "" {
		return "/"
	}
	if !strings.HasPrefix(out, "/") {
		out = "/" + out
	}
	return out
}

const (
	vsdaWebJSSuffix   = "/static/node_modules/vsda/rust/web/vsda.js"
	vsdaWebWasmSuffix = "/static/node_modules/vsda/rust/web/vsda_bg.wasm"
)

var (
	vsdaWebShimJS = []byte(`(function () {
  // Minimal shim for VS Code web SignService.
  //
  // It implements:
  // - globalThis.vsda_web (what VS Code checks for)
  // - a best-effort AMD define() call to avoid loader warnings
  //
  // Security note: this does not provide real signing; it matches the no-op behavior
  // when vsda is unavailable.
  if (typeof globalThis === "undefined") return;

  function Validator() {}
  Validator.prototype.free = function () {};
  Validator.prototype.createNewMessage = function (original) { return String(original ?? ""); };
  Validator.prototype.validate = function () { return "ok"; };

  const impl = {
    default: async function () {},
    sign: function (salted_message) { return String(salted_message ?? ""); },
    validator: Validator
  };

  // VS Code checks this global directly (see signService.ts).
  if (typeof globalThis.vsda_web === "undefined") {
    globalThis.vsda_web = impl;
  }

  // VS Code's AMD loader expects a define() call; provide one to avoid warnings.
  try {
    const d = globalThis.define;
    if (typeof d === "function" && d.amd) {
      d([], function () { return impl; });
    }
  } catch {
    // ignore
  }
})();`)

	// The shim does not use the WASM bytes, but VS Code still fetches them.
	// Keep it non-empty so response.arrayBuffer() is stable across environments.
	vsdaWebShimWasm = []byte{
		0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
		0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
	}
)

func maybeServeVSDAWebShim(w http.ResponseWriter, r *http.Request) bool {
	if w == nil || r == nil || r.URL == nil {
		return false
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return false
	}

	p := r.URL.Path
	switch {
	case strings.HasSuffix(p, vsdaWebJSSuffix):
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodHead {
			return true
		}
		_, _ = w.Write(vsdaWebShimJS)
		return true
	case strings.HasSuffix(p, vsdaWebWasmSuffix):
		w.Header().Set("Content-Type", "application/wasm")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodHead {
			return true
		}
		_, _ = w.Write(vsdaWebShimWasm)
		return true
	default:
		return false
	}
}

type portForwardHealth struct {
	Status              string `json:"status"` // healthy|unreachable|unknown
	LastCheckedAtUnixMs int64  `json:"last_checked_at_unix_ms"`
	LatencyMs           int64  `json:"latency_ms"`
	LastError           string `json:"last_error"`
}

type portForwardView struct {
	ForwardID          string `json:"forward_id"`
	TargetURL          string `json:"target_url"`
	DefaultAppPath     string `json:"default_app_path"`
	Name               string `json:"name"`
	Description        string `json:"description"`
	HealthPath         string `json:"health_path"`
	InsecureSkipVerify bool   `json:"insecure_skip_verify"`
	AccessMode         string `json:"access_mode"`

	CreatedAtUnixMs    int64 `json:"created_at_unix_ms"`
	UpdatedAtUnixMs    int64 `json:"updated_at_unix_ms"`
	LastOpenedAtUnixMs int64 `json:"last_opened_at_unix_ms"`

	Health portForwardHealth `json:"health"`
}

func probePortForwardHealth(ctx context.Context, targetURL string, healthPath string, insecureSkipVerify bool) portForwardHealth {
	out := portForwardHealth{
		Status:              "unknown",
		LastCheckedAtUnixMs: time.Now().UnixMilli(),
		LatencyMs:           0,
		LastError:           "",
	}
	u, err := portforward.ParseTargetURL(strings.TrimSpace(targetURL))
	if err != nil || u == nil {
		out.LastError = truncateErr(err)
		return out
	}
	host := strings.TrimSpace(u.Host)
	if host == "" {
		out.LastError = "missing target host"
		return out
	}

	probeCtx, cancel := context.WithTimeout(ctx, 800*time.Millisecond)
	defer cancel()

	start := time.Now()
	if path := normalizePortForwardHealthPath(healthPath); path != "" {
		healthURL := *u
		healthURL.Path = path
		healthURL.RawQuery = ""
		healthURL.Fragment = ""
		req, err := http.NewRequestWithContext(probeCtx, http.MethodGet, healthURL.String(), nil)
		if err != nil {
			out.Status = "unreachable"
			out.LastError = truncateErr(err)
			return out
		}
		client := &http.Client{
			Timeout: 800 * time.Millisecond,
			Transport: &http.Transport{
				Proxy: http.ProxyFromEnvironment,
				DialContext: (&net.Dialer{
					Timeout:   800 * time.Millisecond,
					KeepAlive: 30 * time.Second,
				}).DialContext,
				ForceAttemptHTTP2:     false,
				TLSHandshakeTimeout:   800 * time.Millisecond,
				ResponseHeaderTimeout: 800 * time.Millisecond,
				TLSClientConfig: &tls.Config{
					InsecureSkipVerify: insecureSkipVerify,
				},
			},
		}
		resp, err := client.Do(req)
		latency := time.Since(start).Milliseconds()
		out.LatencyMs = latency
		if err != nil {
			out.Status = "unreachable"
			out.LastError = truncateErr(err)
			return out
		}
		defer resp.Body.Close()
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1024))
		if resp.StatusCode >= 200 && resp.StatusCode < 400 {
			out.Status = "healthy"
			return out
		}
		out.Status = "unreachable"
		out.LastError = fmt.Sprintf("health check returned HTTP %d", resp.StatusCode)
		return out
	}

	conn, err := (&net.Dialer{Timeout: 800 * time.Millisecond}).DialContext(probeCtx, "tcp", host)
	latency := time.Since(start).Milliseconds()

	if err != nil {
		out.Status = "unreachable"
		out.LatencyMs = latency
		out.LastError = truncateErr(err)
		return out
	}
	_ = conn.Close()

	out.Status = "healthy"
	out.LatencyMs = latency
	return out
}

func normalizePortForwardHealthPath(value string) string {
	path := strings.TrimSpace(value)
	if path == "" {
		return ""
	}
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	return path
}

func truncateErr(err error) string {
	if err == nil {
		return ""
	}
	s := strings.TrimSpace(err.Error())
	const max = 200
	if len(s) <= max {
		return s
	}
	return strings.TrimSpace(s[:max]) + "..."
}

func (g *Server) handlePortForwardProxy(w http.ResponseWriter, r *http.Request) {
	if g == nil || r == nil {
		http.Error(w, "app server not ready", http.StatusServiceUnavailable)
		return
	}
	if g.pf == nil {
		http.Error(w, "portforward not configured", http.StatusServiceUnavailable)
		return
	}

	extScheme, extHost, err := externalOriginFromRequest(r)
	if err != nil {
		http.Error(w, "missing external origin", http.StatusBadRequest)
		return
	}
	forwardID, ok := portForwardIDFromRequest(r)
	if !ok {
		http.Error(w, "not a port forward origin", http.StatusNotFound)
		return
	}
	localPrefix := localPortForwardBasePath(r)

	// Session status and the viewer document outlive the released network route.
	// The owner/full-permission guard still runs before any presentation is sent.
	if g.remoteDesktop != nil {
		if s, owner, found := g.remoteDesktop.ForForward(forwardID); found && g.guardRemoteDesktopSession(w, r, s, owner, localPrefix) {
			return
		}
	}
	if g.hostApps != nil {
		if s, owner, found := g.hostApps.ForForward(forwardID); found && g.guardHostApplicationSession(w, r, s, owner, localPrefix) {
			return
		}
	}

	fw, err := g.pf.GetForward(r.Context(), forwardID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if fw == nil {
		http.Error(w, "port forward not found", http.StatusNotFound)
		return
	}

	if g.remoteDesktop != nil {
		if s, owner, found := g.remoteDesktop.ForTarget(fw.TargetURL); found && g.guardRemoteDesktopSession(w, r, s, owner, localPrefix) {
			return
		}
	}
	if g.guardHostApplicationForward(w, r, fw.TargetURL, localPrefix) {
		return
	}

	if access, ok := g.pf.(interface {
		ForwardAccessContext(context.Context, string) (context.Context, func(), error)
	}); ok {
		requestCtx, release, err := access.ForwardAccessContext(r.Context(), forwardID)
		if err != nil {
			http.Error(w, "port forward no longer exists", http.StatusNotFound)
			return
		}
		defer release()
		r = r.WithContext(requestCtx)
	}
	targetURL, err := portforward.ParseTargetURL(strings.TrimSpace(fw.TargetURL))
	if err != nil {
		http.Error(w, "invalid port forward target", http.StatusInternalServerError)
		return
	}

	targetBase := &url.URL{Scheme: targetURL.Scheme, Host: targetURL.Host}
	targetOrigin := fmt.Sprintf("%s://%s", targetURL.Scheme, targetURL.Host)

	extOrigin := fmt.Sprintf("%s://%s", extScheme, extHost)
	extWsScheme := "ws"
	if extScheme == "https" {
		extWsScheme = "wss"
	}
	extWsOrigin := fmt.Sprintf("%s://%s", extWsScheme, extHost)
	extHTTPBase := extOrigin + localPrefix
	extWSBase := extWsOrigin + localPrefix

	transport := &http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: (&net.Dialer{
			Timeout:   5 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ForceAttemptHTTP2:     false,
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: 20 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		IdleConnTimeout:       90 * time.Second,
		MaxIdleConns:          100,
		MaxIdleConnsPerHost:   10,
		TLSClientConfig: &tls.Config{
			InsecureSkipVerify: fw.InsecureSkipVerify,
		},
		// Disable HTTP/2 to keep WebSocket upgrade behavior predictable.
		TLSNextProto: make(map[string]func(authority string, c *tls.Conn) http.RoundTripper),
	}

	proxy := &httputil.ReverseProxy{
		Transport: transport,
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(targetBase)
			if localPrefix != "" {
				pr.Out.URL.Path = stripCodeSpaceProxyPrefix(pr.In.URL.Path, localPrefix)
				if pr.In.URL.RawPath != "" {
					pr.Out.URL.RawPath = stripCodeSpaceProxyPrefix(pr.In.URL.RawPath, localPrefix)
				} else {
					pr.Out.URL.RawPath = ""
				}
				pr.Out.URL.RawQuery = pr.In.URL.RawQuery
			}

			// Compatibility-first: make the upstream believe it is serving its own origin.
			pr.Out.Host = targetURL.Host
			pr.Out.Header.Set("Origin", targetOrigin)
			if strings.TrimSpace(pr.Out.Header.Get("Referer")) != "" {
				pr.Out.Header.Set("Referer", targetOrigin)
			}

			// Let the Go transport manage gzip so ModifyResponse can safely rewrite HTML.
			pr.Out.Header.Del("Accept-Encoding")

			// Hardening: ensure upstream getHost() is not polluted by forwarded headers.
			pr.Out.Header.Del("Forwarded")
			pr.Out.Header.Del("X-Forwarded-Host")
			pr.Out.Header.Del("X-Forwarded-Proto")
			pr.Out.Header.Del("X-Forwarded-For")
			pr.Out.Header.Del("X-Forwarded-Port")
		},
		ModifyResponse: func(resp *http.Response) error {
			if resp == nil {
				return nil
			}

			// Only Runtime failures may carry the trusted proxy marker.
			resp.Header.Del(portForwardProxyErrorHeader)

			// Compatibility-first for embedded iframe + injected script.
			resp.Header.Del("Content-Security-Policy")
			resp.Header.Del("Content-Security-Policy-Report-Only")
			resp.Header.Del("X-Frame-Options")

			// Rewrite Location back to the sandbox origin when redirecting to the target itself.
			if loc := strings.TrimSpace(resp.Header.Get("Location")); loc != "" {
				resp.Header.Set("Location", rewriteLocationToProxy(loc, targetURL, localPrefix))
			}

			// Strip Domain from Set-Cookie so cookies bind to pf-* host.
			if sc := resp.Header.Values("Set-Cookie"); len(sc) > 0 {
				resp.Header.Del("Set-Cookie")
				for _, v := range sc {
					if setCookieName(v) == LocalUIPortForwardBrowserSessionCookieName {
						continue
					}
					resp.Header.Add("Set-Cookie", stripCookieDomain(v))
				}
			}

			ct := strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Type")))
			if !strings.Contains(ct, "text/html") {
				return nil
			}

			// Best-effort HTML rewrite for absolute URLs that point back to the target origin.
			const maxHTMLBytes = 2 << 20 // 2 MiB
			b, err := io.ReadAll(io.LimitReader(resp.Body, maxHTMLBytes+1))
			if err != nil {
				return err
			}
			_ = resp.Body.Close()

			// Too large: keep the original body (but it is already decompressed).
			if len(b) > maxHTMLBytes {
				resp.Body = io.NopCloser(bytes.NewReader(b))
				resp.ContentLength = int64(len(b))
				resp.Header.Set("Content-Length", fmt.Sprintf("%d", len(b)))
				return nil
			}

			rewritten := rewriteHTMLOrigins(string(b), targetURL, extHTTPBase, extWSBase)
			resp.Body = io.NopCloser(strings.NewReader(rewritten))
			resp.ContentLength = int64(len(rewritten))
			resp.Header.Set("Content-Length", fmt.Sprintf("%d", len(rewritten)))
			// Body was modified; validators are no longer reliable.
			resp.Header.Del("ETag")
			resp.Header.Del("Last-Modified")
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, e error) {
			w.Header().Set(portForwardProxyErrorHeader, portForwardProxyUpstreamUnavailable)
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "upstream unavailable", http.StatusBadGateway)
		},
	}

	proxy.ServeHTTP(w, r)
}

func setCookieName(value string) string {
	first, _, _ := strings.Cut(strings.TrimSpace(value), ";")
	name, _, ok := strings.Cut(first, "=")
	if !ok {
		return ""
	}
	return strings.TrimSpace(name)
}

func rewriteLocationToProxy(location string, target *url.URL, proxyBasePath string) string {
	loc := strings.TrimSpace(location)
	if loc == "" || target == nil {
		return location
	}
	u, err := url.Parse(loc)
	if err != nil || u == nil {
		return location
	}
	if strings.TrimSpace(u.Host) == "" {
		if strings.TrimSpace(proxyBasePath) != "" && strings.HasPrefix(loc, "/") && !strings.HasPrefix(loc, "//") &&
			strings.HasPrefix(u.EscapedPath(), "/") {
			path := u.EscapedPath()
			if strings.TrimSpace(path) == "" {
				path = "/"
			}
			if strings.TrimSpace(u.RawQuery) != "" {
				path += "?" + u.RawQuery
			}
			if strings.TrimSpace(u.Fragment) != "" {
				path += "#" + u.Fragment
			}
			return joinProxyBasePath(proxyBasePath, path)
		}
		return location
	}

	if !samePortForwardTargetOrigin(u, target) {
		return location
	}

	// Redirect within the target itself: rewrite back to the visible proxy path.
	// Remote pf-* origins stay root-relative; local /pf/<id> routes keep their prefix.
	path := u.EscapedPath()
	if strings.TrimSpace(path) == "" {
		path = "/"
	}
	if strings.TrimSpace(u.RawQuery) != "" {
		path += "?" + u.RawQuery
	}
	if strings.TrimSpace(u.Fragment) != "" {
		path += "#" + u.Fragment
	}
	return joinProxyBasePath(proxyBasePath, path)
}

func samePortForwardTargetOrigin(candidate *url.URL, target *url.URL) bool {
	if candidate == nil || target == nil {
		return false
	}
	targetScheme := strings.ToLower(strings.TrimSpace(target.Scheme))
	candidateScheme := strings.ToLower(strings.TrimSpace(candidate.Scheme))
	if candidateScheme == "" {
		candidateScheme = targetScheme
	}
	if (targetScheme != "http" && targetScheme != "https") || candidateScheme != targetScheme {
		return false
	}
	targetPort := strings.TrimSpace(target.Port())
	if targetPort == "" {
		targetPort = defaultPortForScheme(targetScheme)
	}
	candidatePort := strings.TrimSpace(candidate.Port())
	if candidatePort == "" {
		candidatePort = defaultPortForScheme(candidateScheme)
	}
	if targetPort == "" || candidatePort != targetPort {
		return false
	}
	targetHost := strings.ToLower(strings.TrimSpace(target.Hostname()))
	candidateHost := strings.ToLower(strings.TrimSpace(candidate.Hostname()))
	if targetHost == candidateHost {
		return true
	}
	return isPortForwardLoopbackHostname(targetHost) && isPortForwardLoopbackHostname(candidateHost)
}

func isPortForwardLoopbackHostname(hostname string) bool {
	host := strings.TrimSpace(strings.ToLower(hostname))
	if host == "localhost" {
		return true
	}
	addr, err := netip.ParseAddr(host)
	return err == nil && addr.Zone() == "" && !addr.Is4In6() && addr.IsLoopback()
}

func defaultPortForScheme(scheme string) string {
	switch strings.ToLower(strings.TrimSpace(scheme)) {
	case "https", "wss":
		return "443"
	case "http", "ws":
		return "80"
	default:
		return ""
	}
}

func stripCookieDomain(v string) string {
	raw := strings.TrimSpace(v)
	if raw == "" {
		return v
	}
	parts := strings.Split(raw, ";")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		t := strings.TrimSpace(p)
		if strings.HasPrefix(strings.ToLower(t), "domain=") {
			continue
		}
		out = append(out, t)
	}
	return strings.Join(out, "; ")
}

func rewriteHTMLOrigins(html string, target *url.URL, externalHTTPBase string, externalWSBase string) string {
	if html == "" || target == nil {
		return html
	}

	extHTTPBase := strings.TrimSpace(externalHTTPBase)
	extProtocolRelativeBase := ""
	if extHTTPBase != "" {
		if u, err := url.Parse(extHTTPBase); err == nil && u != nil {
			extProtocolRelativeBase = "//" + strings.TrimSpace(u.Host) + strings.TrimRight(strings.TrimSpace(u.EscapedPath()), "/")
		}
	}
	extWSBase := strings.TrimSpace(externalWSBase)

	targetHostPort := strings.TrimSpace(target.Host)
	targetHostname := strings.TrimSpace(target.Hostname())
	targetPort := strings.TrimSpace(target.Port())

	hosts := []string{targetHostPort}
	// Also rewrite the no-port variant when the target uses the default port for its scheme.
	if targetHostname != "" && targetPort != "" && targetPort == defaultPortForScheme(target.Scheme) {
		hosts = append(hosts, targetHostname)
	}

	out := html
	targetScheme := strings.ToLower(strings.TrimSpace(target.Scheme))
	targetWSScheme := "ws"
	if targetScheme == "https" {
		targetWSScheme = "wss"
	}
	for _, h := range hosts {
		if h == "" {
			continue
		}
		out = strings.ReplaceAll(out, targetScheme+"://"+h, extHTTPBase)
		out = strings.ReplaceAll(out, targetWSScheme+"://"+h, extWSBase)
		if extProtocolRelativeBase != "" {
			protocolRelativePattern := regexp.MustCompile(`(^|[^:])//` + regexp.QuoteMeta(h))
			out = protocolRelativePattern.ReplaceAllString(out, `${1}`+extProtocolRelativeBase)
		}
	}
	return out
}

func joinProxyBasePath(basePath string, targetPath string) string {
	base := strings.TrimRight("/"+strings.Trim(strings.TrimSpace(basePath), "/"), "/")
	if base == "" || base == "/" {
		base = ""
	}
	p := strings.TrimSpace(targetPath)
	if p == "" {
		p = "/"
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	// Never return a scheme-relative location (//host/path), which browsers
	// interpret as an external redirect.
	p = "/" + strings.TrimLeft(p, "/")
	if base == "" {
		return p
	}
	if p == "/" {
		return base + "/"
	}
	return base + p
}

func (g *Server) maybeRedirectCodespaceRootToWorkspace(w http.ResponseWriter, r *http.Request) bool {
	if g == nil || r == nil || g.backend == nil || r.URL == nil {
		return false
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return false
	}
	rootPath := codespaceRequestRootPath(r)
	if rootPath == "" || r.URL.Path != rootPath {
		return false
	}

	q := r.URL.Query()
	if strings.TrimSpace(q.Get("folder")) != "" || strings.TrimSpace(q.Get("workspace")) != "" {
		return false
	}

	codeSpaceID, ok := codeSpaceIDFromRequest(r)
	if !ok {
		return false
	}

	spaces, err := g.backend.ListSpaces(r.Context())
	if err != nil {
		return false
	}
	var workspacePath string
	for _, sp := range spaces {
		if sp.CodeSpaceID != codeSpaceID {
			continue
		}
		workspacePath = strings.TrimSpace(sp.WorkspacePath)
		break
	}
	if workspacePath == "" {
		return false
	}

	q.Set("folder", workspacePath)
	q.Del("workspace")

	u := &url.URL{Path: rootPath, RawQuery: q.Encode()}
	http.Redirect(w, r, u.String(), http.StatusFound)
	return true
}

func externalOriginFromRequest(r *http.Request) (scheme string, host string, err error) {
	if r == nil {
		return "", "", errors.New("nil request")
	}
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin != "" {
		u, err := url.Parse(origin)
		if err != nil || u == nil {
			return "", "", errors.New("invalid origin")
		}
		scheme = strings.ToLower(strings.TrimSpace(u.Scheme))
		host = strings.ToLower(strings.TrimSpace(u.Host))
		if (scheme != "http" && scheme != "https") || host == "" {
			return "", "", errors.New("invalid origin")
		}
		return scheme, host, nil
	}

	scheme = strings.ToLower(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")))
	if scheme == "" {
		if r.TLS != nil {
			scheme = "https"
		} else {
			scheme = "http"
		}
	}
	if scheme != "http" && scheme != "https" {
		return "", "", errors.New("invalid origin")
	}

	host = strings.ToLower(strings.TrimSpace(r.Host))
	if host == "" {
		host = strings.ToLower(strings.TrimSpace(r.Header.Get("Host")))
	}
	if host == "" {
		return "", "", errors.New("missing origin")
	}
	return scheme, host, nil
}

func channelIDFromRequest(r *http.Request) (string, error) {
	if r != nil {
		channelID := strings.TrimSpace(r.Header.Get(sessionhop.HeaderChannelID))
		if channelID != "" {
			return channelID, nil
		}
	}
	return channelIDFromEnvOriginRequest(r)
}

func channelIDFromEnvOriginRequest(r *http.Request) (string, error) {
	_, host, err := externalOriginFromRequest(r)
	if err != nil {
		return "", err
	}
	return channelIDFromEnvOriginHost(host)
}

func channelIDFromEnvOriginHost(host string) (string, error) {
	hostNoPort := strings.TrimSpace(host)
	if i := strings.IndexByte(hostNoPort, ':'); i >= 0 {
		hostNoPort = hostNoPort[:i]
	}
	parts := strings.Split(hostNoPort, ".")
	if len(parts) < 2 {
		return "", errors.New("missing session origin label")
	}

	// Env App sessions inject a second label: "ch-<base32(channel_id)>"
	chLabel := strings.ToLower(strings.TrimSpace(parts[1]))
	if !strings.HasPrefix(chLabel, "ch-") {
		return "", errors.New("missing channel label")
	}
	enc := strings.TrimSpace(strings.TrimPrefix(chLabel, "ch-"))
	if enc == "" {
		return "", errors.New("invalid channel label")
	}

	dec, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.ToUpper(enc))
	if err != nil {
		return "", errors.New("invalid channel label encoding")
	}
	channelID := strings.TrimSpace(string(dec))
	if channelID == "" {
		return "", errors.New("invalid channel id")
	}
	return channelID, nil
}

func codeSpaceIDFromExternalHost(host string) (string, bool) {
	host = strings.TrimSpace(host)
	if host == "" {
		return "", false
	}
	// Remove port if present (domain names only).
	hostNoPort := host
	if i := strings.IndexByte(hostNoPort, ':'); i >= 0 {
		hostNoPort = hostNoPort[:i]
	}
	firstLabel := strings.Split(hostNoPort, ".")[0]
	firstLabel = strings.ToLower(strings.TrimSpace(firstLabel))
	if !strings.HasPrefix(firstLabel, "cs-") {
		return "", false
	}
	id := strings.TrimPrefix(firstLabel, "cs-")
	id = strings.TrimSpace(id)
	if id == "" {
		return "", false
	}
	return id, true
}

func forwardIDFromExternalHost(host string) (string, bool) {
	host = strings.TrimSpace(host)
	if host == "" {
		return "", false
	}
	// Remove port if present (domain names only).
	hostNoPort := host
	if i := strings.IndexByte(hostNoPort, ':'); i >= 0 {
		hostNoPort = hostNoPort[:i]
	}
	firstLabel := strings.Split(hostNoPort, ".")[0]
	firstLabel = strings.ToLower(strings.TrimSpace(firstLabel))
	if !strings.HasPrefix(firstLabel, "pf-") {
		return "", false
	}
	id := strings.TrimPrefix(firstLabel, "pf-")
	id = strings.TrimSpace(id)
	if id == "" {
		return "", false
	}
	return id, true
}

type originRole int

const (
	originRoleUnknown originRole = iota
	originRoleEnv
	originRoleCodeSpace
	originRolePortForward
)

func originRoleFromRequest(r *http.Request) originRole {
	_, host, err := externalOriginFromRequest(r)
	if err != nil {
		return originRoleUnknown
	}
	return originRoleFromHost(host)
}

func originRoleFromHost(host string) originRole {
	hostNoPort := strings.TrimSpace(host)
	if i := strings.IndexByte(hostNoPort, ':'); i >= 0 {
		hostNoPort = hostNoPort[:i]
	}
	first := strings.ToLower(strings.TrimSpace(strings.Split(hostNoPort, ".")[0]))
	switch {
	case strings.HasPrefix(first, "env-"):
		return originRoleEnv
	case strings.HasPrefix(first, "cs-"):
		return originRoleCodeSpace
	case strings.HasPrefix(first, "pf-"):
		return originRolePortForward
	default:
		return originRoleUnknown
	}
}

func (g *Server) dispatchExtensionAPI(w http.ResponseWriter, r *http.Request, aiSvc *ai.Service, meta *session.Meta) {
	switch {
	case r.URL.Path == "/_redeven_proxy/api/ai/agent-plugins" || strings.HasPrefix(r.URL.Path, "/_redeven_proxy/api/ai/agent-plugins/"):
		g.handleAgentPlugins(w, r, aiSvc, meta)
		return
	case r.URL.Path == "/_redeven_proxy/api/ai/mcp/oauth/start" || r.URL.Path == "/_redeven_proxy/api/ai/mcp/oauth/status" || r.URL.Path == "/_redeven_proxy/api/ai/mcp/oauth/cancel":
		g.handleMCPOAuth(w, r, aiSvc, meta)
		return
	case r.URL.Path == "/_redeven_proxy/api/ai/mcp" || r.URL.Path == "/_redeven_proxy/api/ai/mcp/check":
		g.handleMCPManagement(w, r, aiSvc, meta)
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/skills":
		catalog, err := aiSvc.ListSkillsCatalog()
		if err != nil {
			g.appendAudit(meta, "ai_skills_list", "failure", nil, err)
			writeAISkillError(w, http.StatusServiceUnavailable, err)
			return
		}
		g.appendAudit(meta, "ai_skills_list", "success", map[string]any{"catalog_version": catalog.CatalogVersion}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: catalog})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/skills/reload":
		catalog, err := aiSvc.ReloadSkillsCatalog()
		if err != nil {
			g.appendAudit(meta, "ai_skills_reload", "failure", nil, err)
			writeAISkillError(w, http.StatusServiceUnavailable, err)
			return
		}
		g.appendAudit(meta, "ai_skills_reload", "success", map[string]any{"catalog_version": catalog.CatalogVersion}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: catalog})
		return

	case r.Method == http.MethodPut && r.URL.Path == "/_redeven_proxy/api/ai/skills/toggles":
		var body struct {
			Patches []ai.SkillTogglePatch `json:"patches"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if len(body.Patches) == 0 {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "missing patches"})
			return
		}
		catalog, err := aiSvc.PatchSkillToggles(body.Patches)
		if err != nil {
			g.appendAudit(meta, "ai_skills_toggle_update", "failure", map[string]any{"patches": len(body.Patches)}, err)
			writeAISkillError(w, http.StatusBadRequest, err)
			return
		}
		g.appendAudit(meta, "ai_skills_toggle_update", "success", map[string]any{"patches": len(body.Patches), "catalog_version": catalog.CatalogVersion}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: catalog})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/skills":
		var body struct {
			Scope       string `json:"scope"`
			Name        string `json:"name"`
			Description string `json:"description"`
			Body        string `json:"body,omitempty"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		catalog, err := aiSvc.CreateSkill(body.Scope, body.Name, body.Description, body.Body)
		if err != nil {
			g.appendAudit(meta, "ai_skills_create", "failure", map[string]any{"scope": strings.TrimSpace(body.Scope), "name": strings.TrimSpace(body.Name)}, err)
			writeAISkillError(w, http.StatusBadRequest, err)
			return
		}
		g.appendAudit(meta, "ai_skills_create", "success", map[string]any{"scope": strings.TrimSpace(body.Scope), "name": strings.TrimSpace(body.Name), "catalog_version": catalog.CatalogVersion}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: catalog})
		return

	case r.Method == http.MethodDelete && r.URL.Path == "/_redeven_proxy/api/ai/skills":
		var body struct {
			Scope string `json:"scope"`
			Name  string `json:"name"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		catalog, err := aiSvc.DeleteSkill(body.Scope, body.Name)
		if err != nil {
			g.appendAudit(meta, "ai_skills_delete", "failure", map[string]any{"scope": strings.TrimSpace(body.Scope), "name": strings.TrimSpace(body.Name)}, err)
			writeAISkillError(w, http.StatusBadRequest, err)
			return
		}
		g.appendAudit(meta, "ai_skills_delete", "success", map[string]any{"scope": strings.TrimSpace(body.Scope), "name": strings.TrimSpace(body.Name), "catalog_version": catalog.CatalogVersion}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: catalog})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/skills/import/github/catalog":
		query := r.URL.Query()
		req := ai.SkillGitHubCatalogRequest{
			Repo:        strings.TrimSpace(query.Get("repo")),
			Ref:         strings.TrimSpace(query.Get("ref")),
			BasePath:    strings.TrimSpace(query.Get("base_path")),
			ForceReload: strings.EqualFold(strings.TrimSpace(query.Get("force_reload")), "true"),
		}
		out, err := aiSvc.ListGitHubSkillCatalog(req)
		if err != nil {
			g.appendAudit(meta, "ai_skills_github_catalog_list", "failure", map[string]any{"repo": req.Repo, "ref": req.Ref, "base_path": req.BasePath}, err)
			writeAISkillError(w, http.StatusServiceUnavailable, err)
			return
		}
		g.appendAudit(meta, "ai_skills_github_catalog_list", "success", map[string]any{"repo": out.Source.Repo, "ref": out.Source.Ref, "base_path": out.Source.BasePath, "skills": len(out.Skills)}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/skills/import/github/validate":
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body ai.SkillGitHubImportRequest
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		out, err := aiSvc.ValidateGitHubSkillImport(body)
		if err != nil {
			g.appendAudit(meta, "ai_skills_github_validate", "failure", map[string]any{"scope": strings.TrimSpace(body.Scope), "repo": strings.TrimSpace(body.Repo), "ref": strings.TrimSpace(body.Ref), "paths": len(body.Paths), "url": strings.TrimSpace(body.URL) != ""}, err)
			writeAISkillError(w, http.StatusBadRequest, err)
			return
		}
		g.appendAudit(meta, "ai_skills_github_validate", "success", map[string]any{"scope": strings.TrimSpace(body.Scope), "repo": strings.TrimSpace(body.Repo), "ref": strings.TrimSpace(body.Ref), "resolved": len(out.Resolved)}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/skills/import/github":
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body ai.SkillGitHubImportRequest
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		out, err := aiSvc.ImportGitHubSkills(body)
		if err != nil {
			g.appendAudit(meta, "ai_skills_github_import", "failure", map[string]any{"scope": strings.TrimSpace(body.Scope), "repo": strings.TrimSpace(body.Repo), "ref": strings.TrimSpace(body.Ref), "paths": len(body.Paths), "url": strings.TrimSpace(body.URL) != ""}, err)
			writeAISkillError(w, http.StatusBadRequest, err)
			return
		}
		g.appendAudit(meta, "ai_skills_github_import", "success", map[string]any{"scope": strings.TrimSpace(body.Scope), "repo": strings.TrimSpace(body.Repo), "ref": strings.TrimSpace(body.Ref), "imports": len(out.Imports), "catalog_version": out.Catalog.CatalogVersion}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/skills/sources":
		out, err := aiSvc.ListSkillSources()
		if err != nil {
			g.appendAudit(meta, "ai_skills_sources_list", "failure", nil, err)
			writeAISkillError(w, http.StatusServiceUnavailable, err)
			return
		}
		g.appendAudit(meta, "ai_skills_sources_list", "success", map[string]any{"items": len(out.Items)}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
		return

	case r.Method == http.MethodPost && r.URL.Path == "/_redeven_proxy/api/ai/skills/reinstall":
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		var body struct {
			Paths     []string `json:"paths"`
			Overwrite bool     `json:"overwrite,omitempty"`
		}
		if err := dec.Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid json"})
			return
		}
		out, err := aiSvc.ReinstallSkills(body.Paths, body.Overwrite)
		if err != nil {
			g.appendAudit(meta, "ai_skills_reinstall", "failure", map[string]any{"paths": len(body.Paths), "overwrite": body.Overwrite}, err)
			writeAISkillError(w, http.StatusBadRequest, err)
			return
		}
		g.appendAudit(meta, "ai_skills_reinstall", "success", map[string]any{"paths": len(body.Paths), "reinstalled": len(out.Reinstalled), "catalog_version": out.Catalog.CatalogVersion}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/skills/browse/tree":
		query := r.URL.Query()
		skillPath := strings.TrimSpace(query.Get("skill_path"))
		dir := strings.TrimSpace(query.Get("dir"))
		out, err := aiSvc.BrowseSkillTree(skillPath, dir)
		if err != nil {
			g.appendAudit(meta, "ai_skills_browse_tree", "failure", map[string]any{"skill_path": skillPath, "dir": dir}, err)
			writeAISkillError(w, http.StatusBadRequest, err)
			return
		}
		g.appendAudit(meta, "ai_skills_browse_tree", "success", map[string]any{"skill_path": skillPath, "dir": out.Dir, "entries": len(out.Entries)}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
		return

	case r.Method == http.MethodGet && r.URL.Path == "/_redeven_proxy/api/ai/skills/browse/file":
		query := r.URL.Query()
		skillPath := strings.TrimSpace(query.Get("skill_path"))
		filePath := strings.TrimSpace(query.Get("file"))
		encoding := strings.TrimSpace(query.Get("encoding"))
		maxBytes := 0
		if raw := strings.TrimSpace(query.Get("max_bytes")); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n <= 0 {
				writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid max_bytes"})
				return
			}
			maxBytes = n
		}
		out, err := aiSvc.BrowseSkillFile(skillPath, filePath, encoding, maxBytes)
		if err != nil {
			g.appendAudit(meta, "ai_skills_browse_file", "failure", map[string]any{"skill_path": skillPath, "file": filePath, "encoding": encoding}, err)
			writeAISkillError(w, http.StatusBadRequest, err)
			return
		}
		g.appendAudit(meta, "ai_skills_browse_file", "success", map[string]any{"skill_path": skillPath, "file": out.File, "encoding": out.Encoding, "truncated": out.Truncated}, nil)
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
		return

	default:
		http.NotFound(w, r)
	}
}
