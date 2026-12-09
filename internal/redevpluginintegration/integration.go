package redevpluginintegration

import (
	"context"
	"crypto/tls"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/auditlog"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/diagnostics"
	"github.com/floegence/redeven/internal/hostnetwork"
	"github.com/floegence/redeven/internal/marketstats"
	pluginflowerui "github.com/floegence/redeven/internal/plugin_flower_ui"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/pluginmarket"
	"github.com/floegence/redeven/internal/redevpluginintegration/agentworkpolicy"
	"github.com/floegence/redeven/internal/redevpluginintegration/authorreference"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/floegence/redevplugin/v3/pkg/agentwork"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/floegence/redevplugin/v3/pkg/connectivity"
	"github.com/floegence/redevplugin/v3/pkg/externalsource"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/httpadapter"
	rpobservability "github.com/floegence/redevplugin/v3/pkg/observability"
	"github.com/floegence/redevplugin/v3/pkg/pluginpkg"
	processruntime "github.com/floegence/redevplugin/v3/pkg/process"
	"github.com/floegence/redevplugin/v3/pkg/secrets"
)

type Options struct {
	Flower               FlowerServiceProvider
	FlowerStore          *pluginflower.Store
	flowerAdapter        *agentConversationAdapter
	Automation           *automation.Store
	PluginCreation       *plugincreation.Service
	StateDir             string
	AgentHomeDir         string
	ResolveWorkspacePath workspacePathResolver
	PermissionPolicy     *config.PermissionPolicy
	RuntimePath          string
	ResolveSessionMeta   func(channelID string) (*session.Meta, bool)
	loadConfig           func() (*config.Config, error)
	cloudIngress         *cloudSurfaceIngress
	storageOwner         *pluginStorageOwner
	Audit                *auditlog.Store
	Diagnostics          *diagnostics.Store
	RuntimeAuthority     *RuntimeProcessAuthority
	// PluginMarket ownership transfers to New, including construction failure.
	PluginMarket         *pluginmarket.Service
	ResolveProcessSecret processruntime.SecretResolver
}

type pluginMarketService interface {
	Refresh(context.Context) (pluginmarket.Snapshot, error)
	Detail(context.Context, string) (pluginmarket.PluginDetail, int64, error)
	Icon(context.Context, string, pluginmarket.PresentationIcon) (pluginmarket.IconAsset, error)
}

type Integration struct {
	sessions               *sessionResolver
	flower                 *agentConversationAdapter
	automation             *automation.Store
	author                 *authorBackend
	handler                http.Handler
	webHandler             http.Handler
	host                   *host.Host
	runtimeAuthority       *RuntimeProcessAuthority
	marketSnapshot         *pluginmarket.Snapshot
	marketService          pluginMarketService
	marketMu               sync.RWMutex
	marketEvent            pluginmarket.RefreshEvent
	marketSubscribers      map[int]chan pluginmarket.RefreshEvent
	marketNextSubID        int
	marketRequests         chan marketRefreshRequest
	marketResults          chan marketRefreshResult
	marketControllerDone   chan struct{}
	marketControllerCancel context.CancelFunc
	adoptionReporter       *marketstats.Reporter
	closers                []func() error
}

func OpenRuntime(ctx context.Context, opts Options, configPath string) (*Integration, error) {
	opts.loadConfig = func() (*config.Config, error) { return config.Load(configPath) }
	return openIntegration(ctx, opts)
}

func openIntegration(ctx context.Context, opts Options) (opened *Integration, err error) {
	var closers []func() error
	if opts.PluginMarket != nil {
		closers = append(closers, opts.PluginMarket.Close)
	}
	// Own construction resources before validation, including panic unwinding.
	defer func() {
		if opened == nil {
			_ = closeAll(closers)
		}
	}()

	if ctx == nil {
		return nil, errors.New("context is required")
	}
	stateDir := strings.TrimSpace(opts.StateDir)
	if stateDir == "" {
		return nil, errors.New("missing StateDir")
	}
	stateAbs, err := filepath.Abs(stateDir)
	if err != nil {
		return nil, err
	}
	if opts.ResolveSessionMeta == nil {
		return nil, errors.New("missing ResolveSessionMeta")
	}
	if strings.TrimSpace(opts.AgentHomeDir) == "" {
		opts.AgentHomeDir, err = os.UserHomeDir()
		if err != nil {
			return nil, err
		}
	}
	if opts.PermissionPolicy == nil {
		return nil, errors.New("missing permission policy")
	}
	if err := opts.PermissionPolicy.Validate(); err != nil {
		return nil, err
	}

	// ReDevPlugin v3 owns the control database and its current-only schema.
	// Redeven supplies the selected state root and must not maintain a second
	// generation or migration protocol around it.
	if err := os.MkdirAll(stateAbs, 0o700); err != nil {
		return nil, err
	}
	if err := storagecontract.CheckPluginPlacement(stateAbs); err != nil {
		return nil, err
	}
	root := storagecontract.PluginRoot(stateAbs)
	if err := os.MkdirAll(root, 0700); err != nil {
		return nil, err
	}
	var binding *host.EnvironmentStorageBinding
	if opts.loadConfig != nil {
		cfg, err := opts.loadConfig()
		if err != nil {
			return nil, err
		}
		inventory, err := host.InspectEnvironmentStorage(ctx, root)
		if err != nil {
			return nil, err
		}
		var recorded host.EnvironmentStorageBinding
		if inventory.Binding != nil {
			recorded = *inventory.Binding
		}
		owner, err := selectPluginStorageOwner(cfg.LocalEnvironmentPublicID, recorded.EnvironmentID, recorded.OwnerEnvHash, inventory.Partitions)
		if err != nil {
			return nil, err
		}
		opts.storageOwner = &owner
		binding = &host.EnvironmentStorageBinding{EnvironmentID: owner.runtimeID, OwnerEnvHash: owner.ownerHash}
		if directory := os.Getenv("REDEVEN_CLOUD_PLUGIN_INGRESS_DIR"); directory != "" {
			opts.cloudIngress, err = openCloudSurfaceIngress(directory)
			if err != nil {
				slog.Warn("Cloud plugin resource listener unavailable", "error", err)
			} else {
				closers = append(closers, opts.cloudIngress.close)
			}
		}
	}

	var marketSnapshot *pluginmarket.Snapshot
	if opts.PluginMarket != nil {
		if snapshot, ok := opts.PluginMarket.CachedSnapshot(); ok {
			frozen := snapshot.Clone()
			marketSnapshot = &frozen
		}
	}

	if opts.Flower != nil {
		// ctx bounds construction and is canceled by the product after readiness.
		// The integration owns observers/reconciliation until Close; failed or
		// abandoned construction also closes this owner through closers below.
		flowerCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
		opts.flowerAdapter = &agentConversationAdapter{provider: opts.Flower, ctx: flowerCtx, cancel: cancel, lifecycleWake: make(chan struct{}, 1)}
		closers = append(closers, opts.flowerAdapter.Close)
	}
	hostConfig, sessions, cleanup, err := buildHostAdapters(ctx, root, opts, true)
	if err != nil {
		return nil, err
	}
	closers = append(closers, cleanup)
	hostConfig.StorageBinding = binding
	h, err := host.Open(ctx, hostConfig)
	if err != nil {
		return nil, err
	}
	if opts.flowerAdapter != nil {
		opts.flowerAdapter.sessions = sessions.resolver
		opts.flowerAdapter.native = &pluginFlowerNativeHost{host: h, sessions: sessions.resolver}
		opts.flowerAdapter.startLifecycleRevalidation()
	}

	defer func() {
		if opened == nil {
			_ = h.Close()
		}
	}()

	releasedHandler, err := httpadapter.NewHandler(httpadapter.Dependencies{Host: h, Guard: sessions})
	if err != nil {
		return nil, err
	}
	var recoveryWake func()
	if opts.flowerAdapter != nil {
		recoveryWake = opts.flowerAdapter.wakeLifecycle
	}
	handler := flowerRecoveryHandler(releasedHandler, opts.FlowerStore, recoveryWake)
	webHandler, err := httpadapter.NewWebSurfaceHandler(h, trustedWebSurfaceOrigin)
	if err != nil {
		return nil, err
	}
	integration := &Integration{
		sessions:         sessions.resolver,
		flower:           opts.flowerAdapter,
		handler:          handler,
		automation:       opts.Automation,
		webHandler:       webHandler,
		host:             h,
		runtimeAuthority: opts.RuntimeAuthority,
		marketSnapshot:   marketSnapshot,
		marketService:    opts.PluginMarket,
		closers:          closers,
	}
	if opts.PluginCreation != nil {
		author, err := newAuthorBackend(ctx, root, opts, sessions, h, handler, webHandler)
		if err != nil {
			return nil, err
		}
		integration.author = author
		integration.handler = author
		integration.webHandler = author.router
		opts.PluginCreation.SetBackend(author)
	}
	if opts.Automation != nil {
		opts.Automation.SetPluginWorkPolicy(agentworkpolicy.Policy{Check: h.ValidateCapabilityContinuation})
	}
	if opts.cloudIngress != nil {
		opts.cloudIngress.serve(integration.webHandler)
	}
	// Product analytics reads released audit evidence asynchronously. Its own
	// store and network failures can never alter installation/startup results.
	audit := hostConfig.Core.Audit.(*observabilityAdapter)
	transport := hostnetwork.NewTransport(nil)
	reporter := &marketstats.Reporter{
		Path:    filepath.Join(stateAbs, "apps", "plugins", "market-adoptions", "adoptions.sqlite"),
		Client:  &http.Client{Transport: transport},
		Origin:  strings.TrimSpace(os.Getenv("REDEVEN_PLUGIN_MARKET_ORIGIN")),
		Collect: newPluginAdoptionCollector(audit.primary),
	}
	integration.adoptionReporter = reporter
	integration.closers = append(integration.closers, func() error { transport.CloseIdleConnections(); return nil }, reporter.Close)
	reporter.Start()
	if integration.marketService != nil {
		integration.startMarketRefreshController(defaultMarketRefreshPolicy())
	}
	return integration, nil
}

func (i *Integration) MarketDetail(ctx context.Context, pluginID string) (pluginmarket.PluginDetail, int64, error) {
	if i == nil || i.marketService == nil {
		return pluginmarket.PluginDetail{}, -1, pluginmarket.ErrUnavailable
	}
	return i.marketService.Detail(ctx, pluginID)
}

func (i *Integration) MarketIcon(ctx context.Context, pluginID, digest string) (pluginmarket.IconAsset, error) {
	if i == nil || i.marketService == nil {
		return pluginmarket.IconAsset{}, pluginmarket.ErrUnavailable
	}
	i.marketMu.RLock()
	var snapshot *pluginmarket.Snapshot
	if i.marketSnapshot != nil {
		cloned := i.marketSnapshot.Clone()
		snapshot = &cloned
	}
	i.marketMu.RUnlock()
	if snapshot == nil {
		return pluginmarket.IconAsset{}, pluginmarket.ErrReleaseMissing
	}
	for _, plugin := range snapshot.Plugins {
		icon := plugin.Presentation.Icon
		if plugin.PluginID == pluginID && icon != nil && icon.SHA256 == digest {
			return i.marketService.Icon(ctx, pluginID, *icon)
		}
	}
	return pluginmarket.IconAsset{}, pluginmarket.ErrReleaseMissing
}

func (i *Integration) Handler() http.Handler {
	return i.handler
}

func (i *Integration) FlowerHost() ai.PluginFlowerHost {
	if i == nil || i.flower == nil {
		return nil
	}
	return i.flower.native
}

func (i *Integration) PluginProcessGeneration() string {
	if i == nil || !i.runtimeAuthority.valid() {
		return ""
	}
	return i.runtimeAuthority.ProcessGeneration()
}

func (i *Integration) BindActiveGeneration(ctx context.Context, generation PluginSessionGeneration) error {
	if i == nil || i.host == nil {
		return errors.New("plugin session lifecycle is unavailable")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	_, err := validatePluginSessionGeneration(generation)
	return err
}

func (i *Integration) RecordCloseContinuation(ctx context.Context, generation PluginSessionGeneration) error {
	return i.BindActiveGeneration(ctx, generation)
}

func (i *Integration) RecordTerminalIntent(ctx context.Context, generation PluginSessionGeneration) error {
	return i.BindActiveGeneration(ctx, generation)
}

func (i *Integration) DiscardFinalizedGeneration(ctx context.Context, generation PluginSessionGeneration) error {
	return i.BindActiveGeneration(ctx, generation)
}

// MaintainTerminalGeneration delegates the entire durable teardown lifecycle
// to Host. Redeven retains only its in-process connection generation.
func (i *Integration) MaintainTerminalGeneration(ctx context.Context, generation PluginSessionGeneration) error {
	if i == nil || i.host == nil {
		return errors.New("plugin session lifecycle is unavailable")
	}
	if _, err := validatePluginSessionGeneration(generation); err != nil {
		return err
	}
	if i.author != nil {
		if err := i.author.closeSession(ctx, generation.Session); err != nil {
			return err
		}
	}
	result, err := i.host.CloseAuthenticatedSessionScope(ctx, host.CloseAuthenticatedSessionScopeRequest{
		Session: generation.Session,
	})
	if err != nil {
		return err
	}
	if result.Status == host.SessionScopeTeardownAbsent {
		return nil
	}
	if result.Status != host.SessionScopeTeardownComplete {
		result, err = i.host.ResumeClosedSessionScopeTeardown(ctx, host.ResumeClosedSessionScopeTeardownRequest{
			Session: generation.Session, Identity: result.Identity,
		})
		if err != nil {
			return err
		}
	}
	if result.Status == host.SessionScopeTeardownAbsent {
		return nil
	}
	if result.Status != host.SessionScopeTeardownComplete {
		return host.ErrSessionMaintenanceState
	}
	finalized, err := i.host.FinalizeClosedSessionScope(ctx, host.FinalizeClosedSessionScopeRequest{
		Session:  generation.Session,
		Identity: result.Identity,
	})
	if err != nil {
		return err
	}
	if finalized.Status != host.SessionScopeFinalized && finalized.Status != host.SessionScopeFinalizationAbsent {
		return host.ErrSessionMaintenanceState
	}
	return nil
}

func (i *Integration) Close() error {
	if i == nil {
		return nil
	}
	var out error
	if i.flower != nil {
		out = errors.Join(out, i.flower.Close())
	}
	if i.automation != nil {
		i.automation.SetPluginWorkPolicy(nil)
	}
	i.stopMarketRefreshController()
	if i.author != nil {
		out = errors.Join(out, i.author.Close())
	}
	if i.host != nil {
		out = errors.Join(out, i.host.Close())
	}
	out = errors.Join(out, closeAll(i.closers))
	return out
}

func closeAll(closers []func() error) error {
	var out error
	for index := len(closers) - 1; index >= 0; index-- {
		if closers[index] == nil {
			continue
		}
		out = errors.Join(out, closers[index]())
	}
	return out
}

// buildHostAdapters supplies the same product policy for installed and isolated
// author Hosts. The platform owns their lifecycle, stores and runtime semantics.
func buildHostAdapters(ctx context.Context, root string, opts Options, withAssets bool) (_ host.Config, _ *sessionAdapter, _ func() error, err error) {
	var closers []func() error
	transferred := false
	defer func() {
		if !transferred {
			_ = closeAll(closers)
		}
	}()
	downloadTransport := hostnetwork.NewTransport(nil)
	closers = append(closers, func() error { downloadTransport.CloseIdleConnections(); return nil })
	observabilityStore, err := rpobservability.NewSQLiteStore(ctx, filepath.Join(root, "observability.sqlite"))
	if err != nil {
		return host.Config{}, nil, nil, err
	}
	closers = append(closers, observabilityStore.Close)
	observability := newObservabilityAdapter(observabilityStore, opts.Audit, opts.Diagnostics)
	observability.flowerStore = opts.FlowerStore
	observability.flowerPreview = !withAssets
	if opts.flowerAdapter != nil {
		observability.flowerWake = opts.flowerAdapter.wakeLifecycle
	}

	secretStore, err := secrets.NewSQLiteStore(ctx, filepath.Join(root, "secrets.sqlite"))
	if err != nil {
		return host.Config{}, nil, nil, err
	}
	closers = append(closers, secretStore.Close)

	var assetStore *pluginpkg.FileAssetStore
	if withAssets {
		assetStore, err = pluginpkg.NewFileAssetStore(filepath.Join(root, "assets"))
		if err != nil {
			return host.Config{}, nil, nil, err
		}
	}
	assetStoreOwned := true
	defer func() {
		if assetStoreOwned && assetStore != nil {
			_ = assetStore.Close()
		}
	}()
	sessions, err := newSessionAdapter(opts.ResolveSessionMeta, opts.PermissionPolicy)
	if err != nil {
		return host.Config{}, nil, nil, err
	}
	sessions.resolver.loadConfig = opts.loadConfig
	sessions.resolver.storageOwner = opts.storageOwner
	var ioModule *host.IOModule
	if withAssets {
		ioModule, err = newIOModule(opts.AgentHomeDir, sessions.resolver.cache, opts.ResolveWorkspacePath)
	} else {
		ioModule, err = newDevelopmentIO(root, sessions.resolver.cache)
	}
	if err != nil {
		return host.Config{}, nil, nil, err
	}
	connectivityBroker := connectivity.NewMemoryBroker()
	networkExecutor := connectivity.NewExecutor(connectivity.ExecutorOptions{
		HostHTTPTransport: func(_ connectivity.Destination, config *tls.Config) (connectivity.HTTPTransport, error) {
			return hostnetwork.NewTransport(config), nil
		},
	})
	var supervisor *processruntime.Supervisor
	if withAssets {
		supervisor, err = newProcessSupervisor(sessions, opts.ResolveProcessSecret)
	} else {
		// Admit the package and its UI without giving a draft ambient processes or credentials.
		supervisor, err = processruntime.NewSupervisor(processruntime.Options{Permission: func(context.Context, processruntime.Owner) error { return processruntime.ErrPermissionDenied }})
	}
	if err != nil {
		return host.Config{}, nil, nil, err
	}
	runtimeModule, err := newOfficialRuntimeModule(ctx, runtimeModuleDependencies{
		Path:          opts.RuntimePath,
		ExecutionRoot: filepath.Join(root, "runtime-exec"),
	})
	if err != nil {
		return host.Config{}, nil, nil, err
	}

	defer func() {
		if !transferred && runtimeModule != nil {
			// Close only caller-owned state; the released module refuses to close
			// a capability already transferred to a Host.
			_, _ = runtimeModule.Close(context.Background())
		}
	}()

	var capabilities *host.CapabilityModule
	registry := capability.NewRegistry()
	// Isolated author previews do not borrow the installed host's work authority.
	if withAssets && opts.Automation != nil {
		contract, e := agentwork.Contract()
		if e != nil {
			return host.Config{}, nil, nil, e
		}
		adapter := &agentWorkAdapter{store: opts.Automation, sessions: sessions.resolver.cache, directory: opts.AgentHomeDir}
		if e = registry.Register(capability.Registration{Contract: contract, TargetProjector: adapter, Adapter: adapter}); e != nil {
			return host.Config{}, nil, nil, e
		}
		capabilities = &host.CapabilityModule{Registry: registry}
	}
	if opts.flowerAdapter != nil {
		contracts, e := authorreference.FlowerContracts()
		if e != nil {
			return host.Config{}, nil, nil, e
		}
		view, e := pluginflowerui.ViewBundle()
		if e != nil {
			return host.Config{}, nil, nil, e
		}
		for _, contract := range contracts {
			if e = registry.Register(capability.Registration{Contract: contract, TargetProjector: opts.flowerAdapter, Adapter: opts.flowerAdapter, View: view}); e != nil {
				return host.Config{}, nil, nil, e
			}
		}
		capabilities = &host.CapabilityModule{Registry: registry}
	}
	hostConfig := host.Config{
		Capability: capabilities,
		StateRoot:  root,
		Core: host.CoreAdapters{
			Policy:        sessions,
			Authorization: sessions,
			Audit:         observability,
			SecurityAudit: observabilityStore,
			Diagnostics:   observability,
		},
		Runtime: runtimeModule,
		IO:      ioModule,
		Web:     &host.WebModule{Origins: surfaceOriginAdapter{cloud: opts.cloudIngress}},
		Connectivity: &host.ConnectivityModule{
			Broker:          connectivityBroker,
			NetworkExecutor: networkExecutor,
			PrivateNetwork:  newNetworkPolicyAdapter(sessions.resolver.cache),
		},
		Secrets:    &host.SecretsModule{Store: secretStore},
		Process:    &host.ProcessModule{Supervisor: supervisor},
		Background: &host.BackgroundModule{RunnerFactory: host.NewBackgroundWorkerRunner, Policy: newBackgroundPolicyAdapter(opts.PermissionPolicy)},
		ExternalPackage: &host.ExternalPackageModule{
			SourceID:  "redeven.external-package",
			Transport: downloadTransport,
			GitHub:    externalsource.GitHubRESTReleaseClientOptions{UserAgent: "Redeven"},
		},
	}
	if assetStore != nil {
		hostConfig.Core.Assets = assetStore
	}
	if !withAssets {
		hostConfig.StateRoot = ""
		hostConfig.Background = nil
	}
	closers = append(closers, func() error {
		var failure error
		if assetStore != nil {
			failure = errors.Join(failure, assetStore.Close())
		}
		if runtimeModule != nil {
			_, e := runtimeModule.Close(context.Background())
			failure = errors.Join(failure, e)
		}
		return failure
	})
	assetStoreOwned = false
	transferred = true
	return hostConfig, sessions, func() error { return closeAll(closers) }, nil
}
