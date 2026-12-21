import '../index.css';
import './flower-feature.css';


import { Show, createContext, createEffect, createSignal, onCleanup, onMount, useContext } from 'solid-js';
import { Portal, render } from 'solid-js/web';
import type { FlowerAttachmentUploadInput, FlowerTurnLaunchInput } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { FlowerIslandRow } from '../../../../flower_ui/src/flowerIslandOverview';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { CommandProvider, ComponentRegistryProvider, useComponentRegistry, FloeConfigProvider, LayoutProvider, ThemeProvider, NotificationProvider } from '@floegence/floe-webapp-core';
import { Dialog, FloatingWindow } from '@floegence/floe-webapp-core/ui';
import { WorkbenchSurface, createDefaultWorkbenchState } from '@floegence/floe-webapp-core/workbench';
import { REDEVEN_BROWSER_MOBILE_QUERY } from './mobileViewportPolicy';
import { FlowerTurnLauncherWindow as SharedFlowerTurnLauncherWindow } from '../../../../flower_ui/src/FlowerTurnLauncherWindow';
import type { DocumentAssetRecoveryReason } from '@floegence/floe-webapp-core/app';
import { buildDesktopWindowChromeStyleText, DESKTOP_WINDOW_CHROME_STYLE_ID } from '../../../../../desktop/src/shared/windowChromeContract';
import { resolveDesktopWindowChromeSnapshot } from '../../../../../desktop/src/shared/windowChromePlatform';
import { buildDesktopEmbeddedDragRegionSnapshot } from './services/desktopEmbeddedDragRegions';

const EnvContextMock = createContext({} as any);
const FilePreviewContextMock = createContext({} as any);
const FileBrowserSurfaceContextMock = createContext({} as any);
let floeRegistryComponents = (): any[] => [];
let testFilesMenu = false;
let testDesktopBridge = false;
let testRealFlowerLauncher = false;
const [islandFixtureRows, setIslandFixtureRows] = createSignal<readonly FlowerIslandRow[]>([]);
let testRealFlowerPreview = false;
let testRealPluginCenter = false;
let testRealPluginDock = false;
let testRealPluginPages = false;
let RealEnvFlowerLauncher: typeof import('./widgets/FlowerTurnLauncherWindow').FlowerTurnLauncherWindow;
let registeredCommands: Array<{ id: string; execute: () => void }> = [];
let pluginCreationNavigationFixture: { open: (instanceID: string) => Promise<void>; saved?: (id: string) => void; navigate?: (commit: () => unknown) => Promise<boolean> } | undefined;
let pluginCreationInventory: any | undefined;
let pluginHistoryFixture: readonly import('./apps/appCreationApi').AppDraft[] | undefined;
let lookupSourceThread: typeof import('./apps/appCreationApi').appDraftForThread | undefined;
let pluginCreationSessionReady: (() => void) | undefined;
let testInitialURL: string;
const [assetRecoveryReason, setAssetRecoveryReason] = createSignal<DocumentAssetRecoveryReason>(null);

vi.mock('./services/pluginSessionReadinessCoordinator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/pluginSessionReadinessCoordinator')>();
  return { createPluginSessionReadinessCoordinator: (options: Parameters<typeof actual.createPluginSessionReadinessCoordinator>[0]) => {
    pluginCreationSessionReady = () => options.onReady({ client: protocolSnapshot.currentSession, binding: { generation: 1, channelID: 'ch_local' } });
    return actual.createPluginSessionReadinessCoordinator(options);
  } };
});

vi.mock('./apps/appApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apps/appApi')>();
  return { ...actual, createAppLifecycleAPI: (...args: Parameters<typeof actual.createAppLifecycleAPI>) => {
    const api = actual.createAppLifecycleAPI(...args);
    return { ...api, loadInventoryProjection: (...options: Parameters<typeof api.loadInventoryProjection>) =>
      pluginCreationInventory ? Promise.resolve(pluginCreationInventory) : api.loadInventoryProjection(...options),
      loadCachedMarketCatalog: (...options: Parameters<typeof api.loadCachedMarketCatalog>) =>
        pluginCreationInventory ? Promise.resolve({ generation: 1, catalog: [] } as any) : api.loadCachedMarketCatalog(...options),
      recoverEnabled: (...options: Parameters<typeof api.recoverEnabled>) =>
        pluginCreationInventory ? Promise.resolve({ results: [] }) : api.recoverEnabled(...options),
    };
  } };
});
vi.mock('./apps/appCreationApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apps/appCreationApi')>();
  return { ...actual, listAppDrafts: (...args: Parameters<typeof actual.listAppDrafts>) =>
    pluginHistoryFixture ? Promise.resolve(pluginHistoryFixture) : actual.listAppDrafts(...args),
    appDraftForThread: (id: string) => (lookupSourceThread ?? actual.appDraftForThread)(id) };
});
vi.mock('./apps/AppCreationWorkspace', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apps/AppCreationWorkspace')>();
  return { AppCreationWorkspace: (props: Parameters<typeof actual.AppCreationWorkspace>[0]) => {
    if (!pluginCreationNavigationFixture) return <actual.AppCreationWorkspace {...props} />;
    pluginCreationNavigationFixture.open = async instanceID => { await props.onOpenInstalled?.(instanceID); };
    pluginCreationNavigationFixture.saved = props.onSaved;
    props.onNavigationReady?.(
      pluginCreationNavigationFixture.navigate ?? (async commit => { await commit(); return true; }),
    );
    onCleanup(() => props.onNavigationReady?.(undefined));
    return <div data-plugin-creation-navigation-fixture>
      <Show when={props.threadReference}>{ref => <button onClick={() => ref().open()}>{ref().source.title}</button>}</Show>
      <button onClick={props.onBack}>Fixture creation history</button>
      <textarea aria-label="Creation draft" />
      <iframe title="Retained creation preview" srcdoc="<body>Creation preview</body>" />
    </div>;
  } };
});

let pluginDocumentFixture = false;
vi.mock('./apps/AppSurfaceFrame', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apps/AppSurfaceFrame')>();
  return { ...actual, AppSurfaceBody: (props: Parameters<typeof actual.AppSurfaceBody>[0]) => {
    if (!pluginDocumentFixture) return <actual.AppSurfaceBody {...props} />;
    onMount(() => props.registerClose?.(async () => true));
    onCleanup(() => props.registerClose?.(null));
    return <iframe title="Plugin continuity fixture" srcdoc="<body><input aria-label='Plugin draft' value='Retained plugin draft'></body>" />;
  } };
});

vi.mock('./reconnect/createEnvAppAssetRecovery', () => ({
  createEnvAppAssetRecovery: () => ({ reason: assetRecoveryReason }),
}));

const filePreviewOpenPreviewMock = vi.fn(async () => undefined);
const filePreviewClosePreviewMock = vi.fn();
const filePreviewSaveCurrentMock = vi.fn(async () => undefined);
const debugConsoleShowMock = vi.fn(() => {
  debugConsoleEnabled = true;
});
const debugConsoleCloseMock = vi.fn(async () => {
  debugConsoleEnabled = false;
});
const windowOpenMock = vi.fn();
const getLocalRuntimeMock = vi.fn();
const getLocalAccessStatusMock = vi.fn();
const unlockLocalAccessMock = vi.fn();
const getEnvAppAccessStatusMock = vi.fn();
const getEnvironmentMock = vi.fn();
const waitForLocalPluginSessionReadyMock = vi.fn(async () => undefined);
const mintLocalDirectConnectArtifactMock = vi.fn();
const connectArtifactEntryMock = vi.fn();
const createLocalDirectArtifactSourceMock = vi.fn(() => Object.freeze({ acquire: mintLocalDirectConnectArtifactMock }));
const createEnvProxyArtifactSourceMock = vi.fn(() => Object.freeze({ acquire: connectArtifactEntryMock }));
const flowerLaunchTurnMock = vi.fn(async (_input: FlowerTurnLaunchInput) => ({
  client_request_id: 'client_launcher_request',
  thread_id: 'thread-launched',
  turn_id: 'turn-launched',
  run_id: 'run-launched',
  kind: 'start' as const,
}));
let flowerLauncherPreferenceRevision = 1;
const flowerLauncherSettingsMock = vi.fn(async () => ({ defaults: { permission_type: 'approval_required' }, model_profile: null, provider_secrets: [], conversation_preferences: { revision: flowerLauncherPreferenceRevision, model_id: flowerLauncherPreferenceRevision === 1 ? 'provider/model-a' : 'provider/model-b', working_dir: '/remembered', reasoning_by_model: { 'provider/model-a': { level: 'default', budget_tokens: 4096 } } } }));
const launcherUploadMock = vi.fn(async (input: FlowerAttachmentUploadInput) => ({
  attachment_id: 'uploaded-notes', name: input.file.name, mime_type: input.file.type, size_bytes: input.file.size,
  digest_sha256: 'a'.repeat(64), locator: 'attachment://v1/uploaded-notes/notes.txt', source: 'file' as const, capability_revision: '1',
}));
const activityDialogUnderlayActionMock = vi.fn();
const workbenchDialogUnderlayActionMock = vi.fn();

let debugConsoleEnabled = false;
type ProtocolSnapshotMock = Readonly<{
  state: 'idle' | 'connecting' | 'connected' | 'waiting' | 'failed' | 'closed';
  attempt: number;
  currentSession?: unknown;
}>;

let protocolSnapshot: ProtocolSnapshotMock = Object.freeze({ state: 'idle', attempt: 0 });
const [protocolStatus, setProtocolStatus] = createSignal<ProtocolSnapshotMock['state']>('idle');
let protocolConnectionConfig: Record<string, any> | null = null;
let protocolSessionOrdinal = 0;
const publishProtocolSnapshot = (snapshot: ProtocolSnapshotMock) => {
  protocolSnapshot = Object.freeze(snapshot);
  setProtocolStatus(snapshot.state);
};
let desktopViewMode: 'activity' | 'workbench' = 'activity';
let envAIPageMountSequence = 0;
let activityFlowerSubmitting = false;
let activityFlowerPresence: any;
let publishActivityFlowerPresence: (presence: any) => void = () => undefined;
const uiStorageItems = new Map<string, string>();
let personalSections:Record<string,{revision:number;value:unknown}> = {};
vi.mock('./services/personalUI', async importOriginal => {
  const api=await importOriginal<typeof import('./services/personalUI')>();
  return {...api,bindPersonalUI:(scope:string,report:(error:unknown)=>void)=>api.bindPersonalUI(scope,report,async (_path,init)=>{
    if (init?.method==='PUT') {
      const {revision,section,value}=JSON.parse(String(init.body));
      if (revision!==(personalSections[section]?.revision ?? 0)) return new Response(null,{status:409});
      personalSections[section]={revision:revision+1,value};
    }
    return Response.json({ok:true,data:personalSections});
  })};
});

function runningActivityFlowerPresence() {
  return {
    priority_status: 'running',
    priority_count: 1,
    priority_thread_title: 'Refine the Redi companion with a deliberately long live task title',
    priority_thread_progress: 'The newest Redi response remains visible while all earlier words move out to the left edge',
    priority_thread_progress_kind: 'output',
    priority_thread_progress_identity: 'thread-live\u001frun-live\u001fassistant-live\u001fblock:0',
    priority_thread_id: 'thread-live',
    priority_run_id: 'run-live',
    priority_run_generation: 1,
    attention_count: 0,
    unread_failed_count: 0,
    running_count: 1,
    queued_count: 0,
    unread_canceled_count: 0,
    unread_completed_count: 0,
  };
}

const mediaCommands = commands as unknown as Readonly<{
  emulateTouchInput: (enabled: boolean) => Promise<void>;
  emulateMediaPreferences: (preferences: Readonly<{
    reducedMotion?: null | 'reduce' | 'no-preference';
  }>) => Promise<void>;
}>;

function testFlowerTurnIntent(sourceSurface: string) {
  return {
    id: `intent-${sourceSurface}`,
    source_surface: sourceSurface,
    suggested_working_dir: '/workspace/app',
    context_items: [{
      kind: 'file_path',
      path: '/workspace/app',
      is_directory: true,
      root_label: 'Workspace',
    }],
    pending_attachments: [],
    notes: [],
    context_action: {
      schema_version: 2,
      action_id: 'assistant.ask.flower',
      provider: 'flower',
      target: {
        target_id: 'current',
        locality: 'auto',
      },
      source: {
        surface: sourceSurface,
      },
      context: [],
      presentation: {
        label: 'Ask Redi',
        priority: 100,
      },
    },
  };
}

const publishProtocolConnected = () => {
  const attempt = protocolSnapshot.attempt + 1;
  publishProtocolSnapshot({ state: 'connecting', attempt });
  protocolSessionOrdinal += 1;
  publishProtocolSnapshot({
    state: 'connected',
    attempt,
    currentSession: { id: `client-${protocolSessionOrdinal}` },
  });
};
const connectMock = vi.fn(async (config: Record<string, any>) => {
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
vi.mock('@floegence/floe-webapp-core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core')>(),
  cn: (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(' '),
  deferAfterPaint: (fn: () => void) => setTimeout(fn, 0),
  useCommand: () => ({ open: vi.fn(), registerAll: (items: any[]) => { registeredCommands = items; return () => { registeredCommands = []; }; }, getKeybindDisplay: (keybind: string) => keybind }),
  useNotification: () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }),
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
}));

vi.mock('@floegence/floe-webapp-core/app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@floegence/floe-webapp-core/app')>();
  return { ...actual,
  ActivityAppsMain: (props: any) => {
    if (testRealPluginPages) return <actual.ActivityAppsMain {...props} />;
    const env = useContext(EnvContextMock);
    const filePreview = useContext(FilePreviewContextMock);
    const [dialogOpen, setDialogOpen] = createSignal(false);
    return (
      <div
        data-testid="activity-body-content"
        data-active-id={props.activeId?.()}
        style={{ position: 'relative', height: testFilesMenu || testTerminalFooter ? '100%' : '1200px', padding: testFilesMenu ? '0' : '12px' }}
      >
        <Show when={testFilesMenu}>
          <FileBrowserWorkspace
            mode="files" onModeChange={() => {}} currentPath="/" initialPath="/"
            files={[{ id: 'alpha', name: 'alpha.txt', path: '/alpha.txt', type: 'file' }]}
            instanceId="shell-bounded-files" resetKey={0} width={200} open={false}
            overrideContextMenuItems={Array.from({ length: 9 }, (_, index) => ({ id: `action-${index}`, label: `Action ${index}`, type: 'custom' as const }))}
          />
        </Show>
        {props.activeId?.() === 'ai'
          ? (
              <div style={{ position: 'absolute', inset: '0', height: 'calc(100vh - 48px)' }}>
                {floeRegistryComponents().find((component: any) => component.id === 'ai')?.component?.()}
              </div>
            )
          : null}
        <Show when={testTerminalFooter && props.activeId?.() === 'terminal'}>
          <div style={{ position: 'absolute', inset: '0', 'pointer-events': 'none' }}>{floeRegistryComponents().find((component: any) => component.id === 'terminal')?.component?.()}</div>
        </Show>
        <button
          type="button"
          data-testid="activity-open-flower-launcher"
          onClick={() => env.openFlowerTurnLauncher(testFlowerTurnIntent('activity'))}
        >
          Ask Redi
        </button>
        <button
          type="button"
          data-testid="activity-page-dialog-trigger"
          onClick={() => setDialogOpen(true)}
        >
          Open Activity page dialog
        </button>
        <Dialog
          class="dialog-placement-browser-contract"
          open={dialogOpen()}
          onOpenChange={setDialogOpen}
          title="Activity page dialog"
        >
          <button type="button">Activity page dialog action</button>
        </Dialog>
        <button
          type="button"
          data-testid="activity-switch-workbench"
          onClick={() => env.setViewMode('workbench', { surfaceId: 'terminal', focusSurface: false, requestWorkbenchOverview: false })}
        >
          Switch Workbench
        </button>
        <button
          type="button"
          data-testid="open-preview"
          onClick={() => void filePreview.openPreview({
            id: '/workspace/demo.txt',
            type: 'file',
            name: 'demo.txt',
            path: '/workspace/demo.txt',
            size: 12,
          })}
        >
          Open Preview
        </button>
        <button
          type="button"
          data-testid="open-debug-console"
          onClick={() => env.openDebugConsole()}
        >
          Open Debug Console
        </button>
        <button
          type="button"
          data-testid="outside-flower"
          style={{ position: 'absolute', left: '12px', top: '560px' }}
          onClick={activityDialogUnderlayActionMock}
        >
          Outside Redi
        </button>
        <div role="menu" data-testid="outside-menu">
          <button type="button">Unrelated menu action</button>
        </div>
        <div role="dialog" data-testid="outside-dialog">
          <button type="button">Unrelated dialog action</button>
        </div>
        <button
          type="button"
          data-testid="outside-flower-stop-propagation"
          onPointerDown={(event) => event.stopPropagation()}
        >
          Outside Redi with stopped propagation
        </button>
      </div>
    );
  },
  FloeRegistryRuntime: (props: any) => {
    floeRegistryComponents = () => props.components;
    const Registered = () => {
      const unregister = useComponentRegistry().registerAll(props.components);
      onCleanup(unregister);
      return <>{props.children}</>;
    };
    return testRealPluginPages
      ? <ThemeProvider><NotificationProvider><ComponentRegistryProvider><Registered /></ComponentRegistryProvider></NotificationProvider></ThemeProvider>
      : <ComponentRegistryProvider><Registered /></ComponentRegistryProvider>;
  },
  FloeRegistryContributions: (props: any) => testRealPluginPages ? <actual.FloeRegistryContributions {...props} /> : null,
}; });

vi.mock('@floegence/floe-webapp-core/layout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@floegence/floe-webapp-core/layout')>();
  return {
    ...actual,
    DisplayModePageShell: (props: any) => testRealFlowerLauncher
      ? <actual.DisplayModePageShell {...props} />
      : <actual.DisplayModePageShell {...props}><div data-testid="display-mode-page-shell">{props.children}</div></actual.DisplayModePageShell>,
  };
});

vi.mock('@floegence/floe-webapp-core/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@floegence/floe-webapp-core/ui')>();
  const RealDialog = actual.Dialog;
  return {
    ...actual,
    Button: (props: any) => testRealPluginCenter ? <actual.Button {...props} /> : (
      <button
        type="button"
        class={props.class}
        data-testid={props['data-testid']}
        aria-label={props['aria-label']}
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
    createFloatingPresence: (options: { open: () => boolean }) => ({
      mounted: () => Boolean(options.open()),
      exiting: () => false,
      state: () => (options.open() ? 'entered' : 'exited'),
    }),
    Dialog: (props: any) => (
      testRealPluginCenter || /dialog-placement-browser-contract|redeven-unified-settings-dialog/.test(String(props.class ?? ''))
        ? <RealDialog {...props} />
        : (
            <Show when={props.open}>
              <div role="dialog" aria-label={props.title}>
                {props.children}
                {props.footer}
              </div>
            </Show>
          )
    ),
    Dropdown: (props: any) => testRealPluginCenter ? <actual.Dropdown {...props} /> : <>{props.trigger}</>,
    FloatingWindow: (props: any) => testRealFlowerLauncher || pluginCreationNavigationFixture ? <actual.FloatingWindow {...props} /> : (
      <Show when={props.open}>
        <div data-floe-geometry-surface="floating-window" class={props.class}>
          <div>{props.title}</div>
          <div>{props.children}</div>
          <div>{props.footer}</div>
        </div>
      </Show>
    ),
    SegmentedControl: () => <div />,
    Tooltip: (props: any) => <>{props.children}</>,
  };
});

vi.mock('@floegence/floe-webapp-core/icons', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@floegence/floe-webapp-core/icons')>();
  const Icon = () => <span />;
  return {
    ...actual,
    AlertCircle: Icon,
    AlertTriangle: Icon,
    Activity: Icon,
    ArrowDown: Icon,
    ArrowRightLeft: Icon,
    ArrowUp: Icon,
    BugIcon: Icon,
    Check: Icon,
    CheckCircle: Icon,
    ChevronDown: Icon,
    ChevronRight: Icon,
    ChevronUp: Icon,
    Clock: Icon,
    Code: Icon,
    Copy: Icon,
    Cpu: Icon,
    Database: Icon,
    DockCpu: Icon,
    DockFolder: Icon,
    DockTerminal: Icon,
    Download: Icon,
    ExternalLink: Icon,
    Eye: Icon,
    EyeOff: Icon,
    FileCode: Icon,
    FileText: Icon,
    Files: Icon,
    Filter: Icon,
    Folder: Icon,
    FolderOpen: Icon,
    GitBranch: Icon,
    Globe: Icon,
    Grid3x3: Icon,
    Hash: Icon,
    Highlighter: Icon,
    History: Icon,
    Home: Icon,
    Image: Icon,
    Key: Icon,
    Layers: Icon,
    LayoutDashboard: Icon,
    Link: Icon,
    Loader2: Icon,
    Lock: Icon,
    Maximize: Icon,
    Menu: Icon,
    Minus: Icon,
    Moon: Icon,
    MoreHorizontal: Icon,
    Package: Icon,
    Paperclip: Icon,
    Pencil: Icon,
    Play: Icon,
    Plus: Icon,
    Refresh: Icon,
    RefreshIcon: Icon,
    Save: Icon,
    Search: Icon,
    Send: Icon,
    Settings: Icon,
    Shield: Icon,
    ShieldCheck: Icon,
    Sparkles: Icon,
    Stop: Icon,
    Sun: Icon,
    Terminal: Icon,
    Trash: Icon,
    User: Icon,
    WifiOffIcon: Icon,
    X: Icon,
    XCircle: Icon,
    Zap: Icon,
  };
});

vi.mock('@floegence/floe-webapp-boot', () => ({
  createArtifactDirectConnectionConfig: (config: object) => ({ ...config, lifecycle: { dispose: () => undefined } }),
  createPrivateLoopbackDirectConnectionConfig: (config: object) => ({ ...config, lifecycle: { dispose: () => undefined } }),
  createProxyRuntimeTunnelConnectionConfig: (config: object) => ({ ...config, lifecycle: { dispose: () => undefined } }),
}));

vi.mock('@floegence/floe-webapp-protocol', async importOriginal => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-protocol')>(),
  useProtocol: () => ({
    status: protocolStatus,
    snapshot: () => protocolSnapshot,
    session: () => protocolSnapshot.currentSession ?? null,
    connect: connectMock,
    replaceConnection: replaceConnectionMock,
    retryNow: retryNowMock,
    disconnect: vi.fn(() => {
      protocolConnectionConfig?.lifecycle?.dispose?.();
      protocolConnectionConfig = null;
      publishProtocolSnapshot({ state: 'idle', attempt: 0 });
    }),
    error: () => null,
  }),
}));

vi.mock('./protocol/redeven_v1', () => ({
  useRedevenRpc: () => ({
    terminal: {
      listSessions: vi.fn(async () => ({ sessions: [] })),
      onSessionsChanged: vi.fn(() => () => undefined),
      listViews: vi.fn(async () => ({ revision: 0, views: [] })),
      onViewsChanged: vi.fn(() => () => undefined),
    },
    access: {
      status: vi.fn(async () => ({ passwordRequired: false, unlocked: true })),
      resume: vi.fn(async () => undefined),
    },
    sys: {
      ping: vi.fn(async () => undefined),
      restart: vi.fn(async () => ({ ok: true })),
    },
    monitor: {
      getSysMonitor: vi.fn(async () => ({
        cpuUsage: 0,
        memoryUsedBytes: 0,
        memoryTotalBytes: 1,
        timestampMs: Date.now(),
      })),
    },
    ai: {
      subscribeThread: vi.fn(async () => undefined),
      sendUserTurn: vi.fn(async () => undefined),
    },
  }),
}));

vi.mock('./pages/EnvContext', () => ({
  EnvContext: EnvContextMock,
  useEnvContext: () => useContext(EnvContextMock),
}));

vi.mock('./widgets/FilePreviewContext', () => ({
  FilePreviewContext: FilePreviewContextMock,
  useFilePreviewContext: () => useContext(FilePreviewContextMock),
}));

vi.mock('./widgets/FileBrowserSurfaceContext', () => ({
  FileBrowserSurfaceContext: FileBrowserSurfaceContextMock,
  useFileBrowserSurfaceContext: () => useContext(FileBrowserSurfaceContextMock),
}));

vi.mock('./services/controlplaneApi', () => ({
  createEnvProxyArtifactSource: createEnvProxyArtifactSourceMock,
  createLocalDirectArtifactSource: createLocalDirectArtifactSourceMock,
  getEnvPublicIDFromSession: vi.fn(() => ''),
  getLocalAccessStatus: getLocalAccessStatusMock,
  getLocalRuntime: getLocalRuntimeMock,
  getEnvironment: getEnvironmentMock,
  mintEnvProxyEntryTicket: vi.fn(),
  mintEnvEntryTicketForApp: vi.fn(),
  refreshLocalRuntime: vi.fn(async () => null),
  unlockLocalAccess: unlockLocalAccessMock,
  waitForLocalPluginSessionReady: waitForLocalPluginSessionReadyMock,
}));

vi.mock('./accessResume', () => ({
  consumeAccessResumeTokenFromWindow: () => '',
}));

vi.mock('./debugConsole/createDebugConsoleController', () => ({
  createDebugConsoleController: () => ({
    enabled: () => debugConsoleEnabled,
    show: debugConsoleShowMock,
    closeConsole: debugConsoleCloseMock,
  }),
}));

vi.mock('./widgets/createFilePreviewController', () => ({
  createFilePreviewController: () => ({
    openPreview: filePreviewOpenPreviewMock,
    closePreview: filePreviewClosePreviewMock,
    saveCurrent: filePreviewSaveCurrentMock,
  }),
}));

vi.mock('./widgets/createFileBrowserSurfaceController', () => ({
  createFileBrowserSurfaceController: () => ({
    openSurface: vi.fn(() => ({ requestId: 'req-1' })),
    closeSurface: vi.fn(),
    surface: () => null,
  }),
}));

vi.mock('./TopBarBrandButton', () => ({
  TopBarBrandButton: (props: any) => <button type="button" aria-label={props.label}>{props.children}</button>,
}));

vi.mock('./workbench/EnvWorkbenchPage', () => ({
  EnvWorkbenchPage: (props: any) => {
    const env = useContext(EnvContextMock);
    const filePreview = useContext(FilePreviewContextMock);
    const fileBrowser = useContext(FileBrowserSurfaceContextMock);
    const [flowerHost, setFlowerHost] = createSignal<HTMLElement | null>(null);
    const [selected, setSelected] = createSignal(false);
    const [workbenchState, setWorkbenchState] = createSignal(createDefaultWorkbenchState([]));
    createEffect(() => env.setFlowerWorkbenchHost?.(flowerHost(), true));
    onCleanup(() => env.setFlowerWorkbenchHost?.(flowerHost(), false));
    return (
      <div>
        <Show when={testRealPluginDock}>
          <div style={{ position: 'relative', height: '600px', width: '100%' }}>
            <WorkbenchSurface widgetDefinitions={[]} state={workbenchState} setState={setWorkbenchState}
              enableKeyboard={false} dockActions={props.dockActions} />
          </div>
        </Show>
        <div
          ref={setFlowerHost}
          data-testid="workbench-flower-host"
          data-selected={selected()}
          onClick={() => setSelected(true)}
          style={{ position: 'relative', width: '480px', height: '360px' }}
        />
        <button
          type="button"
          data-testid="workbench-switch-activity"
          onClick={() => env.setViewMode('activity', { surfaceId: 'terminal', focusSurface: false })}
        >
          Switch Activity
        </button>
        <button
          type="button"
          data-testid="workbench-open-preview"
          onClick={() => void filePreview.openPreview({
            id: '/workspace/demo.txt',
            type: 'file',
            name: 'demo.txt',
            path: '/workspace/demo.txt',
            size: 12,
          })}
        >
          Open Workbench Preview
        </button>
        <button
          type="button"
          data-testid="workbench-open-browser"
          onClick={() => void fileBrowser.openBrowser({
            path: '/workspace/app',
            homePath: '/workspace',
            title: 'App',
          })}
        >
          Open Workbench Browser
        </button>
        <button
          type="button"
          data-testid="workbench-open-terminal"
          onClick={() => env.openTerminalInDirectory?.('/workspace/app', {
            preferredName: 'App',
            workbenchAnchor: { clientX: 240, clientY: 320 },
          })}
        >
          Open Workbench Terminal
        </button>
        <button
          type="button"
          data-testid="workbench-open-flower-launcher"
          onClick={() => env.openFlowerTurnLauncher(testFlowerTurnIntent('workbench'))}
        >
          Ask Redi
        </button>
        <button
          type="button"
          data-testid="workbench-dialog-underlay-action"
          onClick={workbenchDialogUnderlayActionMock}
        >
          Other Workbench action
        </button>
        <div data-testid="workbench-preview-activation">
          {env.workbenchFilePreviewActivation?.()?.item?.path ?? ''}
        </div>
        <div data-testid="workbench-flower-activation">
          {[
            env.workbenchSurfaceActivation?.()?.surfaceId ?? '',
            env.workbenchSurfaceActivation?.()?.openStrategy ?? '',
            String(env.workbenchSurfaceActivation?.()?.focus ?? ''),
            String(env.workbenchSurfaceActivation?.()?.ensureVisible ?? ''),
            String(env.workbenchSurfaceActivation?.()?.centerViewport ?? ''),
            env.aiThreadFocusRequest?.()?.thread_id ?? '',
          ].join('|')}
        </div>
        <div data-testid="workbench-browser-activation">
          {[
            env.workbenchSurfaceActivation?.()?.fileBrowserPayload?.path ?? '',
            env.workbenchSurfaceActivation?.()?.fileBrowserPayload?.title ?? '',
            env.workbenchSurfaceActivation?.()?.openStrategy ?? '',
          ].join('|')}
        </div>
        <div data-testid="workbench-terminal-activation">
          {[
            env.workbenchSurfaceActivation?.()?.terminalPayload?.workingDir ?? '',
            env.workbenchSurfaceActivation?.()?.terminalPayload?.preferredName ?? '',
            env.workbenchSurfaceActivation?.()?.openStrategy ?? '',
            String(env.workbenchSurfaceActivation?.()?.centerViewport ?? ''),
            env.workbenchSurfaceActivation?.()?.workbenchAnchor?.clientX ?? '',
            env.workbenchSurfaceActivation?.()?.workbenchAnchor?.clientY ?? '',
          ].join('|')}
        </div>
      </div>
    );
  },
}));
let testTerminalFooter = false;
vi.mock('./pages/EnvTerminalPage', () => ({ EnvTerminalPage: () => <Show when={testTerminalFooter}><div data-testid="terminal-status-bar" style={{ position: 'absolute', bottom: '0', left: '0', right: '0', height: '28px' }}/></Show> }));
vi.mock('./pages/EnvMonitorPage', () => ({ EnvMonitorPage: () => <div /> }));
vi.mock('./widgets/FilePreviewStandalone', () => ({ FilePreviewStandalone: () => {
  const env = useContext(EnvContextMock);
  return <button type="button" data-testid="preview-conversation" onClick={() => env.openFlowerConversation('preview-thread')}>Conversation</button>;
} }));
vi.mock('./pages/EnvFileBrowserPage', () => ({ EnvFileBrowserPage: () => <div /> }));
vi.mock('./pages/EnvCodespacesPage', () => ({ EnvCodespacesPage: () => <div /> }));
vi.mock('./pages/EnvPortForwardsPage', () => ({ EnvPortForwardsPage: () => <div /> }));
vi.mock('./pages/EnvHostApplicationsPage', () => ({ EnvHostApplicationsPage: () => <div /> }));
vi.mock('./pages/EnvContainersPage', () => ({ EnvContainersPage: () => <div /> }));
vi.mock('./pages/EnvAIPage', () => ({
  EnvAIPage: (props: any) => {
    const mountID = `activity-flower-${++envAIPageMountSequence}`;
    const env = useContext(EnvContextMock);
    const [submitting, setSubmitting] = createSignal(false);
    const [composerText, setComposerText] = createSignal('');
    const [presence, setPresence] = createSignal(activityFlowerPresence);
    const [dialogOpen, setDialogOpen] = createSignal(false);
    publishActivityFlowerPresence = setPresence;
    createEffect(() => props.onIslandRows?.(islandFixtureRows()));
    onMount(() => props.registerIslandActions?.({ compose: () => setComposerText(''), resume: () => props.onCompanionOpenRequest?.(), threadID: () => '', title: () => 'Current conversation', draftBody: () => undefined, tools: () => [] }));
    createEffect(() => {
      props.onPresenceChange?.(presence());
    });
    return (
      <div
        data-testid="env-ai-page"
        data-mobile-threads-open={String(Boolean(props.mobileThreadsOpen))}
        data-mount-id={mountID}
        data-presentation={props.presentation}
        data-companion-open={String(Boolean(props.companionOpen))}
        data-engaged={String(Boolean(props.engaged))}
        data-transcript-visible={String(Boolean(props.transcriptVisible))}
        data-focus-request-scope={props.focusRequestScope}
        data-flower-turn-submitting={String(submitting())}
      >
        <Show when={lookupSourceThread && !props.embeddedConversation}>
          <button onClick={() => props.onOpenPluginCreation({ threadID: 'original-thread', title: 'Release checklist' })}>Fixture /plugin</button>
        </Show>
        <button type="button" data-testid="flower-dialog-trigger" onClick={() => setDialogOpen(true)}>
          Open Redi dialog
        </button>
        <Dialog
          class="dialog-placement-browser-contract flower-provider-dialog"
          open={dialogOpen()}
          onOpenChange={setDialogOpen}
          title="Redi dialog"
        >
          <button type="button">Redi dialog action</button>
        </Dialog>
        <div data-testid="env-ai-focused-thread">{env.aiThreadFocusRequest?.()?.thread_id ?? ''}</div>
        <div data-testid="activity-flower-focused-thread">{props.focusThreadRequest?.thread_id ?? ''}</div>
        <div data-testid="activity-flower-focus-request">{props.focusThreadRequest?.request_id ?? ''}</div>
        <div data-testid="activity-flower-header-actions">{props.headerTrailingActions}</div>
        <Show when={!props.companionOpen}>
          <Show
            when={Boolean(String(props.companionSummary?.visualText ?? '').trim())}
            fallback={(
              <span
                data-testid="activity-flower-idle-status"
                class={`flower-companion-collapsed-status-${props.companionSummary?.priorityStatus ?? 'idle'}`}
                aria-hidden="true"
              />
            )}
          >
            <button
              type="button"
              classList={{
                'flower-companion-collapsed-summary': true,
                'flower-companion-collapsed-summary-running': Boolean(props.companionSummary?.running),
                'flower-companion-collapsed-summary-failed': props.companionSummary?.priorityStatus === 'failed',
                'flower-companion-collapsed-summary-completion': props.companionSummary?.ephemeralKind === 'completion',
              }}
              data-flower-companion-status={props.companionSummary?.priorityStatus}
              data-flower-companion-ephemeral-kind={props.companionSummary?.ephemeralKind}
              data-testid="activity-flower-presence-summary"
              data-task-title={props.companionSummary?.task?.title}
              data-task-detail={props.companionSummary?.task?.detail}
              data-task-status={props.companionSummary?.task?.statusLabel}
              title={props.companionSummary?.accessibleText}
              aria-label={props.companionSummary?.accessibleText}
              aria-controls={props.companionRegionID}
              aria-expanded="false"
              onClick={() => props.onCompanionOpenRequest?.(props.companionSummary?.targetThreadID)}
            >
              <span
                class={`flower-companion-collapsed-status flower-companion-collapsed-status-${props.companionSummary?.priorityStatus ?? 'idle'}`}
                aria-hidden="true"
              />
              <span
                class="flower-companion-collapsed-summary-text"
                data-flower-companion-progress-kind={props.companionSummary?.progressKind}
              >
                <Show
                  when={props.companionSummary?.progressKind === 'output'}
                  fallback={props.companionSummary?.visualText}
                >
                  <span class="flower-companion-collapsed-tail-prefix" aria-hidden="true">&hellip;</span>
                  <span class="flower-companion-collapsed-tail-viewport" aria-hidden="true">
                    <span class="flower-companion-collapsed-tail-value">{props.companionSummary?.visualText}</span>
                  </span>
                </Show>
              </span>
            </button>
          </Show>
          <span
            data-testid="activity-flower-presence-announcement"
            role={(
              props.companionSummary?.ephemeralKind === 'completion'
              || props.companionSummary?.priorityStatus === 'failed'
              || props.companionSummary?.priorityStatus === 'running'
              || props.companionSummary?.priorityStatus === 'queued'
            ) && props.companionSummary?.progressKind !== 'tool' && props.companionSummary?.progressKind !== 'output'
              ? 'status'
              : undefined}
            aria-live={(
              props.companionSummary?.ephemeralKind === 'completion'
              || props.companionSummary?.priorityStatus === 'failed'
              || props.companionSummary?.priorityStatus === 'running'
              || props.companionSummary?.priorityStatus === 'queued'
            ) && props.companionSummary?.progressKind !== 'tool' && props.companionSummary?.progressKind !== 'output'
              ? 'polite'
              : undefined}
            aria-atomic={(
              props.companionSummary?.ephemeralKind === 'completion'
              || props.companionSummary?.priorityStatus === 'failed'
              || props.companionSummary?.priorityStatus === 'running'
              || props.companionSummary?.priorityStatus === 'queued'
            ) && props.companionSummary?.progressKind !== 'tool' && props.companionSummary?.progressKind !== 'output'
              ? 'true'
              : undefined}
          >
            {props.companionSummary?.accessibleText}
          </span>
        </Show>
        <textarea
          data-testid="activity-flower-composer"
          aria-label="Ask Redi"
          aria-controls={props.companionRegionID}
          value={composerText()}
          onFocus={() => { if (props.presentation === 'companion' && !props.companionOpen) props.onCompanionOpenRequest?.(); }}
          onInput={(event) => {
            setComposerText(event.currentTarget.value);
            if (!event.isComposing && props.presentation === 'companion' && !props.companionOpen) props.onCompanionOpenRequest?.();
          }}
        />
        <button
          type="button"
          data-testid="activity-flower-submit"
          onPointerDown={() => {
            activityFlowerSubmitting = true;
            setSubmitting(true);
          }}
          onClick={() => queueMicrotask(() => {
            activityFlowerSubmitting = false;
            setSubmitting(false);
          })}
        >
          Submit work
        </button>
        <button type="button" data-testid="activity-flower-related-trigger">Related</button>
        <Show when={!testRealFlowerPreview}><Portal mount={document.body}>
          <button
            type="button"
            class="flower-turn-launcher-related-surface"
            data-testid="activity-flower-related-surface"
            style={{ position: 'fixed', top: '80px', left: '8px', 'z-index': 90 }}
          >
            Related surface
          </button>
          <button
            type="button"
            class="flower-context-preview-window flower-turn-launcher-related-surface"
            style={{ position: 'fixed', top: '60px', left: '120px', width: '180px', height: '32px', 'z-index': 200 }} data-testid="activity-flower-context-preview"
          >
            Redi context preview
          </button>
          <button
            type="button"
            class="flower-provider-dialog"
            style={{ position: 'fixed', top: '120px', 'z-index': 200 }}
            data-testid="activity-flower-provider-dialog"
          >
            Redi provider dialog
          </button>
          <div data-floe-dialog-overlay-root="settings-contract" style={{ position: 'fixed', top: '160px', right: '8px', 'z-index': 200 }}>
            <div class="flower-settings-dialog"><button type="button" data-testid="activity-flower-settings-action">Settings action</button></div>
            <button type="button" data-testid="activity-flower-settings-backdrop">Settings backdrop</button>
          </div>
        </Portal></Show>
      </div>
    );
  },
}));

vi.mock('./widgets/FlowerTurnLauncherWindow', () => ({
  FlowerTurnLauncherWindow: (props: any) => testRealFlowerPreview ? <RealEnvFlowerLauncher {...props} /> : testRealFlowerLauncher ? <SharedFlowerTurnLauncherWindow {...props} /> : (
    <Show when={props.open && props.intent}>
      <div style={{ position: 'fixed', top: '100px', 'z-index': 200 }} data-testid="flower-turn-launcher" data-placement={props.placement ?? 'window'}>
        <button
          type="button"
          data-testid="flower-turn-launcher-send"
          onClick={() => void props.onSubmit({
            client_request_id: 'client_launcher_request',
            prompt: 'inspect from launcher',
            intent: props.intent,
          })}
        >
          Send
        </button>
      </div>
    </Show>
  ),
}));
vi.mock('./flower/envLocalFlowerSurfaceAdapter', () => ({
  mapEnvFlowerSettings: () => ({ defaults: { permission_type: 'approval_required' }, model_profile: null, provider_secrets: [] }),
  createEnvLocalFlowerSurfaceAdapter: () => ({
    launchTurn: flowerLaunchTurnMock,
    loadSettings: flowerLauncherSettingsMock,
    loadModelDirectory: async () => ({ current_model_id: 'provider/model-a', sources: [], models: ['model-a', 'model-b'].map(model_name => ({
      id: `provider/${model_name}`, label: model_name, model_name, provider_id: 'provider', source: 'runtime_config', state: 'ready',
    })) }),
    loadAttachmentCapability: async (model_id: string) => ({ model_id, revision: '1', enabled: true, supports_long_text: true,
      max_attachments: 10, max_file_size_bytes: 1000000, max_total_size_bytes: 5000000, routes: {} }),
    createAttachmentStagingScope: async (target_id: string) => ({ staging_scope_id: 'launcher-scope', target_id, capability: 'fixture', expires_at_unix_ms: Date.now() + 60000 }),
    releaseAttachmentStagingScope: async () => {},
    uploadAttachment: launcherUploadMock,
    getWorkingDirectoryPathContext: async () => ({ agentHomePathAbs: '/home', homePathAbs: '/home', defaultRootId: 'home', roots: [] }),
  }),
}));
vi.mock('./pages/EnvSettingsPage', () => ({ EnvSettingsPage: () => <div /> }));
vi.mock('./pages/settings/EnvSettingsDialog', async () => {
  const { SettingsDialog } = await import('../../../../settings_ui/src/SettingsDialog');
  return { EnvSettingsDialog: (props: any) => <SettingsDialog open={Boolean(props.session.target())} present={props.session.present()}
    title="Settings" closeLabel="Close" onClose={props.session.close} onPresenceChange={props.session.setPresent} globalZIndex={4000}>
    <section data-testid="settings-overlay">
      <button onClick={() => props.session.open({ section: 'terminal' })}>Terminal settings</button>
      <button onClick={() => props.session.open({ section: 'appearance' })}>Appearance settings</button>
      <button onClick={() => props.session.close()}>Close settings</button>
    </section>
  </SettingsDialog> };
});
vi.mock('./pages/aiPermissions', () => ({ hasRWXPermissions: () => true }));
vi.mock('./widgets/AuditLogDialog', () => ({ AuditLogDialog: () => <div /> }));
vi.mock('./widgets/FilePreviewHost', () => ({ FilePreviewHost: () => <div data-testid="file-preview-host" /> }));
vi.mock('./widgets/FileBrowserSurfaceHost', () => ({ FileBrowserSurfaceHost: () => <div data-testid="file-browser-host" /> }));
vi.mock('./debugConsole/DebugConsoleWindow', () => ({
  DebugConsoleWindow: () => <div data-testid="debug-console-window" />,
}));
vi.mock('./maintenance/RuntimeUpdateContext', () => ({ RuntimeUpdateContext: createContext({}) }));
vi.mock('./maintenance/createAgentMaintenanceController', () => ({
  createAgentMaintenanceController: () => ({
    maintaining: () => false,
    stage: () => '',
    error: () => null,
    startRestart: vi.fn(async () => undefined),
  }),
}));
vi.mock('./maintenance/createRuntimeUpdatePromptCoordinator', () => ({
  createRuntimeUpdatePromptCoordinator: () => ({
    consumeNotice: () => null,
  }),
}));
vi.mock('./maintenance/createAgentVersionModel', () => ({
  createAgentVersionModel: () => ({
    currentProcessStartedAtMs: () => 0,
    runtimeService: () => undefined,
    currentVersion: () => 'v1.0.0',
    refetchCurrentVersion: vi.fn(async () => undefined),
  }),
}));
vi.mock('./utils/askFlowerPath', async (importOriginal) => ({
  ...await importOriginal<typeof import('./utils/askFlowerPath')>(),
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
  resolveSuggestedWorkingDirAbsolute: () => '',
}));
vi.mock('./utils/windowNavigation', () => ({ reopenEnvironmentPage: vi.fn(), reloadCurrentPage: vi.fn() }));
vi.mock('./services/desktopShellCommandPalette', () => ({ buildDesktopShellCommandPaletteEntries: () => [] }));
vi.mock('./services/webServiceOpening', () => ({ openWebServiceTarget: vi.fn(), requestAddressSession: vi.fn() }));
vi.mock('./services/desktopShellBridge', async importOriginal => ({
  ...await importOriginal<typeof import('./services/desktopShellBridge')>(),
  desktopShellBridgeAvailable: () => testDesktopBridge,
  desktopShellServiceCanvasWindowOpenAvailable: () => false,
  desktopShellWebServiceWindowOpenAvailable: () => false,
  desktopShellExternalURLOpenAvailable: () => false,
  openExternalURLInDesktopShell: vi.fn(async () => null),
  openServiceCanvasWindowInDesktopShell: vi.fn(async () => null),
  openWebServiceWindowInDesktopShell: vi.fn(async () => null),
  prepareDesktopBrowserWindow: vi.fn(async () => false),
  getRuntimeMaintenanceContextFromDesktopShell: vi.fn(async () => null),
  notifyRuntimeMaintenanceStartedInDesktopShell: vi.fn(),
  openConnectionCenter: vi.fn(async () => false),
  openDashboardInDesktopShell: vi.fn(async () => false),
  performRuntimeMaintenanceActionInDesktopShell: vi.fn(async () => null),
  runtimeMaintenanceMethodUsesDesktop: () => false,
}));
vi.mock('./services/localApi', () => ({
  fetchLocalApi: vi.fn(),
  fetchLocalApiJSON: vi.fn(async (path: string) => path.includes('/ai/models') ? {
    current_model: 'provider/model-a', directory: { sources: [], models: ['model-a', 'model-b'].map(model_name => ({
      id: `provider/${model_name}`, label: model_name, model_name, provider_id: 'provider', source: 'runtime_config', state: 'ready',
    })) },
  } : { scope_id: 'a'.repeat(64) }),
  fetchLocalApiJSONResponse: vi.fn(),
  readApiJSONResponse: vi.fn(async (response: Response) => ({ data: (await response.json()).data ?? {}, headers: response.headers, status: response.status })),
  getEnvAppAccessStatus: getEnvAppAccessStatusMock,
  LocalApiError: class LocalApiError extends Error {
    readonly data: unknown;

    readonly status: number | undefined;
    constructor(args: Readonly<{ message: string; status?: number; data?: unknown }>) {
      super(args.message);
      this.name = 'LocalApiError';
      this.status = args.status;
      this.data = args.data;
    }
  },
  prepareLocalApiRequestInit: vi.fn(async (init: RequestInit) => init),
  uploadLocalApiFile: vi.fn(),
  unlockEnvAppAccess: vi.fn(async () => ({ unlocked: true, resume_token: 'resume123' })),
}));
vi.mock('./services/localAccessAuth', () => ({
  clearLocalAccessResumeToken: vi.fn(),
  writeLocalAccessResumeToken: vi.fn(),
}));
vi.mock('./services/sandboxWindowRegistry', async importOriginal => ({
  ...await importOriginal<typeof import('./services/sandboxWindowRegistry')>(),
  getSandboxWindowInfo: () => null,
}));
vi.mock('./services/floeproxyContract', () => ({
  CODE_SPACE_ID_ENV_UI: 'env-ui',
  FLOE_APP_AGENT: 'agent',
  FLOE_APP_CODE: 'code',
  FLOE_APP_PORT_FORWARD: 'port-forward',
}));
vi.mock('./services/desktopTheme', () => ({
  desktopThemeBridge: () => ({ source: () => 'dark' }),
  toggleDesktopTheme: vi.fn(),
}));
vi.mock('./services/sandboxOrigins', async importOriginal => ({
  ...await importOriginal<typeof import('./services/sandboxOrigins')>(),
  controlPlaneOriginFromSandboxLocation: () => 'https://console.example.com',
}));
vi.mock('./security/localTransportSecurity', () => ({
  resolveLocalTransportSecurityPolicy: () => ({
    policy: true,
    transport: 'public_tls',
    loopback: true,
    network: false,
    error: '',
  }),
}));
vi.mock('./services/uiStorage', async (importOriginal) => ({
  ...await importOriginal<typeof import('./services/uiStorage')>(),
  readRendererScopedUIStorageJSON: vi.fn((key: string, fallback: unknown) => {
    try { return JSON.parse(uiStorageItems.get(key) ?? 'null') ?? fallback; } catch { return fallback; }
  }),
  readUIStorageJSON: vi.fn((key: string, fallback: unknown) => {
    try { return JSON.parse(uiStorageItems.get(key) ?? 'null') ?? fallback; } catch { return fallback; }
  }),
  writeUIStorageJSON: vi.fn((key: string, value: unknown) => { uiStorageItems.set(key, JSON.stringify(value)); }),
  readUIStorageItem: vi.fn((key: string) => (
    uiStorageItems.get(key)
    ?? (key === 'redeven_envapp_desktop_view_mode' ? desktopViewMode : null)
  )),
  writeRendererScopedUIStorageJSON: vi.fn((key: string, value: unknown) => { uiStorageItems.set(key, JSON.stringify(value)); }),
  writeRendererScopedUIStorageItem: vi.fn(),
  writeUIStorageItem: vi.fn((key: string, value: string) => {
    uiStorageItems.set(key, value);
  }),
}));
// Load the product graph after the mock state referenced by its imports exists.
const { FileBrowserWorkspace } = await import('./widgets/FileBrowserWorkspace');
RealEnvFlowerLauncher = (await vi.importActual<typeof import('./widgets/FlowerTurnLauncherWindow')>('./widgets/FlowerTurnLauncherWindow')).FlowerTurnLauncherWindow;

async function settleFrames(count = 3): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await settleFrames(2);
}

async function openPluginPanel(trigger: Element) {
  if (trigger.closest('[data-floe-shell-slot="mobile-tab-bar"]')) {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-mobile-tool="apps"]')).not.toBeNull();
    await page.elementLocator(document.querySelector('[data-mobile-tool="apps"]')!).click();
    return;
  }
  await expect.poll(() => trigger.closest('[inert]')).toBeNull();
  (trigger as HTMLElement).focus();
  await userEvent.keyboard('{ArrowDown}');
}

type MountedShell = Readonly<{
  host: HTMLElement;
  dispose: () => void;
  panel: HTMLElement;
  input: HTMLTextAreaElement;
  companion: HTMLElement;
  product: HTMLElement;
  textarea: HTMLTextAreaElement;
  body: HTMLElement;
  viewport: HTMLElement;
}>;

type MountedMobileShell = Readonly<{
  host: HTMLElement;
  dispose: () => void;
  input: HTMLTextAreaElement;
  product: HTMLElement;
  textarea: HTMLTextAreaElement;
  body: HTMLElement;
  mobileTabBar: HTMLElement;
}>;

const disposers: Array<() => void> = [];

async function resumeIslandEditor(fixture: MountedShell) {
  if (!fixture.input.getClientRects().length) {
    const trigger = fixture.companion.querySelector<HTMLButtonElement>('.flower-island-trigger')!;
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.click(fixture.companion.querySelector<HTMLButtonElement>('[data-island-resume]')!);
  }
  await userEvent.click(fixture.input);
}

async function mountShell(standalonePreview = false): Promise<MountedShell> {
  const host = document.createElement('div');
  document.body.appendChild(host);

  const { EnvAppShell } = await import('./EnvAppShell');
  const dispose = render(() => (
    <FloeConfigProvider config={{ layout: { mobileQuery: '(max-width: 0px)' } }}>
      <LayoutProvider>
        <CommandProvider>
          <EnvAppShell standaloneFilePreview={standalonePreview}/>
        </CommandProvider>
      </LayoutProvider>
    </FloeConfigProvider>
  ), host);
  disposers.push(dispose);
  await flushAsync();
  await flushAsync();
  if (standalonePreview) {
    await page.getByTestId('preview-conversation').click();
    await page.getByRole('button', { name: 'Collapse Redi', exact: true }).click();
    await vi.waitFor(() => expect(document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase')).toBe('collapsed'));
    publishActivityFlowerPresence(activityFlowerPresence);
  }
  await vi.waitFor(() => {
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBeInstanceOf(HTMLTextAreaElement);
    expect(protocolSnapshot.state).toBe('connected');
  }, { timeout: 1_000 });

  const companion = document.querySelector('#redeven-activity-flower-companion');
  const product = document.querySelector('#redeven-activity-flower-product');
  const textarea = document.querySelector('[data-testid="activity-flower-composer"]');
  const body = standalonePreview ? host : document.querySelector('[data-floe-shell-slot="main"]');
  const viewport = standalonePreview ? host : document.querySelector('[data-floe-app-viewport]');
  expect(document.querySelector('[data-floe-shell-slot="bottom-bar"]')).toBeNull();
  if (!(companion instanceof HTMLElement)) throw new Error('Activity Redi companion did not mount.');
  if (!(product instanceof HTMLElement)) throw new Error('Activity Redi product root did not mount.');
  if (!(textarea instanceof HTMLTextAreaElement)) throw new Error('Activity Redi composer did not mount.');
  if (!(body instanceof HTMLElement)) throw new Error('Activity body did not mount.');
  if (!(viewport instanceof HTMLElement)) throw new Error('Application viewport did not mount.');

  return {
    host,
    dispose,
    panel: companion,
    input: textarea,
    companion,
    product,
    textarea,
    body,
    viewport,
  };
}

async function mountProductionMobileShell(): Promise<MountedMobileShell> {
  await mediaCommands.emulateTouchInput(true);
  const host = document.createElement('div');
  document.body.appendChild(host);

  const { EnvAppShell } = await import('./EnvAppShell');
  const dispose = render(() => (
    <FloeConfigProvider config={{ layout: { mobileQuery: REDEVEN_BROWSER_MOBILE_QUERY } }}>
      <LayoutProvider>
        <CommandProvider>
          <EnvAppShell />
        </CommandProvider>
      </LayoutProvider>
    </FloeConfigProvider>
  ), host);
  disposers.push(dispose);
  await flushAsync();
  await flushAsync();
  await vi.waitFor(() => {
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBeInstanceOf(HTMLTextAreaElement);
    expect(protocolSnapshot.state).toBe('connected');
  }, { timeout: 1_000 });

  const product = document.querySelector('#redeven-activity-flower-product');
  const textarea = document.querySelector('[data-testid="activity-flower-composer"]');
  const body = document.querySelector('[data-floe-shell-slot="main"]');
  const mobileTabBar = document.querySelector('[data-floe-shell-slot="mobile-tab-bar"]');
  if (!(product instanceof HTMLElement)) throw new Error('Activity Redi product root did not mount.');
  if (!(textarea instanceof HTMLTextAreaElement)) throw new Error('Activity Redi composer did not mount.');
  if (!(body instanceof HTMLElement)) throw new Error('Activity body did not mount.');
  if (!(mobileTabBar instanceof HTMLElement)) throw new Error('Production MobileTabBar did not mount.');

  return {
    host,
    dispose,
    input: textarea,
    product,
    textarea,
    body,
    mobileTabBar,
  };
}

function setInputValue(input: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (!setter) throw new Error('HTMLTextAreaElement value setter is unavailable.');
  setter.call(input, value);
}

function elementRect(element: Element): DOMRect {
  return element.getBoundingClientRect();
}

afterEach(async () => {
  while (disposers.length > 0) disposers.pop()?.();
  window.history.replaceState(window.history.state, '', testInitialURL);
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-floe-shell-theme');
  document.documentElement.classList.remove('light', 'dark');
  document.getElementById(DESKTOP_WINDOW_CHROME_STYLE_ID)?.remove();
  delete document.documentElement.dataset.redevenDesktopWindowChromeMode;
  delete document.documentElement.dataset.redevenDesktopWindowControlsSide;
  await mediaCommands.emulateMediaPreferences({ reducedMotion: 'no-preference' });
  await mediaCommands.emulateTouchInput(false);
  await page.viewport(1280, 800);
});

beforeEach(() => {
  testInitialURL = window.location.href;
  testTerminalFooter = false;
  setIslandFixtureRows([{ id: 'overview-target', title: 'Review release notes', status: 'running', unread: false, queued: false }]);
  vi.clearAllMocks();
  testFilesMenu = false;
  testDesktopBridge = false;
  testRealFlowerLauncher = false;
  testRealFlowerPreview = false;
  testRealPluginCenter = false;
  testRealPluginDock = false;
  testRealPluginPages = false;
  pluginDocumentFixture = false;
  pluginCreationNavigationFixture = undefined;
  pluginCreationInventory = undefined;
  pluginHistoryFixture = undefined;
  lookupSourceThread = undefined;
  setAssetRecoveryReason(null);
  debugConsoleEnabled = false;
  protocolSnapshot = Object.freeze({ state: 'idle', attempt: 0 });
  setProtocolStatus('idle');
  protocolConnectionConfig = null;
  protocolSessionOrdinal = 0;
  desktopViewMode = 'activity';
  envAIPageMountSequence = 0;
  floeRegistryComponents = () => [];
  activityFlowerSubmitting = false;
  publishActivityFlowerPresence = () => undefined;
  activityFlowerPresence = runningActivityFlowerPresence();
  uiStorageItems.clear();
  personalSections={};
  flowerLaunchTurnMock.mockReset();
  flowerLauncherPreferenceRevision = 1;
  flowerLaunchTurnMock.mockResolvedValue({
    client_request_id: 'client_launcher_request',
    thread_id: 'thread-launched',
    turn_id: 'turn-launched',
    run_id: 'run-launched',
    kind: 'start',
  });
  window.open = windowOpenMock as typeof window.open;
  getLocalRuntimeMock.mockResolvedValue({
    mode: 'local',
    env_public_id: 'env_local',
  });
  getLocalAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
  unlockLocalAccessMock.mockResolvedValue({ unlocked: true, resume_token: 'resume123' });
  getEnvAppAccessStatusMock.mockResolvedValue({ password_required: false, unlocked: true });
  getEnvironmentMock.mockResolvedValue({
    public_id: 'env_local',
    name: 'Local runtime',
    namespace_public_id: 'ns_local',
    status: 'online',
    lifecycle_status: 'running',
    permissions: {
      can_read: true,
      can_write: true,
      can_execute: true,
      can_admin: true,
      is_owner: true,
    },
  });
  mintLocalDirectConnectArtifactMock.mockResolvedValue({
    transport: 'direct',
    direct_info: {
      ws_url: 'wss://localhost/flowersec/v5/direct',
      channel_id: 'ch_local',
      e2ee_psk_b64u: 'secret',
      channel_init_expire_at_unix_s: 1,
      default_suite: 1,
    },
  });
  connectArtifactEntryMock.mockResolvedValue(null);
});

function seedBuiltinPins() {
  personalSections.activity={revision:1,value:{hidden:[],order:[],pins:[]}};
}

describe('EnvAppShell Activity Redi browser integration', () => {
  it.each(['desktop', 'mobile'] as const)('retires pinned dashboards while keeping Docs available on %s', async mode => {
    const mobile = mode === 'mobile';
    personalSections.activity = { revision: 7, value: { order: ['dashboard', 'files', 'docs'], hidden: ['docs'] } };
    await page.viewport(mobile ? 390 : 1280, 800);
    const fixture = mobile ? await mountProductionMobileShell() : await mountShell();
    const bar = fixture.host.querySelector(`[data-floe-shell-slot="${mobile ? 'mobile-tab-bar' : 'activity-bar'}"]`)!;
    const docs = () => bar.querySelector('[aria-label="Docs"]');
    if (!mobile) {
      expect(docs()).toBeNull();
      await userEvent.click(bar.querySelector('[aria-controls=redeven-activity-more]')!);
      expect(document.querySelector('[data-activity-more-open=dashboard]')).toBeNull();
      await page.getByRole('button', { name: 'Docs: Pin to Activity Bar', exact: true }).click();
      await expect.poll(() => personalSections.activity.revision).toBe(8);
      expect(personalSections.activity.value).toEqual({order:['files','docs'], hidden:[]});
    }
    await expect.poll(docs).not.toBeNull();
    expect(bar.querySelector('[aria-label="Dashboard"], [data-floe-bar-key=dashboard]')).toBeNull();
  });

  it('folds secondary destinations into More and preserves the current page while pinning and unpinning', async () => {
    testRealPluginCenter = true;
    await page.viewport(1280, 800);
    await mountShell();
    const rail = () => document.querySelector<HTMLElement>('[data-floe-shell-slot=activity-bar]')!;
    const more = () => rail().querySelector<HTMLButtonElement>('[aria-controls=redeven-activity-more]')!;
    for (const name of ['Codespaces', 'Containers', 'Dashboard', 'Tessiven service canvas']) expect(rail().querySelector(`[aria-label="${name}"]`)).toBeNull();
    await userEvent.click(more());
    await expect.element(page.getByRole('dialog', { name: 'More', exact: true })).toBeVisible();
    const panel = document.getElementById('redeven-activity-more')!;
    expect(panel.querySelector('[data-activity-more-open=dashboard]')).toBeNull();
    const pin = page.getByRole('button', { name: 'Codespaces: Pin to Activity Bar', exact: true });
    await pin.click();
    await expect.poll(() => rail().querySelector('[aria-label=Codespaces]')).not.toBeNull();
    expect(document.getElementById('redeven-activity-more')).toBe(panel);
    expect(document.activeElement?.getAttribute('data-activity-more-open')).toBe('containers');
    await expect.poll(() => panel.querySelector('[data-activity-more-open=codespaces]')).toBeNull();
    expect(more().getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(rail().querySelector('[aria-label=Codespaces]')!);
    await expect.poll(() => rail().querySelector('[aria-label=Codespaces]')?.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(rail().querySelector('[aria-label=Codespaces]')!, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Unpin from Activity Bar', exact: true }).click();
    await expect.poll(() => more().getAttribute('aria-current')).toBe('page');
    expect(rail().querySelector('[aria-label=Codespaces]')).toBeNull();
    expect(document.querySelector('[data-testid=activity-body-content]')?.getAttribute('data-active-id')).toBe('codespaces');
    expect(document.activeElement).toBe(more());
    await userEvent.click(more());
    await page.getByRole('button', { name: 'Containers', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-testid=activity-body-content]')?.getAttribute('data-active-id')).toBe('containers');
    expect(more().getAttribute('aria-current')).toBe('page');
    await userEvent.click(more());
    const activePanel = document.getElementById('redeven-activity-more');
    await page.getByRole('button', { name: 'Containers: Pin to Activity Bar', exact: true }).click();
    expect(document.getElementById('redeven-activity-more')).toBe(activePanel);
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(more().getAttribute('aria-current')).toBeNull();
    expect(rail().querySelector('[aria-label=Containers]')?.getAttribute('aria-pressed')).toBe('true');
    await expect.poll(() => activePanel?.querySelector('[data-activity-more-open=containers]')).toBeNull();
    await userEvent.click(rail().querySelector('[aria-label=Containers]')!, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Unpin from Activity Bar', exact: true }).click();
    expect(more().getAttribute('aria-current')).toBe('page');
    expect(document.activeElement).toBe(more());
  });

  it('keeps More keyboard focus, dismissal and pin persistence predictable', async () => {
    testRealPluginCenter = true;
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    const more = () => document.querySelector<HTMLButtonElement>('[data-floe-shell-slot=activity-bar] [aria-controls=redeven-activity-more]')!;
    more().focus(); await userEvent.keyboard('{ArrowDown}');
    await expect.poll(() => document.activeElement?.getAttribute('data-activity-more-open')).toBe('codespaces');
    await userEvent.keyboard('{End}'); expect(document.activeElement?.getAttribute('data-activity-more-open')).toBe('tessiven');
    await userEvent.keyboard('{ArrowUp}'); expect(document.activeElement?.getAttribute('data-activity-more-open')).toBe('containers');
    await userEvent.keyboard('{End}'); expect(document.activeElement?.getAttribute('data-activity-more-open')).toBe('tessiven');
    await userEvent.keyboard('{Tab}'); expect(document.activeElement?.getAttribute('aria-label')).toBe('Tessiven service canvas: Pin to Activity Bar');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => document.activeElement?.getAttribute('data-activity-more-open')).toBe('containers');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => more().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(more());
    await userEvent.click(more());
    await page.getByRole('button', { name: 'File Browser', exact: true }).click();
    await expect.poll(() => more().getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(more());
    await page.getByRole('button', { name: 'Containers', exact: true }).click();
    await expect.poll(() => more().getAttribute('aria-current')).toBe('page');
    fixture.dispose(); fixture.host.remove();
    await mountShell();
    expect(document.querySelector('[data-testid=activity-body-content]')?.getAttribute('data-active-id')).toBe('containers');
    expect(more().getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('[data-floe-shell-slot=activity-bar] [aria-label="Tessiven service canvas"]')).not.toBeNull();
    await userEvent.click(more());
    expect(document.querySelector('#redeven-activity-more [data-activity-more-open=tessiven]')).toBeNull();
    more().focus(); await userEvent.keyboard('{Escape}');
    expect(more().getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(more());
    await openPluginPanel(document.querySelector('[data-floe-shell-slot=activity-bar] [aria-controls=redeven-app-switcher]')!);
    expect(more().getAttribute('aria-expanded')).toBe('false');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(more());
    await userEvent.click(document.querySelector('[data-floe-rail-icon=settings]')!.closest('button')!);
    await expect.poll(() => more().getAttribute('aria-expanded')).toBe('false');
  });

  it.each(['light', 'dark'])('fits More beside the rail in the %s theme at a compact desktop height', async mode => {
    testRealPluginCenter = true;
    await page.viewport(1024, 600);
    await mountShell();
    document.documentElement.classList.add(mode);
    document.documentElement.dataset.floeShellTheme = mode === 'light' ? 'porcelain-light' : 'graphite';
    await userEvent.click(document.querySelector('[data-floe-shell-slot=activity-bar] [aria-controls=redeven-activity-more]')!);
    const panel = page.getByRole('dialog', { name: 'More', exact: true });
    await expect.element(panel).toBeVisible();
    const element = panel.element() as HTMLElement;
    await expect.poll(() => getComputedStyle(element).opacity).toBe('1');
    const bounds = element.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThan(40); expect(bounds.right).toBeLessThanOrEqual(1024);
    expect(bounds.top).toBeGreaterThanOrEqual(0); expect(bounds.bottom).toBeLessThanOrEqual(600);
    expect(element.scrollWidth).toBe(element.clientWidth);
    await page.screenshot({ path: `__screenshots__/activity-more-${mode}.png` });
    await page.getByRole('button', { name: 'Codespaces: Pin to Activity Bar', exact: true }).click();
    await page.screenshot({ element, path: `__screenshots__/activity-more-pinned-${mode}.png` });
  });

  it('unpins every built-in, hides an empty More and retains custom order across remount', async () => {
    testRealPluginCenter = true;
    await page.viewport(1280, 900);
    const fixture = await mountShell();
    const rail = () => document.querySelector<HTMLElement>('[data-floe-shell-slot=activity-bar]')!;
    const more = () => rail().querySelector<HTMLButtonElement>('[aria-controls=redeven-activity-more]');
    const content = () => document.querySelector('[data-testid=activity-body-content]')?.getAttribute('data-active-id');
    const originalPage = content();
    const motionFrames: Array<{ overflow: boolean; x: number; width: number; opacity: string }> = [];
    let sampleFrame = 0;
    const sample = () => {
      const viewport = rail().firstElementChild as HTMLElement;
      const retained = more()!;
      const rect = retained.getBoundingClientRect();
      motionFrames.push({ overflow: viewport.scrollHeight > viewport.clientHeight, x: rect.x, width: rect.width, opacity: getComputedStyle(retained).opacity });
      sampleFrame = requestAnimationFrame(sample);
    };
    sample();
    for (const label of ['ai', 'files', 'terminal', 'monitor', 'ports', 'applications', 'automation']) {
      const button = rail().querySelector<HTMLButtonElement>(`[data-floe-bar-key="${label}"]`)!;
      expect(button, label).not.toBeNull();
      button.focus(); await userEvent.keyboard('{Shift>}{F10}{/Shift}');
      await page.getByRole('menuitem', { name: 'Unpin from Activity Bar', exact: true }).click();
      expect(rail().querySelector(`[data-floe-bar-key="${label}"]`)).toBeNull();
      expect(content()).toBe(originalPage);
    }
    await new Promise(resolve => setTimeout(resolve, 220));
    cancelAnimationFrame(sampleFrame);
    expect(motionFrames.length).toBeGreaterThan(10);
    expect(motionFrames.every(frame => !frame.overflow && frame.opacity === '1')).toBe(true);
    expect(motionFrames.every(frame => Math.abs(frame.x - motionFrames[0].x) < .5 && Math.abs(frame.width - motionFrames[0].width) < .5)).toBe(true);
    await userEvent.click(more()!);
    for (const id of ['ai', 'files', 'terminal', 'monitor', 'codespaces', 'ports', 'applications', 'containers', 'tessiven', 'automation']) {
      const row = document.querySelector(`[data-activity-more-open="${id}"]`)!.parentElement!;
      await userEvent.click(row.querySelectorAll('button')[1]);
      await expect.poll(() => document.querySelector(`[data-activity-more-open="${id}"]`)).toBeNull();
    }
    expect(more()).toBeNull();
    expect(document.activeElement).toBe(rail().querySelector('[data-floe-bar-key=automation]'));
    const files = rail().querySelector<HTMLButtonElement>('[aria-label="File Browser"]')!;
    files.focus(); await userEvent.keyboard('{Alt>}{Shift>}{ArrowUp}{/Shift}{/Alt}');
    expect(document.activeElement).toBe(files);
    const order = () => [...rail().querySelectorAll('[data-floe-bar-key]')].map(node => node.getAttribute('data-floe-bar-key'));
    expect(order().slice(0, 2)).toEqual(['files', 'ai']);
    await (commands as unknown as { dragNavigationBarEntry: (source: string, target: string, axis: string) => Promise<void> })
      .dragNavigationBarEntry('[data-floe-shell-slot=activity-bar] [data-floe-bar-key=files]',
        '[data-floe-shell-slot=activity-bar] [data-floe-bar-key=terminal]', 'y');
    expect(order().slice(0, 3)).toEqual(['ai', 'terminal', 'files']);
    expect(content()).toBe(originalPage);
    const savedOrder = order();
    fixture.dispose(); fixture.host.remove(); await mountShell();
    expect(order()).toEqual(savedOrder); expect(more()).toBeNull();
    await userEvent.click(rail().querySelector('[aria-label="File Browser"]')!, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Unpin from Activity Bar', exact: true }).click();
    expect(more()).not.toBeNull();
    expect(document.activeElement).toBe(more());
    await userEvent.click(more()!);
    expect([...document.querySelectorAll('#redeven-activity-more [data-activity-more-open]')].map(node => node.getAttribute('data-activity-more-open'))).toEqual(['files']);
  });

  it('previews plugins on hover without moving focus, crosses the panel gap and navigates only on click', async () => {
    await page.viewport(1280, 800);
    testRealFlowerLauncher = true; testRealFlowerPreview = true; testRealPluginCenter = true;
    pluginCreationInventory = { items: [] };
    const fixture = await mountShell(); pluginCreationSessionReady?.(); await flushAsync();
    const trigger = () => document.querySelector<HTMLButtonElement>('[data-floe-shell-slot=activity-bar] [aria-controls="redeven-app-switcher"]')!;
    fixture.input.focus();
    const focused = document.activeElement;
    await page.elementLocator(trigger()).hover();
    await expect.element(page.getByRole('dialog', { name: 'Applications', exact: true })).toBeVisible();
    expect(trigger().getAttribute('aria-label')).toBe('Apps');
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(document.activeElement).toBe(focused);
    expect(document.querySelector('[data-redeven-app-center-page]')).toBeNull();
    const panel = document.querySelector<HTMLElement>('[data-app-panel-motion-kind="activity-popover"]')!;
    await page.elementLocator(panel.querySelector('input')!).hover();
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    const terminal = document.querySelector('[data-floe-shell-slot=activity-bar] [data-floe-bar-key=terminal]')!;
    await page.elementLocator(terminal).hover();
    await expect.poll(() => trigger().getAttribute('aria-expanded')).toBe('false');
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('Terminal');
    await page.elementLocator(trigger()).hover();
    await expect.poll(() => trigger().getAttribute('aria-expanded')).toBe('true');
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
    await page.elementLocator(trigger()).click();
    await expect.poll(() => document.querySelector('[data-redeven-app-center-page]')).not.toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    const center = document.querySelector('[data-redeven-app-center-page]');
    await page.getByRole('button', { name: 'Apps', exact: true }).click();
    expect(document.querySelector('[data-redeven-app-center-page]')).toBe(center);
    // Activity clicks commit in the next macrotask. Complete that action before
    // beginning the independent keyboard disclosure assertion.
    await flushAsync();
    await openPluginPanel(trigger());
    await expect.poll(() => document.activeElement?.closest('[data-app-panel-motion-kind]')).not.toBeNull();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => trigger().getAttribute('aria-expanded')).toBe('false');
    await expect.element(page.elementLocator(trigger())).toHaveFocus();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('binds hover, keyboard preview and page entry to the published Workbench Dock trigger', async () => {
    testRealPluginDock = true; testRealPluginCenter = true; testRealFlowerLauncher = true; testRealFlowerPreview = true;
    pluginCreationInventory = { items: [] };
    await page.viewport(1280, 800);
    await mountShell(); pluginCreationSessionReady?.(); await flushAsync();
    await page.getByRole('tab', { name: 'Workbench', exact: true }).click();
    const trigger = () => document.querySelector<HTMLButtonElement>('[data-workbench-dock-action="apps"]')!;
    await expect.poll(() => trigger()).not.toBeNull();
    await page.elementLocator(trigger()).hover();
    await expect.element(page.getByRole('dialog', { name: 'Applications', exact: true })).toBeVisible();
    expect(document.querySelector('[data-redeven-app-center-page]')).toBeNull();
    await page.getByRole('tab', { name: 'Workbench', exact: true }).hover();
    await expect.poll(() => document.querySelector('[data-app-panel-motion-kind="workbench-popover"][role="dialog"]')).toBeNull();
    await openPluginPanel(trigger());
    await expect.poll(() => document.activeElement?.closest('[data-app-panel-motion-kind]')).not.toBeNull();
    await userEvent.keyboard('{Escape}');
    await expect.element(page.elementLocator(trigger())).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => document.querySelector<HTMLElement>('[data-redeven-app-center-page]')?.dataset.pageVisible).toBe('true');
    registeredCommands.find(command => command.id === 'redeven.env.goToFiles')!.execute();
    await flushAsync();
    await page.getByRole('tab', { name: 'Workbench', exact: true }).click();
    await page.elementLocator(trigger()).hover();
    await expect.element(page.getByRole('dialog', { name: 'Applications', exact: true })).toBeVisible();
    await page.elementLocator(trigger()).click();
    await expect.poll(() => document.querySelector<HTMLElement>('[data-redeven-app-center-page]')?.dataset.pageVisible).toBe('true');
  });

  it.each(['return', 'mode'] as const)('returns to the retained Workbench from App Center through %s', async entry => {
    testRealPluginDock = true; testRealPluginCenter = true; testRealFlowerLauncher = true; testRealFlowerPreview = true;
    pluginCreationInventory = { items: [] };
    await page.viewport(1280, 800);
    await mountShell(); pluginCreationSessionReady?.(); await flushAsync();
    const mode = page.getByRole('tab', { name: 'Workbench', exact: true });
    await mode.click();
    await expect.poll(() => document.querySelector('[data-workbench-dock-action="apps"]')).not.toBeNull();
    const canvas = document.querySelector<HTMLElement>('[data-app-creation-content-host="workbench"]')!;
    const trigger = canvas.querySelector<HTMLButtonElement>('[data-workbench-dock-action="apps"]')!;
    const flower = document.querySelector('#redeven-activity-flower-product');
    await page.elementLocator(trigger).click();
    await expect.poll(() => document.querySelector('[data-app-center-search]')).not.toBeNull();
    const center = document.querySelector<HTMLElement>('[data-redeven-app-center-page]')!;
    const search = center.querySelector<HTMLInputElement>('[data-app-center-search]')!;
    await page.elementLocator(search).fill('Keep my search');
    if (entry === 'return') {
      const back = page.getByRole('button', { name: 'Back to Workbench', exact: true });
      await expect.element(back).toBeVisible();
      await expect.element(back).toHaveTextContent('Workbench');
      await back.click();
    } else await mode.click();
    await expect.poll(() => center.dataset.pageVisible).toBe('false');
    expect(document.querySelector('[data-app-creation-content-host="workbench"]')).toBe(canvas);
    expect(document.querySelector('#redeven-activity-flower-product')).toBe(flower);
    await expect.element(page.elementLocator(trigger)).toBeVisible();
    await expect.element(entry === 'return' ? page.elementLocator(trigger) : mode).toHaveFocus();
    expect(trigger.getAttribute('aria-expanded')).not.toBe('true');
    await page.elementLocator(trigger).click();
    await expect.poll(() => center.dataset.pageVisible).toBe('true');
    expect(document.querySelector('[data-app-center-search]')).toBe(search);
    expect(search.value).toBe('Keep my search');
  });

  it.each(['desktop', 'mobile'] as const)('selects the foreground plugin destination over retained Automations on %s', async mode => {
    testRealPluginCenter = true; testRealFlowerLauncher = true; testRealFlowerPreview = true;
    pluginCreationInventory = { items: [] };
    pluginHistoryFixture = [{ id: 'draft-1', title: 'Focus timer', lifecycle: 'active', revision: 1, created_at: 1, updated_at: 1 }];
    let allowDeparture = false;
    const navigate = vi.fn(async (commit: () => unknown) => {
      if (!allowDeparture) return false;
      await commit(); return true;
    });
    pluginCreationNavigationFixture = { open: async () => {}, navigate };
    const mobile = mode === 'mobile';
    await page.viewport(mobile ? 390 : 1280, 800);
    const fixture = mobile ? await mountProductionMobileShell() : await mountShell();
    pluginCreationSessionReady?.(); await flushAsync();
    const bar = fixture.host.querySelector(`[data-floe-shell-slot="${mobile ? 'mobile-tab-bar' : 'activity-bar'}"]`)!;
    const automation = bar.querySelector<HTMLButtonElement>('[aria-label="Automations"]')!;
    const plugins = bar.querySelector<HTMLButtonElement>('[aria-controls="redeven-app-switcher"]')!;
    const selected = () => Array.from(bar.querySelectorAll(`[${mobile ? 'aria-selected' : 'aria-pressed'}="true"]`), item => item.getAttribute('aria-label'));
    await userEvent.click(automation);
    await expect.poll(selected).toEqual(['Automations']);
    if (!mobile) {
      await page.elementLocator(plugins).hover();
      await expect.element(page.elementLocator(plugins)).toHaveAttribute('aria-expanded', 'true');
      expect(selected()).toEqual(['Automations']);
    }
    await userEvent.click(plugins);
    await expect.poll(selected).toEqual(['Apps']);
    await page.getByRole('button', { name: 'Creation history', exact: true }).click();
    await expect.element(page.getByRole('heading', { name: 'Creation history', exact: true }).first()).toBeVisible();
    expect(selected()).toEqual(['Apps']);
    await page.getByRole('button', { name: 'Create an app', exact: true }).click();
    await expect.element(page.getByRole('textbox', { name: 'Creation draft' })).toBeVisible();
    expect(selected()).toEqual(['Apps']);
    expect(plugins.querySelector('[data-floe-rail-active]')?.getAttribute('data-floe-rail-active')).toBe('true');
    expect(automation.querySelector('[data-floe-rail-active]')?.getAttribute('data-floe-rail-active')).toBe('false');
    expect(plugins.getAttribute('aria-expanded')).toBe('false');
    expect(fixture.body.querySelector('[data-testid="activity-body-content"]')?.getAttribute('data-active-id')).toBe('automation');
    await userEvent.click(bar.querySelector('[aria-label="File Browser"]')!);
    await expect.poll(() => navigate.mock.calls.length).toBe(1);
    expect(selected()).toEqual(['Apps']);
    await expect.element(page.getByRole('textbox', { name: 'Creation draft' })).toBeVisible();
    allowDeparture = true;
    await page.getByRole('button', { name: 'Back to Activity', exact: true }).click();
    await expect.poll(selected).toEqual(['Automations']);
    await expect.element(page.elementLocator(fixture.body.querySelector('[data-testid="activity-body-content"]')!)).toBeVisible();
  });

  it('keeps a direct workspace return throughout the plugin hierarchy', async () => {
    testRealPluginDock = true; testRealPluginCenter = true; testRealFlowerLauncher = true;
    pluginCreationInventory = { items: [] }; pluginHistoryFixture = ['Focus timer', 'Workspace insights', 'Daily check-in'].map((title, i) => ({ id: `draft-${i}`, title, lifecycle: 'active', revision: 1, created_at: 1, updated_at: Date.UTC(2026, 10, 16, 12 - i) }));
    pluginCreationNavigationFixture = { open: async () => {} };
    await page.viewport(1280, 800);
    await mountShell(); pluginCreationSessionReady?.(); await flushAsync();
    await page.getByRole('tab', { name: 'Workbench', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-workbench-dock-action="apps"]')).not.toBeNull();
    const canvas = document.querySelector('[data-app-creation-content-host="workbench"]')!;
    const trigger = canvas.querySelector<HTMLButtonElement>('[data-workbench-dock-action="apps"]')!;
    await page.elementLocator(trigger).click();
    await page.getByRole('button', { name: 'Creation history', exact: true }).click();
    await expect.element(page.getByRole('button', { name: 'Back to Workbench', exact: true })).toBeVisible();
    const navigation = document.querySelector('[data-app-page-navigation]')!;
    const root = navigation.querySelector<HTMLElement>('[data-app-workspace-return]')!;
    const origin = root.getBoundingClientRect().toJSON();
    await page.screenshot({ path: '__screenshots__/plugin-navigation-history.png' });
    await page.getByRole('button', { name: 'Create an app', exact: true }).click();
    await expect.element(page.getByRole('button', { name: 'Fixture creation history', exact: true })).toBeVisible();
    await expect.element(page.elementLocator(navigation).getByRole('button', { name: 'Back to creation history', exact: true })).toBeVisible();
    expect(document.querySelector('[data-app-page-navigation]')).toBe(navigation);
    expect(root.getBoundingClientRect().toJSON()).toEqual(origin);
    await page.getByRole('button', { name: 'Back to Workbench', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-redeven-app-creation-page]')).toBeNull();
    expect(document.querySelector('[data-app-creation-content-host="workbench"]')).toBe(canvas);
    await expect.element(page.elementLocator(trigger)).toHaveFocus();
    expect(new URL(window.location.href).searchParams.has('app_draft')).toBe(false);
  });

  it.each(['center', 'history'].flatMap(destination => ['saved', 'canceled'].map(outcome => ({ destination, outcome }))))(
    'guards direct $destination ancestors and retains the current page when $outcome', async ({ destination, outcome }) => {
      let finish!: () => void;
      const pending = new Promise<void>(resolve => { finish = resolve; });
      const navigate = vi.fn(async (commit: () => unknown) => { await pending; if (outcome === 'canceled') return false; await commit(); return true; });
      pluginCreationNavigationFixture = { open: async () => {}, navigate };
      pluginHistoryFixture = []; pluginCreationInventory = { items: [] };
      testRealPluginCenter = true; testRealFlowerLauncher = true; testRealFlowerPreview = true;
      await page.viewport(1280, 800); await mountShell(); pluginCreationSessionReady?.(); await flushAsync();
      window.history.pushState({}, '', '/?app_draft=draft-1'); window.dispatchEvent(new PopStateEvent('popstate'));
      await expect.element(page.getByRole('textbox', { name: 'Creation draft' })).toBeVisible();
      const workspace = document.querySelector('[data-plugin-creation-navigation-fixture]')!;
      const navigation = document.querySelector('[data-app-page-navigation]')!;
      const historyLength = window.history.length;
      await page.elementLocator(navigation).getByRole('button', { name: destination === 'center' ? 'Back to App Center' : 'Back to creation history', exact: true }).click();
      expect(navigate).toHaveBeenCalledTimes(1);
      await expect.element(page.getByRole('button', { name: 'Back to Activity', exact: true })).toBeDisabled();
      expect(document.querySelector('[data-plugin-creation-navigation-fixture]')).toBe(workspace);
      expect(new URL(window.location.href).searchParams.get('app_draft')).toBe('draft-1');
      finish();
      await expect.element(page.getByRole('button', { name: 'Back to Activity', exact: true })).toBeEnabled();
      expect(document.querySelector('[data-app-page-navigation]')).toBe(navigation);
      if (outcome === 'canceled') {
        expect(document.querySelector('[data-plugin-creation-navigation-fixture]')).toBe(workspace);
        expect(window.history.length).toBe(historyLength);
      } else {
        await expect.poll(() => document.querySelector('[data-plugin-creation-navigation-fixture]')).toBeNull();
        expect(new URL(window.location.href).searchParams.get('app_draft')).toBe(destination === 'history' ? 'library' : null);
        expect(window.history.length).toBe(historyLength + 1);
        await expect.element(page.elementLocator(navigation.querySelector('h1')!)).toHaveFocus();
      }
    },
  );

  it.each(['activity', 'workbench'] as const)('opens the exact source conversation only after Studio departure in %s', async mode => {
    testRealPluginDock = true; testRealPluginCenter = true; testRealFlowerLauncher = true; testRealFlowerPreview = true;
    const { LocalApiError } = await import('./services/localApi');
    lookupSourceThread = vi.fn(async () => { throw new LocalApiError({ message: 'No plugin draft', status: 404 }); });
    let allowLeave = false;
    pluginCreationNavigationFixture = { open: async () => {}, navigate: async commit => {
      if (allowLeave) await commit();
      return allowLeave;
    } };
    pluginCreationInventory = { items: [] };
    await mountShell(); pluginCreationSessionReady?.(); await flushAsync();
    if (mode === 'workbench') await page.getByRole('tab', { name: 'Workbench', exact: true }).click();
    (page.getByText('Fixture /plugin', { exact: true }).element() as HTMLButtonElement).click();
    await expect.element(page.getByRole('button', { name: 'Release checklist', exact: true })).toBeVisible();
    expect(lookupSourceThread).toHaveBeenCalledWith('original-thread');
    const focused = page.getByTestId(mode === 'activity' ? 'activity-flower-focused-thread' : 'env-ai-focused-thread');
    await page.getByRole('button', { name: 'Release checklist', exact: true }).click();
    expect(new URL(window.location.href).searchParams.get('app_draft')).toBe('new');
    expect(focused.element().textContent).not.toBe('original-thread');
    allowLeave = true;
    await page.getByRole('button', { name: 'Release checklist', exact: true }).click();
    await expect.element(focused).toHaveTextContent('original-thread');
    expect(new URL(window.location.href).searchParams.has('app_draft')).toBe(false);
  });

  it('keeps workspace navigation available while creation waits for session readiness', async () => {
    await page.viewport(1280, 800); await mountShell();
    window.history.pushState({}, '', '/?app_draft=draft-1'); window.dispatchEvent(new PopStateEvent('popstate'));
    await page.getByRole('button', { name: 'Back to Activity', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-redeven-app-creation-page]')).toBeNull();
    expect(new URL(window.location.href).searchParams.has('app_draft')).toBe(false);
  });

  it('uses the pinned Activity document from the launcher and keeps it beneath unrelated windows', async () => {
    testRealFlowerLauncher = true; testRealFlowerPreview = true; testRealPluginPages = true; pluginDocumentFixture = true;
    await page.viewport(1280, 800);
    pluginCreationInventory = { items: Array.from({ length: 3 }, (_, index) => {
      const target = { appID: `dev.example.launch${index}`, appInstanceID: `launch-${index}`, surfaceID: 'main', expectedManagementRevision: 1 };
      return { inventoryKey: `instance:launch-${index}`, ...target, displayName: `Launch ${index}`, description: 'A retained document',
        lifecycleState: 'enabled', trustBadge: 'unknown', managementRevision: 1, publisher: 'Example', category: 'productivity',
        iconFallback: 'generic', searchKeywords: [], sourceKind: 'community', pinned: false, defaultLaunchTarget: target, launchTargets: [target] };
    }) };
    personalSections.activity = { revision: 1, value: { hidden: ['codespaces', 'tessiven', 'containers'], order: [] } };
    personalSections.plugin_pins = { revision: 1, value: { activity: ['instance:launch-0', 'instance:launch-1'], workbench: [] } };
    const fixture = await mountShell(); pluginCreationSessionReady?.(); await flushAsync();
    setInputValue(fixture.input, 'Retained Redi draft');
    const rail = document.querySelector<HTMLElement>('[data-floe-shell-slot="activity-bar"]')!;
    await expect.element(page.elementLocator(rail).getByRole('button', { name: 'Launch 0', exact: true })).toBeVisible();
    const openFromPanel = async (index: number) => {
      await page.elementLocator(rail.querySelector('[aria-controls="redeven-app-switcher"]')!).hover();
      await expect.poll(() => document.querySelector(`[data-app-panel-tile="instance:launch-${index}"]`)).not.toBeNull();
      await page.elementLocator(document.querySelector(`[data-app-panel-tile="instance:launch-${index}"]`)!).click();
      expect(document.querySelector('.plugin-panel-surface')).toBeNull();
    };
    // First launch of a fixed plugin already uses its page, with no transient window.
    await openFromPanel(0);
    await expect.poll(() => document.querySelector('[data-activity-app-surface-page] iframe')).not.toBeNull();
    const firstFrame = document.querySelector<HTMLIFrameElement>('[data-activity-app-surface-page] iframe')!;
    await expect.poll(() => firstFrame.contentDocument?.querySelector('input')).not.toBeNull();
    await expect.element(page.elementLocator(fixture.input)).not.toBeVisible();
    await expect.element(page.elementLocator(fixture.companion.querySelector('.flower-island-trigger')!)).toBeVisible();
    expect(fixture.companion.inert).toBe(false);
    await resumeIslandEditor(fixture);
    await expect.element(page.elementLocator(fixture.input)).toBeVisible();
    expect(fixture.input.value).toBe('Retained Redi draft');
    await userEvent.click(fixture.companion.querySelector('[data-island-collapse]')!);
    fixture.companion.querySelector<HTMLButtonElement>('.flower-island-trigger')!.focus();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.click(fixture.companion.querySelector('[data-island-ask]')!);
    await expect.poll(() => document.activeElement?.matches('[data-floe-prompt-card] textarea')).toBe(true);
    await userEvent.keyboard('{Escape}');
    const firstDocument = firstFrame.contentDocument!;
    const firstBounds = firstFrame.getBoundingClientRect();
    firstDocument.querySelector('input')!.value = 'Keep pinned edits';
    const pinnedEntry = rail.querySelector<HTMLButtonElement>('[aria-label="Launch 0"]')!;
    pinnedEntry.focus(); await userEvent.keyboard('{Alt>}{Shift>}{ArrowUp}{/Shift}{/Alt}');
    const orderedKeys = [...rail.querySelectorAll<HTMLElement>('[data-floe-bar-key]')].map(entry => entry.dataset.floeBarKey);
    expect(orderedKeys.indexOf(pinnedEntry.dataset.floeBarKey)).toBeLessThan(orderedKeys.indexOf('apps'));
    expect(document.activeElement).toBe(pinnedEntry);
    expect(firstFrame.contentDocument).toBe(firstDocument);
    expect(firstDocument.querySelector('input')!.value).toBe('Keep pinned edits');
    await openFromPanel(0);
    expect(document.querySelector('[data-redeven-app-activity-window]')).toBeNull();
    expect(firstFrame.contentDocument).toBe(firstDocument);
    await openFromPanel(1);
    await expect.poll(() => document.querySelectorAll('[data-activity-app-surface-page] iframe').length).toBe(2);
    await expect.element(page.elementLocator(firstFrame)).not.toBeVisible();
    expect(firstFrame.closest('[inert]')).not.toBeNull();
    expect(firstFrame.getBoundingClientRect().width).toBe(firstBounds.width);
    expect(firstFrame.getBoundingClientRect().height).toBe(firstBounds.height);
    expect(document.querySelector('[data-redeven-app-activity-window]')).toBeNull();
    await page.elementLocator(rail).getByRole('button', { name: 'Launch 0', exact: true }).click();
    await expect.element(page.elementLocator(firstFrame)).toBeVisible();
    await openFromPanel(2);
    await expect.poll(() => document.querySelector('[data-redeven-app-activity-window]')).not.toBeNull();
    await expect.element(page.elementLocator(firstFrame)).toBeVisible();
    const windowSurface = document.querySelector<HTMLElement>('[data-redeven-app-activity-window]')!;
    await page.elementLocator(windowSurface).getByRole('button', { name: 'Close', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-redeven-app-activity-window]')).toBeNull();
    expect(firstFrame.contentDocument).toBe(firstDocument);
    expect(firstDocument.querySelector('input')!.value).toBe('Keep pinned edits');
    await expect.element(page.elementLocator(firstFrame)).toBeVisible();
    await page.elementLocator(rail).getByRole('button', { name: 'File Browser', exact: true }).click();
    await expect.element(page.elementLocator(fixture.companion)).toBeVisible();
    await resumeIslandEditor(fixture);
    expect(fixture.input.value).toBe('Retained Redi draft');
    await page.elementLocator(pinnedEntry).click();
    await expect.element(page.elementLocator(firstFrame)).toBeVisible();
    await expect.element(page.elementLocator(fixture.input)).not.toBeVisible();
    expect(firstFrame.contentDocument).toBe(firstDocument);
  });

  it('uses mobile tap for the retained plugin page and More for the touch launcher', async () => {
    testRealFlowerLauncher = true; testRealFlowerPreview = true; testRealPluginCenter = true;
    pluginCreationInventory = { items: [] };
    await page.viewport(390, 800);
    await mountProductionMobileShell(); pluginCreationSessionReady?.(); await flushAsync();
    await page.getByRole('tab', { name: 'Apps', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-redeven-app-center-page]')).not.toBeNull();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-mobile-tool="apps"]')).not.toBeNull();
    await page.elementLocator(document.querySelector('[data-mobile-tool="apps"]')!).click();
    await expect.element(page.elementLocator(document.querySelector('.mobile-plugin-content-host')!).getByRole('button', { name: 'Creation history', exact: true })).toBeVisible();
    expect(document.querySelector('[data-redeven-app-center-page]')).not.toBeNull();
  });

  it('remembers the saved project identity without replacing the open new-project workspace', async () => {
    pluginCreationNavigationFixture = { open: async () => {} };
    await page.viewport(1280, 800);
    await mountShell(); pluginCreationSessionReady?.(); await flushAsync();
    window.history.pushState({}, '', '/?app_draft=new');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await expect.poll(() => pluginCreationNavigationFixture?.saved).toBeTypeOf('function');
    const workspace = document.querySelector('[data-plugin-creation-navigation-fixture]');
    pluginCreationNavigationFixture.saved!('draft-saved');
    await flushAsync();
    expect(document.querySelector('[data-plugin-creation-navigation-fixture]')).toBe(workspace);
    expect(new URL(window.location.href).searchParams.get('app_draft')).toBe('draft-saved');
    registeredCommands.find(command => command.id === 'redeven.env.goToFiles')!.execute();
    await expect.poll(() => document.querySelector('[data-redeven-app-creation-page]')).toBeNull();
    const trigger = document.querySelector<HTMLButtonElement>('[data-floe-shell-slot="activity-bar"] [aria-controls="redeven-app-switcher"]')!;
    await page.elementLocator(trigger).click();
    await expect.poll(() => new URL(window.location.href).searchParams.get('app_draft')).toBe('draft-saved');
    const remembered = [...uiStorageItems.entries()].find(([key]) => key.endsWith('-activity-navigation-plugins'));
    expect(JSON.parse(remembered![1])).toEqual({ version: 1, active: true, destination: { kind: 'creation', draftID: 'draft-saved' } });
  });

  function expectSelectedRediIcon(svg: SVGSVGElement) {
    expect(svg.getAttribute('data-redi-variant')).toBe('navigation');
    expect(svg.getAttribute('data-redi-active')).toBe('true');
    expect(svg.querySelectorAll('.redi-aerial circle')).toHaveLength(2);
    const eyes = svg.querySelectorAll('.redi-glance rect');
    expect(eyes).toHaveLength(2);
    const screen = svg.querySelector('.redi-cap > rect[fill]')!;
    for (const eye of eyes) {
      expect(getComputedStyle(eye).fill).toBe(getComputedStyle(svg).color);
      expect(getComputedStyle(eye).fill).not.toBe(getComputedStyle(screen).fill);
    }
  }

  it('fills every built-in Activity icon from real navigation state and keeps environment switching momentary', async () => {
    seedBuiltinPins();
    testRealFlowerPreview = true;
    testDesktopBridge = true;
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('light');
    document.documentElement.dataset.floeShellTheme = 'porcelain-light';
    const rail = fixture.host.querySelector('[data-floe-shell-slot="activity-bar"]')!;
    const glyph = (identity: string) => rail.querySelector<SVGSVGElement>('[data-floe-rail-icon="' + identity + '"]')!;
    const button = (identity: string) => glyph(identity).closest('button')!;
    const identities = ['flower', 'files', 'terminal', 'monitor', 'code', 'globe', 'applications', 'containers', 'connections'];
    for (const identity of identities) {
      const svg = glyph(identity);
      expect(svg, identity).toBeTruthy();
      expect(svg.getBoundingClientRect().width).toBe(20);
      await userEvent.click(button(identity));
      await vi.waitFor(() => {
        expect(button(identity).getAttribute('aria-pressed'), identity).toBe('true');
        expect(glyph(identity).getAttribute('data-floe-rail-active'), identity).toBe('true');
        if (identity === 'flower') {
          expectSelectedRediIcon(glyph(identity));
        } else {
          expect(glyph(identity).querySelector('[data-floe-rail-part="solid"]'), identity).toBeTruthy();
        }
      });
      expect(glyph(identity).getBoundingClientRect().width).toBe(20);
      expect(rail.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);
    }
    await userEvent.click(button('settings'));
    await vi.waitFor(() => expect(document.querySelector('[data-testid="settings-overlay"]')).not.toBeNull());
    expect(button('settings').getAttribute('aria-pressed')).toBe('false');
    expect(button('connections').getAttribute('aria-pressed')).toBe('true');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    const plugins = button('launchpad');
    await openPluginPanel(plugins);
    await vi.waitFor(() => expect(plugins.getAttribute('aria-expanded')).toBe('true'));
    expect(glyph('launchpad').getAttribute('data-floe-rail-active')).toBe('true');
    expect(plugins.getAttribute('aria-pressed')).toBe('false');
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(plugins.getAttribute('aria-expanded')).toBe('false'));
    expect(glyph('launchpad').getAttribute('data-floe-rail-active')).toBe('false');
    await userEvent.click(button('switch'));
    await vi.waitFor(async () => expect((await import('./services/desktopShellBridge')).openConnectionCenter).toHaveBeenCalledOnce());
    expect(button('connections').getAttribute('aria-pressed')).toBe('true');
    expect(glyph('switch').getAttribute('data-floe-rail-active')).toBe('false');
    await userEvent.click(button('files'));
    await vi.waitFor(() => expect(button('files').getAttribute('aria-pressed')).toBe('true'));
    await page.screenshot({ element: rail, path: '__screenshots__/activity-light-fill-porcelain.png' });
  });

  it('uses the same filled icons in mobile navigation while preserving the Redi editor', async () => {
    await page.viewport(390, 844);
    const fixture = await mountProductionMobileShell();
    const glyph = (identity: string) => fixture.mobileTabBar.querySelector<SVGSVGElement>('[data-floe-rail-icon="' + identity + '"]')!;
    const editor = fixture.textarea;
    for (const identity of ['flower', 'files', 'terminal', 'flower']) {
      const tab = glyph(identity).closest('button')!;
      await userEvent.click(tab);
      await vi.waitFor(() => expect(tab.getAttribute('aria-selected')).toBe('true'));
      expect(glyph(identity).getAttribute('data-floe-rail-active')).toBe('true');
      expect(glyph(identity).getBoundingClientRect().width, identity).toBe(20);
      if (identity === 'flower') {
        expectSelectedRediIcon(glyph(identity));
      }
      expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(editor);
    }
  });

  it.each([
    ['darwin', false, 1280],
    ['darwin', false, 1024],
    ['darwin', true, 960],
    ['win32', false, 960],
    ['linux', false, 960],
  ] as const)('keeps recovery notices below native controls on %s (fullscreen %s, width %i)', async (platform, fullScreen, width) => {
    await page.viewport(width, 800);
    testRealFlowerLauncher = true;
    const chrome = resolveDesktopWindowChromeSnapshot(platform, { fullScreen });
    const style = document.createElement('style');
    style.id = DESKTOP_WINDOW_CHROME_STYLE_ID;
    style.textContent = buildDesktopWindowChromeStyleText(chrome);
    document.head.append(style);
    document.documentElement.dataset.redevenDesktopWindowChromeMode = chrome.mode;
    document.documentElement.dataset.redevenDesktopWindowControlsSide = chrome.controlsSide;
    const fixture = await mountShell();
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="activity-open-flower-launcher"]')!);
    await vi.waitFor(() => expect(document.querySelector('.flower-turn-launcher-window textarea')).toBeTruthy());
    const editor = document.querySelector<HTMLTextAreaElement>('.flower-turn-launcher-window textarea')!;
    await userEvent.fill(editor, 'Preserve this draft when a recovery notice appears');
    const visible = (selector: string) => Array.from(fixture.host.querySelectorAll<HTMLElement>(selector))
      .filter(element => element.getBoundingClientRect().width > 0);

    for (const reason of ['load-failed', 'updated', null] as const) {
      setAssetRecoveryReason(reason);
      await flushAsync();
      for (const mode of ['Workbench', 'Activity']) {
        const tab = Array.from(fixture.host.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
          .find(element => element.textContent?.trim() === mode && element.getBoundingClientRect().width > 0)!;
        await userEvent.click(tab);
        await flushAsync();
        const headers = visible('[data-floe-shell-slot="top-bar"]');
        expect(headers).toHaveLength(1);
        const bounds = headers[0]!.getBoundingClientRect();
        expect(bounds.top).toBe(0);
        expect(bounds.height).toBe(32);
        const outerGap = parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.75;
        const navigation = headers[0]!.querySelector('.workspace-header-navigation')!.getBoundingClientRect();
        const tools = headers[0]!.querySelector('.workspace-header-tools')!.getBoundingClientRect();
        const island = headers[0]!.querySelector('[data-flower-header-anchor]')!.getBoundingClientRect();
        expect(navigation.left).toBeCloseTo(chrome.contentInsetStart + outerGap, 0);
        expect(width - tools.right).toBeCloseTo(chrome.contentInsetEnd + outerGap, 0);
        expect(island.left + island.width / 2).toBeCloseTo(width / 2, 0);
        for (const button of headers[0]!.querySelectorAll<HTMLButtonElement>('button')) {
          const control = button.getBoundingClientRect();
          if (!control.width) continue;
          expect(control.top).toBeGreaterThanOrEqual(bounds.top);
          expect(control.bottom).toBeLessThanOrEqual(bounds.bottom);
          expect(control.left).toBeGreaterThanOrEqual(chrome.contentInsetStart);
          expect(control.right).toBeLessThanOrEqual(width - chrome.contentInsetEnd);
        }
        const notices = visible('[role="status"]').filter(element => element.querySelector('button'));
        expect(notices).toHaveLength(reason ? 1 : 0);
        expect(fixture.host.querySelectorAll('[role="status"] button')).toHaveLength(reason ? 1 : 0);
        if (reason) {
          const notice = notices[0]!;
          expect(notice.getBoundingClientRect().top).toBeGreaterThanOrEqual(bounds.bottom);
          expect(notice.scrollWidth).toBeLessThanOrEqual(notice.clientWidth);
          expect(notice.querySelector('button')!.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        }
        expect(document.querySelector('.flower-turn-launcher-window textarea')).toBe(editor);
        expect(editor.value).toBe('Preserve this draft when a recovery notice appears');
      }
    }
  });

  it('keeps mobile recovery notices inside the page without displacing navigation', async () => {
    await page.viewport(360, 700);
    const fixture = await mountProductionMobileShell();
    const navigation = fixture.mobileTabBar.getBoundingClientRect();
    setAssetRecoveryReason('load-failed');
    await flushAsync();
    const notice = fixture.body.querySelector<HTMLElement>('[role="status"]')!;
    expect(notice.getBoundingClientRect().top).toBe(fixture.body.getBoundingClientRect().top);
    expect(notice.scrollWidth).toBeLessThanOrEqual(notice.clientWidth);
    expect(notice.getBoundingClientRect().bottom).toBeLessThan(navigation.top);
    expect(fixture.mobileTabBar.getBoundingClientRect().toJSON()).toEqual(navigation.toJSON());
    expect(notice.querySelector('button')!.getBoundingClientRect().right).toBeLessThanOrEqual(360);
  });

  it('reclaims the entire desktop bottom edge without runtime grants', async () => {
    await page.viewport(1280, 800);
    getEnvironmentMock.mockResolvedValue({
      public_id: 'env_local', name: 'Restricted runtime', status: 'online',
      permissions: { can_read: false, can_write: false, can_execute: false, can_admin: false, is_owner: false },
    });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    disposers.push(render(() => (
      <FloeConfigProvider config={{ layout: { mobileQuery: '(max-width: 0px)' } }}>
        <LayoutProvider><CommandProvider><EnvAppShell /></CommandProvider></LayoutProvider>
      </FloeConfigProvider>
    ), host));
    await vi.waitFor(() => expect(protocolSnapshot.state).toBe('connected'));
    await flushAsync();
    expect(document.querySelector('[data-floe-shell-slot="bottom-bar"]')).toBeNull();
    const main = document.querySelector('[data-floe-shell-slot="main"]')!;
    const viewport = document.querySelector('[data-floe-app-viewport]')!;
    expect(elementRect(main).bottom).toBeCloseTo(elementRect(viewport).bottom, 0);
  });

  it('reserves mobile space for the active page without a persistent Ask Redi entry', async () => {
    await page.viewport(390, 844);
    const fixture = await mountProductionMobileShell();
    expect(document.querySelector('[data-activity-flower-mobile-companion]')).toBeNull();
    expect(document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-visibility') ?? 'hidden').toBe('hidden');
    expect(fixture.product.getAttribute('aria-hidden')).toBe('true');
    expect(fixture.product.getClientRects()).toHaveLength(0);
    expect(fixture.textarea.getClientRects()).toHaveLength(0);
  });
  it('preserves the Ask Redi card and draft when clicking the shell mode tabs', async () => {
    await page.viewport(1440, 900);
    testRealFlowerLauncher = true;
    await mountShell();
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="activity-open-flower-launcher"]')!);
    await vi.waitFor(() => expect(document.querySelector('.flower-turn-launcher-window textarea')).toBeTruthy());
    const editor = document.querySelector<HTMLTextAreaElement>('.flower-turn-launcher-window textarea')!;
    await userEvent.fill(editor, 'Keep my context while switching display modes');
    for (const mode of ['Workbench', 'Activity']) {
      const findTab = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
        .find((element) => element.textContent?.trim() === mode && element.getBoundingClientRect().width > 0);
      await vi.waitFor(() => expect(findTab()).toBeTruthy());
      await userEvent.click(findTab()!);
      await flushAsync();
      expect(document.querySelector('.flower-turn-launcher-window textarea')).toBe(editor);
      expect(editor.value).toBe('Keep my context while switching display modes');
      expect(document.querySelector('.floe-prompt-card-close')).toBeTruthy();
      const product = document.querySelector<HTMLElement>('#redeven-activity-flower-product')!;
      expect(product.hidden).toBe(mode === 'Activity');
      if (mode === 'Workbench') expect(product.dataset.presentation).toBe('workbench');
    }
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    const retained = editor.closest<HTMLElement>('[data-floe-prompt-card]')!;
    document.querySelector<HTMLButtonElement>('.floe-prompt-card-close')!.click();
    expect(retained.isConnected).toBe(true);
    expect(retained.dataset.floatingPresence).toBe('exiting');
    expect(retained.inert).toBe(true);
    expect(editor.value).toBe('Keep my context while switching display modes');
    await vi.waitFor(() => expect(document.querySelector('.flower-turn-launcher-window')).toBeNull());
  });

  it('bounds Files menus inside mobile content and refreshes after keyboard viewport changes', async () => {
    await page.viewport(390, 844);
    testFilesMenu = true;
    const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const viewport = Object.assign(new EventTarget(), { width: 390, height: 844, offsetLeft: 0, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    try {
      const fixture = await mountProductionMobileShell();
      const trigger = fixture.host.querySelector<HTMLElement>('button[title="alpha.txt"]')!;
      const open = async () => {
        const root = fixture.host.querySelector<HTMLElement>('[data-browser-workspace]')!.getBoundingClientRect();
        const point = { bubbles: true, cancelable: true, button: 2, clientX: root.right - 12, clientY: root.bottom - 12 };
        trigger.dispatchEvent(new PointerEvent('pointerdown', { ...point, pointerType: 'mouse' }));
        trigger.dispatchEvent(new MouseEvent('contextmenu', point));
        await new Promise((resolve) => setTimeout(resolve, 160));
        const menu = document.querySelector<HTMLElement>('[data-floe-context-menu][role="menu"]')!;
        expect(menu).toBeTruthy();
        expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(fixture.mobileTabBar.getBoundingClientRect().top);
        return menu;
      };
      await open();
      viewport.height = 520;
      viewport.offsetTop = 40;
      viewport.dispatchEvent(new Event('resize'));
      await flushAsync();
      expect(document.querySelector('[data-floe-context-menu][role="menu"]')).toBeNull();
      const menu = await open();
      expect(menu.getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.offsetTop + 7);
    } finally {
      if (original) Object.defineProperty(window, 'visualViewport', original);
      else Reflect.deleteProperty(window, 'visualViewport');
    }
  });

  it('opens Ask Redi from navigation and submits its frozen target', async () => {
    testRealFlowerLauncher = true; testRealFlowerPreview = true;
    await mountShell();
    const target = document.querySelector<HTMLElement>('[data-floe-rail-icon="files"]')!.closest('button')!;
    await userEvent.click(target, { button: 'right' });
    await vi.waitFor(() => expect(document.querySelector('[data-context-action-id="assistant.ask.flower"]')).toBeTruthy());
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-context-action-id="assistant.ask.flower"]')!);
    await vi.waitFor(() => expect(document.querySelector('[data-floe-prompt-card] textarea')).toBeTruthy());
    await userEvent.fill(document.querySelector<HTMLTextAreaElement>('[data-floe-prompt-card] textarea')!, 'Explain this navigation target');
    await userEvent.click(document.querySelector<HTMLButtonElement>('.floe-prompt-card-submit')!);
    await vi.waitFor(() => expect(flowerLaunchTurnMock).toHaveBeenCalledOnce());
    const sent = flowerLaunchTurnMock.mock.calls[0]![0];
    expect(sent.thread_id).toBeUndefined();
    const context = sent.context_action as { context: Array<{ kind: string; content: string }> };
    expect(context.context[0].kind).toBe('text_snapshot');
    expect(context.context[0].content.length).toBeGreaterThan(0);
    expect(context.context[0].content).toContain('kind: navigation');
  });

  it.each([1280, 390])('keeps the generic Ask action out of the full Redi page at %i pixels', async width => {
    testRealFlowerLauncher = true;
    testRealFlowerPreview = true;
    await page.viewport(width, 844);
    const fixture = width < 768 ? await mountProductionMobileShell() : await mountShell();
    await userEvent.click(width < 768
      ? page.getByRole('tab', { name: 'Redi', exact: true })
      : page.getByRole('button', { name: 'Redi', exact: true }));
    await vi.waitFor(() => expect(fixture.product.dataset.presentation).toBe('full_page'));
    await userEvent.fill(fixture.input, 'Keep the original conversation draft');
    const surface = document.querySelector<HTMLElement>('[data-testid="env-ai-page"]')!;
    const bounds = fixture.product.getBoundingClientRect().toJSON();
    const assertRetainedPage = () => {
      expect(fixture.product.hidden).toBe(false);
      expect(fixture.product.hasAttribute('inert')).toBe(false);
      expect(fixture.product.getAttribute('aria-hidden')).toBeNull();
      expect(fixture.product.getBoundingClientRect().toJSON()).toEqual(bounds);
      expect(surface.dataset.engaged).toBe('true');
      expect(surface.dataset.transcriptVisible).toBe('true');
      expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(surface);
      expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.input);
      expect(fixture.input.value).toBe('Keep the original conversation draft');
      expect(envAIPageMountSequence).toBe(1);
    };
    await userEvent.click(fixture.input, { button: 'right' });
    expect(document.querySelector('[data-context-action-id="assistant.ask.flower"]')).toBeNull();
    expect(registeredCommands.some(command => command.id === 'redeven.askFlower')).toBe(false);
    await userEvent.keyboard('{Escape}');
    expect(document.querySelector('[data-floe-prompt-card]')).toBeNull();
    expect(flowerLaunchTurnMock).not.toHaveBeenCalled();
    assertRetainedPage();
  });

  it('keeps header context within the shell while Containers is active', async () => {
    seedBuiltinPins();
    testRealFlowerLauncher = true; testRealFlowerPreview = true;
    await mountShell();
    await userEvent.click(document.querySelector('[data-floe-rail-icon="containers"]')!.closest('button')!);
    const header = document.querySelector<HTMLElement>('[data-floe-shell-slot="top-bar"]')!;
    await userEvent.click(header.querySelector('button')!, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Ask Redi', exact: true }).click();
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-floe-prompt-card] .flower-composer-context-source')!);
    await expect.poll(() => document.querySelector('[data-flower-context-preview-text]')?.textContent).toContain('kind: shell');
    const preview = document.querySelector('[data-flower-context-preview-text]')!.textContent!;
    for (const excluded of ['containers', 'selected_resource', 'navigation.id', 'filter:', 'screen_text:']) expect(preview).not.toContain(excluded);
  });

  it('previews child-window facts without exposing transport metadata and submits the same text', async () => {
    testRealFlowerLauncher = true; testRealFlowerPreview = true;
    const original = window.redevenDesktopShell;
    let receive!: (source: import('../../../../../desktop/src/shared/manualScreenshotIPC').DesktopAskFlowerSource) => void;
    window.redevenDesktopShell = { onAskFlowerSource: listener => { receive = listener; return () => {}; } } as typeof original;
    try {
      await mountShell();
      receive({ id: 'private-capture-origin', title: 'Project preview', url: 'https://preview.example.com/project', captured_at_ms: 12345, selection: 'Selected project heading' });
      await expect.poll(() => document.querySelector('[data-floe-prompt-card] textarea')).toBeTruthy();
      await userEvent.click(document.querySelector<HTMLButtonElement>('[data-floe-prompt-card] .flower-composer-context-source')!);
      await expect.poll(() => document.querySelector('[data-flower-context-preview-text]')).toBeTruthy();
      const preview = document.querySelector('[data-flower-context-preview-text]')!.textContent!;
      expect(preview).toContain('Project preview');
      expect(preview).toContain('url: https://preview.example.com/project');
      expect(preview).toContain('selection: Selected project heading');
      for (const excluded of ['private-capture-origin', 'captured_at_ms', '{', '"title"']) expect(preview).not.toContain(excluded);
      document.querySelector<HTMLButtonElement>('.flower-context-preview-window [data-floe-floating-window-control="close"]')!.click();
      await expect.poll(() => document.querySelector('[data-flower-context-preview-text]')).toBeNull();
      await userEvent.fill(document.querySelector<HTMLTextAreaElement>('[data-floe-prompt-card] textarea')!, 'Explain the selected heading');
      await userEvent.click(document.querySelector<HTMLButtonElement>('.floe-prompt-card-submit')!);
      await vi.waitFor(() => expect(flowerLaunchTurnMock).toHaveBeenCalledOnce());
      expect((flowerLaunchTurnMock.mock.calls[0]![0].context_action as { context: { content: string }[] }).context[0].content).toBe(preview);
    } finally { window.redevenDesktopShell = original; }
  });

  it('opens the global command with a frozen context and preserves the draft on repeated invocation', async () => {
    testRealFlowerLauncher = true;
    await mountShell();
    expect(document.querySelector('button[aria-label="Ask Redi"]')).toBeNull();
    const command = registeredCommands.find(item => item.id === 'redeven.askFlower')!;
    expect(command).toBeTruthy(); command.execute();
    await vi.waitFor(() => expect(document.querySelector('[data-floe-prompt-card] textarea')).toBeTruthy());
    const editor = document.querySelector<HTMLTextAreaElement>('[data-floe-prompt-card] textarea')!;
    await userEvent.fill(editor, 'Inspect this page'); command.execute();
    expect(document.activeElement).toBe(editor); expect(editor.value).toBe('Inspect this page');
    await userEvent.click(document.querySelector<HTMLButtonElement>('.floe-prompt-card-submit')!);
    await vi.waitFor(() => expect(flowerLaunchTurnMock).toHaveBeenCalledOnce());
    const sent = flowerLaunchTurnMock.mock.calls[0]![0];
    expect(sent.thread_id).toBeUndefined();
    expect(sent.context_action).toBeUndefined(); // This fixture has no active reading source.
  });

  it('right-clicks every navigation entry over Containers and previews exactly what is submitted', async () => {
    seedBuiltinPins();
    testRealFlowerLauncher = true; testRealFlowerPreview = true;
    await page.viewport(1440, 900);
    const fixture = await mountShell();
    const rail = fixture.host.querySelector('[data-floe-shell-slot="activity-bar"]')!;
    const button = (identity: string) => rail.querySelector(`[data-floe-rail-icon="${identity}"]`)!.closest('button')!;
    await userEvent.click(button('containers'));
    let lastPreview = '';
    for (const identity of ['flower', 'files', 'terminal', 'monitor', 'code', 'globe', 'applications', 'containers', 'connections', 'launchpad', 'settings']) {
      const target = button(identity);
      const label = target.getAttribute('aria-label')!;
      await userEvent.click(target, { button: 'right' });
      await page.getByRole('menuitem', { name: 'Ask Redi', exact: true }).click();
      const editor = document.querySelector<HTMLTextAreaElement>('[data-floe-prompt-card] textarea')!;
      if (identity === 'flower') await userEvent.fill(editor, 'Keep my question');
      expect(editor.value).toBe('Keep my question');
      const chip = document.querySelector<HTMLButtonElement>('[data-floe-prompt-card] .flower-composer-context-source')!;
      expect(chip.textContent).toContain(label);
      await userEvent.click(chip);
      await expect.poll(() => document.querySelector('[data-flower-context-preview-text]')?.textContent).toContain('kind: navigation');
      lastPreview = document.querySelector('[data-flower-context-preview-text]')!.textContent!;
      expect(lastPreview).toContain(label);
      for (const excluded of ['selected_resource', 'selected_paths', 'filter:', 'view:', 'screen_text:', 'source_instance_id', ...(identity === 'containers' ? [] : ['containers'])]) expect(lastPreview).not.toContain(excluded);
      document.querySelector<HTMLButtonElement>('.flower-context-preview-window [data-floe-floating-window-control="close"]')!.click();
      await expect.poll(() => document.querySelector('[data-flower-context-preview-text]')).toBeNull();
    }
    await page.screenshot({ path: '__screenshots__/ask-navigation-context.png' });
    await userEvent.click(document.querySelector<HTMLButtonElement>('.floe-prompt-card-submit')!);
    await vi.waitFor(() => expect(flowerLaunchTurnMock).toHaveBeenCalledOnce());
    const sent = flowerLaunchTurnMock.mock.calls[0]![0];
    expect(sent.thread_id).toBeUndefined();
    expect((sent.context_action as { context: { content: string }[] }).context).toHaveLength(1);
    expect((sent.context_action as { context: { content: string }[] }).context[0].content).toBe(lastPreview);
  });

  it('keeps prepared Ask Redi settings when retrying unknown admission after personal preferences change', async () => {
    testRealFlowerLauncher = true;
    flowerLaunchTurnMock.mockRejectedValueOnce(Object.assign(new Error('response lost'), { admission_kind: 'unknown' }));
    await mountShell();
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="activity-open-flower-launcher"]')!);
    await vi.waitFor(() => expect(document.querySelector('.flower-turn-launcher-window textarea')).toBeTruthy());
    await userEvent.fill(document.querySelector<HTMLTextAreaElement>('.flower-turn-launcher-window textarea')!, 'inspect with frozen preferences');
    const send = () => document.querySelector<HTMLButtonElement>(':is(.floe-prompt-card-submit, [data-testid="flower-turn-launcher-inline-send"])')!;
    await userEvent.click(send());
    await vi.waitFor(() => expect(document.querySelector('.flower-turn-launcher-unknown')).toBeTruthy());
    const first = flowerLaunchTurnMock.mock.calls[0]?.[0];
    flowerLauncherPreferenceRevision = 2;
    await userEvent.click(send());
    await vi.waitFor(() => expect(flowerLaunchTurnMock).toHaveBeenCalledTimes(2));
    expect(flowerLaunchTurnMock.mock.calls[1]?.[0]).toEqual(first);
    expect(first).toMatchObject({ model_id: 'provider/model-a', reasoning_selection: { level: 'default', budget_tokens: 4096 } });
    expect(flowerLauncherSettingsMock).toHaveBeenCalledTimes(2);
  });

  it('submits the chosen model and files through Env App and retains both on unknown admission', async () => {
    testRealFlowerLauncher = true;
    flowerLaunchTurnMock.mockRejectedValueOnce(Object.assign(new Error('response lost'), { admission_kind: 'unknown' }));
    await mountShell();
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="activity-open-flower-launcher"]')!);
    await vi.waitFor(() => expect(document.querySelector('.floe-prompt-card-selection')?.textContent).toContain('model-a'));
    const card = document.querySelector<HTMLElement>('[data-floe-prompt-card]')!;
    await userEvent.click(card.querySelector<HTMLButtonElement>('[role=combobox]')!);
    const choice = () => Array.from(document.querySelectorAll<HTMLElement>('[role=option]')).find(element => element.textContent === 'model-b');
    await vi.waitFor(() => expect(choice()).toBeTruthy()); await userEvent.click(choice()!);
    const input = card.querySelector<HTMLInputElement>('input[type=file]')!;
    const transfer = new DataTransfer(); transfer.items.add(new File(['attached notes'], 'notes.txt', { type: 'text/plain' }));
    input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    await userEvent.fill(card.querySelector<HTMLTextAreaElement>('textarea')!, '');
    await userEvent.click(card.querySelector<HTMLButtonElement>('.floe-prompt-card-submit')!);
    await vi.waitFor(() => expect(document.querySelector('.flower-turn-launcher-unknown')).toBeTruthy());
    const first = flowerLaunchTurnMock.mock.calls[0][0];
    expect(first).toMatchObject({ prompt: '', model_id: 'provider/model-b', attachment_ids: ['uploaded-notes'] });
    expect(launcherUploadMock.mock.calls[0][0].model_id).toBe('provider/model-b');
    flowerLauncherPreferenceRevision = 2;
    await userEvent.click(card.querySelector<HTMLButtonElement>('.floe-prompt-card-submit')!);
    await vi.waitFor(() => expect(flowerLaunchTurnMock).toHaveBeenCalledTimes(2));
    expect(flowerLaunchTurnMock.mock.calls[1][0]).toEqual(first); expect(launcherUploadMock).toHaveBeenCalledOnce();
  });

  it.each([390, 639, 767])('opens mobile Ask Redi handoff in the full page at %i pixels', async (width) => {
    await page.viewport(width, 844);
    const fixture = await mountProductionMobileShell();
    expect(document.querySelector('[data-floe-shell-slot="mobile-accessory"]')).toBeNull();
    expect(document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-visibility') ?? 'hidden').toBe('hidden');
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="activity-open-flower-launcher"]')!);
    await vi.waitFor(() => expect(document.querySelector('[data-testid="flower-turn-launcher-send"]')).toBeTruthy());
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="flower-turn-launcher-send"]')!);
    await vi.waitFor(() => expect(fixture.product.dataset.presentation).toBe('full_page'));
    expect(document.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('thread-launched');
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);
    expect(document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-visibility') ?? 'hidden').toBe('hidden');
    await vi.waitFor(() => expect(page.getByRole('tab', { name: 'Redi', exact: true }).element().getAttribute('aria-selected')).toBe('true'));
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });

  it('toggles the mobile conversation drawer with the Redi tab without remounting the product', async () => {
    await page.viewport(393, 844);
    const fixture = await mountProductionMobileShell();
    const tab = page.getByRole('tab', { name: 'Redi', exact: true });
    await userEvent.click(tab);
    await vi.waitFor(() => expect(document.querySelector('[data-testid="env-ai-page"]')?.getAttribute('data-mobile-threads-open')).toBe('true'));
    expect(tab.element().getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(tab);
    await vi.waitFor(() => expect(document.querySelector('[data-testid="env-ai-page"]')?.getAttribute('data-mobile-threads-open')).toBe('false'));
    expect(tab.element().getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);
  });

  it('toggles terminal navigation from its mobile tab and clears it when leaving', async () => {
    await page.viewport(393, 844);
    await mountProductionMobileShell();
    const tab = page.getByRole('tab', { name: 'Terminal', exact: true });
    await userEvent.click(tab);
    expect(tab.element().getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(tab);
    expect(tab.element().getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(tab);
    expect(tab.element().getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(page.getByRole('tab', { name: 'Redi', exact: true }));
    expect(tab.element().getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the mobile companion hidden through viewport changes', async () => {
    await page.viewport(390, 844);
    const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const viewport = Object.assign(new EventTarget(), { width: 390, height: 700, offsetTop: 44, offsetLeft: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    try {
      await mountProductionMobileShell();
      for (const height of [320, 700, 400, 700]) {
        viewport.height = height;
        viewport.dispatchEvent(new Event('resize'));
        await flushAsync();
        expect(document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-visibility') ?? 'hidden').toBe('hidden');
        expect(document.querySelector('[data-floe-shell-slot="mobile-accessory"]')).toBeNull();
      }
    } finally {
      if (original) Object.defineProperty(window, 'visualViewport', original);
      else Reflect.deleteProperty(window, 'visualViewport');
    }
  });

  it('retains the same Redi full-page editor across the 767/768 breakpoint', async () => {
    await page.viewport(767, 800);
    const fixture = await mountProductionMobileShell();
    await userEvent.click(page.getByRole('tab', { name: 'Redi', exact: true }));
    await vi.waitFor(() => expect(fixture.product.dataset.presentation).toBe('full_page'));
    await userEvent.fill(fixture.input, 'Retained across rotation');
    const surface = document.querySelector('[data-testid="env-ai-page"]');
    for (const width of [1024, 767]) {
      await page.viewport(width, 800);
      await flushAsync();
      expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(surface);
      expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);
      expect(fixture.input.value).toBe('Retained across rotation');
      expect(fixture.product.dataset.presentation).toBe('full_page');
      expect(document.querySelectorAll('#redeven-activity-flower-product')).toHaveLength(1);
      expect(document.querySelector('[data-activity-flower-mobile-companion]')).toBeNull();
    }
  });

  it.each([['tessiven', 'Tessiven service canvas', false], ['tessiven', 'Tessiven service canvas', true], ['automation', 'Automations', false], ['automation', 'Automations', true]] as const)('keeps the island on %s (%s) from expanded=%s without redirecting unavailable page asks to the global draft', async (activity, label, expanded) => {
    seedBuiltinPins();
    const fixture = await mountShell();
    const surface = document.querySelector<HTMLElement>('[data-testid="env-ai-page"]')!;
    setInputValue(fixture.input, 'Retained global draft');
    if (expanded) {
      await resumeIslandEditor(fixture);
      await vi.waitFor(() => expect(fixture.companion.dataset.companionPhase).toBe('expanded'));
    }
    await userEvent.click(page.getByRole('button', { name: label, exact: true }));
    await vi.waitFor(() => expect(document.querySelector('[data-testid="activity-body-content"]')?.getAttribute('data-active-id')).toBe(activity));
    await expect.element(page.elementLocator(fixture.companion.querySelector('.flower-island-trigger')!)).toBeVisible();
    expect(fixture.companion.inert).toBe(false);
    registeredCommands.find(command => command.id === 'redeven.askFlower')!.execute();
    await flushAsync();
    expect(document.querySelector('[data-testid="flower-turn-launcher"]')).toBeNull();
    expect(surface.dataset.engaged).toBe('false');
    expect(surface.dataset.transcriptVisible).toBe('false');
    expect(fixture.input.getClientRects()).toHaveLength(0);
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.input);
    expect(fixture.input.value).toBe('Retained global draft');
    page.getByRole('button', { name: 'File Browser', exact: true }).element().focus();
    await userEvent.keyboard('{Enter}');
    await vi.waitFor(() => expect(fixture.product.hidden).toBe(false));
    expect(fixture.companion.getAttribute('aria-hidden')).toBeNull();
    expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(surface);
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.input);
    expect(fixture.input.value).toBe('Retained global draft');
    expect(envAIPageMountSequence).toBe(1);
  });

  it('keeps the desktop header island in the titlebar across terminal and Workbench placement', async () => {
    testTerminalFooter = true;
    testRealFlowerPreview = true;
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    await userEvent.click(page.getByRole('button', { name: 'Terminal', exact: true }));
    const anchor = fixture.host.querySelector<HTMLElement>('[data-flower-header-anchor]')!;
    const header = anchor.closest('header')!;
    expect(header.textContent).not.toMatch(/flower|redeven/i);
    expect(header.querySelector('kbd')).toBeNull();
    expect(fixture.host.querySelector('[data-terminal-flower-anchor]')).toBeNull();
    const height = header.getBoundingClientRect().height;
    const bodyTop = elementRect(fixture.body).top;
    await vi.waitFor(() => expect(elementRect(fixture.companion).height).toBeCloseTo(24, 0));
    expect(elementRect(fixture.companion).top).toBeCloseTo(elementRect(anchor).top, 0);
    expect(elementRect(fixture.companion).bottom).toBeLessThanOrEqual(header.getBoundingClientRect().bottom);
    setIslandFixtureRows([{ ...islandFixtureRows()[0], status: 'waiting_user', unread: true }]);
    await vi.waitFor(() => expect(fixture.host.querySelector('[data-island-page="notice"]')).not.toBeNull());
    expect(fixture.product.querySelector('[data-engaged="false"]')).not.toBeNull();
    await userEvent.click(fixture.host.querySelector<HTMLButtonElement>('.flower-island-row')!);
    await userEvent.fill(fixture.input, 'Same terminal draft');
    await vi.waitFor(() => expect(fixture.product.dataset.presentation).toBe('expanded'));
    expect(header.getBoundingClientRect().height).toBe(height);
    expect(elementRect(fixture.body).top).toBe(bodyTop);
    await userEvent.click(fixture.host.querySelector<HTMLButtonElement>('.flower-island-spine .flower-island-tool')!);
    await vi.waitFor(() => expect(fixture.companion.dataset.companionPhase).toBe('collapsed'));
    await userEvent.click(page.getByRole('button', { name: 'Monitoring', exact: true }));
    await vi.waitFor(() => expect(elementRect(fixture.companion).top).toBeCloseTo(elementRect(anchor).top, 0));
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);
    expect(fixture.input.value).toBe('Same terminal draft');
    await userEvent.click(page.getByRole('button', { name: 'Terminal', exact: true }));
    await userEvent.click(page.getByTestId('activity-switch-workbench'));
    await vi.waitFor(() => expect(fixture.host.querySelector('[data-testid="display-mode-page-shell"]')).not.toBeNull());
    await vi.waitFor(() => expect(fixture.companion.getAttribute('aria-hidden')).toBeNull());
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);
    expect(envAIPageMountSequence).toBe(1);
  });

  it.each([
    { width: 639, height: 800 },
    { width: 640, height: 800 },
    { width: 767, height: 800 },
    { width: 768, height: 800 },
    { width: 390, height: 844 },
  ])('keeps the header entry centered at $width x $height', async ({ width, height }) => {
    await page.viewport(width, height);
    const fixture = await mountShell();
    const quickEntry = document.querySelector('[data-flower-header-anchor]');
    if (!(quickEntry instanceof HTMLElement)) throw new Error('Redi floating anchor did not render.');

    const bodyBefore = {
      clientHeight: fixture.body.clientHeight,
      scrollHeight: fixture.body.scrollHeight,
    };
    const viewportRect = elementRect(fixture.viewport);
    const quickRect = elementRect(quickEntry);
    const header = quickEntry.closest('header')!;
    expect(Math.abs(
      (quickRect.left + quickRect.width / 2) - (viewportRect.left + viewportRect.width / 2),
    )).toBeLessThan(1);
    expect(quickRect.left).toBeGreaterThanOrEqual(elementRect(header.firstElementChild!.firstElementChild!).right);
    expect(quickRect.right).toBeLessThanOrEqual(elementRect(header.firstElementChild!.lastElementChild!).left);
    expect(quickRect.height).toBe(24);
    expect(quickRect.bottom).toBeLessThanOrEqual(elementRect(fixture.body).top);
    expect(quickRect.left).toBeGreaterThanOrEqual(viewportRect.left + 12);
    expect(quickRect.right).toBeLessThanOrEqual(viewportRect.right - 12);
    expect(elementRect(fixture.body).bottom).toBeCloseTo(viewportRect.bottom, 0);
    expect(getComputedStyle(quickEntry).pointerEvents).toBe('none');
    expect(fixture.body.contains(quickEntry)).toBe(false);
    expect(document.elementFromPoint(viewportRect.left + 12, viewportRect.bottom - 12)
      ?.closest('[data-activity-flower-overlay-host]')).toBeNull();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);

    await resumeIslandEditor(fixture);
    await flushAsync();
    await vi.waitFor(() => expect(fixture.panel.dataset.companionPhase).toBe('expanded'));

    const panelRect = elementRect(fixture.panel);
    expect(fixture.product.dataset.presentation).toBe('expanded');
    expect(getComputedStyle(fixture.panel).position).toBe('fixed');
    expect(panelRect.width).toBeGreaterThan(0);
    expect(panelRect.width).toBeLessThan(width);
    expect(panelRect.height).toBeGreaterThan(0);
    expect(panelRect.height).toBeLessThanOrEqual(544);
    expect(panelRect.left).toBeGreaterThanOrEqual(12);
    expect(panelRect.right).toBeLessThanOrEqual(width - 12);
    expect(panelRect.width).toBeCloseTo(Math.min(544, width - 24), 0);
    expect(panelRect.width).toBeLessThanOrEqual(544);
    expect(fixture.body.clientHeight).toBe(bodyBefore.clientHeight);
    expect(fixture.body.scrollHeight).toBe(bodyBefore.scrollHeight);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);
  });

  it('shows current work while a previously completed conversation runs again in the open preview', async () => {
    await page.viewport(1280, 800);
    const baseline = Array.from({ length: 16 }, (_, index) => ({ id: `ribbon-${index}`, title: `Review ${index}`, status: 'running' as const, unread: index < 7, queued: false }));
    setIslandFixtureRows(baseline);
    const fixture = await mountShell();
    const trigger = fixture.companion.querySelector<HTMLButtonElement>('.flower-island-trigger')!;
    expect(trigger.innerText).toMatch(/16\s*In progress/i);
    expect(trigger.innerText).not.toMatch(/Unread/i);
    expect(trigger.getAttribute('aria-label')).not.toMatch(/Unread/i);
    setIslandFixtureRows([{ ...baseline[0], status: 'success' }, ...baseline.slice(1)]);
    expect(fixture.panel.querySelector('[data-island-page="notice"] [data-tone="success"]')).not.toBeNull();
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const list = fixture.panel.querySelector<HTMLElement>('.flower-island-list')!;
    const visibleRows = () => [...list.querySelectorAll<HTMLElement>('[data-island-thread]')].map(node => [node.dataset.islandThread, node.querySelector<HTMLElement>('[data-tone]')?.dataset.tone]);
    setIslandFixtureRows(baseline);
    expect(visibleRows()).toEqual(baseline.map(row => [row.id, 'running']));
    expect(trigger.innerText).toMatch(/16\s*In progress/i);
    setIslandFixtureRows(baseline.map((row, index) => index === 0 ? { ...row, status: 'waiting_approval' } : index === 9 ? { ...row, status: 'waiting_user' } : row));
    expect(visibleRows()).toEqual([['ribbon-0', 'waiting_approval'], ['ribbon-9', 'waiting_user'], ...baseline.filter((_, i) => i !== 0 && i !== 9).map(row => [row.id, 'running'])]);
    expect(list.querySelector('.flower-island-unread')).toBeNull();
    setIslandFixtureRows(baseline.map(row => ({ ...row, status: 'success' })));
    expect(trigger.innerText).toContain('Unread results · 7');
    expect(visibleRows()).toEqual(baseline.filter(row => row.unread).map(row => [row.id, 'success']));
    expect(list.querySelectorAll('.flower-island-unread')).toHaveLength(7);
    setIslandFixtureRows(baseline.map(row => ({ ...row, status: 'success', unread: false })));
    expect(visibleRows()).toEqual([]);
    expect(trigger.innerText).toMatch(/View all conversations/i);
    trigger.click();
    expect(fixture.panel.querySelector('[data-island-page="list"]')).not.toBeNull();
  });

  it('fits four preview rows, hints at the fifth and keeps overflow local to the preview', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: `run-${i}`, title: `Run ${i}`, status: 'running' as const, unread: false, queued: false }));
    setIslandFixtureRows(rows.slice(0, 1));
    const fixture = await mountShell();
    const trigger = fixture.companion.querySelector<HTMLButtonElement>('.flower-island-trigger')!;
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const list = fixture.panel.querySelector<HTMLElement>('.flower-island-list')!;
    const row = (index: number) => list.querySelector<HTMLButtonElement>(`[data-island-thread="run-${index}"]`)!;
    for (const count of [1, 2, 3, 4, 5]) {
      setIslandFixtureRows(rows.slice(0, count));
      expect(trigger.textContent).toMatch(new RegExp(`${count}\\s*In progress`, 'i'));
      await vi.waitFor(() => {
        expect(elementRect(row(0)).top).toBeCloseTo(elementRect(list).top, 0);
        const remaining = elementRect(list).bottom - elementRect(row(count - 1)).top;
        if (count <= 4) {
          expect(remaining).toBeGreaterThanOrEqual(row(count - 1).offsetHeight);
          expect(list.scrollHeight).toBe(list.clientHeight);
        } else {
          expect(remaining).toBeGreaterThan(0);
          expect(remaining).toBeLessThan(row(count - 1).offsetHeight);
        }
      });
    }
    row(3).focus();
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(row(4));
    await vi.waitFor(() => expect(elementRect(row(4)).bottom).toBeLessThanOrEqual(elementRect(list).bottom));
    setIslandFixtureRows(rows);
    expect(document.activeElement).toBe(row(4));
    row(11).focus();
    expect(list.scrollTop).toBeGreaterThan(0);
    fixture.panel.querySelector<HTMLButtonElement>('.flower-island-actions .flower-island-link')!.click();
    const full = fixture.panel.querySelector<HTMLElement>('[data-island-page="list"] .flower-island-list')!;
    expect(full.scrollTop).toBe(0);
    expect(full.querySelectorAll('[data-island-thread]')).toHaveLength(12);
    expect(full.scrollHeight).toBeGreaterThan(full.clientHeight);
  });

  it('retracts a completion notice as soon as the thread starts its next run', async () => {
    const fixture = await mountShell();
    const thread = islandFixtureRows()[0];
    setIslandFixtureRows([{ ...thread, status: 'success' }]);
    expect(fixture.panel.querySelector('[data-island-page="notice"] [data-tone="success"]')).not.toBeNull();
    setIslandFixtureRows([{ ...thread, status: 'running' }]);
    expect(fixture.panel.querySelector('[data-island-page="compact"] [data-count="running"]')).not.toBeNull();
  });

  it('grows the compact desktop island downwards from the same top edge', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    const collapsed = elementRect(fixture.panel);
    expect(collapsed.height).toBe(24);
    expect(collapsed.width).toBeCloseTo(elementRect(fixture.host.querySelector<HTMLElement>('[data-flower-header-anchor]')!).width, 0);
    const samples: Array<{ width: number; height: number; top: number }> = [];
    const skin = fixture.panel.querySelector<HTMLElement>('.flower-island-shell')!;
    fixture.companion.querySelector<HTMLButtonElement>('.flower-island-trigger')!.click();
    fixture.companion.querySelector<HTMLButtonElement>('[data-island-resume]')!.click();
    for (let frame = 0; frame < 30; frame += 1) {
      await settleFrames(1);
      const rect = elementRect(skin);
      samples.push({ width: rect.width, height: rect.height, top: rect.top });
    }
    expect(samples.some((rect) => rect.width > collapsed.width + 2 && rect.width < 542)).toBe(true);
    expect(samples.every((rect) => Math.abs(rect.top - collapsed.top) < 0.1)).toBe(true);
    await vi.waitFor(() => expect(fixture.panel.dataset.companionPhase).toBe('expanded'));
    expect(elementRect(fixture.panel).width).toBeCloseTo(544, 0);
    expect(fixture.panel.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);
    expect(fixture.textarea.closest('[hidden],[inert]')).toBeNull();
  });

  it.each(['activity', 'workbench'] as const)('keeps the original %s Redi page mounted when opening an island thread', async mode => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    setIslandFixtureRows([{ id: 'island-thread', title: 'An island conversation', status: 'success', queued: false, unread: false }]);
    const entry = mode === 'activity' ? '[data-floe-shell-slot="activity-bar"] button[aria-label="Redi"]' : '[data-testid="activity-switch-workbench"]';
    await userEvent.click(document.querySelector<HTMLButtonElement>(entry)!);
    const host = await vi.waitFor(() => {
      const element = document.querySelector<HTMLElement>(mode === 'activity' ? '[data-activity-flower-full-page-host]' : '[data-testid="workbench-flower-host"]');
      expect(element?.contains(fixture.input)).toBe(true);
      return element!;
    });
    await userEvent.fill(fixture.input, 'Original Redi draft');
    fixture.companion.querySelector<HTMLButtonElement>('.flower-island-trigger')!.focus();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.click(fixture.companion.querySelector<HTMLButtonElement>('.flower-island-link')!);
    await userEvent.click(fixture.companion.querySelector<HTMLButtonElement>('[data-island-thread="island-thread"]')!);
    expect(host.contains(fixture.input)).toBe(true);
    expect(fixture.input.value).toBe('Original Redi draft');
    expect(host.querySelector('[data-flower-page-backdrop]')).toBeNull();
    await vi.waitFor(() => expect(fixture.companion.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('island-thread'));
    expect(fixture.product.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('');
    await userEvent.click(fixture.companion.querySelector<HTMLButtonElement>('[data-island-collapse]')!);
    expect(host.contains(fixture.input)).toBe(true);
    expect(fixture.input.value).toBe('Original Redi draft');
    expect(host.querySelector('[data-flower-page-backdrop]')).toBeNull();
  });

  it('previews the latest rail choice and retains the inactive Redi page until chat opens', async () => {
    testRealPluginPages = true;
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    const button = (key: string) => document.querySelector<HTMLButtonElement>(`nav [data-floe-bar-key="${key}"]`)!;
    const flower = button('ai');
    const terminal = button('terminal');
    flower.click();
    expect(flower.getAttribute('aria-pressed')).toBe('true');
    await vi.waitFor(() => expect(fixture.product.dataset.presentation).toBe('full_page'));
    const pageHost = fixture.product.closest<HTMLElement>('[data-floe-keep-alive-view="ai"]')!;
    const surface = fixture.product.querySelector<HTMLElement>('[data-testid="env-ai-page"]')!;
    await userEvent.fill(fixture.input, 'Retained draft');
    fixture.input.setSelectionRange(2, 6);

    terminal.click();
    expect(terminal.getAttribute('aria-pressed')).toBe('true');
    expect(pageHost.inert).toBe(false);
    flower.click();
    await settleFrames(3);
    expect(flower.getAttribute('aria-pressed')).toBe('true');
    expect(pageHost.inert).toBe(false);

    await userEvent.click(terminal);
    await vi.waitFor(() => expect(pageHost.inert).toBe(true));
    expect(pageHost.getAttribute('aria-hidden')).toBe('true');
    expect(pageHost.contains(fixture.input)).toBe(true);
    expect(pageHost.contains(document.activeElement)).toBe(false);
    expect(pageHost.getBoundingClientRect().height).toBe(0);
    expect(getComputedStyle(pageHost).contentVisibility).toBe('hidden');
    expect(fixture.product.hidden).toBe(false);
    expect(surface.dataset.presentation).toBe('full');
    expect(surface.dataset.engaged).toBe('false');
    expect(surface.dataset.transcriptVisible).toBe('false');

    await userEvent.click(flower);
    await vi.waitFor(() => expect(surface.dataset.engaged).toBe('true'));
    expect(pageHost.contains(fixture.input)).toBe(true);
    expect(fixture.input.value).toBe('Retained draft');
    expect([fixture.input.selectionStart, fixture.input.selectionEnd]).toEqual([2, 6]);
    expect(document.activeElement).toBe(flower);

    await userEvent.click(terminal);
    await vi.waitFor(() => expect(pageHost.inert).toBe(true));
    fixture.companion.querySelector<HTMLButtonElement>('.flower-island-trigger')!.focus();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.click(fixture.companion.querySelector<HTMLButtonElement>('[data-island-resume]')!);
    await vi.waitFor(() => expect(fixture.companion.contains(surface)).toBe(true));
    await userEvent.click(fixture.input);
    expect(surface.dataset.presentation).toBe('companion');
    expect(surface.dataset.transcriptVisible).toBe('true');
    expect(fixture.input.value).toBe('Retained draft');
    expect(envAIPageMountSequence).toBe(1);
  });

  it('keeps one EnvAIPage DOM node through collapsed, expanded, and Activity Bar full-page placement', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    const flowerSurface = document.querySelector('[data-testid="env-ai-page"]');
    if (!(flowerSurface instanceof HTMLElement)) throw new Error('Activity EnvAIPage did not mount.');
    const mountID = flowerSurface.dataset.mountId;

    expect(fixture.product.getAttribute('data-floe-dialog-surface-host')).toBe('true');
    expect(fixture.product.dataset.presentation).toBe('collapsed');
    expect(fixture.product.getAttribute('aria-hidden')).toBeNull();
    expect(fixture.companion.dataset.companionPhase).toBe('collapsed');
    expect(flowerSurface.dataset.presentation).toBe('companion');
    expect(flowerSurface.dataset.engaged).toBe('false');
    expect(document.querySelectorAll('[data-testid="env-ai-page"]')).toHaveLength(1);

    await resumeIslandEditor(fixture);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');
    expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
    expect(flowerSurface.dataset.mountId).toBe(mountID);
    expect(flowerSurface.dataset.engaged).toBe('true');

    const close = document.querySelector('.flower-island-spine button[aria-label="Collapse Redi"]');
    if (!(close instanceof HTMLButtonElement)) throw new Error('Redi companion close control did not render.');
    await userEvent.click(close);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('collapsed');
    expect(document.activeElement).not.toBe(fixture.textarea);
    await settleFrames(2);
    expect(fixture.product.dataset.presentation).toBe('collapsed');
    expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);

    const activityBarFlower = document.querySelector('[data-floe-shell-slot="activity-bar"] button[aria-label="Redi"]');
    if (!(activityBarFlower instanceof HTMLButtonElement)) throw new Error('Activity Bar Redi entry did not render.');
    await userEvent.click(activityBarFlower);
    await flushAsync();

    const fullPageHost = document.querySelector('[data-activity-flower-full-page-host]');
    if (!(fullPageHost instanceof HTMLElement)) throw new Error('Redi full-page host did not render.');
    const panelRect = elementRect(fixture.product);
    const hostRect = elementRect(fullPageHost);
    expect(activityBarFlower.getAttribute('aria-pressed')).toBe('true');
    expect(fixture.product.dataset.presentation).toBe('full_page');
    expect(fixture.companion.getAttribute('aria-hidden')).toBeNull();
    expect(fixture.companion.hasAttribute('inert')).toBe(false);
    expect(fixture.product.getAttribute('aria-hidden')).toBeNull();
    expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
    expect(flowerSurface.dataset.mountId).toBe(mountID);
    expect(flowerSurface.dataset.presentation).toBe('full');
    expect(fullPageHost.contains(fixture.product)).toBe(true);
    expect(panelRect.left).toBeCloseTo(hostRect.left, 0);
    expect(panelRect.top).toBeCloseTo(hostRect.top, 0);
    expect(panelRect.width).toBeCloseTo(hostRect.width, 0);
    expect(panelRect.height).toBeCloseTo(hostRect.height, 0);
    expect(envAIPageMountSequence).toBe(1);

    const activityBarTerminal = document.querySelector('[data-floe-shell-slot="activity-bar"] button[aria-label="Terminal"]');
    if (!(activityBarTerminal instanceof HTMLButtonElement)) throw new Error('Activity Bar terminal entry did not render.');
    await userEvent.click(activityBarTerminal);
    await flushAsync();

    expect(fullPageHost.isConnected).toBe(false);
    expect(fullPageHost.contains(fixture.product)).toBe(false);
    expect(fixture.product.isConnected).toBe(true);
    expect(fixture.product.dataset.presentation).toBe('collapsed');
    expect(fixture.product.getAttribute('aria-hidden')).toBeNull();
    expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);

    await userEvent.click(activityBarFlower);
    await flushAsync();

    const replacementFullPageHost = document.querySelector('[data-activity-flower-full-page-host]');
    if (!(replacementFullPageHost instanceof HTMLElement)) throw new Error('Replacement Redi full-page host did not render.');
    expect(replacementFullPageHost).not.toBe(fullPageHost);
    expect(replacementFullPageHost.contains(fixture.product)).toBe(true);
    expect(fixture.product.getAttribute('aria-hidden')).toBeNull();
    expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
    expect(envAIPageMountSequence).toBe(1);
  });

  it.each(['activity', 'workbench'] as const)('retains %s Redi presentation and focus through global Settings', async mode => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    if (mode === 'workbench') await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="activity-switch-workbench"]')!);
    else await resumeIslandEditor(fixture);
    await vi.waitFor(() => expect(fixture.product.dataset.presentation).toBe(mode === 'activity' ? 'expanded' : 'workbench'));
    await userEvent.fill(fixture.input, 'Retain draft, selection and presentation');
    fixture.input.setSelectionRange(2, 8);
    if (mode === 'activity') await vi.waitFor(() => expect(fixture.companion.dataset.companionPhase).toBe('expanded'));
    registeredCommands.find(command => command.id === 'redeven.env.openRuntimeSettings')!.execute();
    await vi.waitFor(() => expect(document.querySelector('[data-testid="settings-overlay"]')).not.toBeNull(), { timeout: 5000 });
    expect(fixture.input.closest('[inert][aria-hidden="true"]')).not.toBeNull();
    expect(fixture.input.getClientRects().length).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await vi.waitFor(() => expect(document.activeElement).toBe(fixture.input));
    expect(fixture.input.closest('[inert], [aria-hidden="true"]')).toBeNull();
    expect(fixture.product.dataset.presentation).toBe(mode === 'activity' ? 'expanded' : 'workbench');
    expect(fixture.input.value).toBe('Retain draft, selection and presentation');
    expect([fixture.input.selectionStart, fixture.input.selectionEnd]).toEqual([2, 8]);
  });

  it('uses the global product modal boundary for ordinary Activity page dialogs', async () => {
    await page.viewport(1280, 800);
    await mountShell();
    const trigger = document.querySelector('[data-testid="activity-page-dialog-trigger"]');
    const activityUnderlay = document.querySelector('[data-testid="outside-flower"]');
    if (!(trigger instanceof HTMLButtonElement) || !(activityUnderlay instanceof HTMLButtonElement)) {
      throw new Error('Activity page Dialog harness did not mount.');
    }

    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await flushAsync();
    const overlayRoot = document.querySelector('[data-floe-dialog-overlay-root][data-floe-dialog-mode]');
    if (!(overlayRoot instanceof HTMLElement)) throw new Error('Activity page Dialog did not open.');
    expect(overlayRoot.dataset.floeDialogMode).toBe('global');
    expect(overlayRoot.style.zIndex).toBe('4000');

    const underlayRect = activityUnderlay.getBoundingClientRect();
    const hitTarget = document.elementFromPoint(
      underlayRect.left + underlayRect.width / 2,
      underlayRect.top + underlayRect.height / 2,
    );
    if (!(hitTarget instanceof HTMLElement)) throw new Error('Activity page Dialog backdrop is not hittable.');
    expect(hitTarget.closest('[data-floe-dialog-backdrop]')).not.toBeNull();
    const hitTargetRect = hitTarget.getBoundingClientRect();
    await userEvent.click(hitTarget, {
      position: {
        x: underlayRect.left + underlayRect.width / 2 - hitTargetRect.left,
        y: underlayRect.top + underlayRect.height / 2 - hitTargetRect.top,
      },
    });
    expect(activityDialogUnderlayActionMock).not.toHaveBeenCalled();

    await expect.poll(() => document.querySelector('[data-floe-dialog-overlay-root][data-floe-dialog-mode]')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(trigger);
  });

  it.each(['missing', 'stale'])('keeps the draft open when the installed application is %s', async state => {
    await page.viewport(1280, 800);
    pluginCreationNavigationFixture = { open: async () => { throw new Error('Workspace not mounted'); } };
    publishProtocolConnected();
    const target = { appID: 'dev.example.focus', appInstanceID: 'installed-1', surfaceID: 'focus.view', expectedManagementRevision: 1 };
    pluginCreationInventory = { items: state === 'missing' ? [] : [{
      inventoryKey: 'instance:installed-1', appID: target.appID, appInstanceID: target.appInstanceID,
      displayName: 'Focus', description: '', lifecycleState: 'enabled', trustBadge: 'unknown',
      defaultLaunchTarget: target, launchTargets: [{ ...target, expectedManagementRevision: 2 }],
    }] };
    await mountShell();
    expect(protocolSnapshot.state).toBe('connected');
    pluginCreationSessionReady?.();
    await flushAsync();
    const initial = window.location.href;
    try {
      const url = new URL(initial); url.searchParams.set('app_draft', 'draft-1');
      window.history.pushState(window.history.state, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
      // The first workspace navigation loads the real module before the mock
      // wrapper can render; use the same bound as the retained-shell test.
      await expect.poll(() => document.querySelector('[data-plugin-creation-navigation-fixture]'), { timeout: 15000 }).not.toBeNull();
      if (state === 'missing') {
        await pluginCreationNavigationFixture.open('installed-1');
        await expect.poll(() => document.querySelector('[data-installed-plugin-review="unavailable"]')).not.toBeNull();
      } else {
        await expect(pluginCreationNavigationFixture.open('installed-1')).rejects.toThrow('The app could not be opened.');
      }
      expect(new URL(window.location.href).searchParams.get('app_draft')).toBe('draft-1');
      expect(document.querySelector('[data-plugin-creation-navigation-fixture]')).not.toBeNull();
    } finally {
      window.history.replaceState(window.history.state, '', initial);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  });

  it.each(['activity', 'workbench', 'mobile'] as const)('opens installed plugins above their creation page without navigation in %s', async mode => {
    await page.viewport(mode === 'mobile' ? 390 : 1280, 800);
    pluginCreationNavigationFixture = { open: async () => { throw new Error('Workspace not mounted'); } };
    publishProtocolConnected();
    const target = { appID: 'dev.example.focus', appInstanceID: 'installed-1', surfaceID: 'focus.view', expectedManagementRevision: 1 };
    pluginCreationInventory = { items: [{
      inventoryKey: 'instance:installed-1', appID: target.appID, appInstanceID: target.appInstanceID,
      displayName: 'Focus', description: '', lifecycleState: 'enabled', trustBadge: 'unknown',
      defaultLaunchTarget: target, launchTargets: [target],
    }] };
    if (mode === 'mobile') await mountProductionMobileShell();
    else await mountShell();
    if (mode === 'workbench') await page.getByRole('button', { name: 'Switch Workbench', exact: true }).click();
    pluginCreationSessionReady?.();
    await flushAsync();
    const initial = window.location.href;
    try {
      const url = new URL(initial); url.searchParams.set('app_draft', 'draft-1');
      window.history.pushState(window.history.state, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
      await expect.poll(() => document.querySelector('[data-plugin-creation-navigation-fixture]'), { timeout: 15000 }).not.toBeNull();
      const workspace = document.querySelector('[data-plugin-creation-navigation-fixture]');
      await pluginCreationNavigationFixture.open('installed-1');
      expect(window.location.href).toBe(url.href);
      expect(document.querySelector('[data-plugin-creation-navigation-fixture]')).toBe(workspace);
      await expect.element(page.getByRole('dialog', { name: /dev.example.focus/ })).toBeVisible();
      const windowSurface = document.querySelector<HTMLElement>('[data-redeven-app-activity-window]')!;
      expect(windowSurface.closest('[hidden], [inert]')).toBeNull();
      expect(Boolean(document.querySelector<HTMLElement>('[data-redeven-app-creation-page]')!.closest('[inert]'))).toBe(mode === 'mobile');
      await pluginCreationNavigationFixture.open('installed-1');
      expect(document.querySelectorAll('[data-redeven-app-activity-window]')).toHaveLength(1);
      expect(document.querySelector('[data-redeven-app-activity-window]')).toBe(windowSurface);
      await page.elementLocator(windowSurface).getByRole('button', { name: 'Close', exact: true }).click();
      await expect.poll(() => document.querySelector('[data-redeven-app-activity-window]')).toBeNull();
      expect(window.location.href).toBe(url.href);
      expect(document.querySelector('[data-plugin-creation-navigation-fixture]')).toBe(workspace);
      expect(Boolean(document.querySelector<HTMLElement>('[data-redeven-app-creation-page]')!.closest('[inert]'))).toBe(false);
    } finally {
      window.history.replaceState(window.history.state, '', initial);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  });

  it.each(['saved', 'failed'])('waits for workspace navigation before browser history changes the visible draft: %s', async outcome => {
    await page.viewport(1280, 800);
    let finish: (() => void) | undefined;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const navigate = vi.fn(async (commit: () => unknown) => {
      await pending;
      if (outcome === 'failed') return false;
      await commit();
      return true;
    });
    pluginCreationNavigationFixture = { open: async () => {}, navigate };
    await mountShell();
    pluginCreationSessionReady?.();
    await flushAsync();
    const initial = window.location.href;
    try {
      const url = new URL(initial); url.searchParams.set('app_draft', 'draft-1');
      window.history.pushState(window.history.state, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
      await expect.poll(() => document.querySelector('[data-plugin-creation-navigation-fixture]')).not.toBeNull();
      window.history.back();
      await expect.poll(() => navigate.mock.calls.length).toBe(1);
      expect(document.querySelector('[data-redeven-app-creation-page]')).not.toBeNull();
      finish?.();
      await expect.poll(() => Boolean(document.querySelector('[data-redeven-app-creation-page]'))).toBe(outcome === 'failed');
      expect(new URL(window.location.href).searchParams.get('app_draft')).toBe(outcome === 'failed' ? 'draft-1' : null);
      if (outcome === 'saved') {
        window.history.forward();
        await expect.poll(() => document.querySelector('[data-redeven-app-creation-page]')).not.toBeNull();
        expect(new URL(window.location.href).searchParams.get('app_draft')).toBe('draft-1');
      }
    } finally {
      finish?.();
      window.history.replaceState(window.history.state, '', initial);
    }
  });

  it('waits for authenticated plugin readiness before mounting a linked draft', async () => {
    const initial = window.location.href;
    pluginCreationNavigationFixture = { open: async () => {} };
    try {
      await mountShell();
      const url = new URL(initial); url.searchParams.set('app_draft', 'draft-1');
      window.history.pushState(window.history.state, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
      await flushAsync();
      expect(document.querySelector('[data-redeven-app-creation-page]')).not.toBeNull();
      expect(document.querySelector('[data-plugin-creation-navigation-fixture]')).toBeNull();
      pluginCreationSessionReady?.();
      await expect.poll(() => document.querySelector('[data-plugin-creation-navigation-fixture]')).not.toBeNull();
    } finally {
      window.history.replaceState(window.history.state, '', initial);
    }
  });

  it.each([{ width: 1280, theme: 'light' }, { width: 1280, theme: 'dark' }, { width: 390, theme: 'light' }])(
    'renders App Center as a full content page with reachable shell chrome at $width px in $theme', async ({ width, theme }) => {
      testRealFlowerLauncher = true; testRealFlowerPreview = true; testRealPluginCenter = true;
      await page.viewport(width, 800);
      document.documentElement.classList.remove('light', 'dark');
      document.documentElement.classList.add(theme);
      pluginCreationInventory = { items: [] };
      const fixture = width < 720 ? await mountProductionMobileShell() : await mountShell();
      pluginCreationSessionReady?.();
      await flushAsync();
      const flower = document.querySelector('#redeven-activity-flower-product');
      fixture.input.value = 'Retain my ordinary draft';
      const enter = async () => {
        await openPluginPanel(document.querySelector('[aria-controls="redeven-app-switcher"]')!);
        await page.getByRole('button', { name: 'App Center', exact: true }).click();
        await expect.poll(() => document.querySelector('[data-app-center-search]')).not.toBeNull();
        await expect.element(page.elementLocator(document.querySelector('[data-app-center-search]')!)).toBeVisible();
      };
      await enter();
      const center = document.querySelector<HTMLElement>('[data-redeven-app-center-page]')!;
      const content = document.querySelector<HTMLElement>('[data-app-creation-content-host="activity"]')!;
      await expect.poll(() => Math.abs(center.getBoundingClientRect().top - document.querySelector('[data-app-page-navigation]')!.getBoundingClientRect().bottom)).toBeLessThan(1);
      for (const side of ['left', 'right', 'bottom', 'width'] as const) {
        expect(Math.abs(center.getBoundingClientRect()[side] - content.getBoundingClientRect()[side])).toBeLessThan(1);
      }
      expect(center.closest('[role="dialog"]')).toBeNull();
      expect(document.querySelector('.redeven-app-center-drawer')).toBeNull();
      const chrome = document.querySelector(width < 720 ? '[data-floe-shell-slot="mobile-tab-bar"]' : '[data-floe-shell-slot="activity-bar"]')!;
      await expect.element(page.elementLocator(chrome)).toBeVisible();
      expect(chrome.closest('[inert]')).toBeNull();
      expect(document.querySelector('#redeven-activity-flower-product')).toBe(flower);
      expect(fixture.input.value).toBe('Retain my ordinary draft');
      const search = center.querySelector<HTMLInputElement>('[data-app-center-search]')!;
      await page.elementLocator(search).fill('keep this search');
      await page.screenshot({ path: `__screenshots__/plugin-center-page-${width}-${theme}.png` });
      await page.getByRole('button', { name: 'Back to Activity', exact: true }).click();
      await expect.poll(() => center.dataset.pageVisible).toBe('false');
      expect(fixture.input.value).toBe('Retain my ordinary draft');
      await enter();
      expect(document.querySelector('[data-redeven-app-center-page]')).toBe(center);
      expect(search.value).toBe('keep this search');
      if (width >= 720) {
        await page.getByRole('button', { name: 'File Browser', exact: true }).first().click();
        await expect.poll(() => center.dataset.pageVisible).toBe('false');
        await enter();
        const mode = page.getByRole('tab', { name: 'Workbench', exact: true });
        await mode.click();
        const workbench = () => document.querySelector<HTMLElement>('[data-app-creation-content-host="workbench"]')!;
        await expect.poll(() => Math.abs(center.getBoundingClientRect().top - document.querySelector('[data-app-page-navigation]')!.getBoundingClientRect().bottom)).toBeLessThan(1);
        expect(document.querySelector('[data-redeven-app-center-page]')).toBe(center);
        expect(search.value).toBe('keep this search');
        await page.screenshot({ path: `__screenshots__/plugin-center-page-workbench-${theme}.png` });
        await page.getByRole('button', { name: 'Back to Workbench', exact: true }).click();
        await expect.poll(() => center.dataset.pageVisible).toBe('false');
        await expect.poll(() => document.activeElement).toBe(workbench());
      }
    },
  );

  it.each(['activity', 'workbench', 'mobile'] as const)('keeps App Center and its document stable through real card/detail opens in %s', async mode => {
    testRealFlowerLauncher = true; testRealFlowerPreview = true; testRealPluginCenter = true;
    pluginDocumentFixture = true;
    await page.viewport(mode === 'mobile' ? 390 : 1280, 800);
    pluginCreationInventory = { items: Array.from({ length: 16 }, (_, index) => {
      const target = { appID: `dev.example.focus${index}`, appInstanceID: `installed-${index}`, surfaceID: 'focus.view', expectedManagementRevision: 1 };
      return { inventoryKey: `instance:installed-${index}`, appID: target.appID, appInstanceID: target.appInstanceID,
        displayName: `Focus ${String(index).padStart(2, '0')}`, description: 'A retained plugin document', lifecycleState: 'enabled', trustBadge: 'unknown',
        managementRevision: 1, publisher: 'Example', category: 'productivity', iconFallback: 'generic', searchKeywords: [], sourceKind: 'community', pinned: false,
        defaultLaunchTarget: target, launchTargets: [target] };
    }) };
    if (mode === 'mobile') await mountProductionMobileShell(); else await mountShell();
    pluginCreationSessionReady?.();
    await flushAsync();
    await openPluginPanel(document.querySelector('[aria-controls="redeven-app-switcher"]')!);
    await page.getByRole('button', { name: 'App Center', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-app-center-search]')).not.toBeNull();
    const center = document.querySelector<HTMLElement>('[data-redeven-app-center-page]')!;
    const search = center.querySelector<HTMLInputElement>('[data-app-center-search]')!;
    await page.elementLocator(search).fill('Focus');
    if (mode === 'workbench') await page.getByRole('tab', { name: 'Workbench', exact: true }).click();
    const list = center.querySelector<HTMLElement>('[data-app-center-list]')!;
    for (const entry of ['card', 'detail']) {
      const card = center.querySelector<HTMLElement>('[data-app-directory-card="instance:installed-9"]')!;
      if (entry === 'detail') await page.elementLocator(card.querySelector('[data-app-center-item]')!).click();
      const trigger = entry === 'card' ? card.querySelector<HTMLButtonElement>('[data-app-center-card-primary]')!
        : center.querySelector<HTMLButtonElement>('[data-app-center-details="instance:installed-9"] [data-app-action="open"]')!;
      await page.elementLocator(trigger).click();
      const scrollTop = list.scrollTop;
      await expect.element(page.getByRole('dialog', { name: /dev.example.focus9/ })).toBeVisible();
      const windowSurface = document.querySelector<HTMLElement>('[data-redeven-app-activity-window]')!;
      const frame = windowSurface.querySelector<HTMLIFrameElement>('iframe')!;
      await expect.poll(() => frame.contentDocument?.querySelector('input')?.value).toBe('Retained plugin draft');
      const pluginDocument = frame.contentDocument;
      expect(center.dataset.pageVisible).toBe('true');
      expect(Boolean(center.closest('[inert]'))).toBe(mode === 'mobile');
      expect(search.value).toBe('Focus');
      if (mode !== 'mobile') {
        const currentMode = document.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim();
        for (const nextMode of currentMode === 'Activity' ? ['Workbench', 'Activity'] : ['Activity', 'Workbench']) {
          await page.getByRole('tab', { name: nextMode, exact: true }).click();
          await expect.element(page.elementLocator(windowSurface)).toBeVisible();
          expect(frame.contentDocument).toBe(pluginDocument);
          expect(document.querySelector('[data-redeven-app-center-page]')).toBe(center);
          expect(center.dataset.pageVisible).toBe('true');
        }
      }
      await page.screenshot({ path: `__screenshots__/plugin-center-open-${mode}-${entry}.png` });
      await page.elementLocator(windowSurface).getByRole('button', { name: 'Close', exact: true }).click();
      await expect.poll(() => document.querySelector('[data-redeven-app-activity-window]')).toBeNull();
      expect(center.dataset.pageVisible).toBe('true');
      expect(center.inert).toBe(false);
      expect(search.value).toBe('Focus');
      expect(list.scrollTop).toBe(scrollTop);
      await expect.poll(() => document.activeElement).toBe(trigger);
      if (entry === 'detail') expect(center.querySelector('[data-app-center-details]')?.getAttribute('data-app-center-details')).toBe('instance:installed-9');
    }
    await userEvent.keyboard('{Escape}');
    expect(center.dataset.pageVisible).toBe('true');
    await page.elementLocator(document.querySelector('[data-app-workspace-return]')!).click();
    expect(center.dataset.pageVisible).toBe('false');
  });

  it.each([1280, 390])('opens creation, history, marketplace and source review directly from the plugin panel at %i px', async width => {
    testRealFlowerLauncher = true; testRealFlowerPreview = true; testRealPluginCenter = true;
    pluginCreationNavigationFixture = { open: async () => {} };
    pluginCreationInventory = { items: [] };
    await page.viewport(width, 800);
    const fixture = width < 720 ? await mountProductionMobileShell() : await mountShell();
    pluginCreationSessionReady?.();
    await flushAsync();
    fixture.input.value = 'Keep this conversation draft';
    const initial = window.location.href;
    const launcher = () => page.elementLocator(document.querySelector(width < 720 ? '.mobile-plugin-content-host' : '#redeven-app-switcher')!);
    const openPanel = async () => {
      await openPluginPanel(document.querySelector('[aria-controls="redeven-app-switcher"]')!);
      await expect.element(launcher().getByRole('button', { name: 'Add app', exact: true })).toBeVisible();
    };
    const choose = async (name: string) => {
      await openPanel();
      await launcher().getByRole('button', { name: 'Add app', exact: true }).click();
      await page.getByRole('menuitem', { name, exact: true }).click();
    };
    try {
      await choose('Create an app');
      await expect.poll(() => new URL(window.location.href).searchParams.get('app_draft')).toBe('new');
      await expect.element(page.getByRole('button', { name: 'Fixture creation history', exact: true })).toBeVisible();
      await openPanel();
      await launcher().getByRole('button', { name: 'Creation history', exact: true }).click();
      await expect.poll(() => new URL(window.location.href).searchParams.get('app_draft')).toBe('library');
      await expect.poll(() => document.querySelector('[data-app-draft-library]')).not.toBeNull();
      await choose('Install from marketplace');
      await expect.element(page.getByRole('tab', { name: /Discover/ })).toHaveAttribute('aria-selected', 'true');
      expect(new URL(window.location.href).searchParams.get('app_draft')).toBeNull();
      const search = document.querySelector<HTMLInputElement>('[data-app-center-search]')!;
      await page.elementLocator(search).fill('clear this market filter');
      await choose('Install from marketplace');
      await expect.element(page.elementLocator(search)).toHaveValue('');
      for (let attempt = 0; attempt < 2; attempt++) {
        await choose('Install from source');
        await expect.poll(() => document.querySelector('[data-external-plugin-dialog]')).not.toBeNull();
        await expect.poll(() => Boolean(document.activeElement?.closest('[data-floe-dialog-panel]'))).toBe(true);
        expect(document.querySelector('[data-context-menu-kind="plugin-add"]')).toBeNull();
        await userEvent.keyboard('{Escape}');
        await expect.poll(() => document.querySelector('[data-external-plugin-dialog]')).toBeNull();
      }
      expect(fixture.input.value).toBe('Keep this conversation draft');
    } finally {
      window.history.replaceState(window.history.state, '', initial);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  });

  it('retains shell and editor identity while plugin creation owns the foreground', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    pluginCreationSessionReady?.();
    await flushAsync();
    const flower = document.querySelector('[data-testid="env-ai-page"]')!;
    const preview = document.querySelector('[data-testid="file-preview-host"]');
    const activity = document.querySelector('[data-testid="activity-body-content"]');
    fixture.input.value = 'Keep this ordinary conversation draft';
    const initial = window.location.href;
    const url = new URL(initial); url.searchParams.set('app_draft', 'new');
    window.history.pushState(window.history.state, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await expect.poll(() => document.querySelector('[data-app-creation-workspace]'), { timeout: 15000 }).not.toBeNull();
    const shell = document.querySelector<HTMLElement>('[data-app-creation-retained-shell]')!;
    expect(shell.hidden).toBe(false);
    expect(shell.inert).toBe(false);
    await expect.element(page.elementLocator(document.querySelector('[data-floe-shell-slot=activity-bar]')!)).toBeVisible();
    const creation = document.querySelector<HTMLElement>('[data-redeven-app-creation-page]')!;
    await expect.poll(() => Math.abs(creation.getBoundingClientRect().top - document.querySelector('[data-app-page-navigation]')!.getBoundingClientRect().bottom)).toBeLessThan(1);
    expect(creation.getBoundingClientRect().left).toBeGreaterThan(0);
    await page.screenshot({ path: '__screenshots__/plugin-creation-retained-shell.png' });
    expect(document.querySelector('[data-redeven-app-creation-page] .display-mode-page-shell, [data-redeven-app-creation-page] [data-testid="display-mode-page-shell"]')).toBeNull();
    expect(flower.isConnected).toBe(true);
    expect(document.querySelector('[data-testid="file-preview-host"]')).toBe(preview);
    expect(document.querySelector('[data-testid="activity-body-content"]')).toBe(activity);
    window.history.replaceState(window.history.state, '', initial);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await expect.poll(() => document.querySelector<HTMLElement>('[data-app-creation-retained-shell]')?.hidden).toBe(false);
    expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(flower);
    expect(fixture.input.value).toBe('Keep this ordinary conversation draft');
    expect(document.querySelector('[data-testid="file-preview-host"]')).toBe(preview);
  });

  it.each([
    { mode: 'activity', draft: 'library' }, { mode: 'activity', draft: 'draft-1' }, { mode: 'activity', draft: 'new' },
    { mode: 'workbench', draft: 'library' }, { mode: 'workbench', draft: 'draft-1' }, { mode: 'workbench', draft: 'new' },
    { mode: 'mobile', draft: 'library' }, { mode: 'mobile', draft: 'draft-1' }, { mode: 'mobile', draft: 'new' },
  ] as const)('retains the $draft page through Settings entry, category changes and dismissal in $mode', async ({ mode, draft }) => {
    testRealFlowerLauncher = true; testRealFlowerPreview = true; testRealPluginCenter = true;
    const navigate = vi.fn(async (commit: () => unknown) => { await commit(); return true; });
    pluginCreationNavigationFixture = { open: async () => {}, navigate };
    pluginHistoryFixture = Array.from({ length: 48 }, (_, i) => ({ id: `draft-${i}`, title: `Draft ${i}`, lifecycle: 'active', revision: 1, created_at: 1, updated_at: 1000 + i }));
    await page.viewport(mode === 'mobile' ? 390 : 1280, 800);
    if (mode === 'mobile') await mountProductionMobileShell(); else await mountShell();
    pluginCreationSessionReady?.();
    await flushAsync();
    if (mode === 'workbench') await page.getByRole('tab', { name: 'Workbench', exact: true }).click();
    const url = new URL(window.location.href); url.searchParams.set('app_draft', draft);
    window.history.pushState(window.history.state, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await expect.poll(() => document.querySelector(draft === 'library' ? '[data-app-history-entry]' : '[data-plugin-creation-navigation-fixture]'), { timeout: 15000 }).not.toBeNull();
    const retainedPage = document.querySelector<HTMLElement>('[data-redeven-app-creation-page]')!;
    const field = retainedPage.querySelector<HTMLInputElement | HTMLTextAreaElement>(draft === 'library' ? 'input[type="search"]' : 'textarea')!;
    await page.elementLocator(field).fill(draft === 'library' ? 'Draft 1' : 'Keep my unsent plugin request');
    const frame = retainedPage.querySelector('iframe');
    if (frame) await expect.poll(() => frame.contentDocument?.body.textContent).toBe('Creation preview');
    const previewDocument = frame?.contentDocument;
    const scroll = retainedPage.querySelector<HTMLElement>('.plugin-history-scroll');
    if (scroll) {
      await expect.poll(() => scroll.scrollHeight - scroll.clientHeight).toBeGreaterThan(120);
      scroll.scrollTop = 120;
    }
    const scrollTop = scroll?.scrollTop;
    const assertRetained = () => {
      expect(new URL(window.location.href).searchParams.get('app_draft')).toBe(draft);
      expect(document.querySelector('[data-redeven-app-creation-page]')).toBe(retainedPage);
      expect(retainedPage.querySelector(draft === 'library' ? 'input[type="search"]' : 'textarea')).toBe(field);
      expect(field.value).toBe(draft === 'library' ? 'Draft 1' : 'Keep my unsent plugin request');
      if (frame) expect(frame.contentDocument).toBe(previewDocument);
      expect(scroll?.scrollTop).toBe(scrollTop);
      expect(navigate).not.toHaveBeenCalled();
    };
    const openSettings = async () => {
      if (mode === 'activity') await page.elementLocator(document.querySelector('[data-floe-rail-icon="settings"]')!.closest('button')!).click();
      else if (mode === 'mobile') {
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await expect.poll(() => document.querySelector('[data-mobile-tool="appearance"]')).not.toBeNull();
        await page.elementLocator(document.querySelector('[data-mobile-tool="appearance"]')!).click();
      } else registeredCommands.find(command => command.id === 'redeven.env.openRuntimeSettings')!.execute();
      await expect.element(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
      assertRetained();
      expect(retainedPage.closest('[inert]')).not.toBeNull();
    };
    await openSettings();
    await page.getByRole('button', { name: 'Terminal settings', exact: true }).click();
    expect(new URL(window.location.href).searchParams.get('settings')).toBe('terminal');
    assertRetained();
    await page.getByRole('button', { name: 'Appearance settings', exact: true }).click();
    assertRetained();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.querySelector('[data-testid="settings-overlay"]')).toBeNull();
    assertRetained();
    expect(retainedPage.closest('[inert]')).toBeNull();
    await openSettings();
    window.history.back();
    await expect.poll(() => document.querySelector('[data-testid="settings-overlay"]')).toBeNull();
    assertRetained();
    window.history.forward();
    await expect.element(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
    assertRetained();
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-testid="settings-overlay"]')).toBeNull();
    assertRetained();
  });

  it('keeps creation in place for shell overlays, settings commands and independent environment windows', async () => {
    testDesktopBridge = true; testRealFlowerLauncher = true; testRealFlowerPreview = true; testRealPluginCenter = true;
    const navigate = vi.fn(async () => false);
    pluginCreationNavigationFixture = { open: async () => {}, navigate };
    await mountShell(); pluginCreationSessionReady?.(); await flushAsync();
    const url = new URL(window.location.href); url.searchParams.set('app_draft', 'new');
    window.history.pushState(window.history.state, '', url); window.dispatchEvent(new PopStateEvent('popstate'));
    await expect.poll(() => document.querySelector('[data-plugin-creation-navigation-fixture]')).not.toBeNull();
    const workspace = document.querySelector('[data-plugin-creation-navigation-fixture]');
    const rail = document.querySelector('[data-floe-shell-slot=activity-bar]')!;
    for (const action of ['switch', 'launchpad']) {
      await page.elementLocator(rail.querySelector(`[data-floe-rail-icon="${action}"]`)!.closest('button')!).click();
      expect(document.querySelector('[data-plugin-creation-navigation-fixture]')).toBe(workspace);
      expect(new URL(window.location.href).searchParams.get('app_draft')).toBe('new');
      expect(navigate).not.toHaveBeenCalled();
      if (action === 'launchpad') await userEvent.keyboard('{Escape}');
    }
    expect((await import('./services/desktopShellBridge')).openConnectionCenter).toHaveBeenCalledOnce();
    for (const id of ['redeven.env.openRuntimeSettings', 'redeven.env.changeLanguage', 'redeven.env.toggleTheme']) {
      registeredCommands.find(command => command.id === id)!.execute();
      await expect.element(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
      expect(document.querySelector('[data-plugin-creation-navigation-fixture]')).toBe(workspace);
      expect(new URL(window.location.href).searchParams.get('app_draft')).toBe('new');
      expect(navigate).not.toHaveBeenCalled();
      await page.getByRole('button', { name: 'Close settings', exact: true }).click();
      await expect.poll(() => document.querySelector('[data-testid="settings-overlay"]')).toBeNull();
    }
  });

  it('returns from creation details to history before leaving for the plugin center', async () => {
    testRealFlowerLauncher = true; testRealFlowerPreview = true;
    pluginCreationNavigationFixture = { open: async () => {} };
    await mountShell();
    pluginCreationSessionReady?.();
    await flushAsync();
    const initial = window.location.href;
    try {
      const url = new URL(initial); url.searchParams.set('app_draft', 'draft-1');
      window.history.pushState(window.history.state, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
      await expect.element(page.getByRole('button', { name: 'Fixture creation history', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Fixture creation history', exact: true }).click();
      await expect.poll(() => new URL(window.location.href).searchParams.get('app_draft')).toBe('library');
      await expect.poll(() => document.querySelector('[data-app-draft-library]')).not.toBeNull();
      expect(document.querySelector<HTMLElement>('[data-app-creation-retained-shell]')!.hidden).toBe(false);
      await page.screenshot({ path: '__screenshots__/plugin-history-retained-shell.png' });
      await page.getByRole('button', { name: 'Back to App Center', exact: true }).click();
      expect(new URL(window.location.href).searchParams.get('app_draft')).toBeNull();
    } finally {
      window.history.replaceState(window.history.state, '', initial);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  });

  it('keeps one creation frame below the real shell header across mode changes and viewport resizing', async () => {
    testRealFlowerLauncher = true;
    pluginCreationNavigationFixture = { open: async () => {} };
    await mountShell();
    pluginCreationSessionReady?.();
    await flushAsync();
    await openPluginPanel(document.querySelector<HTMLButtonElement>('[data-floe-shell-slot=activity-bar] button[aria-controls="redeven-app-switcher"]')!);
    await page.getByRole('button', { name: 'App Center', exact: true }).click();
    const url = new URL(window.location.href); url.searchParams.set('app_draft', 'draft-1');
    window.history.pushState(window.history.state, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await expect.element(page.getByRole('button', { name: 'Fixture creation history', exact: true })).toBeVisible();
    const creation = document.querySelector<HTMLElement>('[data-redeven-app-creation-page]')!;
    const frame = creation.querySelector('iframe')!;
    await expect.poll(() => frame.contentDocument?.body.textContent).toBe('Creation preview');
    const previewDocument = frame.contentDocument;
    for (const [mode, width] of [['Workbench', 1280], ['Activity', 1024], ['Workbench', 1440], ['Activity', 1280]] as const) {
      const tab = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=tab]'))
        .find(element => element.textContent?.trim() === mode && element.getBoundingClientRect().width > 0)!;
      await userEvent.click(tab);
      await page.viewport(width, 800);
      const content = () => document.querySelector<HTMLElement>(`[data-app-creation-content-host=${mode.toLowerCase()}]`)!;
      await expect.poll(() => Math.abs(creation.getBoundingClientRect().top - document.querySelector('[data-app-page-navigation]')!.getBoundingClientRect().bottom)).toBeLessThan(1);
      await expect.poll(() => Math.abs(creation.getBoundingClientRect().width - content().getBoundingClientRect().width)).toBeLessThan(1);
      expect(creation.getBoundingClientRect().height).toBeGreaterThan(600);
      const headers = Array.from(document.querySelectorAll<HTMLElement>('[data-floe-shell-slot=top-bar]'))
        .filter(element => element.getBoundingClientRect().width > 0);
      expect(headers).toHaveLength(1);
      expect(creation.getBoundingClientRect().top).toBeGreaterThanOrEqual(headers[0]!.getBoundingClientRect().bottom);
      if (mode === 'Activity') await expect.element(page.elementLocator(document.querySelector('[data-floe-shell-slot=activity-bar]')!)).toBeVisible();
      expect(new URL(window.location.href).searchParams.get('app_draft')).toBe('draft-1');
      expect(document.querySelector('[data-redeven-app-creation-page]')).toBe(creation);
      expect(creation.querySelector('iframe')).toBe(frame);
      expect(frame.contentDocument).toBe(previewDocument);
    }
  });

  it.each(['saved', 'canceled'].flatMap(outcome => ['desktop-terminal', 'mobile-files', 'mobile-flower', 'mobile-terminal', 'pinned-plugin', 'more-codespaces', 'workbench-return', 'workspace-breadcrumb'].map(destination => ({ outcome, destination }))))('waits for creation persistence before $destination navigation: $outcome', async ({ outcome, destination }) => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const navigate = vi.fn(async (commit: () => unknown) => {
      await pending;
      if (outcome === 'canceled') return false;
      await commit();
      return true;
    });
    pluginCreationNavigationFixture = { open: async () => {}, navigate };
    const mobile = destination.startsWith('mobile');
    testRealFlowerLauncher = true; testRealFlowerPreview = true; testRealPluginCenter = true;
    const target = { appID: 'dev.example.pinned', appInstanceID: 'installed-1', surfaceID: 'pinned.view', expectedManagementRevision: 1 };
    if (destination === 'pinned-plugin') pluginCreationInventory = { items: [{ inventoryKey: 'instance:installed-1',
      appID: target.appID, appInstanceID: target.appInstanceID, displayName: 'Pinned plugin', description: '', lifecycleState: 'enabled',
      publisher: 'Example', category: 'productivity', iconFallback: 'generic', searchKeywords: [], sourceKind: 'community', pinned: false,
      managementRevision: 1, defaultLaunchTarget: target, launchTargets: [target] }] };
    await page.viewport(mobile ? 390 : 1280, 800);
    if (mobile) await mountProductionMobileShell(); else await mountShell();
    pluginCreationSessionReady?.();
    await flushAsync();
    if (destination === 'pinned-plugin') {
      await openPluginPanel(document.querySelector('[aria-controls="redeven-app-switcher"]')!);
      await page.getByRole('button', { name: 'App Center', exact: true }).click();
      await expect.poll(() => document.querySelector('[data-app-quick-pin]')).not.toBeNull();
      await page.elementLocator(document.querySelector('[data-app-quick-pin]')!).click();
      await expect.element(page.getByRole('button', { name: 'Pinned plugin', exact: true })).toBeVisible();
    }
    if ((destination === 'workbench-return' || destination === 'workspace-breadcrumb')) {
      await page.getByRole('tab', { name: 'Workbench', exact: true }).click();
      await expect.poll(() => document.querySelector('[data-app-creation-content-host=workbench]')).not.toBeNull();
    }
    const url = new URL(window.location.href); url.searchParams.set('app_draft', 'draft-1');
    window.history.pushState(window.history.state, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await expect.element(page.getByRole('button', { name: 'Fixture creation history', exact: true })).toBeVisible();
    const label = destination === 'pinned-plugin' ? 'Pinned plugin' : destination === 'mobile-files' ? 'File Browser' : destination === 'mobile-flower' ? 'Redi' : 'Terminal';
    const rail = document.querySelector(mobile ? '[data-floe-shell-slot=mobile-tab-bar]' : '[data-floe-shell-slot=activity-bar]')!;
    if (destination === 'workspace-breadcrumb') {
      await page.getByRole('button', { name: 'Back to Workbench', exact: true }).click();
    } else if (destination === 'workbench-return') {
      await page.getByRole('tab', { name: 'Workbench', exact: true }).click();
    } else if (destination === 'more-codespaces') {
      await userEvent.click(rail.querySelector('[aria-controls=redeven-activity-more]')!);
      await expect.element(page.getByRole('dialog', { name: 'More', exact: true })).toBeVisible();
      expect(navigate).not.toHaveBeenCalled();
      await page.getByRole('button', { name: 'Codespaces', exact: true }).click();
    } else await page.elementLocator(rail).getByRole(mobile ? 'tab' : 'button', { name: label, exact: true }).click();
    await expect.poll(() => navigate.mock.calls.length).toBe(1);
    expect(document.querySelector('[data-redeven-app-creation-page]')).not.toBeNull();
    expect(new URL(window.location.href).searchParams.get('app_draft')).toBe('draft-1');
    if (mobile) expect(rail.querySelector('[aria-expanded="true"]')).toBeNull();
    finish();
    await expect.poll(() => Boolean(document.querySelector('[data-redeven-app-creation-page]'))).toBe(outcome === 'canceled');
    expect(new URL(window.location.href).searchParams.get('app_draft')).toBe(outcome === 'canceled' ? 'draft-1' : null);
    const remembered = [...uiStorageItems.entries()].find(([key]) => key.endsWith('-activity-navigation-plugins'));
    expect(remembered).toBeDefined();
    expect(JSON.parse(remembered![1])).toEqual({ version: 1, active: outcome === 'canceled', destination: { kind: 'creation', draftID: 'draft-1' } });
    if (mobile && outcome === 'canceled') expect(rail.querySelector('[aria-expanded="true"]')).toBeNull();
  });

  it('keeps mobile navigation outside creation history and workspace', async () => {
    testRealPluginCenter = true; testRealFlowerLauncher = true; testRealFlowerPreview = true;
    pluginHistoryFixture = []; pluginCreationInventory = { items: [] };
    await page.viewport(390, 800);
    pluginCreationNavigationFixture = { open: async () => {} };
    const fixture = await mountProductionMobileShell();
    pluginCreationSessionReady?.();
    await flushAsync();
    const url = new URL(window.location.href); url.searchParams.set('app_draft', 'draft-1');
    window.history.pushState(window.history.state, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await expect.element(page.getByRole('button', { name: 'Fixture creation history', exact: true })).toBeVisible();
    for (const history of [false, true]) {
      if (history) {
        await page.elementLocator(document.querySelector('[data-app-page-navigation]')!).getByRole('button', { name: 'More actions', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Creation history', exact: true }).click();
      }
      await expect.element(page.elementLocator(fixture.mobileTabBar)).toBeVisible();
      const creation = document.querySelector<HTMLElement>('[data-redeven-app-creation-page]')!;
      await expect.poll(() => creation.getBoundingClientRect().height).toBeGreaterThan(500);
      expect(creation.getBoundingClientRect().bottom).toBeLessThanOrEqual(fixture.mobileTabBar.getBoundingClientRect().top);
      expect(creation.scrollWidth).toBeLessThanOrEqual(creation.clientWidth);
    }
    await page.elementLocator(document.querySelector('[data-app-page-navigation]')!).getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'App Center', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-redeven-app-creation-page]')).toBeNull();
  });

  it('retains the Workbench page and island editors independently through disclosure', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    const flowerSurface = document.querySelector('[data-testid="env-ai-page"]');
    const switchWorkbench = document.querySelector('[data-testid="activity-switch-workbench"]');
    if (!(flowerSurface instanceof HTMLElement) || !(switchWorkbench instanceof HTMLButtonElement)) {
      throw new Error('Redi or Workbench switch did not mount.');
    }
    const mountID = flowerSurface.dataset.mountId;

    await userEvent.click(switchWorkbench);
    await flushAsync();
    const workbenchHost = document.querySelector('[data-testid="workbench-flower-host"]');
    const switchActivity = document.querySelector('[data-testid="workbench-switch-activity"]');
    if (!(workbenchHost instanceof HTMLElement) || !(switchActivity instanceof HTMLButtonElement)) {
      throw new Error('Workbench Redi host did not mount.');
    }
    expect(workbenchHost.contains(fixture.product)).toBe(true);
    expect(fixture.product.dataset.presentation).toBe('workbench');
    await userEvent.fill(fixture.input, 'Keep the Workbench draft');
    workbenchHost.click();
    await vi.waitFor(() => expect(fixture.companion.getAttribute('aria-hidden')).toBeNull());
    const trigger = fixture.companion.querySelector<HTMLButtonElement>('.flower-island-trigger')!;
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.click(fixture.companion.querySelector<HTMLButtonElement>('[data-island-resume]')!);
    const islandInput = fixture.companion.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(islandInput).not.toBe(fixture.input);
    await userEvent.fill(islandInput, 'Island draft');
    await userEvent.click(fixture.companion.querySelector<HTMLButtonElement>('[data-island-collapse]')!);
    await vi.waitFor(() => expect(workbenchHost.contains(fixture.product)).toBe(true));
    expect(fixture.input.value).toBe('Keep the Workbench draft');
    expect(fixture.product.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
    expect(flowerSurface.dataset.mountId).toBe(mountID);
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.click(fixture.companion.querySelector<HTMLButtonElement>('[data-island-resume]')!);
    expect(fixture.companion.querySelector('textarea')).toBe(islandInput);
    expect(islandInput.value).toBe('Island draft');
    await userEvent.click(fixture.companion.querySelector<HTMLButtonElement>('[data-island-collapse]')!);

    switchActivity.click();
    await flushAsync();
    expect(workbenchHost.contains(fixture.product)).toBe(false);
    expect(fixture.product.isConnected).toBe(true);
    expect(document.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
    expect(document.querySelectorAll('[data-testid="env-ai-page"]')).toHaveLength(1);
  });

  it('maps retained Redi dialogs to the active display-mode boundary', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    await resumeIslandEditor(fixture);
    const trigger = document.querySelector('[data-testid="flower-dialog-trigger"]');
    const activityUnderlay = document.querySelector('[data-testid="outside-flower"]');
    if (!(trigger instanceof HTMLButtonElement) || !(activityUnderlay instanceof HTMLButtonElement)) {
      throw new Error('Redi dialog harness did not mount.');
    }

    await userEvent.click(trigger);
    await flushAsync();

    let overlayRoot = document.querySelector('[data-floe-dialog-overlay-root][data-floe-dialog-mode]');
    if (!(overlayRoot instanceof HTMLElement)) throw new Error('Activity Redi dialog did not open.');
    expect(fixture.product.contains(overlayRoot)).toBe(false);
    expect(overlayRoot.dataset.floeDialogMode).toBe('global');
    expect(overlayRoot.style.zIndex).toBe('4000');

    const activityUnderlayRect = activityUnderlay.getBoundingClientRect();
    const activityHitTarget = document.elementFromPoint(
      activityUnderlayRect.left + activityUnderlayRect.width / 2,
      activityUnderlayRect.top + activityUnderlayRect.height / 2,
    );
    if (!(activityHitTarget instanceof HTMLElement)) throw new Error('Activity Dialog backdrop is not hittable.');
    expect(activityHitTarget.closest('[data-floe-dialog-backdrop]')).not.toBeNull();
    const activityHitTargetRect = activityHitTarget.getBoundingClientRect();
    await userEvent.click(activityHitTarget, {
      position: {
        x: activityUnderlayRect.left + activityUnderlayRect.width / 2 - activityHitTargetRect.left,
        y: activityUnderlayRect.top + activityUnderlayRect.height / 2 - activityHitTargetRect.top,
      },
    });
    expect(activityDialogUnderlayActionMock).not.toHaveBeenCalled();
    await expect.poll(() => document.querySelector('[data-floe-dialog-overlay-root][data-floe-dialog-mode]')).toBeNull();

    const switchWorkbench = document.querySelector('[data-testid="activity-switch-workbench"]');
    if (!(switchWorkbench instanceof HTMLButtonElement)) throw new Error('Workbench switch did not mount.');
    await userEvent.click(switchWorkbench);
    await flushAsync();

    await userEvent.click(trigger);
    await flushAsync();
    overlayRoot = document.querySelector('[data-floe-dialog-overlay-root][data-floe-dialog-mode]');
    if (!(overlayRoot instanceof HTMLElement)) throw new Error('Workbench Redi dialog did not open.');
    expect(fixture.product.contains(overlayRoot)).toBe(true);
    expect(overlayRoot.dataset.floeDialogMode).toBe('surface');
    expect(overlayRoot.style.zIndex).toBe('');

    const workbenchUnderlay = document.querySelector('[data-testid="workbench-dialog-underlay-action"]');
    if (!(workbenchUnderlay instanceof HTMLButtonElement)) {
      throw new Error('Workbench Dialog underlay action did not mount.');
    }
    await userEvent.click(workbenchUnderlay);
    expect(workbenchDialogUnderlayActionMock).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-floe-dialog-overlay-root][data-floe-dialog-mode]')).toBe(overlayRoot);

    const localBackdrop = overlayRoot.querySelector('[data-floe-dialog-backdrop]');
    if (!(localBackdrop instanceof HTMLElement)) throw new Error('Workbench Dialog backdrop did not mount.');
    await userEvent.click(localBackdrop, { position: { x: 8, y: 8 } });
    await expect.poll(() => document.querySelector('[data-floe-dialog-overlay-root][data-floe-dialog-mode]')).toBeNull();

    await userEvent.click(trigger);
    await flushAsync();
    const switchActivity = document.querySelector('[data-testid="workbench-switch-activity"]');
    if (!(switchActivity instanceof HTMLButtonElement)) throw new Error('Activity switch did not mount.');
    await userEvent.click(switchActivity);
    await flushAsync();

    overlayRoot = document.querySelector('[data-floe-dialog-overlay-root][data-floe-dialog-mode]');
    if (!(overlayRoot instanceof HTMLElement)) throw new Error('Retained Redi dialog was lost.');
    expect(fixture.product.contains(overlayRoot)).toBe(false);
    expect(overlayRoot.dataset.floeDialogMode).toBe('global');
    expect(overlayRoot.style.zIndex).toBe('4000');

    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.querySelector('[data-floe-dialog-overlay-root][data-floe-dialog-mode]')).toBeNull();
  });

  it('mounts Redi directly into Workbench before Activity has rendered', async () => {
    desktopViewMode = 'workbench';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => (
      <FloeConfigProvider config={{ layout: { mobileQuery: '(max-width: 0px)' } }}>
        <LayoutProvider>
          <CommandProvider>
            <EnvAppShell />
          </CommandProvider>
        </LayoutProvider>
      </FloeConfigProvider>
    ), host);
    disposers.push(dispose);
    await flushAsync();
    await flushAsync();

    await vi.waitFor(() => {
      const workbenchHost = document.querySelector('[data-testid="workbench-flower-host"]');
      const product = document.querySelector('#redeven-activity-flower-product');
      expect(workbenchHost).toBeInstanceOf(HTMLElement);
      expect(product).toBeInstanceOf(HTMLElement);
      expect(workbenchHost?.contains(product)).toBe(true);
    }, { timeout: 1_000 });

    const product = document.querySelector('#redeven-activity-flower-product');
    expect(product?.getAttribute('data-presentation')).toBe('workbench');
    expect(product?.getAttribute('aria-hidden')).toBeNull();
    expect(product?.hasAttribute('inert')).toBe(false);
    expect(document.querySelectorAll('[data-testid="env-ai-page"]')).toHaveLength(1);
    expect(envAIPageMountSequence).toBe(1);
  });

  it('keeps related window resize handles inside Redi while dismissing for unrelated windows', async () => {
    testRealFlowerLauncher = true;
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    disposers.push(render(() => <>
      <FloatingWindow open onOpenChange={() => undefined} title="Context preview"
        class="flower-turn-launcher-related-surface owned-window-resize-test"
        defaultPosition={{ x: 20, y: 20 }} defaultSize={{ width: 320, height: 240 }}>
        <button type="button">Preview content</button>
      </FloatingWindow>
      <FloatingWindow open onOpenChange={() => undefined} title="Unrelated preview"
        class="unrelated-window-resize-test"
        defaultPosition={{ x: 20, y: 360 }} defaultSize={{ width: 320, height: 240 }}>
        <button type="button">Unrelated content</button>
      </FloatingWindow>
    </>, fixture.host));
    await flushAsync();
    await resumeIslandEditor(fixture);
    await flushAsync();

    const owned = document.querySelector('.owned-window-resize-test')!;
    const unrelated = document.querySelector('.unrelated-window-resize-test')!;
    const resizeHandle = (surface: Element) => surface.closest('[data-floe-geometry-surface="floating-window"]')!
      .querySelector<HTMLElement>('[data-floe-floating-window-resize-handle="se"]')!;
    expect(owned.contains(resizeHandle(owned))).toBe(false);
    await userEvent.click(resizeHandle(owned));
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');

    const unrelatedHandle = resizeHandle(unrelated);
    const unrelatedBounds = unrelatedHandle.getBoundingClientRect();
    expect(document.elementFromPoint(unrelatedBounds.x + unrelatedBounds.width / 2, unrelatedBounds.y + unrelatedBounds.height / 2)).toBe(unrelatedHandle);
    await userEvent.click(unrelatedHandle);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('collapsed');
  });

  it('releases the blank titlebar while Downloads is open and restores dragging on dismissal', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    const header = fixture.host.querySelector<HTMLElement>('[data-floe-shell-slot="top-bar"]')!;
    const downloads = header.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
    for (const x of [880, 1278]) {
      const y = 18;
      const draggable = () => buildDesktopEmbeddedDragRegionSnapshot()?.regions.some(rect => x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height) ?? false;
      expect(draggable()).toBe(true);
      await userEvent.click(downloads);
      await vi.waitFor(() => expect(downloads.getAttribute('aria-expanded')).toBe('true'));
      expect(draggable()).toBe(false);
      await userEvent.click(header, { position: { x, y } });
      expect(downloads.getAttribute('aria-expanded')).toBe('false');
      expect(draggable()).toBe(true);
    }
  });

  it('releases both titlebar margins for dismissal and restores native dragging without losing the draft', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    const header = fixture.host.querySelector<HTMLElement>('[data-floe-shell-slot="top-bar"]')!;
    const dragsAt = (x: number, y: number) => buildDesktopEmbeddedDragRegionSnapshot()?.regions.some(rect => x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height) ?? false;
    const { left, right, top } = header.getBoundingClientRect();
    const navigation = header.querySelector('.workspace-header-navigation')!.getBoundingClientRect();
    for (const x of [Math.ceil(navigation.right) + 4, right - 300]) {
      const y = top + 15;
      expect(dragsAt(x, y)).toBe(true);
      await resumeIslandEditor(fixture);
      await userEvent.fill(fixture.input, 'Keep the titlebar draft');
      await vi.waitFor(() => expect(fixture.companion.dataset.companionPhase).toBe('expanded'));
      expect(dragsAt(x, y)).toBe(false);
      expect(header.contains(document.elementFromPoint(x, y))).toBe(true);
      await userEvent.click(header, { position: { x: x - left, y: y - top } });
      await vi.waitFor(() => expect(fixture.companion.dataset.companionPhase).toBe('collapsed'));
      expect(fixture.input.value).toBe('Keep the titlebar draft');
      expect(envAIPageMountSequence).toBe(1);
      expect(dragsAt(x, y)).toBe(true);
    }
  });

  it('moves focus out before hiding on outside pointer while preserving related layers and in-panel gestures', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    await resumeIslandEditor(fixture);
    await flushAsync();

    const submit = document.querySelector('[data-testid="activity-flower-submit"]');
    const related = document.querySelector('[data-testid="activity-flower-related-surface"]');
    const contextPreview = document.querySelector('[data-testid="activity-flower-context-preview"]');
    const providerDialog = document.querySelector('[data-testid="activity-flower-provider-dialog"]');
    const outside = document.querySelector('[data-testid="outside-flower"]');
    const outsideMenuAction = document.querySelector('[data-testid="outside-menu"] button');
    const outsideDialogAction = document.querySelector('[data-testid="outside-dialog"] button');
    const stoppedOutside = document.querySelector('[data-testid="outside-flower-stop-propagation"]');
    if (!(submit instanceof HTMLButtonElement) || !(related instanceof HTMLButtonElement)
      || !(contextPreview instanceof HTMLButtonElement)
      || !(providerDialog instanceof HTMLButtonElement)
      || !(outside instanceof HTMLButtonElement) || !(outsideMenuAction instanceof HTMLButtonElement)
      || !(outsideDialogAction instanceof HTMLButtonElement) || !(stoppedOutside instanceof HTMLButtonElement)) {
      throw new Error('Redi pointer test controls did not render.');
    }

    await userEvent.click(related);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');

    await userEvent.click(contextPreview);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');

    await userEvent.click(providerDialog);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="activity-flower-settings-action"]')!);
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="activity-flower-settings-backdrop"]')!);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');

    submit.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    expect(activityFlowerSubmitting).toBe(true);
    expect(fixture.product.dataset.presentation).toBe('expanded');
    outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    expect(fixture.product.dataset.presentation).toBe('collapsed');
    submit.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }));
    submit.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('collapsed');

    await resumeIslandEditor(fixture);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');

    await userEvent.click(outsideMenuAction);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('collapsed');

    await resumeIslandEditor(fixture);
    await flushAsync();
    await userEvent.click(outsideDialogAction);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('collapsed');

    await resumeIslandEditor(fixture);
    await flushAsync();
    await userEvent.click(stoppedOutside);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('collapsed');

    await resumeIslandEditor(fixture);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');

    submit.focus();
    expect(fixture.product.contains(document.activeElement)).toBe(true);
    let ariaHiddenWhenFocusLeft: string | null | undefined;
    submit.addEventListener('blur', () => {
      ariaHiddenWhenFocusLeft = fixture.product.getAttribute('aria-hidden');
    }, { once: true });

    await userEvent.click(outside);
    await flushAsync();

    expect(ariaHiddenWhenFocusLeft).not.toBe('true');
    expect(fixture.product.dataset.presentation).toBe('collapsed');
    expect(fixture.product.getAttribute('aria-hidden')).toBeNull();
    expect(fixture.product.contains(document.activeElement)).toBe(false);
    expect(document.querySelector('[data-testid="env-ai-page"]')).not.toBeNull();

    await resumeIslandEditor(fixture);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');
    fixture.input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      composed: true,
      cancelable: true,
    }));
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('collapsed');
  });

  it('keeps IME composition in the same Redi textarea and opens after commit', async () => {
    await page.viewport(390, 844);
    const fixture = await mountShell();
    await resumeIslandEditor(fixture);

    fixture.input.dispatchEvent(new CompositionEvent('compositionstart', {
      bubbles: true,
      composed: true,
      data: '',
    }));
    setInputValue(fixture.input, '花');
    fixture.input.dispatchEvent(new InputEvent('input', {
      bubbles: true,
      composed: true,
      data: '花',
      inputType: 'insertCompositionText',
      isComposing: true,
    }));
    expect(fixture.product.dataset.presentation).toBe('expanded');
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);

    fixture.input.dispatchEvent(new CompositionEvent('compositionend', {
      bubbles: true,
      composed: true,
      data: '花',
    }));
    fixture.input.dispatchEvent(new InputEvent('input', {
      bubbles: true,
      composed: true,
      data: '花',
      inputType: 'insertText',
      isComposing: false,
    }));
    await flushAsync();

    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);
    expect(fixture.input.value).toBe('花');
    expect(fixture.product.dataset.presentation).toBe('expanded');
  });

  it('fits Safari visible bounds and restores navigation without remounting the editor', async () => {
    await page.viewport(390, 844);
    const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation(query => query === '(any-pointer: coarse)' ? { ...matchMedia(query), matches: true } as MediaQueryList : matchMedia(query));
    const viewport = Object.assign(new EventTarget(), { width: 390, height: 844, offsetLeft: 0, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    try {
      const fixture = await mountProductionMobileShell();
      await userEvent.click(page.getByRole('tab', { name: 'Redi', exact: true }));
      await vi.waitFor(() => expect(fixture.product.dataset.presentation).toBe('full_page'));
      fixture.input.focus(); fixture.input.value = 'Retained draft'; fixture.input.setSelectionRange(2, 5);
      // Focus alone and ordinary browser chrome movement are not a soft keyboard.
      await expect.poll(() => fixture.mobileTabBar.hidden).toBe(false);
      Object.assign(viewport, { height: 784 }); viewport.dispatchEvent(new Event('resize'));
      await expect.poll(() => elementRect(document.querySelector('[data-floe-app-viewport]')!).height).toBe(784);
      expect(fixture.mobileTabBar.hidden).toBe(false);
      for (let cycle = 0; cycle < 3; cycle++) {
        Object.assign(viewport, { height: 420, offsetTop: 24 }); viewport.dispatchEvent(new Event('resize'));
        await expect.poll(() => document.querySelector<HTMLElement>('[data-floe-shell-slot="mobile-tab-bar"]')?.hidden).toBe(true);
        await expect.poll(() => elementRect(document.querySelector('[data-floe-app-viewport]')!).bottom).toBeLessThanOrEqual(444);
        expect(document.activeElement).toBe(fixture.input);
        expect(fixture.input.value).toBe('Retained draft');
        expect(fixture.input.selectionStart).toBe(2);
        Object.assign(viewport, { height: 844, offsetTop: 0 }); viewport.dispatchEvent(new Event('resize'));
        await expect.poll(() => document.querySelector<HTMLElement>('[data-floe-shell-slot="mobile-tab-bar"]')?.hidden).toBe(false);
      }
      expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);
      expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(844);
    } finally {
      if (original) Object.defineProperty(window, 'visualViewport', original); else Reflect.deleteProperty(window, 'visualViewport');
      vi.restoreAllMocks();
    }
  });

  it('uses visualViewport keyboard offsets and overlay safe-area variables for the fixed frame', async () => {
    await page.viewport(390, 844);
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const visualViewport = new EventTarget() as EventTarget & {
      width: number;
      height: number;
      offsetLeft: number;
      offsetTop: number;
      scale: number;
    };
    Object.assign(visualViewport, {
      width: 390,
      height: 520,
      offsetLeft: 0,
      offsetTop: 40,
      scale: 1,
    });
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: visualViewport,
    });

    try {
      const fixture = await mountShell();
      const overlayHost = document.querySelector('[data-activity-flower-overlay-host]');
      if (!(overlayHost instanceof HTMLElement)) throw new Error('Redi overlay host did not render.');
      overlayHost.style.setProperty('--floe-bottom-bar-companion-safe-area-top', '11px');
      overlayHost.style.setProperty('--floe-bottom-bar-companion-safe-area-right', '9px');
      overlayHost.style.setProperty('--floe-bottom-bar-companion-safe-area-bottom', '13px');
      overlayHost.style.setProperty('--floe-bottom-bar-companion-safe-area-left', '7px');

      await resumeIslandEditor(fixture);
      visualViewport.dispatchEvent(new Event('resize'));
      await vi.waitFor(() => expect(fixture.panel.dataset.companionPhase).toBe('expanded'));
      await settleFrames(2);

      const panelRect = elementRect(fixture.panel);
      const safeViewportLeft = visualViewport.offsetLeft + 7;
      const safeViewportTop = visualViewport.offsetTop + 11;
      const safeViewportRight = visualViewport.offsetLeft + visualViewport.width - 9;
      const safeViewportBottom = visualViewport.offsetTop + visualViewport.height - 13;
      expect(panelRect.left).toBeGreaterThanOrEqual(safeViewportLeft + 12);
      expect(panelRect.top).toBeGreaterThanOrEqual(safeViewportTop);
      expect(panelRect.right).toBeLessThanOrEqual(safeViewportRight - 12);
      expect(panelRect.bottom).toBeLessThanOrEqual(safeViewportBottom + 2);
      expect(panelRect.width).toBeLessThanOrEqual(350);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window, 'visualViewport', originalDescriptor);
      } else {
        Reflect.deleteProperty(window, 'visualViewport');
      }
    }
  });

  it('keeps the collapsed running status stable instead of streaming response text', async () => {
    await page.viewport(390, 844);
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    activityFlowerPresence = {
      ...runningActivityFlowerPresence(),
      unread_failed_count: 1,
    };
    const fixture = await mountShell(true);

    const status = document.querySelector('.flower-companion-collapsed-summary');
    const summary = document.querySelector('[data-testid="activity-flower-presence-summary"]');
    const summaryText = summary?.querySelector('.flower-companion-collapsed-summary-text');
    if (!(status instanceof HTMLElement) || !(summary instanceof HTMLElement) || !(summaryText instanceof HTMLElement)) {
      throw new Error('Running Redi status did not render.');
    }
    expect(summary.textContent).toContain('Working on');
    expect(summary.dataset.taskTitle).toBe('Refine the Redi companion with a deliberately long live task title');
    expect(summary.dataset.taskStatus).toBe('Working');
    expect(summary.textContent).toContain('Refine the Redi companion with a deliberately long live task title');
    expect(summary.textContent).not.toContain('The newest Redi response remains visible');
    expect(getComputedStyle(summaryText).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(summaryText).textOverflow).toBe('ellipsis');
    expect(getComputedStyle(summaryText).overflow).toBe('hidden');
    expect(summary.querySelector('.flower-companion-collapsed-tail-viewport')).toBeNull();
    expect(summary.querySelector('.flower-companion-collapsed-tail-value')).toBeNull();
    expect(summary.querySelector('.flower-companion-collapsed-status-running')).not.toBeNull();
    expect(summary.querySelector('[class*="flower-companion-collapsed-icon"]')).toBeNull();
    expect(elementRect(status).width).toBeGreaterThan(0);
    expect(getComputedStyle(status).opacity).not.toBe('0');
    const announcement = document.querySelector('[data-testid="activity-flower-presence-announcement"]');
    if (!(announcement instanceof HTMLElement)) throw new Error('Redi presence announcement did not render.');
    expect(announcement.textContent).toContain('Working on');
    expect(announcement.textContent).toContain('Refine the Redi companion with a deliberately long live task title');
    expect(announcement.hasAttribute('aria-live')).toBe(true);
    expect(announcement.hasAttribute('aria-atomic')).toBe(true);

    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce' });
    await settleFrames(2);
    expect(elementRect(status).width).toBeGreaterThan(0);

    await userEvent.click(summary);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');
    expect(document.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('thread-live');
  });

  it.each([
    { priorityStatus: 'attention', countKey: 'attention_count' },
    { priorityStatus: 'canceled', countKey: 'unread_canceled_count' },
    { priorityStatus: 'completed', countKey: 'unread_completed_count' },
  ])('keeps $priorityStatus-only history out of the collapsed Bottom Bar', async ({ priorityStatus, countKey }) => {
    await page.viewport(390, 844);
    activityFlowerPresence = {
      priority_status: priorityStatus,
      priority_count: 1,
      priority_thread_title: 'Historical Redi work',
      attention_count: 0,
      unread_failed_count: 0,
      running_count: 0,
      queued_count: 0,
      unread_canceled_count: 0,
      unread_completed_count: 0,
      [countKey]: 1,
    };
    await mountShell(true);
    await flushAsync();

    expect(document.querySelector('[data-testid="activity-flower-presence-summary"]')).toBeNull();
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).not.toBeNull();
    const idleStatus = document.querySelector('[data-testid="activity-flower-idle-status"]');
    expect(idleStatus?.classList.contains('flower-companion-collapsed-status-idle')).toBe(true);
    expect(idleStatus?.className).not.toContain(priorityStatus);
    const announcement = document.querySelector('[data-testid="activity-flower-presence-announcement"]');
    expect(announcement?.textContent).toBe('Ready to ask Redi');
    expect(announcement?.hasAttribute('role')).toBe(false);
    expect(announcement?.hasAttribute('aria-live')).toBe(false);
    expect(announcement?.hasAttribute('aria-atomic')).toBe(false);
    expect(document.body.textContent).not.toContain('One task needs review');
    expect(document.body.textContent).not.toContain('One task needs your attention');
    expect(document.querySelector('[title*="Needs review"], [aria-label*="Needs review"]')).toBeNull();
  });

  it('keeps an unread failure visible and opens its exact Redi thread', async () => {
    await page.viewport(390, 844);
    activityFlowerPresence = {
      priority_status: 'failed',
      priority_count: 1,
      priority_thread_id: 'thread-failed-target',
      priority_thread_title: 'Validate deployment',
      priority_thread_progress: 'The selected AI provider is rate limiting this request.',
      priority_thread_progress_kind: 'error',
      attention_count: 0,
      unread_failed_count: 1,
      running_count: 0,
      queued_count: 0,
      unread_canceled_count: 0,
      unread_completed_count: 0,
    };
    const fixture = await mountShell(true);
    await flushAsync();

    const failure = document.querySelector('[data-flower-companion-status="failed"]');
    const announcement = document.querySelector('[data-testid="activity-flower-presence-announcement"]');
    if (!(failure instanceof HTMLButtonElement) || !(announcement instanceof HTMLElement)) {
      throw new Error('Unread Redi failure did not render.');
    }
    expect(failure.textContent).toContain('rate limiting');
    expect(failure.dataset.taskDetail).toBe('The selected AI provider is rate limiting this request.');
    expect(failure.classList.contains('flower-companion-collapsed-summary-failed')).toBe(true);
    expect(getComputedStyle(failure).animationName).toContain('flower-companion-failure-arrive');
    expect(announcement.getAttribute('role')).toBe('status');
    expect(announcement.getAttribute('aria-live')).toBe('polite');

    await userEvent.click(failure);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');
    expect(document.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('thread-failed-target');
  });

  it('acknowledges a just-completed run once, then restores the ordinary composer', async () => {
    await page.viewport(390, 844);
    await mountShell(true);
    publishActivityFlowerPresence({ ...activityFlowerPresence });
    publishActivityFlowerPresence({
      priority_status: 'attention',
      priority_count: 1,
      priority_thread_title: 'Historical attention',
      attention_count: 1,
      unread_failed_count: 1,
      running_count: 0,
      queued_count: 0,
      unread_canceled_count: 0,
      unread_completed_count: 1,
      terminal_transition: {
        thread_id: 'thread-live',
        run_id: 'run-live',
        run_generation: 1,
        outcome: 'completed',
      },
    });
    await flushAsync();

    const completed = document.querySelector('[data-flower-companion-ephemeral-kind="completion"]');
    const announcement = document.querySelector('[data-testid="activity-flower-presence-announcement"]');
    if (!(completed instanceof HTMLButtonElement) || !(announcement instanceof HTMLElement)) {
      throw new Error('Redi completion acknowledgement did not render.');
    }
    expect(completed.textContent).toContain('Completed');
    expect(completed.textContent).toContain('Refine the Redi companion');
    expect(completed.querySelector('[class*="flower-companion-collapsed-icon"]')).toBeNull();
    expect(completed.querySelector('.flower-companion-collapsed-status')).not.toBeNull();
    expect(getComputedStyle(completed).animationName).toContain('flower-companion-completion-wash');
    expect(announcement.getAttribute('role')).toBe('status');
    expect(announcement.getAttribute('aria-live')).toBe('polite');
    expect(announcement.getAttribute('aria-atomic')).toBe('true');

    await new Promise((resolve) => window.setTimeout(resolve, 3_900));
    await flushAsync();
    expect(document.querySelector('[data-flower-companion-ephemeral-kind="completion"]')).toBeNull();
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).not.toBeNull();
    expect(announcement.hasAttribute('aria-live')).toBe(false);
  });

  it('retracts an unattended notice and keeps its thread available from the keyboard', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    const compact = fixture.companion.getBoundingClientRect();
    setIslandFixtureRows([{ ...islandFixtureRows()[0], status: 'waiting_approval', unread: true }]);
    const pageName = () => fixture.companion.querySelector<HTMLElement>('[data-island-page]')?.dataset.islandPage;
    await vi.waitFor(() => expect(pageName()).toBe('notice'));
    await vi.waitFor(() => expect(fixture.companion.dataset.companionPhase).toBe('expanded'));
    expect(fixture.companion.getBoundingClientRect().toJSON()).toEqual(compact.toJSON());
    expect(fixture.companion.querySelector('.flower-island-trigger')?.getAttribute('aria-expanded')).toBe('false');
    await vi.waitFor(() => expect(pageName()).toBe('compact'), { timeout: 5500 });
    fixture.companion.querySelector<HTMLButtonElement>('.flower-island-trigger')!.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(pageName()).toBe('recent');
    expect(fixture.companion.querySelector('.flower-island-row')?.textContent).toContain('Review release notes');
    expect(document.querySelector('[data-testid="activity-flower-composer"]')).toBe(fixture.textarea);
    expect(envAIPageMountSequence).toBe(1);
  }, 10000);

  it('does not re-arm completion from late presence while expanded or on the full Redi page', async () => {
    await page.viewport(1280, 800);
    const fixture = await mountShell();
    const update = (status: FlowerIslandRow['status']) => setIslandFixtureRows([{ ...islandFixtureRows()[0], status }]);
    update('success');
    await flushAsync();
    const completion = document.querySelector('[data-island-page="notice"] .flower-island-row');
    if (!(completion instanceof HTMLButtonElement)) throw new Error('Initial completion did not render.');
    await userEvent.click(completion);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('expanded');
    expect(document.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('overview-target');

    update('running'); update('success');
    expect(fixture.panel.querySelector('[data-island-page="chat"]')).not.toBeNull();
    const close = document.querySelector('.flower-island-spine button[aria-label="Collapse Redi"]');
    if (!(close instanceof HTMLButtonElement)) throw new Error('Redi companion close control did not render.');
    await userEvent.click(close);
    await flushAsync();
    expect(fixture.panel.querySelector('[data-island-page="compact"]')).not.toBeNull();

    const activityBarFlower = document.querySelector('[data-floe-shell-slot="activity-bar"] button[aria-label="Redi"]');
    if (!(activityBarFlower instanceof HTMLButtonElement)) throw new Error('Activity Bar Redi entry did not render.');
    await userEvent.click(activityBarFlower);
    await flushAsync();
    update('running'); update('success');
    const activityBarTerminal = document.querySelector('[data-floe-shell-slot="activity-bar"] button[aria-label="Terminal"]');
    if (!(activityBarTerminal instanceof HTMLButtonElement)) throw new Error('Activity Bar terminal entry did not render.');
    await userEvent.click(activityBarTerminal);
    await flushAsync();
    expect(fixture.product.dataset.presentation).toBe('collapsed');
    expect(fixture.panel.querySelector('[data-island-page="compact"]')).not.toBeNull();
  });

});
