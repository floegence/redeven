// @vitest-environment jsdom

import { render } from 'solid-js/web';
import { Show, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mapEnvFlowerSettings } from '../flower/envLocalFlowerSurfaceAdapter';
import { serializeFlowerProvider } from '../../../../../flower_ui/src/settings/modelSelection';
import { EnvSettingsPage } from './EnvSettingsPage';
import type { EnvSettingsPageContextValue } from './settings/EnvSettingsPageContext';
import { SETTINGS_GROUPS, SETTINGS_NAV_ITEMS } from './settings/settingsStructure';

const notificationMocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

const protocolMocks = vi.hoisted(() => ({
  status: vi.fn(() => 'disconnected'),
}));

const envContextMocks = vi.hoisted(() => ({
  env: Object.assign(
    () => ({
      permissions: {
        can_read: true,
        can_write: true,
        can_execute: true,
        can_admin: true,
        is_owner: true,
      },
      status: 'online',
    }),
    { state: 'ready', loading: false, error: null },
  ),
  localRuntime: vi.fn(() => null),
  settingsSeq: vi.fn(() => 0),
  debugConsoleEnabled: vi.fn(() => false),
  setDebugConsoleEnabled: vi.fn(),
  connectionOverlayVisible: vi.fn(() => false),
  connectionOverlayMessage: vi.fn(() => 'Connecting to runtime...'),
  settingsFocusSeq: vi.fn(() => 0),
  settingsFocusSection: vi.fn(() => null),
  settingsOrigin: vi.fn((): { kind: 'flower'; returnSurfaceId: 'ai' } | null => null),
  returnFromSettingsOrigin: vi.fn(),
  bumpSettingsSeq: vi.fn(),
}));

let settingsFocusSeqAccessor: () => number = () => 0;
let settingsFocusSectionAccessor: () => string | null = () => null;

const runtimeUpdateMocks = vi.hoisted(() => ({
  version: {
    latestMeta: vi.fn(() => null),
    latestMetaLoading: vi.fn(() => false),
    latestMetaError: vi.fn(() => null),
    preferredTargetVersion: vi.fn(() => ''),
    runtimeService: vi.fn(() => undefined),
    currentVersion: vi.fn(() => 'v1.0.0'),
    refetchLatestVersion: vi.fn(async () => undefined),
    refetchCurrentVersion: vi.fn<() => Promise<unknown>>(async () => null),
  },
  maintenance: {
    displayedStatus: vi.fn(() => 'online'),
    stage: vi.fn(() => ''),
    error: vi.fn(() => null),
    maintaining: vi.fn(() => false),
    isUpgrading: vi.fn(() => false),
    isRestarting: vi.fn(() => false),
    startUpgrade: vi.fn(async () => undefined),
    startRestart: vi.fn(async () => undefined),
  },
  maintenanceContext: vi.fn(() => null),
  refetchMaintenanceContext: vi.fn(async () => null),
}));

const localApiMocks = vi.hoisted(() => ({
  fetchLocalApiJSON: vi.fn<(url: string, init?: RequestInit) => Promise<any>>(async () => null),
}));

const desktopCodeWorkspaceMocks = vi.hoisted(() => ({
  prepareAvailable: vi.fn(() => true),
  prepareWorkspaceEngineWithDesktop: vi.fn<(args: any) => Promise<any>>(async () => ({ ok: true, prepared: true })),
  cancelWorkspaceEnginePreparation: vi.fn<(operationID: string, installMethod: string) => Promise<any>>(async () => ({ ok: true, cancelled: true })),
}));

const desktopSessionContextMocks = vi.hoisted(() => ({
  readSnapshot: vi.fn<() => any>(() => null),
}));

let settingsResponse: any = null;

const codeRuntimeMocks = vi.hoisted(() => ({
  fetchCodeRuntimeStatus: vi.fn<() => Promise<any>>(async () => null),
  selectCodeRuntimeVersion: vi.fn(async () => undefined),
  removeCodeRuntimeVersion: vi.fn(async () => undefined),
  cancelCodeRuntimeOperation: vi.fn(async () => undefined),
  codeRuntimeOperationNeedsAttention: vi.fn(() => false),
  codeRuntimeOperationSucceeded: vi.fn(() => false),
}));

function icon(name: string) {
  return (props: any) => <span data-icon={name} class={props.class} />;
}

vi.mock('@floegence/floe-webapp-core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@floegence/floe-webapp-core')>();
  return {
    ...actual,
    cn: (...values: any[]) => values.filter(Boolean).join(' '),
    createUIFirstSelection: (options: any) => actual.createUIFirstSelection({
      ...options,
      scheduleAfterPaint: (callback: () => void) => queueMicrotask(callback),
    }),
    useNotification: () => notificationMocks,
  };
});

vi.mock('@floegence/floe-webapp-core/icons', () => ({
  Activity: icon('Activity'),
  ArrowRight: icon('ArrowRight'),
  AlertTriangle: icon('AlertTriangle'),
  Bot: icon('Bot'),
  BugIcon: icon('BugIcon'),
  ChevronDown: icon('ChevronDown'),
  ChevronLeft: icon('ChevronLeft'),
  ChevronRight: icon('ChevronRight'),
  Code: icon('Code'),
  Cloud: icon('Cloud'),
  Copy: icon('Copy'),
  Cpu: icon('Cpu'),
  Database: icon('Database'),
  Eye: icon('Eye'),
  Filter: icon('Filter'),
  FileCode: icon('FileCode'),
  FileText: icon('FileText'),
  FolderOpen: icon('FolderOpen'),
  Globe: icon('Globe'),
  Grid3x3: icon('Grid3x3'),
  Hash: icon('Hash'),
  Home: icon('Home'),
  Image: icon('Image'),
  Key: icon('Key'),
  Layers: icon('Layers'),
  Link: icon('Link'),
  Check: icon('Check'),
  CheckCircle: icon('CheckCircle'),
  Download: icon('Download'),
  Package: icon('Package'),
  Pencil: icon('Pencil'),
  Plus: icon('Plus'),
  RefreshIcon: icon('RefreshIcon'),
  Settings: icon('Settings'),
  Search: icon('Search'),
  Shield: icon('Shield'),
  ShieldCheck: icon('ShieldCheck'),
  Sparkles: icon('Sparkles'),
  Terminal: icon('Terminal'),
  Trash: icon('Trash'),
  User: icon('User'),
  X: icon('X'),
  Zap: icon('Zap'),
}));

vi.mock('@floegence/floe-webapp-core/loading', () => ({
  LoadingOverlay: (props: any) => (props.visible ? <div>{props.message}</div> : null),
}));

vi.mock('@floegence/floe-webapp-core/layout', () => ({
  AppViewport: (props: any) => <>{props.children}</>,
  Sidebar: (props: any) => <aside>{props.children}</aside>,
  SidebarContent: (props: any) => <div>{props.children}</div>,
  SidebarItem: (props: any) => (
    <button type="button" data-settings-nav-item={props.active ? 'active' : 'inactive'} onClick={props.onClick}>
      {props.children}
    </button>
  ),
  SidebarItemList: (props: any) => <div>{props.children}</div>,
  SidebarSection: (props: any) => (
    <section>
      <div>{props.title}</div>
      {props.children}
    </section>
  ),
}));

vi.mock('@floegence/floe-webapp-core/ui', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core/ui')>(),
  createFloatingPresence: (options: { open: () => boolean }) => ({
    mounted: () => Boolean(options.open()),
    exiting: () => false,
    state: () => (options.open() ? 'entered' : 'exited'),
  }),
  Button: (props: any) => (
    <button type="button" aria-label={props['aria-label']} onClick={props.onClick} disabled={props.disabled}>
      {props.children}
    </button>
  ),
  Checkbox: (props: any) => (
    <label>
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(event) => props.onChange?.((event.currentTarget as HTMLInputElement).checked)}
        disabled={props.disabled}
      />
      {props.label}
    </label>
  ),
  ConfirmDialog: (props: any) => <Show when={props.open}><div role="dialog"><h2>{props.title}</h2>{props.children}<button onClick={props.onConfirm} disabled={props.loading}>{props.confirmText}</button></div></Show>,
  Dialog: () => null,
  // Forward the attributes the page relies on (accessible name, search type),
  // so the double matches the floe field's real contract instead of only its value.
  Input: (props: any) => <input type={props.type} aria-label={props['aria-label']} value={props.value} onInput={props.onInput} placeholder={props.placeholder} disabled={props.disabled} />,
  Select: (props: any) => (
    <select value={props.value} onChange={(event) => { const value = (event.currentTarget as HTMLSelectElement).value; props.onChange?.(value); props.onOptionSelect?.(props.options.find((option: { value: string }) => option.value === value)); }} disabled={props.disabled}>
      {(props.options ?? []).map((option: any) => (
        <option value={option.value}>{option.label}</option>
      ))}
    </select>
  ),
}));

vi.mock('../primitives/EnvAppModal', () => ({
  ConfirmDialog: (props: any) => <Show when={props.open}><div role="dialog"><h2>{props.title}</h2>{props.children}<button onClick={props.onConfirm}>{props.confirmText}</button></div></Show>,
  Dialog: () => null,
}));

vi.mock('@floegence/floe-webapp-protocol', () => ({
  useProtocol: () => ({
    status: protocolMocks.status,
  }),
}));

vi.mock('../maintenance/RuntimeUpdateContext', () => ({
  useRuntimeUpdateContext: () => runtimeUpdateMocks,
}));

vi.mock('../maintenance/agentUpgradeState', () => ({
  resolveAgentUpgradeState: () => ({
    allowsUpgradeAction: true,
    requiresTargetVersion: true,
    message: '',
    policy: 'local',
    releasePageURL: '',
    actionLabel: 'Update Redeven',
    actionMethod: 'manual',
  }),
}));

vi.mock('../maintenance/shared', () => ({
  formatAgentStatusLabel: (status: string) => status,
  formatUnknownError: (error: unknown) => (error instanceof Error ? error.message : String(error ?? '')),
}));

vi.mock('../services/localApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../services/localApi')>(),
  fetchLocalApiJSON: localApiMocks.fetchLocalApiJSON,
}));

vi.mock('../services/desktopCodeWorkspaceBridge', () => ({
  desktopCodeWorkspacePrepareAvailable: desktopCodeWorkspaceMocks.prepareAvailable,
}));

vi.mock('../services/browserEditorSetup', () => ({
  browserEditorRuntimeOperationAbsenceConfirmed: () => true,
  cancelBrowserEditorSetup: desktopCodeWorkspaceMocks.cancelWorkspaceEnginePreparation,
  createBrowserEditorSetupOrchestration: (options: any) => {
    const controller = new AbortController();
    let operation = { operationID: options.operationID, installMethod: options.installMethod };
    let operationObserved = false;
    let localProgress: any = null;
    let runtimeStatus: any = null;
    let cancelled = false;
    const snapshot = () => ({
      requestedOperation: { operationID: options.operationID, installMethod: options.installMethod },
      operation,
      operationObserved,
      phase: 'submitting',
      localProgress,
      runtimeStatus,
      result: null,
    });
    return {
      snapshot,
      isCancellationRequested: () => cancelled,
      run: async () => {
        const result = await desktopCodeWorkspaceMocks.prepareWorkspaceEngineWithDesktop({
          status: options.status,
          operationID: options.operationID,
          installMethod: options.installMethod,
          signal: controller.signal,
          onProgress: (progress: any) => {
            localProgress = progress;
            options.onSnapshot?.(snapshot());
          },
          onOperationObserved: (identity: any) => {
            operation = identity;
            operationObserved = true;
            localProgress = null;
            options.onSnapshot?.(snapshot());
          },
          onRuntimeStatus: (status: any) => {
            runtimeStatus = status;
            options.onSnapshot?.(snapshot());
          },
        });
        if (result.state) return result;
        if (!result.ok || !result.prepared) throw new Error(result.message);
        return { state: 'succeeded', ...result };
      },
      cancel: async () => {
        cancelled = true;
        controller.abort();
        await desktopCodeWorkspaceMocks.cancelWorkspaceEnginePreparation(operation.operationID, operation.installMethod);
      },
    };
  },
  defaultBrowserEditorInstallMethod: () => (desktopCodeWorkspaceMocks.prepareAvailable() ? 'desktop_transfer' : 'remote_download'),
  prepareBrowserEditorSetup: desktopCodeWorkspaceMocks.prepareWorkspaceEngineWithDesktop,
}));

vi.mock('../services/desktopSessionContext', () => ({
  readDesktopSessionContextSnapshot: desktopSessionContextMocks.readSnapshot,
}));

vi.mock('../services/codeRuntimeApi', () => ({
  fetchCodeRuntimeStatus: codeRuntimeMocks.fetchCodeRuntimeStatus,
  selectCodeRuntimeVersion: codeRuntimeMocks.selectCodeRuntimeVersion,
  removeCodeRuntimeVersion: codeRuntimeMocks.removeCodeRuntimeVersion,
  cancelCodeRuntimeOperation: codeRuntimeMocks.cancelCodeRuntimeOperation,
  codeRuntimeOperationNeedsAttention: codeRuntimeMocks.codeRuntimeOperationNeedsAttention,
  codeRuntimeOperationSucceeded: codeRuntimeMocks.codeRuntimeOperationSucceeded,
}));

vi.mock('../icons/FlowerIcon', () => ({
  FlowerIcon: icon('FlowerIcon'),
}));

vi.mock('./EnvContext', () => ({
  useEnvContext: () => ({
    env: envContextMocks.env,
    localRuntime: envContextMocks.localRuntime,
    settingsSeq: envContextMocks.settingsSeq,
    debugConsoleEnabled: envContextMocks.debugConsoleEnabled,
    setDebugConsoleEnabled: envContextMocks.setDebugConsoleEnabled,
    connectionOverlayVisible: envContextMocks.connectionOverlayVisible,
    connectionOverlayMessage: envContextMocks.connectionOverlayMessage,
    settingsFocusSeq: envContextMocks.settingsFocusSeq,
    settingsFocusSection: envContextMocks.settingsFocusSection,
    settingsOrigin: envContextMocks.settingsOrigin,
    returnFromSettingsOrigin: envContextMocks.returnFromSettingsOrigin,
    bumpSettingsSeq: envContextMocks.bumpSettingsSeq,
    createSettingsFlowerAdapter: async () => {
      const loadSettings = async () => mapEnvFlowerSettings(await localApiMocks.fetchLocalApiJSON('/_redeven_proxy/api/settings', { method: 'GET' }) ?? { ai: null } as any);
      return { loadSettings, canMutate: true,
        saveDefaultPermission: async (permission_type: string) => {
          const response = await localApiMocks.fetchLocalApiJSON('/_redeven_proxy/api/ai/default_permission', { method: 'PUT', body: JSON.stringify({ permission_type }) }) as any;
          return mapEnvFlowerSettings(response.settings);
        },
        saveModelProfile: async (draft: any) => {
          await localApiMocks.fetchLocalApiJSON('/_redeven_proxy/api/ai/provider_bundle', { method: 'PUT', body: JSON.stringify({ model_profile: { ...draft.model_profile, providers: draft.model_profile.providers.map(serializeFlowerProvider) } }) });
          return loadSettings();
        },
      };
    },
  }),
}));

vi.mock('./EnvDebugConsoleSettingsPanel', () => ({
  EnvDebugConsoleSettingsPanel: () => <div>Debug Console Panel</div>,
}));

vi.mock('../../../../../flower_ui/src/settings/FlowerProviderDialog', () => ({
  FlowerProviderDialog: (props: any) => (
    <div
      data-testid="ai-provider-dialog"
      data-open={props.open ? 'true' : 'false'}
      data-provider-key-set={props.keyConfigured ? 'true' : 'false'}
      data-web-search-key-set={props.webSearchKeyConfigured ? 'true' : 'false'}
    >
      <span>{props.error}</span>
      <button type="button" onClick={() => props.onConfirm(props.provider)} disabled={!props.open || props.disabled || props.saving}>
        Confirm provider
      </button>
    </div>
  ),
}));

vi.mock('./settings/CodeRuntimeSettingsCard', () => ({
  CodeRuntimeSettingsCard: (props: any) => (
    <section data-settings-card="Browser Editor">
      <div>Browser Editor</div>
      <div>{props.localPrepareFailure?.message}</div>
      <div data-testid="browser-editor-install-method">{props.installMethod}</div>
      <button type="button" onClick={() => props.onInstallMethodChange('remote_download')} disabled={props.actionLoading}>
        Use environment download
      </button>
      <button type="button" onClick={props.onPrepare} disabled={props.actionLoading}>
        Update browser editor
      </button>
      <Show when={props.status?.operation?.state === 'running'}>
        <button type="button" onClick={props.onCancel} disabled={props.cancelLoading}>
          Cancel runtime operation
        </button>
      </Show>
    </section>
  ),
}));

vi.mock('./settings/PermissionPolicyTables', () => ({
  PermissionMatrixTable: () => <div>Permission Matrix</div>,
  PermissionRuleTable: () => <div>Permission Rules</div>,
}));


vi.mock('./settings/SettingsPrimitives', () => ({
  AutoSaveIndicator: () => <span>Auto-save</span>,
  CodeBadge: (props: any) => <code>{props.children}</code>,
  CompactField: (props: any) => (
    <label>
      <span>{props.label}</span>
      {props.children}
    </label>
  ),
  CopyButton: (props: any) => <button type="button" data-copy-value={props.value}>Copy</button>,
  DotIndicator: (props: any) => <span data-dot-indicator={props.active ? 'active' : 'inactive'}>{props.label}</span>,
  FieldLabel: (props: any) => <label>{props.children}</label>,
  InfoRow: (props: any) => (
    <div>
      <span>{props.label}</span>
      <span>{props.children}</span>
      {props.actions}
    </div>
  ),
  JSONEditor: (props: any) => <textarea value={props.value} />,
  SectionGroup: (props: any) => (
    <section data-settings-group={props.groupId}>
      <h2>{props.title}</h2>
      {props.children}
    </section>
  ),
  SettingsCard: (props: any) => (
    <section data-settings-card={props.title}>
      <h3>{props.title}</h3>
      <span>{props.badge}</span>
      <p>{props.description}</p>
      {props.actions}
      {props.children}
    </section>
  ),
  SettingsSection: (props: any) => (
    <section data-settings-card={props.title}>
      <h3>{props.title}</h3>
      <span>{props.badge}</span>
      <p>{props.description}</p>
      {props.actions}
      {props.children}
    </section>
  ),
  SettingsKeyValueTable: (props: any) => (
    <div>
      {(props.rows ?? []).map((row: any) => (
        <div>
          <span>{row.label}</span>
          <span>{row.value}</span>
          <span>{row.note}</span>
        </div>
      ))}
    </div>
  ),
  SettingsList: (props: any) => <div>{props.children}</div>,
  SettingsPill: (props: any) => <span>{props.children}</span>,
  SettingRow: (props: any) => (
    <div>
      <div>{props.title}</div>
      <div>{props.description}</div>
      <div>{props.control}</div>
      <div>{props.children}</div>
    </div>
  ),
  SettingsTable: (props: any) => <table>{props.children}</table>,
  SettingsTableBody: (props: any) => <tbody>{props.children}</tbody>,
  SettingsTableCell: (props: any) => <td>{props.children}</td>,
  SettingsTableHead: (props: any) => <thead>{props.children}</thead>,
  SettingsTableHeaderCell: (props: any) => <th>{props.children}</th>,
  SettingsTableHeaderRow: (props: any) => <tr>{props.children}</tr>,
  SettingsTableRow: (props: any) => <tr>{props.children}</tr>,
  SubSectionHeader: (props: any) => (
    <div>
      <div>{props.title}</div>
      <div>{props.description}</div>
      {props.actions}
    </div>
  ),
  ViewToggle: () => <div>View Toggle</div>,
}));

function flushPage(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function nextMicrotask(): Promise<void> {
  return new Promise((resolve) => queueMicrotask(resolve));
}

async function openSettingsSection(host: HTMLElement, section: string): Promise<void> {
  const button = host.querySelector(`[data-settings-nav-item="${section}"]`) as HTMLButtonElement | null;
  expect(button).toBeTruthy();
  button?.click();
  await flushPage();
}

describe('EnvSettingsPage', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    protocolMocks.status.mockReturnValue('disconnected');
    settingsResponse = null;
    settingsFocusSeqAccessor = () => 0;
    settingsFocusSectionAccessor = () => null;
    envContextMocks.settingsFocusSeq.mockImplementation(() => settingsFocusSeqAccessor());
    envContextMocks.settingsFocusSection.mockImplementation(() => settingsFocusSectionAccessor() as any);
    envContextMocks.settingsOrigin.mockReturnValue(null);
    envContextMocks.returnFromSettingsOrigin.mockReset();
    desktopCodeWorkspaceMocks.prepareAvailable.mockReset();
    desktopCodeWorkspaceMocks.prepareAvailable.mockReturnValue(true);
    desktopCodeWorkspaceMocks.prepareWorkspaceEngineWithDesktop.mockReset();
    desktopCodeWorkspaceMocks.cancelWorkspaceEnginePreparation.mockReset();
    desktopCodeWorkspaceMocks.cancelWorkspaceEnginePreparation.mockResolvedValue({ ok: true, cancelled: true });
    desktopSessionContextMocks.readSnapshot.mockReset();
    desktopSessionContextMocks.readSnapshot.mockReturnValue(null);
    host = document.createElement('div');
    document.body.appendChild(host);
    (localApiMocks.fetchLocalApiJSON as any).mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/settings') {
        return structuredClone(settingsResponse);
      }
      return null;
    });
  });

  afterEach(() => {
    host.remove();
  });

  it('confirms runtime restart before delegating to the shared maintenance controller', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = { config_path: '/tmp/config.json', connection: {}, runtime: {} };
    render(() => <EnvSettingsPage initialSection="agent" />, host);
    await flushPage();
    const restart = [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Restart');
    restart?.click();
    expect(runtimeUpdateMocks.maintenance.startRestart).not.toHaveBeenCalled();
    expect(runtimeUpdateMocks.version.refetchCurrentVersion).toHaveBeenCalledTimes(2);
    await flushPage();
    const confirm = host.querySelector('[role="dialog"] button') as HTMLButtonElement | null;
    expect(confirm).not.toBeNull();
    confirm?.click();
    await flushPage();
    expect(runtimeUpdateMocks.maintenance.startRestart).toHaveBeenCalledTimes(1);
  });

  it('requires a valid upgrade target and confirms before delegating the selected version', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = { config_path: '/tmp/config.json', connection: {}, runtime: {} };
    render(() => <EnvSettingsPage initialSection="agent" />, host);
    await flushPage();
    const upgrade = [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Update Redeven')!;
    expect(upgrade.disabled).toBe(true);
    const target = host.querySelector('input[placeholder="v1.2.3"]') as HTMLInputElement;
    target.value = 'latest'; target.dispatchEvent(new Event('input', { bubbles: true }));
    expect(upgrade.disabled).toBe(true);
    target.value = 'v1.2.4'; target.dispatchEvent(new Event('input', { bubbles: true }));
    expect(upgrade.disabled).toBe(false);
    upgrade.click();
    expect(runtimeUpdateMocks.maintenance.startUpgrade).not.toHaveBeenCalled();
    expect(runtimeUpdateMocks.version.refetchCurrentVersion).toHaveBeenCalledTimes(2);
    await flushPage();
    (host.querySelector('[role="dialog"] button') as HTMLButtonElement).click();
    await flushPage();
    expect(runtimeUpdateMocks.maintenance.startUpgrade).toHaveBeenCalledWith('v1.2.4');
  });

  it('renders the settings information architecture metadata and navigable sidebar', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = { config_path: 'config.json', connection: {}, runtime: {} };
    render(() => <EnvSettingsPage />, host);
    await flushPage();

    const groupTitles = SETTINGS_GROUPS.map((group) => group.title);
    expect(groupTitles).toEqual([
      'Preferences', 'Environment & tools', 'Apps & services', 'Flower', 'Access control', 'Storage & diagnostics',
    ]);

    const navLabels = SETTINGS_NAV_ITEMS.map((item) => item.label);
    expect(navLabels).toEqual([
      'Appearance & Language', 'Terminal', 'Connection', 'Runtime Status', 'Shell & Workspace', 'Codespaces & Tooling',
      'Host apps & desktop', 'Containers', 'Services', 'App connections',
      'Models', 'Providers', 'Permissions', 'Browser and desktop', 'Extensions', 'Permission Policy',
      'Storage', 'Flower diagnostics', 'Config File', 'Logging', 'Debug Console',
    ]);
    const renderedIDs = Array.from(host.querySelectorAll('[data-settings-nav-item]')).map(node => node.getAttribute('data-settings-nav-item'));
    expect(renderedIDs).toEqual(SETTINGS_GROUPS.flatMap(group => group.sections));
    expect(host.querySelector('[data-settings-nav-item="terminal"]')?.textContent).toBe('Terminal');
    expect(host.querySelector('[data-settings-nav-item="applications"]')?.textContent).toBe('Host apps & desktop');
    expect(host.querySelector('[data-settings-nav-item="containers"]')?.textContent).toBe('Containers');
    expect(host.querySelector('[data-settings-nav-item="appearance"]')?.getAttribute('aria-current')).toBe('page');
    expect(host.querySelector('[data-settings-nav-item="connection"]')?.hasAttribute('aria-current')).toBe(false);
    const settingsSidebar = host.querySelector('.floe-settings-layout__sidebar');
    expect(settingsSidebar?.querySelector('nav')?.getAttribute('aria-label')).toBe('Settings');
    expect(settingsSidebar?.querySelector('input')?.getAttribute('aria-label')).toBe('Search settings');

    expect(host.querySelector('[data-settings-card="Config File"]')).toBeNull();
    expect(host.textContent).not.toContain('Language preference');
    expect(host.textContent).not.toContain('System default');

    const diagnosticsGroup = host.querySelector('[data-settings-group="diagnostics"]');
    expect(diagnosticsGroup?.querySelector('[data-settings-nav-item="config"]')).not.toBeNull();
    expect(diagnosticsGroup?.querySelector('[data-settings-nav-item="logging"]')).not.toBeNull();
    expect(diagnosticsGroup?.querySelector('[data-settings-nav-item="debug_console"]')).not.toBeNull();

    const runtimeGroup = host.querySelector('[data-settings-group="runtime_configuration"]');
    expect(runtimeGroup?.querySelector('[data-settings-nav-item="debug_console"]')).toBeNull();
    expect(runtimeGroup?.querySelector('[data-settings-nav-item="runtime"]')).not.toBeNull();
    expect(runtimeGroup?.querySelector('[data-settings-nav-item="codespaces"]')).not.toBeNull();

    const responsiveBody = host.querySelector('.redeven-settings-body');
    expect(responsiveBody?.classList.contains('floe-settings-layout')).toBe(true);
    expect(responsiveBody?.querySelector('.floe-settings-layout__mobile')).toBeNull();
    expect(host.querySelector('.redeven-settings-header select')).not.toBeNull();
    expect(runtimeGroup?.querySelector('[data-settings-nav-item="logging"]')).toBeNull();

    const aiGroup = host.querySelector('[data-settings-group="ai_configuration"]');
    const aiGroupSections = Array.from(aiGroup?.querySelectorAll('[data-settings-nav-item]') ?? []).map((node) => node.getAttribute('data-settings-nav-item'));
    expect(aiGroupSections).toEqual(['ai', 'flower_providers', 'flower_permissions', 'browser', 'extensions']);
    expect(aiGroup?.querySelector('[data-settings-nav-item="browser"]')?.textContent).toBe('Browser and desktop');
    expect(runtimeGroup?.querySelector('[data-settings-nav-item="browser"]')).toBeNull();
    expect(host.querySelector('[data-settings-group="apps"] [data-settings-nav-item="apps"]')).not.toBeNull();

    await openSettingsSection(host, 'debug_console');
    expect(host.querySelector('[data-settings-card="Debug Console"]')).toBeTruthy();

    await openSettingsSection(host, 'codespaces');
    expect(host.querySelector('[data-settings-card="Browser Editor"]')).toBeTruthy();
    expect(host.querySelector('[data-settings-nav-item="codespaces"]')?.getAttribute('aria-current')).toBe('page');
    expect(host.querySelector('[data-settings-nav-item="config"]')?.hasAttribute('aria-current')).toBe(false);
  });

  it('keeps the browser category selected when its disabled deep link opens', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = { config_path: 'config.json', connection: {}, runtime: {}, ai: {computer_use_enabled: false} };
    render(() => <EnvSettingsPage initialSection="browser" />, host);
    await flushPage();
    expect(host.querySelector('[data-settings-nav-item="browser"]')?.getAttribute('aria-current')).toBe('page');
  });

  it('opens unified Settings on Appearance by default', async () => {
    render(() => <EnvSettingsPage />, host);
    await flushPage();

    expect(host.querySelector('[data-settings-nav-item="appearance"]')?.getAttribute('aria-current')).toBe('page');
  });

  it('shows the connection as a concise read-only information panel', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = {
      config_path: '/tmp/config.json',
      connection: {
        access_point_origin: 'https://console.example.com',
        environment_id: 'env_current',
        agent_instance_id: 'ai_runtime_123',
        direct: {
          artifact_provisioned: true,
          expires_at_unix_s: 1893456000,
        },
      },
      runtime: { agent_home_dir: '/workspace', shell: '/bin/zsh' },
      logging: { log_format: 'plain', log_level: 'info' },
      codespaces: { code_server_port_min: 0, code_server_port_max: 0 },
      permission_policy: null,
      ai: null,
    };

    render(() => <EnvSettingsPage />, host);
    await flushPage();

    const connectionNav = Array.from(host.querySelectorAll('button'))
      .find((node) => node.textContent?.trim() === 'Connection');
    expect(connectionNav).toBeTruthy();

    await openSettingsSection(host, 'connection');

    const connectionCard = host.querySelector('[data-settings-card="Connection"]');
    expect(connectionCard).toBeTruthy();
    expect(connectionCard?.querySelectorAll('input, textarea, select, [contenteditable="true"]')).toHaveLength(0);
    expect(connectionCard?.textContent).toContain('Connected');
    expect(connectionCard?.textContent).toContain('Provisioned');
    expect(connectionCard?.textContent).toContain('Environment ID');
    expect(connectionCard?.textContent).toContain('env_current');
    expect(connectionCard?.textContent).toContain('Connection service address');
    expect(connectionCard?.textContent).toContain('https://console.example.com');
    expect(connectionCard?.textContent).toContain('Instance ID');
    expect(connectionCard?.textContent).toContain('ai_runtime_123');
    expect(connectionCard?.textContent).toContain('Security key');
    expect(connectionCard?.textContent).toContain('Connection management');
    expect(connectionCard?.textContent).toContain('Manage environments, gateways and SSH connections in Redeven Desktop.');
    expect(connectionCard?.textContent).not.toContain('Connection details managed by the Control Plane');
    expect(connectionCard?.textContent).not.toContain('This is not a connection settings form');
    expect(connectionCard?.textContent).not.toContain('Generated automatically');
    expect(connectionCard?.textContent).not.toContain('Where this connection comes from');
    expect(connectionCard?.textContent).not.toContain('Redeven connection service');
    expect(connectionCard?.textContent).not.toContain('E2EE PSK');
    expect(connectionCard?.textContent).not.toContain('WebSocket URL');
    expect(connectionCard?.textContent).not.toContain('Direct Suite');
    expect(connectionCard?.textContent).not.toContain('Channel ID');

    const details = connectionCard?.querySelector<HTMLDetailsElement>('details');
    expect(details?.open).toBe(false);
    expect(details?.textContent).toContain('env_current');
    details?.querySelector('summary')?.click();
    await flushPage();

    expect(connectionCard?.textContent).toContain('Key initialization expires at');
    expect(connectionCard?.querySelector('time')?.dateTime).toBe('2030-01-01T00:00:00.000Z');
    expect(connectionCard?.querySelector('time')?.textContent).toContain('Valid');
    expect(connectionCard?.textContent).not.toContain('1893456000');
    expect(connectionCard?.querySelector('[data-copy-value="1893456000"]')).not.toBeNull();
    expect(connectionCard?.textContent).not.toContain('Channel ID');
    expect(connectionCard?.textContent).not.toContain('WebSocket URL');
    expect(connectionCard?.textContent).not.toContain('Direct Suite');
  });

  it('can render with an existing settings provider context instead of shadowing it', async () => {
    render(() => (
      <EnvSettingsPage panels={{ ai: () => <div data-settings-card="Flower" /> }}
        context={{
          env: {
            settingsOrigin: () => null,
            returnFromSettingsOrigin: vi.fn(),
          } as unknown as EnvSettingsPageContextValue['env'],
          protocol: {} as EnvSettingsPageContextValue['protocol'],
          notify: {} as EnvSettingsPageContextValue['notify'],
          runtimeUpdate: {} as EnvSettingsPageContextValue['runtimeUpdate'],
          settings: Object.assign(() => null, { loading: false, error: null, state: 'ready' }) as EnvSettingsPageContextValue['settings'],
          refreshSettings: async () => undefined,
          mutateSettings: () => undefined,
          saveSettings: async () => ({ settings: null, aiUpdate: null }) as any,
          saveDefaultAIPermission: async () => ({ settings: null, aiUpdate: null }) as any,
          codeRuntimeStatus: Object.assign(() => null, { loading: false, error: null, state: 'ready' }) as EnvSettingsPageContextValue['codeRuntimeStatus'],
          refreshCodeRuntimeStatus: () => undefined,
          codeRuntimeInstallMethod: () => 'desktop_transfer' as const,
          setCodeRuntimeInstallMethod: () => undefined,
          desktopCodeRuntimeTransferAvailable: () => true,
          canInteract: () => true,
          canAdmin: () => true,
          activeSection: () => 'ai',
          setActiveSection: vi.fn(),
          latestVersion: () => null,
          latestVersionLoading: () => false,
          latestVersionError: () => null,
          maintenanceContext: () => null,
          upgradeState: () => null,
          displayedStatus: () => 'online',
          maintenanceStage: () => '',
          maintenanceError: () => null,
          maintaining: () => false,
          isUpgrading: () => false,
          isRestarting: () => false,
          runtimeService: () => null,
          workloadLoading: () => false,
          workloadSample: () => null,
          refreshWorkload: async () => undefined,
          runtimeDesktopModelSourceBinding: () => null,
          statusLabel: () => 'Online',
          targetVersionInput: () => '',
          setTargetVersionInput: vi.fn(),
          targetUpgradeVersion: () => '',
          targetUpgradeVersionValid: () => false,
          canStartRestart: () => false,
          canStartUpgrade: () => false,
          startRestart: async () => undefined,
          startUpgrade: async () => undefined,
          refreshSettingsPage: async () => undefined,
          codeRuntimeActionLoading: () => false,
          codeRuntimeCancelLoading: () => false,
          codeRuntimeSelectionLoadingVersion: () => null,
          codeRuntimeRemoveVersionLoading: () => null,
          codeRuntimeLocalPrepareFailure: () => null,
          codeRuntimeLocalPrepareCancelled: () => false,
          codeRuntimePrepareProgress: () => null,
          canManageCodeRuntime: () => false,
          prepareManagedCodeRuntime: () => undefined,
          cancelManagedCodeRuntimeOperation: () => undefined,
          selectManagedCodeRuntimeVersion: () => undefined,
          removeManagedCodeRuntimeVersion: () => undefined,
          showLoadingCurtain: () => undefined,
          hideLoadingCurtain: () => undefined,
        }}
      />
    ), host);
    await flushPage();

    expect(host.querySelector('.flower-settings-surface, [data-settings-card="Flower"]')).toBeTruthy();
    expect(localApiMocks.fetchLocalApiJSON).not.toHaveBeenCalledWith('/_redeven_proxy/api/settings', { method: 'GET' });
  });

  it('shows an icon-only back to Flower only for settings opened from Flower', async () => {
    envContextMocks.settingsOrigin.mockReturnValue({ kind: 'flower', returnSurfaceId: 'ai' });

    render(() => <EnvSettingsPage initialSection="ai" />, host);
    await flushPage();

    const back = host.querySelector('button[aria-label="Back to Flower"]') as HTMLButtonElement | null;
    expect(back).toBeTruthy();
    expect(back?.textContent?.trim()).toBe('');

    back?.click();
    expect(envContextMocks.returnFromSettingsOrigin).toHaveBeenCalledTimes(1);

    host.innerHTML = '';
    envContextMocks.settingsOrigin.mockReturnValue(null);
    render(() => <EnvSettingsPage initialSection="ai" />, host);
    await flushPage();

    expect(host.querySelector('button[aria-label="Back to Flower"]')).toBeNull();
  });

  it('honors the shell focus request for a Runtime Settings section', async () => {
    const [focusSeq, setFocusSeq] = createSignal(1);
    const [focusSection] = createSignal('agent');
    settingsFocusSeqAccessor = focusSeq;
    settingsFocusSectionAccessor = focusSection;

    render(() => <EnvSettingsPage />, host);
    await flushPage();

    await openSettingsSection(host, 'codespaces');
    expect(host.querySelector('[data-settings-card="Codespaces Ports"]')).toBeTruthy();

    setFocusSeq(2);
    await flushPage();

    expect(host.querySelector('[data-settings-card="Runtime Status"]')).toBeTruthy();
  });

  it('renders Runtime Service identity and live-work rows in Runtime Status', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = { config_path: '/tmp/config.json', connection: {}, runtime: {} };
    runtimeUpdateMocks.version.refetchCurrentVersion.mockImplementationOnce(async () => ({ runtimeService: runtimeUpdateMocks.version.runtimeService() }));
    (runtimeUpdateMocks.version.runtimeService as any).mockReturnValue({
      runtimeVersion: 'v1.4.2',
      runtimeCommit: 'abc123',
      runtimeBuildTime: '2026-05-02T00:00:00Z',
      protocolVersion: 'redeven-runtime-v2',
      effectiveRunMode: 'hybrid',
      remoteEnabled: true,
      compatibility: 'restart_recommended',
      compatibilityMessage: 'Restart when your work is idle.',
      activeWorkload: {
        terminalCount: 3,
        sessionCount: 2,
        taskCount: 1,
        portForwardCount: 4,
      },
      capabilities: {
        desktopModelSource: {
          supported: true,
          bindMethod: 'runtime_control_v2',
        },
      },
      bindings: {
        desktopModelSource: {
          state: 'bound',
          sessionId: 'desktop-session',
          modelCount: 2,
        },
      },
    });

    render(() => <EnvSettingsPage />, host);
    await flushPage();
    await openSettingsSection(host, 'agent');

    const runtimeStatus = host.querySelector('[data-settings-card="Runtime Status"]');
    expect(runtimeStatus?.textContent).not.toContain('Service owner');
    expect(runtimeStatus?.textContent).toContain('Maintenance authority');
    expect(runtimeStatus?.textContent).toContain('Runtime RPC');
    expect(runtimeStatus?.textContent).toContain('Compatibility');
    expect(runtimeStatus?.textContent).toContain('Restart recommended');
    expect(runtimeStatus?.textContent).toContain('Restart when your work is idle.');
    expect(runtimeStatus?.textContent).toContain('Active work');
    expect(runtimeStatus?.textContent).toContain('3 terminals, 2 sessions, 1 task, 4 web services');
    expect(runtimeStatus?.textContent).toContain('Runtime protocol');
    expect(runtimeStatus?.textContent).toContain('redeven-runtime-v2');
    expect(runtimeStatus?.textContent).toContain('Desktop model source');
    expect(runtimeStatus?.textContent).toContain('Bound');
    expect(runtimeUpdateMocks.version.refetchCurrentVersion).toHaveBeenCalledOnce();
    runtimeUpdateMocks.version.refetchCurrentVersion.mockResolvedValueOnce(null);
    const restart = [...host.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Restart');
    restart?.click();
    await flushPage();
    expect(host.querySelector('[role=dialog]')?.textContent).toContain('Unknown');
    expect(host.querySelector('[role=dialog]')?.textContent).not.toContain('3 terminals');
  });

  it('keeps remote provider settings visible for Desktop model source sessions', async () => {
    protocolMocks.status.mockReturnValue('connected');
    desktopSessionContextMocks.readSnapshot.mockReturnValue({
      local_environment_id: 'local-env',
      renderer_storage_scope_id: 'scope',
      target_kind: 'ssh_environment',
      target_route: 'remote_desktop',
      session_source: 'ssh_environment',
    });
    settingsResponse = {
      ai: {
        current_model_id: 'remote/gpt-5.4',
        providers: [{
          id: 'remote',
          name: 'Remote Provider',
          type: 'openai',
          models: [{ model_name: 'gpt-5.4' }],
        }],
      },
      ai_runtime: {
        desktop_model_source: {
          binding_state: 'bound',
          connected: true,
          available: true,
          model_source: 'desktop_local_environment',
          model_count: 2,
          missing_key_provider_ids: [],
        },
      },
    };

    render(() => <EnvSettingsPage />, host);
    await openSettingsSection(host, 'ai');
    await vi.waitFor(() => {
      expect(host.querySelector('.flower-settings-surface, [data-settings-card="Flower"]')).toBeTruthy();
    });

    const flowerCard = host.querySelector('.flower-settings-surface, [data-settings-card="Flower"]');
    await vi.waitFor(() => expect(flowerCard?.textContent).toContain('gpt-5.4'));
    expect(flowerCard?.textContent).not.toContain('Add provider');
    await openSettingsSection(host, 'flower_providers');
    await vi.waitFor(() => expect(flowerCard?.textContent).toContain('Add provider'));
    expect(flowerCard?.querySelectorAll('[role="radio"]')).toHaveLength(0);
    await openSettingsSection(host, 'flower_permissions');
    await vi.waitFor(() => expect(flowerCard?.querySelectorAll('[role="radio"]')).toHaveLength(5));
    expect(flowerCard?.textContent).not.toContain('Local AI Profile on this Mac');
  });

  it('saves the default Flower permission when no model profile is configured', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = {
      config_path: '/tmp/config.json',
      connection: { access_point_origin: '', environment_id: '', agent_instance_id: '', direct: { artifact_provisioned: false, expires_at_unix_s: 0 } },
      runtime: { agent_home_dir: '/workspace', shell: '/bin/zsh' },
      logging: { log_format: 'plain', log_level: 'info' },
      codespaces: { code_server_port_min: 0, code_server_port_max: 0 },
      permission_policy: null,
      ai: null,
      ai_runtime: { remote_configured: false },
    };
    const permissionBodies: unknown[] = [];
    (localApiMocks.fetchLocalApiJSON as any).mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings') return structuredClone(settingsResponse);
      if (url === '/_redeven_proxy/api/ai/default_permission') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        permissionBodies.push(body);
        settingsResponse = {
          ...settingsResponse,
          ai: { permission_type: body.permission_type },
        };
        return { settings: structuredClone(settingsResponse), ai_update: { apply_scope: 'future_threads' } };
      }
      throw new Error(`unexpected local API request: ${url}`);
    });

    render(() => <EnvSettingsPage />, host);
    await openSettingsSection(host, 'flower_permissions');
    await vi.waitFor(() => expect(host.querySelector('.flower-settings-surface, [data-settings-card="Flower"]')).toBeTruthy());

    const readonly = host.querySelectorAll<HTMLButtonElement>('[role="radio"]')[0];
    expect(readonly).toBeTruthy();
    readonly.click();

    await vi.waitFor(() => expect(permissionBodies).toEqual([{ permission_type: 'readonly' }]), { timeout: 2000 });
    expect(host.textContent).not.toContain('missing providers');
    expect(localApiMocks.fetchLocalApiJSON).not.toHaveBeenCalledWith(
      '/_redeven_proxy/api/ai/provider_bundle',
      expect.anything(),
    );
  });

  it('moves Flower permission radio focus with arrow keys', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = {
      config_path: '/tmp/config.json',
      runtime: { agent_home_dir: '/workspace', shell: '/bin/zsh' },
      logging: { log_format: 'plain', log_level: 'info' },
      codespaces: { code_server_port_min: 0, code_server_port_max: 0 },
      permission_policy: null,
      ai: {
        current_model_id: 'openai/gpt-5.2-mini',
        permission_type: 'approval_required',
        providers: [{
          id: 'openai',
          name: 'OpenAI',
          type: 'openai',
          base_url: 'https://api.openai.com/v1',
          models: [{ model_name: 'gpt-5.2-mini', context_window: 400000, input_modalities: ['text'] }],
        }],
      },
      ai_secrets: {
        provider_api_key_set: { openai: true },
        web_search_provider_api_key_set: { openai: false },
      },
    };

    render(() => <EnvSettingsPage />, host);
    await openSettingsSection(host, 'flower_permissions');
    await vi.waitFor(() => {
      expect(host.querySelector('.flower-settings-surface, [data-settings-card="Flower"]')).toBeTruthy();
    });

    const radios = () => Array.from(host.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    expect(radios().map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false', 'false']);

    radios()[1]?.focus();
    expect(document.activeElement).toBe(radios()[1]);

    radios()[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await nextMicrotask();
    expect(document.activeElement).toBe(radios()[2]);
    expect(radios().map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true', 'false', 'false']);

    radios()[2]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await nextMicrotask();
    expect(document.activeElement).toBe(radios()[1]);
    expect(radios().map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false', 'false']);
  });

  it('notifies the app settings revision after saving a Flower provider bundle', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = {
      config_path: '/tmp/config.json',
      runtime: { agent_home_dir: '/workspace', shell: '/bin/zsh' },
      logging: { log_format: 'plain', log_level: 'info' },
      codespaces: { code_server_port_min: 0, code_server_port_max: 0 },
      permission_policy: null,
      ai: {
        current_model_id: 'openai/gpt-5.2-mini',
        providers: [
          {
            id: 'openai',
            name: 'OpenAI',
            type: 'openai',
            base_url: 'https://api.openai.com/v1',
            models: [
              {
                model_name: 'gpt-5.2-mini',
                context_window: 400000,
                max_output_tokens: 128000,
                input_modalities: ['text', 'image'],
              },
            ],
          },
          {
            id: 'custom',
            name: 'Custom endpoint',
            type: 'openai_compatible',
            base_url: 'https://llm.example.invalid/v1',
            web_search: { enabled: true, source: 'brave' },
            models: [
              {
                model_name: 'custom-model',
                context_window: 128000,
                input_modalities: ['text'],
              },
            ],
          },
        ],
      },
      ai_secrets: {
        provider_api_key_set: { openai: true, custom: true },
        web_search_provider_api_key_set: { openai: false, custom: true },
      },
    };

    (localApiMocks.fetchLocalApiJSON as any).mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/settings') {
        return structuredClone(settingsResponse);
      }
      if (url === '/_redeven_proxy/api/ai/provider_keys/status') {
        return { provider_api_key_set: { openai: true, custom: true } };
      }
      if (url === '/_redeven_proxy/api/ai/web_search_provider_keys/status') {
        return { web_search_provider_api_key_set: { openai: false, custom: true } };
      }
      if (url === '/_redeven_proxy/api/ai/provider_bundle') {
        return {
          settings: structuredClone(settingsResponse),
          ai_update: null,
        };
      }
      return null;
    });

    render(() => <EnvSettingsPage />, host);
    await openSettingsSection(host, 'flower_providers');
    await vi.waitFor(() => {
      expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith('/_redeven_proxy/api/settings', { method: 'GET' });
    });

    await vi.waitFor(() => {
      const button = host.querySelector('button[aria-label="Edit provider"]') as HTMLButtonElement | null;
      expect(button).toBeTruthy();
      expect(button?.disabled).toBe(false);
    });
    expect(host.textContent).toContain('OpenAI-compatible');
    const editButton = host.querySelectorAll('button[aria-label="Edit provider"]')[1] as HTMLButtonElement;
    editButton?.click();
    await flushPage();

    await vi.waitFor(() => {
      const dialog = host.querySelector('[data-testid="ai-provider-dialog"]');
      expect(dialog?.getAttribute('data-open')).toBe('true');
      expect(dialog?.getAttribute('data-provider-key-set')).toBe('true');
      expect(dialog?.getAttribute('data-web-search-key-set')).toBe('true');
    });

    const confirmButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Confirm provider'));
    confirmButton?.click();

    await vi.waitFor(() => {
      expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith(
        '/_redeven_proxy/api/ai/provider_bundle',
        expect.objectContaining({ method: 'PUT' }),
      );
      expect(envContextMocks.bumpSettingsSeq).toHaveBeenCalledTimes(1);
    });
  });

  it('does not silently replace an invalid Flower current model while saving providers', async () => {
    protocolMocks.status.mockReturnValue('connected');
    settingsResponse = {
      config_path: '/tmp/config.json',
      runtime: { agent_home_dir: '/workspace', shell: '/bin/zsh' },
      logging: { log_format: 'plain', log_level: 'info' },
      codespaces: { code_server_port_min: 0, code_server_port_max: 0 },
      permission_policy: null,
      ai: {
        current_model_id: 'missing/provider-model',
        providers: [
          {
            id: 'openai',
            name: 'OpenAI',
            type: 'openai',
            base_url: 'https://api.openai.com/v1',
            models: [{ model_name: 'gpt-5.2-mini', context_window: 400000, input_modalities: ['text'] }],
          },
        ],
      },
      ai_secrets: {
        provider_api_key_set: { openai: true },
        web_search_provider_api_key_set: { openai: false },
      },
    };

    render(() => <EnvSettingsPage />, host);
    await openSettingsSection(host, 'flower_providers');
    await vi.waitFor(() => {
      expect(host.querySelector('button[aria-label="Edit provider"]')).toBeTruthy();
    });

    (host.querySelector('button[aria-label="Edit provider"]') as HTMLButtonElement).click();
    await flushPage();
    const confirmButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Confirm provider'));
    confirmButton?.click();

    await vi.waitFor(() => {
      expect(host.textContent).toContain('Current model is not available: missing/provider-model.');
    });
    expect(localApiMocks.fetchLocalApiJSON).not.toHaveBeenCalledWith(
      '/_redeven_proxy/api/ai/provider_bundle',
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it('updates the Browser Editor from the settings page through Desktop', async () => {
    settingsResponse = {
      ai: null,
    };

    desktopCodeWorkspaceMocks.prepareWorkspaceEngineWithDesktop.mockResolvedValueOnce({
      ok: true,
      prepared: true,
      status: {
        active_runtime: {
          detection_state: 'ready',
          present: true,
          source: 'managed',
        },
        managed_runtime: {
          detection_state: 'ready',
          present: true,
          source: 'managed',
        },
        managed_prefix: '/Users/test/.redeven/local-environment/apps/code/runtime/managed',
        shared_runtime_root: '/Users/test/.redeven/shared/code-server/darwin-arm64',
        managed_runtime_version: '4.109.1',
        managed_runtime_source: 'managed',
        installed_versions: [],
        operation: { state: 'succeeded', action: 'prepare_workspace_engine', log_tail: [] },
        updated_at_unix_ms: 1,
      },
    });

    render(() => <EnvSettingsPage />, host);
    await flushPage();
    await openSettingsSection(host, 'codespaces');

    const button = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Update browser editor'));
    expect(button).toBeTruthy();

    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPage();

    expect(desktopCodeWorkspaceMocks.prepareWorkspaceEngineWithDesktop).toHaveBeenCalledWith(expect.objectContaining({
      status: undefined,
      installMethod: 'desktop_transfer',
      signal: expect.any(AbortSignal),
      operationID: expect.stringMatching(/^browser-editor:/),
      onProgress: expect.any(Function),
    }));
    expect(notificationMocks.error).not.toHaveBeenCalled();
  });

  it('updates the Browser Editor through environment download and restores the dynamic default', async () => {
    settingsResponse = {
      ai: null,
    };
    desktopCodeWorkspaceMocks.prepareWorkspaceEngineWithDesktop.mockResolvedValueOnce({
      ok: true,
      prepared: true,
    });

    render(() => <EnvSettingsPage />, host);
    await flushPage();
    await openSettingsSection(host, 'codespaces');

    expect(host.querySelector('[data-testid="browser-editor-install-method"]')?.textContent).toBe('desktop_transfer');
    const environmentDownloadButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Use environment download'));
    environmentDownloadButton?.click();
    await flushPage();
    expect(host.querySelector('[data-testid="browser-editor-install-method"]')?.textContent).toBe('remote_download');

    const updateButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Update browser editor'));
    updateButton?.click();

    await vi.waitFor(() => {
      expect(desktopCodeWorkspaceMocks.prepareWorkspaceEngineWithDesktop).toHaveBeenCalledWith(expect.objectContaining({
        installMethod: 'remote_download',
        signal: expect.any(AbortSignal),
        operationID: expect.stringMatching(/^browser-editor:/),
        onProgress: expect.any(Function),
      }));
    });
    await vi.waitFor(() => {
      expect(host.querySelector('[data-testid="browser-editor-install-method"]')?.textContent).toBe('desktop_transfer');
    });
  });

  it('uses the observed Runtime identity and method when cancelling setup', async () => {
    settingsResponse = { ai: null };
    const initialStatus = {
      active_runtime: { detection_state: 'ready', present: true, source: 'managed' },
      managed_runtime: { detection_state: 'ready', present: true, source: 'managed' },
      managed_prefix: '/runtime',
      shared_runtime_root: '/shared',
      managed_runtime_source: 'managed',
      installed_versions: [],
      operation: { state: 'idle' },
      updated_at_unix_ms: 1,
    };
    protocolMocks.status.mockReturnValue('connected');
    codeRuntimeMocks.fetchCodeRuntimeStatus.mockResolvedValue(initialStatus);
    desktopCodeWorkspaceMocks.prepareWorkspaceEngineWithDesktop.mockImplementationOnce((args: any) => {
      const observedStatus = {
        ...initialStatus,
        operation: {
          action: 'prepare_workspace_engine',
          operation_id: 'browser-editor:existing',
          install_method: 'remote_download',
          state: 'running',
          stage: 'downloading',
        },
        updated_at_unix_ms: 2,
      };
      args.onOperationObserved({
        operationID: 'browser-editor:existing',
        installMethod: 'remote_download',
      });
      args.onRuntimeStatus(observedStatus);
      return new Promise((resolve) => {
        args.signal.addEventListener('abort', () => resolve({
          state: 'cancelled',
          ok: false,
          prepared: false,
          cancelled: true,
          message: 'Browser Editor setup was canceled.',
        }), { once: true });
      });
    });

    render(() => <EnvSettingsPage />, host);
    await openSettingsSection(host, 'codespaces');
    const updateButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Update browser editor'));
    updateButton?.click();

    await vi.waitFor(() => {
      expect(host.textContent).toContain('Cancel runtime operation');
    });
    const cancelButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Cancel runtime operation'));
    cancelButton?.click();

    await vi.waitFor(() => {
      expect(desktopCodeWorkspaceMocks.cancelWorkspaceEnginePreparation).toHaveBeenCalledWith(
        'browser-editor:existing',
        'remote_download',
      );
    });
  });

  it('refreshes Code Runtime status from the page-level Refresh action', async () => {
    settingsResponse = { ai: null };
    protocolMocks.status.mockReturnValue('connected');
    codeRuntimeMocks.fetchCodeRuntimeStatus.mockResolvedValue({
      active_runtime: { detection_state: 'ready', present: true, source: 'managed' },
      managed_runtime: { detection_state: 'ready', present: true, source: 'managed' },
      managed_prefix: '/runtime',
      shared_runtime_root: '/shared',
      managed_runtime_source: 'managed',
      installed_versions: [],
      operation: { state: 'idle' },
      updated_at_unix_ms: 1,
    });

    render(() => <EnvSettingsPage initialSection="codespaces" />, host);
    await vi.waitFor(() => {
      expect(codeRuntimeMocks.fetchCodeRuntimeStatus).toHaveBeenCalled();
    });
    codeRuntimeMocks.fetchCodeRuntimeStatus.mockClear();

    const refreshButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.trim() === 'Refresh');
    expect(refreshButton).toBeTruthy();
    await vi.waitFor(() => {
      expect(refreshButton?.disabled).toBe(false);
    });
    refreshButton?.click();

    await vi.waitFor(() => {
      expect(codeRuntimeMocks.fetchCodeRuntimeStatus).toHaveBeenCalledOnce();
    });
  });

  it('uses the generic Runtime cancellation path for a running version removal', async () => {
    protocolMocks.status.mockReturnValue('connected');
    codeRuntimeMocks.fetchCodeRuntimeStatus.mockResolvedValue({
      active_runtime: { detection_state: 'ready', present: true, source: 'managed' },
      managed_runtime: { detection_state: 'ready', present: true, source: 'managed' },
      managed_prefix: '/runtime',
      shared_runtime_root: '/shared',
      managed_runtime_source: 'managed',
      installed_versions: [],
      operation: {
        action: 'remove_local_environment_version',
        state: 'running',
      },
      updated_at_unix_ms: 1,
    });

    render(() => <EnvSettingsPage />, host);
    await openSettingsSection(host, 'codespaces');
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Cancel runtime operation');
    });

    const cancelButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Cancel runtime operation'));
    cancelButton?.click();

    await vi.waitFor(() => {
      expect(codeRuntimeMocks.cancelCodeRuntimeOperation).toHaveBeenCalledOnce();
    });
    expect(desktopCodeWorkspaceMocks.cancelWorkspaceEnginePreparation).not.toHaveBeenCalled();
  });

  it('keeps Desktop Browser Editor preparation failures visible on the settings page', async () => {
    settingsResponse = {
      ai: null,
    };
    desktopCodeWorkspaceMocks.prepareWorkspaceEngineWithDesktop.mockResolvedValueOnce({
      ok: false,
      prepared: false,
      message: 'Redeven Browser Editor catalog lookup failed with HTTP 503.',
    });

    render(() => <EnvSettingsPage />, host);
    await flushPage();
    await openSettingsSection(host, 'codespaces');

    const button = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Update browser editor'));
    expect(button).toBeTruthy();

    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      expect(host.querySelector('[data-settings-card="Browser Editor"]')?.textContent).toContain('Redeven Browser Editor catalog lookup failed with HTTP 503.');
    });

    expect(notificationMocks.error).toHaveBeenCalledWith('Browser Editor setup failed', 'Redeven Browser Editor catalog lookup failed with HTTP 503.');
  });
});
