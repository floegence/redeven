package agent

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base32"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	livev1 "github.com/floegence/floeterm/terminal-go/livev1"
	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/accessproxy"
	"github.com/floegence/redeven/internal/accessrpc"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/auditlog"
	"github.com/floegence/redeven/internal/browserinstall"
	"github.com/floegence/redeven/internal/codeapp"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/diagnostics"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/fs"
	"github.com/floegence/redeven/internal/gitrepo"
	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/logsafe"
	"github.com/floegence/redeven/internal/monitor"
	"github.com/floegence/redeven/internal/periodic"
	"github.com/floegence/redeven/internal/portforward"
	"github.com/floegence/redeven/internal/redevpluginintegration"
	"github.com/floegence/redeven/internal/rpcutil"
	"github.com/floegence/redeven/internal/runtimecloud"
	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
	"github.com/floegence/redeven/internal/runtimeidentity"
	"github.com/floegence/redeven/internal/runtimeproxy"
	"github.com/floegence/redeven/internal/runtimeservice"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
	"github.com/floegence/redeven/internal/storagecontract"
	syssvc "github.com/floegence/redeven/internal/sys"
	"github.com/floegence/redeven/internal/terminal"
	processruntime "github.com/floegence/redevplugin/v3/pkg/process"
)

const (
	controlRPCTypeRegister    uint32 = 41001
	controlRPCTypeHeartbeat   uint32 = 41002
	controlRPCTypeGrantServer uint32 = 41003 // notify
)

func resolveComputerHelper(stateDir string) string {
	// The managed browser is the default target. Resource paths are derived
	// from the executable or explicit configuration; never from the process
	// working directory, which is not stable for packaged or remote runtimes.
	executable, err := os.Executable()
	if err == nil {
		executable, err = filepath.EvalSymlinks(executable)
	}
	helper := firstRegularFile(computerHelperCandidates(executable, stateDir))
	if helper == "" && strings.TrimSpace(os.Getenv("REDEVEN_COMPUTER_HOST_HELPER_PATH")) == "" {
		if err == nil {
			archive := filepath.Join(filepath.Dir(executable), "computer.zip")
			if _, statErr := os.Stat(archive); statErr == nil {
				helper, err = browserinstall.PrepareComputerHelpers(archive, storagecontract.LocationPath(stateDir, "computer"))
			}
		}
		if err != nil {
			slog.Warn("computer helper resources unavailable", "error", err)
		}
	}
	return helper
}

func ThemeCommandRuntime(stateDir string) (string, string, error) {
	helper := resolveComputerHelper(stateDir)
	if helper == "" {
		return "", "", errors.New("bundled Runtime tools are unavailable")
	}
	command := filepath.Join(filepath.Dir(helper), "themeCommand.mjs")
	if firstRegularFile([]string{command}) == "" {
		return "", "", errors.New("theme command is unavailable in this Runtime bundle")
	}
	return computerNodePath(helper), command, nil
}

func computerUseRuntime(stateDir string) (ai.TargetToolExecutor, ai.TargetResolver) {
	helper := resolveComputerHelper(stateDir)
	if helper == "" {
		slog.Warn("browser connection components unavailable", "reason", "browser_resources_missing")
	}
	registry := ai.NewTargetRegistry()
	target := ai.TargetDescriptor{
		ID: "browser-main", Kind: "browser.managed", DisplayName: "Redeven Managed Browser",
		Locality: "local", Capabilities: []string{"observe", "interaction"},
		State: "setup_required", PermissionState: "helper_missing", Ready: false,
	}

	if err := registry.Register(target); err != nil {
		return nil, registry
	}
	executors := make(map[string]ai.TargetToolExecutor)
	if helper != "" {
		target.State, target.PermissionState = "stopped", "not_checked"
		_ = registry.Update(target)
		executors["browser-main"] = ai.NewPlaywrightTargetExecutor(computerNodePath(helper), helper, filepath.Join(storagecontract.LocationPath(stateDir, "computer"), "profiles"))
		if connected := strings.TrimSpace(os.Getenv("REDEVEN_COMPUTER_CONNECTED_CDP_URL")); connected != "" {
			connectedExecutor := ai.NewPlaywrightTargetExecutor(computerNodePath(helper), helper, filepath.Join(storagecontract.LocationPath(stateDir, "computer"), "profiles"))
			connectedExecutor.CDPURL = connected
			connectedExecutor.TabID = strings.TrimSpace(os.Getenv("REDEVEN_COMPUTER_CONNECTED_TAB_ID"))
			connectedExecutor.BrowserContextID = strings.TrimSpace(os.Getenv("REDEVEN_COMPUTER_CONNECTED_PROFILE_ID"))
			_ = registry.Register(ai.TargetDescriptor{ID: "browser-connected", Kind: "browser.connected", DisplayName: "Connected Chrome", Locality: "local", Capabilities: []string{"observe", "interaction"}, State: "stopped", PermissionState: "not_checked", Ready: false})
			executors["browser-connected"] = connectedExecutor
		}
	}
	if nativeHelper := firstRegularFile(nativeComputerHelperCandidates(os.Args[0])); nativeHelper != "" && runtime.GOOS == "darwin" {
		// The inventory adapter is internal. Only its discovered application
		// windows become selectable and executable target identities.
		executors["desktop-main"] = ai.NewNativeDesktopTargetExecutor(nativeHelper)
	}
	registerVirtualDesktop(stateDir, registry, executors)
	runtime := ai.NewComputerUseRuntime(registry, executors, storagecontract.LocationPath(stateDir, "flower_media"))
	runtime.ConfigureManagedBrowser(storagecontract.LocationPath(stateDir, "computer"))
	return runtime, runtime
}

func computerNodePath(helper string) string {
	if configured := strings.TrimSpace(os.Getenv("REDEVEN_COMPUTER_NODE_PATH")); configured != "" {
		return configured
	}
	return filepath.Join(filepath.Dir(helper), "node")
}

func nativeComputerHelperCandidates(executablePath string) []string {
	candidates := make([]string, 0, 3)
	if configured := strings.TrimSpace(os.Getenv("REDEVEN_COMPUTER_NATIVE_HELPER_PATH")); configured != "" {
		return []string{configured}
	}
	executableDir := filepath.Dir(executablePath)
	candidates = append(candidates,
		filepath.Join(executableDir, "redeven-computer-host"),
		filepath.Join(executableDir, "computer", "redeven-computer-host"),
		filepath.Join(executableDir, "..", "computer", "redeven-computer-host"),
	)
	return candidates
}

func computerHelperCandidates(executablePath, stateDir string) []string {
	candidates := make([]string, 0, 8)
	if configured := strings.TrimSpace(os.Getenv("REDEVEN_COMPUTER_HOST_HELPER_PATH")); configured != "" {
		return []string{configured}
	}
	executableDir := filepath.Dir(executablePath)
	candidates = append(candidates,
		filepath.Join(executableDir, "computer", "redevenComputerHost.mjs"),
		filepath.Join(executableDir, "..", "Resources", "computer", "redevenComputerHost.mjs"),
		filepath.Join(executableDir, "redevenComputerHost.mjs"),
		filepath.Join(storagecontract.LocationPath(stateDir, "computer"), "redevenComputerHost.mjs"),
	)
	return candidates
}

func firstRegularFile(candidates []string) string {
	for _, candidate := range candidates {
		if !filepath.IsAbs(candidate) {
			continue
		}
		info, err := os.Stat(candidate)
		if err == nil && !info.IsDir() {
			return candidate
		}
	}
	return ""
}

// Floe app ids.
const (
	FloeAppRedevenAgent = "com.floegence.redeven.agent"
	FloeAppRedevenCode  = "com.floegence.redeven.code"
	// FloeAppRedevenPortForward proxies an arbitrary HTTP service reachable from the agent.
	FloeAppRedevenPortForward = "com.floegence.redeven.portforward"
)

func isSupportedFloeApp(floeApp string) bool {
	switch strings.TrimSpace(floeApp) {
	case FloeAppRedevenAgent, FloeAppRedevenCode, FloeAppRedevenPortForward:
		return true
	default:
		return false
	}
}

const (
	maintenanceOpNone    int32 = 0
	maintenanceOpUpgrade int32 = 1
	maintenanceOpRestart int32 = 2
)

type Options struct {
	Config *config.Config
	// ConfigPath is the path used to load the config file (used to derive state_dir).
	ConfigPath string
	StateRoot  string
	// InstanceID is a per-process runtime identity used by desktop lifecycle diagnostics.
	InstanceID string
	// LocalUIBind is the requested Local UI bind address before dynamic port resolution.
	LocalUIBind string
	// LocalUIEnabled indicates Local UI is enabled (e.g. `redeven run --mode hybrid|local`).
	//
	// When enabled, the agent is allowed to start even without a full bootstrap config.
	LocalUIEnabled bool
	// ControlChannelEnabled indicates whether the agent should connect to the control-plane control channel.
	//
	// In Local mode, this should be false even when the config is fully bootstrapped.
	ControlChannelEnabled bool
	// DisableSelfUpgrade keeps packaged shells on their signed installer path.
	DisableSelfUpgrade bool
	// EffectiveRunMode reports the current runtime mode exposed to the UI/control plane.
	EffectiveRunMode string
	// RemoteEnabled reports whether the current process has the remote control channel enabled.
	RemoteEnabled bool
	// LogOutput overrides the default runtime log sink.
	//
	// IMPORTANT: callers that reserve stdout for a machine protocol must pass
	// a non-stdout sink so agent services cannot corrupt the protocol stream.
	LogOutput io.Writer

	Version   string
	Commit    string
	BuildTime string

	// OnControlConnected is called once after the agent successfully connects to the
	// remote control channel and completes the initial register call.
	//
	// This hook is intended for CLI UX (e.g., printing the environment access URL)
	// and must not be used for authorization decisions.
	OnControlConnected func()
	// OnControlConnecting is called before a control-channel connection attempt.
	OnControlConnecting func()
	// OnControlRetry is called after a failed control-channel attempt with a
	// redacted Flowersec diagnostic and the retry delay.
	OnControlRetry func(flowersec.ConnectionDiagnostic, time.Duration)
	// OnControlFailed reports terminal recovery guidance without changing local availability.
	OnControlFailed func(runtimeservice.CloudLinkBinding)
	// OnControlDisabled is called when the runtime starts without a control channel.
	OnControlDisabled func()

	AccessGate             *accessgate.Gate
	PluginRuntimeAuthority *redevpluginintegration.RuntimeProcessAuthority
	ResolveProcessSecret   processruntime.SecretResolver
}

type Agent struct {
	gatewayMember gatewayMemberOwner
	cfg           *config.Config
	log           *slog.Logger

	audit *auditlog.Store
	diag  *diagnostics.Store

	version   string
	commit    string
	buildTime string

	agentHomeAbs            string
	filesystemScope         *filesystemscope.Registry
	shell                   string
	stateDir                string
	configPath              string
	accessIdentity          *runtimeidentity.AccessIdentity
	instanceID              string
	binaryPath              string
	localUIBind             string
	processStartedAtMs      int64
	pluginProcessGeneration string

	term                   *terminal.Manager
	mon                    *monitor.Service
	sys                    *syssvc.Service
	code                   *codeapp.Service
	browserRuntime         *ai.ComputerUseRuntime
	pluginSessionLifecycle pluginSessionLifecycle

	maintenanceOp          atomic.Int32
	maintenanceState       maintenanceSnapshotStore
	maintenanceMarkerStore *runtimeMaintenanceMarkerStore

	cloudLinkMu         sync.Mutex
	mu                  sync.Mutex
	spendLedgerMu       sync.Mutex
	spendCutoverChecked bool
	spendCutoverUnixS   int64
	sessions            map[string]*activeSession // channel_id -> session
	sessionStopping     bool
	pluginSessions      *authenticatedPluginSessionRegistry
	sessionWG           sync.WaitGroup
	pluginCloseMu       sync.Mutex
	pluginClosing       bool
	pluginCloseWG       sync.WaitGroup

	controlConnectedOnce          sync.Once
	controlRegistered             bool
	controlCredentialsUnavailable bool
	controlBusinessRejected       bool
	controlFailure                *flowersec.ConnectionDiagnostic
	controlLifecycleMu            sync.Mutex
	onControlConnected            func()
	onControlConnecting           func()
	onControlRetry                func(flowersec.ConnectionDiagnostic, time.Duration)
	onControlFailed               func(runtimeservice.CloudLinkBinding)
	onControlDisabled             func()
	runCtx                        context.Context
	controlCancel                 context.CancelFunc
	controlLoopDone               chan struct{}
	controlController             *flowersec.ConnectionController
	controlRPC                    rpcutil.Caller
	controlRPCSerial              uint64
	controlRPCCallMu              sync.Mutex
	controlArtifact               controlArtifactSessionBinding
	// Optional diagnostics observe completed calls without changing authority or retries.
	controlGrantObserver func(context.Context, json.RawMessage)
	controlRPCObserver   func(uint32, time.Duration, error)
	controlTrustRoots    *x509.CertPool

	localUIEnabled          bool
	controlChannelEnabled   bool
	selfUpgradeDisabled     bool
	effectiveRunMode        string
	remoteEnabled           bool
	accessGate              *accessgate.Gate
	gitRuntime              *gitruntime.Runtime
	runtimeWorkloads        *runtimeservice.WorkloadManager
	runtimeWorkloadSequence atomic.Uint64
}

// activeSession represents a server-side Flowersec channel session handled by the agent.
//
// NOTE: This is an in-memory registry used for UI/auditing; it must not be used for authorization decisions.
type activeSession struct {
	cloudBindingPublicID   string
	cloudBindingGeneration int64
	cloudRouteRevision     int64
	cancel                 context.CancelFunc
	meta                   session.Meta
	grantDigest            [sha256.Size]byte
	grantExpiresAt         int64
	connectedAtUnixMs      int64 // set after the Flowersec connection succeeds
	pluginGeneration       PluginSessionGeneration
	runtimeLease           *runtimeservice.WorkloadLease
}

func New(opts Options) (*Agent, error) {
	if opts.Config == nil {
		return nil, errors.New("missing config")
	}
	if err := opts.Config.ValidateLocalMinimal(); err != nil {
		return nil, err
	}

	filesystemScope, err := filesystemscope.NewRegistry(opts.Config)
	if err != nil {
		return nil, err
	}
	agentHomeAbs := filesystemScope.HomePathAbs()

	logger, err := newLogger(strings.TrimSpace(opts.Config.LogFormat), strings.TrimSpace(opts.Config.LogLevel), opts.LogOutput)
	if err != nil {
		return nil, err
	}

	shell := strings.TrimSpace(opts.Config.Shell)
	if shell == "" {
		shell = strings.TrimSpace(os.Getenv("SHELL"))
	}
	if shell == "" {
		shell = "/bin/bash"
	}

	cfgPath := strings.TrimSpace(opts.ConfigPath)
	if cfgPath == "" {
		layout, err := config.DefaultStateLayout()
		if err != nil {
			return nil, err
		}
		cfgPath = layout.ConfigPath
	}
	cfgPathAbs := cfgPath
	stateDir := filepath.Dir(cfgPathAbs)
	stateRoot := strings.TrimSpace(opts.StateRoot)
	if stateRoot == "" {
		resolvedStateRoot, err := config.ResolveStateRoot("")
		if err != nil {
			return nil, err
		}
		stateRoot = resolvedStateRoot
	}
	binaryPath, err := runtimeidentity.CurrentExecutablePath()
	if err != nil {
		return nil, fmt.Errorf("resolve Redeven executable identity: %w", err)
	}
	pluginProcessGeneration := strings.TrimSpace(opts.InstanceID)
	if opts.PluginRuntimeAuthority != nil {
		authorityGeneration := strings.TrimSpace(opts.PluginRuntimeAuthority.ProcessGeneration())
		if pluginProcessGeneration == "" || authorityGeneration != pluginProcessGeneration {
			return nil, errors.New("plugin runtime authority does not match runtime instance")
		}
	} else if pluginProcessGeneration == "" {
		pluginProcessGeneration, err = randomOpaqueID(20)
		if err != nil {
			return nil, fmt.Errorf("create plugin process generation: %w", err)
		}
	}
	accessIdentity, err := runtimeidentity.LoadAccessIdentity(stateDir)
	if err != nil {
		return nil, fmt.Errorf("load Runtime access identity: %w", err)
	}
	runtimeWorkloads := runtimeservice.NewWorkloadManager()
	terminalManager := terminal.NewManagerWithScope(shell, filesystemScope, storagecontract.TerminalShellInitRoot(stateDir), logger)
	if err := terminalManager.SetHistoryRetentionDefaults(opts.Config.TerminalHistoryRetention); err != nil {
		terminalManager.Cleanup()
		return nil, fmt.Errorf("configure terminal history retention: %w", err)
	}
	if err := terminalManager.EnablePersistentGroups(filepath.Join(storagecontract.LocationPath(stateDir, "terminal"), "groups.sqlite")); err != nil {
		terminalManager.Cleanup()
		return nil, fmt.Errorf("open terminal group catalog: %w", err)
	}
	if err := terminalManager.EnablePersistentViews(filepath.Join(storagecontract.LocationPath(stateDir, "terminal"), "views.sqlite")); err != nil {
		terminalManager.Cleanup()
		return nil, fmt.Errorf("open terminal view catalog: %w", err)
	}
	a := &Agent{
		cfg:                     opts.Config,
		log:                     logger,
		version:                 strings.TrimSpace(opts.Version),
		commit:                  strings.TrimSpace(opts.Commit),
		buildTime:               strings.TrimSpace(opts.BuildTime),
		agentHomeAbs:            agentHomeAbs,
		filesystemScope:         filesystemScope,
		shell:                   shell,
		stateDir:                stateDir,
		configPath:              cfgPathAbs,
		accessIdentity:          accessIdentity,
		instanceID:              strings.TrimSpace(opts.InstanceID),
		binaryPath:              binaryPath,
		localUIBind:             strings.TrimSpace(opts.LocalUIBind),
		processStartedAtMs:      time.Now().UnixMilli(),
		pluginProcessGeneration: pluginProcessGeneration,
		term:                    terminalManager,
		mon:                     monitor.NewService(logger),
		sessions:                make(map[string]*activeSession),
		pluginSessions:          newAuthenticatedPluginSessionRegistry(),
		maintenanceMarkerStore:  newRuntimeMaintenanceMarkerStore(config.RuntimeMaintenancePathFromConfigPath(cfgPathAbs)),
		onControlConnected:      opts.OnControlConnected,
		onControlConnecting:     opts.OnControlConnecting,
		onControlRetry:          opts.OnControlRetry,
		onControlFailed:         opts.OnControlFailed,
		onControlDisabled:       opts.OnControlDisabled,
		localUIEnabled:          opts.LocalUIEnabled,
		controlChannelEnabled:   opts.ControlChannelEnabled,
		selfUpgradeDisabled:     opts.DisableSelfUpgrade,
		effectiveRunMode:        strings.TrimSpace(opts.EffectiveRunMode),
		remoteEnabled:           opts.RemoteEnabled,
		accessGate:              opts.AccessGate,
		gitRuntime:              gitruntime.New(),
		runtimeWorkloads:        runtimeWorkloads,
	}
	a.term.SetWorkloadAdmission(func() (func(), error) {
		sequence := a.runtimeWorkloadSequence.Add(1)
		lease, err := a.admitRuntimeWorkload(runtimeservice.ManagedWorkload{
			Identity: fmt.Sprintf("terminal:%d", sequence), Kind: "terminal", Protected: true,
		})
		if err != nil {
			return nil, err
		}
		return lease.Release, nil
	})
	a.reconcileRuntimeMaintenanceMarker()

	auditStore, err := auditlog.New(auditlog.Options{Logger: logger, StateDir: stateDir})
	if err != nil {
		// Best-effort: agent must keep running even if audit logging is unavailable.
		logger.Warn("audit log init failed", "error", err)
	} else {
		a.audit = auditStore
	}
	diagnosticsStore, err := diagnostics.New(diagnostics.Options{
		Logger:   logger,
		StateDir: stateDir,
		Source:   diagnostics.SourceAgent,
	})
	if err != nil {
		logger.Warn("diagnostics init failed", "error", err)
	} else {
		a.diag = diagnosticsStore
	}
	var upgrader syssvc.Upgrader
	if !a.selfUpgradeDisabled {
		upgrader = &sysUpgrader{a: a}
	}
	a.sys = syssvc.NewService(syssvc.Options{
		AgentInstanceID:    opts.Config.AgentInstanceID,
		ProcessStartedAtMs: a.processStartedAtMs,
		Version:            opts.Version,
		Commit:             opts.Commit,
		BuildTime:          opts.BuildTime,
		Upgrader:           upgrader,
		Restarter:          &sysRestarter{a: a},
		Maintenance:        a,
		RuntimeService:     a,
	})

	redevpluginRuntimePath, err := bundledReDevPluginRuntimePath(a.binaryPath)
	if err != nil {
		return nil, err
	}
	computerExecutor, computerTargets := computerUseRuntime(stateDir)
	a.browserRuntime, _ = computerExecutor.(*ai.ComputerUseRuntime)
	codeSvc, err := codeapp.New(context.Background(), codeapp.Options{
		ThemeCommandRuntime:           ThemeCommandRuntime,
		PlatformHTTPTransport:         a.platformHTTPTransport,
		Logger:                        logger,
		StateDir:                      stateDir,
		StateRoot:                     stateRoot,
		ConfigPath:                    cfgPathAbs,
		PermissionPolicy:              opts.Config.PermissionPolicy,
		ReDevPluginRuntimePath:        redevpluginRuntimePath,
		RedevenVersion:                opts.Version,
		AccessPointOrigin:             strings.TrimSpace(opts.Config.AccessPointOrigin),
		CodeServerPortMin:             opts.Config.CodeServerPortMin,
		CodeServerPortMax:             opts.Config.CodeServerPortMax,
		AgentHomeDir:                  agentHomeAbs,
		FilesystemScope:               filesystemScope,
		FilesystemMutationCoordinator: a.gitRuntime,
		Shell:                         shell,
		AIConfig:                      opts.Config.AI,
		ComputerUseExecutor:           computerExecutor,
		ComputerTargetResolver:        computerTargets,
		AIWorkloadAdmission: func(workload runtimeservice.ManagedWorkload) (func(), error) {
			lease, err := a.admitRuntimeWorkload(workload)
			if err != nil {
				return nil, err
			}
			return lease.Release, nil
		},
		Audit:                    auditStore,
		Diagnostics:              a.diag,
		Terminal:                 a.term,
		LocalUIEnabled:           a.localUIEnabled,
		ExtensionChannelUnlocked: a.accessGate.IsChannelUnlocked,
		ResolveSessionMeta: func(channelID string) (*session.Meta, bool) {
			if a == nil {
				return nil, false
			}
			channelID = strings.TrimSpace(channelID)
			if channelID == "" {
				return nil, false
			}
			a.mu.Lock()
			s := a.sessions[channelID]
			var meta session.Meta
			if s != nil {
				meta = s.meta
			}
			a.mu.Unlock()
			if s == nil {
				return nil, false
			}
			return &meta, true
		},
		ResolvePluginSessionMeta: a.ResolvePluginSession,
		AcquirePluginSession:     a.AcquirePluginSession,
		EndPluginSession:         a.EndPluginSession,
		PluginRuntimeAuthority:   opts.PluginRuntimeAuthority,
		ResolveProcessSecret:     opts.ResolveProcessSecret,
	})
	if err != nil {
		return nil, fmt.Errorf("init codeapp: %w", err)
	}
	a.code = codeSvc
	a.pluginSessionLifecycle = codeSvc

	return a, nil
}

func bundledReDevPluginRuntimePath(redevenBinaryPath string) (string, error) {
	redevenBinaryPath = strings.TrimSpace(redevenBinaryPath)
	if redevenBinaryPath == "" || !filepath.IsAbs(redevenBinaryPath) || filepath.Clean(redevenBinaryPath) != redevenBinaryPath {
		return "", errors.New("redeven executable path is unavailable for ReDevPlugin runtime resolution")
	}
	return filepath.Join(filepath.Dir(redevenBinaryPath), "redevplugin-runtime"), nil
}

func summarizeFilesystemRoots(scope *filesystemscope.Registry) []map[string]any {
	if scope == nil {
		return nil
	}
	ctx := scope.PathContext()
	out := make([]map[string]any, 0, len(ctx.Roots))
	for _, root := range ctx.Roots {
		out = append(out, map[string]any{
			"id":    root.ID,
			"label": root.Label,
			"path":  root.PathAbs,
			"read":  root.Permissions.Read,
			"write": root.Permissions.Write,
		})
	}
	return out
}

func (a *Agent) Run(ctx context.Context) error {
	a.StartBackgroundServices(ctx)

	closeCodeApp := true
	defer func() {
		a.stopControlChannel()
		if closeCodeApp && a != nil && a.code != nil {
			_ = a.code.Close()
		}
	}()

	a.log.Info("agent starting",
		"version", a.version,
		"commit", a.commit,
		"build_time", a.buildTime,
		"environment_id", a.cfg.EnvironmentID,
		"controlplane", a.cfg.AccessPointOrigin,
		"agent_home_abs", a.agentHomeAbs,
		"filesystem_roots", summarizeFilesystemRoots(a.filesystemScope),
		"goos", runtime.GOOS,
		"goarch", runtime.GOARCH,
	)

	a.mu.Lock()
	a.runCtx = ctx
	a.mu.Unlock()
	if a.controlChannelEnabled {
		a.startControlChannel(ctx)
	} else {
		a.log.Info("control channel disabled; running without remote connection")
		if a.onControlDisabled != nil {
			a.onControlDisabled()
		}
	}

	<-ctx.Done()
	a.beginSessionShutdown()
	a.stopControlChannel()
	a.pluginSessions.stopAdmission()
	a.stopAllSessions()
	if !a.waitForSessions(30 * time.Second) {
		closeCodeApp = false
		return errors.New("session drain timed out; plugin host left open for process termination")
	}
	if !a.waitForPluginSessionCloses(30 * time.Second) {
		closeCodeApp = false
		return errors.New("plugin session maintenance timed out; plugin host left open for process termination")
	}
	if a.term != nil {
		a.term.Cleanup()
	}
	return ctx.Err()
}

func (a *Agent) StartBackgroundServices(ctx context.Context) {
	if a == nil {
		return
	}
	if a.mon != nil {
		a.mon.Start(ctx)
	}
}

func (a *Agent) startOrRestartControlChannel() {
	if a == nil {
		return
	}
	a.mu.Lock()
	ctx := a.runCtx
	a.mu.Unlock()
	if ctx == nil {
		ctx = context.Background()
	}
	a.startControlChannel(ctx)
}

func (a *Agent) startControlChannel(ctx context.Context) {
	if a == nil {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}
	a.controlLifecycleMu.Lock()
	defer a.controlLifecycleMu.Unlock()
	a.mu.Lock()
	previousCancel := a.controlCancel
	previousDone := a.controlLoopDone
	a.controlCancel = nil
	a.controlLoopDone = nil
	a.mu.Unlock()
	if previousCancel != nil {
		previousCancel()
	}
	if previousDone != nil {
		<-previousDone
	}
	a.mu.Lock()
	a.controlController = nil
	a.controlFailure = nil
	a.controlCredentialsUnavailable = false
	a.controlBusinessRejected = false
	a.accessGate.RevokeCloudTerminals("")
	a.controlRegistered = false
	a.controlRPCSerial++
	a.controlRPC = nil
	controlCtx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	a.controlCancel = cancel
	a.controlLoopDone = done
	a.mu.Unlock()
	go func() {
		defer close(done)
		a.runControlLoop(controlCtx)
	}()
}

func (a *Agent) stopControlChannel() {
	if a == nil {
		return
	}
	a.controlLifecycleMu.Lock()
	defer a.controlLifecycleMu.Unlock()
	a.mu.Lock()
	cancel := a.controlCancel
	done := a.controlLoopDone
	a.controlCancel = nil
	a.controlLoopDone = nil
	a.controlController = nil
	a.accessGate.RevokeCloudTerminals("")
	a.controlRegistered = false
	a.controlRPCSerial++
	a.controlRPC = nil
	a.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	if done != nil {
		<-done
	}
}

func (a *Agent) runControlLoop(ctx context.Context) {
	if a == nil {
		return
	}
	cfg := a.remoteConfigSnapshot()
	if cfg == nil {
		a.log.Warn("control channel not started: missing config")
		return
	}
	if err := cfg.ValidateRemoteStrict(); err != nil {
		a.log.Warn("control channel not started: invalid remote config", "error", err)
		return
	}
	handlers := flowersec.NewRPCHandlers()
	if err := handlers.HandleNotification(controlRPCTypeGrantServer, func(handlerCtx context.Context, payload json.RawMessage) error {
		if a.controlGrantObserver != nil {
			a.controlGrantObserver(handlerCtx, payload)
			return nil
		}
		current := a.remoteConfigSnapshot()
		if !sameCloudOwner(cfg, current) {
			return nil
		}
		a.handleGrantNotifyForConfig(handlerCtx, payload, current)
		return nil
	}); err != nil {
		a.log.Error("control channel not started: register grant handler", "error", err)
		return
	}
	if cfg.CloudAssociation != nil {
		if err := a.registerCloudClosureHandler(handlers, cfg); err != nil {
			a.log.Error("control channel not started: register closure handler", "error", err)
			return
		}
	}
	proxy, err := gatewayProxy(cfg)
	if err != nil {
		a.log.Warn("Gateway path unavailable")
		return
	}
	source := &controlArtifactSource{agent: a, expectedConfig: cfg}
	defer source.Close()
	controller, err := flowersec.NewConnectionController(source, flowersec.ConnectionControllerOptions{
		Connector: flowersec.ConnectorOptions{
			HTTPSProxy: proxy,
			// Nil selects platform trust, including macOS Keychain roots.
			Origin:         strings.TrimSuffix(cfg.AccessPointOrigin, "/"),
			TrustRoots:     a.controlTrustRoots,
			ConnectTimeout: 15 * time.Second,
			RPCHandlers:    handlers,
		},
	})
	if err != nil {
		a.log.Error("control channel not started: create Flowersec controller", "error", err)
		return
	}
	a.mu.Lock()
	if a.controlCancel == nil || ctx.Err() != nil {
		a.mu.Unlock()
		return
	}
	a.controlController = controller
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		if a.controlController == controller {
			a.controlController = nil
		}
		a.mu.Unlock()
	}()

	controller.Start(ctx)
	diagnosticCtx, stopDiagnostics := context.WithCancel(ctx)
	diagnosticsDone := make(chan struct{})
	go func() {
		defer close(diagnosticsDone)
		a.observeControlConnection(diagnosticCtx, controller)
	}()

	for ctx.Err() == nil {
		current, waitErr := controller.WaitForSession(ctx)
		if waitErr != nil {
			var controllerErr *flowersec.ConnectionControllerError
			if errors.As(waitErr, &controllerErr) && controllerErr.Code() == flowersec.ConnectionControllerFailed {
				diagnostic := controllerErr.Diagnostic()
				a.mu.Lock()
				a.controlFailure = &diagnostic
				a.mu.Unlock()
				a.log.Error("control channel failed", "diagnostic", controllerErr.Diagnostic())
				if a.onControlFailed != nil {
					a.onControlFailed(a.CloudLinkBinding())
				}
			}
			break
		}
		sessionCtx, cancelSession := context.WithCancel(ctx)
		businessDone := make(chan error, 1)
		go func() { businessDone <- a.runControlSession(sessionCtx, current) }()
		_, terminationErr := current.WaitTermination(ctx)
		cancelSession()
		businessErr := <-businessDone
		if businessErr != nil && !errors.Is(businessErr, context.Canceled) && ctx.Err() == nil {
			a.log.Warn("control channel business session ended", "error", businessErr)
			_ = current.Close()
		}
		if terminationErr != nil || ctx.Err() != nil {
			break
		}
		// Wait for the controller to retire the terminated session before asking
		// WaitForSession for its replacement. This observes one lifecycle edge;
		// Flowersec remains the sole reconnect and retry owner.
		snapshot := controller.Snapshot()
		if snapshot.State == flowersec.ConnectionConnected && snapshot.CurrentSession == current {
			if _, err := controller.WaitForSnapshotChange(ctx, snapshot); err != nil {
				break
			}
		}
	}
	stopDiagnostics()
	<-diagnosticsDone
	closeCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = controller.Close(closeCtx)
}

func (a *Agent) observeControlConnection(ctx context.Context, controller *flowersec.ConnectionController) {
	snapshot := controller.Snapshot()
	for {
		diagnostic := snapshot.Diagnostic()
		switch snapshot.State {
		case flowersec.ConnectionConnecting:
			if a.onControlConnecting != nil {
				a.onControlConnecting()
			}
		case flowersec.ConnectionWaiting:
			a.log.Warn("control channel disconnected; Flowersec is retrying", "diagnostic", diagnostic)
			if a.onControlRetry != nil {
				a.onControlRetry(diagnostic, controlRetryDelay(diagnostic))
			}
		}
		next, err := controller.WaitForSnapshotChange(ctx, snapshot)
		if err != nil {
			return
		}
		snapshot = next
	}
}

func controlRetryDelay(diagnostic flowersec.ConnectionDiagnostic) time.Duration {
	if diagnostic.RetryDisposition == nil || diagnostic.RetryDisposition.Kind != flowersec.RetryDispositionRetryAfter {
		return 0
	}
	delay := time.Until(time.UnixMilli(diagnostic.RetryDisposition.RetryAtUnixMilliseconds))
	if delay < 0 {
		return 0
	}
	return delay
}

func (a *Agent) runControlSession(ctx context.Context, current flowersec.Session) (sessionErr error) {
	if current == nil {
		return errors.New("missing control session")
	}
	defer func() {
		if sessionErr == nil || errors.Is(sessionErr, context.Canceled) {
			return
		}
		var rpcErr *flowersec.RPCError
		if errors.As(sessionErr, &rpcErr) && (rpcErr.Code == 401 || rpcErr.Code == 403 || rpcErr.Code == 409) {
			a.mu.Lock()
			a.controlBusinessRejected = true
			a.mu.Unlock()
		}
		// A failed registration/heartbeat must retire the transport too; otherwise
		// the controller would wait forever on a connected but unusable session.
		_ = current.Close()
	}()
	cfg := a.remoteConfigSnapshot()
	if cfg == nil {
		return errors.New("missing config")
	}
	rpcC := current.RPC()
	if rpcC == nil {
		return errors.New("missing rpc client")
	}
	controlRPCSerial := a.setCurrentControlRPC(rpcC)
	defer a.clearCurrentControlRPC(controlRPCSerial)
	artifactBinding := a.currentControlArtifactSessionBinding()
	if artifactBinding.BindingGeneration != cfg.BindingGeneration || artifactBinding.Sequence == 0 || strings.TrimSpace(artifactBinding.ChannelID) == "" {
		return errors.New("control session artifact binding is unavailable")
	}

	// Register is the Portal-side active-owner fence for this exact artifact.
	registered, err := callControlJSON[registerReq, registerResp](ctx, a, rpcC, controlRPCTypeRegister, &registerReq{
		Binding: cloudBinding(cfg), EnvPublicID: cfg.EnvironmentID,
		LocalEnvironmentPublicID: cfg.LocalEnvironmentPublicID,
		BindingGeneration:        cfg.BindingGeneration,
		ControlArtifactSequence:  artifactBinding.Sequence,
		ControlArtifactChannelID: artifactBinding.ChannelID,
		AgentInstanceID:          cfg.AgentInstanceID,
		Version:                  a.version,
		OS:                       runtime.GOOS,
		Arch:                     runtime.GOARCH,
		Hostname:                 hostnameBestEffort(),
		EffectiveRunMode:         normalizeEffectiveRunMode(a.effectiveRunMode),
		RemoteEnabled:            a.remoteEnabled,
	})
	if err != nil {
		return err
	}
	if !registered.OK {
		return errors.New("control registration rejected")
	}
	policy, err := applyHeartbeatPolicy(heartbeatPolicy{}, registered.HeartbeatPolicy)
	if err != nil {
		return err
	}
	if err := a.maintainControlArtifactPool(ctx, rpcC); err != nil {
		a.log.Warn("control recovery reserve is degraded", "error", err)
	}
	a.mu.Lock()
	if a.controlRPCSerial == controlRPCSerial {
		a.controlRegistered = true
		a.controlFailure = nil
	}
	a.mu.Unlock()
	cfg = a.remoteConfigSnapshot()
	if cfg == nil {
		return errors.New("control config unavailable after pool maintenance")
	}

	a.controlConnectedOnce.Do(func() {
		if a.onControlConnected != nil {
			a.onControlConnected()
		}
	})

	var closureClient *runtimecloud.Client
	defer func() {
		if closureClient != nil {
			closureClient.Close()
		}
	}()
	a.maintainCloudClosureOutbox(ctx, cfg, &closureClient)

	// Heartbeat loop.
	t := time.NewTimer(periodic.InitialDelay(policy.interval()))
	defer t.Stop()

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-t.C:
			heartbeatCtx, cancelHeartbeat := context.WithTimeout(ctx, 3*time.Second)
			reply, err := callControlJSON[heartbeatReq, heartbeatResp](heartbeatCtx, a, rpcC, controlRPCTypeHeartbeat, &heartbeatReq{
				NowUnixMs: time.Now().UnixMilli(),
			})
			cancelHeartbeat()
			if err != nil {
				return err
			}
			if !reply.OK {
				return errors.New("control heartbeat rejected")
			}
			policy, err = applyHeartbeatPolicy(policy, reply.HeartbeatPolicy)
			if err != nil {
				return err
			}
			t.Reset(policy.interval())
			a.maintainCloudClosureOutbox(ctx, cfg, &closureClient)
			if err := a.maintainControlArtifactPool(ctx, rpcC); err != nil {
				a.log.Warn("control recovery reserve remains degraded", "error", err)
			}
		}
	}
}

func (a *Agent) currentControlArtifactSessionBinding() controlArtifactSessionBinding {
	if a == nil {
		return controlArtifactSessionBinding{}
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.controlArtifact
}

func (a *Agent) remoteConfigSnapshot() *config.Config {
	if a == nil {
		return nil
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.cfg == nil {
		return nil
	}
	cfg := *a.cfg
	cfg.CloudAssociation = a.cfg.CloudAssociation.Clone()
	if a.cfg.CloudRoute != nil {
		route := *a.cfg.CloudRoute
		cfg.CloudRoute = &route
	}
	cfg.Gateways = a.cfg.CloneGateways()
	if a.cfg.ControlArtifactPool != nil {
		pool := *a.cfg.ControlArtifactPool
		if a.cfg.ControlArtifactPool.PendingTopUp != nil {
			pending := *a.cfg.ControlArtifactPool.PendingTopUp
			pool.PendingTopUp = &pending
		}
		pool.Entries = make([]config.ControlArtifactEntry, len(a.cfg.ControlArtifactPool.Entries))
		copy(pool.Entries, a.cfg.ControlArtifactPool.Entries)
		for index := range pool.Entries {
			pool.Entries[index].ArtifactJSON = append([]byte(nil), pool.Entries[index].ArtifactJSON...)
		}
		cfg.ControlArtifactPool = &pool
	}
	return &cfg
}

func (a *Agent) setCurrentControlRPC(caller rpcutil.Caller) uint64 {
	if a == nil {
		return 0
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.controlRPCSerial++
	a.accessGate.RevokeCloudTerminals("")
	a.controlRegistered = false
	a.controlRPC = caller
	return a.controlRPCSerial
}

func (a *Agent) clearCurrentControlRPC(serial uint64) {
	if a == nil || serial == 0 {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.controlRPCSerial == serial {
		a.controlRPC = nil
		a.accessGate.RevokeCloudTerminals("")
		a.controlRegistered = false
	}
}

func callControlJSON[TReq any, TResp any](ctx context.Context, a *Agent, caller rpcutil.Caller, typeID uint32, req *TReq) (result *TResp, callErr error) {
	start := time.Now()
	defer func() {
		if a != nil && a.controlRPCObserver != nil && ctx.Err() != context.Canceled {
			a.controlRPCObserver(typeID, time.Since(start), callErr)
		}
	}()
	if caller == nil {
		return nil, errors.New("missing control rpc client")
	}
	if a != nil {
		a.controlRPCCallMu.Lock()
		defer a.controlRPCCallMu.Unlock()
	}
	return rpcutil.CallJSON[TReq, TResp](ctx, caller, typeID, req)
}

func requireJSONEOF(decoder *json.Decoder) error {
	var trailing any
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		if err == nil {
			return errors.New("unexpected trailing JSON value")
		}
		return err
	}
	return nil
}

func (a *Agent) handleGrantNotify(ctx context.Context, payload json.RawMessage) {
	a.handleGrantNotifyForConfig(ctx, payload, a.remoteConfigSnapshot())
}

func (a *Agent) handleGrantNotifyForConfig(ctx context.Context, payload json.RawMessage, cfg *config.Config) {
	if cfg == nil {
		return
	}
	current := a.remoteConfigSnapshot()
	if !sameControlBinding(cfg, current) {
		return
	}
	// Keep the connection identity frozen while applying current local policy.
	cfg = current
	if a != nil && a.maintenanceOp.Load() != maintenanceOpNone {
		a.log.Debug("maintenance in progress; ignoring grant_server notify", "op", a.maintenanceOp.Load())
		return
	}

	var n session.GrantServerNotify
	decoder := json.NewDecoder(bytes.NewReader(payload))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&n); err != nil {
		a.log.Warn("invalid grant_server notify json", "error", err)
		return
	}
	if err := requireJSONEOF(decoder); err != nil {
		a.log.Warn("invalid grant_server notify json", "error", err)
		return
	}
	if err := session.ValidateGrantServerNotifyRemote(&n, cfg.EnvironmentID); err != nil {
		a.log.Warn("invalid remote grant_server notify", "error", logsafe.Error(err))
		return
	}

	meta := n.SessionMeta
	meta.CloudBinding = cloudBinding(cfg)
	channelID := strings.TrimSpace(meta.ChannelID)
	endpointID := strings.TrimSpace(meta.EndpointID)
	floeApp := strings.TrimSpace(meta.FloeApp)

	if !isSupportedFloeApp(floeApp) {
		a.log.Warn("unsupported floe_app; ignoring session", "floe_app", floeApp, "channel_id", channelID)
		return
	}
	meta.ChannelID = channelID
	meta.EndpointID = endpointID
	meta.FloeApp = floeApp
	meta.UserPublicID = strings.TrimSpace(meta.UserPublicID)
	meta.NamespacePublicID = strings.TrimSpace(meta.NamespacePublicID)
	n.GrantServer.ChannelID = channelID

	// Clamp control-plane granted permissions using the local endpoint cap.
	declared := config.PermissionSet{
		Read:    meta.CanRead,
		Write:   meta.CanWrite,
		Execute: meta.CanExecute,
	}
	localCap := cfg.PermissionPolicy.ResolveCap(meta.UserPublicID, meta.FloeApp)
	effective := declared.Intersect(localCap)
	if effective != declared {
		a.log.Info("session permissions clamped by local policy",
			"channel_id", channelID,
			"user_public_id", meta.UserPublicID,
			"floe_app", meta.FloeApp,
			"declared_read", declared.Read,
			"declared_write", declared.Write,
			"declared_execute", declared.Execute,
			"cap_read", localCap.Read,
			"cap_write", localCap.Write,
			"cap_execute", localCap.Execute,
			"effective_read", effective.Read,
			"effective_write", effective.Write,
			"effective_execute", effective.Execute,
		)
	}
	meta.CanRead = effective.Read
	meta.CanWrite = effective.Write
	meta.CanExecute = effective.Execute

	// Code App security: code-server is a "full environment" capability.
	// We currently require read+write+execute to avoid misleading permission splits.
	if meta.FloeApp == FloeAppRedevenCode {
		csID := strings.TrimSpace(meta.CodeSpaceID)
		if csID == "" {
			a.log.Warn("missing code_space_id for code app session", "channel_id", channelID)
			return
		}
		if !codeapp.IsValidCodeSpaceID(csID) {
			a.log.Warn("invalid code_space_id for code app session", "code_space_id", csID, "channel_id", channelID)
			return
		}
		if !meta.CanRead || !meta.CanWrite || !meta.CanExecute {
			a.log.Warn("insufficient permissions for code app session; ignoring",
				"channel_id", channelID,
				"user_public_id", meta.UserPublicID,
				"code_space_id", csID,
				"can_read", meta.CanRead,
				"can_write", meta.CanWrite,
				"can_execute", meta.CanExecute,
			)
			return
		}
	}

	// Port Forward security: forwarding arbitrary HTTP traffic is an execute-like capability.
	if meta.FloeApp == FloeAppRedevenPortForward {
		forwardID := strings.TrimSpace(meta.CodeSpaceID)
		if forwardID == "" {
			a.log.Warn("missing forward_id for port forward session", "channel_id", channelID)
			return
		}
		if !portforward.IsValidForwardID(forwardID) {
			a.log.Warn("invalid forward_id for port forward session", "forward_id", forwardID, "channel_id", channelID)
			return
		}
		if !meta.CanExecute {
			a.log.Warn("insufficient permissions for port forward session; ignoring",
				"channel_id", channelID,
				"user_public_id", meta.UserPublicID,
				"forward_id", forwardID,
				"can_execute", meta.CanExecute,
			)
			return
		}
	}

	// Freeze the metadata snapshot used for auditing/UI and for the session runtime.
	metaCopy := *meta

	runtimeLease, err := a.admitRuntimeWorkload(runtimeservice.ManagedWorkload{Identity: "session:" + channelID, Kind: "session", Protected: true})
	if err != nil {
		a.log.Info("data session rejected by Runtime lifecycle fence", "channel_id", channelID)
		return
	}
	grantDigest := sha256.Sum256(n.GrantServer.ArtifactJSON)
	a.mu.Lock()
	if a.sessionStopping || a.controlBusinessRejected || (cfg.CloudAssociation != nil && (!sameCloudOwner(cfg, a.cfg) || a.cfg.CloudAssociation.ApprovalState != rc.ApprovalApproved)) || a.cfg.EnvironmentID != cfg.EnvironmentID || a.cfg.BindingGeneration != cfg.BindingGeneration {
		a.mu.Unlock()
		runtimeLease.Release()
		return
	}
	if existing, ok := a.sessions[channelID]; ok {
		a.mu.Unlock()
		runtimeLease.Release()
		if existing.grantDigest != grantDigest || existing.grantExpiresAt != n.GrantServer.ArtifactExpiresAtUnixS {
			a.log.Warn("conflicting grant_server notify ignored", "channel_id", channelID)
		}
		// Exact duplicate notifications are idempotent. Conflicting grants do
		// not replace the already-authorized owner for this channel.
		return
	}
	// Control availability does not own an already authorized data session.
	// Runtime shutdown and explicit session cancellation still terminate it.
	parent := a.runCtx
	if parent == nil {
		parent = ctx
	}
	sessCtx, cancel := context.WithCancel(parent)
	metaCopy.CloudSession = &session.CloudSessionLease{Lifetime: sessCtx, Issuer: cfg.CloudOrigin}
	if cfg.CloudAssociation != nil {
		metaCopy.CloudSession.BindingPublicKey = cfg.CloudAssociation.PublicKeyB64u
		if metaCopy.UserPublicID != "" && metaCopy.FloeApp == FloeAppRedevenAgent && metaCopy.CodeSpaceID == "env-ui" && (metaCopy.SessionKind == "envapp_rpc" || metaCopy.SessionKind == "envapp_proxy") {
			if !metaCopy.CanRead || !session.AllowsProcessLaunch(&metaCopy) {
				a.accessGate.RevokeCloudTerminals(metaCopy.UserPublicID)
			} else {
				lease, serial := metaCopy.CloudSession, a.controlRPCSerial
				lease.RetainTerminal = func() *session.CloudTerminalAccess { return a.retainCloudTerminal(channelID, lease, serial) }
			}
		}
	}
	a.sessions[channelID] = &activeSession{
		cancel:         cancel,
		meta:           metaCopy,
		grantDigest:    grantDigest,
		grantExpiresAt: n.GrantServer.ArtifactExpiresAtUnixS,
		runtimeLease:   runtimeLease,
	}
	if fence := cloudBinding(cfg); fence.Valid() {
		a.sessions[channelID].cloudBindingPublicID = fence.PublicID
		a.sessions[channelID].cloudBindingGeneration = fence.Generation
		if cfg.CloudRoute != nil {
			a.sessions[channelID].cloudRouteRevision = cfg.CloudRoute.Revision
		}
	}
	a.sessionWG.Add(1)
	a.mu.Unlock()

	if a.accessGate != nil {
		a.accessGate.RegisterChannelWithOptions(metaCopy, accessgate.RegisterChannelOptions{Cancel: cancel})
	}

	go func(meta *session.Meta) {
		defer func() {
			defer a.sessionWG.Done()
			cancel()
			if a.accessGate != nil {
				a.accessGate.UnregisterChannel(channelID)
			}
			generation := a.removeActiveSession(channelID)
			a.closePluginSessionGeneration(channelID, generation)
		}()
		_ = a.runDataSession(sessCtx, n.GrantServer, meta)
	}(&metaCopy)
}

func (a *Agent) runDataSession(ctx context.Context, grant *session.ChannelInitGrant, meta *session.Meta) (err error) {
	if grant == nil || meta == nil {
		return errors.New("missing grant/meta")
	}

	opened := false
	startedAt := time.Now()
	connectedAtUnixMs := int64(0)
	channelID := strings.TrimSpace(meta.ChannelID)
	endpointID := strings.TrimSpace(meta.EndpointID)
	floeApp := strings.TrimSpace(meta.FloeApp)
	codeSpaceID := strings.TrimSpace(meta.CodeSpaceID)
	userPublicID := strings.TrimSpace(meta.UserPublicID)
	userEmail := strings.TrimSpace(meta.UserEmail)
	defer func() {
		reason := "eof"
		if !opened {
			reason = "connect_failed"
		}
		if errors.Is(err, context.Canceled) {
			reason = "canceled"
		} else if err != nil {
			reason = "error"
		}

		attrs := []any{
			"channel_id", channelID,
			"env_public_id", endpointID,
			"floe_app", floeApp,
			"code_space_id", codeSpaceID,
			"user_public_id", userPublicID,
			"user_email", userEmail,
			"opened", opened,
			"reason", reason,
			"duration_ms", time.Since(startedAt).Milliseconds(),
		}
		if reason == "error" {
			a.log.Warn("data session closed", append(attrs, "error", err)...)
		} else {
			a.log.Info("data session closed", attrs...)
		}

		if a != nil && a.audit != nil {
			status := "success"
			if reason == "error" || reason == "connect_failed" {
				status = "failure"
			}
			action := "session_closed"
			if !opened {
				if reason == "canceled" {
					action = "session_open_canceled"
				} else {
					action = "session_open_failed"
				}
			}
			errText := ""
			if status == "failure" && err != nil {
				errText = strings.TrimSpace(err.Error())
				errText = strings.ReplaceAll(errText, "\r", " ")
				errText = strings.ReplaceAll(errText, "\n", " ")
				if len(errText) > 240 {
					errText = errText[:240] + "..."
				}
			}

			detail := map[string]any{
				"reason":      reason,
				"duration_ms": time.Since(startedAt).Milliseconds(),
			}
			if connectedAtUnixMs > 0 {
				detail["connected_at_unix_ms"] = connectedAtUnixMs
			}

			a.audit.Append(auditlog.Entry{
				Action:            action,
				Status:            status,
				Error:             errText,
				ChannelID:         channelID,
				EnvPublicID:       endpointID,
				NamespacePublicID: strings.TrimSpace(meta.NamespacePublicID),
				UserPublicID:      userPublicID,
				UserEmail:         userEmail,
				FloeApp:           floeApp,
				SessionKind:       strings.TrimSpace(meta.SessionKind),
				CodeSpaceID:       codeSpaceID,
				CanRead:           meta.CanRead,
				CanWrite:          meta.CanWrite,
				CanExecute:        meta.CanExecute,
				CanAdmin:          meta.CanAdmin,
				Detail:            detail,
			})
		}
	}()

	if len(grant.ArtifactJSON) == 0 {
		return errors.New("missing Flowersec data artifact")
	}
	artifact, err := flowersec.ParseArtifact(grant.ArtifactJSON)
	if err != nil {
		return err
	}
	lease, err := flowersec.NewArtifactLease(artifact, func(context.Context) error {
		return a.commitArtifactSpend(artifact, grant.ArtifactExpiresAtUnixS)
	})
	if err != nil {
		return err
	}
	var remotePlan *remoteSessionPlan
	if strings.TrimSpace(meta.FloeApp) == FloeAppRedevenAgent {
		remotePlan, err = a.prepareRemoteSessionPlan(meta)
		if err != nil {
			return err
		}
		defer remotePlan.cleanup()
	}
	cfg := a.remoteConfigSnapshot()
	proxy, err := gatewayProxy(cfg)
	if err != nil {
		return err
	}
	connectorOptions := flowersec.ConnectorOptions{
		HTTPSProxy: proxy,
		// A nil pool uses platform roots, including native macOS verification.
		TrustRoots:     a.controlTrustRoots,
		Origin:         strings.TrimSuffix(cfg.AccessPointOrigin, "/"),
		ConnectTimeout: 15 * time.Second,
		RPCHandlers:    flowersec.NewRPCHandlers(),
	}
	if remotePlan != nil {
		connectorOptions.RPCHandlers = remotePlan.rpc
	}
	sess, err := flowersec.Connect(ctx, lease, connectorOptions)
	if err != nil {
		return err
	}
	defer sess.Close()
	if remotePlan != nil && a.term != nil {
		detachTerminalSink := a.term.AttachSink(meta, sess.RPC(), a.accessGate)
		defer detachTerminalSink()
	}
	opened = true

	connectedAtUnixMs = time.Now().UnixMilli()
	if err := a.markSessionConnected(channelID, connectedAtUnixMs); err != nil {
		return err
	}

	a.log.Info("data session opened",
		"connect_duration_ms", time.Since(startedAt).Milliseconds(),
		"channel_id", channelID,
		"env_public_id", endpointID,
		"floe_app", floeApp,
		"code_space_id", codeSpaceID,
		"user_public_id", userPublicID,
		"user_email", userEmail,
		"connected_at_unix_ms", connectedAtUnixMs,
	)

	if a != nil && a.audit != nil {
		a.audit.Append(auditlog.Entry{
			Action:            "session_opened",
			Status:            "success",
			ChannelID:         channelID,
			EnvPublicID:       endpointID,
			NamespacePublicID: strings.TrimSpace(meta.NamespacePublicID),
			UserPublicID:      userPublicID,
			UserEmail:         userEmail,
			FloeApp:           floeApp,
			SessionKind:       strings.TrimSpace(meta.SessionKind),
			CodeSpaceID:       codeSpaceID,
			CanRead:           meta.CanRead,
			CanWrite:          meta.CanWrite,
			CanExecute:        meta.CanExecute,
			CanAdmin:          meta.CanAdmin,
			Detail: map[string]any{
				"connected_at_unix_ms": connectedAtUnixMs,
			},
		})
	}
	switch strings.TrimSpace(meta.FloeApp) {
	case FloeAppRedevenCode:
		return a.serveCodeAppSession(ctx, sess, meta)
	case FloeAppRedevenPortForward:
		return a.servePortForwardSession(ctx, sess, meta)
	default:
		return a.serveRedevenAgentSession(ctx, sess, meta, remotePlan)
	}
}

func (a *Agent) serveCodeAppSession(ctx context.Context, sess flowersec.Session, meta *session.Meta) error {
	if a == nil || meta == nil {
		return errors.New("invalid args")
	}
	if sess == nil {
		return errors.New("missing session")
	}
	if a.code == nil {
		return errors.New("codeapp not initialized")
	}

	codeSpaceID := strings.TrimSpace(meta.CodeSpaceID)
	if codeSpaceID == "" {
		return errors.New("missing code_space_id")
	}

	origin, err := a.code.ExternalOriginForCodeSpace(codeSpaceID)
	if err != nil {
		return err
	}

	// Ensure the code-server instance is running before accepting proxy streams.
	if _, err := a.code.ResolveCodeServerPort(ctx, codeSpaceID); err != nil {
		return err
	}

	up := strings.TrimSpace(a.code.AppServerURL())
	if up == "" {
		return errors.New("code app server not ready")
	}

	up, cleanupUpstream, err := a.prepareAccessProxyUpstream(ctx, meta, up, origin, nil)
	if err != nil {
		return err
	}
	defer cleanupUpstream()

	handlers, err := flowersec.NewStreamHandlers(flowersec.StreamHandlerOptions{OnError: func(err error) {
		if err == nil {
			return
		}
		a.log.Warn("codeapp stream error", "channel_id", meta.ChannelID, "code_space_id", codeSpaceID, "error", err)
	}})
	if err != nil {
		return err
	}

	cleanupNative, err := a.registerNativeCodeSpaceStreams(ctx, handlers, meta)
	if err != nil {
		return err
	}
	defer cleanupNative()

	proxyOpts := runtimeproxy.Options{
		Upstream:               up,
		UpstreamOrigin:         origin,
		AllowedOrigins:         sessionProxyAllowedOrigins(origin, meta.AppOrigin),
		BlockedResponseHeaders: runtimeproxy.ProductBlockedResponseHeaders(),
	}
	proxy, err := runtimeproxy.RegisterStreamHandlers(handlers, proxyOpts)
	if err != nil {
		return err
	}
	defer func() { _ = proxy.Close() }()
	return handlers.Serve(ctx, sess)
}

func (a *Agent) servePortForwardSession(ctx context.Context, sess flowersec.Session, meta *session.Meta) error {
	if a == nil || meta == nil {
		return errors.New("invalid args")
	}
	if sess == nil {
		return errors.New("missing session")
	}
	if a.code == nil {
		return errors.New("codeapp not initialized")
	}
	if !meta.CanExecute {
		return errors.New("execute permission required")
	}

	forwardID := strings.TrimSpace(meta.CodeSpaceID)
	if forwardID == "" {
		return errors.New("missing forward_id")
	}

	origin, err := a.code.ExternalOriginForPortForward(forwardID)
	if err != nil {
		return err
	}

	up := strings.TrimSpace(a.code.AppServerURL())
	if up == "" {
		return errors.New("code app server not ready")
	}

	up, cleanupUpstream, err := a.prepareAccessProxyUpstream(ctx, meta, up, origin, nil)
	if err != nil {
		return err
	}
	defer cleanupUpstream()

	handlers, err := flowersec.NewStreamHandlers(flowersec.StreamHandlerOptions{OnError: func(err error) {
		if err == nil {
			return
		}
		a.log.Warn("portforward stream error", "channel_id", meta.ChannelID, "forward_id", forwardID, "error", err)
	}})
	if err != nil {
		return err
	}

	proxyOpts := runtimeproxy.Options{
		Upstream:               up,
		UpstreamOrigin:         origin,
		AllowedOrigins:         sessionProxyAllowedOrigins(origin, meta.AppOrigin),
		BlockedResponseHeaders: runtimeproxy.ProductBlockedResponseHeaders(),
	}
	proxy, err := runtimeproxy.RegisterStreamHandlers(handlers, proxyOpts)
	if err != nil {
		return err
	}
	defer func() { _ = proxy.Close() }()
	return handlers.Serve(ctx, sess)
}

func (a *Agent) serveRedevenAgentSession(ctx context.Context, sess flowersec.Session, meta *session.Meta, plan *remoteSessionPlan) error {
	if a == nil || meta == nil {
		return errors.New("invalid args")
	}
	if sess == nil {
		return errors.New("missing session")
	}

	if plan == nil {
		return errors.New("missing pre-connect remote session plan")
	}
	handlers := plan.streams

	// Env App UI static assets are delivered over flowersec-proxy (Standard Mode only).
	// Only enable the proxy handler for the reserved Env App code_space_id, and only when the
	// session targets the bootstrapped Region environment.
	//
	// Local UI uses a fixed env_public_id (env_local) and serves assets over the local HTTP server.
	envID := ""
	if a.cfg != nil {
		envID = strings.TrimSpace(a.cfg.EnvironmentID)
	}
	if strings.TrimSpace(meta.CodeSpaceID) == "env-ui" && envID != "" && strings.TrimSpace(meta.EndpointID) == envID {
		// The SDK sends the browser-visible origin. Session identity is bound
		// by accessproxy's trusted channel header, not synthetic DNS labels.
		origin, err := a.code.ExternalOriginForEnvApp(meta.EndpointID)
		if err != nil {
			return err
		}
		cleanupProxy, err := a.registerEnvSessionProxy(handlers, meta, origin, nil, nil)
		if err != nil {
			return err
		}
		defer cleanupProxy()
	}
	return handlers.Serve(ctx, sess)
}

// NewLocalSessionHandlers builds the Redeven application router used by a
// Flowersec Acceptor. Flowersec owns admission, session establishment, RPC
// framing, stream dispatch, and session lifetime; the returned cleanup only
// releases Redeven service state captured by the handlers.
func (a *Agent) NewLocalSessionHandlers(meta *session.Meta, externalOrigin string, activation *session.LocalActivation, windowReady <-chan struct{}) (*flowersec.SessionHandlers, func(), error) {
	if a == nil || meta == nil || activation == nil {
		return nil, nil, errors.New("invalid args")
	}
	if meta.FloeApp == FloeAppRedevenPortForward {
		handlers, err := flowersec.NewSessionHandlers(flowersec.SessionHandlerOptions{})
		if err != nil {
			return nil, nil, err
		}
		cleanup, err := a.registerWindowSessionProxy(handlers, meta, externalOrigin, windowReady)
		if err != nil {
			return nil, nil, err
		}
		return handlers, cleanup, nil
	}
	fsSvc := fs.NewServiceWithCoordinator(a.filesystemScope, a.gitRuntime)
	gitRepoSvc := gitrepo.NewServiceWithScopeAndRuntime(a.filesystemScope, a.gitRuntime)
	cleanups := []func(){gitRepoSvc.Close}
	diagnostics := &localStreamDiagnostics{channel: meta.ChannelID, log: a.log}
	cleanups = append(cleanups, func() { diagnostics.flush(true) })
	cleanup := func() {
		for index := len(cleanups) - 1; index >= 0; index-- {
			cleanups[index]()
		}
	}

	handlers, err := flowersec.NewSessionHandlers(flowersec.SessionHandlerOptions{OnError: func(err error) {
		diagnostics.failure("dispatch", err)
	}})
	if err != nil {
		cleanup()
		return nil, nil, err
	}
	router := sessionrpc.NewRouter()
	accessrpc.New(a.accessGate).Register(router, meta)
	a.sys.RegisterWithAccessGate(router, meta, a.accessGate)
	fsSvc.RegisterWithAccessGate(router, meta, a.accessGate)
	gitRepoSvc.RegisterWithAccessGate(router, meta, a.accessGate)
	a.mon.RegisterWithAccessGate(router, meta, a.accessGate)
	a.registerSessionsRPCWithAccessGate(router, meta, a.accessGate)
	cleanups = append(cleanups, a.registerAISessionRPC(router, meta, nil))
	if a.term != nil {
		cleanups = append(cleanups, a.term.RegisterWithAccessGate(router, meta, nil, a.accessGate))
	}
	if err := router.Bind(localRPCRegistrar{SessionHandlers: handlers, activation: activation}); err != nil {
		cleanup()
		return nil, nil, err
	}
	if err := handlers.HandleStream("fs/read_file", diagnostics.observe("fs/read_file", func(ctx context.Context, incoming flowersec.IncomingStream) error {
		fsSvc.ServeReadFileStreamWithAccessGate(ctx, incoming.Stream, meta, a.accessGate)
		return nil
	})); err != nil {
		cleanup()
		return nil, nil, err
	}
	if a.term != nil {
		if err := handlers.HandleStream(livev1.StreamKind, diagnostics.observe(livev1.StreamKind, a.terminalLiveStreamHandler(meta))); err != nil {
			cleanup()
			return nil, nil, err
		}
	}
	cleanupProxy, err := a.registerEnvSessionProxy(handlers, meta, externalOrigin, activation.Done(), func(err error) { diagnostics.failure("proxy", err) })
	if err != nil {
		cleanup()
		return nil, nil, err
	}
	cleanups = append(cleanups, cleanupProxy)

	return handlers, cleanup, nil
}

// Both local and remote Env sessions bind one proxy to the same authenticated
// channel and access gate. The peer cannot select an upstream or identity.
func (a *Agent) registerEnvSessionProxy(handlers flowersec.StreamHandlerRegistrar, meta *session.Meta, origin string, ready <-chan struct{}, onError func(error)) (func(), error) {
	if a == nil || a.code == nil || meta == nil || meta.CodeSpaceID != "env-ui" || meta.FloeApp != FloeAppRedevenAgent || strings.TrimSpace(origin) == "" {
		return nil, errors.New("invalid Env session proxy authority")
	}
	upstream := strings.TrimSpace(a.code.AppServerURL())
	if upstream == "" {
		return nil, errors.New("code app server not ready")
	}
	upstream, closeUpstream, err := a.prepareAccessProxyUpstream(context.Background(), meta, upstream, origin, ready)
	if err != nil {
		return nil, err
	}
	proxy, err := runtimeproxy.RegisterStreamHandlers(handlers, runtimeproxy.Options{
		Upstream: upstream, UpstreamOrigin: origin,
		AllowedOrigins:         sessionProxyAllowedOrigins(origin, meta.AppOrigin),
		BlockedResponseHeaders: runtimeproxy.ProductBlockedResponseHeaders(),
		ExtraRequestHeaders:    runtimeproxy.EnvAppRequestHeaders(),
		ExtraResponseHeaders:   runtimeproxy.EnvAppResponseHeaders(),
		MaxBodyBytes:           runtimeproxy.EnvAppMaxBodyBytes,
		SessionBoundRequests:   true,
		OnError:                onError,
	})
	if err != nil {
		closeUpstream()
		return nil, err
	}
	return func() { _ = proxy.Close(); closeUpstream() }, nil
}

func (a *Agent) registerAISessionRPC(router *sessionrpc.Router, meta *session.Meta, peer flowersec.RPCPeer) func() {
	acquire := func(ctx context.Context) (*ai.Service, context.Context, uint64, func(), error) {
		if a == nil || a.code == nil {
			return nil, nil, 0, nil, errors.New("AI service is unavailable")
		}
		return a.code.AcquireAIService(ctx)
	}
	return ai.RegisterRPCServiceProviderWithAccessGate(router, meta, peer, a.accessGate, acquire)
}

func (a *Agent) terminalLiveStreamHandler(meta *session.Meta) flowersec.StreamHandler {
	return func(ctx context.Context, incoming flowersec.IncomingStream) error {
		if a == nil || a.term == nil || incoming.Stream == nil {
			return errors.New("terminal live stream unavailable")
		}
		return a.term.ServeLiveStream(ctx, incoming.Stream, meta, a.accessGate, incoming.Metadata.Values())
	}
}

func (a *Agent) prepareAccessProxyUpstream(ctx context.Context, meta *session.Meta, upstream string, externalOrigin string, ready <-chan struct{}) (string, func(), error) {
	if a == nil {
		return upstream, func() {}, nil
	}
	proxy, err := accessproxy.New(accessproxy.Options{
		Logger:         a.log,
		Gate:           a.accessGate,
		Meta:           *meta,
		Upstream:       upstream,
		ExternalOrigin: externalOrigin,
		SessionReady:   ready,
	})
	if err != nil {
		return "", nil, err
	}
	if err := proxy.Start(ctx); err != nil {
		return "", nil, err
	}
	return strings.TrimSpace(proxy.URL()), func() { _ = proxy.Close() }, nil
}

func (a *Agent) markSessionConnected(channelID string, connectedAtUnixMs int64) error {
	if a == nil {
		return errors.New("agent is unavailable")
	}
	channelID = strings.TrimSpace(channelID)
	if channelID == "" {
		return errors.New("missing channel_id")
	}

	a.mu.Lock()
	s := a.sessions[channelID]
	if s == nil {
		a.mu.Unlock()
		return errors.New("session is unavailable")
	}
	meta := s.meta
	a.mu.Unlock()

	generation, err := a.activatePluginSession(meta, [32]byte{}, false, "")
	if err != nil {
		a.log.Warn("plugin session unavailable; host channel remains active", "channel_id", channelID, "error", err)
	}

	a.mu.Lock()
	if a.sessions[channelID] != s {
		a.mu.Unlock()
		a.startPluginSessionClose(channelID, generation)
		return errors.New("session was replaced during activation")
	}
	s.pluginGeneration = generation
	if connectedAtUnixMs > 0 {
		s.connectedAtUnixMs = connectedAtUnixMs
	}
	a.mu.Unlock()
	return nil
}

func (a *Agent) removeActiveSession(channelID string) PluginSessionGeneration {
	if a == nil {
		return 0
	}
	channelID = strings.TrimSpace(channelID)
	a.mu.Lock()
	s := a.sessions[channelID]
	if s != nil {
		delete(a.sessions, channelID)
	}
	a.mu.Unlock()
	if s == nil {
		return 0
	}
	s.runtimeLease.Release()
	return s.pluginGeneration
}

func (a *Agent) closePluginSessionGeneration(channelID string, generation PluginSessionGeneration) {
	if a == nil || generation == 0 {
		return
	}
	meta, ok := a.pluginSessions.beginClose(generation)
	if !ok {
		return
	}
	a.maintainPluginSessionGeneration(channelID, generation, meta)
}

func (a *Agent) startPluginSessionClose(channelID string, generation PluginSessionGeneration) {
	if a == nil || generation == 0 {
		return
	}
	meta, ok := a.pluginSessions.beginClose(generation)
	if !ok {
		return
	}
	a.pluginCloseMu.Lock()
	if a.pluginClosing {
		a.pluginCloseMu.Unlock()
		a.maintainPluginSessionGeneration(channelID, generation, meta)
		return
	}
	a.pluginCloseWG.Add(1)
	a.pluginCloseMu.Unlock()
	go func() {
		defer a.pluginCloseWG.Done()
		a.maintainPluginSessionGeneration(channelID, generation, meta)
	}()
}

func (a *Agent) maintainPluginSessionGeneration(channelID string, generation PluginSessionGeneration, meta *session.Meta) {
	if a == nil || generation == 0 || meta == nil {
		return
	}
	if a.code != nil && a.code.AppServer() != nil {
		a.code.AppServer().ClosePluginSessionConnections(channelID)
	}
	if a.pluginSessionLifecycle == nil {
		return
	}
	for attempt := 0; ; attempt++ {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		err := a.WaitPluginSessionDrained(ctx, generation)
		if err == nil {
			err = a.pluginSessionLifecycle.RecordPluginSessionTerminalIntent(ctx, meta, a.pluginProcessGeneration, pluginSessionGenerationID(generation))
		}
		if err == nil && !a.TerminalizePluginSession(generation) {
			err = errors.New("plugin session terminalization rejected")
		}
		if err == nil {
			err = a.pluginSessionLifecycle.MaintainTerminalPluginSession(ctx, meta, a.pluginProcessGeneration, pluginSessionGenerationID(generation))
		}
		cancel()
		if err == nil {
			if !a.pluginSessions.discardTerminal(generation) {
				a.log.Warn("plugin session terminal record could not be discarded", "channel_id", strings.TrimSpace(channelID))
			}
			return
		}
		a.log.Warn("plugin session maintenance incomplete", "channel_id", strings.TrimSpace(channelID), "attempt", attempt+1, "error", err)
		delay := time.Second << min(attempt, 5)
		timer := time.NewTimer(delay)
		a.mu.Lock()
		runCtx := a.runCtx
		a.mu.Unlock()
		if runCtx == nil {
			runCtx = context.Background()
		}
		select {
		case <-timer.C:
		case <-runCtx.Done():
			timer.Stop()
			return
		}
	}
}

func (a *Agent) stopAllSessions() {
	a.mu.Lock()
	cancels := make([]context.CancelFunc, 0, len(a.sessions))
	for _, s := range a.sessions {
		if s == nil || s.cancel == nil {
			continue
		}
		cancels = append(cancels, s.cancel)
	}
	a.mu.Unlock()
	for _, cancel := range cancels {
		cancel()
	}
}

func (a *Agent) beginSessionShutdown() {
	if a == nil {
		return
	}
	a.mu.Lock()
	a.sessionStopping = true
	a.accessGate.RevokeCloudTerminals("")
	a.mu.Unlock()
}

func (a *Agent) waitForSessions(timeout time.Duration) bool {
	if a == nil {
		return true
	}
	done := make(chan struct{})
	go func() {
		a.sessionWG.Wait()
		close(done)
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-done:
		return true
	case <-timer.C:
		a.log.Warn("session drain timed out")
		return false
	}
}

func (a *Agent) waitForPluginSessionCloses(timeout time.Duration) bool {
	if a == nil {
		return true
	}
	a.pluginCloseMu.Lock()
	a.pluginClosing = true
	a.pluginCloseMu.Unlock()
	done := make(chan struct{})
	go func() {
		a.pluginCloseWG.Wait()
		close(done)
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-done:
		return true
	case <-timer.C:
		a.log.Warn("plugin session maintenance drain timed out")
		return false
	}
}

func hostnameBestEffort() string {
	h, err := os.Hostname()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(h)
}

// --- control channel types (wire JSON) ---

type registerReq struct {
	Binding                  rc.BindingFence `json:"binding"`
	EnvPublicID              string          `json:"env_public_id,omitempty"`
	LocalEnvironmentPublicID string          `json:"local_environment_public_id,omitempty"`
	BindingGeneration        int64           `json:"binding_generation,omitempty"`
	ControlArtifactSequence  uint64          `json:"control_artifact_sequence"`
	ControlArtifactChannelID string          `json:"control_artifact_channel_id"`
	AgentInstanceID          string          `json:"agent_instance_id,omitempty"`
	Version                  string          `json:"version,omitempty"`
	OS                       string          `json:"os,omitempty"`
	Arch                     string          `json:"arch,omitempty"`
	Hostname                 string          `json:"hostname,omitempty"`
	EffectiveRunMode         string          `json:"effective_run_mode,omitempty"`
	RemoteEnabled            bool            `json:"remote_enabled,omitempty"`
}

type registerResp struct {
	OK              bool            `json:"ok"`
	HeartbeatPolicy heartbeatPolicy `json:"heartbeat_policy"`
}

type heartbeatReq struct {
	NowUnixMs int64 `json:"now_unix_ms,omitempty"`
}

type heartbeatResp struct {
	OK              bool            `json:"ok"`
	HeartbeatPolicy heartbeatPolicy `json:"heartbeat_policy"`
}

func normalizeEffectiveRunMode(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "local":
		return "local"
	case "hybrid":
		return "hybrid"
	case "remote":
		return "remote"
	default:
		return ""
	}
}

func randomOpaqueID(size int) (string, error) {
	if size <= 0 {
		return "", errors.New("random identifier size must be positive")
	}
	data := make([]byte, size)
	if _, err := rand.Read(data); err != nil {
		return "", err
	}
	return strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(data)), nil
}

// --- logger ---

func newLogger(format string, level string, out io.Writer) (*slog.Logger, error) {
	var h slog.Handler
	if out == nil {
		out = os.Stdout
	}

	var lvl slog.Level
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "", "info":
		lvl = slog.LevelInfo
	case "debug":
		lvl = slog.LevelDebug
	case "warn", "warning":
		lvl = slog.LevelWarn
	case "error":
		lvl = slog.LevelError
	default:
		return nil, fmt.Errorf("unknown log level: %s", level)
	}

	opts := &slog.HandlerOptions{Level: lvl}

	switch strings.ToLower(strings.TrimSpace(format)) {
	case "", "json":
		h = slog.NewJSONHandler(out, opts)
	case "text":
		h = slog.NewTextHandler(out, opts)
	default:
		return nil, fmt.Errorf("unknown log format: %s", format)
	}

	return slog.New(h), nil
}

// ProveAccessIdentity describes this Runtime without granting login or management rights.
func (a *Agent) ProveAccessIdentity(challenge string) (runtimeidentity.AccessIdentityProof, error) {
	return a.accessIdentity.Prove(challenge)
}
