package codeapp

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/auditlog"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/chatgpt"
	"github.com/floegence/redeven/internal/codeapp/appserver"
	"github.com/floegence/redeven/internal/codeapp/codeserver"
	"github.com/floegence/redeven/internal/codeapp/registry"
	"github.com/floegence/redeven/internal/codeapp/ui"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/containerengine"
	"github.com/floegence/redeven/internal/containerresource"
	"github.com/floegence/redeven/internal/diagnostics"
	"github.com/floegence/redeven/internal/directoryfavorites"
	"github.com/floegence/redeven/internal/documents"
	envui "github.com/floegence/redeven/internal/envapp/ui"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/hostapps"
	"github.com/floegence/redeven/internal/managedwebservice"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/pluginmarket"
	"github.com/floegence/redeven/internal/portforward"
	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/redevpluginintegration"
	"github.com/floegence/redeven/internal/remotedesktop"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/settings"
	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/floegence/redeven/internal/terminal"
	"github.com/floegence/redeven/internal/tessiven"
	"github.com/floegence/redeven/internal/workbenchlayout"
	processruntime "github.com/floegence/redevplugin/v3/pkg/process"
)

const (
	// FloeAppCode is the floe_app id used for code-server sessions.
	FloeAppCode = "com.floegence.redeven.code"
)

type Options struct {
	ThemeCommandRuntime   func(string) (string, string, error)
	PlatformHTTPTransport func() (http.RoundTripper, error)
	Logger                *slog.Logger
	StateDir              string
	StateRoot             string
	// ConfigPath is the absolute path to the runtime config file (used to persist settings updates from the Env App UI).
	ConfigPath             string
	PermissionPolicy       *config.PermissionPolicy
	AccessPointOrigin      string
	ReDevPluginRuntimePath string
	RedevenVersion         string

	// CodeServerPortMin/Max configures the dynamic port range used for code-server processes.
	// If unset/invalid, a safe default range is used.
	CodeServerPortMin int
	CodeServerPortMax int

	// Env/App-level context (used by AI tools).
	AgentHomeDir                  string
	FilesystemScope               *filesystemscope.Registry
	FilesystemMutationCoordinator gitruntime.FilesystemMutationCoordinator
	Shell                         string

	AIConfig               *config.AIConfig
	AIWorkloadAdmission    ai.WorkloadAdmission
	ComputerUseExecutor    ai.TargetToolExecutor
	ComputerTargetResolver ai.TargetResolver
	InteractionSafetyGate  ai.InteractionSafetyGate
	Audit                  *auditlog.Store
	Diagnostics            *diagnostics.Store
	Terminal               *terminal.Manager
	// LocalUIEnabled enables Local UI-specific runtime behavior such as shorter
	// code-server reconnection grace and local app-server routing.
	LocalUIEnabled           bool
	ResolveSessionMeta       func(channelID string) (*session.Meta, bool)
	ExtensionChannelUnlocked func(channelID string) bool
	ResolvePluginSessionMeta func(channelID string) (*session.Meta, bool)
	AcquirePluginSession     func(channelID string) (*session.Meta, func(), bool)
	EndPluginSession         func(channelID string)
	PluginRuntimeAuthority   *redevpluginintegration.RuntimeProcessAuthority
	ResolveProcessSecret     processruntime.SecretResolver

	newAIService   aiServiceFactory
	closeAIService aiServiceCloser
}

type Service struct {
	log          *slog.Logger
	stateDir     string
	agentHomeDir string
	scope        *filesystemscope.Registry

	// Control plane origin is the environment URL base (scheme + <region>.<base-domain>).
	// Trusted launcher origins are derived from it as:
	//   <sandbox_id>.<region>.<base-sandbox-domain>
	cpOriginMu sync.RWMutex
	cpOrigin   controlplaneOrigin

	codePortMin int
	codePortMax int

	reg                  *registry.Registry
	pf                   *portforward.Service
	managed              *managedwebservice.Manager
	hostApps             *hostapps.Manager
	remoteDesktop        *remotedesktop.Manager
	containers           *containerresource.Service
	runner               *codeserver.Runner
	runtime              *codeserver.RuntimeManager
	documents            *documents.Store
	directoryFavorites   *directoryfavorites.Store
	projects             *projects.Store
	layouts              *workbenchlayout.Service
	automationStore      *automation.Store
	automationController *automation.Controller

	stopAutomationSchedules context.CancelFunc
	automationSchedulesDone chan struct{}
	pluginDrafts            *plugincreation.Store
	pluginFlower            *pluginflower.Store
	tessiven                *tessiven.Service
	tessivenBroker          *tessiven.Broker
	aiReady                 *aiReadinessController
	appSrv                  *appserver.Server

	pluginIntegration *redevpluginintegration.Integration

	terminalLayoutCleanup  func()
	stopAccountMaintenance func()
}

func New(ctx context.Context, opts Options) (*Service, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	containerAdapter, err := containerengine.NewAdapter(containerengine.NewCLIClient())
	if err != nil {
		return nil, err
	}

	stateDir := strings.TrimSpace(opts.StateDir)
	if stateDir == "" {
		return nil, errors.New("missing StateDir")
	}
	stateRoot := strings.TrimSpace(opts.StateRoot)
	if stateRoot == "" {
		return nil, errors.New("missing StateRoot")
	}
	stateAbs, err := filepath.Abs(stateDir)
	if err != nil {
		return nil, err
	}
	stateRootAbs, err := filepath.Abs(stateRoot)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(stateAbs, 0o700); err != nil {
		return nil, err
	}
	scope := opts.FilesystemScope
	if scope == nil {
		scope, err = filesystemscope.NewDefaultRegistry(opts.AgentHomeDir)
		if err != nil {
			return nil, err
		}
	}
	agentHomeDir := scope.HomePathAbs()

	cpOrigin, err := parseControlplaneBase(strings.TrimSpace(opts.AccessPointOrigin))
	if err != nil {
		return nil, err
	}

	logger := opts.Logger
	if logger == nil {
		logger = slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	}

	codeRoot := storagecontract.LocationPath(stateAbs, "code")
	if err := os.MkdirAll(codeRoot, 0o700); err != nil {
		return nil, err
	}

	regPath := filepath.Join(codeRoot, "registry.sqlite")
	reg, err := registry.Open(regPath)
	if err != nil {
		return nil, err
	}

	pfRoot := storagecontract.LocationPath(stateAbs, "service_registry")
	if err := os.MkdirAll(pfRoot, 0o700); err != nil {
		_ = reg.Close()
		return nil, err
	}
	managedCatalog, err := managedwebservice.LoadBuiltinCatalog()
	if err != nil {
		return nil, fmt.Errorf("load managed service template catalog: %w", err)
	}
	pfRegPath := filepath.Join(pfRoot, "registry.sqlite")
	pfReg, err := pfregistry.Open(pfRegPath)
	if err != nil {
		_ = reg.Close()
		return nil, err
	}
	pfSvc, err := portforward.New(pfReg)
	if err != nil {
		_ = reg.Close()
		_ = pfReg.Close()
		return nil, err
	}
	managedSvc, err := managedwebservice.New(managedwebservice.ManagerOptions{Logger: logger, StateDir: stateAbs, Registry: pfReg, Scope: scope, Containers: containerAdapter, Catalog: managedCatalog})
	if err != nil {
		_ = reg.Close()
		_ = pfSvc.Close()
		return nil, err
	}
	containerResourceSvc, err := containerresource.Open(containerresource.Options{
		DatabasePath: filepath.Join(storagecontract.LocationPath(stateAbs, "containers"), "container_resources.sqlite"),
		Engine:       containerAdapter,
		ResolveManagedOwner: func(ctx context.Context, engine containerengine.Engine, endpointID containerengine.EndpointID, kind containerresource.ResourceKind, identity string) (*containerresource.ManagedOwner, error) {
			owner, err := managedSvc.ContainerResourceOwner(ctx, engine, endpointID, managedwebservice.ContainerResourceKind(kind), identity)
			if err != nil || owner == nil {
				return nil, err
			}
			return &containerresource.ManagedOwner{Kind: owner.Kind, ServiceID: owner.ServiceID, Name: owner.Name}, nil
		},
	})
	if err != nil {
		_ = reg.Close()
		_ = pfSvc.Close()
		return nil, err
	}
	containerResourcesOwned := true
	defer func() {
		if containerResourcesOwned {
			_ = containerResourceSvc.Close()
		}
	}()

	portMin, portMax := normalizePortRange(opts.CodeServerPortMin, opts.CodeServerPortMax)
	reconnectionGrace := time.Duration(0)
	if opts.LocalUIEnabled {
		// Local UI keeps code-server on the same host, so keeping extension-host reconnect
		// grace in hours only accumulates stale hosts and lock contention after refreshes.
		reconnectionGrace = 30 * time.Second
	}
	runner := codeserver.NewRunner(codeserver.RunnerOptions{
		Logger:            logger,
		StateDir:          stateAbs,
		StateRoot:         stateRootAbs,
		PortMin:           portMin,
		PortMax:           portMax,
		ReconnectionGrace: reconnectionGrace,
	})
	runtimeMgr := codeserver.NewRuntimeManager(codeserver.RuntimeManagerOptions{
		Logger:    logger,
		StateDir:  stateAbs,
		StateRoot: stateRootAbs,
	})

	svc := &Service{
		log:          logger,
		stateDir:     stateAbs,
		agentHomeDir: agentHomeDir,
		scope:        scope,
		cpOrigin:     cpOrigin,
		codePortMin:  portMin,
		codePortMax:  portMax,
		reg:          reg,
		pf:           pfSvc,
		managed:      managedSvc,
		containers:   containerResourceSvc,
		runner:       runner,
		runtime:      runtimeMgr,
	}

	automationStore, err := automation.OpenWorkflowStore(filepath.Join(storagecontract.LocationPath(stateAbs, "automation"), "workflows.sqlite"), scope, releasedTimerLedger{})
	if err != nil {
		_ = reg.Close()
		_ = pfSvc.Close()
		return nil, err
	}
	automationOwned := true
	defer func() {
		if automationOwned {
			_ = automationStore.Close()
		}
	}()
	authorizeAutomation := automationAuthority(automationStore, opts.ConfigPath, opts.ResolveSessionMeta)
	schedules := &automation.Schedules{Store: automationStore, Authorize: func(ctx context.Context, o automation.Owner, r automation.Run) error {
		_, err := authorizeAutomation(ctx, o, r)
		return err
	}}

	secrets := settings.NewSecretsStore(filepath.Join(stateAbs, "secrets.json"))
	chatGPT := chatgpt.New(secrets)
	tessivenSvc, err := tessiven.Open(filepath.Join(storagecontract.LocationPath(stateAbs, "tessiven"), "canvases.sqlite"))
	if err != nil {
		_ = reg.Close()
		_ = pfSvc.Close()
		return nil, err
	}
	tessivenOwned := true
	defer func() {
		if tessivenOwned {
			_ = tessivenSvc.Close()
		}
	}()

	draftStore, err := plugincreation.Open(filepath.Join(storagecontract.LocationPath(stateAbs, "app_drafts"), "drafts.sqlite"))
	if err != nil {
		_ = reg.Close()
		_ = pfSvc.Close()
		return nil, err
	}
	draftStoreOwned := true
	defer func() {
		if draftStoreOwned {
			_ = draftStore.Close()
		}
	}()
	pluginCreation := plugincreation.New(draftStore)
	pluginFlower, err := pluginflower.Open(filepath.Join(storagecontract.LocationPath(stateAbs, "apps"), "flower.sqlite"))
	if err != nil {
		return nil, err
	}
	pluginFlowerOwned := true
	defer func() {
		if pluginFlowerOwned {
			_ = pluginFlower.Close()
		}
	}()
	authorizeTessiven := func(meta *session.Meta) *session.Meta {
		if meta == nil {
			return nil
		}
		copy := *meta
		cfg, err := config.Load(opts.ConfigPath)
		if err != nil || cfg == nil {
			return nil
		}
		cap := cfg.PermissionPolicy.ResolveCap(meta.UserPublicID, meta.FloeApp)
		copy.CanRead = copy.CanRead && cap.Read
		copy.CanWrite = copy.CanWrite && cap.Write
		copy.CanExecute = copy.CanExecute && cap.Execute
		return &copy
	}
	tessivenBroker := &tessiven.Broker{Authorize: authorizeTessiven}
	svc.tessivenBroker = tessivenBroker
	tessivenResources := &tessiven.ResourceBackend{Authorize: authorizeTessiven, Broker: tessivenBroker, Library: tessivenSvc, Managed: managedSvc, Containers: containerResourceSvc,
		RuntimeIdentity: func() string {
			cfg, err := config.Load(opts.ConfigPath)
			if err != nil {
				return ""
			}
			return cfg.LocalEnvironmentPublicID
		},
	}
	projectStore, err := projects.Open(filepath.Join(storagecontract.LocationPath(stateAbs, "projects"), "projects.sqlite"))
	if err != nil {
		return nil, err
	}
	if err := projectStore.RecoverWorkerObservation(ctx); err != nil {
		_ = projectStore.Close()
		return nil, err
	}
	if opts.Terminal != nil {
		opts.Terminal.SetProjectScopeValidator(func(ctx context.Context, meta *session.Meta, projectID string, allowArchived bool) bool {
			if meta == nil {
				return false
			}
			return projectStore.ProjectExists(ctx, meta.PersonalOwner(), projectID, allowArchived) == nil
		})
		opts.Terminal.SetProjectWorkingDirectoryValidator(func(ctx context.Context, meta *session.Meta, projectID, workingDir string) bool {
			if meta == nil {
				return false
			}
			workspace, err := projectStore.Workspace(ctx, meta.PersonalOwner(), projectID)
			if err != nil || workspace.Project.Archived {
				return false
			}
			candidate, err := filepath.EvalSymlinks(workingDir)
			if err != nil {
				return false
			}
			for _, repository := range workspace.Repositories {
				root, err := filepath.EvalSymlinks(repository.Path)
				if err != nil {
					continue
				}
				relative, err := filepath.Rel(root, candidate)
				if err == nil && !filepath.IsAbs(relative) && relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
					return true
				}
			}
			return false
		})
	}
	schedules.ProjectActive = func(ctx context.Context, owner automation.Owner) bool {
		return owner.ProjectID != "" && projectStore.ProjectExists(ctx, session.PersonalDataOwner{
			Namespace:   owner.Namespace,
			Environment: owner.Environment,
			User:        owner.User,
		}, owner.ProjectID, false) == nil
	}
	projectStoreOwned := true
	defer func() {
		if projectStoreOwned {
			_ = projectStore.Close()
		}
	}()

	docs, err := documents.Open(filepath.Join(storagecontract.LocationPath(stateAbs, "documents"), "documents.sqlite"))
	if err != nil {
		_ = reg.Close()
		_ = pfSvc.Close()
		return nil, err
	}
	docsOwned := true
	defer func() {
		if docsOwned {
			_ = docs.Close()
		}
	}()

	var shells ai.SharedShellHost
	if opts.Terminal != nil {
		shells = opts.Terminal
	}
	aiReady := newAIReadinessController(ctx, ai.Options{
		SharedShells: shells,
		WorkspaceRuntimeID: func() (string, error) {
			cfg, err := config.Load(opts.ConfigPath)
			if err != nil {
				return "", err
			}
			return cfg.LocalEnvironmentPublicID, nil
		},
		CanWriteSharedFlowerWorkspace: func(meta *session.Meta) bool {
			cfg, err := config.Load(opts.ConfigPath)
			return err == nil && cfg.CanWriteSharedFlowerWorkspace(meta)
		},
		CanReadLocalFlowerHistory: func(meta *session.Meta) bool {
			cfg, err := config.Load(opts.ConfigPath)
			return err == nil && cfg.CanReadLocalFlowerHistory(meta)
		},
		ResolveExtensionSession: func(channel string) (*session.Meta, bool) {
			if channel == appserver.LocalUIChannelID {
				if !opts.LocalUIEnabled || ctx.Err() != nil {
					return nil, false
				}
				return appserver.LocalEnvSessionMeta(opts.ConfigPath), true
			}
			if opts.ResolveSessionMeta == nil || opts.ExtensionChannelUnlocked == nil || !opts.ExtensionChannelUnlocked(channel) {
				return nil, false
			}
			return opts.ResolveSessionMeta(channel)
		},
		ChatGPT:               chatGPT,
		PlatformHTTPTransport: opts.PlatformHTTPTransport,
		PluginCreation:        pluginCreation,
		PluginFlower:          pluginFlower,
		Automation:            automationStore, AutomationAuthorize: authorizeAutomation,
		ProjectThreads: projectThreadDirectory{store: projectStore},
		ProjectWorkers: projectStore,
		Documents:      docs,
		ProjectResources: func(ctx context.Context) ([]ai.ProjectResource, error) {
			return appserver.ProjectResourceCatalog(ctx, managedSvc, containerResourceSvc)
		},
		Tessiven: tessivenSvc, TessivenResources: tessivenResources,
		Logger:                        logger,
		StateRoot:                     stateRootAbs,
		StateDir:                      stateAbs,
		ModelCatalogDir:               filepath.Join(filepath.Dir(opts.ConfigPath), "runtime", "model-catalog"),
		AgentHomeDir:                  agentHomeDir,
		FilesystemScope:               scope,
		FilesystemMutationCoordinator: opts.FilesystemMutationCoordinator,
		Shell:                         strings.TrimSpace(opts.Shell),
		Config:                        opts.AIConfig,
		WorkloadAdmission:             opts.AIWorkloadAdmission,
		BuildVersion:                  opts.RedevenVersion,
		ResolveProviderAPIKey: func(providerID string) (string, bool, error) {
			return secrets.GetAIProviderAPIKey(providerID)
		},
		ResolveWebSearchProviderAPIKey: func(providerID string) (string, bool, error) {
			return secrets.GetWebSearchProviderAPIKey(providerID)
		},
		TargetToolExecutor:    opts.ComputerUseExecutor,
		TargetResolver:        opts.ComputerTargetResolver,
		InteractionSafetyGate: opts.InteractionSafetyGate,
	}, opts.newAIService, opts.closeAIService)

	directoryFavorites, err := directoryfavorites.Open(filepath.Join(storagecontract.LocationPath(stateAbs, "favorites"), "directory-favorites.sqlite"))
	if err != nil {
		_ = reg.Close()
		_ = pfSvc.Close()
		_ = aiReady.Close()
		return nil, err
	}
	favoritesOwned := true
	defer func() {
		if favoritesOwned {
			_ = directoryFavorites.Close()
		}
	}()
	workbenchLayoutPath := filepath.Join(storagecontract.LocationPath(stateAbs, "workbench"), "layout.sqlite")
	workbenchLayoutSvc, err := workbenchlayout.Open(workbenchLayoutPath)
	if err != nil {
		_ = reg.Close()
		_ = pfSvc.Close()
		_ = aiReady.Close()
		return nil, err
	}
	if err := reconcileWorkbenchTerminalSessions(ctx, logger, workbenchLayoutSvc, opts.Terminal); err != nil {
		_ = reg.Close()
		_ = pfSvc.Close()
		_ = workbenchLayoutSvc.Close()
		_ = aiReady.Close()
		return nil, err
	}
	terminalLayoutCleanup := registerWorkbenchTerminalSessionCleanup(logger, workbenchLayoutSvc, opts.Terminal)
	pluginIntegration, pluginErr := openPluginIntegration(ctx, func(pluginCtx context.Context) (*redevpluginintegration.Integration, error) {
		pluginMarket, err := pluginmarket.NewService(pluginmarket.ServiceOptions{
			Origin:    strings.TrimSpace(os.Getenv("REDEVEN_APP_MARKET_ORIGIN")),
			CachePath: filepath.Join(storagecontract.LocationPath(stateAbs, "apps"), "market-lkg.json"),
		})
		if err != nil {
			return nil, err
		}

		return redevpluginintegration.OpenRuntime(pluginCtx, redevpluginintegration.Options{
			Redi:           aiReady,
			FlowerStore:    pluginFlower,
			PluginCreation: pluginCreation,
			Automation:     automationStore,
			StateDir:       stateAbs,
			AgentHomeDir:   agentHomeDir,
			ResolveWorkspacePath: func(ctx context.Context, codeSpaceID string) (string, bool, error) {
				space, err := reg.GetSpace(ctx, codeSpaceID)
				if err != nil || space == nil {
					return "", false, err
				}
				return space.WorkspacePath, true, nil
			},
			PermissionPolicy:     opts.PermissionPolicy,
			RuntimePath:          strings.TrimSpace(opts.ReDevPluginRuntimePath),
			ResolveSessionMeta:   resolvePluginPlatformSessionMeta(opts),
			Audit:                opts.Audit,
			Diagnostics:          opts.Diagnostics,
			RuntimeAuthority:     opts.PluginRuntimeAuthority,
			PluginMarket:         pluginMarket,
			ResolveProcessSecret: opts.ResolveProcessSecret,
		}, opts.ConfigPath)
	})
	if pluginErr != nil {
		logger.Error("plugin subsystem unavailable; core runtime remains available", "error", pluginErr)
		if opts.Diagnostics != nil {
			opts.Diagnostics.Append(diagnostics.Event{Scope: "plugins", Kind: "startup_failed", Message: "Plugin subsystem unavailable", Detail: map[string]any{"error": pluginErr.Error()}})
		}
	}
	aiReady.setPluginFlowerHost(pluginIntegration.FlowerHost())
	if err := ctx.Err(); err != nil {
		_ = pluginIntegration.Close()
		terminalLayoutCleanup()
		_ = reg.Close()
		_ = pfSvc.Close()
		_ = workbenchLayoutSvc.Close()
		_ = aiReady.Close()
		return nil, err
	}
	hostApps := hostapps.New(stateAbs, agentHomeDir, pfSvc)
	remoteDesktop := remotedesktop.New(stateAbs, pfSvc, hostApps.OpenDesktop)
	desktopOwned := true
	defer func() {
		if desktopOwned {
			_ = remoteDesktop.Close()
			_ = hostApps.Close()
		}
	}()
	automationController := &automation.Controller{Engine: &automation.Engine{Store: automationStore, Executor: &automationExecutor{provider: aiReady, store: automationStore, configPath: opts.ConfigPath, containers: containerResourceSvc, resolveSession: opts.ResolveSessionMeta}}, Report: func(err error) { logger.Warn("automation reconciliation failed", "error", err) }}
	browserRuntime, _ := opts.ComputerUseExecutor.(*ai.ComputerUseRuntime)
	appSrv, err := appserver.New(appserver.Options{
		ThemeCommandRuntime:           opts.ThemeCommandRuntime,
		StateRoot:                     stateRootAbs,
		ChatGPT:                       chatGPT,
		HostApplications:              hostApps,
		RemoteDesktop:                 remoteDesktop,
		Logger:                        logger,
		DistFS:                        mergedFS{primary: ui.DistFS(), secondary: envui.DistFS()},
		Backend:                       svc,
		PortForward:                   pfSvc,
		ManagedWebServices:            managedSvc,
		ContainerResources:            containerResourceSvc,
		AIServiceProvider:             aiReady,
		BrowserRuntime:                browserRuntime,
		Documents:                     docs,
		DirectoryFavorites:            directoryFavorites,
		Projects:                      projectStore,
		ProjectChannelsFile:           os.Getenv("REDEVEN_PROJECT_CHANNELS_FILE"),
		WorkbenchLayout:               workbenchLayoutSvc,
		PluginCreation:                pluginCreation,
		Automation:                    automationStore,
		AutomationSchedules:           schedules,
		Tessiven:                      tessivenSvc,
		TessivenResources:             tessivenResources,
		Terminal:                      opts.Terminal,
		Audit:                         opts.Audit,
		Diagnostics:                   opts.Diagnostics,
		ResolveSessionMeta:            opts.ResolveSessionMeta,
		AcquirePluginSession:          opts.AcquirePluginSession,
		EndPluginSession:              opts.EndPluginSession,
		ConfigPath:                    strings.TrimSpace(opts.ConfigPath),
		SecretsStore:                  secrets,
		PluginPlatform:                pluginPlatformHandler(pluginIntegration),
		PluginWebSurface:              pluginWebSurfaceHandler(pluginIntegration),
		AppMarketSnapshot:             pluginIntegration.MarketSnapshot,
		PluginMarketRefresh:           pluginIntegration.RefreshMarket,
		PluginMarketSubscribe:         pluginIntegration.SubscribeMarketRefresh,
		AppMarketDetail:               pluginIntegration.MarketDetail,
		AppMarketIcon:                 pluginIntegration.MarketIcon,
		AgentHomeDir:                  agentHomeDir,
		FilesystemScope:               scope,
		FilesystemMutationCoordinator: opts.FilesystemMutationCoordinator,
		ListenAddr:                    "127.0.0.1:0",
	})
	if err != nil {
		_ = pluginIntegration.Close()
		terminalLayoutCleanup()
		_ = reg.Close()
		_ = pfSvc.Close()
		_ = workbenchLayoutSvc.Close()
		_ = aiReady.Close()
		return nil, err
	}
	if err := appSrv.Start(ctx); err != nil {
		_ = pluginIntegration.Close()
		terminalLayoutCleanup()
		_ = reg.Close()
		_ = pfSvc.Close()
		_ = workbenchLayoutSvc.Close()
		_ = aiReady.Close()
		return nil, err
	}
	svc.hostApps = hostApps
	svc.remoteDesktop = remoteDesktop
	desktopOwned = false
	svc.appSrv = appSrv
	svc.documents = docs
	docsOwned = false
	svc.directoryFavorites = directoryFavorites
	svc.projects = projectStore
	projectStoreOwned = false
	favoritesOwned = false
	svc.layouts = workbenchLayoutSvc
	svc.pluginDrafts = draftStore
	draftStoreOwned = false
	svc.pluginFlower = pluginFlower
	pluginFlowerOwned = false
	svc.tessiven = tessivenSvc
	tessivenOwned = false
	svc.aiReady = aiReady
	svc.pluginIntegration = pluginIntegration
	svc.terminalLayoutCleanup = terminalLayoutCleanup
	svc.stopAccountMaintenance = chatGPT.Maintain(context.Background())
	aiReady.Start()
	svc.automationStore = automationStore
	svc.automationController = automationController
	automationOwned = false
	automationController.Start(context.Background())
	scheduleCtx, scheduleCancel := context.WithCancel(context.Background())

	svc.stopAutomationSchedules = scheduleCancel
	svc.automationSchedulesDone = make(chan struct{})

	go func() {
		defer close(svc.automationSchedulesDone)
		_ = schedules.Run(scheduleCtx, func(err error) { logger.Warn("automation scheduling failed", "error", err) })
	}()
	managedSvc.Start(context.Background())
	containerResourcesOwned = false

	return svc, nil
}

func (s *Service) Close() error {
	if s == nil {
		return nil
	}
	if s.stopAutomationSchedules != nil {
		s.stopAutomationSchedules()
		<-s.automationSchedulesDone
	}

	if s.automationController != nil {
		s.automationController.Close()
	}
	if s.stopAccountMaintenance != nil {
		s.stopAccountMaintenance()
	}
	// Enter management shutdown before retiring request and engine resources,
	// so cancellation cannot be mistaken for a user request to stop a service.
	if s.managed != nil {
		_ = s.managed.Close()
	}

	if s.remoteDesktop != nil {
		_ = s.remoteDesktop.Close()
	}
	if s.hostApps != nil {
		_ = s.hostApps.Close()
	}
	if s.appSrv != nil {
		_ = s.appSrv.Close()
	}
	// Author tools may still be finishing against the draft and platform stores.
	// Drain their canonical runs before closing any resources they depend on.
	if s.aiReady != nil {
		_ = s.aiReady.Close()
	}
	if s.runner != nil {
		_ = s.runner.StopAll()
	}
	if s.containers != nil {
		_ = s.containers.Close()
	}
	if s.reg != nil {
		_ = s.reg.Close()
	}
	if s.pf != nil {
		_ = s.pf.Close()
	}
	if s.documents != nil {
		_ = s.documents.Close()
	}
	if s.directoryFavorites != nil {
		_ = s.directoryFavorites.Close()
	}
	if s.projects != nil {
		_ = s.projects.Close()
	}
	if s.terminalLayoutCleanup != nil {
		s.terminalLayoutCleanup()
	}
	if s.tessivenBroker != nil {
		s.tessivenBroker.Close()
	}
	if s.automationStore != nil {
		_ = s.automationStore.Close()
	}
	if s.pluginDrafts != nil {
		_ = s.pluginDrafts.Close()
	}
	if s.tessiven != nil {
		_ = s.tessiven.Close()
	}
	if s.layouts != nil {
		_ = s.layouts.Close()
	}
	if s.pluginIntegration != nil {
		_ = s.pluginIntegration.Close()
	}
	if s.pluginFlower != nil {
		_ = s.pluginFlower.Close()
	}
	return nil
}

func resolvePluginPlatformSessionMeta(opts Options) func(channelID string) (*session.Meta, bool) {
	base := opts.ResolvePluginSessionMeta
	return func(channelID string) (*session.Meta, bool) {
		channelID = strings.TrimSpace(channelID)
		if base != nil {
			if meta, ok := base(channelID); ok && meta != nil {
				return meta, true
			}
		}
		return nil, false
	}
}

func (s *Service) AppServerURL() string {
	if s == nil || s.appSrv == nil {
		return ""
	}
	return s.appSrv.URL()
}

func (s *Service) AppServer() *appserver.Server {
	if s == nil {
		return nil
	}
	return s.appSrv
}

func (s *Service) BindPluginSessionGeneration(ctx context.Context, meta *session.Meta, processGeneration, sessionGeneration string) error {
	if s == nil {
		return errors.New("plugin integration is unavailable")
	}
	if s.pluginIntegration == nil {
		// The authenticated host channel survives plugin startup failure.
		// The unavailable handler rejects every plugin operation.
		return nil
	}
	generation, err := s.pluginIntegration.SessionGeneration(meta, processGeneration, sessionGeneration)
	if err != nil {
		return err
	}
	return s.pluginIntegration.BindActiveGeneration(ctx, generation)
}

func (s *Service) RecordPluginSessionTerminalIntent(ctx context.Context, meta *session.Meta, processGeneration, sessionGeneration string) error {
	if s == nil {
		return errors.New("plugin integration is unavailable")
	}
	if s.pluginIntegration == nil {
		return nil
	}
	generation, err := s.pluginIntegration.SessionGeneration(meta, processGeneration, sessionGeneration)
	if err != nil {
		return err
	}
	return s.pluginIntegration.RecordTerminalIntent(ctx, generation)
}

func (s *Service) MaintainTerminalPluginSession(ctx context.Context, meta *session.Meta, processGeneration, sessionGeneration string) error {
	if s == nil {
		return errors.New("plugin integration is unavailable")
	}
	if s.pluginIntegration == nil {
		return nil
	}
	generation, err := s.pluginIntegration.SessionGeneration(meta, processGeneration, sessionGeneration)
	if err != nil {
		return err
	}
	return s.pluginIntegration.MaintainTerminalGeneration(ctx, generation)
}

func (s *Service) AcquireAIService(ctx context.Context) (*ai.Service, context.Context, uint64, func(), error) {
	if s == nil || s.aiReady == nil {
		return nil, nil, 0, nil, appserver.ErrAIServiceUnavailable
	}
	return s.aiReady.AcquireAIService(ctx)
}

func (s *Service) AIReadiness() appserver.AIReadinessSnapshot {
	if s == nil || s.aiReady == nil {
		return appserver.AIReadinessSnapshot{State: appserver.AIReadinessUnavailable}
	}
	return s.aiReady.AIReadiness()
}

func ValidateAccessPointOrigin(raw string) error {
	_, err := parseControlplaneBase(strings.TrimSpace(raw))
	return err
}

func (s *Service) SetAccessPointOrigin(raw string) error {
	if s == nil {
		return errors.New("nil service")
	}
	cpOrigin, err := parseControlplaneBase(strings.TrimSpace(raw))
	if err != nil {
		return err
	}
	s.cpOriginMu.Lock()
	s.cpOrigin = cpOrigin
	s.cpOriginMu.Unlock()
	return nil
}

func (s *Service) controlplaneOrigin() controlplaneOrigin {
	if s == nil {
		return controlplaneOrigin{}
	}
	s.cpOriginMu.RLock()
	defer s.cpOriginMu.RUnlock()
	return s.cpOrigin
}

func (s *Service) ExternalOriginForCodeSpace(codeSpaceID string) (string, error) {
	if s == nil {
		return "", errors.New("nil service")
	}
	id := strings.TrimSpace(codeSpaceID)
	if id == "" {
		return "", errors.New("missing codeSpaceID")
	}
	if !IsValidCodeSpaceID(id) {
		return "", fmt.Errorf("invalid codeSpaceID: %q", id)
	}
	return s.controlplaneOrigin().trustedLauncherOrigin("cs-" + id)
}

func (s *Service) ExternalOriginForPortForward(forwardID string) (string, error) {
	if s == nil {
		return "", errors.New("nil service")
	}
	id := strings.TrimSpace(forwardID)
	if id == "" {
		return "", errors.New("missing forwardID")
	}
	if !portforward.IsValidForwardID(id) {
		return "", fmt.Errorf("invalid forwardID: %q", id)
	}
	return s.controlplaneOrigin().trustedLauncherOrigin("pf-" + id)
}

func (s *Service) ExternalOriginForEnvApp(envPublicID string) (string, error) {
	if s == nil {
		return "", errors.New("nil service")
	}
	sandboxID, err := envSandboxIDFromEnvPublicID(envPublicID)
	if err != nil {
		return "", err
	}
	return s.controlplaneOrigin().trustedLauncherOrigin(sandboxID)
}

func envSandboxIDFromEnvPublicID(envPublicID string) (string, error) {
	id := strings.ToLower(strings.TrimSpace(envPublicID))
	if id == "" {
		return "", errors.New("missing envPublicID")
	}
	if !strings.HasPrefix(id, "env_") {
		return "", fmt.Errorf("invalid envPublicID: %q", envPublicID)
	}
	suffix := strings.TrimPrefix(id, "env_")
	if suffix == "" {
		return "", fmt.Errorf("invalid envPublicID: %q", envPublicID)
	}
	// DNS label limit: 63 chars. "env-"(4) + suffix(<=59) = 63.
	if len(suffix) > 59 {
		return "", fmt.Errorf("invalid envPublicID: %q", envPublicID)
	}
	for i := 0; i < len(suffix); i++ {
		c := suffix[i]
		isLower := c >= 'a' && c <= 'z'
		isDigit := c >= '0' && c <= '9'
		if isLower || isDigit || c == '-' {
			continue
		}
		return "", fmt.Errorf("invalid envPublicID: %q", envPublicID)
	}
	return "env-" + suffix, nil
}

func normalizePortRange(min int, max int) (int, int) {
	// Keep a safe high-port range by default.
	const defaultMin = 20000
	const defaultMax = 21000

	if min <= 0 || max <= 0 || max > 65535 {
		return defaultMin, defaultMax
	}
	if min < 1024 {
		min = 1024
	}
	if max < 1024 {
		max = 1024
	}
	if min >= max {
		return defaultMin, defaultMax
	}
	return min, max
}
