vi.mock('./pages/ContainersPresentation', () => ({ ContainersPageSkeleton: () => <div>Containers skeleton</div> }));
vi.mock('./pages/WebServicesPresentation', () => ({ WebServicesPageSkeleton: () => <div>WebServices skeleton</div> }));
vi.mock('./pages/HostApplicationsPresentation', () => ({ HostApplicationsPageSkeleton: () => <div>HostApplications skeleton</div> }));
// @vitest-environment jsdom

import { Show, createContext, createEffect, createSignal, useContext } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { personalNavigationFixture } from '../test/personalNavigationFixture';
import { buildFilePathFlowerTurnLauncherIntent, type AskFlowerPathContextTarget } from './utils/filePathAskFlower';

const testDiffTarget = { repoRootPath: '/workspace', workspaceSection: 'unstaged' as const, path: 'demo.txt' };

vi.mock('./widgets/GitDiffDialog', () => ({ GitDiffDialog: (props: any) => <div data-testid="file-diff-window" data-floating={String(props.desktopFloatingWindow)}>{props.source?.repoRootPath}:{props.item?.path}</div> }));

const EnvContextMock = createContext({} as any);
const FilePreviewContextMock = createContext({} as any);
const FileBrowserSurfaceContextMock = createContext({} as any);
let floeRegistryComponents = (): any[] => [];

const fileBrowserOpenSurfaceMock = vi.fn(() => ({ requestId: 'req-1' }));
let directoryNavigationContext: any;

const filePreviewOpenPreviewMock = vi.fn(async () => undefined);
const filePreviewClosePreviewMock = vi.fn();
const readFileBytesOnceMock = vi.fn(async () => new Uint8Array([0]));
vi.mock('./utils/fileStreamReader', async (importOriginal) => ({
  ...await importOriginal<typeof import('./utils/fileStreamReader')>(),
  readFileBytesOnce: readFileBytesOnceMock,
}));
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
const flowerLaunchTurnMock = vi.fn(async () => ({
  thread_id: 'thread-launched',
  turn_id: 'turn-launched',
  run_id: 'run-launched',
  kind: 'start' as const,
}));

let debugConsoleEnabled = false;
type ProtocolSnapshotMock = Readonly<{
  state: 'idle' | 'connecting' | 'connected' | 'waiting' | 'failed' | 'closed';
  attempt: number;
  currentSession?: unknown;
}>;

let protocolSnapshot: ProtocolSnapshotMock = Object.freeze({ state: 'idle', attempt: 0 });
let protocolConnectionConfig: Record<string, any> | null = null;
let protocolSessionOrdinal = 0;
let desktopViewMode: 'activity' | 'workbench' = 'activity';
let desktopSidebarActiveTab = 'terminal';
const [desktopSidebarRevision, setDesktopSidebarRevision] = createSignal(0);
let layoutIsMobile = false;
let envAIPageMountSequence = 0;
const uiStorageItems = new Map<string, string>();
let fileFlowerTargets: AskFlowerPathContextTarget[] = [];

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
        label: 'Ask Flower',
        priority: 100,
      },
    },
  };
}

const publishProtocolConnected = () => {
  protocolSessionOrdinal += 1;
  protocolSnapshot = Object.freeze({
    state: 'connected',
    attempt: protocolSnapshot.attempt + 1,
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
const setSidebarActiveTabMock = vi.fn((tab: string) => {
  desktopSidebarActiveTab = tab;
  setDesktopSidebarRevision((revision) => revision + 1);
});

vi.mock('@floegence/floe-webapp-core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core')>(),
  cn: (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(' '),
  deferAfterPaint: (fn: () => void) => setTimeout(fn, 0),
  useCommand: () => ({ open: vi.fn(), registerAll: () => () => {}, getKeybindDisplay: (keybind: string) => keybind }),
  useLayout: () => ({
    isMobile: () => layoutIsMobile,
    sidebarActiveTab: () => {
      desktopSidebarRevision();
      return desktopSidebarActiveTab;
    },
    setSidebarActiveTab: setSidebarActiveTabMock,
    setSidebarCollapsed: vi.fn(),
  }),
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

vi.mock('@floegence/floe-webapp-core/app', async original => ({
  ...await original<object>(),
  ActivityAppsMain: (props: any) => {
    const env = useContext(EnvContextMock);
    const filePreview = useContext(FilePreviewContextMock);
    return (
      <div>
        {props.activeId?.() === 'ai'
          ? floeRegistryComponents().find((component: any) => component.id === 'ai')?.component?.()
          : null}
        <button
          type="button"
          data-testid="activity-open-flower-launcher"
          onClick={() => env.openFlowerTurnLauncher(testFlowerTurnIntent('activity'))}
        >
          Ask Flower
        </button>
        <button
          type="button"
          data-testid="activity-open-file-flower-launcher"
          onClick={() => env.openFlowerTurnLauncher(buildFilePathFlowerTurnLauncherIntent({ items: fileFlowerTargets }).intent)}
        >Ask Flower about selected files</button>
        <button
          type="button"
          data-testid="activity-switch-workbench"
          onClick={() => env.setViewMode('workbench', { surfaceId: 'terminal', focusSurface: false, requestWorkbenchOverview: false })}
        >
          Switch Workbench
        </button>
        <button
          type="button"
          data-testid="activity-open-diff"
          onClick={() => env.openFileDiff(testDiffTarget)}
        >Open diff</button>
        <button type="button"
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
      </div>
    );
  },
  FloeRegistryRuntime: (props: any) => {
    floeRegistryComponents = () => props.components;
    return <>{props.children}</>;
  },
  FloeRegistryContributions: () => null,
}));

vi.mock('@floegence/floe-webapp-core/layout', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core/layout')>(),
  AppViewport: (props: any) => <>{props.children}</>,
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
  BottomBarItem: (props: any) => <div>{props.children}</div>,
  DisplayModePageShell: (props: any) => <div data-testid="display-mode-page-shell">{props.children}</div>,
  DisplayModeSwitcher: () => <div data-testid="display-mode-switcher" />,
  Panel: (props: any) => <div>{props.children}</div>,
  PanelContent: (props: any) => <div>{props.children}</div>,
  Shell: (props: any) => (
    <div data-testid="activity-shell">
      <div data-testid="activity-bar">
        {props.activityItems?.map((item: any) => (
          <button
            type="button"
            data-activity-id={item.id}
            aria-label={item.label}
            onClick={() => item.onClick?.()}
          >
            {item.label}
          </button>
        ))}
      </div>
      {props.children}
    </div>
  ),
  TopBarIconButton: (props: any) => <button type="button" onClick={props.onClick}>{props.children}</button>,
}));

vi.mock('@floegence/floe-webapp-core/ui', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core/ui')>(),
  Button: (props: any) => (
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
    <Show when={props.open}>
      <div role="dialog" aria-label={props.title}>
        {props.children}
        {props.footer}
      </div>
    </Show>
  ),
  DialogPlacementProvider: (props: any) => <>{props.children}</>,
  Dropdown: (props: any) => <>{props.trigger}</>,
  SegmentedControl: () => <div />,
  Tooltip: (props: any) => <>{props.children}</>,
}));

vi.mock('@floegence/floe-webapp-core/icons', async () => {
  const actual = await vi.importActual<typeof import('@floegence/floe-webapp-core/icons')>('@floegence/floe-webapp-core/icons');
  const Icon = () => <span />;
  return {
    ...actual,
    Activity: Icon,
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
    Maximize: Icon,
    Minus: Icon,
    Moon: Icon,
    Refresh: Icon,
    Search: Icon,
    Settings: Icon,
    Shield: Icon,
    Sun: Icon,
    Terminal: Icon,
    X: Icon,
  };
});

vi.mock('@floegence/floe-webapp-boot', () => {
  const createConfig = (config: object) => ({
    ...config,
    lifecycle: { synchronize: vi.fn(), dispose: vi.fn(), fetch: vi.fn(), events: vi.fn() },
  });
  return {
    createArtifactDirectConnectionConfig: createConfig,
    createPrivateLoopbackDirectConnectionConfig: createConfig,
    createProxyBootstrapOwner: vi.fn(() => ({})),
    closeProxyBootstrap: vi.fn(),
    createProxyRuntimeTunnelConnectionConfig: createConfig,
  };
});

vi.mock('@floegence/floe-webapp-protocol', () => ({
  useProtocol: () => ({
    status: () => protocolSnapshot.state,
    snapshot: () => protocolSnapshot,
    session: () => protocolSnapshot.currentSession ?? null,
    connect: connectMock,
    replaceConnection: replaceConnectionMock,
    retryNow: retryNowMock,
    disconnect: vi.fn(() => {
      protocolConnectionConfig?.lifecycle?.dispose?.();
      protocolConnectionConfig = null;
      protocolSnapshot = Object.freeze({ state: 'idle', attempt: 0 });
    }),
    error: () => null,
  }),
}));

vi.mock('./protocol/redeven_v1', () => ({
  useRedevenRpc: () => ({
    terminal: {
      listViews: vi.fn(async () => ({ revision: 0, views: [] })),
      onViewsChanged: vi.fn(() => () => undefined),
      listSessions: vi.fn(async () => ({ sessions: [] })),
      onSessionsChanged: vi.fn(() => () => undefined),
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
  getEnvPublicIDFromSession: vi.fn(() => window.sessionStorage.getItem('redeven_env_public_id') ?? ''),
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
    openSurface: fileBrowserOpenSurfaceMock,
    closeSurface: vi.fn(),
    surface: () => null,
  }),
}));

vi.mock('./TopBarBrandButton', () => ({
  TopBarBrandButton: (props: any) => <button type="button" aria-label={props.label}>{props.children}</button>,
}));

vi.mock('./workbench/EnvWorkbenchPage', () => ({
  EnvWorkbenchPage: () => {
    const env = useContext(EnvContextMock);
    directoryNavigationContext = env;
    const filePreview = useContext(FilePreviewContextMock);
    const fileBrowser = useContext(FileBrowserSurfaceContextMock);
    return (
      <div>
        <button
          type="button"
          data-testid="workbench-open-diff"
          onClick={() => env.openFileDiff(testDiffTarget)}
        >Open diff</button>
        <div data-testid="workbench-diff-activation">{env.workbenchGitDiffActivation()?.target.path ?? ''}</div>
        <button type="button"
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
          Ask Flower
        </button>
        <button
          type="button"
          data-testid="workbench-switch-activity"
          onClick={() => env.setViewMode('activity', { surfaceId: 'terminal', focusSurface: false, requestWorkbenchOverview: false })}
        >
          Switch Activity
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
vi.mock('./pages/EnvTerminalPage', () => ({ EnvTerminalPage: () => <div /> }));
vi.mock('./pages/EnvMonitorPage', () => ({ EnvMonitorPage: () => <div /> }));
vi.mock('./pages/EnvFileBrowserPage', () => ({ EnvFileBrowserPage: () => <div /> }));
vi.mock('./pages/EnvCodespacesPage', () => ({ EnvCodespacesPage: () => <div /> }));
vi.mock('./pages/EnvPortForwardsPage', () => ({ EnvPortForwardsPage: () => <div /> }));
vi.mock('./pages/EnvAIPage', () => ({
  EnvAIPage: (props: any) => {
    const mountID = `activity-flower-${++envAIPageMountSequence}`;
    const env = useContext(EnvContextMock);
    directoryNavigationContext = env;
    const [composerText, setComposerText] = createSignal('');
    return (
      <div
        data-testid="env-ai-page"
        data-mount-id={mountID}
        data-presentation={props.presentation}
        data-companion-open={String(Boolean(props.companionOpen))}
        data-engaged={String(Boolean(props.engaged))}
        data-transcript-visible={String(Boolean(props.transcriptVisible))}
        data-focus-request-scope={props.focusRequestScope}
      >
        <div data-testid="env-ai-focused-thread">{env.aiThreadFocusRequest?.()?.thread_id ?? ''}</div>
        <div data-testid="env-ai-focus-request">{env.aiThreadFocusRequest?.()?.request_id ?? ''}</div>
        <div data-testid="activity-flower-focused-thread">{props.focusThreadRequest?.thread_id ?? ''}</div>
        <div data-testid="activity-flower-focus-request">{props.focusThreadRequest?.request_id ?? ''}</div>
        <div data-testid="activity-flower-header-actions">{props.headerTrailingActions}</div>
        <textarea
          data-testid="activity-flower-composer"
          aria-label="Ask Flower"
          aria-controls={props.companionRegionID}
          aria-expanded={Boolean(props.companionOpen)}
          value={composerText()}
          onFocus={() => props.onCompanionOpenRequest?.()}
          onInput={(event) => {
            setComposerText(event.currentTarget.value);
            if (!event.isComposing) props.onCompanionOpenRequest?.();
          }}
        />
      </div>
    );
  },
}));

vi.mock('./widgets/FlowerTurnLauncherWindow', () => ({
  FlowerTurnLauncherWindow: (props: any) => (
    <Show when={props.open && props.intent}>
      <div data-testid="flower-turn-launcher" data-placement={props.placement ?? 'window'}>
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
        <button type="button" data-testid="flower-turn-launcher-cancel" onClick={() => props.onClose()}>
          Cancel
        </button>
      </div>
    </Show>
  ),
}));
vi.mock('./flower/envLocalFlowerSurfaceAdapter', () => ({
  createEnvLocalFlowerSurfaceAdapter: () => ({
    launchTurn: flowerLaunchTurnMock,
    loadSettings: async () => ({ defaults: { permission_type: 'approval_required' }, model_profile: null, provider_secrets: [], conversation_preferences: { revision: 1, model_id: 'provider/model-a', working_dir: '/remembered', reasoning_by_model: {} } }),
    getWorkingDirectoryPathContext: async () => ({ agentHomePathAbs: '/home', homePathAbs: '/home', defaultRootId: 'home', roots: [] }),
  }),
}));
vi.mock('./notes/NotesOverlay', () => ({ NotesOverlay: () => <div /> }));
vi.mock('./pages/EnvSettingsPage', () => ({ EnvSettingsPage: () => <div /> }));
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
vi.mock('./utils/askFlowerPath', async original => ({
  ...await original<object>(),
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
vi.mock('./services/desktopShellBridge', () => ({
  desktopShellBridgeAvailable: () => false,
  getRuntimeMaintenanceContextFromDesktopShell: vi.fn(async () => null),
  openConnectionCenter: vi.fn(async () => false),
  performRuntimeMaintenanceActionInDesktopShell: vi.fn(async () => null),
  runtimeMaintenanceMethodUsesDesktop: () => false,
}));
const personalNavigation = personalNavigationFixture();
vi.mock('./services/personalUI', async importOriginal => {
  const api = await importOriginal<typeof import('./services/personalUI')>();
  return { ...api, bindPersonalUI: (scope: string, report: (error: unknown) => void) => api.bindPersonalUI(scope, report, personalNavigation.request) };
});
vi.mock('./services/localApi', async importOriginal => ({
  ...await importOriginal<typeof import('./services/localApi')>(),
  fetchLocalApiJSON: vi.fn(async () => ({ scope_id: 'a'.repeat(64) })),
  getEnvAppAccessStatus: getEnvAppAccessStatusMock,
  uploadLocalApiFile: vi.fn(),
  unlockEnvAppAccess: vi.fn(async () => ({ unlocked: true, resume_token: 'resume123' })),
}));
vi.mock('./services/accessUnlockError', () => ({
  formatAccessUnlockRetryAfter: () => '1m',
  getAccessUnlockRetryAfterMs: () => 0,
}));
vi.mock('./services/localAccessAuth', () => ({
  clearLocalAccessResumeToken: vi.fn(),
  writeLocalAccessResumeToken: vi.fn(),
}));
vi.mock('./services/sandboxWindowRegistry', () => ({ getSandboxWindowInfo: () => null }));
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
vi.mock('./services/sandboxOrigins', () => ({ controlPlaneOriginFromSandboxLocation: () => 'https://console.example.com' }));
vi.mock('./services/uiStorage', async original => ({
  ...await original<object>(),
  readRendererScopedUIStorageJSON: vi.fn((_key: string, fallback: unknown) => fallback),
  readUIStorageJSON: vi.fn(() => null),
  readUIStorageItem: vi.fn((key: string) => (
    uiStorageItems.get(key)
    ?? (key === 'redeven_envapp_desktop_view_mode' ? desktopViewMode : null)
  )),
  writeRendererScopedUIStorageJSON: vi.fn(),
  writeRendererScopedUIStorageItem: vi.fn(),
  writeUIStorageItem: vi.fn((key: string, value: string) => {
    uiStorageItems.set(key, value);
  }),
}));
async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function waitForInitialProtocolConnection(): Promise<void> {
  await vi.waitFor(() => {
    expect(protocolSnapshot.state).toBe('connected');
  }, { timeout: 1_000 });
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

let getBoundingClientRectMock: { mockRestore: () => void } | null = null;
let requestAnimationFrameMock: { mockRestore: () => void } | null = null;

afterEach(() => {
  getBoundingClientRectMock?.mockRestore();
  getBoundingClientRectMock = null;
  requestAnimationFrameMock?.mockRestore();
  requestAnimationFrameMock = null;
  document.body.innerHTML = '';
  delete window.redevenDesktopSessionContext;
  window.sessionStorage.removeItem('redeven_env_public_id');
});

beforeEach(() => {
  personalNavigation.reset();
  requestAnimationFrameMock = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callback(0);
    return 1;
  });
  getBoundingClientRectMock = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('.flower-activity-companion-anchor')) {
      return testDOMRect(240, 720, 544, 32);
    }
    if (this.matches('[data-activity-flower-full-page-host]')) {
      return testDOMRect(64, 48, 896, 672);
    }
    return testDOMRect(0, 0, 0, 0);
  });
  vi.clearAllMocks();
  readFileBytesOnceMock.mockReset().mockResolvedValue(new Uint8Array([0]));
  debugConsoleEnabled = false;
  protocolSnapshot = Object.freeze({ state: 'idle', attempt: 0 });
  protocolConnectionConfig = null;
  protocolSessionOrdinal = 0;
  desktopViewMode = 'activity';
  desktopSidebarActiveTab = 'terminal';
  setDesktopSidebarRevision((revision) => revision + 1);
  layoutIsMobile = false;
  envAIPageMountSequence = 0;
  floeRegistryComponents = () => [];
  uiStorageItems.clear();
  fileFlowerTargets = [];
  flowerLaunchTurnMock.mockReset();
  flowerLaunchTurnMock.mockResolvedValue({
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
      ws_url: 'wss://localhost/flowersec/v3/direct',
      channel_id: 'ch_local',
      e2ee_psk_b64u: 'secret',
      channel_init_expire_at_unix_s: 1,
      default_suite: 1,
    },
  });
  connectArtifactEntryMock.mockResolvedValue(null);
});

describe('EnvAppShell desktop floating surfaces', () => {
  for (const scenario of [
    { name: 'local resource endpoint when Desktop is linked to Cloud', local: true, desktopSource: 'local_runtime', endpoint: 'env_local', displayID: 'env_cloud' },
    { name: 'local resource endpoint when Desktop presents a Cloud environment', local: true, desktopSource: 'provider_environment', endpoint: 'env_local', displayID: 'env_cloud' },
    { name: 'unbound local resource endpoint', local: true, desktopSource: undefined, endpoint: 'env_local', displayID: 'env_local' },
    { name: 'connected remote resource endpoint', local: false, desktopSource: 'provider_environment', endpoint: 'env_remote', displayID: 'env_remote' },
  ] as const) {
    for (const resource of [
      { path: '/workspace/changsha.jpg', isDirectory: false },
      { path: '/workspace/main.go', isDirectory: false },
      { path: '/workspace/src', isDirectory: true },
    ]) {
      it(`binds ${resource.path} to the ${scenario.name}`, async () => {
        fileFlowerTargets = [resource];
        if (!scenario.local) {
          getLocalRuntimeMock.mockResolvedValue(null);
          window.sessionStorage.setItem('redeven_env_public_id', scenario.endpoint);
        }
        if (scenario.desktopSource) {
          window.redevenDesktopSessionContext = {
            getSnapshot: () => ({
              local_environment_id: 'local', renderer_storage_scope_id: 'local',
              target_kind: 'local_environment',
              target_route: scenario.local ? 'local_host' : 'remote_desktop',
              session_source: scenario.desktopSource, label: 'Selected environment', env_public_id: 'env_cloud',
            }),
          };
        }
        const host = document.createElement('div'); document.body.append(host);
        const { EnvAppShell } = await import('./EnvAppShell');
        const dispose = render(() => <EnvAppShell />, host);
        try {
          await waitForInitialProtocolConnection();
          host.querySelector<HTMLButtonElement>('[data-testid="activity-open-file-flower-launcher"]')!.click();
          await flushAsync();
          host.querySelector<HTMLButtonElement>('[data-testid="flower-turn-launcher-send"]')!.click();
          await flushAsync();
          expect(flowerLaunchTurnMock).toHaveBeenCalledWith(expect.objectContaining({
            context_action: expect.objectContaining({
              target: { target_id: 'current', locality: 'auto' },
              source: expect.objectContaining({ surface: 'file_browser' }),
              context: [{ kind: 'file_path', path: resource.path, is_directory: resource.isDirectory, root_label: undefined }],
              execution_context: {
                current_target_id: scenario.endpoint, source_env_public_id: scenario.endpoint,
                runtime_hint: 'auto', session_source: scenario.desktopSource ?? 'local_runtime',
              },
            }),
          }));
          expect(window.sessionStorage.getItem('redeven_env_public_id')).toBe(scenario.displayID);
          expect(host.querySelector('[data-testid="flower-turn-launcher"]')).toBeNull();
          expect(host.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('thread-launched');
        } finally { dispose(); }
      });
    }
  }

  it('routes diff inspection by mode and hides the Activity window while Workbench is active', async () => {
    const host = document.createElement('div'); document.body.append(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushAsync(); await flushAsync();
      (host.querySelector('[data-testid="activity-open-diff"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('[data-testid="file-diff-window"]')?.textContent).toBe('/workspace:demo.txt');
      expect(host.querySelector('[data-testid="file-diff-window"]')?.getAttribute('data-floating')).toBe('true');
      (host.querySelector('[data-testid="activity-switch-workbench"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('[data-testid="file-diff-window"]')).toBeNull();
      (host.querySelector('[data-testid="workbench-open-diff"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('[data-testid="workbench-diff-activation"]')?.textContent).toBe('demo.txt');
      expect(host.querySelector('[data-testid="file-diff-window"]')).toBeNull();
      (host.querySelector('[data-testid="workbench-switch-activity"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('[data-testid="file-diff-window"]')?.textContent).toBe('/workspace:demo.txt');
    } finally { dispose(); }
  });

  it('opens file preview through the in-app floating host without spawning a system window', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      expect(host.querySelector('[data-testid="file-preview-host"]')).toBeNull();

      (host.querySelector('[data-testid="open-preview"]') as HTMLButtonElement).click();
      await flushAsync();
      await flushAsync();

      expect(readFileBytesOnceMock).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        client: protocolSnapshot.currentSession, path: '/workspace/demo.txt', maxBytes: 1,
      }));
      expect(filePreviewOpenPreviewMock).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-testid="file-preview-host"]')).not.toBeNull();
      expect(filePreviewOpenPreviewMock).toHaveBeenCalledWith(expect.objectContaining({
        type: 'file',
        path: '/workspace/demo.txt',
      }));
      expect(windowOpenMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('opens debug console through the in-app floating controller without spawning a system window', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      expect(host.querySelector('[data-testid="debug-console-window"]')).toBeNull();

      (host.querySelector('[data-testid="open-debug-console"]') as HTMLButtonElement).click();
      await flushAsync();
      await flushAsync();

      expect(debugConsoleShowMock).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-testid="debug-console-window"]')).not.toBeNull();
      expect(windowOpenMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('keeps one Activity Flower instance across collapsed, expanded, and full-page placements', async () => {
    desktopViewMode = 'activity';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      const companion = host.querySelector('#redeven-activity-flower-companion') as HTMLElement;
      const productRoot = host.querySelector('#redeven-activity-flower-product') as HTMLElement;
      const flowerSurface = host.querySelector('[data-testid="env-ai-page"]') as HTMLElement;
      const composer = host.querySelector('[data-testid="activity-flower-composer"]') as HTMLTextAreaElement;

      expect(companion?.dataset.companionPhase).toBe('collapsed');
      expect(companion?.dataset.companionVisibility).toBe('visible');
      expect(productRoot?.dataset.presentation).toBe('collapsed');
      expect(flowerSurface?.dataset.presentation).toBe('companion');
      expect(flowerSurface?.dataset.companionOpen).toBe('false');
      expect(flowerSurface?.dataset.engaged).toBe('false');
      expect(flowerSurface?.dataset.transcriptVisible).toBe('false');
      expect(host.querySelectorAll('[data-testid="env-ai-page"]')).toHaveLength(1);
      expect(envAIPageMountSequence).toBe(1);

      composer.focus();
      await flushAsync();

      expect(companion.dataset.companionPhase).toBe('expanded');
      expect(productRoot.dataset.presentation).toBe('expanded');
      expect(host.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
      expect(flowerSurface.dataset.presentation).toBe('companion');
      expect(flowerSurface.dataset.engaged).toBe('true');
      expect(flowerSurface.dataset.transcriptVisible).toBe('true');
      expect(composer.getAttribute('aria-expanded')).toBe('true');

      (host.querySelector('[data-testid="activity-flower-header-actions"] button') as HTMLButtonElement).click();
      await flushAsync();

      expect(companion.dataset.companionPhase).toBe('collapsed');
      expect(productRoot.dataset.presentation).toBe('collapsed');
      expect(host.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
      expect(flowerSurface.dataset.engaged).toBe('false');
      expect(composer.getAttribute('aria-expanded')).toBe('false');
      expect(envAIPageMountSequence).toBe(1);

      (host.querySelector('[data-activity-id="ai"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(desktopSidebarActiveTab).toBe('ai');
      expect(host.querySelector('[data-activity-flower-full-page-host]')?.getBoundingClientRect().width).toBe(896);
      expect(productRoot.dataset.presentation).toBe('full_page');
      expect(companion.dataset.companionVisibility).toBe('hidden');
      expect(host.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
      expect(host.querySelector('[data-testid="activity-flower-composer"]')).toBe(composer);
      expect(flowerSurface.dataset.presentation).toBe('full');
      expect(flowerSurface.dataset.engaged).toBe('true');
      expect(flowerSurface.dataset.transcriptVisible).toBe('true');
      expect(envAIPageMountSequence).toBe(1);
    } finally {
      dispose();
    }
  });

  it('restores a persisted Activity ai surface as the dedicated Flower page', async () => {
    desktopViewMode = 'activity';
    uiStorageItems.set('redeven_envapp_active_tab', 'ai');
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await flushAsync();

      expect(desktopSidebarActiveTab).toBe('ai');
      expect(uiStorageItems.get('redeven_envapp_active_tab')).toBe('ai');
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('full_page');
      expect(host.querySelectorAll('[data-testid="env-ai-page"]')).toHaveLength(1);
      expect(setSidebarActiveTabMock).toHaveBeenCalledWith('ai', expect.anything());
    } finally {
      dispose();
    }
  });

  it('opens the dedicated Flower page from the Activity Bar on mobile', async () => {
    desktopViewMode = 'activity';
    layoutIsMobile = true;
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      const flowerSurface = host.querySelector('[data-testid="env-ai-page"]');
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('collapsed');
      expect(host.querySelector('[data-testid="activity-flower-composer"]')).not.toBeNull();

      (host.querySelector('[data-activity-id="ai"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(desktopSidebarActiveTab).toBe('ai');
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('full_page');
      expect(host.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
      expect(host.querySelector('[data-testid="env-ai-page"]')?.getAttribute('data-presentation')).toBe('full');
      expect(envAIPageMountSequence).toBe(1);
    } finally {
      dispose();
    }
  });

  it('restores an expanded launcher origin after a mode switch while ordinary mode switches collapse Flower', async () => {
    desktopViewMode = 'activity';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      const quickInput = host.querySelector('[data-testid="activity-flower-composer"]') as HTMLTextAreaElement;
      quickInput.focus();
      await flushAsync();
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('expanded');

      (host.querySelector('[data-testid="activity-switch-workbench"]') as HTMLButtonElement).click();
      await flushAsync();
      await flushAsync();
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('collapsed');

      (host.querySelector('[data-testid="workbench-switch-activity"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('collapsed');

      const restoredInput = host.querySelector('[data-testid="activity-flower-composer"]') as HTMLTextAreaElement;
      // Programmatic button clicks do not move focus as real mode-switch clicks do.
      restoredInput.blur();
      restoredInput.focus();
      await flushAsync();
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('expanded');
      (host.querySelector('[data-testid="activity-open-flower-launcher"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('#redeven-activity-flower-companion')?.getAttribute('aria-hidden')).toBe('true');

      (host.querySelector('[data-testid="activity-switch-workbench"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('expanded');

      (host.querySelector('[data-testid="flower-turn-launcher-cancel"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('[data-testid="flower-turn-launcher"]')).toBeNull();
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('expanded');

      (host.querySelector('[data-testid="workbench-switch-activity"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('expanded');
      expect(host.querySelector('[data-testid="env-ai-page"]')?.getAttribute('data-engaged')).toBe('true');
    } finally {
      dispose();
    }
  });

  it('keeps the Flower textarea and its draft intact while the companion expands', async () => {
    desktopViewMode = 'activity';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      const composer = host.querySelector('[data-testid="activity-flower-composer"]') as HTMLTextAreaElement;

      composer.value = 'inspect the workspace and summarize risks';
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      await flushAsync();

      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('expanded');
      expect(host.querySelector('[data-testid="activity-flower-composer"]')).toBe(composer);
      expect(composer.value).toBe('inspect the workspace and summarize risks');
      expect(composer.readOnly).toBe(false);
    } finally {
      dispose();
    }
  });

  it('keeps IME composition in the same Flower textarea and opens after the committed input', async () => {
    desktopViewMode = 'activity';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      const composer = host.querySelector('[data-testid="activity-flower-composer"]') as HTMLTextAreaElement;
      composer.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '分析' }));
      composer.value = '分析当前工作区';
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, data: '分析当前工作区', isComposing: true }));

      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('collapsed');

      composer.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '分析当前工作区' }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, data: '分析当前工作区', isComposing: false }));
      await flushAsync();

      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('expanded');
      expect(host.querySelector('[data-testid="activity-flower-composer"]')).toBe(composer);
      expect(composer.value).toBe('分析当前工作区');
    } finally {
      dispose();
    }
  });

  it('launches an Activity Flower turn in a window and expands the overlay without changing the active surface', async () => {
    desktopViewMode = 'activity';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await waitForInitialProtocolConnection();

      (host.querySelector('[data-testid="activity-open-flower-launcher"]') as HTMLButtonElement).click();
      await flushAsync();

      const flowerSurface = host.querySelector('[data-testid="env-ai-page"]');
      expect(host.querySelector('[data-testid="flower-turn-launcher"]')?.getAttribute('data-placement')).toBe('window');
      expect(host.querySelector('#redeven-activity-flower-companion')?.getAttribute('aria-hidden')).toBe('true');
      (host.querySelector('[data-testid="flower-turn-launcher-send"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(flowerLaunchTurnMock).toHaveBeenCalledTimes(1);
      expect(flowerLaunchTurnMock).toHaveBeenCalledWith(expect.objectContaining({
        prompt: 'inspect from launcher',
        working_dir: '/workspace/app',
        context_action: expect.objectContaining({
          action_id: 'assistant.ask.flower',
          provider: 'flower',
          execution_context: expect.objectContaining({
            current_target_id: 'env_local',
            source_env_public_id: 'env_local',
            runtime_hint: 'auto',
            session_source: 'local_runtime',
          }),
        }),
      }));
      expect(host.querySelector('[data-testid="flower-turn-launcher"]')).toBeNull();
      expect(desktopSidebarActiveTab).toBe('terminal');
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('expanded');
      expect(host.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
      expect(host.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('thread-launched');
      expect(host.querySelector('[data-testid="activity-flower-focus-request"]')?.textContent).toMatch(/^env-activity-flower-focus-/);
      expect(host.querySelector('[data-testid="env-ai-focused-thread"]')?.textContent).toBe('');
      expect(host.querySelector('[data-testid="workbench-flower-activation"]')).toBeNull();
      expect(setSidebarActiveTabMock).not.toHaveBeenCalledWith('ai', expect.anything());
      expect(windowOpenMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('keeps the dedicated Flower page active after an Ask Flower handoff from that page', async () => {
    desktopViewMode = 'activity';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await waitForInitialProtocolConnection();

      (host.querySelector('[data-activity-id="ai"]') as HTMLButtonElement).click();
      await flushAsync();
      const flowerSurface = host.querySelector('[data-testid="env-ai-page"]');

      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('full_page');
      (host.querySelector('[data-testid="activity-open-flower-launcher"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(host.querySelector('[data-testid="flower-turn-launcher"]')?.getAttribute('data-placement')).toBe('window');
      expect(host.querySelector('#redeven-activity-flower-companion')?.getAttribute('aria-hidden')).toBe('true');
      (host.querySelector('[data-testid="flower-turn-launcher-send"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(flowerLaunchTurnMock).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-testid="flower-turn-launcher"]')).toBeNull();
      expect(desktopSidebarActiveTab).toBe('ai');
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('full_page');
      expect(host.querySelector('[data-testid="env-ai-page"]')).toBe(flowerSurface);
      expect(host.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('thread-launched');
      expect(envAIPageMountSequence).toBe(1);
    } finally {
      dispose();
    }
  });

  it('keeps an Activity window launcher handoff scoped to Activity after switching modes', async () => {
    desktopViewMode = 'activity';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await waitForInitialProtocolConnection();

      (host.querySelector('[data-testid="activity-open-flower-launcher"]') as HTMLButtonElement).click();
      await flushAsync();
      expect(host.querySelector('[data-testid="flower-turn-launcher"]')?.getAttribute('data-placement')).toBe('window');

      (host.querySelector('[data-testid="activity-switch-workbench"]') as HTMLButtonElement).click();
      await flushAsync();

      (host.querySelector('[data-testid="flower-turn-launcher-send"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(flowerLaunchTurnMock).toHaveBeenCalledTimes(1);
      expect(host.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation')).toBe('expanded');
      expect(host.querySelector('[data-testid="activity-flower-focused-thread"]')?.textContent).toBe('thread-launched');
      expect(host.querySelector('[data-testid="env-ai-focused-thread"]')?.textContent).toBe('');
      expect(host.querySelector('[data-testid="workbench-flower-activation"]')?.textContent).toBe('|||||');
      expect(setSidebarActiveTabMock).not.toHaveBeenCalledWith('ai', expect.anything());
      expect(windowOpenMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('launches a workbench Flower turn once and hands off to the workbench AI widget', async () => {
    desktopViewMode = 'workbench';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();
      await waitForInitialProtocolConnection();

      (host.querySelector('[data-testid="workbench-open-flower-launcher"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(host.querySelector('[data-testid="flower-turn-launcher"]')?.getAttribute('data-placement')).toBe('window');
      (host.querySelector('[data-testid="flower-turn-launcher-send"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(flowerLaunchTurnMock).toHaveBeenCalledTimes(1);
      expect(flowerLaunchTurnMock).toHaveBeenCalledWith(expect.objectContaining({
        prompt: 'inspect from launcher',
        working_dir: '/workspace/app',
      }));
      expect(host.querySelector('[data-testid="workbench-flower-activation"]')?.textContent).toBe('ai|focus_latest_or_create|true|true|true|thread-launched');
      const retainedCompanion = host.querySelector('#redeven-activity-flower-companion');
      expect(retainedCompanion?.getAttribute('aria-hidden')).toBe('true');
      expect((retainedCompanion as HTMLElement)?.inert).toBe(true);
      expect(windowOpenMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('routes file preview requests into workbench activation instead of the floating preview controller when workbench mode is active', async () => {
    desktopViewMode = 'workbench';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      (host.querySelector('[data-testid="workbench-open-preview"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(filePreviewOpenPreviewMock).not.toHaveBeenCalled();
      expect(readFileBytesOnceMock).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        client: protocolSnapshot.currentSession, path: '/workspace/demo.txt', maxBytes: 1,
      }));
      expect(host.querySelector('[data-testid="workbench-preview-activation"]')?.textContent).toBe('/workspace/demo.txt');
      expect(windowOpenMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('routes workbench file-browser FAB requests into a new Files widget', async () => {
    desktopViewMode = 'workbench';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      (host.querySelector('[data-testid="workbench-open-browser"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(host.querySelector('[data-testid="workbench-browser-activation"]')?.textContent).toBe('/workspace/app|App|create_new');
      expect(windowOpenMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it.each([true, false])('routes Flower directory actions through Activity for draft=%s without replacing existing terminal input', async (draft) => {
    desktopViewMode = 'activity';
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushAsync();
      await flushAsync();
      fileBrowserOpenSurfaceMock.mockClear();
      const request = { thread_id: 'thread-directory', path: '/workspace/flower' };
      await directoryNavigationContext.flowerWorkingDirectoryActions.openWorkingDirectoryInFileBrowser(draft ? { path: request.path } : request);
      expect(fileBrowserOpenSurfaceMock).toHaveBeenCalledExactlyOnceWith({ path: request.path, homePath: undefined, title: 'flower' });
      expect(directoryNavigationContext.openTerminalInDirectoryRequest()).toBeNull();
      await directoryNavigationContext.flowerWorkingDirectoryActions.openWorkingDirectoryInTerminal(request);
      expect(directoryNavigationContext.activeSurface()).toBe('terminal');
      expect(directoryNavigationContext.openTerminalInDirectoryRequest()).toMatchObject({ workingDir: request.path, preferredName: 'flower', targetMode: 'activity' });
      expect(directoryNavigationContext.workbenchSurfaceActivation()).toBeNull();
    } finally { dispose(); }
  });

  it.each([true, false])('creates Flower file and terminal widgets for draft=%s at the viewport center despite a recent pointer anchor', async (draft) => {
    desktopViewMode = 'workbench';
    const host = document.createElement('div');
    document.body.appendChild(host);
    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);
    try {
      await flushAsync();
      await flushAsync();
      window.dispatchEvent(new MouseEvent('contextmenu', { clientX: 777, clientY: 444 }));
      const request = { thread_id: 'thread-directory', path: '/workspace/flower' };
      await directoryNavigationContext.flowerWorkingDirectoryActions.openWorkingDirectoryInFileBrowser(draft ? { path: request.path } : request);
      expect(directoryNavigationContext.workbenchSurfaceActivation()).toMatchObject({ surfaceId: 'files', openStrategy: 'create_new', ensureVisible: true, fileBrowserPayload: { path: request.path } });
      const filesID = directoryNavigationContext.workbenchSurfaceActivation().requestId;
      await directoryNavigationContext.flowerWorkingDirectoryActions.openWorkingDirectoryInTerminal(request);
      expect(directoryNavigationContext.workbenchSurfaceActivation()).toMatchObject({ surfaceId: 'terminal', openStrategy: 'create_new', ensureVisible: true, terminalPayload: { workingDir: request.path } });
      expect(directoryNavigationContext.workbenchSurfaceActivation().workbenchAnchor).toBeUndefined();
      expect(directoryNavigationContext.workbenchSurfaceActivation().requestId).not.toBe(filesID);
      expect(directoryNavigationContext.openTerminalInDirectoryRequest()).toBeNull();
    } finally { dispose(); }
  });

  it('routes workbench terminal handoffs into an anchored new Terminal widget', async () => {
    desktopViewMode = 'workbench';
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { EnvAppShell } = await import('./EnvAppShell');
    const dispose = render(() => <EnvAppShell />, host);

    try {
      await flushAsync();
      await flushAsync();

      (host.querySelector('[data-testid="workbench-open-terminal"]') as HTMLButtonElement).click();
      await flushAsync();

      expect(host.querySelector('[data-testid="workbench-terminal-activation"]')?.textContent).toBe('/workspace/app|App|create_new|false|240|320');
      expect(windowOpenMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });
});
