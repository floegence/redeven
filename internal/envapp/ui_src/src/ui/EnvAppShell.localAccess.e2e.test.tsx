vi.mock('./pages/FileBrowserPageLoading', () => ({ FileBrowserPageLoading: () => <div>Files loading</div> }));
vi.mock('./pages/ContainersPresentation', () => ({ ContainersPageSkeleton: () => <div>Containers skeleton</div> }));
vi.mock('./pages/WebServicesPresentation', () => ({ WebServicesPageSkeleton: () => <div>WebServices skeleton</div> }));
vi.mock('./pages/HostApplicationsPresentation', () => ({ HostApplicationsPageSkeleton: () => <div>HostApplications skeleton</div> }));
// @vitest-environment jsdom

import { For, Show, Suspense, createContext, createEffect, createSignal, onCleanup, onMount, useContext, type JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginPlatformRequestError, type PluginExecutionEventList, type PluginInspectedInstallOperation, type PluginRecoverySnapshot } from '@floegence/redevplugin-ui';
import { EXAMPLE_PLUGIN_PACKAGE, exampleInspection } from './plugins/examplePluginPackage.test-fixture';
import type { PluginInventoryProjection } from './plugins/pluginTypes';
import { pluginInstalledSettingsResource } from './plugins/pluginSettingsTarget';
let registerFlowerPageReader: typeof import('./flower/FlowerContextSource').registerFlowerPageReader;
let settingsPageContext: typeof import('./pages/settings/EnvSettingsPageContext').EnvSettingsPageCtx;

const getLocalRuntimeMock = vi.fn();
const getLocalAccessStatusMock = vi.fn();
const unlockLocalAccessMock = vi.fn();
const getEnvAppAccessStatusMock = vi.fn();
const unlockEnvAppAccessMock = vi.fn();
const fetchLocalApiJSONMock = vi.fn();
const getEnvironmentMock = vi.fn();
const cacheProbe = { enabled: false };
const cacheScopeMock = vi.fn(async () => ({ scope_id: 'a'.repeat(64) }));
const mintLocalDirectConnectArtifactMock = vi.fn();
const waitForLocalPluginSessionReadyMock = vi.fn();
const mintEnvEntryTicketForAppMock = vi.fn();
const connectArtifactEntryMock = vi.fn();
const localArtifactSource = Object.freeze({ acquire: mintLocalDirectConnectArtifactMock });
const remoteArtifactSource = Object.freeze({ acquire: connectArtifactEntryMock });
let localDirectArtifactSourceOptions: any;
const createLocalDirectArtifactSourceMock = vi.fn(async (options?: any): Promise<typeof localArtifactSource> => {
  localDirectArtifactSourceOptions = options;
  const pluginCredential = await import('./services/pluginSessionCredential');
  const binding = pluginCredential.replacePendingPluginSessionCredential('ch_local', 'test-plugin-session');
  if (binding) options?.afterCredentialStaged?.(binding);
  return localArtifactSource;
});
const createEnvProxyArtifactSourceMock = vi.fn((_options: Record<string, unknown>) => remoteArtifactSource);
const getEnvPublicIDFromSessionMock = vi.fn(() => '');
const refreshLocalRuntimeMock = vi.fn();
const reloadCurrentPageMock = vi.fn();
const desktopAppReadyMock = vi.fn();
const notificationErrorMock = vi.fn();
const bootAppReadyMock = vi.fn();
vi.mock('./services/envAppBootReady', () => ({ notifyEnvAppBootReady: bootAppReadyMock }));
const registerServiceWorkerAndEnsureControlMock = vi.fn(async () => undefined);
const registerProxyControllerWindowMock = vi.fn(() => ({ dispose: vi.fn() }));
const commandState = vi.hoisted(() => ({
  open: vi.fn(),
  commands: [] as Array<Record<string, unknown>>,
}));
const notesOverlayState = vi.hoisted(() => ({
  lastProps: null as null | {
    open: boolean;
    onClose: () => void;
    viewportHosts?: readonly HTMLElement[];
    toggleKeybind?: string;
  },
}));
const settingsPresenceState = vi.hoisted(() => ({ holdExit: false, finishExit: undefined as (() => void) | undefined }));
const settingsPageState = vi.hoisted(() => ({
  focusSeq: 0,
  focusSection: null as string | null,
}));
const registeredComponentsState = vi.hoisted(() => ({
  components: [] as Array<{ id: string; component: () => JSX.Element }>,
  baseComponents: [] as Array<{ id: string; component: () => JSX.Element }>,
  dynamicComponents: [] as Array<{ id: string; component: () => JSX.Element }>,
}));
const activityItemsState = vi.hoisted(() => ({
  items: [] as any[],
}));
const innerProviderState = vi.hoisted(() => ({
  refreshEnabled: false,
  useActualCatalog: false,
  catalog: null as import('./services/terminalSessionCatalog').TerminalSessionCatalogValue | null,
  accessReady: (() => false) as () => boolean,
  refreshOwner: (() => undefined) as () => void,
}));
const activitySurfaceLifecycleState = vi.hoisted(() => ({
  fileMounts: 0,
  fileCleanups: 0,
  flowerMounts: 0,
  flowerCleanups: 0,
}));
const pluginLifecycleMocks = vi.hoisted(() => {
  const listInstalledPlugins = vi.fn(async () => []);
  const loadInventoryProjection = vi.fn();
  const loadCachedMarketCatalog = vi.fn(async () => ({ generation: 13, changed: true, stale: false }));
  const refreshMarketCatalog = vi.fn(async () => ({ generation: 14, changed: true, stale: false }));
  const marketEventListeners = new Set<(event: any) => void>();
  const connectPluginMarketEventStream = vi.fn(({ signal, onEvent }: { signal: AbortSignal; onEvent: (event: any) => void }) => new Promise<void>((resolve) => {
    marketEventListeners.add(onEvent);
    const close = () => {
      marketEventListeners.delete(onEvent);
      resolve();
    };
    if (signal.aborted) close();
    else signal.addEventListener('abort', close, { once: true });
  }));
  const recoverEnabled = vi.fn(async (): Promise<PluginRecoverySnapshot> => ({ revision: 1, complete: true, results: [] }));
  const retryRecovery = vi.fn(async (pluginInstanceID: string): Promise<PluginRecoverySnapshot['results'][number]> => ({
    ...exampleRecoveryIdentity(), plugin_instance_id: pluginInstanceID, status: 'ready',
  }));
  const execute = vi.fn(async (_command: any) => ({}));
  const listInspectedInstalls = vi.fn(async (): Promise<PluginInspectedInstallOperation[]> => []);
  const getInspectedInstall = vi.fn(async () => ({}));
  const listInstallExecutionEvents = vi.fn(async (): Promise<PluginExecutionEventList> => ({ execution_id: '', events: [], cursor: 0 }));
  const inspectExternalPackage = vi.fn(async (_request: any) => ({}));
  const installExternalPackage = vi.fn(async (_inspection: any, _options: any) => ({}));
  const dispose = vi.fn();
  return {
    listInstalledPlugins,
    loadInventoryProjection,
    loadCachedMarketCatalog,
    refreshMarketCatalog,
    connectPluginMarketEventStream,
    emitMarketEvent: (event: any) => {
      for (const listener of marketEventListeners) listener(event);
    },
    recoverEnabled,
    retryRecovery,
    execute,
    listInspectedInstalls,
    getInspectedInstall,
    listInstallExecutionEvents,
    inspectExternalPackage,
    installExternalPackage,
    createPluginLifecycleAPI: vi.fn(() => ({
      listInstalledPlugins,
      loadInventoryProjection,
      loadCachedMarketCatalog,
      refreshMarketCatalog,
      recoverEnabled,
      retryRecovery,
      execute,
      listInspectedInstalls,
      getInspectedInstall,
      listInstallExecutionEvents,
      inspectExternalPackage,
      installExternalPackage,
      dispose,
    })),
    dispose,
  };
});
const pluginSurfaceFrameState = vi.hoisted(() => ({
  lastProps: null as any,
  propsByInstanceID: new Map<string, any>(),
  closeOverrides: new Map<string, () => Promise<void>>(),
}));
const activityPluginPageState = vi.hoisted(() => ({
  closeCalls: 0,
  failClose: false,
  interact: undefined as (() => void) | undefined,
}));
const pluginLayoutMocks = vi.hoisted(() => ({
  getWorkbenchLayoutSnapshot: vi.fn(async () => ({ widget_states: [] })),
  removeWorkbenchPluginWidgets: vi.fn(async () => ({ widget_states: [] })),
}));
vi.mock('./services/workbenchLayoutApi', () => pluginLayoutMocks);
const workbenchPluginSurfaceState = vi.hoisted(() => ({
  host: null as any,
  readSurface: false,
  open: vi.fn(async () => undefined),
  close: vi.fn(async () => undefined),
  releasePlugin: vi.fn(async () => undefined),
  releaseAll: vi.fn(async () => undefined),
  focus: vi.fn(),
}));
const pluginPanelState = vi.hoisted(() => ({
  lastProps: null as any,
  renderActual: false,
  mounts: 0,
  activeInstances: 0,
  maxActiveInstances: 0,
}));
const pluginCenterViewState = vi.hoisted(() => ({
  lastProps: null as any,
  renderActual: false,
}));
const uiFirstSelectionState = vi.hoisted(() => ({
  useActual: false,
}));
const pluginPlatformMocks = vi.hoisted(() => {
  const client = {};
  const close = vi.fn(async () => undefined);
  const coordinator = {
    open: vi.fn(),
    setVisible: vi.fn(),
    fail: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
    invalidatePlugin: vi.fn(async () => undefined),
    invalidateAll: vi.fn(async () => undefined),
    closePlugin: vi.fn(async () => undefined),
    closeAll: vi.fn(async () => undefined),
    dispose: vi.fn(async () => undefined),
  };
  const state = {
    onMutationOutcomeUnknown: undefined as undefined | (() => void),
  };
  return {
    client,
    close,
    coordinator,
    state,
    createRedevenPluginPlatform: vi.fn((options?: { onMutationOutcomeUnknown?: () => void }) => {
      state.onMutationOutcomeUnknown = options?.onMutationOutcomeUnknown;
      return { client, close };
    }),
    createPluginSurfacePlacementCoordinator: vi.fn(() => coordinator),
  };
});
const examplePluginCatalog = {
  pluginID: EXAMPLE_PLUGIN_PACKAGE.plugin_id,
  publisherID: EXAMPLE_PLUGIN_PACKAGE.publisher_id,
  sourceKind: 'official',
  pluginInstanceID: 'plugin_example_metrics',
  displayName: 'Metrics',
  description: 'Review neutral runtime metrics through the general plugin platform.',
  publisher: 'Redeven',
  latestVersion: '2.0.0',
  stableVersion: '2.0.0',
  rolloutState: 'stable',
  iconFallback: 'generic',
  category: 'infrastructure',
  searchKeywords: ['metrics', 'monitoring'],
  installPreview: {
    release: EXAMPLE_PLUGIN_PACKAGE,
    security_summary: exampleInspection().security_summary,
    release_identity_digest: 'sha256:' + 'a'.repeat(64),
    manifest_sha256: EXAMPLE_PLUGIN_PACKAGE.manifest_sha256,
    contract_set_sha256: 'sha256:' + 'b'.repeat(64),
    summary_sha256: 'sha256:' + 'c'.repeat(64),
  },
  distribution: {
    release: EXAMPLE_PLUGIN_PACKAGE,
    installSource: {
      sourceKind: 'package_url',
      url: 'https://plugins.example.test/metrics.redevplugin',
    },
  },
} as const;

function exampleRecoveryIdentity(packageRevision = 'initial') {
  return {
    plugin_instance_id: examplePluginCatalog.pluginInstanceID,
    active_fingerprint: 'sha256:active-' + packageRevision,
    installed_at: '2026-11-01T10:00:00Z',
    management_revision: 11,
  };
}

function examplePluginProjection(
  state: 'not_installed' | 'disabled' | 'enabled' | 'update_available' = 'not_installed',
  packageRevision = 'initial',
): PluginInventoryProjection {
  const installed = state !== 'not_installed';
  return {
    items: [{
      inventoryKey: installed ? `instance:${examplePluginCatalog.pluginInstanceID}` : 'catalog:metrics',
      pluginID: examplePluginCatalog.pluginID,
      ...(installed ? {
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        version: state === 'update_available' ? '1.9.0' : examplePluginCatalog.stableVersion,
        managementRevision: 11,
        recoveryIdentity: {
          ...exampleRecoveryIdentity(packageRevision),
          enable_state: state === 'disabled' ? 'disabled_by_user' : 'enabled',
        },
        installedPackage: {
          packageHash: `sha256:package-${packageRevision}`,
          manifestHash: `sha256:manifest-${packageRevision}`,
          entriesHash: `sha256:entries-${packageRevision}`,
        },
      } : {}),
      displayName: examplePluginCatalog.displayName,
      description: examplePluginCatalog.description,
      iconFallback: examplePluginCatalog.iconFallback,
      category: examplePluginCatalog.category,
      searchKeywords: examplePluginCatalog.searchKeywords,
      publisher: examplePluginCatalog.publisher,
      lifecycleState: state,
      sourceKind: 'official',
      pinned: false,
      ...(state === 'disabled' ? { attentionReason: 'disabled' as const } : {}),
      ...(state === 'update_available' ? { attentionReason: 'update_required' as const } : {}),
      ...(state === 'enabled' || state === 'update_available' ? {
        defaultLaunchTarget: {
          pluginID: examplePluginCatalog.pluginID,
          pluginInstanceID: examplePluginCatalog.pluginInstanceID,
          surfaceID: 'metrics.dashboard',
          displayName: examplePluginCatalog.displayName,
          expectedManagementRevision: 11,
        },
      } : {}),
      officialCatalog: examplePluginCatalog,
    }],
  };
}

function activityPluginProjection(count: number): PluginInventoryProjection {
  return {
    items: Array.from({ length: count }, (_, index) => {
      const ordinal = index + 1;
      const pluginID = `com.example.activity-${ordinal}`;
      const pluginInstanceID = `plugini_activity_${ordinal}`;
      const surfaceID = `surface-${ordinal}`;
      return {
        inventoryKey: `instance:${pluginInstanceID}`,
        pluginID,
        pluginInstanceID,
        displayName: `Activity plugin ${ordinal}`,
        description: `Activity plugin ${ordinal}`,
        iconFallback: 'generic' as const,
        category: 'other' as const,
        searchKeywords: [],
        publisher: 'Example',
        version: '1.0.0',
        managementRevision: 1,
        lifecycleState: 'enabled' as const,
        sourceKind: 'community' as const,
        pinned: false,
        defaultLaunchTarget: {
          pluginID,
          pluginInstanceID,
          surfaceID,
          displayName: `Activity plugin ${ordinal}`,
          expectedManagementRevision: 1,
        },
      };
    }),
  };
}

type ProtocolSnapshotMock = Readonly<{
  state: 'idle' | 'connecting' | 'connected' | 'waiting' | 'failed' | 'closed';
  attempt: number;
  nextRetryAtUnixMilliseconds?: number;
  currentSession?: unknown;
  failure?: Readonly<{ phase: 'artifact' | 'connect' | 'session'; code: string }>;
  retryDisposition?: Readonly<
    { kind: 'retryable' | 'terminal' }
    | { kind: 'retry_after'; notBeforeUnixMilliseconds: number }
  >;
}>;

let protocolSnapshot: ProtocolSnapshotMock = Object.freeze({ state: 'idle', attempt: 0 });
let protocolError: unknown = null;
let protocolConnectionConfig: Record<string, any> | null = null;
let protocolSessionOrdinal = 0;
const [protocolStateRevision, setProtocolStateRevision] = createSignal(0);
const publishProtocolSnapshot = (snapshot: ProtocolSnapshotMock, error: unknown = null) => {
  protocolSnapshot = Object.freeze(snapshot);
  protocolError = error;
  setProtocolStateRevision((revision) => revision + 1);
};
const publishProtocolWaiting = (error: unknown, retryAtUnixMs?: number) => {
  publishProtocolSnapshot({
    state: 'waiting',
    nextRetryAtUnixMilliseconds: retryAtUnixMs ?? Date.now() + 5000,
    attempt: Math.max(1, protocolSnapshot.attempt),
    failure: { phase: 'artifact', code: 'agent_offline' },
    retryDisposition: retryAtUnixMs === undefined
      ? { kind: 'retryable' }
      : { kind: 'retry_after', notBeforeUnixMilliseconds: retryAtUnixMs },
  }, error);
};
const publishProtocolConnected = (sessionID?: string, attempt = protocolSnapshot.attempt + 1) => {
  publishProtocolSnapshot({ state: 'connecting', attempt });
  protocolSessionOrdinal += 1;
  publishProtocolSnapshot({
    state: 'connected',
    attempt,
    currentSession: { id: sessionID ?? `client-${protocolSessionOrdinal}` },
  });
};
const publishLocalAccessExpired = () => {
  publishProtocolSnapshot({
    state: 'failed',
    attempt: Math.max(1, protocolSnapshot.attempt),
    failure: { phase: 'artifact', code: 'access_password_required' },
    retryDisposition: { kind: 'terminal' },
  }, new Error('artifact:access_password_required'));
};
const connectMock = vi.fn(async (config: Record<string, any>) => {
  if (protocolConnectionConfig !== null && (
    protocolConnectionConfig.source !== config.source
    || protocolConnectionConfig.controller !== config.controller
    || protocolConnectionConfig.lifecycle !== config.lifecycle
  )) {
    throw new Error('Connection source or options changed; replace the connection explicitly');
  }
  protocolConnectionConfig = config;
  publishProtocolConnected();
});
const replaceConnectionMock = vi.fn(async (config: Record<string, any>) => {
  protocolConnectionConfig?.lifecycle?.dispose?.();
  protocolConnectionConfig = config;
  publishProtocolConnected();
});
const retryNowMock = vi.fn(() => {
  if (protocolSnapshot.state !== 'waiting') return false;
  publishProtocolConnected();
  return true;
});
const disconnectMock = vi.fn(() => {
  protocolConnectionConfig?.lifecycle?.dispose?.();
  protocolConnectionConfig = null;
  publishProtocolSnapshot({ state: 'idle', attempt: 0 });
});
const accessStatusMock = vi.fn(async () => ({ passwordRequired: true, unlocked: resumeCalls.length > 0 }));
const terminalListSessionsMock = vi.fn(async () => ({ sessions: [] }));
const terminalListGroupsMock = vi.fn(async () => ({ revision: 1, groups: [] }));
const terminalListViewsMock = vi.fn(async () => ({ revision: 1, views: [] }));
const accessResumeMock = vi.fn(async ({ token }: { token: string }) => {
  resumeCalls.push(token);
});

let resumeCalls: string[] = [];
let layoutIsMobile = false;
let sidebarActiveTabValue = 'terminal';
let sidebarVisibilityMotionValue: 'animated' | 'instant' = 'animated';
let setSidebarActiveTabSignal: ((value: string) => void) | null = null;
const setSidebarActiveTabMock = vi.fn((tab: string, opts?: {
  openSidebar?: boolean;
  visibilityMotion?: 'animated' | 'instant';
}) => {
  sidebarActiveTabValue = tab;
  setSidebarActiveTabSignal?.(tab);
  sidebarVisibilityMotionValue = opts?.visibilityMotion ?? 'animated';
});
const setSidebarCollapsedMock = vi.fn();
const EnvContextMock = createContext({} as any);

function MockDisplayModeSurface(props: Readonly<{ testId: string; children?: JSX.Element }>) {
  return (
    <div>
      <div data-testid={props.testId} />
      {props.children}
    </div>
  );
}

vi.mock('@floegence/floe-webapp-core', async () => {
  const actual = await vi.importActual<typeof import('@floegence/floe-webapp-core')>('@floegence/floe-webapp-core');
  return {
  LocaleProvider: actual.LocaleProvider,
  createRetainedContent: actual.createRetainedContent,
  secureRandomUUID: actual.secureRandomUUID,
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
  useResizeObserver: () => () => ({ width: 1024, height: 768 }),
  getShellThemePresetsForMode: () => [],
  resolveThemeTokenOverrides: () => ({}),
  createUIFirstSelection: (options: any) => {
    if (uiFirstSelectionState.useActual) return actual.createUIFirstSelection(options);
    const [visual, setVisual] = createSignal(options.committed());
    const [pending, setPending] = createSignal(false);
    let requestID = 0;
    createEffect(() => {
      const committed = options.committed();
      if (!pending()) setVisual(committed);
    });
    return {
      visual,
      committed: options.committed,
      pending,
      preview: setVisual,
      resetPreview: () => setVisual(options.committed()),
      request: (value: unknown, metadata?: unknown) => {
        const currentRequest = ++requestID;
        setVisual(value);
        setPending(true);
        setTimeout(() => {
          if (currentRequest !== requestID) return;
          options.commit(value, metadata);
          setTimeout(() => {
            if (currentRequest !== requestID) return;
            setPending(false);
            setVisual(options.committed());
          }, 0);
        }, 0);
      },
      commitNow: (value: unknown, metadata?: unknown) => options.commit(value, metadata),
      cancel: () => {
        requestID += 1;
        setPending(false);
        setVisual(options.committed());
      },
    };
  },
  deferAfterPaint: (fn: () => void) => setTimeout(fn, 0),
  useCommand: () => ({
    open: commandState.open,
    getKeybindDisplay: (keybind: string) => (keybind === 'mod+.' ? '⌘.' : keybind),
    registerAll: (commands: Array<Record<string, unknown>>) => {
      commandState.commands = commands;
      return () => {
        if (commandState.commands === commands) {
          commandState.commands = [];
        }
      };
    },
  }),
  useLayout: () => {
    const [activeTab, setActiveTab] = createSignal(sidebarActiveTabValue);
    setSidebarActiveTabSignal = setActiveTab;
    return {
      isMobile: () => layoutIsMobile,
      sidebarActiveTab: activeTab,
      sidebarVisibilityMotion: () => sidebarVisibilityMotionValue,
      setSidebarActiveTab: setSidebarActiveTabMock,
      setSidebarCollapsed: setSidebarCollapsedMock,
    };
  },
  useNotification: () => ({ error: notificationErrorMock, success: vi.fn(), info: vi.fn() }),
  useTheme: () => ({
    theme: () => 'system',
    resolvedTheme: () => 'dark',
    setTheme: vi.fn(),
    toggleTheme: vi.fn(),
    themePresets: () => [],
    themePreset: () => undefined,
    setThemePreset: vi.fn(),
    shellPresets: () => [],
    shellPreset: () => undefined,
    shellPresetForMode: () => undefined,
    setShellPreset: vi.fn(),
    selectShellTheme: vi.fn(),
  }),
  };
});

vi.mock('@floegence/floe-webapp-core/app', () => ({
  createDocumentAssetRecovery: () => ({ check: async () => 'current', reason: () => null }),
  ActivityAppsMain: (props: any) => {
    const activeId = () => (typeof props.activeId === 'function' ? props.activeId() : props.activeId);
    const [mountedComponents, setMountedComponents] = createSignal<Array<{ id: string; component: () => JSX.Element }>>([]);

    createEffect(() => {
      const nextActiveId = activeId();
      const match = registeredComponentsState.components.find((component) => component.id === nextActiveId);
      if (!match) return;
      setMountedComponents((current) => (
        current.some((component) => component.id === match.id)
          ? current
          : [...current, match]
      ));
    });

    return (
      <div data-testid="activity-main" data-active-id={activeId()}>
        <For each={mountedComponents()}>
          {(match) => {
            const Component = match.component;
            return (
              <div
                data-testid={`activity-view-${match.id}`}
                style={{ display: activeId() === match.id ? 'block' : 'none' }}
              >
                <Suspense fallback={props.renderFallback?.(match.id) ?? null}>
                  <Component />
                </Suspense>
              </div>
            );
          }}
        </For>
      </div>
    );
  },
  FloeRegistryRuntime: (props: any) => {
    // The real registry publishes components synchronously to its consumers.
    // Keep the mock's registry snapshot available before ActivityAppsMain can
    // observe a navigation event in the same render turn.
    registeredComponentsState.baseComponents = Array.isArray(props.components) ? props.components : [];
    registeredComponentsState.components = [
      ...registeredComponentsState.baseComponents,
      ...registeredComponentsState.dynamicComponents,
    ];
    return <>{props.children}</>;
  },
  FloeRegistryContributions: (props: any) => {
    createEffect(() => {
      registeredComponentsState.dynamicComponents = Array.isArray(props.components) ? props.components : [];
      registeredComponentsState.components = [
        ...registeredComponentsState.baseComponents,
        ...registeredComponentsState.dynamicComponents,
      ];
    });
    onCleanup(() => {
      registeredComponentsState.dynamicComponents = [];
      registeredComponentsState.components = [...registeredComponentsState.baseComponents];
    });
    return null;
  },
}));

vi.mock('./services/terminalSessionCatalog', async () => {
  const actual = await vi.importActual<typeof import('./services/terminalSessionCatalog')>('./services/terminalSessionCatalog');
  const Probe = () => {
    innerProviderState.catalog = actual.useTerminalSessionCatalog();
    return null;
  };
  return {
    TerminalSessionCatalogProvider: (props: any) => {
      innerProviderState.accessReady = () => props.accessReady;
      if (innerProviderState.useActualCatalog) {
        return <actual.TerminalSessionCatalogProvider accessReady={props.accessReady}><Probe />{props.children}</actual.TerminalSessionCatalogProvider>;
      }
      const [ownerGeneration, setOwnerGeneration] = createSignal({ id: 0 });
      innerProviderState.refreshOwner = () => {
        setOwnerGeneration((current) => ({ id: current.id + 1 }));
      };
      return innerProviderState.refreshEnabled ? (
        <For each={[ownerGeneration()]}>
          {() => <>{props.children}</>}
        </For>
      ) : <>{props.children}</>;
    },
  };
});

vi.mock('@floegence/floe-webapp-core/layout', () => ({
  AppViewport: (props: any) => <div>{props.children}</div>,
  BottomBarCompanion: (props: any) => {
    createEffect(() => props.onPhaseChange?.(props.open ? 'expanded' : 'collapsed'));
    return (
      <Show when={props.retained}>
        <div
          id={props.id}
          data-companion-phase={props.open ? 'expanded' : 'collapsed'}
          data-companion-visibility={props.visible ? 'visible' : 'hidden'}
          aria-hidden={props.visible ? undefined : 'true'}
          inert={!props.visible}
        >
          <div ref={(element) => props.contentHostRef?.(element)} />
        </div>
      </Show>
    );
  },
  BottomBarItem: (props: any) => <button type="button" class={props.class} onClick={props.onClick}>{props.children}</button>,
  DisplayModePageShell: (props: any) => (
    <div data-testid="display-mode-page-shell" data-title={props.title ?? ''}>
      {props.logo}
      {props.title ? <div>{props.title}</div> : null}
      {props.actions}
      {props.children}
    </div>
  ),
  DisplayModeSwitcher: (props: any) => (
    <div data-testid="display-mode-switcher">
      {['activity', 'workbench'].map((mode) => (
        <button
          type="button"
          aria-selected={props.mode === mode}
          onClick={() => props.onChange?.(mode)}
        >
          {mode === 'activity' ? 'Activity' : 'Workbench'}
        </button>
      ))}
    </div>
  ),
  KeepAliveStack: (props: any) => {
    const [mountedIDs, setMountedIDs] = createSignal<string[]>([props.activeId]);
    createEffect(() => {
      const activeID = props.activeId;
      setMountedIDs((current) => current.includes(activeID) ? current : [...current, activeID]);
    });
    return (
      <div class={props.class} data-testid="display-mode-keep-alive" data-active-id={props.activeId}>
        <For each={props.views.filter((view: any) => mountedIDs().includes(view.id))}>
          {(view: any) => (
            <div data-testid={`display-mode-view-${view.id}`} style={{ display: view.id === props.activeId ? 'block' : 'none' }}>
              {view.render()}
            </div>
          )}
        </For>
      </div>
    );
  },
  Panel: (props: any) => <div>{props.children}</div>,
  PanelContent: (props: any) => <div>{props.children}</div>,
  sanitizeDisplayMode: (value: unknown, fallback = 'activity') => (
    value === 'activity' || value === 'workbench' ? value : fallback
  ),
  Shell: (props: any) => {
    const env = useContext(EnvContextMock as any) as {
      activeSurface?: () => string;
      flowerScopeKey?: () => string;
      flowerDraftCoordinator?: import('../../../../flower_ui/src').FlowerComposerDraftCoordinator;
      openSettings?: (section?: string, options?: { origin?: { kind: 'flower'; returnSurfaceId: 'ai' } }) => void;
      returnFromSettingsOrigin?: () => void;
      settingsOrigin?: () => { kind?: string } | null;
      settingsFocusSeq?: () => number;
      settingsFocusSection?: () => string | null;
    } | undefined;
    createEffect(() => {
      settingsPageState.focusSeq = env?.settingsFocusSeq?.() ?? 0;
      settingsPageState.focusSection = env?.settingsFocusSection?.() ?? null;
    });
    createEffect(() => {
      activityItemsState.items = Array.isArray(props.activityItems) ? props.activityItems : [];
    });
    createEffect(() => {
      props.mobileNavigationPanel?.onPresenceChange?.(Boolean(props.mobileNavigationPanel.open));
    });

    const activateItem = (item: any) => {
      if (item.onClick) {
        item.onClick();
        return;
      }
      const openSidebar = item.collapseBehavior === 'toggle';
      const visibilityMotion = props.resolveSidebarVisibilityMotion?.({
        currentActiveId: sidebarActiveTabValue,
        nextActiveId: item.id,
        openSidebar,
        source: 'activity-bar',
        isMobile: layoutIsMobile,
      });
      props.onActivitySelectionEvent?.({
        phase: 'requested',
        value: item.id,
        metadata: { source: 'activity-bar', opts: { openSidebar } },
        transactionId: 1,
        startedAt: 0,
        timestamp: 0,
        elapsedMs: 0,
      });
      setSidebarActiveTabMock(item.id, { openSidebar, visibilityMotion });
    };
    return (
      <div class={props.class} data-floe-shell="">
        {props.logo}
        {props.topBarActions}
        <div>
          <For each={Array.isArray(props.activityItems) ? props.activityItems : []}>
            {(item: any) => (
                <button
                  ref={(button) => item.buttonRef?.(button)}
                  type="button"
                  data-activity-id={item.id}
                  aria-expanded={typeof item.ariaExpanded === 'function' ? item.ariaExpanded() : item.ariaExpanded}
                  aria-controls={item.ariaControls}
                  aria-haspopup={item.onContextMenu ? 'menu' : item.ariaHasPopup}
                  onClick={() => activateItem(item)}
                  onContextMenu={(event) => {
                    if (!item.onContextMenu) return;
                    event.preventDefault();
                    item.onContextMenu({
                      trigger: event.currentTarget,
                      clientX: event.clientX,
                      clientY: event.clientY,
                      source: 'pointer',
                    });
                  }}
                >
                  {item.label}
                </button>
              )}
          </For>
        </div>
        <div>
          <For each={Array.isArray(props.activityBottomItems) ? props.activityBottomItems : []}>
            {(item: any) => (
                <button type="button" data-activity-id={item.id} onClick={() => activateItem(item)}>
                  {item.label}
                </button>
              )}
          </For>
        </div>
        {layoutIsMobile && props.mobileAccessory}
        <div
          data-testid="mock-env-context-state"
          data-active-surface={env?.activeSurface?.() ?? ''}
          data-flower-scope={env?.flowerScopeKey?.() ?? ''}
          data-settings-origin={env?.settingsOrigin?.()?.kind ?? ''}
        >
          <button type="button" data-testid="seed-flower-draft" onClick={() => env?.flowerDraftCoordinator?.open('').mutate(value => ({ ...value, text: 'Retained draft' }))}>Seed draft</button>
          <button type="button" data-testid="read-flower-draft" onClick={event => { event.currentTarget.textContent = env?.flowerDraftCoordinator?.read('').value.text || 'Empty draft'; }}>Read draft</button>
          <button
            type="button"
            data-testid="mock-context-open-flower-settings"
            onClick={() => env?.openSettings?.('ai', { origin: { kind: 'flower', returnSurfaceId: 'ai' } })}
          >
            Open Flower Settings
          </button>
          <button
            type="button"
            data-testid="mock-context-return-from-settings"
            onClick={() => env?.returnFromSettingsOrigin?.()}
          >
            Return From Settings
          </button>
        </div>
        <Show when={props.sidebarMode !== 'hidden'}><div data-testid="shell-sidebar" data-floe-shell-slot="sidebar" class={props.slotClassNames?.sidebar}>
          {props.sidebarContent?.(env?.activeSurface?.() ?? sidebarActiveTabValue)}
        </div></Show>
        <div data-floe-shell-slot="content-area">
          <main data-floe-shell-slot="main">{props.children}</main>
        </div>
      </div>
    );
  },
  StatusIndicator: (props: any) => <div>{props.label ?? props.status}</div>,
  TopBarIconButton: (props: any) => (
    <button
      ref={props.ref}
      type="button"
      class={props.class}
      onClick={props.onClick}
      aria-label={props.label}
      aria-haspopup={props['aria-haspopup']}
      aria-expanded={props['aria-expanded']}
      aria-controls={props['aria-controls']}
      data-envapp-theme-trigger={props['data-envapp-theme-trigger']}
      data-tooltip={props.tooltip === false ? undefined : String(props.tooltip ?? props.label)}
    >
      {props.children}
    </button>
  ),
}));

vi.mock('@floegence/floe-webapp-core/ui', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core/ui')>(),
  focusMenuItem: (menu: HTMLElement | null, target: 'first' | 'last') => {
    const items = Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
    (target === 'last' ? items.at(-1) : items[0])?.focus();
  },
  handleMenuKeyboardNavigation: (event: KeyboardEvent, options: any) => {
    const menu = event.currentTarget as HTMLElement;
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      items[(currentIndex + delta + items.length) % items.length]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      (event.key === 'Home' ? items[0] : items.at(-1))?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (document.activeElement instanceof HTMLElement) options.onActivate?.(document.activeElement);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      options.onDismiss?.('escape');
    }
  },
  Button: (props: any) => (
    <button
      type={props.type ?? 'button'}
      class={props.class}
      disabled={props.disabled || props.loading}
      aria-label={props['aria-label']}
      data-testid={props['data-testid']}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  ),
  ConfirmDialog: (props: any) => (
    <Show when={props.open}>
      <section role="alertdialog" aria-label={props.title}>
        <h2>{props.title}</h2>
        {props.children}
        <button type="button" onClick={() => props.onOpenChange?.(false)}>Cancel</button>
        <button type="button" onClick={() => props.onConfirm?.()}>Confirm</button>
      </section>
    </Show>
  ),
  Dialog: (props: any) => { createEffect(() => {
    if (!props.open && settingsPresenceState.holdExit && (props.class?.includes('redeven-unified-settings-dialog'))) settingsPresenceState.finishExit = () => props.onPresenceChange?.(false);
    else props.onPresenceChange?.(Boolean(props.open));
  }); return (
    <Show when={props.open}>
      <section role="dialog" aria-label={props.title} class={props.class}>
        <h2>{props.title}</h2>
        {props.header}
        <Show when={props.description}><p>{props.description}</p></Show>
        {props.children}
        {props.footer}
      </section>
    </Show>
  ); },
  DialogPlacementProvider: (props: any) => <>{props.children}</>,
  SurfaceFloatingLayer: (props: any) => {
    let layer: HTMLDivElement | undefined;
    onMount(() => props.layerRef?.(layer));
    onCleanup(() => props.layerRef?.(null));
    return (
      <div
        ref={layer}
        role={props.role}
        aria-label={props['aria-label']}
        data-context-menu-kind={props['data-context-menu-kind']}
        onKeyDown={props.onKeyDown}
      >
        {props.children}
      </div>
    );
  },
  createFloatingPresence: (options: { open: () => boolean }) => ({
    mounted: () => Boolean(options.open()),
    exiting: () => false,
    state: () => (options.open() ? 'entered' : 'exited'),
  }),
  Dropdown: (props: any) => (
    <div>
      {props.trigger}
      {props.items?.map((item: any) => (
        item.separator
          ? <div data-dropdown-separator="" />
          : (
            <button
              type="button"
              data-dropdown-item-id={item.id}
              disabled={item.disabled}
              onClick={() => props.onSelect?.(item.id)}
            >
              {item.label}
            </button>
          )
      ))}
    </div>
  ),
  SegmentedControl: (props: any) => (
    <div data-testid="segmented-control">
      {props.options?.map((option: any) => (
        <button
          type="button"
          data-segment-value={option.value}
          disabled={option.disabled}
          onClick={() => props.onChange?.(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  ),
  Tooltip: (props: any) => <>{props.children}</>,
}));

vi.mock('./TopBarBrandButton', () => ({
  TopBarBrandButton: (props: any) => (
    <button
      type="button"
      class={props.class}
      onClick={props.onClick}
      aria-label={props.label}
      data-tooltip={props.tooltip === false ? undefined : String(props.tooltip ?? props.label)}
    >
      {props.children}
    </button>
  ),
}));

vi.mock('./notes/NotesOverlay', () => ({
  NotesOverlay: (props: any) => {
    notesOverlayState.lastProps = props;
    return <div data-testid="notes-overlay" data-open={String(props.open)} />;
  },
}));

vi.mock('./plugins/PluginSurfaceFrame', () => ({
  PluginSurfaceFrame: (props: any) => {
    pluginSurfaceFrameState.lastProps = props;
    return (
      <section
        data-plugin-surface-host
        data-plugin-id={props.target?.pluginID ?? ''}
        data-plugin-instance-id={props.target?.pluginInstanceID ?? ''}
        data-surface-id={props.target?.surfaceID ?? ''}
        data-placement="activity"
        data-management-revision={String(props.target?.expectedManagementRevision ?? '')}
        data-visible={String(Boolean(props.visible))}
      >
        <button type="button" aria-label="Close Plugin Surface" onClick={() => props.onClose?.()}>Close</button>
        <iframe data-plugin-surface-iframe />
      </section>
    );
  },
}));
vi.mock('./plugins/ActivityPluginSurfacePage', () => ({
  ActivityPluginSurfacePage: (props: any) => {
    registerFlowerPageReader(() => ({ plugin_id: props.target()?.pluginID, instance_id: props.target()?.pluginInstanceID, surface_id: props.target()?.surfaceID }));
    activityPluginPageState.interact = () => props.onInteraction?.({ kind: 'activation' });
    const requestClose = async () => {
      activityPluginPageState.closeCalls += 1;
      return !activityPluginPageState.failClose;
    };
    onMount(() => props.registerClose?.(requestClose));
    onCleanup(() => props.registerClose?.(null));
    return (
      <Show when={props.target?.()}>
        {(target) => (
          <section
            data-plugin-surface-host
            data-activity-plugin-surface-page
            data-plugin-id={target().pluginID}
            data-plugin-instance-id={target().pluginInstanceID}
            data-surface-id={target().surfaceID}
            data-placement="activity-full-page"
            data-management-revision={String(target().expectedManagementRevision)}
          >
            <iframe data-plugin-surface-iframe />
          </section>
        )}
      </Show>
    );
  },
}));
vi.mock('./plugins/ActivityPluginSurfaceWindow', () => ({
  ActivityPluginSurfaceWindow: (props: any) => {
    pluginSurfaceFrameState.lastProps = props;
    pluginSurfaceFrameState.propsByInstanceID.set(props.instanceID, props);
    const requestClose = async () => {
      const override = pluginSurfaceFrameState.closeOverrides.get(props.instanceID);
      if (override) return override();
      props.onClosed?.(props.instanceID);
    };
    props.registerRequestClose?.(props.instanceID, requestClose);
    onCleanup(() => {
      pluginSurfaceFrameState.propsByInstanceID.delete(props.instanceID);
      props.registerRequestClose?.(props.instanceID, null);
    });
    return (
      <section
        data-plugin-surface-host
        data-plugin-id={props.target?.pluginID ?? ''}
        data-plugin-instance-id={props.target?.pluginInstanceID ?? ''}
        data-surface-id={props.target?.surfaceID ?? ''}
        data-placement="activity"
        data-management-revision={String(props.target?.expectedManagementRevision ?? '')}
        data-visible={String(Boolean(props.visible))}
        data-z-index={String(props.zIndex)}
      >
        <button
          type="button"
          aria-label="Close Plugin Surface"
          onClick={() => void (props.serializeClose?.(requestClose) ?? requestClose())}
        >Close</button>
        <iframe data-plugin-surface-iframe />
      </section>
    );
  },
}));
vi.mock('./plugins/PluginPanel', async (importActual) => {
  const actual = await importActual<typeof import('./plugins/PluginPanel')>();
  return {
  PluginPanel: (props: any) => {
    pluginPanelState.lastProps = props;
    onMount(() => {
      pluginPanelState.mounts += 1;
      pluginPanelState.activeInstances += 1;
      pluginPanelState.maxActiveInstances = Math.max(
        pluginPanelState.maxActiveInstances,
        pluginPanelState.activeInstances,
      );
    });
    onCleanup(() => {
      pluginPanelState.activeInstances -= 1;
    });
    if (pluginPanelState.renderActual) return actual.PluginPanel(props);
    return <Show when={props.open}>
      <div>
        {props.model?.tiles?.map((tile: any) => {
          const tileID = tile.kind === 'open_center' ? tile.id : tile.item?.inventoryKey;
          return (
            <button
              type="button"
              data-plugin-panel-tile={tileID}
              data-plugin-panel-action={tile.action ?? tile.kind}
              onClick={() => {
                if (tile.kind === 'open_center') {
                  props.onOpenCenter?.();
                } else if (tile.action === 'open_surface' && tile.item?.defaultLaunchTarget) {
                  props.onOpenPluginSurface?.(tile.item.defaultLaunchTarget);
                } else {
                  props.onOpenPluginDetails?.(tile.item?.inventoryKey);
                }
                props.onClose?.();
              }}
            >
              {tile.kind === 'open_center' ? tile.label : tile.item?.displayName}
            </button>
          );
        })}
      </div>
    </Show>;
  },
  };
});
vi.mock('./plugins/PluginCenterView', async () => {
  const actual = await vi.importActual<typeof import('./plugins/PluginCenterView')>('./plugins/PluginCenterView');
  return {
  PluginCenterView: (props: any) => {
    pluginCenterViewState.lastProps = props;
    if (pluginCenterViewState.renderActual) return actual.PluginCenterView(props);
    let rootRef: HTMLElement | undefined;
    createEffect(() => {
      if (props.visible === false || !(props.focusRequest > 0)) return;
      const frame = requestAnimationFrame(() => rootRef?.focus({ preventScroll: true }));
      onCleanup(() => cancelAnimationFrame(frame));
    });
    return (
      <section ref={rootRef} data-plugin-center-view data-plugin-center-shell tabIndex={-1}>
        <Show when={props.selectedInventoryKey}>
          <div data-plugin-center-item={props.selectedInventoryKey}>Selected plugin</div>
          <div data-plugin-center-details>Disabled</div>
        </Show>
        <button type="button" aria-label="Close Plugin Center" onClick={() => props.onClose?.()}>Close</button>
      </section>
    );
  },
  };
});

vi.mock('@floegence/floe-webapp-core/icons', async () => {
  const actual = await vi.importActual<typeof import('@floegence/floe-webapp-core/icons')>('@floegence/floe-webapp-core/icons');
  const Icon = () => <span />;
  return {
    ...actual,
    Activity: Icon,
    AlertCircle: Icon,
    AlertTriangle: Icon,
    ArrowRightLeft: Icon,
    Check: Icon,
    ChevronDown: Icon,
    Code: Icon,
    Copy: Icon,
    Download: Icon,
    Files: Icon,
    FolderOpen: Icon,
    GitBranch: Icon,
    Globe: Icon,
    Grid3x3: Icon,
    Highlighter: Icon,
    LayoutDashboard: Icon,
    Loader2: Icon,
    MoreVertical: Icon,
    Moon: Icon,
    Refresh: Icon,
    RefreshIcon: Icon,
    Search: Icon,
    Settings: Icon,
    Shield: Icon,
    Sun: Icon,
    Terminal: Icon,
    CheckCircle: Icon,
    Plus: Icon,
    Trash: Icon,
    X: Icon,
  };
});

vi.mock('@floegence/floe-webapp-protocol', () => ({
  useProtocol: () => ({
    status: () => {
      protocolStateRevision();
      return protocolSnapshot.state;
    },
    snapshot: () => {
      protocolStateRevision();
      return protocolSnapshot;
    },
    session: () => {
      protocolStateRevision();
      return protocolSnapshot.currentSession ?? null;
    },
    connect: connectMock,
    replaceConnection: replaceConnectionMock,
    retryNow: retryNowMock,
    disconnect: disconnectMock,
    error: () => {
      protocolStateRevision();
      return protocolError;
    },
  }),
}));

vi.mock('@floegence/flowersec-core/proxy', () => ({
  registerProxyControllerWindow: registerProxyControllerWindowMock,
  registerServiceWorkerAndEnsureControl: registerServiceWorkerAndEnsureControlMock,
}));

vi.mock('./protocol/redeven_v1', () => ({
  useRedevenRpc: () => ({
    access: {
      status: accessStatusMock,
      resume: accessResumeMock,
    },
    sys: {
      ping: vi.fn(async () => undefined),
    },
    monitor: {
      getSysMonitor: vi.fn(async () => ({
        cpuUsage: 0,
        memoryUsedBytes: 0,
        memoryTotalBytes: 1,
        timestampMs: Date.now(),
      })),
    },
    terminal: {
      listSessions: terminalListSessionsMock,
      listGroups: terminalListGroupsMock,
      listViews: terminalListViewsMock,
      onViewsChanged: vi.fn(() => () => undefined),
      onSessionsChanged: vi.fn(() => () => undefined),
    },
    ai: {
      subscribeThread: vi.fn(async () => undefined),
      sendUserTurn: vi.fn(async () => undefined),
    },
  }),
}));

vi.mock('./services/controlplaneApi', () => ({
  createEnvProxyArtifactSource: createEnvProxyArtifactSourceMock,
  createLocalDirectArtifactSource: createLocalDirectArtifactSourceMock,
  getEnvPublicIDFromSession: getEnvPublicIDFromSessionMock,
  getLocalAccessStatus: getLocalAccessStatusMock,
  getLocalRuntime: getLocalRuntimeMock,
  getEnvironment: getEnvironmentMock,
  mintEnvEntryTicketForApp: mintEnvEntryTicketForAppMock,
  refreshLocalRuntime: refreshLocalRuntimeMock,
  unlockLocalAccess: unlockLocalAccessMock,
  waitForLocalPluginSessionReady: waitForLocalPluginSessionReadyMock,
}));
vi.mock('./accessResume', () => ({
  consumeAccessResumeTokenFromWindow: () => '',
}));

vi.mock('./icons/FlowerIcon', () => ({ FlowerIcon: () => <span /> }));
vi.mock('./workbench/EnvWorkbenchPage', () => ({
  EnvWorkbenchPage: (props: any) => {
    workbenchPluginSurfaceState.host = props.pluginSurfaceHost;
    props.registerPluginSurfaceController?.(workbenchPluginSurfaceState);
    onCleanup(() => props.registerPluginSurfaceController?.(null));
    return (
      <MockDisplayModeSurface testId="workbench-page">
        <Show when={workbenchPluginSurfaceState.readSurface}>
          <span data-plugin-resolution>{props.pluginSurfaceHost.resolveSurface(examplePluginProjection('enabled').items[0].defaultLaunchTarget).status}</span>
        </Show>
        <For each={props.dockActions ?? []}>
          {(action: any) => (
            <button
              type="button"
              data-workbench-dock-action={action.id}
              ref={button => { action.buttonRef?.(button); onCleanup(() => action.buttonRef?.(null)); }}
              data-workbench-dock-placement={action.dockPlacement}
              aria-pressed={Boolean(action.active)}
              onClick={(event) => action.onActivate?.(event.currentTarget)}
            >
              {action.icon?.({ class: 'test-workbench-dock-icon' })}
              {action.label}
            </button>
          )}
        </For>
        <For each={props.dockItems ?? []}>
          {(item: any) => (
            <button
              type="button"
              data-workbench-dock-item={item.id}
              data-workbench-dock-placement={item.dockPlacement}
              aria-haspopup={item.onContextMenu ? 'menu' : undefined}
              onClick={() => item.onActivate?.()}
              onContextMenu={(event) => {
                if (!item.onContextMenu) return;
                event.preventDefault();
                item.onContextMenu({
                  trigger: event.currentTarget,
                  clientX: event.clientX,
                  clientY: event.clientY,
                  source: 'pointer',
                });
              }}
            >
              {item.label}
            </button>
          )}
        </For>
      </MockDisplayModeSurface>
    );
  },
}));
vi.mock('./pages/EnvTerminalPage', () => ({ EnvTerminalPage: () => <div>activity main</div> }));
vi.mock('./pages/EnvMonitorPage', () => ({ EnvMonitorPage: (props: any) => {
  registerFlowerPageReader(() => ({ sort: 'cpu', show_internal_sessions: false }), props.registerPageContext);
  return <div>activity main</div>;
} }));
vi.mock('./pages/EnvTessivenPage', () => ({ default: (props: any) => <div data-testid="tessiven-page" data-visible={String(props.visible)} data-standalone={String(Boolean(props.standalone))} /> }));
vi.mock('./pages/EnvFileBrowserPage', () => ({
  EnvFileBrowserPage: () => {
    const [loading, setLoading] = createSignal(true);
    const [path, setPath] = createSignal('/workspace');
    const [filter, setFilter] = createSignal('');
    const [expanded, setExpanded] = createSignal(false);
    const [viewMode, setViewMode] = createSignal<'list' | 'grid'>('list');
    const [selection, setSelection] = createSignal('');

    onMount(() => {
      activitySurfaceLifecycleState.fileMounts += 1;
      queueMicrotask(() => setLoading(false));
    });
    onCleanup(() => {
      activitySurfaceLifecycleState.fileCleanups += 1;
    });

    return (
      <div
        data-testid="mock-file-browser"
        data-expanded={String(expanded())}
        data-view-mode={viewMode()}
        data-selection={selection()}
      >
        <Show when={loading()}>
          <div data-testid="mock-file-loading">Loading files</div>
        </Show>
        <input
          data-testid="mock-file-path"
          value={path()}
          onInput={(event) => setPath(event.currentTarget.value)}
        />
        <input
          data-testid="mock-file-filter"
          value={filter()}
          onInput={(event) => setFilter(event.currentTarget.value)}
        />
        <button type="button" data-testid="mock-file-expand" onClick={() => setExpanded(true)}>Expand</button>
        <button type="button" data-testid="mock-file-grid" onClick={() => setViewMode('grid')}>Grid</button>
        <button type="button" data-testid="mock-file-select" onClick={() => setSelection('/workspace/src/main.ts')}>Select</button>
        <div data-testid="mock-file-scroll" style={{ height: '40px', overflow: 'auto' }}>
          <div style={{ height: '400px' }}>Scrollable files</div>
        </div>
      </div>
    );
  },
}));
vi.mock('./pages/EnvHostApplicationsPage', async () => {
  const { createEnvCachedResource } = await import('./services/envResourceCache');
  return { EnvHostApplicationsPage: () => {
    if (!cacheProbe.enabled) return <div>activity main</div>;
    const ctx = useContext(EnvContextMock);
    const cache = createEnvCachedResource(ctx, () => 'shell-continuity-probe', value => value as string[]);
    createEffect(() => { if (cache.ready()) void cache.refresh(async () => ['visible']); });
    return <div data-testid="cache-probe" data-permission={String(ctx.env()?.permissions?.can_read)}>
      <Show when={cache.data()} fallback={<div data-testid="cache-skeleton" />}><input value="retained" data-testid="cache-row" /></Show>
    </div>;
  } };
});
vi.mock('./pages/EnvContainersPage', () => ({ EnvContainersPage: () => <div>activity main</div> }));
vi.mock('./pages/CodespacesPresentation', () => ({ CodespacesPageSkeleton: () => <div>codespaces skeleton</div> }));
vi.mock('./pages/EnvCodespacesPage', () => ({ EnvCodespacesPage: () => <div>activity main</div> }));
vi.mock('./pages/EnvPortForwardsPage', () => ({ EnvPortForwardsPage: () => <div>activity main</div> }));
vi.mock('./plugins/PluginCreationWorkspace', () => ({
  PluginCreationWorkspace: (props: { renderFlower: (options: any) => JSX.Element }) => <div data-testid="plugin-creation-workspace">{props.renderFlower({})}</div>,
}));
vi.mock('./pages/EnvAIPage', () => ({
  EnvAIPage: (props: {
    settingsReturnSurfaceId?: string;
    engaged?: boolean;
    transcriptVisible?: boolean;
    companionPresenceOwner?: boolean;
    companionOpen?: boolean;
    companionRegionID?: string;
    onCompanionOpenRequest?: () => void;
    captureNewConversationContext?: () => unknown;
  }) => {
    const env = useContext(EnvContextMock as any) as {
      openSettings?: (section?: string, options?: { origin?: { kind: 'flower'; returnSurfaceId: string } }) => void;
    } | undefined;
    onMount(() => {
      activitySurfaceLifecycleState.flowerMounts += 1;
    });
    onCleanup(() => {
      activitySurfaceLifecycleState.flowerCleanups += 1;
    });
    return (
      <div
        data-testid="ai-page"
        data-engaged={String(Boolean(props.engaged))}
        data-transcript-visible={String(Boolean(props.transcriptVisible))}
        data-presence-owner={String(Boolean(props.companionPresenceOwner))}
        data-companion-open={String(Boolean(props.companionOpen))}
      >
        <button type="button" data-testid="mock-capture-page-context" onClick={event => {
          event.currentTarget.dataset.snapshot = JSON.stringify(props.captureNewConversationContext?.()) ?? '';
        }}>Capture page context</button>
        <textarea
          data-testid="activity-flower-composer"
          aria-label="Ask Flower"
          aria-controls={props.companionRegionID}
          onFocus={() => props.onCompanionOpenRequest?.()}
          onInput={() => props.onCompanionOpenRequest?.()}
        />
        <button
          type="button"
          data-testid="mock-open-flower-settings"
          onClick={() => env?.openSettings?.('ai', {
            origin: { kind: 'flower', returnSurfaceId: props.settingsReturnSurfaceId ?? 'terminal' },
          })}
        >
          Open Flower Settings
        </button>
      </div>
    );
  },
}));



vi.mock('./pages/EnvSettingsPage', async () => {
  const { EnvContext } = await import('./pages/EnvContext');
  return {
    EnvSettingsPage: (props: any) => {
      const env = useContext(EnvContext);
      const SettingsProvider = settingsPageContext.Provider;
      createEffect(() => { settingsPageState.focusSeq = env?.settingsFocusSeq() ?? 0; settingsPageState.focusSection = env?.settingsFocusSection() ?? null; });
      const origin = env?.settingsOrigin?.() ?? null;
      return (
        <div
          data-testid="settings-page"
          data-focus-seq={String(settingsPageState.focusSeq)}
          data-focus-section={settingsPageState.focusSection ?? ''}
          data-origin={origin?.kind ?? ''}
        >
          <Show when={env?.settingsFocusSection() === 'plugins'}><SettingsProvider value={{ env, canInteract: () => true, canAdmin: () => true, notify: { error: notificationErrorMock } } as any}>{props.panels?.plugins?.()}</SettingsProvider></Show>
          {origin?.kind === 'flower' ? (
            <button type="button" data-testid="mock-back-to-flower" onClick={() => env?.returnFromSettingsOrigin?.()}>
              Back to Flower
            </button>
          ) : null}
        </div>
      );
    },
  };
});
vi.mock('./pages/aiPermissions', () => ({ hasRWXPermissions: () => true }));
vi.mock('./widgets/AuditLogDialog', () => ({ AuditLogDialog: () => <div /> }));
vi.mock('./widgets/FlowerTurnLauncherWindow', () => ({ FlowerTurnLauncherWindow: (props: any) => <div data-testid="flower-launcher" data-open={String(props.open)} data-intent={JSON.stringify(props.intent)} /> }));
vi.mock('./widgets/FileBrowserSurfaceHost', () => ({ FileBrowserSurfaceHost: () => <div /> }));
vi.mock('./widgets/FilePreviewStandalone', async () => {
  const { EnvContext } = await import('./pages/EnvContext');
  return { FilePreviewStandalone: () => {
    const env = useContext(EnvContext);
    return <div data-testid="standalone-preview"><button data-testid="preview-ask" onClick={() => env?.openFlowerTurnLauncher({
      id: 'preview-intent', source_surface: 'file_preview', context_items: [{ kind: 'file_path', path: '/a.html', is_directory: false }],
    })}>Ask Flower</button><button data-testid="preview-conversation" onClick={() => env?.openFlowerConversation('preview-thread')}>Conversation</button><button data-testid="preview-settings" onClick={() => env?.openSettings('ai')}>Settings</button><span data-testid="preview-settings-seq">{env?.settingsFocusSeq()}</span></div>;
  } };
});
vi.mock('./widgets/FilePreviewHost', () => ({ FilePreviewHost: () => <div /> }));
vi.mock('./utils/askFlowerPath', () => ({
  basenameFromAbsolutePath: (value: string) => {
    const normalized = String(value ?? '').trim().replace(/\/+$/, '');
    if (!normalized || normalized === '/') return 'File';
    const parts = normalized.split('/').filter(Boolean);
    return parts[parts.length - 1] || 'File';
  },
  normalizeAbsolutePath: (value: string) => {
    const raw = String(value ?? '').trim().replace(/\\+/g, '/');
    if (!raw.startsWith('/')) return '';
    if (raw === '/') return '/';
    return raw.replace(/\/+$/, '') || '/';
  },
  dirnameAbsolute: (value: string) => value.slice(0, value.lastIndexOf('/')) || '/',
  resolveSuggestedWorkingDirAbsolute: () => '',
}));
vi.mock('./utils/windowNavigation', () => ({ reopenEnvironmentPage: vi.fn(), reloadCurrentPage: reloadCurrentPageMock }));
vi.mock('./services/localApi', async importOriginal => ({
  ...await importOriginal<typeof import('./services/localApi')>(),
  fetchLocalApiJSON: (url: string, ...args: unknown[]) => url === '/_redeven_proxy/api/ui-cache-scope'
    ? cacheScopeMock() : fetchLocalApiJSONMock(url, ...args),
  readApiJSONResponse: vi.fn(async () => ({ data: {}, headers: new Headers(), status: 200 })),
  localApiRequestCredentials: () => 'same-origin',
  getEnvAppAccessStatus: getEnvAppAccessStatusMock,
  uploadLocalApiFile: vi.fn(),
  unlockEnvAppAccess: unlockEnvAppAccessMock,
}));
vi.mock('./services/sessionHTTP', async importOriginal => ({
  ...await importOriginal<typeof import('./services/sessionHTTP')>(),
  fetchSessionJSON: (url: string, init: RequestInit) => fetchLocalApiJSONMock(url, init),
}));
vi.mock('./plugins/pluginApi', () => ({
  createPluginLifecycleAPI: pluginLifecycleMocks.createPluginLifecycleAPI,
  connectPluginMarketEventStream: pluginLifecycleMocks.connectPluginMarketEventStream,
}));
vi.mock('./plugins/pluginPlatform', () => ({
  createRedevenPluginPlatform: pluginPlatformMocks.createRedevenPluginPlatform,
  createPluginSurfacePlacementCoordinator: pluginPlatformMocks.createPluginSurfacePlacementCoordinator,
}));
vi.mock('./services/sandboxWindowRegistry', () => ({ getSandboxWindowInfo: () => null }));
vi.mock('./pages/EnvContext', () => ({
  EnvContext: EnvContextMock,
  useEnvContext: () => useContext(EnvContextMock as any),
}));
async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await vi.dynamicImportSettled();
  if (vi.isFakeTimers()) {
    await vi.advanceTimersByTimeAsync(0);
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function flushUntil(predicate: () => boolean, attempts = 12): Promise<void> {
  for (let index = 0; index < attempts; index += 1) {
    if (predicate()) {
      return;
    }
    await flushAsync();
  }
  if (!predicate()) {
    throw new Error('Condition did not become true in time.');
  }
}

function testDOMRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({ left, top, width, height }),
  } as DOMRect;
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find((node) => node.textContent?.trim().includes(text)) as HTMLButtonElement | undefined;
}

function findActivityButton(root: ParentNode, activityID: string): HTMLButtonElement | null {
  return [...root.querySelectorAll<HTMLButtonElement>('[data-activity-id]')]
    .find((button) => button.dataset.activityId === activityID) ?? null;
}

function expectPluginCenterStandalone(host: ParentNode): void {
  const view = host.querySelector('[data-plugin-center-view]');
  expect(view).toBeTruthy();
  expect(view?.closest('[data-redeven-plugin-center-page]')).not.toBeNull();
  expect(view?.closest('[role="dialog"]')).toBeNull();
  expect(view?.closest('.redeven-unified-settings-dialog')).toBeNull();
  expect(new URL(window.location.href).searchParams.has('settings')).toBe(false);
}

async function returnFromPluginPage(host: ParentNode) {
  host.querySelector<HTMLButtonElement>('button.plugin-workspace-return')!.click();
  await flushUntil(() => pluginCenterViewState.lastProps?.visible === false);
}

function measurePluginViewport() {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(testDOMRect(0, 0, 1024, 768));
}

function createStorageMock(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(String(key)) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(String(key));
    },
    setItem: (key: string, value: string) => {
      store.set(String(key), String(value));
    },
  } as Storage;
}

type DesktopSessionSource = 'provider_environment' | 'ssh_environment' | 'external_local_ui';

function installDesktopSessionContext(args: Readonly<{
  sessionSource: DesktopSessionSource;
  label: string;
  localEnvironmentID: string;
  envPublicID?: string;
}>): void {
  window.redevenDesktopSessionContext = {
    getSnapshot: () => ({
      local_environment_id: args.localEnvironmentID,
      renderer_storage_scope_id: `desktop:${args.localEnvironmentID}`,
      target_kind: args.sessionSource === 'ssh_environment'
        ? 'ssh_environment'
        : args.sessionSource === 'external_local_ui'
          ? 'external_local_ui'
          : 'local_environment',
      target_route: 'remote_desktop',
      session_source: args.sessionSource,
      ...(args.envPublicID ? { env_public_id: args.envPublicID } : {}),
      label: args.label,
    }),
    notifyAppReady: desktopAppReadyMock,
  };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

beforeEach(async () => {
  settingsPresenceState.holdExit = false; settingsPresenceState.finishExit = undefined;
  window.history.replaceState({}, '', '/');
  notificationErrorMock.mockReset();
  cacheProbe.enabled = false;
  cacheScopeMock.mockReset().mockResolvedValue({ scope_id: 'a'.repeat(64) });
  const localStorage = createStorageMock();
  const sessionStorage = createStorageMock();
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage });
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: sessionStorage });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: sessionStorage });
  vi.resetModules();
  // IMPORTANT: Cached vi.mock factories survive resetModules. Read the actual
  // provider from this test's module graph so the real plugin settings consumer
  // and its fixture never use two different Solid context identities.
  ({ EnvSettingsPageCtx: settingsPageContext } = await import('./pages/settings/EnvSettingsPageContext'));
  ({ registerFlowerPageReader } = await import('./flower/FlowerContextSource'));
  // EnvAppShell loads PluginCenterView through Solid's lazy boundary. Resolve
  // the mocked module before each mount so the harness exercises the same
  // registry handoff deterministically instead of racing the async mock.
  await import('./plugins/PluginCenterView');
  vi.clearAllMocks();
  const pluginCredential = await import('./services/pluginSessionCredential');
  pluginCredential.clearPluginSessionCredential();
  window.localStorage.clear();
  window.sessionStorage.clear();
  commandState.commands = [];
  notesOverlayState.lastProps = null;
  settingsPageState.focusSeq = 0;
  settingsPageState.focusSection = null;
  registeredComponentsState.components = [];
  registeredComponentsState.baseComponents = [];
  registeredComponentsState.dynamicComponents = [];
  activityItemsState.items = [];
  innerProviderState.refreshEnabled = false;
  innerProviderState.useActualCatalog = false;
  innerProviderState.catalog = null;
  innerProviderState.accessReady = () => false;
  innerProviderState.refreshOwner = () => undefined;
  activitySurfaceLifecycleState.fileMounts = 0;
  activitySurfaceLifecycleState.fileCleanups = 0;
  activitySurfaceLifecycleState.flowerMounts = 0;
  activitySurfaceLifecycleState.flowerCleanups = 0;
  protocolSnapshot = Object.freeze({ state: 'idle', attempt: 0 });
  protocolConnectionConfig = null;
  localDirectArtifactSourceOptions = undefined;
  protocolSessionOrdinal = 0;
  protocolError = null;
  resumeCalls = [];
  layoutIsMobile = false;
  sidebarActiveTabValue = 'terminal';
  setSidebarActiveTabSignal = null;
  delete window.redevenDesktopShell;
  delete window.redevenDesktopSessionContext;
  setSidebarActiveTabMock.mockClear();
  setSidebarCollapsedMock.mockClear();
  reloadCurrentPageMock.mockReset();
  desktopAppReadyMock.mockReset();
  bootAppReadyMock.mockReset();
  delete window.redevenDesktopLanguage;
  accessStatusMock.mockReset();
  accessStatusMock.mockImplementation(async () => ({ passwordRequired: true, unlocked: resumeCalls.length > 0 }));
  accessResumeMock.mockReset();
  accessResumeMock.mockImplementation(async ({ token }: { token: string }) => {
    resumeCalls.push(token);
  });
  pluginLifecycleMocks.createPluginLifecycleAPI.mockClear();
  pluginLifecycleMocks.listInstalledPlugins.mockClear();
  pluginLifecycleMocks.loadInventoryProjection.mockReset();
  pluginLifecycleMocks.loadCachedMarketCatalog.mockReset();
  pluginLifecycleMocks.loadCachedMarketCatalog.mockResolvedValue({ generation: 13, changed: true, stale: false });
  pluginLifecycleMocks.refreshMarketCatalog.mockReset();
  pluginLifecycleMocks.refreshMarketCatalog.mockResolvedValue({ generation: 14, changed: true, stale: false });
  pluginLifecycleMocks.connectPluginMarketEventStream.mockClear();
  pluginLifecycleMocks.recoverEnabled.mockReset();
  pluginLifecycleMocks.recoverEnabled.mockResolvedValue({ revision: 1, complete: true, results: [] });
  pluginLifecycleMocks.retryRecovery.mockReset();
  pluginLifecycleMocks.retryRecovery.mockImplementation(async (pluginInstanceID: string) => ({
    ...exampleRecoveryIdentity(),
    plugin_instance_id: pluginInstanceID,
    status: 'ready' as const,
  }));
  pluginLifecycleMocks.execute.mockReset();
  pluginLifecycleMocks.execute.mockImplementation(async (_command: any) => ({}));
  pluginLifecycleMocks.listInspectedInstalls.mockReset();
  pluginLifecycleMocks.listInspectedInstalls.mockResolvedValue([]);
  pluginLifecycleMocks.getInspectedInstall.mockReset();
  pluginLifecycleMocks.listInstallExecutionEvents.mockReset();
  pluginLifecycleMocks.inspectExternalPackage.mockReset();
  pluginLifecycleMocks.installExternalPackage.mockReset();
  pluginLifecycleMocks.dispose.mockClear();
  pluginSurfaceFrameState.lastProps = null;
  pluginSurfaceFrameState.propsByInstanceID.clear();
  pluginSurfaceFrameState.closeOverrides.clear();
  activityPluginPageState.closeCalls = 0;
  activityPluginPageState.failClose = false;
  activityPluginPageState.interact = undefined;
  pluginLayoutMocks.getWorkbenchLayoutSnapshot.mockClear();
  pluginLayoutMocks.removeWorkbenchPluginWidgets.mockReset();
  pluginLayoutMocks.removeWorkbenchPluginWidgets.mockResolvedValue({ widget_states: [] });
  workbenchPluginSurfaceState.host = null;
  workbenchPluginSurfaceState.open.mockClear();
  workbenchPluginSurfaceState.close.mockClear();
  workbenchPluginSurfaceState.releasePlugin.mockClear();
  workbenchPluginSurfaceState.releaseAll.mockClear();
  workbenchPluginSurfaceState.focus.mockClear();
  pluginPanelState.lastProps = null;
  pluginPanelState.renderActual = false;
  pluginPanelState.mounts = 0;
  pluginPanelState.activeInstances = 0;
  pluginPanelState.maxActiveInstances = 0;
  pluginCenterViewState.lastProps = null;
  pluginCenterViewState.renderActual = false;
  uiFirstSelectionState.useActual = false;
  pluginPlatformMocks.createRedevenPluginPlatform.mockClear();
  pluginPlatformMocks.createPluginSurfacePlacementCoordinator.mockClear();
  pluginPlatformMocks.close.mockClear();
  pluginPlatformMocks.coordinator.open.mockClear();
  pluginPlatformMocks.coordinator.setVisible.mockClear();
  pluginPlatformMocks.coordinator.fail.mockClear();
  pluginPlatformMocks.coordinator.release.mockClear();
  pluginPlatformMocks.coordinator.invalidatePlugin.mockClear();
  pluginPlatformMocks.coordinator.closeAll.mockClear();
  pluginPlatformMocks.coordinator.closePlugin.mockReset();
  pluginPlatformMocks.coordinator.closePlugin.mockResolvedValue(undefined);
  pluginPlatformMocks.coordinator.invalidateAll.mockReset();
  pluginPlatformMocks.coordinator.invalidateAll.mockResolvedValue(undefined);
  pluginPlatformMocks.state.onMutationOutcomeUnknown = undefined;
  pluginPlatformMocks.coordinator.dispose.mockClear();
  pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection());
  waitForLocalPluginSessionReadyMock.mockReset();
  waitForLocalPluginSessionReadyMock.mockResolvedValue(undefined);
  getLocalRuntimeMock.mockResolvedValue({ mode: 'local', env_public_id: 'env_local' });
  refreshLocalRuntimeMock.mockResolvedValue({ mode: 'local', env_public_id: 'env_local' });
  getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: false });
  unlockLocalAccessMock.mockResolvedValue({ unlocked: true, resume_token: 'resume123' });
  getEnvAppAccessStatusMock
    .mockResolvedValueOnce({ password_required: true, unlocked: false })
    .mockResolvedValueOnce({ password_required: true, unlocked: true });
  unlockEnvAppAccessMock.mockResolvedValue({ unlocked: true, resume_token: 'resume123' });
  fetchLocalApiJSONMock.mockResolvedValue({
    state: 'ready',
    reason_code: '',
    retryable: false,
    safe_to_retry: false,
  });
  getEnvironmentMock.mockResolvedValue({
    public_id: 'env_local',
    name: 'Local runtime',
    namespace_public_id: 'ns_local',
    status: 'online',
    lifecycle_status: 'running',
    permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true, is_owner: true },
  });
  mintLocalDirectConnectArtifactMock.mockImplementation(async () => {
    return {
      transport: 'direct',
      direct_info: {
        ws_url: 'wss://localhost/flowersec/v3/direct',
        channel_id: 'ch_local',
        e2ee_psk_b64u: 'secret',
        channel_init_expire_at_unix_s: 1,
        default_suite: 1,
      },
    };
  });
  connectArtifactEntryMock.mockReturnValue({
    transport: 'tunnel',
    tunnel_grant: { channel_id: 'ch_local' },
  });
});

function openPluginPanel(trigger: HTMLButtonElement | null | undefined) {
  expect(trigger).toBeTruthy();
  trigger!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
}

describe('EnvAppShell environment entry affordances', () => {
  it.each(['explicit-draft', 'standalone'] as const)('does not override %s with the remembered plugin page', async entry => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const { createPluginPageNavigation } = await import('./plugins/pluginPageNavigation');
    const { createActivityNavigation } = await import('./services/activityNavigation');
    const saved = createPluginPageNavigation(createActivityNavigation().key);
    saved.visit({ kind: 'creation', draftID: 'remembered' });
    if (entry === 'explicit-draft') window.history.replaceState({}, '', '/?plugin_draft=explicit');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell standaloneTessiven={entry === 'standalone'} />, host);
    try {
      await flushUntil(() => entry === 'standalone' ? Boolean(host.querySelector('[data-env-service-canvas-window]'))
        : Boolean(host.querySelector('[data-redeven-plugin-creation-page]')), 80);
      if (entry === 'standalone') {
        expect(host.querySelector('[data-redeven-plugin-creation-page]')).toBeNull();
        expect(new URL(window.location.href).searchParams.get('plugin_draft')).toBeNull();
      } else {
        expect(new URL(window.location.href).searchParams.get('plugin_draft')).toBe('explicit');
        expect(createPluginPageNavigation(createActivityNavigation().key).read().destination).toEqual({ kind: 'creation', draftID: 'explicit' });
      }
    } finally { dispose(); }
  }, 15000);

  it.each(['activity', 'workbench'].flatMap(mode => ['center', 'library', 'new', 'draft-remembered'].map(destination => ({ mode, destination }))))(
    'restores the last plugin destination after other navigation and restart: $mode $destination', async ({ mode, destination }) => {
      window.localStorage.setItem('redeven_envapp_desktop_view_mode', mode);
      getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      const { createPluginPageNavigation } = await import('./plugins/pluginPageNavigation');
      const { createActivityNavigation } = await import('./services/activityNavigation');
      const saved = createPluginPageNavigation(createActivityNavigation().key);
      saved.visit(destination === 'center' ? { kind: 'center' } : { kind: 'creation', draftID: destination });
      saved.leave();
      const host = document.createElement('div'); document.body.append(host);
      const { EnvAppShell } = await import('./EnvAppShell');
      let dispose = render(() => <EnvAppShell />, host);
      const pageSelector = destination === 'center' ? '[data-redeven-plugin-center-page]' : '[data-redeven-plugin-creation-page]';
      const trigger = () => host.querySelector<HTMLButtonElement>(mode === 'activity' ? '[data-activity-id="plugins"]' : '[data-workbench-dock-action="plugins"]')!;
      try {
        await flushUntil(() => Boolean(trigger()), 80);
        expect(host.querySelector(pageSelector)).toBeNull();
        trigger().click();
        await flushUntil(() => Boolean(host.querySelector(pageSelector)), 80);
        expect(new URL(window.location.href).searchParams.get('plugin_draft')).toBe(destination === 'center' ? null : destination);
        const retained = host.querySelector(pageSelector);
        trigger().click();
        await flushAsync();
        expect(host.querySelector(pageSelector)).toBe(retained);
        (commandState.commands.find(command => command.id === 'redeven.env.goToFiles')!.execute as () => void)();
        await flushAsync();
        expect(new URL(window.location.href).searchParams.get('plugin_draft')).toBeNull();
        expect(createPluginPageNavigation(createActivityNavigation().key).read().active).toBe(false);
        trigger().click();
        await flushUntil(() => Boolean(host.querySelector(pageSelector)), 80);
        expect(createPluginPageNavigation(createActivityNavigation().key).read().active).toBe(true);
        dispose(); host.replaceChildren();
        window.history.replaceState({}, '', '/');
        dispose = render(() => <EnvAppShell />, host);
        await flushUntil(() => Boolean(host.querySelector(pageSelector)), 80);
        expect(new URL(window.location.href).searchParams.get('plugin_draft')).toBe(destination === 'center' ? null : destination);
      } finally { dispose(); }
    }, 15000,
  );

  it('retains the Flower scope and draft during revalidation and resets both for a confirmed different user', async () => {
    cacheProbe.enabled = true;
    localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const key = () => host.querySelector<HTMLElement>('[data-testid="mock-env-context-state"]')?.dataset.flowerScope;
    const readDraft = () => {
      const button = host.querySelector<HTMLButtonElement>('[data-testid="read-flower-draft"]')!;
      button.click(); return button.textContent;
    };
    try {
      await flushUntil(() => cacheScopeMock.mock.calls.length > 0 && !!key(), 80);
      await flushAsync();
      const original = key();
      host.querySelector<HTMLButtonElement>('[data-testid="seed-flower-draft"]')!.click();
      expect(readDraft()).toBe('Retained draft');
      const scope = deferred<{ scope_id: string }>();
      cacheScopeMock.mockReturnValueOnce(scope.promise);
      publishProtocolConnected('same-user-replacement'); await flushAsync();
      expect(key()).toBe(original);
      expect(readDraft()).toBe('Retained draft');
      scope.resolve({ scope_id: 'a'.repeat(64) }); await flushAsync();
      expect(key()).toBe(original);
      expect(readDraft()).toBe('Retained draft');
      cacheScopeMock.mockResolvedValueOnce({ scope_id: 'b'.repeat(64) });
      publishProtocolConnected('different-user-replacement');
      await flushUntil(() => key() !== original, 80);
      expect(key()).not.toBe(original);
      expect(readDraft()).toBe('Empty draft');
    } finally { dispose(); host.remove(); }
  });

  it('keeps mounted content while a replacement connection revalidates permission and scope', async () => {
    cacheProbe.enabled = true;
    localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    localStorage.setItem('redeven-envapp:env_local-activity-navigation', JSON.stringify({ version: 1, target: { kind: 'builtin', page: 'applications' }, recentBuiltins: ['applications'] }));
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => !!host.querySelector('[data-testid="cache-row"]'), 80);
      const row = host.querySelector<HTMLInputElement>('[data-testid="cache-row"]')!;
      row.focus();
      const permission = deferred<any>(); const scope = deferred<{ scope_id: string }>();
      getEnvironmentMock.mockReturnValueOnce(permission.promise);
      cacheScopeMock.mockReturnValueOnce(scope.promise);
      publishProtocolConnected('replacement-content-session');
      await flushAsync();
      expect(host.querySelector('[data-testid="cache-row"]')).toBe(row);
      expect(host.textContent).not.toContain('HostApplications skeleton');
      expect(host.querySelector('[data-testid="cache-skeleton"]')).toBeNull();
      scope.resolve({ scope_id: 'a'.repeat(64) }); await flushAsync();
      expect(host.querySelector('[data-testid="cache-row"]')).toBe(row);
      permission.resolve({ public_id: 'env_local', permissions: { can_read: true, can_write: true, can_execute: true } });
      await flushAsync();
      expect(host.querySelector('[data-testid="cache-row"]')).toBe(row);
      expect(document.activeElement).toBe(row);
    } finally { dispose(); }
  });

  it.each(['terminal', 'monitor', 'files', 'codespaces', 'ports', 'applications', 'containers', 'ai'])(
    'keeps saved Activity target %s independent of Workbench startup and mode switching', async target => {
      const key = 'redeven-envapp:env_local-activity-navigation';
      const record = { version: 1, target: { kind: 'builtin', page: target }, recentBuiltins: [target] };
      window.localStorage.setItem(key, JSON.stringify(record));
      window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
      getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      const host = document.createElement('div'); document.body.append(host);
      const { EnvAppShell } = await import('./EnvAppShell');
      const dispose = render(() => <EnvAppShell />, host);
      try {
        await flushUntil(() => Boolean(host.querySelector('[data-testid="workbench-page"]')), 60);
        expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual(record);
        findButtonByText(host, 'Activity')!.click();
        await flushUntil(() => host.querySelector('[data-testid="display-mode-keep-alive"]')?.getAttribute('data-active-id') === 'activity', 60);
        await flushUntil(() => sidebarActiveTabValue === target, 60);
        expect(sidebarActiveTabValue).toBe(target);
        expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual(record);
      } finally { dispose(); }
    }, 10000,
  );

  it.each(['terminal', 'monitor', 'files', 'codespaces', 'ports', 'applications', 'containers', 'ai'])(
    'selects saved Activity page %s before asynchronous runtime discovery and retains it after connection', async target => {
      window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
      window.localStorage.setItem('redeven_envapp_active_tab', target);
      let finish!: (value: any) => void;
      getLocalRuntimeMock.mockReturnValue(new Promise(resolve => { finish = resolve; }));
      getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      const host = document.createElement('div'); document.body.append(host);
      const { EnvAppShell } = await import('./EnvAppShell');
      const dispose = render(() => <EnvAppShell />, host);
      try {
        expect(sidebarActiveTabValue).toBe(target);
        finish({ env_public_id: 'env_local', effective_run_mode: 'local' });
        await flushUntil(() => connectMock.mock.calls.length > 0, 60);
        expect(sidebarActiveTabValue).toBe(target);
      } finally { dispose(); }
    }, 10000,
  );

  it.each(['activity-rail', 'flower-context'] as const)('covers a retained plugin creation transcript while settings is presented from %s', async entry => {
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    window.history.replaceState({}, '', '/?plugin_draft=new');
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      const workspace = () => host.querySelector<HTMLElement>('[data-testid="plugin-creation-workspace"]');
      await flushUntil(() => Boolean(workspace()?.querySelector('[data-testid="ai-page"]')), 80);
      const flower = workspace()!.querySelector<HTMLElement>('[data-testid="ai-page"]')!;
      const composer = flower.querySelector<HTMLTextAreaElement>('textarea')!;
      composer.value = 'Retained creation draft';
      expect(flower.dataset.transcriptVisible).toBe('true');
      const trigger = entry === 'activity-rail'
        ? host.querySelector<HTMLButtonElement>('[data-activity-id="settings"]')
        : flower.querySelector<HTMLButtonElement>('[data-testid="mock-open-flower-settings"]');
      trigger!.click();
      await flushUntil(() => Boolean(document.querySelector('.redeven-unified-settings-dialog')), 80);
      await flushAsync();
      expect(flower.dataset.transcriptVisible).toBe('false');
      expect(flower.dataset.engaged).toBe('true');
      expect(workspace()!.querySelector('[data-testid="ai-page"]')).toBe(flower);
      expect(composer.value).toBe('Retained creation draft');
      expect(new URL(window.location.href).searchParams.get('plugin_draft')).toBe('new');
      host.querySelector<HTMLButtonElement>(entry === 'activity-rail'
        ? '.redeven-env-settings-dialog-close' : '[data-testid="mock-back-to-flower"]')!.click();
      await flushUntil(() => flower.dataset.transcriptVisible === 'true', 80);
      expect(flower.dataset.transcriptVisible).toBe('true');
      expect(composer.value).toBe('Retained creation draft');
    } finally { dispose(); }
  }, 10000);

  it.each(['activity', 'workbench'] as const)('opens launcher plugins above the retained creation workspace in %s', async mode => {
    pluginPanelState.renderActual = true;
    window.history.replaceState({}, '', '/?plugin_draft=draft-launcher');
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', mode);
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      const workspace = () => host.querySelector<HTMLElement>('[data-testid="plugin-creation-workspace"]');
      await flushUntil(() => Boolean(workspace()?.querySelector('textarea')) && pluginPanelState.lastProps?.model?.tiles?.some(
        (tile: any) => tile.kind === 'plugin' && tile.action === 'open_surface',
      ), 80);
      const retainedWorkspace = workspace()!;
      const composer = retainedWorkspace.querySelector<HTMLTextAreaElement>('textarea')!;
      composer.value = 'Keep this unfinished plugin request';
      const launch = async () => {
        openPluginPanel(host.querySelector<HTMLButtonElement>(mode === 'activity'
          ? '[data-activity-id="plugins"]' : '[data-workbench-dock-action="plugins"]'));
        await flushUntil(() => Boolean(document.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')), 80);
        document.querySelector<HTMLButtonElement>('[data-plugin-panel-tile="instance:plugin_example_metrics"]')!.click();
        await flushAsync();
      };
      await launch();
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-surface-host][data-visible="true"]')), 80);
      const surface = host.querySelector<HTMLElement>('[data-plugin-surface-host][data-visible="true"]');
      expect(surface).not.toBeNull();
      expect(surface?.dataset.pluginInstanceId).toBe(examplePluginCatalog.pluginInstanceID);
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
      expect(pluginPanelState.lastProps.open).toBe(false);
      expect(workspace()).toBe(retainedWorkspace);
      expect(composer.value).toBe('Keep this unfinished plugin request');
      expect(new URL(window.location.href).searchParams.get('plugin_draft')).toBe('draft-launcher');

      await launch();
      expect(host.querySelectorAll('[data-plugin-surface-host]')).toHaveLength(1);
      expect(host.querySelector('[data-plugin-surface-host]')).toBe(surface);
      surface!.querySelector<HTMLButtonElement>('[aria-label="Close Plugin Surface"]')!.click();
      await flushUntil(() => !host.querySelector('[data-plugin-surface-host]'), 80);
      expect(host.querySelector('[data-plugin-surface-host]')).toBeNull();
      expect(workspace()).toBe(retainedWorkspace);
      expect(composer.value).toBe('Keep this unfinished plugin request');
      expect(notificationErrorMock).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('keeps authoring launcher windows separate and rejects queued opens after their project changes', async () => {
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const release = deferred<void>();
    const navigate = async (draft: string | undefined) => {
      window.history.pushState({}, '', draft ? `/?plugin_draft=${draft}` : '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
      await flushAsync();
    };
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.action === 'open_surface'), 80);
      const launch = () => pluginPanelState.lastProps.onOpenPluginSurface(projection.items[0].defaultLaunchTarget);
      await launch();
      await flushUntil(() => Boolean(pluginSurfaceFrameState.lastProps), 80);
      const ordinary = pluginSurfaceFrameState.lastProps;
      expect(ordinary.visible).toBe(true);
      await navigate('draft-first');
      await launch();
      await flushUntil(() => pluginSurfaceFrameState.lastProps.instanceID !== ordinary.instanceID, 80);
      const authoring = pluginSurfaceFrameState.lastProps;
      expect(authoring.instanceID).not.toBe(ordinary.instanceID);
      expect(authoring.visible).toBe(true);
      expect(ordinary.visible).toBe(false);
      expect(host.querySelectorAll('[data-plugin-surface-host]')).toHaveLength(2);

      const closing = authoring.serializeClose(async () => {
        await release.promise;
        authoring.onClosed(authoring.instanceID);
      });
      const opening = launch();
      await navigate('draft-second');
      release.resolve();
      await Promise.all([closing, opening]);
      expect(notificationErrorMock).toHaveBeenCalledTimes(1);
      expect(host.querySelectorAll('[data-plugin-surface-host]')).toHaveLength(1);
      expect(ordinary.visible).toBe(false);
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
      expect(new URL(window.location.href).searchParams.get('plugin_draft')).toBe('draft-second');
      await navigate(undefined);
      expect(ordinary.visible).toBe(true);
      expect(pluginSurfaceFrameState.propsByInstanceID.get(ordinary.instanceID)).toBe(ordinary);
    } finally { release.resolve(); dispose(); }
  }, 10000);

  it('returns Flower-origin runtime settings to Flower and clears the origin on normal settings entry', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      (host.querySelector('[data-activity-id="ai"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => (
        host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation') === 'full_page'
      ));
      expect(sidebarActiveTabValue).toBe('ai');

      (host.querySelector('[data-testid="mock-open-flower-settings"]') as HTMLButtonElement | null)?.click();
      await flushAsync();

      const flowerContextState = host.querySelector('[data-testid="mock-env-context-state"]') as HTMLElement | null;
      expect(sidebarActiveTabValue).toBe('ai');
      expect(flowerContextState?.dataset.settingsOrigin).toBe('flower');

      (host.querySelector('[data-testid="mock-context-return-from-settings"]') as HTMLButtonElement | null)?.click();
      await flushAsync();

      expect(sidebarActiveTabValue).toBe('ai');
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('full_page');
      expect((host.querySelector('[data-testid="mock-env-context-state"]') as HTMLElement | null)?.dataset.settingsOrigin).toBe('');

      (host.querySelector('[data-activity-id="settings"]') as HTMLButtonElement | null)?.click();
      await flushAsync();

      expect(sidebarActiveTabValue).toBe('ai');
      expect((host.querySelector('[data-testid="mock-env-context-state"]') as HTMLElement | null)?.dataset.settingsOrigin).toBe('');
    } finally {
      dispose();
    }
  }, 10000);

  it.each(['activity', 'workbench'])('isolates retained work surfaces until Settings exits in %s', async mode => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', mode);
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(host.querySelector('[data-testid="activity-flower-composer"]')), 60);
      if (mode === 'activity') {
        host.querySelector<HTMLButtonElement>('[data-activity-id="ai"]')!.click();
        await flushUntil(() => host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation') === 'full_page');
      }
      const editor = host.querySelector<HTMLTextAreaElement>('[data-testid="activity-flower-composer"]')!;
      editor.value = 'Retain the draft behind Settings'; editor.setSelectionRange(2, 8);
      const product = editor.closest<HTMLElement>('#redeven-activity-flower-product')!;
      const page = editor.closest<HTMLElement>('[data-testid="ai-page"]')!;
      const hiddenBefore = product.hidden;
      const transcriptBefore = page.dataset.transcriptVisible;
      const openSettings = host.querySelector<HTMLButtonElement>('[data-testid="mock-open-flower-settings"]')!;
      openSettings.click();
      await flushUntil(() => Boolean(host.querySelector('.redeven-unified-settings-dialog')));
      // JSDOM does not reflect the native inert property to its HTML attribute.
      // Packaged Chromium separately checks the reflected attribute and focus.
      const coveredRoot = editor.closest<HTMLElement>('[data-env-work-surfaces]');
      expect(coveredRoot?.inert).toBe(true);
      expect(coveredRoot?.contains(editor)).toBe(true);
      expect(product.hidden).toBe(hiddenBefore);
      expect(page.dataset.transcriptVisible).toBe('false');
      const close = host.querySelector<HTMLButtonElement>('.redeven-env-settings-dialog-close')!;
      expect(close.closest('[inert], [aria-hidden="true"]')).toBeNull();
      settingsPresenceState.holdExit = true; close.click();
      await flushUntil(() => Boolean(settingsPresenceState.finishExit));
      expect(coveredRoot?.inert).toBe(true);
      settingsPresenceState.finishExit!(); await flushAsync();
      expect(coveredRoot?.inert).toBe(false);
      expect(coveredRoot?.getAttribute('aria-hidden')).toBeNull();
      expect(host.querySelector('[data-testid="activity-flower-composer"]')).toBe(editor);
      expect(editor.value).toBe('Retain the draft behind Settings');
      expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 8]);
      expect(page.dataset.transcriptVisible).toBe(transcriptBefore);
    } finally { dispose(); }
  }, 10000);

  it('shows the browser language command in the palette while keeping runtime settings separate', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      const runtimeSettingsCommand = commandState.commands.find((command) => command.id === 'redeven.env.openRuntimeSettings') as
        | undefined
        | {
            title?: string;
            keybind?: string;
          };
      const runtimeSettingsButton = host.querySelector('[data-activity-id="settings"]') as HTMLButtonElement | null;
      const languageButton = host.querySelector('[data-envapp-language-trigger="topbar"]') as HTMLButtonElement | null;

      expect(runtimeSettingsCommand).toBeTruthy();
      expect(runtimeSettingsCommand?.title).toBe('Open Runtime Settings');
      expect(runtimeSettingsCommand?.keybind).toBe('mod+,');
      expect(runtimeSettingsButton).toBeTruthy();
      expect(runtimeSettingsButton?.textContent).toContain('Runtime Settings');
      expect(host.querySelector('[data-activity-id="switch-environment"]')).toBeNull();
      expect(host.querySelector('button[aria-label="Open environment actions"]')).toBeNull();
      expect(languageButton).toBeNull();

      setSidebarActiveTabMock.mockClear();
      runtimeSettingsButton?.click();
      await flushAsync();

      expect(sidebarActiveTabValue).toBe('terminal');
      expect(setSidebarActiveTabMock).not.toHaveBeenCalled();
      expect(settingsPageState.focusSection).toBe('appearance');

      languageButton?.click();
      await flushAsync();

      expect(new URL(window.location.href).searchParams.get('settings')).toBe('appearance');

      const changeLanguageCommand = commandState.commands.find((command) => command.id === 'redeven.env.changeLanguage') as
        | undefined
        | {
            execute?: () => void;
          };
      expect(changeLanguageCommand).toBeTruthy();
      changeLanguageCommand?.execute?.();
      await flushAsync();

      expect(new URL(window.location.href).searchParams.get('settings')).toBe('appearance');
      expect(settingsPageState.focusSection).toBe('appearance');

      runtimeSettingsButton?.click();
      await flushAsync();

      expect(settingsPageState.focusSection).toBe('appearance');
    } finally {
      dispose();
    }
  }, 10000);

  it('opens standalone Plugin Center from the switcher without navigating Activity or Settings', async () => {
    const bounds = measurePluginViewport();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')), 40);

      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-center-view]')));

      expect(host.querySelector('[data-plugin-center-shell]')).toBeTruthy();
      expectPluginCenterStandalone(host);
      expect(host.querySelector('[data-testid="settings-page"]')).toBeNull();
      expect(settingsPageState.focusSection).toBeNull();
      expect(sidebarActiveTabValue).toBe('plugins');
      expect(host.querySelector('[data-testid="activity-main"]')?.getAttribute('data-active-id')).toBe('terminal');
      await flushUntil(() => (host.querySelector('[data-plugin-center-view]') as HTMLElement).contains(document.activeElement));
      expect((host.querySelector('[data-plugin-center-view]') as HTMLElement).contains(document.activeElement)).toBe(true);
    } finally {
      bounds.mockRestore();
      dispose();
    }
  }, 10000);

  it.each(['activity', 'workbench'])('yields the retained Plugin Center to access recovery in %s', async (mode) => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', mode);
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => protocolSnapshot.state === 'connected');
      await flushAsync();
      if (mode === 'activity') openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      else openPluginPanel((host.querySelector('[data-workbench-dock-action="plugins"]') as HTMLButtonElement));
      {
        await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')));
        (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement).click();
      }
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-center-view]')));
      const page = host.querySelector<HTMLElement>('[data-redeven-plugin-center-page]')!;
      const viewport = page.closest<HTMLElement>('[data-plugin-page-viewport]')!;
      expect(viewport.dataset.pageVisible).toBe('true');
      publishLocalAccessExpired();
      await flushAsync();
      expect(host.querySelector('input[type="password"]')).not.toBeNull();
      expect(viewport.dataset.pageVisible).toBe('false');
      expect(viewport.getAttribute('aria-hidden')).toBe('true');
      expect(host.querySelector('[data-redeven-plugin-center-page]')).toBe(page);
    } finally { dispose(); }
  });

  it('opens exact installed connection Settings above the retained standalone Plugin Center', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushAsync(); await flushAsync();
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')));
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement).click();
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-center-view]')));
      expectPluginCenterStandalone(host);
      const center = host.querySelector('[data-plugin-center-view]');
      pluginCenterViewState.lastProps.onOpenConnections(projection.items[0]);
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-settings]')));
      const url = new URL(window.location.href);
      expect(url.searchParams.get('settings')).toBe('plugins');
      expect(url.searchParams.get('settings_resource')).toBe(pluginInstalledSettingsResource(examplePluginCatalog.pluginInstanceID));
      expect(host.querySelector('[data-plugin-settings]')?.closest('.redeven-unified-settings-dialog')).not.toBeNull();
      expect(host.querySelector('.redeven-unified-settings-dialog [data-plugin-center-view]')).toBeNull();
      expect(host.querySelector('[data-plugin-center-view]')).toBe(center);
      await flushUntil(() => pluginCenterViewState.lastProps.visible === false);
      expect(pluginCenterViewState.lastProps.visible).toBe(false);
      (host.querySelector('.redeven-env-settings-dialog-close') as HTMLButtonElement).click();
      await flushUntil(() => pluginCenterViewState.lastProps.visible === true);
      expectPluginCenterStandalone(host);
      expect(host.querySelector('[data-plugin-center-view]')).toBe(center);
      expect(sidebarActiveTabValue).toBe('plugins');
    } finally { dispose(); }
  }, 10000);

  it('keeps Plugin Center interactive without a global surface gate while startup recovery is running', async () => {
    vi.useFakeTimers();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    pluginLifecycleMocks.recoverEnabled.mockImplementationOnce(() => new Promise((resolve) => {
      window.setTimeout(() => resolve({ revision: 1, complete: true, results: [] }), 2_000);
    }));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')), 40);
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);

      expect(host.querySelector('[data-plugin-center-shell]')).toBeTruthy();
      expect(pluginLifecycleMocks.recoverEnabled).toHaveBeenCalledTimes(1);
      expect(pluginCenterViewState.lastProps.canOpenPluginSurfaces).toBe(true);
      expect(pluginCenterViewState.lastProps.runtimeRecovery).toBeUndefined();
    } finally {
      dispose();
    }
  }, 10000);

  it('waits for authoritative inventory before resuming durable install tasks', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    let resolveInventory!: (projection: PluginInventoryProjection) => void;
    pluginLifecycleMocks.loadInventoryProjection.mockImplementationOnce(() => new Promise((resolve) => {
      resolveInventory = resolve;
    }));
    pluginLifecycleMocks.recoverEnabled.mockResolvedValue({ revision: 1, complete: true, results: [] });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 1, 40);
      expect(pluginLifecycleMocks.listInspectedInstalls).not.toHaveBeenCalled();

      resolveInventory(examplePluginProjection('enabled'));
      await flushUntil(() => pluginLifecycleMocks.listInspectedInstalls.mock.calls.length === 1, 40);

      expect(pluginLifecycleMocks.listInspectedInstalls).toHaveBeenCalledOnce();
    } finally {
      dispose();
    }
  }, 10000);

  it('reconciles every restored committed install through the same authoritative refresh', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = examplePluginProjection('enabled');
    const receipts: PluginInspectedInstallOperation[] = Array.from({ length: 4 }, (_, index) => ({
      request_id: `restored-${index}`, inspection_id: `inspection-${index}`,
      package_sha256: `sha256:${'a'.repeat(64)}`, plugin_id: `plugin-${index}`, version: '1.0.0', mutation_outcome: 'committed',
      execution: { execution_id: `execution-${index}`, plugin_instance_id: `instance-${index}`, kind: 'operation',
        status: 'completed', cursor: 0, cancelable: false, created_at: '2026-11-09T00:00:00Z', updated_at: '2026-11-09T00:00:00Z' },
    }));
    projection.items = receipts.map((receipt) => ({ ...projection.items[0], inventoryKey: `instance:${receipt.execution.plugin_instance_id}`,
      pluginID: receipt.plugin_id, pluginInstanceID: receipt.execution.plugin_instance_id }));
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    pluginLifecycleMocks.listInspectedInstalls.mockResolvedValue(receipts);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 2, 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')), 40);
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement).click();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);
      await flushAsync();
      expect(pluginCenterViewState.lastProps.projection.items).toHaveLength(4);
      expect(pluginCenterViewState.lastProps.installOperations).toEqual([]);
      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(2);
      expect(pluginLifecycleMocks.installExternalPackage).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('prefetches plugin inventory for the ready session and does not reload it across repeated Panel toggles', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => (
        pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1
        && Boolean(pluginPanelState.lastProps)
      ), 40);
      expect(pluginPanelState.lastProps.open).toBe(false);
      expect(pluginPanelState.lastProps.model.tiles).toContainEqual(
        expect.objectContaining({
          kind: 'plugin',
          item: expect.objectContaining({ pluginID: examplePluginCatalog.pluginID }),
        }),
      );

      const trigger = host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement;
      for (let index = 0; index < 5; index += 1) {
        openPluginPanel(trigger);
        await flushAsync();
        expect(pluginPanelState.lastProps.open).toBe(true);
        expect(pluginPanelState.lastProps.model.tiles).toContainEqual(
          expect.objectContaining({
            kind: 'plugin',
            item: expect.objectContaining({ pluginID: examplePluginCatalog.pluginID }),
          }),
        );
        pluginPanelState.lastProps.onClose();
        await flushAsync();
        expect(pluginPanelState.lastProps.open).toBe(false);
      }

      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
    }
  }, 10000);

  it('aborts a superseded inventory request and never projects the previous session into the next one', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const requestSignals: AbortSignal[] = [];
    let resolveFirst!: (projection: PluginInventoryProjection) => void;
    pluginLifecycleMocks.loadInventoryProjection
      .mockImplementationOnce(({ signal }: { signal?: AbortSignal } = {}) => {
        if (signal) requestSignals.push(signal);
        return new Promise<PluginInventoryProjection>((resolve) => { resolveFirst = resolve; });
      })
      .mockImplementationOnce(async ({ signal }: { signal?: AbortSignal } = {}) => {
        if (signal) requestSignals.push(signal);
        return {
          ...examplePluginProjection('enabled'),
          items: examplePluginProjection('enabled').items.map((item) => ({
            ...item,
            displayName: 'Metrics in replacement session',
          })),
        };
      });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);
      publishProtocolSnapshot({
        ...protocolSnapshot,
        state: 'connected',
        currentSession: { id: 'client-replaced-for-inventory' },
      });
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 2, 40);

      expect(requestSignals).toHaveLength(2);
      expect(requestSignals[0]?.aborted).toBe(true);
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some(
        (tile: any) => tile.kind === 'plugin' && tile.item?.displayName === 'Metrics in replacement session',
      ), 40);
      resolveFirst(examplePluginProjection('enabled'));
      await flushAsync();
      expect(pluginPanelState.lastProps.model.tiles).toContainEqual(
        expect.objectContaining({
          kind: 'plugin',
          item: expect.objectContaining({ displayName: 'Metrics in replacement session' }),
        }),
      );
      expect(pluginPanelState.lastProps.model.tiles).not.toContainEqual(
        expect.objectContaining({
          kind: 'plugin',
          item: expect.objectContaining({ displayName: 'Metrics' }),
        }),
      );
    } finally {
      dispose();
    }
  }, 10000);

  it('keeps the last successful inventory during a pending or failed background refresh', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    let rejectRefresh!: (error: Error) => void;
    pluginLifecycleMocks.loadInventoryProjection
      .mockResolvedValueOnce(examplePluginProjection('enabled'))
      .mockImplementationOnce(() => new Promise<PluginInventoryProjection>((_resolve, reject) => {
        rejectRefresh = reject;
      }));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some(
        (tile: any) => tile.kind === 'plugin' && tile.item?.pluginID === examplePluginCatalog.pluginID,
      ), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);

      const refresh = pluginCenterViewState.lastProps.onRefresh();
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 2, 40);
      expect(pluginLifecycleMocks.refreshMarketCatalog).toHaveBeenCalledOnce();
      expect(pluginPanelState.lastProps.model.loading).toBe(false);
      expect(pluginPanelState.lastProps.model.errorMessage).toBeUndefined();
      expect(pluginPanelState.lastProps.model.tiles).toContainEqual(
        expect.objectContaining({
          kind: 'plugin',
          item: expect.objectContaining({ pluginID: examplePluginCatalog.pluginID }),
        }),
      );

      rejectRefresh(new Error('temporary inventory failure'));
      await refresh;
      expect(pluginPanelState.lastProps.model.errorMessage).toBe('temporary inventory failure');
      expect(pluginPanelState.lastProps.model.tiles).toContainEqual(
        expect.objectContaining({
          kind: 'plugin',
          item: expect.objectContaining({ pluginID: examplePluginCatalog.pluginID }),
        }),
      );
    } finally {
      dispose();
    }
  }, 10000);

  it('keeps the mounted Panel tile stable while the session owner refreshes in the background', async () => {
    pluginPanelState.renderActual = true;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    let resolveRefresh!: (projection: PluginInventoryProjection) => void;
    pluginLifecycleMocks.loadInventoryProjection
      .mockResolvedValueOnce(examplePluginProjection('enabled'))
      .mockImplementationOnce(() => new Promise<PluginInventoryProjection>((resolve) => {
        resolveRefresh = resolve;
      }));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')), 40);
      const tileBefore = document.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]');

      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps));
      void pluginCenterViewState.lastProps.onRefresh();
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 2, 40);
      expect(document.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')).toBe(tileBefore);
      expect(document.body.textContent).not.toContain('Loading plugins...');
      expect(document.querySelector('[role="status"]')).toBeNull();

      resolveRefresh(examplePluginProjection('enabled'));
      await flushAsync();
    } finally {
      dispose();
    }
  }, 10000);

  it('shows a retryable error only when the session has no successful inventory snapshot', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockRejectedValue(new Error('inventory unavailable'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.errorMessage === 'inventory unavailable', 40);
      expect(pluginPanelState.lastProps.model.loading).toBe(false);
      expect(pluginPanelState.lastProps.model.tiles.filter((tile: any) => tile.kind === 'plugin')).toHaveLength(0);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);
      expect(pluginCenterViewState.lastProps.error).toEqual(expect.objectContaining({ message: 'inventory unavailable' }));
      expect(pluginCenterViewState.lastProps.onRefresh).toEqual(expect.any(Function));
    } finally {
      dispose();
    }
  }, 10000);

  it('refreshes the session inventory exactly once after a lifecycle mutation', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    let currentProjection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockImplementation(async () => currentProjection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand), 40);
      const requestsBeforeMutation = pluginLifecycleMocks.loadInventoryProjection.mock.calls.length;
      currentProjection = examplePluginProjection('disabled');
      await pluginCenterViewState.lastProps.onCommand({
        type: 'disable',
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        expectedManagementRevision: 11,
      }, new AbortController().signal);

      expect(pluginLifecycleMocks.execute).toHaveBeenCalledTimes(1);
      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(requestsBeforeMutation + 1);
    } finally {
      dispose();
    }
  }, 10000);

  it('accepts a successful empty inventory without polling or coupling a retry to Panel open', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue({ items: [], marketUnavailable: false });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')), 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushAsync();
      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(1);
      const pluginTiles = pluginPanelState.lastProps.model.tiles.filter((tile: any) => tile.kind === 'plugin');
      expect(pluginTiles).toHaveLength(0);
      expect(pluginPanelState.lastProps.model.tiles).not.toContainEqual(
        expect.objectContaining({ kind: 'empty' }),
      );
    } finally {
      dispose();
    }
  }, 10000);

  it('refreshes installed plugins after external admission even when the market generation is unchanged', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValueOnce({ items: [], marketUnavailable: false })
      .mockResolvedValue(examplePluginProjection('enabled'));
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);
      await pluginCenterViewState.lastProps.onRefreshInstalled();
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some(
        (tile: any) => tile.kind === 'plugin' && tile.item?.pluginID === examplePluginCatalog.pluginID,
      ), 40);
      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(2);
      expect(pluginLifecycleMocks.refreshMarketCatalog).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('clears a committed refresh warning on manual refresh even when the market is unchanged', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValueOnce(projection)
      .mockRejectedValueOnce(new Error('temporary inventory failure')).mockResolvedValue(projection);
    pluginLifecycleMocks.refreshMarketCatalog.mockResolvedValue({ generation: 13, changed: false, stale: false });
    pluginLifecycleMocks.listInspectedInstalls.mockResolvedValue([{
      request_id: 'committed-request', inspection_id: 'inspection', package_sha256: `sha256:${'a'.repeat(64)}`,
      plugin_id: projection.items[0].pluginID, version: '1.0.0', mutation_outcome: 'committed',
      execution: { execution_id: 'committed-execution', plugin_instance_id: projection.items[0].pluginInstanceID!, kind: 'operation',
        status: 'completed', cursor: 0, cancelable: false, created_at: '2026-11-09T00:00:00Z', updated_at: '2026-11-09T00:00:00Z' },
    }]);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 2, 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => pluginCenterViewState.lastProps?.installOperations[0]?.observation === 'refresh_failed', 40);
      expect(pluginCenterViewState.lastProps.installOperations).toHaveLength(1);
      await pluginCenterViewState.lastProps.onRefresh();
      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(3);
      expect(pluginCenterViewState.lastProps.installOperations).toEqual([]);
      expect(pluginCenterViewState.lastProps.projection).toBe(projection);
      expect(pluginLifecycleMocks.installExternalPackage).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('projects a newer market generation from the background stream without reopening Plugin Center', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadCachedMarketCatalog
      .mockResolvedValueOnce({ generation: 13, changed: true, stale: false })
      .mockResolvedValueOnce({ generation: 14, changed: true, stale: false });
    pluginLifecycleMocks.loadInventoryProjection
      .mockResolvedValueOnce({ items: [], marketUnavailable: false })
      .mockResolvedValueOnce(examplePluginProjection('enabled'));
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.connectPluginMarketEventStream.mock.calls.length === 1, 40);
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);

      pluginLifecycleMocks.emitMarketEvent({
        seq: 2,
        state: 'ready',
        generation: 14,
        stale: false,
        checked_at: '2026-09-03T01:00:00Z',
      });

      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some(
        (tile: any) => tile.kind === 'plugin' && tile.item?.pluginID === examplePluginCatalog.pluginID,
      ), 40);
      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(2);
      expect(pluginLifecycleMocks.refreshMarketCatalog).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  }, 10000);

  it('projects changed adoption evidence without a new catalog generation or reopening Plugin Center', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadCachedMarketCatalog
      .mockResolvedValueOnce({ generation: 13, changed: true, stale: false })
      .mockResolvedValueOnce({ generation: 13, changed: true, stale: false });
    pluginLifecycleMocks.loadInventoryProjection
      .mockResolvedValueOnce({ items: [], marketUnavailable: false })
      .mockResolvedValueOnce(examplePluginProjection('enabled'));
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.connectPluginMarketEventStream.mock.calls.length === 1, 40);
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);

      pluginLifecycleMocks.emitMarketEvent({
        seq: 2,
        state: 'ready',
        generation: 13,
        stale: false,
        checked_at: '2026-09-03T01:00:00Z',
      });

      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some(
        (tile: any) => tile.kind === 'plugin' && tile.item?.pluginID === examplePluginCatalog.pluginID,
      ), 40);
      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(2);
      expect(pluginLifecycleMocks.refreshMarketCatalog).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  }, 10000);

  it('serializes stream updates and an explicit inventory refresh without suppressing either result', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadCachedMarketCatalog
      .mockResolvedValueOnce({ generation: 13, changed: true, stale: false })
      .mockResolvedValueOnce({ generation: 14, changed: true, stale: false });
    pluginLifecycleMocks.refreshMarketCatalog.mockResolvedValue({ generation: 14, changed: true, stale: false });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue({ items: [], marketUnavailable: false });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onRefresh), 40);

      pluginLifecycleMocks.emitMarketEvent({ seq: 2, state: 'ready', generation: 14, stale: false });
      await pluginCenterViewState.lastProps.onRefresh();
      await flushUntil(() => pluginLifecycleMocks.loadCachedMarketCatalog.mock.calls.length === 2, 40);

      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(3);
    } finally {
      dispose();
    }
  }, 10000);

  it('replaces a successful empty inventory when Plugin Center refresh discovers installed plugins', async () => {
    pluginPanelState.renderActual = true;
    pluginCenterViewState.renderActual = true;
    uiFirstSelectionState.useActual = true;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection
      .mockResolvedValueOnce({ items: [], marketUnavailable: true })
      .mockResolvedValueOnce(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-center-market-action]')), 40);
      (document.querySelector('[data-plugin-center-market-action]') as HTMLButtonElement).click();
      await vi.waitFor(() => expect(pluginCenterViewState.lastProps?.onRefresh).toEqual(expect.any(Function)));

      await pluginCenterViewState.lastProps.onRefresh();
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some(
        (tile: any) => tile.kind === 'plugin' && tile.item?.pluginID === examplePluginCatalog.pluginID,
      ), 40);

      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(2);
      expect(pluginCenterViewState.lastProps.projection.items).toContainEqual(
        expect.objectContaining({ pluginID: examplePluginCatalog.pluginID }),
      );
    } finally {
      dispose();
    }
  }, 10000);

  it('refreshes installed inventory even when the market refresh is unavailable', async () => {
    pluginLifecycleMocks.refreshMarketCatalog.mockRejectedValue(new Error('Market offline'));
    pluginPanelState.renderActual = true;
    pluginCenterViewState.renderActual = true;
    uiFirstSelectionState.useActual = true;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection
      .mockResolvedValueOnce({ items: [], marketUnavailable: true })
      .mockResolvedValueOnce(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1, 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-center-market-action]')), 40);
      (document.querySelector('[data-plugin-center-market-action]') as HTMLButtonElement).click();
      await vi.waitFor(() => expect(pluginCenterViewState.lastProps?.onRefresh).toEqual(expect.any(Function)));

      await expect(pluginCenterViewState.lastProps.onRefresh()).rejects.toThrow('Market offline');
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some(
        (tile: any) => tile.kind === 'plugin' && tile.item?.pluginID === examplePluginCatalog.pluginID,
      ), 40);

      expect(pluginLifecycleMocks.loadInventoryProjection).toHaveBeenCalledTimes(2);
      expect(pluginCenterViewState.lastProps.projection.items).toContainEqual(
        expect.objectContaining({ pluginID: examplePluginCatalog.pluginID }),
      );
    } finally {
      dispose();
    }
  }, 10000);

  it('keeps one real PluginPanel authority across enabled Activity and Workbench ingress', async () => {
    vi.useFakeTimers();
    pluginPanelState.renderActual = true;
    innerProviderState.refreshEnabled = true;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some(
        (tile: any) => tile.kind === 'plugin' && tile.item.lifecycleState === 'enabled',
      ), 40);
      const trigger = host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement;
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      openPluginPanel(trigger);
      await flushAsync();
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      expect(pluginPanelState.lastProps.open).toBe(true);
      expect(document.querySelectorAll('[data-plugin-panel-motion-kind="activity-popover"]')).toHaveLength(1);
      expect(document.querySelectorAll('[data-plugin-launcher-backdrop]')).toHaveLength(0);
      (document.querySelector('[aria-label="Close plugins"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(pluginPanelState.lastProps.open).toBe(false);
      expect(host.querySelector('[data-activity-id="plugins"]')?.getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('[data-plugin-panel-motion-state="closing"]')).not.toBeNull();
      vi.advanceTimersByTime(160);
      expect(document.querySelector('[data-plugin-panel-motion-kind="activity-popover"]')).toBeNull();
      innerProviderState.refreshOwner();
      await flushAsync();
      expect(pluginPanelState.mounts).toBe(1);
      expect(pluginPanelState.activeInstances).toBe(1);
      const refreshedTrigger = host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement;
      openPluginPanel(refreshedTrigger);
      await flushAsync();
      expect(pluginPanelState.lastProps.open).toBe(true);
      expect(document.querySelector('[data-plugin-panel-motion-state="open"]')).not.toBeNull();
      expect(document.querySelectorAll('[data-plugin-panel-motion-kind="activity-popover"]')).toHaveLength(1);
      expect(document.querySelectorAll('[data-plugin-launcher-backdrop]')).toHaveLength(0);

      findButtonByText(host, 'Workbench')?.click();
      await flushAsync();
      const workbenchTrigger = host.querySelector('[data-workbench-dock-action="plugins"]') as HTMLButtonElement;
      expect(workbenchTrigger).not.toBeNull();
      openPluginPanel(workbenchTrigger);
      await flushAsync();
      expect(pluginPanelState.lastProps.open).toBe(true);
      expect(pluginPanelState.lastProps.placement).toBe('workbench');
      expect(document.querySelectorAll('[data-plugin-launcher-backdrop]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-floe-surface-floating-layer="true"]')).toHaveLength(1);
      (document.querySelector('[aria-label="Close plugins"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(pluginPanelState.lastProps.open).toBe(false);
      openPluginPanel((host.querySelector('[data-workbench-dock-action="plugins"]') as HTMLButtonElement));
      await flushAsync();
      expect(pluginPanelState.lastProps.open).toBe(true);
      expect(pluginPanelState.lastProps.placement).toBe('workbench');
      expect(document.querySelectorAll('[data-plugin-launcher-backdrop]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-floe-surface-floating-layer="true"]')).toHaveLength(1);
      expect(pluginPanelState.mounts).toBe(1);
      expect(pluginPanelState.maxActiveInstances).toBe(1);
    } finally {
      dispose();
      vi.useRealTimers();
    }
  }, 10000);

  it('keeps a plugin subsystem failure local while the host shell remains usable', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const failure = new PluginPlatformRequestError('PLUGIN_RUNTIME_UNAVAILABLE', 'internal plugin storage failure', {}, 'not_committed');
    pluginLifecycleMocks.loadInventoryProjection.mockRejectedValue(failure);
    pluginLifecycleMocks.recoverEnabled.mockRejectedValue(failure);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 1, 40);
      await flushAsync();
      expect(notificationErrorMock).not.toHaveBeenCalled();
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(pluginPanelState.lastProps?.model?.errorMessage), 40);
      expect(pluginPanelState.lastProps.model.errorMessage).toBe('Plugins are unavailable. Other features remain available.');
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement).click();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);
      expect(pluginCenterViewState.lastProps.error).toBe(failure);
      expect(host.querySelector('[data-activity-id="files"]')).not.toBeNull();
    } finally {
      dispose();
    }
  }, 10000);

  it('removes a superseded installation failure while keeping a current sibling failure', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const siblingID = 'plugin_sibling';
    const sibling = { ...examplePluginProjection('enabled').items[0], pluginInstanceID: siblingID,
      inventoryKey: 'instance:' + siblingID, pluginID: 'com.example.sibling', displayName: 'Sibling',
      recoveryIdentity: { ...exampleRecoveryIdentity(), plugin_instance_id: siblingID, enable_state: 'enabled' as const } };
    let currentProjection = { items: [...examplePluginProjection('enabled').items, sibling] };
    pluginLifecycleMocks.loadInventoryProjection.mockImplementation(async () => currentProjection);
    pluginLifecycleMocks.recoverEnabled.mockResolvedValue({ revision: 1, complete: false, results: [
      { ...exampleRecoveryIdentity(), status: 'failed', reason: 'unknown', action: 'retry' },
      { ...exampleRecoveryIdentity(), plugin_instance_id: siblingID, status: 'failed', reason: 'unknown', action: 'reinstall' },
    ] } satisfies PluginRecoverySnapshot);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => pluginCenterViewState.lastProps?.runtimeRecoveryByInstanceID?.[examplePluginCatalog.pluginInstanceID]?.state === 'failed', 40);
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID].error).toBe('Plugin runtime recovery failed.');
      currentProjection = { items: [sibling] };
      await pluginCenterViewState.lastProps.onRefresh(); await flushAsync();
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID]).toBeUndefined();
      const reinstalled = examplePluginProjection('enabled').items[0];
      reinstalled.recoveryIdentity = { ...reinstalled.recoveryIdentity!, installed_at: '2026-11-01T11:00:00Z' };
      currentProjection = { items: [reinstalled, sibling] };
      await pluginCenterViewState.lastProps.onRefresh(); await flushAsync();
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID]).toBeUndefined();
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[siblingID]).toMatchObject({ state: 'failed', reason: 'unknown' });
      expect(pluginLifecycleMocks.recoverEnabled).toHaveBeenCalledTimes(1);
      expect(pluginLifecycleMocks.retryRecovery).not.toHaveBeenCalled();
      expect(pluginCenterViewState.lastProps.canOpenPluginSurfaces).toBe(true);
      expect(host.querySelector('[data-activity-id=files]')).not.toBeNull();
    } finally { dispose(); }
  }, 10000);

  it('retries the current failed installation and preserves its successful result', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    pluginLifecycleMocks.recoverEnabled.mockResolvedValue({ revision: 1, complete: false, results: [{ ...exampleRecoveryIdentity(), status: 'failed', reason: 'recovery_timeout', action: 'retry' }] } satisfies PluginRecoverySnapshot);
    pluginLifecycleMocks.retryRecovery.mockResolvedValue({ ...exampleRecoveryIdentity(), status: 'ready' });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => pluginCenterViewState.lastProps?.runtimeRecoveryByInstanceID?.[examplePluginCatalog.pluginInstanceID]?.state === 'failed', 40);
      pluginCenterViewState.lastProps.onRetryRuntimeRecovery(examplePluginCatalog.pluginInstanceID);
      await flushUntil(() => pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID]?.state === 'ready', 40);
      expect(pluginLifecycleMocks.retryRecovery).toHaveBeenCalledTimes(1);
      expect(pluginLifecycleMocks.recoverEnabled).toHaveBeenCalledTimes(1);
    } finally { dispose(); }
  }, 10000);

  it('discards a startup failure delivered after the same package was reinstalled', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    let currentProjection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockImplementation(async () => currentProjection);
    const pending = deferred<PluginRecoverySnapshot>();
    pluginLifecycleMocks.recoverEnabled.mockReturnValueOnce(pending.promise);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);
      currentProjection = examplePluginProjection('enabled');
      currentProjection.items[0].recoveryIdentity = { ...currentProjection.items[0].recoveryIdentity!, installed_at: '2026-11-01T11:00:00Z' };
      await pluginCenterViewState.lastProps.onRefresh(); await flushAsync();
      pending.resolve({ revision: 1, complete: false, results: [{ ...exampleRecoveryIdentity(), status: 'failed', reason: 'unknown', action: 'retry' }] });
      await flushAsync();
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID]).toBeUndefined();
      expect(notificationErrorMock).not.toHaveBeenCalled();
      expect(pluginLifecycleMocks.recoverEnabled).toHaveBeenCalledTimes(1);
    } finally { dispose(); }
  }, 10000);

  it.each(['ready', 'failed', 'rejected'] as const)('discards a late %s retry after the installation changes', async (outcome) => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    let currentProjection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockImplementation(async () => currentProjection);
    pluginLifecycleMocks.recoverEnabled.mockResolvedValue({ revision: 1, complete: false, results: [{ ...exampleRecoveryIdentity(), status: 'failed', reason: 'recovery_timeout', action: 'retry' }] } satisfies PluginRecoverySnapshot);
    const pending = deferred<PluginRecoverySnapshot['results'][number]>();
    pluginLifecycleMocks.retryRecovery.mockReturnValueOnce(pending.promise);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => pluginCenterViewState.lastProps?.runtimeRecoveryByInstanceID?.[examplePluginCatalog.pluginInstanceID]?.state === 'failed', 40);
      pluginCenterViewState.lastProps.onRetryRuntimeRecovery(examplePluginCatalog.pluginInstanceID);
      await flushUntil(() => pluginLifecycleMocks.retryRecovery.mock.calls.length === 1, 40);
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID].state).toBe('recovering');
      currentProjection = examplePluginProjection('enabled');
      currentProjection.items[0].recoveryIdentity = { ...currentProjection.items[0].recoveryIdentity!, installed_at: '2026-11-01T11:00:00Z' };
      await pluginCenterViewState.lastProps.onRefresh(); await flushAsync();
      if (outcome === 'rejected') pending.reject(new Error('Old installation retry failed'));
      else pending.resolve({ ...exampleRecoveryIdentity(), status: outcome, ...(outcome === 'failed' ? { reason: 'unknown' as const, action: 'retry' as const } : {}) });
      await flushAsync();
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID]).toBeUndefined();
      expect(pluginLifecycleMocks.recoverEnabled).toHaveBeenCalledTimes(1);
      expect(pluginLifecycleMocks.retryRecovery).toHaveBeenCalledTimes(1);
    } finally { dispose(); }
  }, 10000);

  it('keeps an enabled recovery failure installed and exposes retry', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue({
      ...examplePluginProjection('enabled'),
      items: examplePluginProjection('enabled').items.map((item) => ({
        ...item,
        lifecycleState: 'needs_attention' as const,
        attentionReason: 'diagnostic_error' as const,
      })),
    });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushAsync();
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 40);
      const pluginTiles = pluginPanelState.lastProps.model.tiles.filter((tile: any) => tile.kind === 'plugin');
      expect(pluginTiles).toHaveLength(1);
      expect(pluginTiles[0].item).toMatchObject({ lifecycleState: 'needs_attention', attentionReason: 'diagnostic_error' });
      expect(pluginTiles[0].action).toBe('open_details');
    } finally {
      dispose();
    }
  }, 10000);

  it('drops an internal recovery_canceled result from a superseded session generation', async () => {
    vi.useFakeTimers();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    let resolveFirst!: (result: PluginRecoverySnapshot) => void;
    let resolveSecond!: (result: PluginRecoverySnapshot) => void;
    const refreshSignals: AbortSignal[] = [];
    pluginLifecycleMocks.recoverEnabled
      .mockImplementationOnce((options?: { signal?: AbortSignal }) => {
        if (options?.signal) refreshSignals.push(options.signal);
        return new Promise<PluginRecoverySnapshot>((resolve) => {
          resolveFirst = resolve;
        });
      })
      .mockImplementationOnce((options?: { signal?: AbortSignal }) => {
        if (options?.signal) refreshSignals.push(options.signal);
        return new Promise<PluginRecoverySnapshot>((resolve) => {
          resolveSecond = resolve;
        });
      });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 1, 40);

      publishProtocolSnapshot({
        ...protocolSnapshot,
        state: 'connected',
        currentSession: { id: 'client-replaced' },
      });
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 2, 40);
      expect(refreshSignals).toHaveLength(2);
      expect(refreshSignals[0]?.aborted).toBe(true);
      expect(String(refreshSignals[0]?.reason)).toContain('superseded');
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')), 40);
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);

      resolveFirst({
        revision: 1,
        complete: true,
        results: [{
          ...exampleRecoveryIdentity(),
          plugin_instance_id: examplePluginCatalog.pluginInstanceID,
          status: 'failed',
          reason: 'recovery_canceled',
          action: 'retry',
        }],
      } satisfies PluginRecoverySnapshot);
      resolveSecond({
        revision: 2,
        complete: true,
        results: [{
          ...exampleRecoveryIdentity(),
          plugin_instance_id: examplePluginCatalog.pluginInstanceID,
          status: 'ready',
        }],
      } satisfies PluginRecoverySnapshot);
      await flushAsync();
      await flushUntil(() => pluginCenterViewState.lastProps?.runtimeRecoveryByInstanceID?.[examplePluginCatalog.pluginInstanceID], 40);

      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID]).toEqual({ state: 'ready' });
      expect(pluginCenterViewState.lastProps.runtimeRecovery).toBeUndefined();
    } finally {
      dispose();
    }
  }, 10000);

  it('drops a single-plugin retry result when its session is replaced', async () => {
    vi.useFakeTimers();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    pluginLifecycleMocks.recoverEnabled
      .mockResolvedValueOnce({
        revision: 1,
        complete: true,
        results: [{
          ...exampleRecoveryIdentity(),
          plugin_instance_id: examplePluginCatalog.pluginInstanceID,
          status: 'failed',
          reason: 'recovery_timeout',
          action: 'retry',
        }],
      } satisfies PluginRecoverySnapshot)
      .mockResolvedValueOnce({
        revision: 2,
        complete: true,
        results: [{
          ...exampleRecoveryIdentity(),
          plugin_instance_id: examplePluginCatalog.pluginInstanceID,
          status: 'ready',
        }],
      } satisfies PluginRecoverySnapshot);
    let resolveRetry!: (result: { plugin_instance_id: string; status: 'ready' | 'failed'; reason?: string }) => void;
    let retrySignal: AbortSignal | undefined;
    pluginLifecycleMocks.retryRecovery.mockImplementationOnce((pluginInstanceID: string, options?: { signal?: AbortSignal }) => {
      retrySignal = options?.signal;
      return new Promise((resolve) => {
        resolveRetry = resolve as typeof resolveRetry;
      });
    });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 1, 40);
      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.runtimeRecoveryByInstanceID?.[examplePluginCatalog.pluginInstanceID]), 40);

      pluginCenterViewState.lastProps.onRetryRuntimeRecovery(examplePluginCatalog.pluginInstanceID);
      await flushUntil(() => pluginLifecycleMocks.retryRecovery.mock.calls.length === 1, 40);
      expect(retrySignal?.aborted).toBe(false);

      publishProtocolSnapshot({
        ...protocolSnapshot,
        state: 'connected',
        currentSession: { id: 'client-replaced' },
      });
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 2, 40);
      await flushAsync();
      expect(retrySignal?.aborted).toBe(true);

      resolveRetry({
        ...exampleRecoveryIdentity(),
        plugin_instance_id: examplePluginCatalog.pluginInstanceID,
        status: 'failed',
        reason: 'recovery_canceled',
      });
      await flushAsync();
      await flushUntil(() => pluginCenterViewState.lastProps?.runtimeRecoveryByInstanceID?.[examplePluginCatalog.pluginInstanceID]?.state === 'ready', 40);
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID]).toEqual({ state: 'ready' });
    } finally {
      dispose();
    }
  }, 10000);

  it('does not derive a second recovery pass from the inventory projection', async () => {
    vi.useFakeTimers();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    pluginLifecycleMocks.recoverEnabled
      .mockResolvedValueOnce({ revision: 1, complete: true, results: [] })
      .mockResolvedValueOnce({
        revision: 2,
        complete: true,
        results: [{
          ...exampleRecoveryIdentity(),
          plugin_instance_id: 'plugin_example_metrics',
          status: 'ready',
        }],
      } satisfies PluginRecoverySnapshot);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await vi.advanceTimersByTimeAsync(250);
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 1, 40);

      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);
      expect(pluginLifecycleMocks.recoverEnabled).toHaveBeenCalledTimes(1);
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID.plugin_example_metrics).toBeUndefined();
      expect(pluginCenterViewState.lastProps.canOpenPluginSurfaces).toBe(true);
    } finally {
      dispose();
    }
  }, 10000);

  it('invalidates replaced package recovery without triggering another recovery pass', async () => {
    vi.useFakeTimers();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    let currentProjection = examplePluginProjection('enabled', 'v1');
    pluginLifecycleMocks.loadInventoryProjection.mockImplementation(async () => currentProjection);
    pluginLifecycleMocks.recoverEnabled.mockResolvedValue({
      revision: 1,
      complete: true,
      results: [{
        ...exampleRecoveryIdentity('v1'),
        plugin_instance_id: examplePluginCatalog.pluginInstanceID,
        status: 'ready',
      }],
    } satisfies PluginRecoverySnapshot);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await vi.advanceTimersByTimeAsync(250);
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 1, 40);

      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')), 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')), 40);
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);
      await flushUntil(() => (
        pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID?.[examplePluginCatalog.pluginInstanceID]?.state === 'ready'
      ), 40);
      const recoveryCallsBeforeUpdate = pluginLifecycleMocks.recoverEnabled.mock.calls.length;
      currentProjection = examplePluginProjection('enabled', 'v2');
      await pluginCenterViewState.lastProps.onRefresh();
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length >= 2, 40);
      expect(pluginLifecycleMocks.recoverEnabled).toHaveBeenCalledTimes(recoveryCallsBeforeUpdate);
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID[examplePluginCatalog.pluginInstanceID]).toBeUndefined();
    } finally {
      dispose();
    }
  }, 10000);

  it('keeps plugin surfaces closed, preserves typed recovery guidance, and retries only once', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    pluginLifecycleMocks.recoverEnabled
      .mockResolvedValueOnce({
        revision: 1,
        complete: true,
        results: [{
          ...exampleRecoveryIdentity(),
          plugin_instance_id: 'plugin_example_metrics',
          status: 'failed',
          reason: 'unknown',
          action: 'reinstall',
        }],
      } satisfies PluginRecoverySnapshot)
      .mockResolvedValueOnce({
        revision: 2,
        complete: true,
        results: [{
          ...exampleRecoveryIdentity(),
          plugin_instance_id: 'plugin_example_metrics',
          status: 'ready',
        }],
      } satisfies PluginRecoverySnapshot);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 1, 40);

      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID?.plugin_example_metrics), 40);

      expect(pluginCenterViewState.lastProps.runtimeRecovery).toBeUndefined();
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID.plugin_example_metrics).toEqual({
        state: 'failed',
        error: 'Plugin runtime recovery failed.',
        reason: 'unknown',
        action: 'reinstall',
      });
      expect(pluginCenterViewState.lastProps.canOpenPluginSurfaces).toBe(true);

      pluginCenterViewState.lastProps.onRetryRuntimeRecovery();
      expect(pluginCenterViewState.lastProps.canOpenPluginSurfaces).toBe(true);

      await flushAsync();
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 2, 40);

      expect(pluginLifecycleMocks.recoverEnabled).toHaveBeenCalledTimes(2);
      expect(pluginCenterViewState.lastProps.runtimeRecovery).toBeUndefined();
      expect(pluginCenterViewState.lastProps.canOpenPluginSurfaces).toBe(true);
    } finally {
      dispose();
    }
  }, 10000);

  it('does not let a single-plugin recovery retry from an old session overwrite the replacement session', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    pluginLifecycleMocks.recoverEnabled.mockResolvedValueOnce({
      revision: 1,
      complete: true,
      results: [{
        ...exampleRecoveryIdentity(),
        plugin_instance_id: examplePluginCatalog.pluginInstanceID,
        status: 'failed',
        reason: 'recovery_timeout',
        action: 'retry',
      }],
    } satisfies PluginRecoverySnapshot);
    const retryDeferred = deferred<PluginRecoverySnapshot['results'][number]>();
    const retrySignals: AbortSignal[] = [];
    pluginLifecycleMocks.retryRecovery.mockImplementationOnce((pluginInstanceID: string, options?: { signal?: AbortSignal }) => {
      if (options?.signal) retrySignals.push(options.signal);
      return retryDeferred.promise;
    });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 1, 40);
      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps), 40);
      await flushUntil(() => (
        pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID?.[examplePluginCatalog.pluginInstanceID]?.state === 'failed'
      ), 40);

      pluginCenterViewState.lastProps.onRetryRuntimeRecovery(examplePluginCatalog.pluginInstanceID);
      await flushUntil(() => pluginLifecycleMocks.retryRecovery.mock.calls.length === 1, 40);
      expect(retrySignals).toHaveLength(1);

      publishProtocolSnapshot({
        ...protocolSnapshot,
        state: 'connected',
        currentSession: { id: 'client-replaced-for-retry' },
      });
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 2, 40);
      await flushAsync();
      expect(retrySignals[0]?.aborted).toBe(true);

      retryDeferred.resolve({
        ...exampleRecoveryIdentity(),
        plugin_instance_id: examplePluginCatalog.pluginInstanceID,
        status: 'ready',
      });
      await flushAsync();
      expect(pluginCenterViewState.lastProps.runtimeRecoveryByInstanceID?.[examplePluginCatalog.pluginInstanceID]).toBeUndefined();
    } finally {
      dispose();
    }
  }, 10000);

  it('keeps an unknown-outcome mutation lane closed until local surface invalidation completes', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const unknownOutcome = new Error('plugin mutation outcome is unknown');
    let finishDisposal!: () => void;
    pluginPlatformMocks.coordinator.invalidateAll.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      finishDisposal = () => resolve(undefined);
    }));
    pluginLifecycleMocks.execute.mockImplementationOnce(async () => {
      pluginPlatformMocks.state.onMutationOutcomeUnknown?.();
      throw unknownOutcome;
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')));
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')), 40);
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand), 40);

      let settled = false;
      const command = Promise.resolve(pluginCenterViewState.lastProps.onCommand({
        type: 'disable',
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        expectedManagementRevision: 11,
      }, new AbortController().signal));
      void command.then(() => { settled = true; }, () => { settled = true; });
      await flushAsync();
      expect(pluginPlatformMocks.coordinator.invalidateAll).toHaveBeenCalledTimes(1);
      expect(settled).toBe(false);

      const queuedOpen = pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface',
        pluginID: examplePluginCatalog.pluginID,
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        surfaceID: 'metrics.dashboard',
        expectedManagementRevision: 11,
      }, new AbortController().signal);
      await flushAsync();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();

      finishDisposal();
      await expect(command).rejects.toBe(unknownOutcome);
      await expect(queuedOpen).rejects.toThrow();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  }, 10000);

  it.each(['direct', 'command'])('offers a fresh page session after an unscoped unknown mutation without deleting placement: %s', async (source) => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      const target = projection.items[0].defaultLaunchTarget!;
      await pluginPanelState.lastProps.onOpenPluginSurface(target);
      if (source === 'command') {
        await pluginPanelState.lastProps.onOpenCenter();
        await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand), 60);
        pluginLifecycleMocks.execute.mockImplementationOnce(async () => {
          pluginPlatformMocks.state.onMutationOutcomeUnknown?.();
          throw new PluginPlatformRequestError('PLUGIN_INVALID_REQUEST', 'unscoped outcome', {}, 'unknown');
        });
        await expect(pluginCenterViewState.lastProps.onCommand({ type: 'disable', pluginInstanceID: target.pluginInstanceID,
          expectedManagementRevision: 11 }, new AbortController().signal)).rejects.toThrow('unscoped outcome');
      } else {
        pluginPlatformMocks.state.onMutationOutcomeUnknown?.();
        await flushAsync();
      }
      expect(workbenchPluginSurfaceState.host.resolveSurface(target)).toMatchObject({ target: null, status: 'unknown', action: { label: 'reload' } });
      expect(pluginLayoutMocks.removeWorkbenchPluginWidgets).not.toHaveBeenCalled();
      expect(workbenchPluginSurfaceState.releaseAll).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('keeps durable installation observation alive when Plugin Center closes', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    let currentProjection = examplePluginProjection();
    pluginLifecycleMocks.loadInventoryProjection.mockImplementation(async () => currentProjection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    let finishObservation!: () => void;
    const observationGate = new Promise<void>((resolve) => { finishObservation = resolve; });
    let observationSignal: AbortSignal | undefined;
    const receipt = {
      request_id: 'request-shell-test', inspection_id: 'inspection-shell-test',
      package_sha256: 'sha256:' + 'a'.repeat(64), plugin_id: examplePluginCatalog.pluginID,
      version: '2.0.0', mutation_outcome: 'not_committed',
      execution: { execution_id: 'install_shell_test', plugin_instance_id: examplePluginCatalog.pluginInstanceID,
        kind: 'operation', status: 'running', cursor: 0, cancelable: false,
        created_at: '2026-11-05T08:00:00Z', updated_at: '2026-11-05T08:00:01Z' },
    };
    pluginLifecycleMocks.listInspectedInstalls.mockResolvedValue([receipt] as never);
    pluginLifecycleMocks.listInstallExecutionEvents.mockImplementationOnce(async (...args: any[]) => {
      observationSignal = args[2]?.signal;
      await observationGate;
      return { execution_id: receipt.execution.execution_id, cursor: 0, events: [] };
    });
    pluginLifecycleMocks.getInspectedInstall.mockResolvedValue({ ...receipt, mutation_outcome: 'committed', execution: { ...receipt.execution, status: 'completed' } });
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')), 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')), 40);
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement).click();
      await flushUntil(() => pluginCenterViewState.lastProps?.installOperations?.length === 1, 40);
      expect(pluginCenterViewState.lastProps.installOperations[0]).toMatchObject({ pluginInstanceID: examplePluginCatalog.pluginInstanceID, observation: 'watching' });
      await returnFromPluginPage(host);
      expect(observationSignal?.aborted).toBe(false);
      currentProjection = examplePluginProjection('enabled');
      finishObservation();
      await vi.waitFor(() => expect(pluginCenterViewState.lastProps.installOperations).toHaveLength(0));
      expect(pluginLifecycleMocks.installExternalPackage).not.toHaveBeenCalled();
      expect(pluginLifecycleMocks.execute).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('keeps a successful management mutation ahead of a queued stale Workbench open', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    let finishExecute!: () => void;
    pluginLifecycleMocks.execute.mockImplementationOnce(() => new Promise((resolve) => {
      finishExecute = () => resolve({});
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')));
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')));
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement).click();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand));

      const command = pluginCenterViewState.lastProps.onCommand({
        type: 'disable',
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        expectedManagementRevision: 11,
      }, new AbortController().signal);
      const queuedOpen = pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface',
        pluginID: examplePluginCatalog.pluginID,
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        surfaceID: 'metrics.dashboard',
        expectedManagementRevision: 11,
      }, new AbortController().signal);
      await flushAsync();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();

      pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('disabled'));
      finishExecute();
      await expect(command).resolves.toBeUndefined();
      await expect(queuedOpen).rejects.toThrow();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  }, 10000);

  it('keeps the current management revision openable after a permission grant', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')), 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand));

      await expect(pluginCenterViewState.lastProps.onCommand({
        type: 'grant_permission',
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        permissionID: 'metrics.read',
        expectedPolicyRevision: 7,
        expectedManagementRevision: 11,
        expectedRevokeEpoch: 3,
      }, new AbortController().signal)).resolves.toBeUndefined();

      await expect(pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface',
        pluginID: examplePluginCatalog.pluginID,
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        surfaceID: 'metrics.dashboard',
        expectedManagementRevision: 11,
      }, new AbortController().signal)).resolves.toBeUndefined();
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));
      expect(document.querySelector('[data-plugin-surface-host]')).not.toBeNull();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  }, 10000);

  it('keeps an enable mutation openable when management_revision is unchanged', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection
      .mockResolvedValueOnce(examplePluginProjection('disabled'))
      .mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')), 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand));

      await expect(pluginCenterViewState.lastProps.onCommand({
        type: 'enable',
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        expectedManagementRevision: 11,
      }, new AbortController().signal)).resolves.toBeUndefined();

      await expect(pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface',
        pluginID: examplePluginCatalog.pluginID,
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        surfaceID: 'metrics.dashboard',
        expectedManagementRevision: 11,
      }, new AbortController().signal)).resolves.toBeUndefined();
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));
      expect(document.querySelector('[data-plugin-surface-host]')).not.toBeNull();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  }, 10000);

  it('preserves a plugin window when a lifecycle mutation reports a committed error', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const committedError = new PluginPlatformRequestError(
      'PLUGIN_INVALID_REQUEST',
      'mutation committed but response handling failed',
      {},
      'committed',
    );

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')));
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')));
      await pluginPanelState.lastProps.onOpenPluginSurface(examplePluginProjection('enabled').items[0].defaultLaunchTarget);
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));

      pluginLifecycleMocks.execute.mockRejectedValueOnce(committedError);
      let finishCommittedCleanup!: () => void;
      pluginPlatformMocks.coordinator.invalidatePlugin.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
        finishCommittedCleanup = () => resolve(undefined);
      }));
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')));
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand));
      const inventoryRequestsBeforeCommand = pluginLifecycleMocks.loadInventoryProjection.mock.calls.length;

      const command = pluginCenterViewState.lastProps.onCommand({
        type: 'disable',
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        expectedManagementRevision: 11,
      }, new AbortController().signal);

      const queuedOpen = pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface',
        pluginID: examplePluginCatalog.pluginID,
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        surfaceID: 'metrics.dashboard',
        expectedManagementRevision: 11,
      }, new AbortController().signal);
      await flushAsync();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();

      pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('disabled'));
      finishCommittedCleanup();
      await expect(command).rejects.toBe(committedError);
      await expect(queuedOpen).rejects.toThrow();
      expect(pluginPlatformMocks.coordinator.invalidatePlugin).toHaveBeenCalledWith(examplePluginCatalog.pluginInstanceID);
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));
      expect(document.querySelector('[data-plugin-surface-host]')).not.toBeNull();
      expect(pluginLifecycleMocks.loadInventoryProjection.mock.calls.length).toBeGreaterThan(inventoryRequestsBeforeCommand);
    } finally {
      dispose();
    }
  }, 10000);

  it.each(['committed', 'committed_error', 'unknown', 'not_committed', 'unknown_unresolved'] as const)(
    'removes canvas placements only after uninstall is confirmed: %s', async (outcome) => {
      getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
      window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
      const host = document.createElement('div'); document.body.append(host);
      const { EnvAppShell } = await import('./EnvAppShell');
      const dispose = render(() => <EnvAppShell />, host);
      try {
        await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
        await pluginPanelState.lastProps.onOpenCenter();
        await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand), 60);
        const confirmed = outcome === 'committed' || outcome === 'committed_error' || outcome === 'unknown';
        if (confirmed) pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue({ items: [] });
        if (outcome !== 'committed') pluginLifecycleMocks.execute.mockRejectedValueOnce(new PluginPlatformRequestError(
          'PLUGIN_INVALID_REQUEST', 'uninstall response failed', {}, outcome === 'committed_error' ? 'committed' : outcome === 'unknown_unresolved' ? 'unknown' : outcome,
        ));
        const uninstall = pluginCenterViewState.lastProps.onCommand({ type: 'uninstall', pluginInstanceID: examplePluginCatalog.pluginInstanceID,
          expectedManagementRevision: 11, dataPolicy: 'keep' }, new AbortController().signal);
        if (outcome === 'committed') await expect(uninstall).resolves.toBeUndefined();
        else await expect(uninstall).rejects.toThrow('uninstall response failed');
        if (confirmed) expect(pluginLayoutMocks.removeWorkbenchPluginWidgets).toHaveBeenCalledWith(examplePluginCatalog.pluginInstanceID);
        else expect(pluginLayoutMocks.removeWorkbenchPluginWidgets).not.toHaveBeenCalled();
        expect(workbenchPluginSurfaceState.releaseAll).not.toHaveBeenCalled();
        expect(workbenchPluginSurfaceState.releasePlugin).not.toHaveBeenCalled();
      } finally { dispose(); }
    }, 10000,
  );

  it('closes Plugin Center back to the last normal activity surface', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      (host.querySelector('[data-activity-id="monitor"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => sidebarActiveTabValue === 'monitor');

      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')));

      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-center-view]')));
      expectPluginCenterStandalone(host);
      expect(sidebarActiveTabValue).toBe('plugins');
      expect(host.querySelector('[data-testid="activity-main"]')?.getAttribute('data-active-id')).toBe('monitor');

      host.querySelector<HTMLButtonElement>('button[aria-label="Back to Activity"]')!.click();
      await flushUntil(() => sidebarActiveTabValue === 'monitor');

      await flushUntil(() => !host.querySelector('[data-redeven-plugin-center-page][data-page-visible="true"]'));
      expect(new URL(window.location.href).searchParams.has('settings')).toBe(false);

      const reopenedPluginTrigger = host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null;
      openPluginPanel(reopenedPluginTrigger);
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')));
      expect(host.querySelector('[data-activity-id="plugins"]')?.getAttribute('aria-expanded')).toBe('true');
    } finally {
      dispose();
    }
  }, 10000);

  it('hides disabled plugin panel tiles while keeping Plugin Center management available', async () => {
    const bounds = measurePluginViewport();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('disabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')));
      expect(host.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')).toBeNull();
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-center-view]')));
      await flushUntil(() => pluginCenterViewState.lastProps?.projection?.items?.some((item: any) => (
        item.inventoryKey === 'instance:plugin_example_metrics'
          && item.lifecycleState === 'disabled'
      )));
      expectPluginCenterStandalone(host);
      expect(host.querySelector('[data-testid="settings-page"]')).toBeNull();
      expect(settingsPageState.focusSection).toBeNull();
      expect(sidebarActiveTabValue).toBe('plugins');
      await flushUntil(() => (host.querySelector('[data-plugin-center-view]') as HTMLElement).contains(document.activeElement));
      expect((host.querySelector('[data-plugin-center-view]') as HTMLElement).contains(document.activeElement)).toBe(true);
    } finally {
      bounds.mockRestore();
      dispose();
    }
  }, 10000);

  it('opens an update-available plugin from the panel instead of routing to Plugin Center', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('update_available'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await new Promise((resolve) => setTimeout(resolve, 1500));

      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushAsync();
      await flushUntil(() => host.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')?.getAttribute('data-plugin-panel-action') === 'open_surface', 40);
      const tile = host.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]') as HTMLButtonElement;
      expect(tile.dataset.pluginPanelAction).toBe('open_surface');
      tile.click();
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));

      expect(host.querySelector('[data-plugin-center-view]')).toBeNull();
      expect(document.querySelector('[data-plugin-surface-host]')).toMatchObject({
        dataset: expect.objectContaining({
          pluginInstanceId: examplePluginCatalog.pluginInstanceID,
          surfaceId: 'metrics.dashboard',
        }),
      });
    } finally {
      dispose();
    }
  }, 10000);

  it.each([{ mode: 'activity', isMobile: false }, { mode: 'activity', isMobile: true }, { mode: 'workbench', isMobile: false }])('retains Plugin Center when opening and closing windows: $mode mobile=$isMobile', async ({ mode, isMobile }) => {
    layoutIsMobile = isMobile;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', mode);
    const host = document.createElement('div');
    document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      await pluginPanelState.lastProps.onOpenPluginDetails('instance:plugin_example_metrics');
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand));
      const center = host.querySelector('[data-plugin-center-view]');
      const target = examplePluginProjection('enabled').items[0].defaultLaunchTarget!;
      const open = () => pluginCenterViewState.lastProps.onCommand({ type: 'open_surface', ...target }, new AbortController().signal);
      const expectCenter = () => {
        expect(sidebarActiveTabValue).toBe(mode === 'activity' ? 'plugins' : 'terminal');
        expect(host.querySelector('[data-plugin-center-view]')).toBe(center);
        expect(pluginCenterViewState.lastProps.visible).toBe(true);
        expect(pluginCenterViewState.lastProps.selectedInventoryKey).toBe('instance:plugin_example_metrics');
        expectPluginCenterStandalone(host);
        expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
      };
      await expect(pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface', ...target, expectedManagementRevision: 10,
      }, new AbortController().signal)).rejects.toThrow();
      expectCenter();
      expect(host.querySelector('[data-placement="activity"]')).toBeNull();
      await open();
      await flushUntil(() => Boolean(host.querySelector('[data-placement="activity"]')));
      expectCenter();
      const surface = host.querySelector('[data-placement="activity"]')!;
      const frame = surface.querySelector('iframe');
      const instanceID = pluginSurfaceFrameState.lastProps.instanceID;
      const focusRequest = pluginSurfaceFrameState.lastProps.focusRequest;
      await pluginPanelState.lastProps.onOpenPluginDetails('instance:plugin_example_metrics');
      await flushUntil(() => Boolean(host.querySelector('[data-redeven-plugin-center-page][data-page-visible="true"]')));
      expectCenter();
      await open();
      expectCenter();
      expect(host.querySelectorAll('[data-placement="activity"]')).toHaveLength(1);
      expect(surface.querySelector('iframe')).toBe(frame);
      expect(pluginSurfaceFrameState.lastProps.instanceID).toBe(instanceID);
      expect(pluginSurfaceFrameState.lastProps.focusRequest).toBeGreaterThan(focusRequest);
      const background = host.querySelector<HTMLElement>('[data-env-shell-background]')!;
      expect(Boolean(background.inert)).toBe(isMobile);
      host.querySelector<HTMLButtonElement>('[aria-label="Close Plugin Surface"]')!.click();
      await flushUntil(() => !host.querySelector('[data-placement="activity"]'));
      expectCenter();
      expect(background.inert).toBe(false);
      await pluginPanelState.lastProps.onOpenPluginDetails('instance:plugin_example_metrics');
      await flushUntil(() => Boolean(host.querySelector('[data-redeven-plugin-center-page][data-page-visible="true"]')));
      expectCenter();
      await open();
      expectCenter();
      expect(pluginSurfaceFrameState.lastProps.instanceID).not.toBe(instanceID);
    } finally { dispose(); }
  }, 10000);

  it.each(['activity', 'workbench'] as const)('isolates Center launcher windows from ordinary slots and retains them under Settings in %s', async mode => {
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', mode);
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const release = deferred<void>();
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.action === 'open_surface'), 80);
      const launch = () => pluginPanelState.lastProps.onOpenPluginSurface(projection.items[0].defaultLaunchTarget);
      await launch();
      if (mode === 'activity') await flushUntil(() => Boolean(pluginSurfaceFrameState.lastProps));
      const ordinary = mode === 'activity' ? pluginSurfaceFrameState.lastProps : undefined;
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps));
      await launch();
      await flushUntil(() => Boolean(pluginSurfaceFrameState.lastProps) && pluginSurfaceFrameState.lastProps !== ordinary);
      const centerWindow = pluginSurfaceFrameState.lastProps;
      expect(centerWindow.visible).toBe(true);
      expect(ordinary?.visible ?? false).toBe(false);
      expect(workbenchPluginSurfaceState.open).toHaveBeenCalledTimes(mode === 'workbench' ? 1 : 0);
      await launch();
      expect(pluginSurfaceFrameState.lastProps).toBe(centerWindow);
      const closing = centerWindow.serializeClose(async () => {
        await release.promise;
        centerWindow.onClosed(centerWindow.instanceID);
      });
      const opening = launch();
      host.querySelector<HTMLButtonElement>('[data-testid="mock-open-flower-settings"]')!.click();
      await flushUntil(() => Boolean(document.querySelector('.redeven-unified-settings-dialog')));
      release.resolve();
      await Promise.all([closing, opening]);
      await flushUntil(() => pluginSurfaceFrameState.lastProps !== centerWindow);
      const replacement = pluginSurfaceFrameState.lastProps;
      expect(replacement.visible).toBe(false);
      expect(document.querySelector('.redeven-unified-settings-dialog')).not.toBeNull();
      host.querySelector<HTMLButtonElement>('[data-testid="mock-back-to-flower"]')!.click();
      await flushUntil(() => pluginCenterViewState.lastProps.visible);
      expect(replacement.visible).toBe(true);
      await returnFromPluginPage(host);
      expect(replacement.visible).toBe(false);
      expect(ordinary?.visible ?? true).toBe(true);
      await pluginPanelState.lastProps.onOpenCenter();
      expect(replacement.visible).toBe(true);
      expect(pluginSurfaceFrameState.propsByInstanceID.get(replacement.instanceID)).toBe(replacement);
    } finally { release.resolve(); dispose(); }
  }, 15000);

  it('does not let a queued pinned-page click dismiss a subsequently reopened Center', async () => {
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const release = deferred<void>();
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.action === 'open_surface'), 80);
      await pluginPanelState.lastProps.onSetPluginPin('activity', 'instance:plugin_example_metrics', true);
      const activityID = 'redeven.plugin.activity:instance%3Aplugin_example_metrics';
      await flushUntil(() => Boolean(findActivityButton(host, activityID)));
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps));
      await pluginPanelState.lastProps.onOpenPluginSurface(projection.items[0].defaultLaunchTarget);
      await flushUntil(() => Boolean(pluginSurfaceFrameState.lastProps));
      const centerWindow = pluginSurfaceFrameState.lastProps;
      const closing = centerWindow.serializeClose(async () => {
        await release.promise;
        centerWindow.onClosed(centerWindow.instanceID);
      });
      findActivityButton(host, activityID)!.click();
      await pluginPanelState.lastProps.onOpenCenter();
      release.resolve();
      await closing;
      await flushUntil(() => host.querySelector('[data-testid="activity-main"]')?.getAttribute('data-active-id') === activityID);
      expect(sidebarActiveTabValue).toBe('plugins');
      expect(pluginCenterViewState.lastProps.visible).toBe(true);
    } finally { release.resolve(); dispose(); }
  }, 15000);

  it('opens from Plugin Center without navigating to or replacing a retained pinned page', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      await pluginPanelState.lastProps.onSetPluginPin('activity', 'instance:plugin_example_metrics', true);
      const activityID = 'redeven.plugin.activity:instance%3Aplugin_example_metrics';
      await flushUntil(() => Boolean(findActivityButton(host, activityID)), 60);
      findActivityButton(host, activityID)!.click();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-plugin-surface-page]')), 60);
      const page = host.querySelector('[data-activity-plugin-surface-page]')!;
      const frame = page.querySelector('iframe');
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand));
      await pluginCenterViewState.lastProps.onCommand({ type: 'open_surface', ...examplePluginProjection('enabled').items[0].defaultLaunchTarget }, new AbortController().signal);
      expect(sidebarActiveTabValue).toBe('plugins');
      expect(host.querySelector('[data-testid="activity-main"]')?.getAttribute('data-active-id')).toBe(activityID);
      await flushUntil(() => Boolean(host.querySelector('[data-placement="activity"]')));
      expect(host.querySelectorAll('[data-placement="activity"]')).toHaveLength(1);
      expect(host.querySelector('[data-activity-plugin-surface-page]')).toBe(page);
      expect(page.querySelector('iframe')).toBe(frame);
      expect(activityPluginPageState.closeCalls).toBe(0);
      host.querySelector<HTMLButtonElement>('[aria-label="Close Plugin Surface"]')!.click();
      await flushUntil(() => !host.querySelector('[data-placement="activity"]'));
      expect(sidebarActiveTabValue).toBe('plugins');
      findActivityButton(host, activityID)!.click();
      await flushUntil(() => sidebarActiveTabValue === activityID);
      expect(host.querySelector('[data-activity-plugin-surface-page]')).toBe(page);
      expect(page.querySelector('iframe')).toBe(frame);
      expect(activityPluginPageState.closeCalls).toBe(0);
    } finally { dispose(); }
  }, 10000);

  it.each(['none', 'center', 'settings', 'activity'] as const)('keeps later navigation intact when ordinary Workbench placement completes: %s', async destination => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const placement = deferred<undefined>();
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      const target = examplePluginProjection('enabled').items[0].defaultLaunchTarget!;
      const open = () => pluginPanelState.lastProps.onOpenPluginSurface(target);
      workbenchPluginSurfaceState.open.mockRejectedValueOnce(new Error('Placement unavailable'));
      await open();
      expect(notificationErrorMock).toHaveBeenCalledTimes(1);
      workbenchPluginSurfaceState.open.mockReturnValueOnce(placement.promise);
      const opening = open();
      await flushUntil(() => workbenchPluginSurfaceState.open.mock.calls.length === 2);
      expect(workbenchPluginSurfaceState.focus).not.toHaveBeenCalled();
      if (destination === 'center') await pluginPanelState.lastProps.onOpenCenter();
      if (destination === 'settings') {
        host.querySelector<HTMLButtonElement>('[data-testid="mock-open-flower-settings"]')!.click();
        await flushUntil(() => Boolean(document.querySelector('.redeven-unified-settings-dialog')));
      }
      if (destination === 'activity') {
        findButtonByText(host, 'Activity')!.click();
        await flushUntil(() => window.localStorage.getItem('redeven_envapp_desktop_view_mode') === 'activity');
      }
      placement.resolve(undefined);
      await opening; await flushAsync();
      if (destination === 'none') expect(workbenchPluginSurfaceState.focus).toHaveBeenCalledExactlyOnceWith(target);
      else expect(workbenchPluginSurfaceState.focus).not.toHaveBeenCalled();
      if (destination === 'center') expect(pluginCenterViewState.lastProps.visible).toBe(true);
      if (destination === 'settings') expect(document.querySelector('.redeven-unified-settings-dialog')).not.toBeNull();
      expect(workbenchPluginSurfaceState.open).toHaveBeenLastCalledWith(target);
      expect(host.querySelector('[data-placement="activity"]')).toBeNull();
      expect(window.localStorage.getItem('redeven_envapp_desktop_view_mode')).toBe(destination === 'activity' ? 'activity' : 'workbench');
    } finally { placement.resolve(undefined); dispose(); }
  }, 10000);

  it.each(['files', 'workbench'] as const)('does not undo navigation to %s when a Plugin Center open waits for closure', async (destination) => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const release = deferred<void>();
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand));
      const open = () => pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface', ...examplePluginProjection('enabled').items[0].defaultLaunchTarget,
      }, new AbortController().signal);
      await open();
      await flushUntil(() => Boolean(pluginSurfaceFrameState.lastProps));
      const first = pluginSurfaceFrameState.lastProps;
      const closing = first.serializeClose(async () => {
        await release.promise;
        first.onClosed(first.instanceID);
      });
      const opening = open();
      if (destination === 'files') {
        findActivityButton(host, 'files')!.click();
        await flushUntil(() => sidebarActiveTabValue === 'files');
      } else {
        findButtonByText(host, 'Workbench')!.click();
        await flushUntil(() => window.localStorage.getItem('redeven_envapp_desktop_view_mode') === 'workbench');
      }
      const selectedTab = sidebarActiveTabValue;
      release.resolve(undefined);
      await Promise.all([closing, opening]);
      await flushUntil(() => pluginSurfaceFrameState.lastProps.instanceID !== first.instanceID);
      expect(sidebarActiveTabValue).toBe(selectedTab);
      expect(window.localStorage.getItem('redeven_envapp_desktop_view_mode')).toBe(destination === 'files' ? 'activity' : 'workbench');
      expect(host.querySelectorAll('[data-placement="activity"]')).toHaveLength(1);
      expect(pluginSurfaceFrameState.lastProps.visible).toBe(destination === 'workbench');
      expect(pluginCenterViewState.lastProps.visible).toBe(destination === 'workbench');
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
    } finally { release.resolve(undefined); dispose(); }
  }, 10000);

  it('opens enabled plugin panel tiles in a root-level Activity floating window', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')));
      await pluginPanelState.lastProps.onOpenPluginSurface(examplePluginProjection('enabled').items[0].defaultLaunchTarget);
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));
      await flushUntil(() => (
        document.querySelector('[data-plugin-surface-host]')?.getAttribute('data-plugin-id') === 'github.repo.1289352675.metrics'
      ));

      const surfaceHost = document.querySelector('[data-plugin-surface-host]');
      const main = host.querySelector('[data-floe-shell-slot="main"]');
      expect(surfaceHost).toBeTruthy();
      expect(main?.contains(surfaceHost)).toBe(false);
      expect(surfaceHost).toMatchObject({
        dataset: expect.objectContaining({
          pluginId: examplePluginCatalog.pluginID,
          pluginInstanceId: examplePluginCatalog.pluginInstanceID,
          surfaceId: 'metrics.dashboard',
          managementRevision: '11',
          visible: 'true',
        }),
      });
      expect(pluginSurfaceFrameState.lastProps?.target).toEqual({
        pluginID: examplePluginCatalog.pluginID,
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        surfaceID: 'metrics.dashboard',
        displayName: examplePluginCatalog.displayName,
        expectedManagementRevision: 11,
      });
      expect(pluginSurfaceFrameState.lastProps?.coordinator).toMatchObject({
        open: expect.any(Function),
        setVisible: expect.any(Function),
        fail: expect.any(Function),
        release: expect.any(Function),
        invalidatePlugin: expect.any(Function),
        closeAll: expect.any(Function),
      });
      expect(pluginSurfaceFrameState.lastProps?.confirmationQueue).toMatchObject({
        createHandler: expect.any(Function),
        cancelOwner: expect.any(Function),
      });
      expect(pluginSurfaceFrameState.lastProps?.onRetirementError).toEqual(expect.any(Function));
      expect(pluginLifecycleMocks.execute).not.toHaveBeenCalled();
      expect(host.querySelector('[data-plugin-center-view]')).toBeNull();
      expect(host.querySelector('[data-testid="settings-page"]')).toBeNull();
      expect(settingsPageState.focusSection).toBeNull();
      expect(sidebarActiveTabValue).toBe('terminal');

      const firstInstanceID = pluginSurfaceFrameState.lastProps.instanceID;
      const revisionTwelveProjection = examplePluginProjection('enabled');
      revisionTwelveProjection.items[0] = {
        ...revisionTwelveProjection.items[0],
        managementRevision: 12,
        defaultLaunchTarget: {
          ...revisionTwelveProjection.items[0].defaultLaunchTarget!,
          expectedManagementRevision: 12,
        },
      };
      pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(revisionTwelveProjection);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onRefresh));
      await pluginCenterViewState.lastProps.onRefresh();
      await returnFromPluginPage(host);
      await pluginPanelState.lastProps.onOpenPluginSurface({
        ...revisionTwelveProjection.items[0].defaultLaunchTarget,
      });
      await flushUntil(() => (
        document.querySelector('[data-plugin-surface-host]')?.getAttribute('data-management-revision') === '12'
      ));
      expect(pluginSurfaceFrameState.lastProps.instanceID).toBe(firstInstanceID);

      const refreshedProps = pluginSurfaceFrameState.lastProps;
      let finishUserClose!: () => void;
      const pendingUserClose = refreshedProps.serializeClose(() => new Promise<void>((resolve) => {
        finishUserClose = () => {
          refreshedProps.onClosed(refreshedProps.instanceID);
          resolve();
        };
      }));
      const queuedReopen = pluginPanelState.lastProps.onOpenPluginSurface({
        ...examplePluginProjection('enabled').items[0].defaultLaunchTarget,
        expectedManagementRevision: 12,
      });
      await flushAsync();
      expect(pluginSurfaceFrameState.lastProps.instanceID).toBe(refreshedProps.instanceID);
      finishUserClose();
      await Promise.all([pendingUserClose, queuedReopen]);
      await flushUntil(() => pluginSurfaceFrameState.lastProps.instanceID !== refreshedProps.instanceID);

      (host.querySelector('[aria-label="Close Plugin Surface"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => !host.querySelector('[data-plugin-surface-host]'));
      expect(host.querySelector('[data-plugin-surface-host]')).toBeNull();
      expect(sidebarActiveTabValue).toBe('terminal');
    } finally {
      dispose();
    }
  }, 10000);

  it.each([false, true])('leads Activity with Flower, Files, and Terminal and appends desktop pins after the Plugin Panel: mobile=%s', async (isMobile) => {
    layoutIsMobile = isMobile;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = activityPluginProjection(2);
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const pinOrder = [projection.items[1].inventoryKey, projection.items[0].inventoryKey];
    const restoredPins = JSON.stringify({
      schemaVersion: 2,
      activityInventoryKeys: pinOrder,
      workbenchInventoryKeys: [],
    });
    window.localStorage.setItem('redeven.plugin-dock-pins:default', restoredPins);
    window.localStorage.setItem('redeven.plugin-dock-pins:env_local', restoredPins);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      const pinnedIDs = pinOrder.map((inventoryKey) => (
        `redeven.plugin.activity:${encodeURIComponent(inventoryKey)}`
      ));
      await flushUntil(() => activityItemsState.items.some((item) => item.id === 'ai')
        && activityItemsState.items.some((item) => item.id === (isMobile ? 'tessiven' : 'activity-more'))
        && (isMobile || activityItemsState.items.some((item) => item.id === pinnedIDs[1])), 60);

      expect(activityItemsState.items.map((item) => item.id)).toEqual([
        'ai',
        'files',
        'terminal',
        'monitor',
        ...(isMobile ? ['codespaces'] : []),
        'ports',
        'applications',
        ...(isMobile ? ['containers', 'tessiven'] : []),
        'automation',
        'plugins',
        ...(isMobile ? [] : [...pinnedIDs, 'activity-more']),
      ]);
    } finally {
      dispose();
    }
  }, 10000);

  it('places Service Canvas before the Plugin Panel in Activity without a shell sidebar', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    window.localStorage.setItem('redeven.navigation-placement:env_local', JSON.stringify({ version: 1, activity: { hidden: [] } }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => activityItemsState.items.some((item) => item.id === 'tessiven'));
      const items = activityItemsState.items.map((item) => item.id);
      expect(items.slice(-3)).toEqual(['tessiven', 'automation', 'plugins']);
      expect(host.querySelector('[aria-label="Tessiven"]')).toBeNull();

      (host.querySelector('[data-activity-id="tessiven"]') as HTMLButtonElement).click();
      await flushUntil(() => host.querySelector('[data-testid="activity-main"]')?.getAttribute('data-active-id') === 'tessiven');
      expect(host.querySelector('[data-testid="shell-sidebar"]')).toBeNull();
      expect(registeredComponentsState.components.some((component) => component.id === 'tessiven')).toBe(true);
      expect(sidebarActiveTabValue).toBe('tessiven');
    } finally {
      dispose();
    }
  }, 10000);

  it.each([true, false])('opens Service Canvas from the trailing Dock actions with browser popup allowed=%s', async (allowed) => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const pluginInventoryKey = 'instance:plugin_example_metrics';
    const workbenchPins = JSON.stringify({
      schemaVersion: 2,
      activityInventoryKeys: [],
      workbenchInventoryKeys: [pluginInventoryKey],
    });
    window.localStorage.setItem('redeven.plugin-dock-pins:default', workbenchPins);
    window.localStorage.setItem('redeven.plugin-dock-pins:env_local', workbenchPins);
    const popup = { focus: vi.fn() } as unknown as Window;
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(allowed ? popup : null);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => Boolean(host.querySelector('[data-workbench-dock-action="tessiven"]')));
      const dockActions = [...host.querySelectorAll<HTMLElement>('[data-workbench-dock-action]')].map((item) => item.dataset.workbenchDockAction);
      const dockItems = [...host.querySelectorAll<HTMLElement>('[data-workbench-dock-item]')].map((item) => item.dataset.workbenchDockItem);
      expect(dockActions).toEqual(['tessiven', 'plugins']);
      for (const action of host.querySelectorAll<HTMLElement>('[data-workbench-dock-action]')) {
        expect(action.dataset.workbenchDockPlacement).toBe('after-components');
      }
      expect(dockItems).toEqual([pluginInventoryKey]);
      expect(host.querySelector('[data-workbench-icon="service-canvas"]')).not.toBeNull();

      (host.querySelector('[data-workbench-dock-action="tessiven"]') as HTMLButtonElement).click();
      expect(openWindow).toHaveBeenCalledWith(
        expect.stringContaining('surface=tessiven'),
        'redeven-service-canvas-env_local',
        'popup',
      );
      expect(openWindow.mock.calls[0][0]).toEqual(expect.stringContaining('window=service-canvas'));
      expect(popup.focus).toHaveBeenCalledTimes(allowed ? 1 : 0);
      expect(notificationErrorMock).toHaveBeenCalledTimes(allowed ? 0 : 1);
    } finally {
      dispose();
    }
  }, 10000);

  it.each(['success', 'refused', 'rejected'] as const)('uses the Desktop Service Canvas result for %s without a browser popup', async (result) => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const openServiceCanvasWindow = vi.fn().mockResolvedValue({ ok: result === 'success' });
    if (result === 'rejected') openServiceCanvasWindow.mockRejectedValue(new Error('Native window unavailable'));
    window.redevenDesktopShell = { openServiceCanvasWindow };
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(null);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(host.querySelector('[data-workbench-dock-action="tessiven"]')));
      (host.querySelector('[data-workbench-dock-action="tessiven"]') as HTMLButtonElement).click();
      await flushUntil(() => openServiceCanvasWindow.mock.calls.length === 1);
      expect(openServiceCanvasWindow).toHaveBeenCalledWith({});
      if (result !== 'success') await flushUntil(() => notificationErrorMock.mock.calls.length === 1);
      expect(notificationErrorMock).toHaveBeenCalledTimes(result === 'success' ? 0 : 1);
      expect(openWindow).not.toHaveBeenCalled();
    } finally {
      dispose();
      delete window.redevenDesktopShell;
    }
  }, 10000);

  it('mounts the standalone file preview after authorization without the main shell', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.history.replaceState({}, '', '/?window=file-preview&path=%2Fa.html');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell standaloneFilePreview />, host);
    try {
      await flushUntil(() => Boolean(host.querySelector('[data-testid="standalone-preview"]')));
      expect(host.querySelector('[data-env-file-preview-window]')).not.toBeNull();
      expect(host.querySelector('[data-testid="shell-sidebar"]')).toBeNull();
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeNull();
      expect(host.querySelector('[data-testid="tessiven-page"]')).toBeNull();
      expect(commandState.commands.map(command => command.id)).toEqual(['redeven.askFlower']);
      (host.querySelector('[data-testid="preview-ask"]') as HTMLButtonElement).click();
      await flushUntil(() => host.querySelector('[data-testid="flower-launcher"]')?.getAttribute('data-open') === 'true');
      expect(JSON.parse(host.querySelector('[data-testid="flower-launcher"]')!.getAttribute('data-intent')!).context_items)
        .toEqual([{ kind: 'file_path', path: '/a.html', is_directory: false }]);
      expect(host.querySelector('[data-testid="standalone-preview"]')).not.toBeNull();
      (host.querySelector('[data-testid="preview-conversation"]') as HTMLButtonElement).click();
      await flushUntil(() => Boolean(host.querySelector('[data-testid="ai-page"]')));
      expect(host.querySelectorAll('[data-testid="ai-page"]')).toHaveLength(1);
      expect(host.querySelector('[data-testid="shell-sidebar"]')).toBeNull();
      const settingsBefore = host.querySelector('[data-testid="preview-settings-seq"]')!.textContent;
      (host.querySelector('[data-testid="preview-settings"]') as HTMLButtonElement).click();
      expect(host.querySelector('[data-testid="preview-settings-seq"]')!.textContent).not.toBe(settingsBefore);
      await flushUntil(() => Boolean(host.querySelector('.redeven-unified-settings-dialog')));
      expect(host.querySelectorAll('.redeven-unified-settings-dialog')).toHaveLength(1);
      expect(window.location.search).toBe('?window=file-preview&path=%2Fa.html&settings=ai');
      expect(host.querySelector('[data-testid="standalone-preview"]')).not.toBeNull();
    } finally { dispose(); window.history.replaceState({}, '', '/'); }
  }, 10000);

  it('keeps standalone file previews behind access approval', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: false });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: false });
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell standaloneFilePreview />, host);
    try {
      await flushUntil(() => Boolean(host.querySelector('[data-env-file-preview-window]')));
      expect(host.querySelector('[data-testid="standalone-preview"]')).toBeNull();
      expect(host.querySelector('[data-env-file-preview-window]')?.getAttribute('data-env-file-preview-ready')).toBe('false');
    } finally { dispose(); }
  }, 10000);

  it('shows initial connection recovery in a standalone file preview', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    connectMock.mockRejectedValueOnce(new Error('agent_offline'));
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell standaloneFilePreview />, host);
    try {
      await flushUntil(() => Boolean(host.querySelector('[data-testid="connection-recovery-view"]')));
      expect(host.querySelector('[data-testid="standalone-preview"]')).toBeNull();
    } finally { dispose(); }
  }, 10000);

  it('renders the standalone Service Canvas window without the Env App shell', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.history.replaceState({}, '', '/?surface=tessiven&window=service-canvas');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell standaloneTessiven />, host);

    try {
      await flushUntil(() => host.querySelector('[data-env-service-canvas-window]')?.getAttribute('data-env-service-canvas-ready') === 'true');
      expect(host.querySelector('[data-testid="tessiven-page"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="tessiven-page"]')?.getAttribute('data-standalone')).toBe('true');
      expect(host.querySelector('[data-testid="shell-sidebar"]')).toBeNull();
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeNull();
      expect(host.querySelector('[data-activity-id]')).toBeNull();
    } finally {
      dispose();
      window.history.replaceState({}, '', '/');
    }
  }, 10000);

  it('waits for the first authorized session before mounting a standalone canvas and preserves it during recovery', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const ready = deferred<void>();
    connectMock.mockImplementationOnce(async () => {
      publishProtocolSnapshot({ state: 'connecting', attempt: 1 });
      await ready.promise;
      publishProtocolConnected();
    });
    window.history.replaceState({}, '', '/?surface=tessiven&window=service-canvas&canvas=commerce&version=1');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell standaloneTessiven />, host);
    try {
      await flushUntil(() => connectMock.mock.calls.length > 0);
      expect(host.querySelector('[data-testid="tessiven-page"]')).toBeNull();
      expect(host.querySelector('[data-env-service-canvas-window]')?.getAttribute('data-env-service-canvas-ready')).toBe('false');
      ready.resolve(undefined);
      await flushUntil(() => Boolean(host.querySelector('[data-testid="tessiven-page"]')));
      const canvas = host.querySelector('[data-testid="tessiven-page"]');
      publishProtocolWaiting(new Error('Runtime is temporarily unavailable'));
      await flushAsync();
      expect(host.querySelector('[data-testid="tessiven-page"]')).toBe(canvas);
    } finally {
      ready.resolve(undefined);
      dispose();
      window.history.replaceState({}, '', '/');
    }
  }, 10000);

  it('shows session recovery when a standalone canvas cannot establish its first connection', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    connectMock.mockRejectedValueOnce(new Error('agent_offline'));
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell standaloneTessiven />, host);
    try {
      await flushUntil(() => Boolean(host.querySelector('[data-testid="connection-recovery-view"]')));
      expect(host.querySelector('[data-testid="tessiven-page"]')).toBeNull();
    } finally {
      dispose();
    }
  }, 10000);

  it.each(['restore', 'removed', 'unpinned', 'missing-surface', 'denied', 'offline', 'user-navigation', 'plugin-center'] as const)(
    'validates a saved dynamic Activity page: %s', async scenario => {
      getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
      const { createActivityNavigation, PENDING_ACTIVITY_PLUGIN_ID } = await import('./services/activityNavigation');
      const navigation = createActivityNavigation();
      navigation.commit({ kind: 'builtin', page: 'ports' });
      const target = examplePluginProjection('enabled').items[0].defaultLaunchTarget!;
      navigation.commit({ kind: 'plugin', pluginInstanceID: target.pluginInstanceID, pluginID: target.pluginID, surfaceID: scenario === 'missing-surface' ? 'removed' : target.surfaceID });
      const stored = window.localStorage.getItem(navigation.key);
      const pins = JSON.stringify({ schemaVersion: 2, activityInventoryKeys: scenario === 'unpinned' ? [] : ['instance:plugin_example_metrics'], workbenchInventoryKeys: [] });
      window.localStorage.setItem('redeven.plugin-dock-pins:default', pins);
      window.localStorage.setItem('redeven.plugin-dock-pins:env_local', pins);
      let resolve!: (value: any) => void;
      let reject!: (error: Error) => void;
      const inventory = new Promise((done, fail) => { resolve = done; reject = fail; });
      pluginLifecycleMocks.loadInventoryProjection.mockReturnValue(inventory);
      if (scenario === 'denied') getEnvironmentMock.mockResolvedValue({ public_id: 'env_local', permissions: { can_read: false } });
      const host = document.createElement('div'); document.body.append(host);
      const { EnvAppShell } = await import('./EnvAppShell');
      const dispose = render(() => <EnvAppShell />, host);
      try {
        expect(sidebarActiveTabValue).toBe(PENDING_ACTIVITY_PLUGIN_ID);
        if (scenario !== 'denied') {
          await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length > 0, 60);
          expect(sidebarActiveTabValue).toBe(PENDING_ACTIVITY_PLUGIN_ID);
          expect(window.localStorage.getItem(navigation.key)).toBe(stored);
        }
        if (scenario === 'user-navigation') findActivityButton(host, 'files')!.click();
        if (scenario === 'plugin-center') {
          await pluginPanelState.lastProps.onOpenCenter();
          await flushUntil(() => Boolean(pluginCenterViewState.lastProps));
        }
        if (scenario === 'offline') reject(new Error('Inventory offline'));
        else resolve(scenario === 'removed' ? { ...examplePluginProjection('enabled'), items: [] } : examplePluginProjection('enabled'));
        const expected = scenario === 'restore' || scenario === 'plugin-center' ? 'redeven.plugin.activity:instance%3Aplugin_example_metrics' : scenario === 'user-navigation' ? 'files' : 'ports';
        await flushUntil(() => sidebarActiveTabValue === (scenario === 'plugin-center' ? 'plugins' : expected), 100);
        if (scenario === 'plugin-center') expect(pluginCenterViewState.lastProps.visible).toBe(true);
        if (scenario === 'restore' || scenario === 'plugin-center') {
          await flushUntil(() => Boolean(host.querySelector('[data-activity-plugin-surface-page]')), 60);
          expect(JSON.parse(window.localStorage.getItem(navigation.key)!).target).toEqual({ kind: 'plugin', pluginInstanceID: target.pluginInstanceID, pluginID: target.pluginID, surfaceID: target.surfaceID });
        } else if (scenario === 'offline') expect(window.localStorage.getItem(navigation.key)).toBe(stored);
        else expect(JSON.parse(window.localStorage.getItem(navigation.key)!).target).toEqual({ kind: 'builtin', page: expected });
      } finally { resolve(examplePluginProjection('enabled')); dispose(); }
    },
  );

  it.each(['cold-pin', 'same-pin', 'other-pin', 'unpinned', 'pin-after-window'] as const)(
    'resolves launcher placement from Activity pins and retains the current page: %s', async scenario => {
      getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
      const inventory = activityPluginProjection(2);
      pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(inventory);
      const [first, second] = inventory.items;
      const activityID = (key: string) => `redeven.plugin.activity:${encodeURIComponent(key)}`;
      const host = document.createElement('div'); document.body.append(host);
      const { EnvAppShell } = await import('./EnvAppShell');
      const dispose = render(() => <EnvAppShell />, host);
      try {
        await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.filter((tile: any) => tile.kind === 'plugin').length === 2, 80);
        if (scenario === 'pin-after-window') {
          await pluginPanelState.lastProps.onOpenPluginSurface(first.defaultLaunchTarget);
          await flushUntil(() => Boolean(pluginSurfaceFrameState.lastProps));
        }
        await pluginPanelState.lastProps.onSetPluginPin('activity', first.inventoryKey, true);
        if (scenario === 'other-pin') await pluginPanelState.lastProps.onSetPluginPin('activity', second.inventoryKey, true);
        await flushUntil(() => Boolean(findActivityButton(host, activityID(first.inventoryKey))), 60);
        if (scenario !== 'cold-pin') {
          findActivityButton(host, activityID(first.inventoryKey))!.click();
          await flushUntil(() => sidebarActiveTabValue === activityID(first.inventoryKey), 60);
        }
        const firstPage = host.querySelector('[data-activity-plugin-surface-page]');
        const target = scenario === 'other-pin' || scenario === 'unpinned' ? second : first;
        await pluginPanelState.lastProps.onOpenPluginSurface(target.defaultLaunchTarget);
        await flushAsync();
        expect(sidebarActiveTabValue).toBe(activityID(scenario === 'unpinned' ? first.inventoryKey : target.inventoryKey));
        expect(activityPluginPageState.closeCalls).toBe(0);
        if (firstPage) expect(firstPage.isConnected).toBe(true);
        if (scenario === 'unpinned') {
          expect(pluginSurfaceFrameState.lastProps.target.pluginInstanceID).toBe(second.pluginInstanceID);
          expect(pluginSurfaceFrameState.lastProps.visible).toBe(true);
          pluginSurfaceFrameState.lastProps.onClosed(pluginSurfaceFrameState.lastProps.instanceID);
          await flushAsync();
          expect(sidebarActiveTabValue).toBe(activityID(first.inventoryKey));
        } else if (scenario === 'pin-after-window') {
          expect(pluginSurfaceFrameState.propsByInstanceID.size).toBe(1);
          expect(pluginSurfaceFrameState.lastProps.visible).toBe(false);
          findActivityButton(host, 'files')!.click();
          await flushAsync();
          expect(pluginSurfaceFrameState.lastProps.visible).toBe(true);
        } else expect(host.querySelector('[data-placement="activity"]')).toBeNull();
      } finally { dispose(); }
    }, 15000,
  );

  it.each(['panel', 'sidebar'].flatMap(entry => ['files', 'roundtrip', 'another-pin'].map(destination => ({ entry, destination }))))('respects later $destination navigation when a $entry pinned open waits in the placement queue', async ({ entry, destination }) => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const inventory = activityPluginProjection(2);
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(inventory);
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const release = deferred<void>();
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.filter((tile: any) => tile.kind === 'plugin').length === 2, 80);
      await pluginPanelState.lastProps.onSetPluginPin('activity', inventory.items[0].inventoryKey, true);
      await pluginPanelState.lastProps.onOpenPluginSurface(inventory.items[1].defaultLaunchTarget);
      await flushUntil(() => Boolean(pluginSurfaceFrameState.lastProps));
      const window = pluginSurfaceFrameState.lastProps;
      const closing = window.serializeClose(async () => { await release.promise; window.onClosed(window.instanceID); });
      const opening = entry === 'panel' ? pluginPanelState.lastProps.onOpenPluginSurface(inventory.items[0].defaultLaunchTarget)
        : findActivityButton(host, `redeven.plugin.activity:${encodeURIComponent(inventory.items[0].inventoryKey)}`)!.click();
      let latest: unknown;
      if (destination !== 'another-pin') {
        findActivityButton(host, 'files')!.click();
        await flushUntil(() => sidebarActiveTabValue === 'files');
        if (destination === 'roundtrip') {
          findActivityButton(host, 'terminal')!.click();
          await flushUntil(() => sidebarActiveTabValue === 'terminal');
        }
      } else {
        await pluginPanelState.lastProps.onSetPluginPin('activity', inventory.items[1].inventoryKey, true);
        latest = entry === 'panel' ? pluginPanelState.lastProps.onOpenPluginSurface(inventory.items[1].defaultLaunchTarget)
          : findActivityButton(host, `redeven.plugin.activity:${encodeURIComponent(inventory.items[1].inventoryKey)}`)!.click();
      }
      release.resolve(); await closing; await opening; await latest; await flushAsync();
      expect(sidebarActiveTabValue).toBe(destination === 'files' ? 'files' : destination === 'roundtrip' ? 'terminal' : `redeven.plugin.activity:${encodeURIComponent(inventory.items[1].inventoryKey)}`);
      expect(host.querySelectorAll('[data-activity-plugin-surface-page]')).toHaveLength(destination === 'another-pin' ? 1 : 0);
      expect(host.querySelector('[data-placement="activity"]')).toBeNull();
    } finally { release.resolve(); dispose(); }
  }, 15000);

  it('opens a pinned Activity plugin in the kept-alive main area and preserves it across Workbench placement', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const restoredPins = JSON.stringify({
      schemaVersion: 2,
      activityInventoryKeys: ['instance:plugin_example_metrics'],
      workbenchInventoryKeys: [],
    });
    window.localStorage.setItem('redeven.plugin-dock-pins:default', restoredPins);
    window.localStorage.setItem('redeven.plugin-dock-pins:env_local', restoredPins);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      const activityID = 'redeven.plugin.activity:instance%3Aplugin_example_metrics';
      await flushUntil(() => (
        window.sessionStorage.getItem('redeven_env_public_id') === 'env_local'
        && pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin')
      ), 60);
      await flushAsync();
      await pluginPanelState.lastProps.onSetPluginPin(
        'activity',
        'instance:plugin_example_metrics',
        true,
      );
      expect(JSON.parse(window.localStorage.getItem('redeven.plugin-dock-pins:env_local') ?? '{}').activityInventoryKeys)
        .toEqual(['instance:plugin_example_metrics']);
      await flushUntil(() => activityItemsState.items.some((item) => item.id === activityID), 60);
      expect(findActivityButton(host, activityID)).not.toBeNull();
      findActivityButton(host, activityID)!.click();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-plugin-surface-page]')), 60);

      const firstPage = host.querySelector('[data-activity-plugin-surface-page]')!;
      expect(host.querySelector('[data-floe-shell-slot="main"]')?.contains(firstPage)).toBe(true);
      expect(sidebarActiveTabValue).toBe(activityID);
      expect(host.querySelectorAll('[data-activity-plugin-surface-page]')).toHaveLength(1);

      const capture = host.querySelector<HTMLButtonElement>('[data-testid="mock-capture-page-context"]')!;
      // jsdom has no layout; context capture requires a visible source rectangle.
      const presentContextSources = () => {
        for (const source of host.querySelectorAll<HTMLElement>('[data-flower-context-source]')) {
          source.getBoundingClientRect = () => testDOMRect(0, 0, 800, 600);
        }
      };
      presentContextSources();
      capture.click();
      const pluginSnapshot = JSON.parse(capture.dataset.snapshot!).content as string;
      expect(pluginSnapshot).toContain(activityID);
      expect(pluginSnapshot).toContain('env_local');
      expect(pluginSnapshot).toContain(`plugin_id: ${examplePluginProjection('enabled').items[0].pluginID}`);
      expect(pluginSnapshot).not.toContain('sort:');
      expect(pluginSnapshot).not.toContain('document:');

      const composer = host.querySelector<HTMLTextAreaElement>('[data-testid="activity-flower-composer"]')!;
      composer.focus();
      composer.value = 'Pinned plugin draft';
      composer.dispatchEvent(new InputEvent('input', { bubbles: true }));
      await flushUntil(() => host.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'expanded');
      activityPluginPageState.interact?.();
      await flushUntil(() => host.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'collapsed');
      expect(host.querySelector('[data-testid="activity-flower-composer"]')).toBe(composer);
      expect(composer.value).toBe('Pinned plugin draft');
      expect(document.activeElement).not.toBe(composer);
      expect(sidebarActiveTabValue).toBe(activityID);
      expect(activityPluginPageState.closeCalls).toBe(0);

      (host.querySelector('[data-activity-id="monitor"]') as HTMLButtonElement).click();
      await flushUntil(() => sidebarActiveTabValue === 'monitor');
      await flushUntil(() => host.querySelector('[data-testid="activity-view-monitor"]')?.textContent?.includes('activity main') === true);
      presentContextSources();
      capture.click();
      expect(JSON.parse(capture.dataset.snapshot!).content).toContain('sort: cpu');
      expect(JSON.parse(capture.dataset.snapshot!).content).toContain('show_internal_sessions: false');
      expect(host.querySelector('[data-activity-plugin-surface-page]')).toBe(firstPage);
      expect(firstPage.closest('[data-testid^="activity-view-"]')?.getAttribute('style')).toContain('display: none');

      findActivityButton(host, activityID)!.click();
      await flushUntil(() => sidebarActiveTabValue === activityID);
      expect(host.querySelector('[data-activity-plugin-surface-page]')).toBe(firstPage);
      expect(activityPluginPageState.closeCalls).toBe(0);

      const switchMode = async (label: string) => {
        findButtonByText(host, label)!.click();
        await flushUntil(() => host.querySelector(`[data-testid="display-mode-view-${label.toLowerCase()}"]`)?.getAttribute('style')?.includes('display: block') ?? false, 60);
      };
      await switchMode('Workbench');
      capture.click();
      expect(capture.dataset.snapshot).toBe('');
      await pluginPanelState.lastProps.onOpenPluginSurface(examplePluginProjection('enabled').items[0].defaultLaunchTarget);
      expect(activityPluginPageState.closeCalls).toBe(0);
      expect(workbenchPluginSurfaceState.open).toHaveBeenCalledOnce();
      expect(host.querySelector('[data-activity-plugin-surface-page]')).toBe(firstPage);
      await switchMode('Activity');
      findActivityButton(host, activityID)!.click();
      await flushAsync();
      expect(host.querySelector('[data-activity-plugin-surface-page]')).toBe(firstPage);
      expect(workbenchPluginSurfaceState.releasePlugin).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('preserves a pinned page component across inventory refresh and sibling removal', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = activityPluginProjection(2);
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.filter((tile: any) => tile.kind === 'plugin').length === 2, 60);
      for (const item of projection.items) await pluginPanelState.lastProps.onSetPluginPin('activity', item.inventoryKey, true);
      const id = 'redeven.plugin.activity:' + encodeURIComponent(projection.items[1].inventoryKey);
      await flushUntil(() => registeredComponentsState.dynamicComponents.some(item => item.id === id), 60);
      const first = registeredComponentsState.dynamicComponents.find(item => item.id === id)!.component;
      findActivityButton(host, id)!.click();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-plugin-surface-page]')), 60);
      const firstPage = host.querySelector('[data-activity-plugin-surface-page]')!;
      const firstFrame = firstPage.querySelector('iframe');
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onRefresh));
      const renamed = { ...projection.items[1], displayName: 'Renamed application' };
      for (const items of [[projection.items[0], renamed], [renamed]]) {
        pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue({ ...projection, items });
        await pluginCenterViewState.lastProps.onRefreshInstalled();
        await flushUntil(() => pluginCenterViewState.lastProps?.projection?.items?.length === items.length
          && pluginCenterViewState.lastProps.projection.items.at(-1)?.displayName === 'Renamed application');
        const current = registeredComponentsState.dynamicComponents.find(item => item.id === id)!;
        expect(current.component).toBe(first);
        expect(current).toMatchObject({ name: 'Renamed application' });
        expect(host.querySelector('[data-activity-plugin-surface-page]')).toBe(firstPage);
        expect(firstPage.querySelector('iframe')).toBe(firstFrame);
        expect(activityPluginPageState.closeCalls).toBe(0);
      }
      expect(registeredComponentsState.dynamicComponents).toHaveLength(1);
    } finally { dispose(); }
  }, 10000);

  it('persists context-menu pins from the real launcher and synchronizes Plugin Center and Activity navigation', async () => {
    pluginPanelState.renderActual = true;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      const inventoryKey = 'instance:plugin_example_metrics';
      const activityID = 'redeven.plugin.activity:instance%3Aplugin_example_metrics';
      await flushUntil(() => window.sessionStorage.getItem('redeven_env_public_id') === 'env_local'
        && pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      await flushAsync();
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-panel-tile]')));
      expect(document.querySelector('[data-plugin-quick-pin]')).toBeNull();
      document.querySelector('[data-plugin-panel-tile]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 160 }));
      await flushUntil(() => Boolean(document.querySelector('[data-floating-menu-item-id="plugin-pin-toggle"]')));
      document.querySelector<HTMLButtonElement>('[data-floating-menu-item-id="plugin-pin-toggle"]')!.click();
      await flushUntil(() => findActivityButton(host, activityID) !== null);
      expect(pluginPanelState.lastProps.open).toBe(true);
      expect(host.querySelector('[data-activity-plugin-surface-page]')).toBeNull();
      expect(JSON.parse(window.localStorage.getItem('redeven.plugin-dock-pins:env_local') ?? '{}'))
        .toMatchObject({ activityInventoryKeys: [inventoryKey], workbenchInventoryKeys: [] });
      (document.querySelector('[data-plugin-center-market-action]') as HTMLButtonElement).click();
      await flushUntil(() => pluginCenterViewState.lastProps?.activityPinnedInventoryKeys?.includes(inventoryKey));
      await pluginCenterViewState.lastProps.onSetActivityPin(inventoryKey, false);
      await flushUntil(() => findActivityButton(host, activityID) === null);
      expect(JSON.parse(window.localStorage.getItem('redeven.plugin-dock-pins:env_local') ?? '{}').activityInventoryKeys).toEqual([]);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-panel-tile]')));
      document.querySelector('[data-plugin-panel-tile]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 160 }));
      await flushUntil(() => Boolean(document.querySelector('[data-floating-menu-item-id="plugin-pin-toggle"]')));
      expect(document.querySelector('[data-floating-menu-item-id="plugin-pin-toggle"]')?.textContent).toContain('Pin to Activity Bar');
      expect(document.querySelector('[data-plugin-quick-pin]')).toBeNull();
    } finally { dispose(); }
  }, 10000);

  it('keeps an Activity pin when exact close fails and removes it after a successful retry', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const restoredPins = JSON.stringify({
      schemaVersion: 2,
      activityInventoryKeys: ['instance:plugin_example_metrics'],
      workbenchInventoryKeys: [],
    });
    window.localStorage.setItem('redeven.plugin-dock-pins:default', restoredPins);
    window.localStorage.setItem('redeven.plugin-dock-pins:env_local', restoredPins);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      const activityID = 'redeven.plugin.activity:instance%3Aplugin_example_metrics';
      await flushUntil(() => (
        window.sessionStorage.getItem('redeven_env_public_id') === 'env_local'
        && pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin')
      ), 60);
      await flushAsync();
      await pluginPanelState.lastProps.onSetPluginPin(
        'activity',
        'instance:plugin_example_metrics',
        true,
      );
      expect(JSON.parse(window.localStorage.getItem('redeven.plugin-dock-pins:env_local') ?? '{}').activityInventoryKeys)
        .toEqual(['instance:plugin_example_metrics']);
      await flushUntil(() => activityItemsState.items.some((item) => item.id === activityID), 60);
      expect(findActivityButton(host, activityID)).not.toBeNull();
      const pinnedButton = findActivityButton(host, activityID)!;
      pinnedButton.click();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-plugin-surface-page]')), 60);

      activityPluginPageState.failClose = true;
      pinnedButton.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await flushUntil(() => Boolean(document.querySelector('[data-floating-menu-item-id="plugin-pin-toggle"]')));
      (document.querySelector('[data-floating-menu-item-id="plugin-pin-toggle"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(findActivityButton(host, activityID)).not.toBeNull();
      expect(host.querySelector('[data-activity-plugin-surface-page]')).not.toBeNull();
      expect(JSON.parse(window.localStorage.getItem('redeven.plugin-dock-pins:env_local') ?? '{}').activityInventoryKeys)
        .toEqual(['instance:plugin_example_metrics']);

      activityPluginPageState.failClose = false;
      pinnedButton.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await flushUntil(() => Boolean(document.querySelector('[data-floating-menu-item-id="plugin-pin-toggle"]')));
      (document.querySelector('[data-floating-menu-item-id="plugin-pin-toggle"]') as HTMLButtonElement).click();
      await flushUntil(() => findActivityButton(host, activityID) === null, 60);
      expect(host.querySelector('[data-activity-plugin-surface-page]')).toBeNull();
      expect(sidebarActiveTabValue).toBe('terminal');
    } finally {
      dispose();
    }
  }, 10000);

  it('keeps Activity and Workbench pins independent and unpins Dock without closing its widget', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => (
        window.sessionStorage.getItem('redeven_env_public_id') === 'env_local'
        && pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin')
      ), 60);
      await flushAsync();
      const inventoryKey = 'instance:plugin_example_metrics';
      await pluginPanelState.lastProps.onSetPluginPin('activity', inventoryKey, true);
      await pluginPanelState.lastProps.onSetPluginPin('workbench', inventoryKey, true);
      await flushUntil(() => Boolean(host.querySelector(`[data-workbench-dock-item="${inventoryKey}"]`)), 60);

      const stored = JSON.parse(window.localStorage.getItem('redeven.plugin-dock-pins:env_local') ?? '{}');
      expect(stored.activityInventoryKeys).toEqual([inventoryKey]);
      expect(stored.workbenchInventoryKeys).toEqual([inventoryKey]);

      const dockButton = host.querySelector(`[data-workbench-dock-item="${inventoryKey}"]`) as HTMLButtonElement;
      expect(dockButton.dataset.workbenchDockPlacement).toBe('after-components');
      dockButton.click();
      await flushUntil(() => workbenchPluginSurfaceState.open.mock.calls.length === 1);
      dockButton.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await flushUntil(() => Boolean(document.querySelector('[data-floating-menu-item-id="plugin-pin-toggle"]')));
      (document.querySelector('[data-floating-menu-item-id="plugin-pin-toggle"]') as HTMLButtonElement).click();
      await flushUntil(() => host.querySelector(`[data-workbench-dock-item="${inventoryKey}"]`) === null, 60);

      const afterUnpin = JSON.parse(window.localStorage.getItem('redeven.plugin-dock-pins:env_local') ?? '{}');
      expect(afterUnpin.activityInventoryKeys).toEqual([inventoryKey]);
      expect(afterUnpin.workbenchInventoryKeys).toEqual([]);
      expect(workbenchPluginSurfaceState.close).not.toHaveBeenCalled();
      expect(workbenchPluginSurfaceState.releasePlugin).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  }, 10000);

  it('resolves mixed Activity pins by exact installed instance without treating missing pins as actions', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const [valid, restricted, returning] = activityPluginProjection(3).items;
    const blocked = { ...restricted, lifecycleState: 'needs_attention' as const, attentionReason: 'permission_required' as const, defaultLaunchTarget: undefined };
    const keys = [valid.inventoryKey, returning.inventoryKey, blocked.inventoryKey, 'instance:removed', 'instance:other-removed'];
    const record = JSON.stringify({ schemaVersion: 2, activityInventoryKeys: keys, workbenchInventoryKeys: [returning.inventoryKey] });
    const storageKey = 'redeven.plugin-dock-pins:env_local';
    window.localStorage.setItem(storageKey, record);
    const { EnvAppShell } = await import('./EnvAppShell');
    const host = document.createElement('div'); document.body.append(host);
    const button = (key: string) => findActivityButton(host, `redeven.plugin.activity:${encodeURIComponent(key)}`);
    for (const cycle of ['cold', 'reload'] as const) {
      const directory = deferred<PluginInventoryProjection>();
      pluginLifecycleMocks.loadInventoryProjection.mockReturnValue(directory.promise);
      const dispose = render(() => <EnvAppShell />, host);
      try {
        await flushUntil(() => Boolean(button(valid.inventoryKey)), 80);
        expect(button(valid.inventoryKey)?.disabled).toBe(true);
        if (cycle === 'reload') expect(button(returning.inventoryKey)).toBeNull();
        directory.resolve({ items: cycle === 'cold' ? [valid, blocked] : [valid, blocked, returning] });
        await flushUntil(() => button(valid.inventoryKey)?.disabled === false, 80);
        expect(button('instance:removed')).toBeNull();
        expect(button('instance:other-removed')).toBeNull();
        if (cycle === 'cold') expect(button(returning.inventoryKey)).toBeNull();
        else expect(button(returning.inventoryKey)?.textContent).toBe(returning.displayName);
        expect(button(blocked.inventoryKey)?.textContent).toBe(blocked.displayName);
        button(blocked.inventoryKey)!.click();
        await flushUntil(() => pluginCenterViewState.lastProps?.selectedInventoryKey === blocked.inventoryKey, 80);
        expect(host.querySelector(`[data-activity-plugin-surface-page][data-plugin-instance-id="${blocked.pluginInstanceID}"]`)).toBeNull();
        button(valid.inventoryKey)!.click();
        await flushUntil(() => sidebarActiveTabValue === `redeven.plugin.activity:${encodeURIComponent(valid.inventoryKey)}` && Boolean(host.querySelector(`[data-activity-plugin-surface-page][data-plugin-instance-id="${valid.pluginInstanceID}"]`)), 80);
        expect(notificationErrorMock).not.toHaveBeenCalled();
        expect(window.localStorage.getItem(storageKey)).toBe(record);
      } finally { dispose(); }
    }
  });

  it('opens the selected Plugin Center details from a pinned Activity item context menu', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      const inventoryKey = 'instance:plugin_example_metrics';
      const activityID = 'redeven.plugin.activity:instance%3Aplugin_example_metrics';
      await pluginPanelState.lastProps.onSetPluginPin('activity', inventoryKey, true);
      await flushUntil(() => Boolean(findActivityButton(host, activityID)), 60);

      findActivityButton(host, activityID)!.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
      }));
      await flushUntil(() => Boolean(document.querySelector('[data-floating-menu-item-id="plugin-information"]')));
      (document.querySelector('[data-floating-menu-item-id="plugin-information"]') as HTMLButtonElement).click();

      await flushUntil(() => pluginCenterViewState.lastProps?.selectedInventoryKey === inventoryKey, 60);
      expect(sidebarActiveTabValue).toBe('plugins');
      expect(pluginCenterViewState.lastProps.selectedInventoryKey).toBe(inventoryKey);
      expect(host.querySelector(`[data-plugin-center-item="${inventoryKey}"]`)).not.toBeNull();
    } finally {
      dispose();
    }
  }, 10000);

  it('collapses the expanded Flower companion when an Activity plugin window reports interaction', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      const composer = host.querySelector('[data-testid="activity-flower-composer"]') as HTMLTextAreaElement;
      composer.focus();
      await flushUntil(() => (
        host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation') === 'expanded'
      ));

      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')));
      await pluginPanelState.lastProps.onOpenPluginSurface(
        examplePluginProjection('enabled').items[0].defaultLaunchTarget,
      );
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));

      const pluginWindow = pluginSurfaceFrameState.lastProps;
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation'))
        .toBe('expanded');

      pluginWindow.onActivate(pluginWindow.instanceID);
      await flushAsync();

      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation'))
        .toBe('collapsed');
      expect(document.activeElement).not.toBe(composer);
    } finally {
      dispose();
    }
  }, 10000);

  it('replaces the least recently active Activity plugin window while preserving capacity', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = activityPluginProjection(10);
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')));
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(pluginPanelState.lastProps));
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand));
      for (const [index, item] of projection.items.slice(0, 9).entries()) {
        await pluginCenterViewState.lastProps.onCommand({
          type: 'open_surface',
          ...item.defaultLaunchTarget,
        }, new AbortController().signal);
        await flushUntil(() => document.querySelectorAll('[data-plugin-surface-host]').length === index + 1);
      }
      const first = [...pluginSurfaceFrameState.propsByInstanceID.values()]
        .find((props) => props.target.pluginInstanceID === 'plugini_activity_1');
      first.onActivate(first.instanceID);
      await flushAsync();

      await pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface',
        ...projection.items[9].defaultLaunchTarget,
      }, new AbortController().signal);
      await flushAsync();

      const windows = [...document.querySelectorAll<HTMLElement>('[data-plugin-surface-host]')];
      expect(windows).toHaveLength(9);
      expect(windows.some((window) => window.dataset.pluginInstanceId === 'plugini_activity_1')).toBe(true);
      expect(windows.some((window) => window.dataset.pluginInstanceId === 'plugini_activity_2')).toBe(false);
      expect(windows.some((window) => window.dataset.pluginInstanceId === 'plugini_activity_10')).toBe(true);
    } finally {
      dispose();
    }
  }, 10000);

  it('keeps the Activity LRU recovery window when its exact-slot close fails', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = activityPluginProjection(10);
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')));
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(pluginPanelState.lastProps));
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand));
      for (const [index, item] of projection.items.slice(0, 9).entries()) {
        await pluginCenterViewState.lastProps.onCommand({
          type: 'open_surface',
          ...item.defaultLaunchTarget,
        }, new AbortController().signal);
        await flushUntil(() => document.querySelectorAll('[data-plugin-surface-host]').length === index + 1);
      }
      const oldest = [...pluginSurfaceFrameState.propsByInstanceID.values()]
        .find((props) => props.target.pluginInstanceID === 'plugini_activity_1');
      pluginSurfaceFrameState.closeOverrides.set(oldest.instanceID, async () => undefined);

      await expect(pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface',
        ...projection.items[9].defaultLaunchTarget,
      }, new AbortController().signal)).rejects.toThrow();

      const windows = [...document.querySelectorAll<HTMLElement>('[data-plugin-surface-host]')];
      expect(windows).toHaveLength(9);
      expect(windows.some((window) => window.dataset.pluginInstanceId === 'plugini_activity_1')).toBe(true);
      expect(windows.some((window) => window.dataset.pluginInstanceId === 'plugini_activity_10')).toBe(false);
      expect(pluginCenterViewState.lastProps.visible).toBe(true);
    } finally {
      dispose();
    }
  }, 10000);

  it('attempts exact-slot cleanup before revoking the entire plugin session', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    let finishLocalCleanup!: () => void;
    pluginPlatformMocks.coordinator.dispose.mockImplementationOnce(() => new Promise<undefined>((resolve) => {
      finishLocalCleanup = () => resolve(undefined);
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')));
      // Instantiate both placement owners before verifying ordered session cleanup.
      findButtonByText(host, 'Workbench')!.click();
      await flushUntil(() => Boolean(workbenchPluginSurfaceState.host), 60);
      findButtonByText(host, 'Activity')!.click();
      await flushAsync();
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')));
      await pluginPanelState.lastProps.onOpenPluginSurface(examplePluginProjection('enabled').items[0].defaultLaunchTarget);
      await flushUntil(() => Boolean(pluginSurfaceFrameState.lastProps?.onEndPluginSession));

      const ending = pluginSurfaceFrameState.lastProps.onEndPluginSession();
      await flushAsync();
      expect(pluginPlatformMocks.coordinator.dispose).toHaveBeenCalledOnce();
      expect(workbenchPluginSurfaceState.releaseAll).toHaveBeenCalledOnce();
      expect(pluginPlatformMocks.close).not.toHaveBeenCalled();

      finishLocalCleanup();
      await expect(ending).resolves.toBe(true);
      expect(pluginPlatformMocks.close).toHaveBeenCalledOnce();
    } finally {
      dispose();
    }
  }, 10000);

  it.each((['official', 'external'] as const).flatMap((source) =>
    (['committed', 'committed_error', 'unknown', 'not_committed', 'unknown_unresolved'] as const).map((outcome) => ({ source, outcome })),
  ))('preserves placed surfaces through $source update outcome $outcome', async ({ source, outcome }) => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const before = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(before);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      const target = before.items[0].defaultLaunchTarget!;
      await pluginPanelState.lastProps.onOpenPluginSurface(target);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommand), 60);
      const resolve = () => workbenchPluginSurfaceState.host.resolveSurface(target);
      expect(resolve().status).toBe('ready');
      const previousGeneration = resolve().generation;
      workbenchPluginSurfaceState.open.mockClear();
      const mutation = source === 'official' ? pluginLifecycleMocks.execute : pluginLifecycleMocks.installExternalPackage;
      let complete!: () => void;
      const error = new PluginPlatformRequestError('PLUGIN_INVALID_REQUEST', 'update response failed', {},
        outcome === 'committed_error' ? 'committed' : outcome === 'unknown_unresolved' ? 'unknown' : outcome === 'committed' ? 'committed' : outcome);
      mutation.mockImplementationOnce(() => new Promise((resolve, reject) => {
        complete = () => outcome === 'committed' ? resolve({}) : reject(error);
      }));
      const request = source === 'official'
        ? pluginCenterViewState.lastProps.onCommand({ type: 'update', pluginID: target.pluginID, pluginInstanceID: target.pluginInstanceID,
          expectedManagementRevision: 11, targetVersion: '2.0.0' }, new AbortController().signal)
        : pluginCenterViewState.lastProps.onCommitExternal({ inspection_id: 'inspection_update_continuity', intent: {
          action: 'update', plugin_instance_id: target.pluginInstanceID, expected_management_revision: 11,
        } }, new AbortController().signal);
      const settled = request.then(() => undefined, (error: unknown) => error);
      await flushUntil(() => Boolean(complete));
      expect(resolve().status).toBe('pending');
      const advanced = outcome !== 'not_committed' && outcome !== 'unknown_unresolved';
      if (advanced) pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue({ items: before.items.map((item: any) => ({
        ...item, managementRevision: 12, defaultLaunchTarget: { ...item.defaultLaunchTarget, expectedManagementRevision: 12 },
      })) });
      complete();
      expect(await settled).toBe(outcome === 'committed' ? undefined : error);
      expect(resolve().status).toBe(outcome === 'unknown_unresolved' ? 'unknown' : 'ready');
      if (outcome === 'unknown_unresolved') expect(resolve().target).toBeNull();
      else expect(resolve().target.expectedManagementRevision).toBe(advanced ? 12 : 11);
      if (outcome !== 'not_committed' || source === 'external') expect(resolve().generation).toBeGreaterThan(previousGeneration);
      expect(pluginLayoutMocks.removeWorkbenchPluginWidgets).not.toHaveBeenCalled();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
      expect(workbenchPluginSurfaceState.releasePlugin).not.toHaveBeenCalled();
      expect(workbenchPluginSurfaceState.releaseAll).not.toHaveBeenCalled();
      if (source === 'external') expect(pluginPlatformMocks.coordinator.closePlugin).toHaveBeenCalledTimes(1);
      else expect(pluginPlatformMocks.coordinator.closePlugin).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('does not install an external update when projected surface cleanup fails', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const inspection = {
      inspection_id: 'inspection_external_update_12345678',
      intent: {
        action: 'update',
        plugin_instance_id: examplePluginCatalog.pluginInstanceID,
        expected_management_revision: 11,
      },
    };
    pluginPlatformMocks.coordinator.closePlugin.mockRejectedValueOnce(new Error('local cleanup failed'));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')));
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')));
      await pluginPanelState.lastProps.onOpenPluginSurface(examplePluginProjection('enabled').items[0].defaultLaunchTarget);
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="plugin-center"]')));
      (host.querySelector('[data-plugin-panel-tile="plugin-center"]') as HTMLButtonElement).click();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommitExternal));

      await expect(pluginCenterViewState.lastProps.onCommitExternal(
        inspection,
        new AbortController().signal,
      )).rejects.toThrow('local cleanup failed');

      expect(pluginLifecycleMocks.installExternalPackage).not.toHaveBeenCalled();
      expect(pluginPlatformMocks.coordinator.closePlugin)
        .toHaveBeenCalledWith(examplePluginCatalog.pluginInstanceID);
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));
      expect(document.querySelector('[data-plugin-surface-host]')).not.toBeNull();
    } finally {
      dispose();
    }
  }, 10000);

  it('allows the current plugin revision to reopen after an external update reaches failed terminal state', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const updateFailed = new PluginPlatformRequestError('PLUGIN_INVALID_REQUEST', 'external update failed', {}, 'not_committed');
    pluginLifecycleMocks.installExternalPackage.mockImplementationOnce(async (
      _inspection: any,
      _options: any,
      _automatic?: boolean,
    ) => {
      throw updateFailed;
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')));
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(pluginPanelState.lastProps));
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommitExternal));
      const inspection = {
        inspection_id: 'inspection_external_failed_12345678',
        intent: {
          action: 'update',
          plugin_instance_id: examplePluginCatalog.pluginInstanceID,
          expected_management_revision: 11,
        },
      };

      await expect(pluginCenterViewState.lastProps.onCommitExternal(
        inspection,
        new AbortController().signal,
      )).rejects.toBe(updateFailed);
      await expect(pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface',
        pluginID: examplePluginCatalog.pluginID,
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        surfaceID: 'metrics.dashboard',
        expectedManagementRevision: 11,
      }, new AbortController().signal)).resolves.toBeUndefined();
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));
      expect(document.querySelector('[data-plugin-surface-host]')).not.toBeNull();
    } finally {
      dispose();
    }
  }, 10000);

  it('blocks a queued stale open when an in-progress external update times out', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const timeout = new PluginPlatformRequestError(
      'PLUGIN_RELEASE_TIMEOUT',
      'external update reconciliation timed out',
      {},
      'unknown',
    );
    let rejectCommit!: (error: unknown) => void;
    pluginLifecycleMocks.installExternalPackage.mockImplementationOnce((
      _inspection: any,
      _options: any,
      _automatic?: boolean,
    ) => {
      return new Promise((_resolve, reject) => { rejectCommit = reject; });
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="plugins"]')), 40);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement));
      await flushUntil(() => Boolean(pluginPanelState.lastProps), 40);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps?.onCommitExternal));
      const inspection = {
        inspection_id: 'inspection_external_timeout_12345678',
        intent: {
          action: 'update',
          plugin_instance_id: examplePluginCatalog.pluginInstanceID,
          expected_management_revision: 11,
        },
      };
      const commit = pluginCenterViewState.lastProps.onCommitExternal(
        inspection,
        new AbortController().signal,
      );
      const queuedOpen = pluginCenterViewState.lastProps.onCommand({
        type: 'open_surface',
        pluginID: examplePluginCatalog.pluginID,
        pluginInstanceID: examplePluginCatalog.pluginInstanceID,
        surfaceID: 'metrics.dashboard',
        expectedManagementRevision: 11,
      }, new AbortController().signal);
      await flushAsync();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();

      rejectCommit(timeout);
      await expect(commit).rejects.toBe(timeout);
      await expect(queuedOpen).rejects.toThrow();
      expect(workbenchPluginSurfaceState.open).not.toHaveBeenCalled();
      expect(pluginPlatformMocks.coordinator.closePlugin)
        .toHaveBeenCalledWith(examplePluginCatalog.pluginInstanceID);
    } finally {
      dispose();
    }
  }, 10000);

  it('removes the mobile Shell background from interaction while a plugin modal is open', async () => {
    layoutIsMobile = true;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushUntil(() => activityItemsState.items.some((item) => item.id === 'ai'));
      expect(activityItemsState.items.map((item) => item.id)).toEqual([
        'ai',
        'files',
        'terminal',
        'monitor',
        'codespaces',
        'ports',
        'applications',
        'containers',
        'tessiven',
        'automation',
        'plugins',
      ]);
      openPluginPanel((host.querySelector('[data-activity-id="plugins"]') as HTMLButtonElement | null));
      await flushUntil(() => Boolean(host.querySelector('[data-plugin-panel-tile="instance:plugin_example_metrics"]')));
      await pluginPanelState.lastProps.onOpenPluginSurface(examplePluginProjection('enabled').items[0].defaultLaunchTarget);
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));

      const background = host.querySelector('[data-env-shell-background]') as HTMLElement;
      expect(host.querySelector('[data-activity-flower-mobile-companion]')).toBeNull();
      const flowerOverlay = host.querySelector('[data-activity-flower-overlay-host]') as HTMLElement;
      expect(background.inert).toBe(true);
      expect(background.getAttribute('aria-hidden')).toBe('true');
      expect(flowerOverlay.inert).toBe(true);
      expect(flowerOverlay.getAttribute('aria-hidden')).toBe('true');

      (document.querySelector('[aria-label="Close Plugin Surface"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => !document.querySelector('[data-plugin-surface-host]'));
      expect(background.inert).toBe(false);
      expect(background.hasAttribute('aria-hidden')).toBe(false);
      expect(flowerOverlay.inert).toBe(false);
      expect(flowerOverlay.hasAttribute('aria-hidden')).toBe(false);
    } finally {
      dispose();
    }
  }, 10000);

  it('does not replace Plugin Center with a delayed startup Flower restoration', async () => {
    window.localStorage.setItem('redeven_envapp_active_tab', 'ai');
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const runtime = deferred<any>();
    getLocalRuntimeMock.mockReturnValue(runtime.promise);
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(pluginPanelState.lastProps));
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps));
      const center = host.querySelector('[data-redeven-plugin-center-page]');
      runtime.resolve({ env_public_id: 'env_local', effective_run_mode: 'local' });
      await flushUntil(() => connectMock.mock.calls.length > 0 && pluginCenterViewState.lastProps.canOpenPluginSurfaces, 80);
      await flushAsync();
      expect(pluginCenterViewState.lastProps.visible).toBe(true);
      expect(host.querySelector('[data-redeven-plugin-center-page]')).toBe(center);
    } finally { runtime.resolve(null); dispose(); }
  }, 15000);

  it('retains standalone Plugin Center on mode changes and preserves it through recoverable loss', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const centerPage = () => host.querySelector('[data-redeven-plugin-center-page][data-page-visible="true"]');
    const changeMode = async (label: string) => {
      findButtonByText(host, label)!.click();
      await flushUntil(() => host.querySelector(`[data-testid="display-mode-view-${label.toLowerCase()}"]`)?.getAttribute('style')?.includes('display: block') ?? false, 60);
    };
    try {
      await flushUntil(() => Boolean(pluginPanelState.lastProps?.onOpenCenter), 60);
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(centerPage()));
      await changeMode('Activity');
      await changeMode('Workbench');
      expect(centerPage()).not.toBeNull();
      await pluginPanelState.lastProps.onOpenCenter();
      await flushUntil(() => Boolean(centerPage()));
      publishProtocolWaiting({ code: 'AGENT_OFFLINE', status: 503, message: 'Runtime is offline' });
      await flushUntil(() => Boolean(host.querySelector('[data-testid="connection-recovery-view"]')));
      const retainedPage = centerPage();
      expect(retainedPage).not.toBeNull();
      publishProtocolConnected();
      await vi.waitFor(() => expect(host.querySelector('[data-testid="connection-recovery-view"]')).toBeNull(), { timeout: 2500 });
      expect(centerPage()).toBe(retainedPage);
    } finally { dispose(); }
  }, 10000);

  it('opens in the clicked mode and keeps Activity and Workbench containers independent', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const changeMode = async (label: string) => {
      const button = findButtonByText(host, label)!;
      button.click();
      await flushUntil(() => host.querySelector(`[data-testid="display-mode-view-${label.toLowerCase()}"]`)?.getAttribute('style')?.includes('display: block') ?? false, 60);
    };
    try {
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      await changeMode('Activity');
      const target = examplePluginProjection('enabled').items[0].defaultLaunchTarget;
      await pluginPanelState.lastProps.onOpenPluginSurface(target);
      await flushUntil(() => Boolean(document.querySelector('[data-plugin-surface-host]')));
      const activityWindow = document.querySelector('[data-plugin-surface-host]');
      expect(activityWindow).not.toBeNull();
      await changeMode('Workbench');
      await pluginPanelState.lastProps.onOpenCenter();
      expect(sidebarActiveTabValue).not.toBe('plugin-center');
      await flushUntil(() => Boolean(pluginCenterViewState.lastProps));
      await returnFromPluginPage(host);
      await pluginPanelState.lastProps.onOpenPluginSurface(target);
      expect(workbenchPluginSurfaceState.open).toHaveBeenCalledWith(target);
      expect(document.querySelector('[data-plugin-surface-host]')).toBe(activityWindow);
      await changeMode('Activity');
      await pluginPanelState.lastProps.onOpenPluginSurface(target);
      expect(document.querySelectorAll('[data-plugin-surface-host]')).toHaveLength(1);
      expect(workbenchPluginSurfaceState.releasePlugin).not.toHaveBeenCalled();
      expect(workbenchPluginSurfaceState.releaseAll).not.toHaveBeenCalled();
      await changeMode('Workbench');
      let finishOpen!: () => void;
      workbenchPluginSurfaceState.open.mockImplementationOnce(() => new Promise((resolve) => { finishOpen = () => resolve(undefined); }));
      const opening = pluginPanelState.lastProps.onOpenPluginSurface(target);
      await flushAsync();
      await changeMode('Activity');
      finishOpen();
      await opening;
      expect(window.localStorage.getItem('redeven_envapp_desktop_view_mode')).toBe('activity');
      expect(document.querySelector('[data-plugin-surface-host]')).toBe(activityWindow);
    } finally { dispose(); }
  }, 10000);

  it('keeps browser language controls available on the access gate without touching runtime settings', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: false });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const trigger = host.querySelector('[data-envapp-language-trigger="access_gate"]') as HTMLButtonElement | null;
      expect(trigger).toBeTruthy();
      expect(host.querySelector('[data-envapp-language-trigger="topbar"]')).toBeNull();
      expect(host.querySelector('[data-envapp-language-menu="access_gate"]')).toBeNull();

      const openLanguageCommand = commandState.commands.find((command) => command.id === 'redeven.env.changeLanguage') as
        | undefined
        | {
            execute?: () => void;
          };
      expect(openLanguageCommand).toBeTruthy();
      openLanguageCommand?.execute?.();
      await flushAsync();

      expect(host.querySelector('[data-envapp-language-menu="access_gate"]')).toBeTruthy();
      expect(host.querySelector('[data-envapp-language-menu="topbar"]')).toBeNull();

      trigger?.click();
      await flushAsync();

      expect(host.querySelector('[data-envapp-language-menu="access_gate"]')).toBeNull();
      expect(settingsPageState.focusSection).toBe(null);
      expect(connectMock).not.toHaveBeenCalled();
      expect(unlockLocalAccessMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('does not register Env App language controls when Desktop owns the language bridge', async () => {
    const snapshot = {
      preference: 'zh-CN',
      resolved_locale: 'zh-CN',
      source: 'explicit',
      system_candidates: ['zh-Hans'],
    } as const;
    const setPreference = vi.fn(() => snapshot);
    window.redevenDesktopLanguage = {
      getSnapshot: () => snapshot,
      setPreference,
      subscribe: () => () => undefined,
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const { I18nProvider } = await import('./i18n');
    const dispose = render(() => (
      <I18nProvider>
        <EnvAppShell />
      </I18nProvider>
    ), host);

    try {
      await vi.waitFor(() => {
        expect(document.documentElement.lang).toBe('zh-CN');
      });
      expect(host.querySelector('[data-envapp-language-trigger]')).toBeNull();
      expect(commandState.commands.find((command) => command.id === 'redeven.env.changeLanguage')).toBeFalsy();
      expect(setPreference).not.toHaveBeenCalled();
    } finally {
      dispose();
      delete window.redevenDesktopLanguage;
    }
  });

  it('shows Switch Environment on the activity bottom area and keeps the command palette entry when the desktop bridge is available', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    const openConnectionCenterMock = vi.fn().mockResolvedValue(undefined);
    window.redevenDesktopShell = {
      openConnectionCenter: openConnectionCenterMock,
    };

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      const switchEnvironmentCommand = commandState.commands.find((command) => command.id === 'redeven.desktop.openEnvironment') as
        | undefined
        | {
            execute: () => Promise<void>;
          };
      const switchEnvironmentButton = host.querySelector('[data-activity-id="switch-environment"]') as HTMLButtonElement | null;

      expect(switchEnvironmentCommand).toBeTruthy();
      expect(switchEnvironmentButton).toBeTruthy();
      expect(switchEnvironmentButton?.textContent).toContain('Switch Environment');

      switchEnvironmentButton?.click();
      await flushAsync();

      expect(openConnectionCenterMock).toHaveBeenCalledTimes(1);

      await switchEnvironmentCommand?.execute();
      await flushAsync();

      expect(openConnectionCenterMock).toHaveBeenCalledTimes(2);
    } finally {
      dispose();
      delete window.redevenDesktopShell;
    }
  });

  it('uses the dark-mode svg variant for the original redeven logo mark', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const logoImage = host.querySelector('img[alt="Redeven"]');
      expect(logoImage).toBeTruthy();
      expect(logoImage?.getAttribute('data-redeven-logo-theme')).toBe('dark');
      expect(logoImage?.getAttribute('src')).toContain('logo-dark.svg');
    } finally {
      dispose();
    }
  });

  it('opens the dashboard through the system browser bridge in Desktop', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const openDashboardMock = vi.fn().mockResolvedValue({ ok: true });
    window.redevenDesktopShell = {
      openDashboard: openDashboardMock,
    };

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const logoButton = host.querySelector('button[aria-label="Back to dashboard"]') as HTMLButtonElement | null;
      expect(logoButton).toBeTruthy();

      logoButton?.click();
      await flushAsync();

      expect(openDashboardMock).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
      delete window.redevenDesktopShell;
    }
  });

  it('keeps desktop top bar tooltips enabled for the remaining shared icon actions', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const notesButton = host.querySelector('button[aria-label="Notes overlay"]');

      expect(notesButton).toBeTruthy();
      expect(notesButton?.getAttribute('data-tooltip')).toBe('Notes overlay (⌘.)');
      expect(host.querySelector('button[aria-label="Command palette"]')).toBeNull();
      expect(host.querySelector('[data-envapp-theme-trigger]')).toBeNull();
      expect(host.querySelector('button[aria-label="Change appearance"]')).toBeNull();
      expect(host.querySelector('button[aria-label="Settings"]')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('omits the environment name from the full-page header shell title slot', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const displayModeShell = host.querySelector('[data-testid="display-mode-page-shell"]');
      expect(displayModeShell).toBeTruthy();
      expect(displayModeShell?.getAttribute('data-title')).toBe('');
      expect(host.querySelector('button[aria-label="Open environment actions"]')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('keeps the notes entry available on mobile while disabling top bar tooltips', async () => {
    layoutIsMobile = true;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const notesButton = host.querySelector('button[aria-label="Notes overlay"]') as HTMLButtonElement | null;
      expect(host.querySelector('button[aria-label="Command palette"]')).toBeNull();
      expect(notesButton).toBeTruthy();
      expect(notesButton?.getAttribute('data-tooltip')).toBeNull();
      expect(notesOverlayState.lastProps).toBeNull();

      notesButton?.click();
      await vi.waitFor(() => expect(notesOverlayState.lastProps?.open).toBe(true));

      expect(host.querySelector('[data-envapp-theme-trigger]')).toBeNull();
      expect(host.querySelector('button[aria-label="Change appearance"]')).toBeNull();
      expect(host.querySelector('button[aria-label="Settings"]')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('toggles the notes overlay from the top bar and shared close callback', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const notesButton = host.querySelector('button[aria-label="Notes overlay"]') as HTMLButtonElement | null;
      const displayModeShell = host.querySelector('[data-testid="display-mode-page-shell"]') as HTMLElement | null;
      expect(notesButton).toBeTruthy();
      expect(notesOverlayState.lastProps).toBeNull();

      notesButton?.click();
      await vi.waitFor(() => expect(notesOverlayState.lastProps?.open).toBe(true));
      const mountedOverlay = host.querySelector('[data-testid="notes-overlay"]');
      expect(mountedOverlay).toBeTruthy();
      expect(notesOverlayState.lastProps?.viewportHosts).toHaveLength(1);
      expect(displayModeShell?.contains(notesOverlayState.lastProps?.viewportHosts?.[0] ?? null)).toBe(true);

      notesOverlayState.lastProps?.onClose();
      await flushAsync();
      expect(notesOverlayState.lastProps?.open).toBe(false);
      notesButton?.click();
      await vi.waitFor(() => expect(notesOverlayState.lastProps?.open).toBe(true));
      expect(host.querySelector('[data-testid="notes-overlay"]')).toBe(mountedOverlay);
    } finally {
      dispose();
    }
  });

  it('binds Notes to the full-page display shell viewport while workbench mode is active', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const displayModeShell = host.querySelector('[data-testid="display-mode-page-shell"]') as HTMLElement | null;

      expect(displayModeShell).toBeTruthy();
      host.querySelector<HTMLButtonElement>('button[aria-label="Notes overlay"]')!.click();
      await vi.waitFor(() => expect(notesOverlayState.lastProps?.open).toBe(true));
      expect(notesOverlayState.lastProps?.viewportHosts).toHaveLength(1);
      expect(displayModeShell?.contains(notesOverlayState.lastProps?.viewportHosts?.[0] ?? null)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('registers a typing-safe notes toggle command', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const notesCommand = commandState.commands.find((command) => command.id === 'redeven.env.toggleNotesOverlay') as
        | undefined
        | {
            keybind?: string;
            allowWhileTyping?: boolean;
            execute: () => void;
          };

      expect(notesCommand).toBeTruthy();
      expect(notesCommand?.keybind).toBe('mod+.');
      expect(notesCommand?.allowWhileTyping).toBe(true);
      expect(notesOverlayState.lastProps).toBeNull();

      notesCommand?.execute();
      await vi.waitFor(() => expect(notesOverlayState.lastProps?.open).toBe(true));
      expect(notesOverlayState.lastProps?.toggleKeybind).toBe('mod+.');

      notesCommand?.execute();
      await flushAsync();
      expect(notesOverlayState.lastProps?.open).toBe(false);
    } finally {
      dispose();
    }
  });

  it('reports an interactive Desktop access gate after the shell paint boundary', async () => {
    installDesktopSessionContext({
      sessionSource: 'ssh_environment',
      label: 'SSH Workstation',
      localEnvironmentID: 'ssh:workstation:2222:key_agent:remote_default',
    });
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => desktopAppReadyMock.mock.calls.length > 0, 40);

      expect(host.querySelector('input[type="password"]')).toBeTruthy();
      expect(bootAppReadyMock).toHaveBeenCalledWith(window);
      expect(desktopAppReadyMock).toHaveBeenCalledWith({
        state: 'access_gate_interactive',
        timings: expect.objectContaining({
          bootstrap_ms: expect.any(Number),
          access_ready_ms: expect.any(Number),
          shell_painted_ms: expect.any(Number),
        }),
      });
    } finally {
      dispose();
    }
  });

  it('shows a neutral checking gate while local access is still resolving', async () => {
    const accessDeferred = deferred<{ password_required: boolean; unlocked: boolean } | null>();
    getLocalAccessStatusMock.mockReturnValueOnce(accessDeferred.promise);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      expect(bootAppReadyMock).not.toHaveBeenCalled();
      expect(host.textContent).toContain('Preparing secure access');
      expect(host.textContent).toContain('Checking secure access...');
      expect(host.textContent).not.toContain('Unlock local runtime');
      expect(host.querySelector('input[type="password"]')).toBeFalsy();
      expect(connectMock).not.toHaveBeenCalled();

      accessDeferred.resolve({ password_required: true, unlocked: false });
      await flushAsync();
      await flushAsync();

      expect(host.textContent).toContain('Unlock local runtime');
      expect(host.querySelector('input[type="password"]')).toBeTruthy();
    } finally {
      dispose();
    }
  });

  it('renders without waiting for source initialization and does not connect after disposal', async () => {
    await import('@floegence/floe-webapp-boot');
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const sourceDeferred = deferred<typeof localArtifactSource>();
    createLocalDirectArtifactSourceMock.mockImplementationOnce(() => sourceDeferred.promise);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    await flushUntil(() => createLocalDirectArtifactSourceMock.mock.calls.length === 1, 40);
    expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
    expect(connectMock).not.toHaveBeenCalled();

    dispose();
    sourceDeferred.resolve(localArtifactSource);
    await flushAsync();
    await flushAsync();

    expect(connectMock).not.toHaveBeenCalled();
    expect(protocolSnapshot.state).toBe('idle');
  });

  it.each(['activity', 'workbench'] as const)('keeps the initial %s unlock gate outside its blocked workspace', async mode => {
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', mode);
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: false });
    const host = document.createElement('div'); document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(host.querySelector('input[type="password"]')));
      const gate = host.querySelector('[data-testid="environment-access-gate"]')!;
      const input = gate.querySelector<HTMLInputElement>('input[type="password"]')!;
      expect(input.closest('[inert], [aria-hidden="true"], .pointer-events-none')).toBeNull();
      input.focus(); expect(document.activeElement).toBe(input);
      expect(host.querySelectorAll('[data-testid="environment-access-gate"]')).toHaveLength(1);
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeNull();
      expect(host.querySelector('[data-testid="activity-flower-composer"]')).toBeNull();
      expect(connectMock).not.toHaveBeenCalled();
      expect(mintLocalDirectConnectArtifactMock).not.toHaveBeenCalled();
    } finally { dispose(); }
  });

  it('waits for password unlock before connecting the local runtime', async () => {
    const networkExposure = {
      scope: 'network' as const,
      transport: 'tls' as const,
      password_required: true,
    };
    getLocalAccessStatusMock.mockResolvedValue({
      password_required: true,
      unlocked: false,
      exposure: networkExposure,
      urls: ['https://192.168.1.20:23998/'],
    });
    refreshLocalRuntimeMock.mockResolvedValue({
      mode: 'local',
      env_public_id: 'env_local',
      access_status: {
        password_required: true,
        unlocked: true,
        exposure: networkExposure,
        urls: ['https://192.168.1.20:23998/'],
      },
    });
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      expect(host.textContent).toContain('Unlock local runtime');
      expect(connectMock).not.toHaveBeenCalled();
      expect(mintLocalDirectConnectArtifactMock).not.toHaveBeenCalled();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement | null;
      expect(input).toBeTruthy();
      input!.value = 'secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));

      const form = host.querySelector('form');
      expect(form).toBeTruthy();
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushAsync();
      await flushAsync();

      expect(unlockLocalAccessMock).toHaveBeenCalledWith('secret');
      expect(getLocalAccessStatusMock).toHaveBeenCalledTimes(1);
      expect(connectMock).toHaveBeenCalledTimes(1);
      const localConnectConfig = connectMock.mock.calls[0]?.[0];
      expect(localConnectConfig).toMatchObject({
        source: {
          acquire: expect.any(Function),
        },
      });
      expect(localConnectConfig?.source).toBe(localArtifactSource);
      expect(createLocalDirectArtifactSourceMock).toHaveBeenCalledTimes(1);
      expect(localConnectConfig).not.toHaveProperty('directInfo');
      const pluginCredential = await import('./services/pluginSessionCredential');
      pluginCredential.clearPluginSessionCredential();
      expect(pluginCredential.readPluginSessionCredential()).toBe('');
      expect(mintLocalDirectConnectArtifactMock).not.toHaveBeenCalled();
      expect(accessResumeMock).not.toHaveBeenCalled();
      expect(resumeCalls).toEqual([]);
      expect(host.textContent).not.toContain('Unlock local runtime');
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
      expect(host.textContent).not.toContain('Preparing secure session');
    } finally {
      dispose();
    }
  });

  it('mounts the Activity Flower companion and its real composer only after password unlock', async () => {
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: false });
    refreshLocalRuntimeMock.mockResolvedValue({
      mode: 'local',
      env_public_id: 'env_local',
      access_status: { password_required: true, unlocked: true },
    });
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      expect(host.textContent).toContain('Unlock local runtime');
      expect(host.querySelector('[data-activity-flower-bottom-bar]')).toBeNull();
      expect(host.querySelector('[data-floe-shell-slot="bottom-bar"]')).toBeNull();
      expect(host.querySelector('[data-activity-flower-companion-anchor]')).toBeNull();
      expect(host.querySelector('#redeven-activity-flower-companion')).toBeNull();
      expect(host.querySelector('#redeven-activity-flower-product')).toBeNull();
      expect(host.querySelector('[data-testid="activity-flower-composer"]')).toBeNull();
      expect(activitySurfaceLifecycleState.flowerMounts).toBe(0);
      expect(fetchLocalApiJSONMock).not.toHaveBeenCalled();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement;
      input.value = 'secret';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushAsync();
      await flushAsync();

      expect(host.textContent).not.toContain('Unlock local runtime');
      expect(host.querySelector('[data-activity-flower-bottom-bar]')).toBeNull();
      expect(host.querySelector('[data-floe-shell-slot="bottom-bar"]')).toBeNull();
      expect(host.querySelector('[data-activity-flower-companion-anchor]')).toBeTruthy();
      expect(host.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-visibility')).toBe('visible');
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('collapsed');
      const flowerSurface = host.querySelector('[data-testid="ai-page"]');
      const flowerComposer = host.querySelector('[data-testid="activity-flower-composer"]');
      expect(flowerSurface).toBeTruthy();
      expect(flowerComposer).toBeTruthy();
      expect(host.querySelectorAll('[data-testid="ai-page"]')).toHaveLength(1);
      expect(host.querySelectorAll('[data-testid="activity-flower-composer"]')).toHaveLength(1);
      expect(activitySurfaceLifecycleState.flowerMounts).toBe(1);
      expect(fetchLocalApiJSONMock).toHaveBeenCalledWith(
        '/_redeven_proxy/api/ai/readiness',
        expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) }),
      );

      (host.querySelector('[data-activity-id="ai"]') as HTMLButtonElement | null)?.click();
      await flushUntil(() => (
        host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation') === 'full_page'
      ));

      expect(host.querySelector('[data-testid="ai-page"]')).toBe(flowerSurface);
      expect(host.querySelector('[data-testid="activity-flower-composer"]')).toBe(flowerComposer);
      expect(host.querySelectorAll('[data-testid="ai-page"]')).toHaveLength(1);
      expect(host.querySelectorAll('[data-testid="activity-flower-composer"]')).toHaveLength(1);
      expect(activitySurfaceLifecycleState.flowerMounts).toBe(1);
    } finally {
      dispose();
    }
  });

  it('renders one access gate when desktop KeepAlive has mounted both views', async () => {
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: false });
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => host.querySelectorAll('#redeven-access-password').length > 0, 40);
      findButtonByText(host, 'Workbench')?.click();
      await flushUntil(() => Boolean(host.querySelector('[data-testid="display-mode-view-workbench"]')), 40);

      expect(host.querySelectorAll('#redeven-access-password')).toHaveLength(1);
      expect(host.querySelectorAll('#redeven-access-password-help')).toHaveLength(1);
      expect(host.querySelectorAll('#redeven-access-gate-title')).toHaveLength(1);
    } finally {
      dispose();
    }
  });

  it.each([true, false])('labels the field and classifies unlock feedback (invalid password: %s)', async (invalidPassword) => {
    const { AccessUnlockError } = await import('./services/accessUnlockError');
    unlockLocalAccessMock.mockRejectedValueOnce(invalidPassword
      ? new AccessUnlockError({ message: 'Wrong password.', code: 'ACCESS_PASSWORD_INVALID', status: 401 })
      : new Error('Connection interrupted.'));

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const label = host.querySelector('label[for="redeven-access-password"]');
      const input = host.querySelector('#redeven-access-password') as HTMLInputElement | null;
      const help = host.querySelector('#redeven-access-password-help');
      const notice = host.querySelector('#redeven-access-notice');

      expect(label?.textContent).toContain('Access password');
      expect(input).toBeTruthy();
      expect(input?.getAttribute('aria-describedby')).toContain('redeven-access-password-help');
      expect(help?.textContent).toContain('Use the full Local UI password');
      expect(notice?.textContent).toContain('Password verification stays inside the Runtime-managed session');

      input!.value = 'bad-secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushAsync();
      await flushAsync();

      const error = host.querySelector('#redeven-access-error');
      expect(error?.getAttribute('role')).toBe('alert');
      expect(error?.textContent).toContain(invalidPassword ? 'The access password is incorrect.' : 'Connection interrupted.');
      expect(input?.getAttribute('aria-invalid')).toBe(String(invalidPassword));
      expect(document.activeElement).toBe(input);
    } finally {
      dispose();
    }
  });

  it('shows the retry countdown and disables unlock while access retries are cooling down', async () => {
    vi.useFakeTimers();
    const { AccessUnlockError } = await import('./services/accessUnlockError');
    unlockLocalAccessMock.mockRejectedValueOnce(new AccessUnlockError({
      message: 'Too many incorrect password attempts.',
      status: 429,
      code: 'ACCESS_PASSWORD_RETRY_LATER',
      retryAfterMs: 30_000,
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const input = host.querySelector('#redeven-access-password') as HTMLInputElement | null;
      input!.value = 'bad-secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushAsync();
      await flushAsync();
      await flushAsync();

      const help = host.querySelector('#redeven-access-password-help');
      const button = host.querySelector('button[type="submit"]') as HTMLButtonElement | null;

      expect(help?.textContent).toContain('Try again in 30s');
      expect(input?.getAttribute('aria-invalid')).toBe('false');
      expect(button?.disabled).toBe(true);
      expect(button?.textContent).toContain('Retry in 30s');

      await vi.advanceTimersByTimeAsync(30_000);
      await flushAsync();

      expect(help?.textContent).not.toContain('Try again in');
      expect(button?.disabled).toBe(false);
      expect(button?.textContent).toContain('Unlock');
    } finally {
      dispose();
    }
  });

  it('reuses an existing unlocked local session without prompting for password', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      expect(host.textContent).not.toContain('Unlock local runtime');
      expect(host.querySelector('input[type="password"]')).toBeFalsy();
      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(unlockLocalAccessMock).not.toHaveBeenCalled();
      expect(accessResumeMock).not.toHaveBeenCalled();
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
    } finally {
      dispose();
    }
  });

  it('returns a revoked local session to the access gate without retrying its terminal connection', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => protocolSnapshot.state === 'connected');
      await flushAsync();
      getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: false });
      publishProtocolSnapshot({ state: 'failed', attempt: 1,
        failure: { phase: 'session', code: 'canceled' }, retryDisposition: { kind: 'terminal' } });
      await flushAsync();
      expect(host.textContent).toContain('Unlock local runtime');
      expect(host.querySelector('input[type="password"]')).toBeTruthy();
      expect(getLocalAccessStatusMock).toHaveBeenCalledTimes(2);
      expect(retryNowMock).not.toHaveBeenCalled();
      expect(replaceConnectionMock).not.toHaveBeenCalled();

      refreshLocalRuntimeMock.mockResolvedValue({
        mode: 'local', env_public_id: 'env_local',
        access_status: { password_required: true, unlocked: true },
      });
      const password = host.querySelector('input[type="password"]') as HTMLInputElement;
      password.value = 'secret';
      password.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushUntil(() => replaceConnectionMock.mock.calls.length === 1);
      await flushAsync();
      expect(protocolSnapshot.state).toBe('connected');
      expect(host.textContent).not.toContain('Connection needs attention');
      expect(host.querySelector('[data-testid="connection-recovery-view"]')).toBeNull();
    } finally { dispose(); }
  });

  it('ignores a stale access check after a replacement local session connects', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => protocolSnapshot.state === 'connected');
      await flushAsync();
      const check = deferred<{ password_required: boolean; unlocked: boolean }>();
      getLocalAccessStatusMock.mockReturnValueOnce(check.promise);
      publishProtocolSnapshot({ state: 'closed', attempt: 1 });
      await flushAsync();
      expect(getLocalAccessStatusMock).toHaveBeenCalledTimes(2);
      publishProtocolConnected();
      await flushAsync();
      check.resolve({ password_required: true, unlocked: false });
      await flushAsync();
      expect(host.textContent).not.toContain('Unlock local runtime');
      expect(protocolSnapshot.state).toBe('connected');
    } finally { dispose(); }
  });

  it('preserves the Desktop provider session label during local-route recovery', async () => {
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    installDesktopSessionContext({
      sessionSource: 'provider_environment',
      label: 'Acme Desktop',
      localEnvironmentID: 'provider:https%3A%2F%2Fredeven.test:env:env_provider',
      envPublicID: 'env_provider',
    });
    getEnvironmentMock.mockImplementation(async (request: { source?: string; envId?: string }) => {
      return {
        public_id: request.envId || 'env_local',
        name: 'Local runtime',
        namespace_public_id: 'ns_local',
        status: 'online',
        lifecycle_status: 'running',
        permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true, is_owner: true },
      };
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => protocolSnapshot.state === 'connected' && getEnvironmentMock.mock.calls.length > 0, 40);
      publishProtocolWaiting({ code: 'AGENT_OFFLINE', status: 503, message: 'Runtime is offline' });
      await flushAsync();

      expect(host.textContent).toContain('Acme Desktop');
      expect(host.querySelector('[data-environment-runtime-trigger]')).toBeNull();
      expect(window.sessionStorage.getItem('redeven_env_public_id')).toBe('env_provider');
      expect(getEnvironmentMock).toHaveBeenCalledWith({ source: 'local', envId: 'env_local' });
      expect(getEnvironmentMock).not.toHaveBeenCalledWith({ source: 'controlplane', envId: 'env_provider' });
      expect(getEnvironmentMock.mock.calls.every(([request]) => request?.source === 'local')).toBe(true);
    } finally {
      dispose();
    }
  });

  const nonProviderRemoteDesktopCases = [
    {
      sessionSource: 'external_local_ui' as const,
      label: 'External Local UI',
      localEnvironmentID: 'https://127.0.0.1:24000/',
    },
    {
      sessionSource: 'ssh_environment' as const,
      label: 'SSH Workstation',
      localEnvironmentID: 'ssh:workstation:2222:key_agent:remote_default',
    },
  ];

  for (const testCase of nonProviderRemoteDesktopCases) {
    it(`preserves the ${testCase.sessionSource} session label during local-route recovery`, async () => {
      window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
      getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
      installDesktopSessionContext({
        sessionSource: testCase.sessionSource,
        label: testCase.label,
        localEnvironmentID: testCase.localEnvironmentID,
      });

      const host = document.createElement('div');
      document.body.appendChild(host);

      const { EnvAppShell } = await import('./EnvAppShell');
      const dispose = render(() => <EnvAppShell />, host);

      try {
        await flushUntil(() => protocolSnapshot.state === 'connected' && getEnvironmentMock.mock.calls.length > 0, 40);
        publishProtocolWaiting({ code: 'AGENT_OFFLINE', status: 503, message: 'Runtime is offline' });
        await flushAsync();

        expect(host.textContent).toContain(testCase.label);
        expect(host.querySelector('[data-environment-runtime-trigger]')).toBeNull();
        expect(host.textContent).not.toContain('Provider');
        expect(getEnvironmentMock).toHaveBeenCalledWith({ source: 'local', envId: 'env_local' });
        expect(getEnvironmentMock).not.toHaveBeenCalledWith({ source: 'controlplane', envId: testCase.localEnvironmentID });
        expect(getEnvironmentMock.mock.calls.every(([request]) => request?.source === 'local')).toBe(true);
      } finally {
        dispose();
      }
    });
  }

  it('switches local direct reconnect into runtime waiting and reconnects after the runtime comes back', async () => {
    vi.useFakeTimers();
    getLocalAccessStatusMock.mockReset();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
      publishProtocolWaiting({ code: 'AGENT_OFFLINE', status: 503, message: 'Runtime is offline' });
      await flushAsync();

      expect(host.querySelector('[data-testid="connection-recovery-view"]')).toBeTruthy();
      expect(host.textContent).toContain('Restoring connection');
      expect(host.querySelector('[data-testid="workbench-page"]')?.closest('[aria-hidden="true"]')).toBeNull();
      expect(retryNowMock).not.toHaveBeenCalled();

      const initialConnectionConfig = protocolConnectionConfig;
      publishProtocolConnected('client-local-recovered', 1);
      await flushAsync();
      await vi.advanceTimersByTimeAsync(1_500);
      await flushAsync();

      expect(getLocalAccessStatusMock).toHaveBeenCalledTimes(1);
      expect(retryNowMock).not.toHaveBeenCalled();
      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(protocolConnectionConfig).toBe(initialConnectionConfig);
      expect(protocolConnectionConfig?.source).toBe(localArtifactSource);
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
      expect(protocolSnapshot.state).toBe('connected');
    } finally {
      dispose();
    }
  });

  it.each(['local', 'remote'] as const)('stops automatic recovery, ignores browser wake, and resumes the retained %s workspace', async (mode) => {
    if (mode === 'remote') {
      getLocalRuntimeMock.mockResolvedValue(null);
      getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');
      accessStatusMock.mockResolvedValue({ passwordRequired: false, unlocked: true });
      getEnvAppAccessStatusMock.mockReset();
      getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    }
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => protocolSnapshot.state === 'connected');
      const workspace = host.querySelector('[data-testid="workbench-page"]');
      publishProtocolWaiting(new Error('Runtime restarting'));
      await flushAsync();
      expect(host.querySelector('[data-recovery-compact]')).toBeTruthy();
      expect(host.querySelector('[role="timer"]')).toBeNull();
      const stop = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Stop retrying');
      expect(stop).toBeTruthy();
      stop!.click();
      await flushAsync();
      expect(disconnectMock).toHaveBeenCalledOnce();
      expect(host.querySelector('[data-recovery-state="paused"]')).toBeTruthy();
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('focus'));
      await flushAsync();
      expect(retryNowMock).not.toHaveBeenCalled();
      expect(replaceConnectionMock).not.toHaveBeenCalled();
      const resume = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Resume connection');
      resume!.click();
      await flushUntil(() => protocolSnapshot.state === 'connected');
      expect(replaceConnectionMock).toHaveBeenCalledOnce();
      expect(host.querySelector('[data-testid="workbench-page"]')).toBe(workspace);
      expect(host.querySelector('[data-testid="connection-recovery-view"]')).toBeNull();
    } finally { dispose(); }
  });

  it('nudges the existing waiting controller on browser wake without replacing its authority', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => protocolSnapshot.state === 'connected');
      publishProtocolWaiting({ code: 'AGENT_OFFLINE', message: 'Runtime is offline' });
      await flushAsync();
      window.dispatchEvent(new Event('online'));
      await flushAsync();
      expect(retryNowMock).toHaveBeenCalledTimes(1);
      expect(replaceConnectionMock).not.toHaveBeenCalled();
      expect(connectMock).toHaveBeenCalledTimes(1);
    } finally { dispose(); }
  });

  it('does not claim to retry after the connection owner has disconnected', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => protocolSnapshot.state === 'connected');
      await flushAsync();
      publishProtocolSnapshot({ state: 'idle', attempt: 0 });
      await flushAsync();
      expect(host.querySelector('[data-recovery-state="failed"]')).toBeTruthy();
      expect(host.textContent).not.toContain('Reconnecting');
      expect(host.querySelector('[data-recovery-activity]')).toBeNull();
    } finally { dispose(); }
  });

  it('does not recreate a terminal connection when the browser wakes', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => protocolSnapshot.state === 'connected');
      publishProtocolSnapshot({ state: 'failed', attempt: 1,
        failure: { phase: 'artifact', code: 'UNAUTHORIZED' }, retryDisposition: { kind: 'terminal' } });
      await flushAsync();
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('pageshow'));
      await flushAsync();
      expect(retryNowMock).not.toHaveBeenCalled();
      expect(replaceConnectionMock).not.toHaveBeenCalled();
      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-recovery-state="failed"]')).not.toBeNull();
      expect(host.textContent).toContain('Connection needs attention');
      expect(host.textContent).not.toContain('Reconnecting');
    } finally { dispose(); }
  });

  it('starts plugin requests only after the newest local session binding is ready', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: true });
    const firstReady = deferred<void>();
    const secondReady = deferred<void>();
    waitForLocalPluginSessionReadyMock
      .mockImplementationOnce(() => firstReady.promise)
      .mockImplementationOnce(() => secondReady.promise);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => waitForLocalPluginSessionReadyMock.mock.calls.length === 1);
      const pluginCredential = await import('./services/pluginSessionCredential');
      expect(pluginCredential.readPluginSessionCredential()).toBe('');
      expect(pluginLifecycleMocks.loadInventoryProjection).not.toHaveBeenCalled();
      expect(pluginLifecycleMocks.recoverEnabled).not.toHaveBeenCalled();

      await localDirectArtifactSourceOptions.beforeAcquire?.({ signal: new AbortController().signal });
      const secondBinding = pluginCredential.replacePendingPluginSessionCredential('ch_attempt_2', 'credential-2');
      expect(secondBinding).toBeTruthy();
      localDirectArtifactSourceOptions.afterCredentialStaged?.(secondBinding);
      publishProtocolConnected('client-local-second');

      await flushUntil(() => waitForLocalPluginSessionReadyMock.mock.calls.length === 2);
      const firstSignal = waitForLocalPluginSessionReadyMock.mock.calls[0]?.[1] as AbortSignal;
      expect(firstSignal.aborted).toBe(true);
      firstReady.resolve();
      await firstReady.promise;
      await flushAsync();
      expect(pluginCredential.readPluginSessionCredential()).toBe('');
      expect(pluginLifecycleMocks.loadInventoryProjection).not.toHaveBeenCalled();
      expect(pluginLifecycleMocks.recoverEnabled).not.toHaveBeenCalled();

      secondReady.resolve();
      await flushUntil(() => pluginLifecycleMocks.loadInventoryProjection.mock.calls.length === 1);
      await flushUntil(() => pluginLifecycleMocks.recoverEnabled.mock.calls.length === 1);
      expect(pluginCredential.readPluginSessionCredential()).toBe('credential-2');
    } finally {
      dispose();
    }
  });

  it('moves to connection recovery when readiness times out without a plugin notification', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: true });
    waitForLocalPluginSessionReadyMock.mockRejectedValueOnce(Object.assign(
      new Error('Plugin session is still starting.'),
      { status: 503, code: 'LOCAL_PLUGIN_SESSION_STARTING' },
    ));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => waitForLocalPluginSessionReadyMock.mock.calls.length === 1);
      await flushUntil(() => disconnectMock.mock.calls.length === 1);
      expect(host.querySelector('[data-testid="connection-recovery-view"]')).toBeTruthy();
      expect(pluginLifecycleMocks.loadInventoryProjection).not.toHaveBeenCalled();
      expect(pluginLifecycleMocks.recoverEnabled).not.toHaveBeenCalled();
      expect(host.textContent).not.toContain('Plugin session is still starting.');
    } finally {
      dispose();
    }
  });

  it('retains the first Activity Flower through recovery and withdraws it on access loss', async () => {
    vi.useFakeTimers();
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    getLocalAccessStatusMock.mockReset();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: true });
    const requestAnimationFrameMock = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    const getBoundingClientRectMock = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.matches('[data-activity-flower-full-page-host]')
        ? testDOMRect(64, 48, 896, 672)
        : testDOMRect(0, 0, 0, 0);
    });
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => Boolean(host.querySelector('[data-activity-id="ai"]')), 40);
      (host.querySelector('[data-activity-id="ai"]') as HTMLButtonElement).click();
      await flushUntil(() => host.querySelector('[data-testid="ai-page"]')?.getAttribute('data-engaged') === 'true', 40);

      const companion = host.querySelector('#redeven-activity-flower-companion') as HTMLElement;
      const flowerSurface = host.querySelector('[data-testid="ai-page"]') as HTMLElement;
      const companionInert = () => Boolean((companion as HTMLElement & { inert?: boolean }).inert);
      expect(companion.getAttribute('data-companion-visibility')).toBe('hidden');
      expect(companion.getAttribute('aria-hidden')).toBe('true');
      expect(companionInert()).toBe(true);
      expect(flowerSurface.dataset.engaged).toBe('true');
      expect(flowerSurface.dataset.transcriptVisible).toBe('true');
      expect(flowerSurface.dataset.presenceOwner).toBe('true');
      expect(activitySurfaceLifecycleState.flowerMounts).toBe(1);
      expect(activitySurfaceLifecycleState.flowerCleanups).toBe(0);

      publishProtocolWaiting({ code: 'AGENT_OFFLINE', status: 503, message: 'Runtime is offline' });
      await flushAsync();

      expect(host.querySelector('[data-testid="connection-recovery-view"]')).toBeTruthy();
      expect(host.querySelector('#redeven-activity-flower-companion')).toBe(companion);
      expect(host.querySelector('[data-testid="ai-page"]')).toBe(flowerSurface);
      expect(companion.getAttribute('aria-hidden')).toBe('true');
      expect(companionInert()).toBe(true);
      expect(flowerSurface.dataset.engaged).toBe('true');
      expect(flowerSurface.dataset.transcriptVisible).toBe('true');
      expect(flowerSurface.dataset.presenceOwner).toBe('true');
      expect(activitySurfaceLifecycleState.flowerMounts).toBe(1);
      expect(activitySurfaceLifecycleState.flowerCleanups).toBe(0);

      publishProtocolSnapshot({ state: 'connecting', attempt: 1 });
      await flushAsync();
      publishLocalAccessExpired();
      await flushUntil(() => flowerSurface.dataset.presenceOwner === 'false', 40);

      expect(getLocalAccessStatusMock).toHaveBeenCalledTimes(1);
      expect(retryNowMock).not.toHaveBeenCalled();
      expect(host.querySelector('#redeven-activity-flower-companion')).toBe(companion);
      expect(host.querySelector('[data-testid="ai-page"]')).toBe(flowerSurface);
      expect(companion.getAttribute('aria-hidden')).toBe('true');
      expect(companionInert()).toBe(true);
      expect(flowerSurface.dataset.engaged).toBe('false');
      expect(flowerSurface.dataset.transcriptVisible).toBe('false');
      expect(flowerSurface.dataset.presenceOwner).toBe('false');
      expect(activitySurfaceLifecycleState.flowerMounts).toBe(1);
      expect(activitySurfaceLifecycleState.flowerCleanups).toBe(0);
    } finally {
      dispose();
      getBoundingClientRectMock.mockRestore();
      requestAnimationFrameMock.mockRestore();
    }
  });

  it('returns to the local password prompt after restart invalidates the local access session', async () => {
    vi.useFakeTimers();
    getLocalAccessStatusMock.mockReset();
    getLocalAccessStatusMock.mockResolvedValue({ password_required: true, unlocked: true });
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
      publishProtocolWaiting({ code: 'AGENT_OFFLINE', status: 503, message: 'Runtime is offline' });
      await flushAsync();
      expect(host.querySelector('[data-testid="connection-recovery-view"]')).toBeTruthy();

      publishProtocolSnapshot({ state: 'connecting', attempt: 1 });
      await flushAsync();
      publishLocalAccessExpired();
      await flushUntil(() => Boolean(host.querySelector('input[type="password"]')), 40);

      expect(host.textContent).toContain('Unlock local runtime');
      expect(host.textContent).toContain('Your runtime session is no longer valid. Sign in again to continue.');
      expect(host.querySelector('input[type="password"]')?.getAttribute('aria-invalid')).toBe('false');
      expect(host.querySelector('[data-testid="connection-recovery-view"]')).toBeFalsy();
      expect(retryNowMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('pauses pending AI readiness across local relock and refreshes once after regrant', async () => {
    await import('@floegence/floe-webapp-boot');
    vi.useFakeTimers();
    const lateReadiness = deferred<Record<string, unknown>>();
    fetchLocalApiJSONMock.mockReset()
      .mockImplementationOnce(() => lateReadiness.promise)
      .mockResolvedValue({
        state: 'ready',
        reason_code: '',
        retryable: false,
        safe_to_retry: false,
      });
    getLocalAccessStatusMock.mockReset()
      .mockResolvedValue({ password_required: true, unlocked: false });
    refreshLocalRuntimeMock.mockResolvedValue({
      mode: 'local',
      env_public_id: 'env_local',
      access_status: { password_required: true, unlocked: true },
    });
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => Boolean(host.querySelector('input[type="password"]')), 40);
      expect(fetchLocalApiJSONMock).not.toHaveBeenCalled();

      const firstInput = host.querySelector('input[type="password"]') as HTMLInputElement;
      firstInput.value = 'secret';
      firstInput.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushUntil(() => fetchLocalApiJSONMock.mock.calls.length === 1, 40);
      await flushUntil(() => protocolSnapshot.state === 'connected' && Boolean(host.querySelector('[data-testid="workbench-page"]')), 40);
      await flushAsync();

      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(replaceConnectionMock).not.toHaveBeenCalled();
      const initialConnectionConfig = protocolConnectionConfig;
      expect(initialConnectionConfig?.source).toBe(localArtifactSource);

      publishProtocolWaiting({ code: 'AGENT_OFFLINE', status: 503, message: 'Runtime is offline' });
      await flushAsync();
      publishProtocolSnapshot({ state: 'connecting', attempt: 1 });
      await flushAsync();
      publishLocalAccessExpired();
      await flushUntil(() => Boolean(host.querySelector('input[type="password"]')), 40);
      expect(retryNowMock).not.toHaveBeenCalled();

      lateReadiness.resolve({
        state: 'inspecting',
        reason_code: '',
        retryable: false,
        safe_to_retry: false,
      });
      await flushAsync();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(fetchLocalApiJSONMock).toHaveBeenCalledTimes(1);

      const input = host.querySelector('input[type="password"]') as HTMLInputElement;
      input.value = 'secret-again';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushUntil(() => fetchLocalApiJSONMock.mock.calls.length === 2, 40);
      await flushUntil(() => replaceConnectionMock.mock.calls.length === 1, 40);

      expect(unlockLocalAccessMock).toHaveBeenLastCalledWith('secret-again');
      expect(fetchLocalApiJSONMock).toHaveBeenCalledTimes(2);
      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(replaceConnectionMock).toHaveBeenCalledTimes(1);
      const replacementConnectionConfig = replaceConnectionMock.mock.calls[0]?.[0];
      expect(replacementConnectionConfig).not.toBe(initialConnectionConfig);
      expect(replacementConnectionConfig?.lifecycle).not.toBe(initialConnectionConfig?.lifecycle);
      expect(() => initialConnectionConfig?.lifecycle?.synchronize(protocolSnapshot)).toThrow('acquisition_lifecycle_disposed');
      expect(protocolConnectionConfig).toBe(replacementConnectionConfig);
      expect(protocolConnectionConfig?.source).toBe(localArtifactSource);
    } finally {
      dispose();
    }
  });
});


describe('EnvAppShell remote access gate', () => {
  it('shows a neutral checking gate while remote access is still resolving', async () => {
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');

    const accessDeferred = deferred<{ password_required: boolean; unlocked: boolean }>();
    getEnvAppAccessStatusMock.mockReset();
    getEnvAppAccessStatusMock.mockReturnValueOnce(accessDeferred.promise);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      expect(host.textContent).toContain('Preparing secure access');
      expect(host.textContent).toContain('Checking secure access...');
      expect(host.textContent).not.toContain('Unlock runtime');
      expect(host.querySelector('input[type="password"]')).toBeFalsy();
      expect(connectMock).not.toHaveBeenCalled();

      accessDeferred.resolve({ password_required: true, unlocked: false });
      await flushAsync();
      await flushAsync();

      expect(host.textContent).toContain('Unlock runtime');
      expect(host.querySelector('input[type="password"]')).toBeTruthy();
    } finally {
      dispose();
    }
  });

  it('keeps the app blocked until access resume finishes', async () => {
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');

    const resumeDeferred = deferred<void>();
    accessResumeMock.mockImplementationOnce(async ({ token }: { token: string }) => {
      resumeCalls.push(token);
      await resumeDeferred.promise;
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement | null;
      expect(input).toBeTruthy();
      input!.value = 'secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));

      const form = host.querySelector('form');
      expect(form).toBeTruthy();
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushAsync();
      await flushAsync();

      expect(accessResumeMock).toHaveBeenCalledWith({ token: 'resume123' });
      expect(host.textContent).toContain('Preparing secure session');
      expect(innerProviderState.accessReady()).toBe(false);
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeNull();

      resumeDeferred.resolve();
      await flushAsync();
      await flushAsync();

      expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
      expect(host.textContent).not.toContain('Preparing secure session');
      expect(innerProviderState.accessReady()).toBe(true);
    } finally {
      dispose();
    }
  });

  it('loads the real terminal catalogs only after each remote channel resumes access', async () => {
    innerProviderState.useActualCatalog = true;
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');
    accessStatusMock.mockResolvedValue({ passwordRequired: true, unlocked: false });
    const initialResume = deferred<void>();
    const nextResume = deferred<void>();
    accessResumeMock.mockImplementationOnce(() => initialResume.promise).mockImplementationOnce(() => nextResume.promise);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const catalogs = [terminalListSessionsMock, terminalListGroupsMock, terminalListViewsMock];
    try {
      await flushAsync();
      const input = host.querySelector('input[type="password"]') as HTMLInputElement;
      input.value = 'secret';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushUntil(() => accessResumeMock.mock.calls.length === 1);
      expect(innerProviderState.accessReady()).toBe(false);
      for (const list of catalogs) expect(list).not.toHaveBeenCalled();
      initialResume.resolve();
      await flushUntil(() => Boolean(innerProviderState.catalog?.hydrated() && innerProviderState.catalog?.viewCatalog.ready()), 40);
      expect(innerProviderState.catalog?.error()).toBeNull();
      expect(innerProviderState.accessReady()).toBe(true);
      const counts = catalogs.map(list => list.mock.calls.length);
      expect(counts.every(count => count > 0)).toBe(true);

      publishProtocolWaiting(new Error('network interrupted'));
      await flushAsync();
      expect(innerProviderState.accessReady()).toBe(false);
      publishProtocolConnected('replacement-channel');
      await flushUntil(() => accessResumeMock.mock.calls.length === 2);
      expect(innerProviderState.accessReady()).toBe(false);
      expect(catalogs.map(list => list.mock.calls.length)).toEqual(counts);
      nextResume.resolve();
      await flushUntil(() => catalogs.every((list, index) => list.mock.calls.length > counts[index]), 40);
      expect(innerProviderState.accessReady()).toBe(true);
      expect(innerProviderState.catalog?.error()).toBeNull();
      expect(innerProviderState.catalog?.viewCatalog.error()).toBeNull();
    } finally {
      initialResume.resolve();
      nextResume.resolve();
      dispose();
    }
  });

  it.each(['confirmed', 'rejected'] as const)('ignores %s access from a retired channel before hydrating the replacement catalogs', async (outcome) => {
    innerProviderState.useActualCatalog = true;
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');
    getEnvAppAccessStatusMock.mockReset().mockResolvedValue({ password_required: false, unlocked: true });
    const retiredStatus = deferred<{ passwordRequired: boolean; unlocked: boolean }>();
    const currentStatus = deferred<{ passwordRequired: boolean; unlocked: boolean }>();
    accessStatusMock.mockImplementationOnce(() => retiredStatus.promise).mockImplementationOnce(() => currentStatus.promise);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const catalogs = [terminalListSessionsMock, terminalListGroupsMock, terminalListViewsMock];
    try {
      await flushUntil(() => accessStatusMock.mock.calls.length === 1);
      publishProtocolConnected('replacement-channel');
      if (outcome === 'confirmed') retiredStatus.resolve({ passwordRequired: false, unlocked: true });
      else retiredStatus.reject(Object.assign(new Error('access password required'), { code: 423 }));
      await flushUntil(() => accessStatusMock.mock.calls.length === 2);
      expect(innerProviderState.accessReady()).toBe(false);
      for (const list of catalogs) expect(list).not.toHaveBeenCalled();
      currentStatus.resolve({ passwordRequired: false, unlocked: true });
      await flushUntil(() => Boolean(innerProviderState.catalog?.hydrated() && innerProviderState.catalog?.viewCatalog.ready()), 40);
      expect(innerProviderState.accessReady()).toBe(true);
      expect(innerProviderState.catalog?.error()).toBeNull();
      expect(accessResumeMock).not.toHaveBeenCalled();
      expect(disconnectMock).not.toHaveBeenCalled();
    } finally {
      retiredStatus.resolve({ passwordRequired: false, unlocked: true });
      currentStatus.resolve({ passwordRequired: false, unlocked: true });
      dispose();
    }
  });

  it('waits for the secure session before refreshing AI readiness after remote unlock', async () => {
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');
    const connectDeferred = deferred<void>();
    connectMock.mockImplementationOnce(async () => {
      publishProtocolSnapshot({ state: 'connecting', attempt: protocolSnapshot.attempt + 1 });
      await connectDeferred.promise;
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      expect(fetchLocalApiJSONMock).not.toHaveBeenCalled();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement;
      input.value = 'secret';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushUntil(() => protocolSnapshot.state === 'connecting');

      expect(unlockEnvAppAccessMock).toHaveBeenCalledWith('secret');
      expect(protocolSnapshot.state).toBe('connecting');
      expect(accessResumeMock).not.toHaveBeenCalled();
      expect(host.textContent).toContain('Preparing secure session');
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeNull();
      expect(fetchLocalApiJSONMock).not.toHaveBeenCalled();
      publishProtocolConnected();
      await flushUntil(() => fetchLocalApiJSONMock.mock.calls.length > 0);
      expect(fetchLocalApiJSONMock).toHaveBeenCalledWith(
        '/_redeven_proxy/api/ai/readiness',
        expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) }),
      );
    } finally {
      connectDeferred.resolve();
      dispose();
    }
  });

  it('pauses pending AI readiness across remote relock and refreshes once after regrant', async () => {
    vi.useFakeTimers();
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');
    getEnvAppAccessStatusMock.mockReset().mockResolvedValue({ password_required: true, unlocked: false });
    const lateReadiness = deferred<Record<string, unknown>>();
    fetchLocalApiJSONMock.mockReset()
      .mockImplementationOnce(() => lateReadiness.promise)
      .mockResolvedValue({
        state: 'ready',
        reason_code: '',
        retryable: false,
        safe_to_retry: false,
      });
    const resumeFailure = deferred<void>();
    accessResumeMock.mockReset()
      .mockImplementationOnce(async () => {
        await resumeFailure.promise;
        throw Object.assign(new Error('invalid resume token'), { code: 401 });
      })
      .mockResolvedValue(undefined);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      expect(fetchLocalApiJSONMock).not.toHaveBeenCalled();

      const firstInput = host.querySelector('input[type="password"]') as HTMLInputElement;
      firstInput.value = 'secret';
      firstInput.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushUntil(() => fetchLocalApiJSONMock.mock.calls.length === 1 && accessResumeMock.mock.calls.length === 1, 40);

      resumeFailure.resolve();
      await flushUntil(() => host.textContent?.includes('Unlock runtime') ?? false, 40);
      lateReadiness.resolve({
        state: 'inspecting',
        reason_code: '',
        retryable: false,
        safe_to_retry: false,
      });
      await flushAsync();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(fetchLocalApiJSONMock).toHaveBeenCalledTimes(1);

      const secondInput = host.querySelector('input[type="password"]') as HTMLInputElement;
      secondInput.value = 'secret-again';
      secondInput.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushUntil(() => fetchLocalApiJSONMock.mock.calls.length === 2, 40);

      expect(unlockEnvAppAccessMock).toHaveBeenLastCalledWith('secret-again');
      expect(fetchLocalApiJSONMock).toHaveBeenCalledTimes(2);
    } finally {
      dispose();
    }
  });

  it('exposes retry and reload actions after the secure-session resume times out', async () => {
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');

    vi.useFakeTimers();
    accessResumeMock.mockImplementationOnce(async ({ token }: { token: string }) => {
      resumeCalls.push(token);
      await new Promise<void>(() => {});
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement | null;
      expect(input).toBeTruthy();
      input!.value = 'secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));

      const form = host.querySelector('form');
      expect(form).toBeTruthy();
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);

      expect(host.textContent).toContain('Preparing secure session');
      expect(findButtonByText(host, 'Preparing secure session...')).toBeTruthy();
      expect(findButtonByText(host, 'Reload page')).toBeTruthy();

      await vi.advanceTimersByTimeAsync(15_000);
      await flushAsync();

      expect(host.textContent).toContain('Failed to prepare the secure session');
      const retryButton = findButtonByText(host, 'Retry connection');
      expect(retryButton).toBeTruthy();
      expect(retryButton?.disabled).toBe(false);
      expect(findButtonByText(host, 'Reload page')).toBeTruthy();
      expect(Array.from(host.querySelectorAll('button')).filter((node) => node.textContent?.includes('Retry connection')).length).toBe(1);

      findButtonByText(host, 'Reload page')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(reloadCurrentPageMock).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
    }
  });

  it('retries with a fresh connection after a timed-out secure-session resume', async () => {
    await import('@floegence/floe-webapp-boot');
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');

    vi.useFakeTimers();
    let statusCalls = 0;
    accessStatusMock.mockImplementation(async () => {
      statusCalls += 1;
      return { passwordRequired: true, unlocked: false };
    });
    accessResumeMock
      .mockImplementationOnce(async ({ token }: { token: string }) => {
        resumeCalls.push(token);
        await new Promise<void>(() => {});
      })
      .mockImplementationOnce(async ({ token }: { token: string }) => {
        resumeCalls.push(token);
      });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement | null;
      expect(input).toBeTruthy();
      input!.value = 'secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));

      const form = host.querySelector('form');
      expect(form).toBeTruthy();
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(15_000);
      await flushAsync();

      expect(connectMock).toHaveBeenCalledTimes(1);
      const initialConnectionConfig = connectMock.mock.calls[0]?.[0];
      const disconnectCallsBeforeRetry = disconnectMock.mock.calls.length;
      expect(disconnectCallsBeforeRetry).toBe(1);
      const retryButton = findButtonByText(host, 'Retry connection');
      expect(retryButton).toBeTruthy();
      expect(retryButton?.disabled).toBe(false);
      retryButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
      await flushUntil(() => replaceConnectionMock.mock.calls.length === 1);

      expect(disconnectMock).toHaveBeenCalledTimes(disconnectCallsBeforeRetry);
      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(replaceConnectionMock).toHaveBeenCalledTimes(1);
      const retriedConnectionConfig = replaceConnectionMock.mock.calls[0]?.[0];
      expect(retriedConnectionConfig).not.toBe(initialConnectionConfig);
      expect(retriedConnectionConfig?.source).toBe(remoteArtifactSource);
      expect(retriedConnectionConfig?.source).toBe(initialConnectionConfig?.source);
      expect(retriedConnectionConfig?.lifecycle).not.toBe(initialConnectionConfig?.lifecycle);
      expect(() => initialConnectionConfig?.lifecycle?.synchronize(protocolSnapshot)).toThrow('acquisition_lifecycle_disposed');
      expect(accessResumeMock).toHaveBeenCalledTimes(2);
      expect(resumeCalls).toEqual(['resume123', 'resume123']);
      expect(statusCalls).toBeGreaterThanOrEqual(2);
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
      expect(host.textContent).not.toContain('Secure session needs attention');
    } finally {
      dispose();
    }
  });

  it('returns to the password prompt when the resume token is rejected', async () => {
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');
    accessResumeMock.mockRejectedValueOnce(Object.assign(new Error('invalid resume token'), { code: 401 }));

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement | null;
      expect(input).toBeTruthy();
      input!.value = 'secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));

      const form = host.querySelector('form');
      expect(form).toBeTruthy();
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushAsync();
      await flushAsync();

      expect(accessResumeMock).toHaveBeenCalledWith({ token: 'resume123' });
      expect(host.textContent).toContain('Unlock runtime');
      expect(host.textContent).toContain('Your runtime session is no longer valid. Sign in again to continue.');
      expect(host.querySelector('input[type="password"]')?.getAttribute('aria-invalid')).toBe('false');
      expect(host.querySelector('input[type="password"]')).toBeTruthy();
    } finally {
      dispose();
    }
  });

  it('waits for password unlock before connecting the remote runtime', async () => {
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      expect(host.textContent).toContain('Unlock runtime');
      expect(connectMock).not.toHaveBeenCalled();
      expect(getEnvironmentMock).not.toHaveBeenCalled();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement | null;
      expect(input).toBeTruthy();
      input!.value = 'secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));

      const form = host.querySelector('form');
      expect(form).toBeTruthy();
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushAsync();
      await flushAsync();

      expect(unlockEnvAppAccessMock).toHaveBeenCalledWith('secret');
      expect(getEnvAppAccessStatusMock).toHaveBeenCalledTimes(2);
      expect(connectMock).toHaveBeenCalledTimes(1);
      const remoteConnectConfig = connectMock.mock.calls[0]?.[0];
      expect(remoteConnectConfig).toMatchObject({
        source: {
          acquire: expect.any(Function),
        },
      });
      expect(accessResumeMock).toHaveBeenCalledWith({ token: 'resume123' });
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
      expect(host.textContent).not.toContain('Unlock runtime');
    } finally {
      dispose();
    }
  });

  it('passes the exact stable registered source into the remote connection lifecycle', async () => {
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');
    getEnvironmentMock.mockResolvedValue({
      public_id: 'env_demo',
      name: 'Remote runtime',
      namespace_public_id: 'ns_remote',
      status: 'online',
      lifecycle_status: 'running',
      permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true, is_owner: true },
    });
    connectArtifactEntryMock.mockResolvedValue({
      transport: 'tunnel',
      tunnel_grant: { channel_id: 'ch_remote' },
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement | null;
      expect(input).toBeTruthy();
      input!.value = 'secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushAsync();
      await flushAsync();

      const remoteConnectConfig = connectMock.mock.calls[0]?.[0] as {
        source: { acquire: (context: Readonly<{ signal: AbortSignal }>) => Promise<unknown> };
      };
      expect(remoteConnectConfig?.source).toBe(remoteArtifactSource);
      expect(createEnvProxyArtifactSourceMock).toHaveBeenCalledTimes(1);
      const sourceOptions = createEnvProxyArtifactSourceMock.mock.calls[0]?.[0] as {
        endpointId: () => string;
        floeApp: string;
        codeSpaceId: string;

        prepareAcquire: (context: Readonly<{ endpointId: string; signal: AbortSignal }>) => Promise<void>;
      };
      expect(sourceOptions.endpointId()).toBe('env_demo');
		expect(sourceOptions).toMatchObject({
			floeApp: 'com.floegence.redeven.agent',
			codeSpaceId: 'env-ui',
		});

      getEnvironmentMock.mockClear();
      connectArtifactEntryMock.mockClear();

      const signal = new AbortController().signal;
      await sourceOptions.prepareAcquire({ endpointId: 'env_demo', signal });
      const artifact = await remoteConnectConfig.source.acquire({ signal });

      expect(getEnvironmentMock).toHaveBeenCalledTimes(1);
      expect(getEnvironmentMock).toHaveBeenCalledWith({ source: 'controlplane', envId: 'env_demo' });
      expect(connectArtifactEntryMock).toHaveBeenCalledTimes(1);
      expect(connectArtifactEntryMock).toHaveBeenCalledWith({ signal });
      expect(artifact).toEqual({
        transport: 'tunnel',
        tunnel_grant: { channel_id: 'ch_remote' },
      });
    } finally {
      dispose();
    }
  });

  it('refuses to mint a remote connect artifact while the runtime is offline', async () => {
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');
    getEnvironmentMock.mockResolvedValue({
      public_id: 'env_demo',
      name: 'Remote runtime',
      namespace_public_id: 'ns_remote',
      status: 'offline',
      lifecycle_status: 'running',
      permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true, is_owner: true },
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();

      const input = host.querySelector('input[type="password"]') as HTMLInputElement | null;
      expect(input).toBeTruthy();
      input!.value = 'secret';
      input!.dispatchEvent(new Event('input', { bubbles: true }));
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await flushAsync();
      await flushAsync();

      const remoteConnectConfig = connectMock.mock.calls[0]?.[0] as {
        source: { acquire: (context: Readonly<{ signal: AbortSignal }>) => Promise<unknown> };
      };
      expect(remoteConnectConfig?.source).toBe(remoteArtifactSource);
      const sourceOptions = createEnvProxyArtifactSourceMock.mock.calls[0]?.[0] as {
        prepareAcquire: (context: Readonly<{ endpointId: string; signal: AbortSignal }>) => Promise<void>;
      };

      getEnvironmentMock.mockClear();
      connectArtifactEntryMock.mockClear();

      await expect(sourceOptions.prepareAcquire({
        endpointId: 'env_demo',
        signal: new AbortController().signal,
      })).rejects.toThrow('Runtime is offline.');
      expect(getEnvironmentMock).toHaveBeenCalledTimes(1);
      expect(getEnvironmentMock).toHaveBeenCalledWith({ source: 'controlplane', envId: 'env_demo' });
      expect(connectArtifactEntryMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('switches to waiting-for-agent mode after remote reconnect exhausts fast retries and probes again later', async () => {
    vi.useFakeTimers();
    getLocalRuntimeMock.mockResolvedValue(null);
    getEnvPublicIDFromSessionMock.mockReturnValue('env_demo');
    accessStatusMock.mockResolvedValue({ passwordRequired: false, unlocked: true });
    getEnvAppAccessStatusMock.mockReset();
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    let remoteRuntimeStatus = 'offline';
    getEnvironmentMock.mockImplementation(async () => ({
        public_id: 'env_demo',
        name: 'Remote runtime',
        namespace_public_id: 'ns_remote',
        status: remoteRuntimeStatus,
        lifecycle_status: 'running',
        permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true, is_owner: true },
      }));

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      expect(host.querySelector('[data-testid="workbench-page"]')).toBeTruthy();
      publishProtocolWaiting(
        { code: 'AGENT_OFFLINE', status: 503, message: 'Runtime is offline' },
        Date.now() + 2_000,
      );
      await flushAsync();
      expect(host.querySelector('[data-testid="connection-recovery-view"]')).toBeTruthy();
      expect(host.querySelector('[data-recovery-compact]')).toBeTruthy();
      expect(retryNowMock).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(2_000);
      await flushAsync();

      expect(getEnvironmentMock).toHaveBeenCalled();
      expect(retryNowMock).not.toHaveBeenCalled();

      remoteRuntimeStatus = 'online';
      const sourceOptions = createEnvProxyArtifactSourceMock.mock.calls[0]?.[0] as {
        prepareAcquire: (context: Readonly<{ endpointId: string; signal: AbortSignal }>) => Promise<void>;
      };
      const attempt = protocolSnapshot.attempt + 1;
      publishProtocolSnapshot({ state: 'connecting', attempt });
      await sourceOptions.prepareAcquire({
        endpointId: 'env_demo',
        signal: new AbortController().signal,
      });
      protocolSessionOrdinal += 1;
      publishProtocolSnapshot({
        state: 'connected',
        attempt,
        currentSession: { id: `client-${protocolSessionOrdinal}` },
      });
      await flushAsync();

      expect(retryNowMock).not.toHaveBeenCalled();
      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(protocolConnectionConfig?.source).toBe(remoteArtifactSource);
      expect(protocolSnapshot.state).toBe('connected');
    } finally {
      dispose();
    }
  });

  it('migrates persisted deck mode to workbench and switches between activity and workbench on desktop', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const storage = createStorageMock();
    storage.setItem('redeven_envapp_desktop_view_mode', 'deck');
    vi.stubGlobal('localStorage', storage);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushUntil(() => Boolean(host.querySelector('[data-testid="workbench-page"]')), 40);

      const workbenchPage = host.querySelector('[data-testid="workbench-page"]');
      const workbenchView = host.querySelector('[data-testid="display-mode-view-workbench"]') as HTMLElement | null;
      expect(workbenchPage).toBeTruthy();
      expect(workbenchView?.style.display).toBe('block');
      expect(storage.getItem('redeven_envapp_desktop_view_mode')).toBe('workbench');

      findButtonByText(host, 'Activity')?.click();
      await flushUntil(() => host.textContent?.includes('activity main') ?? false);

      const activityMain = Array.from(host.querySelectorAll('div')).find((element) => element.textContent === 'activity main') ?? null;
      const activityView = host.querySelector('[data-testid="display-mode-view-activity"]') as HTMLElement | null;
      expect(host.textContent).toContain('activity main');
      expect(activityMain).toBeTruthy();
      expect(activityView?.style.display).toBe('block');
      expect(host.querySelector('[data-testid="workbench-page"]')).toBe(workbenchPage);
      expect(workbenchView?.style.display).toBe('none');

      findButtonByText(host, 'Workbench')?.click();
      await flushUntil(() => workbenchView?.style.display === 'block');

      expect(host.querySelector('[data-testid="workbench-page"]')).toBe(workbenchPage);
      expect(workbenchView?.style.display).toBe('block');
      expect(activityView?.style.display).toBe('none');
      expect(Array.from(host.querySelectorAll('div')).find((element) => element.textContent === 'activity main') ?? null).toBe(activityMain);
    } finally {
      dispose();
    }
  });

  it('forces activity mode on mobile and hides the mode switcher', async () => {
    layoutIsMobile = true;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      expect(host.textContent).toContain('activity main');
      expect(host.querySelector('[data-testid="workbench-page"]')).toBeNull();
      expect(findButtonByText(host, 'Activity')).toBeUndefined();
      expect(findButtonByText(host, 'Workbench')).toBeUndefined();
    } finally {
      dispose();
    }
  });
  it('refreshes external lifecycle changes and avoids enabling an already enabled plugin', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const enabled = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(enabled);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(workbenchPluginSurfaceState.host), 60);
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      const target = enabled.items[0].defaultLaunchTarget!;
      const disabled = examplePluginProjection('disabled');
      pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(disabled);
      expect(await workbenchPluginSurfaceState.host.refreshInventory()).toBe(true);
      const resolution = workbenchPluginSurfaceState.host.resolveSurface(target);
      expect(resolution.status).toBe('disabled');
      const newer = { items: enabled.items.map((item: any) => ({ ...item, managementRevision: 13,
        defaultLaunchTarget: { ...item.defaultLaunchTarget, expectedManagementRevision: 13 } })) };
      pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(newer);
      pluginLifecycleMocks.execute.mockClear();
      resolution.action.run();
      await flushUntil(() => workbenchPluginSurfaceState.host.resolveSurface(target).status === 'ready');
      expect(workbenchPluginSurfaceState.host.resolveSurface(target).target.expectedManagementRevision).toBe(13);
      expect(pluginLifecycleMocks.execute).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('keeps the workbench connected during a pending surface inventory refresh', async () => {
    workbenchPluginSurfaceState.readSurface = true;
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    const read = deferred<PluginInventoryProjection>();
    try {
      await flushUntil(() => Boolean(workbenchPluginSurfaceState.host), 60);
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      const workbench = host.querySelector('[data-testid="workbench-page"]');
      expect(workbench?.isConnected).toBe(true);
      pluginLifecycleMocks.loadInventoryProjection.mockReturnValueOnce(read.promise);
      const refresh = workbenchPluginSurfaceState.host.refreshInventory();
      await flushAsync();
      expect(workbench?.isConnected).toBe(true);
      expect(host.querySelector('[data-testid="workbench-page"]')).toBe(workbench);
      read.resolve(projection);
      expect(await refresh).toBe(true);
      expect(host.querySelector('[data-testid="workbench-page"]')).toBe(workbench);
    } finally { read.resolve(projection); dispose(); workbenchPluginSurfaceState.readSurface = false; }
  }, 10000);

  it('discards a surface inventory refresh when the authenticated owner is replaced', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    const projection = examplePluginProjection('enabled');
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(projection);
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(workbenchPluginSurfaceState.host), 60);
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      const read = deferred<PluginInventoryProjection>();
      pluginLifecycleMocks.loadInventoryProjection.mockReturnValueOnce(read.promise);
      const refresh = workbenchPluginSurfaceState.host.refreshInventory();
      await flushAsync();
      publishProtocolSnapshot({ state: 'closed', attempt: 1 });
      publishProtocolConnected();
      read.resolve(projection);
      expect(await refresh).toBe(false);
      expect(pluginLifecycleMocks.execute).not.toHaveBeenCalled();
    } finally { dispose(); }
  }, 10000);

  it('refuses stale surface retries when authoritative inventory cannot be refreshed', async () => {
    getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
    pluginLifecycleMocks.loadInventoryProjection.mockResolvedValue(examplePluginProjection('enabled'));
    window.localStorage.setItem('redeven_envapp_desktop_view_mode', 'workbench');
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushUntil(() => Boolean(workbenchPluginSurfaceState.host), 60);
      await flushUntil(() => pluginPanelState.lastProps?.model?.tiles?.some((tile: any) => tile.kind === 'plugin'), 60);
      pluginLifecycleMocks.loadInventoryProjection.mockRejectedValue(new Error('offline'));
      expect(await workbenchPluginSurfaceState.host.refreshInventory()).toBe(false);
      expect(pluginLifecycleMocks.execute).not.toHaveBeenCalled();
      // A failed read cannot revoke another container's still-valid lease.
      expect(workbenchPluginSurfaceState.host.resolveSurface(examplePluginProjection('enabled').items[0].defaultLaunchTarget).status).toBe('ready');
    } finally { dispose(); }
  }, 10000);


});
