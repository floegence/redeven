import '../../../index.css';
import '../../flower-feature.css';
import { FloeProvider, builtInShellThemePresets, BUILT_IN_SHELL_THEME_DEFAULTS } from '@floegence/floe-webapp-core';
import { onCleanup, type JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { watchSolidOwnership } from '../../../test/solidOwnership';
import { createRuntimeSettingsFixture } from '../../../../scripts/fixtures/runtime-settings/fixture';
import { createSettingsSession } from '../../../../../../settings_ui/src/settingsSession';
import { SettingsPanelContext } from '../../../../../../settings_ui/src/SettingsPanelHost';
import { EnvSettingsDialog } from './EnvSettingsDialog';
import type { EnvSettingsPageContextValue } from './EnvSettingsPageContext';
import { SETTINGS_NAV_ITEMS } from './settingsStructure';
import type { EnvSettingsSection } from '../EnvContext';
import { I18nProvider } from '../../i18n';
import { writeStoredLanguagePreference } from '../../i18n/storage';
import { createTestI18nHelpers } from '../../i18n/locales/testDictionaries';
import { TerminalSettingsAttachmentsProvider, useTerminalSettingsAttachments, terminalSettingsResource, type TerminalSettingsAttachment } from '../../services/terminalSettingsTargets';
import type { ContainerServiceConfiguration } from '../../services/containerResourcesApi';
import type { HostApplicationCatalog } from '../../services/hostApplicationsApi';
import type { RemoteDesktopStatus } from '../../services/remoteDesktopApi';
import type { AppInventoryProjection } from '../../apps/appTypes';
import { appInstalledSettingsResource } from '../../apps/appSettingsTarget';
import { agentPluginsFixture } from '../../flower/agentPluginsFixture';
import type { FlowerSettingsSnapshot } from '../../../../../../flower_ui/src/contracts/flowerSurfaceContracts';

beforeEach(watchSolidOwnership);

// IMPORTANT: This suite mounts the actual dialog and every production panel.
// Only external owners are fixtures; replacing a panel would hide missing
// categories, nested headers, empty resource editors, or responsive regressions.
const api = vi.hoisted(() => ({ request: vi.fn(), layout: vi.fn(), stream: vi.fn(), mutations: vi.fn(), refresh: vi.fn() }));
let fixture: ReturnType<typeof createRuntimeSettingsFixture>;
let context: EnvSettingsPageContextValue;
let session: ReturnType<typeof createSettingsSession>;
let dispose: (() => void) | undefined;

vi.mock('../EnvContext', async original => ({ ...await original<object>(), useEnvContext: () => context.env }));
vi.mock('./EnvSettingsPageContext', async original => {
  const actual = await original<typeof import('./EnvSettingsPageContext')>();
  return { ...actual, EnvSettingsPageProvider: (props: { children: JSX.Element }) => <actual.EnvSettingsPageCtx.Provider value={context}>{props.children}</actual.EnvSettingsPageCtx.Provider> };
});
vi.mock('../../services/localApi', async original => ({ ...await original<object>(), fetchLocalApiJSON: api.request }));
vi.mock('@floegence/floe-webapp-protocol', async original => ({ ...await original<object>(), useProtocol: () => ({ status: () => 'connected', session: () => null }) }));
vi.mock('../../protocol/redeven_v1', async original => ({ ...await original<object>(), useRedevenRpc: () => ({ fs: { list: async () => ({ entries: [] }) } }) }));
vi.mock('../../services/terminalSessionCatalog', () => ({ useTerminalSessionCatalog: () => ({ sessions: () => [{ id: 'session-a', name: 'Workspace terminal' }], refresh: async () => undefined }) }));
vi.mock('../../services/workbenchLayoutApi', async original => ({ ...await original<object>(), getWorkbenchLayoutSnapshot: api.layout, putWorkbenchWidgetState: api.mutations, connectWorkbenchLayoutEventStream: api.stream }));
vi.mock('../../services/containerResourcesApi', async original => ({ ...await original<object>(),
  listContainerServices: async () => [{ service_id: 'docker-a', name: 'Development Docker', engine: 'docker', implementation: 'docker_engine', state: 'running', capabilities: { start: true, stop: true, restart: true }, configuration: { mode: 'local', sources: ['engine', 'docker_cli'] } }],
  getContainerServiceConfiguration: async () => containerConfiguration, preflightContainerOperation: api.mutations, createContainerOperation: api.mutations,
}));
vi.mock('../../services/hostApplicationsApi', async original => ({ ...await original<object>(),
  listHostApplications: async () => hostCatalog, listHostApplicationSessions: async () => hostCatalog.sessions, listRunningHostApplications: async () => hostCatalog.running,
  requestHostApplicationPermission: api.mutations, startHostApplicationSetup: api.mutations, launchHostApplication: api.mutations,
}));
vi.mock('../../services/remoteDesktopApi', async original => ({ ...await original<object>(), getRemoteDesktopStatus: async () => desktopStatus, setRemoteDesktopUnattended: api.mutations, createRemoteDesktop: api.mutations }));
vi.mock('../../apps/appCreationApi', async original => ({ ...await original<object>(), listAppDrafts: async () => [{ id: 'draft-a', workspace_id: 'author-a', title: 'Workspace companion', lifecycle: 'active' }] }));

vi.mock('../../apps/appSettingsAvailability', async original => ({ ...await original<object>(), loadAuthorSettingsAvailability: async () => ({ appInstanceID: 'preview-a', hasOptions: false }) }));

const retention = { effective: { max_lines: 1000, max_bytes: 1048576 }, defaults: { max_lines: 1000, max_bytes: 1048576 }, overrides: null };
const terminalLayout = { seq: 1, revision: 1, updated_at_unix_ms: 1, widgets: [{ widget_id: 'widget-a', widget_type: 'redeven.terminal', x: 0, y: 0, width: 600, height: 400, z_index: 1, created_at_unix_ms: 1 }], widget_states: [{ widget_id: 'widget-a', widget_type: 'redeven.terminal', revision: 1, updated_at_unix_ms: 1, state: { kind: 'terminal', session_ids: ['session-a'], font_size: 14, font_family_id: 'jetbrains' } }], sticky_notes: [], annotations: [], background_layers: [] };
const containerConfiguration: ContainerServiceConfiguration = { service_id: 'docker-a', sources: [
  { source_id: 'engine', display_path: '/etc/docker/daemon.json', status: 'ready', exists: true, format: 'json', sections: ['proxy', 'advanced'], apply_modes: ['save', 'save_and_restart'], base_revision: 'engine-a', http_proxy: '', https_proxy: '', no_proxy: 'localhost,127.0.0.1', content: '{}' },
  { source_id: 'docker_cli', display_path: '/home/alex/.docker/config.json', status: 'ready', exists: true, format: 'json', sections: ['general', 'proxy', 'credentials', 'advanced'], apply_modes: ['save'], base_revision: 'cli-a', content: '{"currentContext":"default","credsStore":"desktop"}' },
] };
const hostCatalog: HostApplicationCatalog = { access_state: 'enabled', availability: { backend: 'macos', supported: true, ready: true, native_ready: true, permission_app_name: 'Redeven', permissions: { screen_recording: true, accessibility: true } },
  applications: [{ id: 'editor.app', name: 'Text Editor', description: 'Edit project documents', categories: ['Development'], icon: '', custom: false }], sessions: [], running: [{ application_id: 'editor.app', instances: ['editor-process'] }],
};
const desktopStatus: RemoteDesktopStatus = { access_state: 'enabled', capabilities: { backend: 'macos', state: 'ready', authorization: 'saved', screen: true, input: true, audio: true, clipboard: true, displays: [{ id: 'main', name: 'Built-in Display', width: 2560, height: 1600, scale: 2, primary: true }] }, unattended: false, control_in_use: false, last_display_id: 'main' };
const managedService = { service_id: 'design-service', template_id: 'development-api', name: 'Development API', description: 'Shared development service', deployment: 'container', template_source: 'custom', workspace_path: '/workspace/api', workspace_ownership: 'user_selected', desired_state: 'stopped', observed_state: 'stopped', forward_id: 'api-forward', runtime_port: 3000, release_status: { schema_version: 2, check_status: 'pending', current_release: { schema_version: 1, kind: 'none' } } };
const serviceConfiguration = { service_id: 'design-service', name: 'Development API', description: 'Shared development service', access_mode: 'unified_proxy', deployment: 'container', template_source: 'custom', observed_state: 'stopped', configuration_revision: 3, configuration_sha256: 'fixture-sha', parameters: {}, parameter_definitions: [],
  runtime: { container: { entrypoint: '', command: [], environment: [{ name: 'NODE_ENV', value: 'development' }], labels: {}, restart_policy: 'no', network_mode: 'bridge', ports: [], mounts: [], cpus: 2, memory_bytes: 4294967296, pids_limit: 512, shm_size_bytes: 0, cap_add: [], cap_drop: ['ALL'], devices: [], privileged: false, read_only_root: true, security_opts: ['no-new-privileges:true'], user: '' } },
};
const secondaryService = { ...managedService, service_id: 'design-worker', name: 'Background Worker', forward_id: 'worker-forward' };
const secondaryConfiguration = { ...serviceConfiguration, service_id: secondaryService.service_id, name: secondaryService.name };
const pluginProjection: AppInventoryProjection = { items: [{ inventoryKey: 'installed:metrics', appID: 'com.example.metrics', appInstanceID: 'metrics-instance', displayName: 'Workspace Metrics', description: 'Inspect the health and activity of the current environment.', iconFallback: 'generic', category: 'infrastructure', searchKeywords: ['metrics'], publisher: 'Workspace Tools', version: '1.2.0', managementRevision: 1, canDisable: true, lifecycleState: 'enabled', sourceKind: 'community', pinned: false, networkConnectors: [{ connectorID: 'workspace-api', transport: 'http', configurable: true, httpMethods: ['GET'] }] }] };
const flowerSnapshot: FlowerSettingsSnapshot = { defaults: { permission_type: 'approval_required' }, model_profile: { schema_version: 1, current_model_id: 'openai/gpt-5.4', providers: [{ id: 'openai', name: 'OpenAI', type: 'openai', models: [{ model_name: 'gpt-5.4', context_window: 1047576, input_modalities: ['text', 'image'] }] }] }, provider_secrets: [{ provider_id: 'openai', provider_api_key_configured: true, web_search_api_key_configured: false }] };
const flowerAdapter = { runtime: { display_name: 'Development Mac' }, canMutate: true, loadSettings: async () => flowerSnapshot, saveDefaultPermission: api.mutations, saveModelProfile: api.mutations,
  computerManagement: { loadEnvironment: async () => ({ hostname: 'Development Mac', platform: 'darwin', managed: { state: 'on_demand' }, desktop: { state: 'ready' }, chrome: { installations: [{ id: 'browser-aaaaaaaaaaaaaaaaaaaaaaaa', kind: 'google_chrome', name: 'Google Chrome', installed: true, prepared: true, connected: false }], profiles: [{ installation_id: 'browser-aaaaaaaaaaaaaaaaaaaaaaaa', library_id: 'chrome-library', id: 'work', name: 'Work profile' }] } }) },
  extensions: { canInteract: () => true, canAdmin: () => true, plugins: agentPluginsFixture(),
    listSkills: async () => ({ catalog_version: 1, skills: [{ id: 'review', name: 'code-review', description: 'Review changes for correctness and maintainability.', path: '/Users/alex/.agents/skills/code-review/SKILL.md', scope: 'user_agents', enabled: true, effective: true }] }),
    listSkillSources: async () => ({ items: [{ skill_path: '/Users/alex/.agents/skills/code-review/SKILL.md', source_type: 'github_import', source_id: 'workspace/skills#code-review' }] }),
    listMCP: async () => ({ servers: [{ id: 'workspace', revision: 1, name: 'Workspace tools', transport: 'http', url: 'https://tools.example.com/mcp', header_keys: [], env_keys: [], enabled: true, tools: [] }] }),
  },
};

function TerminalOwner() {
  const registry = useTerminalSettingsAttachments()!;
  onCleanup(registry.register({ widgetID: 'widget-a', ready: () => true, controllers: () => new Map([['session-a', 'controller-a']]), transport: { attach: api.mutations, takeover: api.mutations, historyRetention: async () => retention, configureHistoryRetention: api.mutations } } as unknown as TerminalSettingsAttachment));
  return null;
}
const media = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void>; emulateMediaPreferences: (value: { reducedMotion: 'reduce' | 'no-preference'; colorScheme: 'dark' | 'light' }) => Promise<void> };
const genericRefreshOwners = new Set<EnvSettingsSection>(['connection', 'agent', 'runtime', 'codespaces', 'permission_policy', 'config', 'logging']);
type Locale = 'en-US' | 'zh-CN' | 'zh-TW' | 'de-DE';

async function mount(width: number, locale: Locale = 'en-US', dark = false, hostService = false) {
  await (commands as unknown as { installContainerServiceIconRoutes: () => Promise<void> }).installContainerServiceIconRoutes();
  await page.viewport(width, 1000);
  localStorage.clear(); writeStoredLanguagePreference(locale);
  api.mutations.mockImplementation(() => { throw new Error('Acceptance browsing must not mutate its owners'); });
  api.layout.mockResolvedValue(terminalLayout);
  api.stream.mockImplementation(({ signal }: { signal: AbortSignal }) => new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true })));
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => {
    fixture = createRuntimeSettingsFixture();
    session = createSettingsSession({ history: true });
    const env = { ...fixture.context.env, env: Object.assign(() => ({ namespace_public_id: 'workspace', name: 'Development Mac', permissions: { can_admin: true, can_read: true, can_write: true, can_execute: true }, agent: { hostname: 'Development Mac' } }), { state: 'ready' }),
      localRuntime: () => null, flowerScopeKey: () => 'acceptance:incarnation', resourceCacheAccess: () => ({ phase: 'ready', generation: 0 }),
      settingsSeq: () => 0, settingsFocusSeq: session.revision, settingsFocusSection: () => session.target()?.section,
      openSettings: (section: EnvSettingsSection, target?: { resource?: string }) => session.open({ section, ...target }),
      createSettingsFlowerAdapter: async () => flowerAdapter,
    };
    context = { ...fixture.context, env, activeSection: () => session.target()?.section ?? 'appearance', setActiveSection: (section: EnvSettingsSection) => session.open({ section }), refreshSettingsPage: api.refresh } as unknown as EnvSettingsPageContextValue;
    api.request.mockImplementation(async (url: string, init: RequestInit = {}) => {
      if (init.method && init.method !== 'GET') throw new Error(`Unexpected owner mutation: ${url}`);
      if (url.includes('history-retention?')) return retention;
      if (url.includes('history-retention')) return { supported: true, can_manage: true, defaults: retention.defaults };
      if (url.endsWith('/host-applications/picture')) return { mode: 'auto', max_dimension: 0, frame_rate: 0 };
      if (url.endsWith('/storage')) return { entries: [{ id: 'flower', path: '/env/ai', kind: 'persistent', backup: 'partial_flower', bytes: 2_500_000_000, complete: true, present: true }, { id: 'apps', path: '/env/apps/plugins', kind: 'persistent', backup: 'environment', bytes: 345_678_000, complete: true, present: true }, { id: 'snapshots', path: '/env/flower-maintenance', kind: 'recovery', backup: 'environment', bytes: 150_000_000, complete: true, present: true }, { id: 'skills', path: '/env/apps/skills', kind: 'persistent', backup: 'environment', bytes: 4096, complete: true, present: true }] };
      if (url.endsWith('/forwards')) return { forwards: [] };
      if (url.endsWith('/managed-web-services/catalog')) return { templates: [] };
      if (url.endsWith('/managed-web-services')) return { services: [managedService, secondaryService] };
      if (url.endsWith('/design-service/settings')) return hostService ? { ...serviceConfiguration, deployment: 'host', runtime: { host: { install_script: '#!/bin/sh\necho install', start_script: 'echo start', stop_script: 'echo stop', uninstall_script: 'echo uninstall' } } } : serviceConfiguration;
      if (url.endsWith('/design-worker/settings')) return secondaryConfiguration;
      return fixture.request(url, init);
    });
    session.open({ section: 'appearance' });
    return <I18nProvider><FloeProvider config={{ theme: { storageKey: 'settings-acceptance-theme', defaultTheme: dark ? 'dark' : 'light', shellPresets: builtInShellThemePresets, defaultShellPreset: BUILT_IN_SHELL_THEME_DEFAULTS, defaultSurfaceStyle: 'soft-neumorphic' } }}><TerminalSettingsAttachmentsProvider><TerminalOwner />
      <SettingsPanelContext.Provider value={{ ...session, register: () => () => {} }}>
        <EnvSettingsDialog onOpenDocs={() => undefined} onOpenAutomation={() => undefined} onOpenServiceCanvas={() => undefined} onOpenPluginCenter={() => undefined} session={session} panels={[]} onThemeSourceChange={() => true} onShellThemeChange={() => true}
          pluginSettings={{ items: pluginProjection.items, ownerScope: {}, loading: false, canManage: true, refresh: async () => undefined, api: {
            listConnections: async () => ({ connections: [{ plugin_instance_id: 'metrics-instance', connector_id: 'workspace-api', transport: 'http', status: 'active', destination: 'https://api.example.com', revision: 1, scope: 'environment', http_methods: ['GET'], private_prefixes: [] }] }) as never,
            reviewConnection: api.mutations, approveConnection: api.mutations, cancelConnectionReview: api.mutations, revokeConnection: api.mutations,
          } }} />
      </SettingsPanelContext.Provider>
    </TerminalSettingsAttachmentsProvider></FloeProvider></I18nProvider>;
  }, host);
  await expect.element(page.getByRole('dialog', { name: createTestI18nHelpers(locale).t('settings.runtimeTitle'), exact: true })).toBeVisible();
  await expect.poll(() => document.documentElement.classList.contains('dark')).toBe(dark);
}

afterEach(async () => {
  dispose?.(); dispose = undefined; document.body.replaceChildren(); localStorage.clear(); window.history.replaceState({}, '', '/'); document.documentElement.classList.remove('dark');
  await media.emulateTouchInput(false); await media.emulateMediaPreferences({ reducedMotion: 'no-preference', colorScheme: 'light' });
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const selectors: Partial<Record<EnvSettingsSection, string>> = {
  appearance: '.floe-setting-row', terminal: '[data-terminal-history-settings] input', browser: '.flower-computer-capabilities',
  applications: '.host-access-settings .host-access-feature-settings', containers: 'input[aria-label]', services: '[data-testid=managed-service-settings] input',
  extensions: '[data-testid=flower-extensions] [role=tabpanel]:not([hidden]) .flower-plugin-empty button', apps: '[data-app-connections] input', ai: '.flower-settings-current-model', flower_providers: '.flower-settings-provider-card',
  flower_permissions: '.flower-settings-permission-grid', flower_recovery: '.ai-readiness-settings .floe-setting-row',
};
async function openCategory(section: EnvSettingsSection) {
  const resource = section === 'containers' ? 'docker-a' : section === 'services' ? 'design-service' : section === 'apps' ? appInstalledSettingsResource('metrics-instance') : section === 'terminal' ? terminalSettingsResource({ kind: 'widget', id: 'widget-a', sessionId: 'session-a' }) : undefined;
  session.open({ section, ...(resource ? { resource } : {}) });
  await expect.element(page.getByTestId(`settings-section-${section}`)).toBeVisible();
  const live = () => document.querySelector<HTMLElement>(`[data-testid="settings-section-${section}"]`)!;
  await expect.poll(() => live().innerText.trim(), { timeout: 5000, message: `${section} renders nonempty real content` }).not.toBe('');
  if (selectors[section]) await expect.poll(() => live().querySelector(selectors[section]!), { timeout: 5000, message: `${section} owner data finishes loading` }).not.toBeNull();
  const panel = live();
  if (section === 'extensions') {
    // Plugins opens first. The populated search and scope controls belong to Skills.
    await userEvent.click(panel.querySelector<HTMLElement>('[role=tab][id$="-skills-tab"]')!);
    await expect.poll(() => panel.querySelector('[role=tabpanel]:not([hidden]) .flower-extension-row')?.textContent).toContain('code-review');
  }
  await document.fonts.ready;
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  return panel;
}

async function expandPictureSettings(panel: HTMLElement) {
  // IMPORTANT: The host owner admits picture controls only after explicit
  // disclosure. Exercise that path instead of bypassing its retained state.
  const disclosure = panel.querySelector<HTMLElement>('.host-access-picture')!;
  expect(disclosure.dataset.open).toBe('false');
  await userEvent.click(disclosure.querySelector('button')!);
  await expect.element(page.getByRole('combobox', { name: 'Picture quality', exact: true })).toBeEnabled();
  await expect.poll(() => disclosure.dataset.open).toBe('true');
}

function inspectCategory(section: EnvSettingsSection, panel: HTMLElement, locale: Locale) {
  const copy = createTestI18nHelpers(locale);
  const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
  const headers = dialog.querySelectorAll<HTMLElement>('[data-floe-dialog-header]');
  expect(headers, `${section}: one dialog header`).toHaveLength(1);
  const header = headers[0];
  const content = dialog.querySelector<HTMLElement>('.redeven-settings-content')!;
  const surface = getComputedStyle(content).backgroundColor;
  for (const element of [dialog, header, header.querySelector<HTMLElement>('.redeven-settings-header')!, dialog.querySelector<HTMLElement>('.floe-settings-layout__sidebar')!].filter(Boolean)) {
    expect(getComputedStyle(element).backgroundColor, `${section}: header, navigation and content share one surface`).toBe(surface);
  }
  expect(header.querySelectorAll('.redeven-settings-header')).toHaveLength(1);
  const refresh = [...header.querySelectorAll<HTMLButtonElement>('button')].filter(button => button.getAttribute('aria-label') === copy.t('common.actions.refresh'));
  expect(refresh.length, `${section}: refresh belongs to its API owner`).toBe(genericRefreshOwners.has(section) || ['terminal', 'containers', 'services', 'apps'].includes(section) ? 1 : 0);
  expect(header.querySelector('[aria-label="Back to Redi"]')).toBeNull();
  expect(dialog.querySelectorAll('.flower-extensions-header')).toHaveLength(0);
  if (section === 'extensions') {
    const search = panel.querySelector<HTMLElement>('.flower-extension-search')!;
    const input = search.querySelector('input')!;
    const textStart = input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingLeft);
    expect(textStart - search.querySelector('svg')!.getBoundingClientRect().right, 'Search text clears its icon').toBeGreaterThanOrEqual(4);
    const scope = panel.querySelector<HTMLElement>('.flower-extension-filter button span')!;
    expect(scope.scrollWidth, 'The default scope is readable').toBeLessThanOrEqual(scope.clientWidth + 1);
  }
  expect([...panel.querySelectorAll<HTMLElement>('h1')].filter(node => node.checkVisibility() && !node.classList.contains('sr-only')), `${section}: no second visible page heading`).toHaveLength(0);
  // IMPORTANT: The dialog header owns category identity. Body headings name
  // real subgroups, never repeat the current localized destination.
  const categoryTitle = header.querySelector<HTMLElement>('.redeven-settings-breadcrumb [title]')!.title;
  expect([...panel.querySelectorAll<HTMLElement>('h1, h2, h3, [role=heading]')].filter(node => node.checkVisibility() && !node.classList.contains('sr-only') && node.textContent?.trim() === categoryTitle), `${section}: no duplicate category title`).toHaveLength(0);
  const selected = dialog.querySelector('.floe-settings-navigation__item[aria-current]');
  expect(dialog.querySelectorAll('.floe-settings-navigation__item[aria-current=page]')).toHaveLength(1);
  expect(selected?.getAttribute('data-settings-nav-item')).toBe(section);
  expect(getComputedStyle(selected!, '::before').content).toBe('none');
  if (section === 'ai') expect(panel.querySelector('.flower-settings-title-row')).toBeNull();
  if (section === 'flower_permissions') {
    const title = panel.querySelector<HTMLElement>('.flower-settings-policy-section h3')!;
    expect(title.offsetHeight, 'The status placeholder leaves room for the permission title').toBeLessThanOrEqual(Math.ceil(parseFloat(getComputedStyle(title).lineHeight)));
  }
  if (section === 'browser') {
    const navigation = dialog.querySelector<HTMLElement>('[data-settings-nav-item=browser]')!;
    expect(navigation.textContent).toBe(copy.t('flowerSurface.computer.title'));
    expect(categoryTitle).toBe(copy.t('flowerSurface.computer.title'));
    expect(navigation.closest('.floe-settings-navigation__group')?.querySelector('.floe-settings-navigation__label')?.textContent).toBe('Redi');
  }
  if (section === 'appearance') {
    const rail = panel.querySelector<HTMLElement>('.floe-theme-picker__modes')!;
    expect(rail.getBoundingClientRect().width).toBeLessThan(340);
    expect(rail.getBoundingClientRect().height).toBeLessThanOrEqual(50);
    expect(panel.querySelectorAll('[data-theme-preset]').length).toBeGreaterThan(10);
    const checked = [...panel.querySelectorAll<HTMLElement>('.floe-theme-picker__caption > .floe-theme-picker__check')].filter(node => getComputedStyle(node).visibility === 'visible');
    expect(checked).toHaveLength(1);
    expect(checked[0].closest('[data-theme-preset]')?.getAttribute('aria-checked')).toBe('true');
    expect(getComputedStyle(panel.querySelector<HTMLElement>('[data-envapp-theme-menu=inline]')!).boxShadow).toBe('none');
    expect([...panel.querySelectorAll('h2')].map(node => node.textContent)).toContain(copy.t('shell.themePicker.title'));
    expect([...panel.querySelectorAll('h2')].map(node => node.textContent)).toContain(copy.t('uiCopy.preview.markdownControls'));
  }
  expect(dialog.querySelector('[data-app-center-view]'), 'Plugin Center must remain an independent feature').toBeNull();
  expect([...panel.querySelectorAll<HTMLElement>('[role=alert]')].filter(node => node.checkVisibility()).map(node => node.textContent?.trim()).filter(Boolean), `${section}: no failed or unavailable owner`).toEqual([]);
  for (const element of [dialog, header, panel]) expect(element.scrollWidth, `${section}: ${element.className} width`).toBeLessThanOrEqual(element.clientWidth + 1);
  const bounds = panel.getBoundingClientRect();
  const groups = dialog.querySelector<HTMLElement>('.floe-settings-navigation__groups');
  if (groups?.checkVisibility()) {
    const bounds = groups.getBoundingClientRect();
    const current = selected!.getBoundingClientRect();
    expect(current.top, section).toBeGreaterThanOrEqual(bounds.top - 1);
    expect(current.bottom, section).toBeLessThanOrEqual(bounds.bottom + 1);
    const geometry = [...groups.querySelectorAll<HTMLElement>('.floe-settings-navigation__item')].map(button => {
      const label = button.querySelector<HTMLElement>('span:last-child');
      const style = getComputedStyle(button), labelStyle = label ? getComputedStyle(label) : null;
      const box = button.getBoundingClientRect();
      return { text: button.textContent?.trim(), left: box.left, right: box.right, width: box.width, scrollWidth: button.scrollWidth, clientWidth: button.clientWidth, whiteSpace: style.whiteSpace, flex: style.flex, minWidth: style.minWidth, labelWhiteSpace: labelStyle?.whiteSpace, labelFlex: labelStyle?.flex };
    });
    expect(groups.scrollWidth, JSON.stringify({ section, groupsWidth: groups.clientWidth, geometry })).toBeLessThanOrEqual(groups.clientWidth + 1);
    for (const button of geometry) { expect(button.left, button.text).toBeGreaterThanOrEqual(bounds.left - 1); expect(button.right, button.text).toBeLessThanOrEqual(bounds.right + 1); }
  }
  for (const element of panel.querySelectorAll<HTMLElement>('input, [role=combobox], .floe-setting-row__control')) {
    if (!element.checkVisibility() || element.closest('[hidden], [inert]')) continue;
    const box = element.getBoundingClientRect();
    expect(box.left, `${section}: ${element.getAttribute('aria-label') ?? element.className} left`).toBeGreaterThanOrEqual(bounds.left - 1);
    expect(box.right, `${section}: ${element.getAttribute('aria-label') ?? element.className} right`).toBeLessThanOrEqual(bounds.right + 1);
  }
  expect(api.mutations).not.toHaveBeenCalled();
}

it.each(['zh-CN', 'en-US'] as const)('keeps settings labels stationary when switching categories in %s', async locale => {
  await mount(1440, locale);
  await openCategory('agent');
  const dialog = page.getByRole('dialog');
  await expect.poll(() => dialog.element().getAttribute('data-floating-presence')).toBe('open');
  await Promise.all(dialog.element().getAnimations().map(animation => animation.finished));
  const sections = ['runtime', 'codespaces', 'agent'] as const;
  const button = (id: EnvSettingsSection) => document.querySelector<HTMLButtonElement>(`[data-settings-nav-item="${id}"]`)!;
  // The button can stay fixed while a wider Latin prefix moves the rest of the label.
  const labels = () => sections.map(id => {
    const row = button(id);
    const label = row.querySelector('span')!;
    const style = getComputedStyle(label);
    const range = document.createRange();
    range.selectNodeContents(label);
    const { x, y, width, height } = range.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    return { id, family: style.fontFamily, size: style.fontSize, weight: style.fontWeight, left: x - box.x, top: y - box.y, width, height };
  });
  const before = labels();
  for (const id of sections) {
    await userEvent.hover(button(id));
    expect(labels()).toEqual(before);
    await userEvent.click(button(id));
    await expect.element(page.getByTestId(`settings-section-${id}`)).toBeVisible();
    expect(button(id).getAttribute('aria-current')).toBe('page');
    expect(labels()).toEqual(before);
  }
});

it.each([1440, 1024, 768, 390, 320])('renders all 21 settings categories without horizontal overflow at %ipx', async width => {
  await mount(width);
  expect(SETTINGS_NAV_ITEMS).toHaveLength(21);
  for (const item of SETTINGS_NAV_ITEMS) {
    const panel = await openCategory(item.id);
    inspectCategory(item.id, panel, 'en-US');
    if (width === 1440 || width === 320) await page.screenshot();
  }
}, 60_000);

it.each([1440, 390, 320])('gives host settings deliberate feature rows and aligned picture fields at %ipx', async width => {
  await mount(width);
  const panel = await openCategory('applications');
  expect(panel.querySelector('.application-picture-fields')).toBeNull();
  expect(api.request.mock.calls.some(([url]) => String(url).endsWith('/host-applications/picture'))).toBe(false);
  await expandPictureSettings(panel);
  await expect.poll(() => {
    const transform = getComputedStyle(panel.closest<HTMLElement>('[role=dialog]')!).transform;
    return transform === 'none' || new DOMMatrixReadOnly(transform).isIdentity;
  }).toBe(true);
  const rows = [...panel.querySelectorAll<HTMLElement>('.host-access-feature-row')];
  expect(rows).toHaveLength(2);
  const pictureList = panel.querySelector<HTMLElement>('.application-picture-fields')!;
  const featureList = panel.querySelector<HTMLElement>('.host-access-feature-group')!;
  const pictureRow = pictureList.querySelector<HTMLElement>('.floe-setting-row')!;
  expect(featureList.classList.contains('floe-settings-list')).toBe(true);
  for (const property of ['backgroundColor', 'borderRadius', 'borderTopColor'] as const) {
    expect(getComputedStyle(featureList)[property]).toBe(getComputedStyle(pictureList)[property]);
  }
  expect([...panel.querySelectorAll('button')].some(button => button.textContent?.trim() === 'Save')).toBe(false);
  for (const row of rows) {
    expect(row.classList.contains('floe-setting-row')).toBe(true);
    expect(getComputedStyle(row).padding).toBe(getComputedStyle(pictureRow).padding);
    const title = row.querySelector<HTMLElement>('.floe-setting-row__title')!;
    const pictureTitle = pictureRow.querySelector<HTMLElement>('.floe-setting-row__title')!;
    for (const property of ['fontSize', 'fontWeight', 'lineHeight', 'color'] as const) expect(getComputedStyle(title)[property]).toBe(getComputedStyle(pictureTitle)[property]);
    const identity = row.querySelector<HTMLElement>('.floe-setting-row__label')!.getBoundingClientRect();
    const control = row.querySelector<HTMLElement>('.host-access-feature-control')!.getBoundingClientRect();
    expect(control.left).toBeGreaterThanOrEqual(identity.right);
    expect(Math.abs((control.top + control.bottom - identity.top - identity.bottom) / 2)).toBeLessThan(2);
    expect(row.getBoundingClientRect().height).toBeLessThan(110);
  }
  expect(panel.querySelectorAll('.host-access-feature-control [role=switch]')).toHaveLength(2);
  expect(rows[0].querySelector('.host-access-feature-control [aria-haspopup=menu]')).toBeNull();
  expect(rows[1].querySelector('.host-access-feature-control [aria-haspopup=menu]')).toBeNull();
  const fields = [...panel.querySelectorAll<HTMLElement>('[data-testid=application-picture-settings] [role=combobox]')].map(node => node.getBoundingClientRect());
  expect(fields).toHaveLength(3);
  for (const field of fields) expect(Math.abs(field.width - fields[0].width)).toBeLessThan(1);
  if (width <= 390) {
    const dialog = panel.closest<HTMLElement>('[role=dialog]')!.getBoundingClientRect();
    expect(Math.abs(dialog.width - width)).toBeLessThan(1);
    const controlWidth = panel.querySelector<HTMLElement>('[data-testid=application-picture-settings] .floe-setting-row__control')!.getBoundingClientRect().width;
    expect(Math.abs(fields[0].width - controlWidth)).toBeLessThan(1);
    for (const field of fields) expect(Math.abs(field.left - fields[0].left)).toBeLessThan(1);
  }
  await page.screenshot();
});

it.each(['en-US', 'de-DE'] as const)('keeps narrow permission rules readable and editable in %s', async locale => {
  await mount(320, locale);
  const panel = await openCategory('permission_policy');
  const row = panel.querySelector<HTMLElement>('.settings-permission-table tbody tr')!;
  const copy = createTestI18nHelpers(locale);
  const labels = [...row.querySelectorAll<HTMLElement>('.settings-permission-name')];
  expect(labels).toHaveLength(3);
  expect(labels.map(label => label.textContent)).toEqual((['read', 'write', 'execute'] as const).map(permission => copy.t(`permissionPolicy.permission.${permission}`)));
  const field = row.querySelector<HTMLInputElement>('input[data-floe-control=input]')!;
  expect(field.getBoundingClientRect().width).toBeGreaterThan(180);
  for (const label of labels) {
    expect(label.checkVisibility()).toBe(true);
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
    expect(label.getBoundingClientRect().height).toBeLessThanOrEqual(parseFloat(getComputedStyle(label).lineHeight) + 1);
  }
  expect(row.querySelectorAll('input[type=checkbox]')).toHaveLength(3);
  const original = field.value;
  await userEvent.type(page.getByRole('textbox', { name: copy.t('permissionPolicy.userHeader'), exact: true }), '_edited');
  // IMPORTANT: Query the live panel; a detached former row can falsely prove continuity.
  expect(field.isConnected).toBe(true);
  expect(panel.querySelector('.settings-permission-table input[data-floe-control=input]')).toBe(field);
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe(original + '_edited');
  inspectCategory('permission_policy', panel, locale);
  await page.screenshot();
});


it.each([1440, 320])('previews affected grants and cancels permission changes without writing at %ipx', async width => {
  await mount(width, 'zh-CN', width === 320);
  const copy = createTestI18nHelpers('zh-CN');
  const current = fixture.settings();
  fixture.context.mutateSettings({ ...current, permission_policy: { ...current.permission_policy!, by_app: { 'com.example.editor': { read: true, write: false, execute: false } } } });
  const panel = await openCategory('permission_policy');
  const ceiling = panel.querySelector<HTMLInputElement>('.settings-permission-ceiling input')!;
  const read = panel.querySelector<HTMLInputElement>('.settings-permission-table input[type=checkbox]')!;
  await userEvent.click(ceiling.labels![0]);
  const preview = panel.querySelector<HTMLElement>('[data-permission-preview]')!;
  expect(preview.textContent).toContain('user_design_reviewer');
  expect(preview.textContent).toContain('com.example.editor');
  expect(read.checked).toBe(true);
  expect(preview.scrollWidth).toBeLessThanOrEqual(preview.clientWidth + 1);
  await page.screenshot();
  await userEvent.click(ceiling.labels![0]);
  expect(ceiling.checked).toBe(true);
  expect(panel.querySelector('[data-permission-preview]')).toBeNull();
  expect(read.checked).toBe(true);
  await new Promise(resolve => setTimeout(resolve, 800));
  expect(fixture.requests.filter(request => request.init.method === 'PUT')).toHaveLength(0);
  await page.getByRole('button', { name: copy.t('permissionPolicy.addRule'), exact: true }).first().click();
  const added = panel.querySelectorAll<HTMLInputElement>('.settings-permission-subject input')[1];
  expect(document.activeElement).toBe(added);
  expect(added.placeholder).toBe(copy.t('settingsDesign.publicUserID'));
  await new Promise(resolve => setTimeout(resolve, 800));
  expect(panel.querySelector('.settings-permission-subject [role=alert]')).toBeNull();
  expect(panel.textContent).not.toContain('is incomplete');
  added.blur();
  expect(added.getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(added.getAttribute('aria-describedby')!)?.textContent).toBe(copy.t('settingsDesign.subjectRequired'));
  await userEvent.type(added, 'user_design_reviewer');
  added.blur();
  expect(document.getElementById(added.getAttribute('aria-describedby')!)?.textContent).toBe(copy.t('settingsDesign.duplicateSubject'));
  await page.screenshot();
  expect(fixture.requests.filter(request => request.init.method === 'PUT')).toHaveLength(0);
});

it('keeps only local debug actions available in an offline settings dialog', async () => {
  await mount(320, 'zh-CN', true);
  Object.assign(context, { canInteract: () => false, protocol: { status: () => 'disconnected' } });
  const panel = await openCategory('debug_console');
  const toggle = panel.querySelector<HTMLInputElement>('[role=switch]')!;
  expect(toggle.disabled).toBe(false);
  await userEvent.click(toggle.labels![0]);
  expect(fixture.context.env.debugConsoleEnabled()).toBe(true);
  const refresh = createTestI18nHelpers('zh-CN').t('common.actions.refresh');
  expect(document.querySelector(`[data-floe-dialog-header] [aria-label="${refresh}"]`)).toBeNull();
  expect(panel.querySelector('.redeven-settings-read-error')).toBeNull();
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
  await page.screenshot();
});

it('replaces bound storage locations with an access message after losing administrator access', async () => {
  await mount(320, 'zh-CN', true);
  const panel = await openCategory('storage');
  const copy = createTestI18nHelpers('zh-CN');
  api.request.mockResolvedValueOnce({ entries: [{ id: 'run1', owner: 'automation', path: '/external/run1', role: 'run_files', backup: 'external' }], next_cursor: '' });
  await page.getByRole('button', { name: copy.t('storage.placement.externalLocations'), exact: true }).click();
  await expect.element(page.getByText('/external/run1', { exact: true })).toBeVisible();
  fixture.setCanAdmin(false);
  expect(panel.textContent).not.toContain('/external/run1');
  expect(panel.querySelector('.storage-overview [role=status]')?.textContent).toBe(copy.t('storage.adminOnly'));
  expect(panel.querySelector('.storage-view-tabs')).toBeNull();
  await page.screenshot();
});

it.each([1440, 320])('shows a selectable configuration path after denied copying at %ipx', async width => {
  await mount(width, 'zh-CN', width === 320);
  const panel = await openCategory('config');
  const path = panel.querySelector<HTMLElement>('.settings-copy-value code')!;
  const copy = panel.querySelector<HTMLButtonElement>('.settings-copy-value button')!;
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
  vi.spyOn(document, 'execCommand').mockReturnValue(false);
  await userEvent.click(copy);
  expect(path.textContent).toBe(fixture.settings().config_path);
  expect(getComputedStyle(path).userSelect).toBe('text');
  expect(copy.getBoundingClientRect().left).toBeGreaterThanOrEqual(path.getBoundingClientRect().right);
  expect(panel.querySelector('.settings-copy-error')?.textContent).toBe(createTestI18nHelpers('zh-CN').t('settingsDesign.copyManually'));
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
  await page.screenshot();
  await userEvent.click(copy);
  expect(write).toHaveBeenCalledTimes(2);
  await expect.poll(() => copy.dataset.copied).toBe('true');
  expect(panel.querySelector('.settings-copy-error')).toBeNull();
});

it.each([1440, 320])('checks the Redi recovery target, controls and cancellation at %ipx', async width => {
  await mount(width, 'zh-CN', width === 320);
  const copy = createTestI18nHelpers('zh-CN');
  fixture.setReadinessSnapshot({ state: 'degraded', reason_code: 'host_thread_settings_missing', issue_count: 1, retryable: false, safe_to_retry: false });
  const panel = await openCategory('flower_recovery');
  const threadID = 'thread_01e580ad-1db7-49e3-a8cf-55aead401487';
  api.request.mockResolvedValueOnce({ issue_count: 1, items: [{ thread_id: threadID, phase: 'idle', status: 'idle' }] });
  await page.getByRole('button', { name: copy.t('aiReadiness.actions.reviewIssues'), exact: true }).click();
  const row = panel.querySelector<HTMLElement>('[data-orphan-thread-id]')!;
  expect(row.querySelectorAll('dt')).toHaveLength(2);
  expect(row.querySelectorAll('[role=combobox]')).toHaveLength(2);
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
  await page.screenshot();
  await page.getByRole('button', { name: copy.t('common.actions.delete'), exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.t('aiReadiness.settings.confirmDelete'), exact: true });
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog).toHaveTextContent(threadID);
  await expect.poll(() => dialog.element().getAttribute('data-floating-presence')).toBe('open');
  await Promise.all(dialog.element().getAnimations().map(animation => animation.finished));
  await page.screenshot();
  await dialog.getByRole('button', { name: copy.t('common.actions.cancel'), exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(api.request.mock.calls.some(([url]) => url.endsWith('/orphan_roots/delete'))).toBe(false);
});

it.each([1440, 320])('preserves live permission controls through editing, ceilings, deletion and resize at %ipx', async width => {
  await mount(width);
  await media.emulateTouchInput(width === 320);
  const panel = await openCategory('permission_policy');
  const table = panel.querySelector<HTMLElement>('.settings-permission-table')!;
  const original = table.querySelector<HTMLInputElement>('input[data-floe-control=input]')!;
  const originalRead = table.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  const name = original.value;
  await userEvent.type(page.getByRole('textbox', { name: 'User', exact: true }), '_typed');
  expect(original.value).toBe(name + '_typed');
  expect(original.isConnected).toBe(true);
  expect(document.activeElement).toBe(original);
  await userEvent.click(originalRead.labels![0]);
  expect(originalRead.isConnected).toBe(true);
  expect(originalRead.checked).toBe(false);
  await userEvent.click((page.getByRole('checkbox', { name: 'Write', exact: true }).element() as HTMLInputElement).labels![0]);
  await page.getByRole('button', { name: 'Apply limit', exact: true }).click();
  const originalWrite = original.closest('tr')!.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1];
  expect(original.isConnected).toBe(true);
  expect(originalWrite.disabled).toBe(true);
  expect(originalWrite.checked).toBe(false);
  await page.getByRole('button', { name: createTestI18nHelpers('en-US').t('permissionPolicy.addRule'), exact: true }).first().click();
  await page.getByRole('button', { name: createTestI18nHelpers('en-US').t('permissionPolicy.addRule'), exact: true }).first().click();
  const later = table.querySelectorAll<HTMLInputElement>('input[data-floe-control=input]');
  const second = later[1], third = later[2];
  await userEvent.type(page.getByRole('textbox', { name: 'User', exact: true }).nth(1), 'user_second');
  await userEvent.type(page.getByRole('textbox', { name: 'User', exact: true }).nth(2), 'user_third');
  expect(second.value).toBe('user_second'); expect(third.value).toBe('user_third');
  second.focus();
  // Remove the preceding subject without moving keyboard focus to the row that shifts into its index.
  original.closest('tr')!.querySelector<HTMLButtonElement>('button')!.click();
  expect(original.isConnected).toBe(false);
  expect(second.isConnected).toBe(true); expect(third.isConnected).toBe(true);
  expect(document.activeElement).toBe(second);
  expect([...table.querySelectorAll('input[data-floe-control=input]')]).toEqual([second, third]);
  await userEvent.keyboard('_kept');
  expect(second.value).toBe('user_second_kept'); expect(third.value).toBe('user_third');
  const secondExecute = second.closest('tr')!.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[2];
  await userEvent.click(secondExecute.labels![0]);
  expect(secondExecute.isConnected).toBe(true); expect(secondExecute.checked).toBe(false);
  expect(third.closest('tr')!.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[2].checked).toBe(true);
  second.focus();
  await page.viewport(width === 320 ? 1440 : 320, 1000);
  expect(second.isConnected).toBe(true); expect(document.activeElement).toBe(second);
  await expect.poll(() => fixture.requests.filter(request => request.init.method === 'PUT').length).toBeGreaterThan(0);
  expect(second.isConnected, 'autosave acknowledgement retains the exact edited control').toBe(true);
  expect(document.activeElement).toBe(second);
  const policy = fixture.settings().permission_policy!;
  expect(policy.by_user).toEqual({ user_second_kept: { read: true, write: false, execute: false }, user_third: { read: true, write: false, execute: true } });
  expect(policy.local_max).toEqual({ read: true, write: false, execute: true });
});


it('keeps newer permission edits across delayed autosave acknowledgement', async () => {
  await mount(1440);
  const panel = await openCategory('permission_policy');
  const field = panel.querySelector<HTMLInputElement>('.settings-permission-table input[data-floe-control=input]')!;
  const original = field.value;
  const save = context.saveSettings;
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const writes = vi.fn(async (...args: Parameters<typeof save>) => {
    if (writes.mock.calls.length === 1) await delayed;
    return save(...args);
  });
  context.saveSettings = writes;
  await userEvent.type(page.getByRole('textbox', { name: 'User', exact: true }), '_first');
  await expect.poll(() => writes.mock.calls.length).toBe(1);
  await userEvent.keyboard('_second');
  expect(field.value).toBe(original + '_first_second');
  release();
  await expect.poll(() => fixture.requests.length).toBeGreaterThan(0);
  expect(field.isConnected, 'older acknowledged snapshot must not replace the live edited rule').toBe(true);
  expect(field.value).toBe(original + '_first_second');
  expect(document.activeElement).toBe(field);
  await expect.poll(() => writes.mock.calls.length).toBe(2);
  await expect.poll(() => fixture.settings().permission_policy!.by_user?.[original + '_first_second']).toEqual({ read: true, write: false, execute: false });
  expect(field.isConnected).toBe(true); expect(document.activeElement).toBe(field);
  expect(fixture.settings().permission_policy!.by_user?.[original + '_first']).toBeUndefined();
});


it.each((['user', 'app'] as const).flatMap(scope => (['add', 'rename', 'normalize'] as const).map(kind => ({ scope, kind }))))('preserves $scope permission input order and focus when an acknowledgement must $kind a subject', async ({ scope, kind }) => {
  await mount(1440);
  const panel = await openCategory('permission_policy');
  if (scope === 'app') {
    const current = fixture.settings();
    fixture.context.mutateSettings({ ...current, permission_policy: { ...current.permission_policy!, by_app: { app_existing: { read: true, write: false, execute: false } } } });
  }
  const copy = createTestI18nHelpers('en-US');
  const inputName = copy.t(scope === 'user' ? 'permissionPolicy.userHeader' : 'permissionPolicy.appHeader');
  const rules = () => scope === 'user' ? fixture.settings().permission_policy!.by_user : fixture.settings().permission_policy!.by_app;
  const table = panel.querySelectorAll<HTMLElement>('.settings-permission-table')[scope === 'user' ? 0 : 1];
  const first = table.querySelector<HTMLInputElement>('input[data-floe-control=input]')!;
  const originalKey = first.value;
  await page.getByRole('button', { name: copy.t('permissionPolicy.addRule'), exact: true }).nth(scope === 'user' ? 0 : 1).click();
  const added = table.querySelectorAll<HTMLInputElement>('input[data-floe-control=input]')[1];
  const subject = kind === 'add' ? 'aaa_added' : 'user_second';
  const addedLocator = page.getByRole('textbox', { name: inputName, exact: true }).nth(1);
  await userEvent.type(addedLocator, subject);
  let field = added;
  let canonical = subject;
  if (kind !== 'add') {
    const firstLocator = page.getByRole('textbox', { name: inputName, exact: true }).first();
    canonical = kind === 'rename' ? 'zzz_renamed' : 'user_changed';
    await firstLocator.fill(kind === 'normalize' ? ` ${canonical} ` : canonical);
    field = first;
  }
  await expect.poll(() => rules()?.[canonical]).toBeDefined();
  expect([...table.querySelectorAll('input[data-floe-control=input]')], 'an acknowledgement never reorders existing live rules').toEqual([first, added]);
  expect(field.isConnected).toBe(true);
  expect(field.value).toBe(canonical);
  expect(document.activeElement, 'the acknowledged subject retains keyboard focus').toBe(field);
  await userEvent.keyboard('_continued');
  expect(field.value).toBe(canonical + '_continued');
  await expect.poll(() => rules()?.[canonical + '_continued']).toBeDefined();
  expect(field.isConnected).toBe(true); expect(document.activeElement).toBe(field);
  expect([...table.querySelectorAll('input[data-floe-control=input]')]).toEqual([first, added]);
  expect(rules()?.[canonical]).toBeUndefined();
  expect(kind === 'add' ? first.value : added.value).toBe(kind === 'add' ? originalKey : subject);
});

it('keeps surviving permission controls in place while appending sorted external subjects and removing absent rules', async () => {
  await mount(1440);
  const panel = await openCategory('permission_policy');
  const table = panel.querySelector<HTMLElement>('.settings-permission-table')!;
  const field = table.querySelector<HTMLInputElement>('input[data-floe-control=input]')!;
  field.focus();
  const readOnly = { read: true, write: false, execute: false };
  const current = fixture.settings();
  fixture.context.mutateSettings({ ...current, permission_policy: { ...current.permission_policy!, by_user: { zzz_external: readOnly, [field.value]: { ...readOnly, execute: true }, aaa_external: readOnly } } });
  const rows = [...table.querySelectorAll<HTMLInputElement>('input[data-floe-control=input]')];
  expect(rows.map(input => input.value)).toEqual([field.value, 'aaa_external', 'zzz_external']);
  expect(rows[0]).toBe(field); expect(document.activeElement).toBe(field);
  expect(field.closest('tr')!.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[2].checked).toBe(true);
  const absent = rows[2];
  fixture.context.mutateSettings({ ...fixture.settings(), permission_policy: { ...fixture.settings().permission_policy!, by_user: { [field.value]: readOnly, aaa_external: readOnly } } });
  expect([...table.querySelectorAll('input[data-floe-control=input]')]).toEqual([field, rows[1]]);
  expect(absent.isConnected).toBe(false); expect(document.activeElement).toBe(field);
});

it('saves real picture selections immediately and never writes from category navigation', async () => {
  await mount(1024);
  const panel = await openCategory('applications');
  await expandPictureSettings(panel);
  const owner = api.request.getMockImplementation()!;
  const updates: unknown[] = [];
  api.request.mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (url.endsWith('/host-applications/picture') && init.method === 'PUT') {
      const value = JSON.parse(String(init.body)); updates.push(value); return value;
    }
    return owner(url, init);
  });
  const picker = page.getByRole('combobox', { name: 'Picture quality', exact: true });
  await picker.click();
  await page.getByRole('option', { name: 'Motion first', exact: true }).click();
  await expect.poll(() => updates).toEqual([{ mode: 'smooth', max_dimension: 0, frame_rate: 0 }]);
  const field = picker.element();
  await openCategory('appearance');
  await openCategory('applications');
  expect(panel.querySelector<HTMLElement>('.host-access-picture')!.dataset.open).toBe('false');
  expect(field.closest('.floe-settings-disclosure__panel')?.getAttribute('inert')).not.toBeNull();
  await expect.poll(() => (field as HTMLElement).checkVisibility({visibilityProperty:true})).toBe(false);
  expect(updates).toHaveLength(1);
  await expandPictureSettings(panel);
  expect(picker.element()).toBe(field);
  expect(panel.querySelector('.application-picture-save')).toBeNull();
  expect(updates).toHaveLength(1);
  session.close();
  session.open({ section: 'applications' });
  expect(panel.querySelector<HTMLElement>('.host-access-picture')!.dataset.open).toBe('false');
  await expandPictureSettings(panel);
  await expect.element(picker).toBeVisible();
  expect(updates).toHaveLength(1);
});

it.each(['Picture quality', 'Resolution limit', 'Frame rate limit'])('closes the retained %s popup on category navigation and dialog close', async label => {
  await mount(1024); const panel = await openCategory('applications');
  await expandPictureSettings(panel);
  const picker = page.getByRole('combobox', { name: label, exact: true });
  await picker.click(); await expect.element(page.getByRole('listbox')).toBeVisible();
  await openCategory('appearance');
  await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
  await openCategory('applications');
  await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
  await expandPictureSettings(panel);
  await picker.click(); await expect.element(page.getByRole('listbox')).toBeVisible();
  session.close();
  await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
  expect(api.request.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
});

it.each([
  { locale: 'zh-CN' as const, width: 390, dark: false, touch: true },
  { locale: 'zh-TW' as const, width: 1440, dark: false, touch: false },
  { locale: 'de-DE' as const, width: 320, dark: true, touch: false },
  { locale: 'en-US' as const, width: 1024, dark: true, touch: true },
])('keeps populated settings usable in $locale at $width px with dark=$dark and coarse=$touch', async ({ locale, width, dark, touch }) => {
  await media.emulateMediaPreferences({ reducedMotion: 'reduce', colorScheme: dark ? 'dark' : 'light' });
  await media.emulateTouchInput(touch);
  await mount(width, locale, dark);
  expect(matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
  expect(matchMedia('(pointer: coarse)').matches).toBe(touch);
  for (const section of ['appearance', 'terminal', 'ai', 'flower_providers', 'flower_permissions', 'browser', 'applications', 'containers', 'services', 'extensions', 'apps', 'runtime', 'connection', 'codespaces', 'storage', 'flower_recovery', 'agent'] as const) {
    const panel = await openCategory(section);
    inspectCategory(section, panel, locale);
    await page.screenshot();
  }
}, 60_000);

it('retains exact service drafts through real resource switches, invalid targets and owner refresh', async () => {
  await mount(1024);
  const panel = await openCategory('services');
  const picker = page.getByRole('combobox', { name: 'Added services', exact: true });
  const name = page.getByRole('textbox', { name: /^Name \*/ });
  await expect.element(name).toHaveValue('Development API');
  await name.fill('Unsaved API details');
  const first = name.element();
  await picker.click(); await page.getByRole('option', { name: 'Background Worker', exact: true }).click();
  await expect.element(name).toHaveValue('Background Worker');
  await name.fill('Unsaved worker details');
  const second = name.element();
  session.open({ section: 'services', resource: 'missing-service' });
  await expect.element(page.getByRole('alert')).toHaveTextContent('This settings target is no longer available.');
  expect([...panel.querySelectorAll<HTMLElement>('[data-testid=managed-service-settings]')].filter(node => node.checkVisibility())).toHaveLength(0);
  await picker.click(); await page.getByRole('option', { name: 'Development API', exact: true }).click();
  await expect.element(name).toHaveValue('Unsaved API details');
  expect(name.element()).toBe(first);
  const reads = () => api.request.mock.calls.filter(([url]) => String(url).endsWith('/design-service/settings')).length;
  const before = reads();
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.poll(reads).toBeGreaterThan(before);
  await expect.element(name).toHaveValue('Unsaved API details');
  expect(name.element()).toBe(first);
  await picker.click(); await page.getByRole('option', { name: 'Background Worker', exact: true }).click();
  await expect.element(name).toHaveValue('Unsaved worker details');
  expect(name.element()).toBe(second);
  inspectCategory('services', panel, 'en-US');
});

it.each(['appearance','terminal','browser','containers','services','apps','logging'] as const)('retires %s category selector portal on navigation', async section => {
 await mount(1440); const panel = await openCategory(section);
 const selector=(['terminal','containers','services','apps'].includes(section) ? document.querySelector<HTMLElement>('.redeven-settings-header-resource [role=combobox]') : panel.querySelector<HTMLElement>('[role=combobox]'))!; expect(selector).not.toBeNull();
 selector.click();
 await expect.poll(() => document.querySelectorAll('[role=listbox]').length).toBeGreaterThan(0);
 session.open({section:section==='appearance'?'terminal':'appearance'});
 await expect.poll(() => document.querySelectorAll('[role=listbox]').length,{timeout:1500}).toBe(0);
});


it('hidden browser option cannot persist a frame rate choice', async () => {
 await mount(1440); const panel=await openCategory('browser');
 panel.querySelector<HTMLElement>('[role=combobox]')!.click();
 await expect.poll(() => document.querySelectorAll('[role=option]').length).toBeGreaterThan(0);
 const option=[...document.querySelectorAll<HTMLElement>('[role=option]')].find(node=>node.getAttribute('aria-selected')!=='true')!;
 const store=Object.fromEntries(Object.entries(localStorage)); session.open({section:'appearance'}); option.click();
 expect(Object.fromEntries(Object.entries(localStorage))).toEqual(store);
});


it('stale selected terminal option cannot navigate from another category', async () => {
 await mount(1440); await openCategory('terminal'); document.querySelector<HTMLElement>('[data-settings-resource-path] [role=combobox]')!.click();
 await expect.poll(() => document.querySelectorAll('[role=option]').length).toBeGreaterThan(0);
 const option=[...document.querySelectorAll<HTMLElement>('[role=option]')].find(node=>node.getAttribute('aria-selected')!=='true')!;
 session.open({section:'appearance'}); option.click(); await new Promise(resolve=>setTimeout(resolve,0));
 expect(session.target()?.section).toBe('appearance');
});


it.each([320, 1024])('uses one icon list and header-owned resource navigation at %ipx', async width => {
  await mount(width, 'zh-CN', true);
  for (const section of ['containers', 'services', 'apps'] as const) {
    session.open({ section });
    const panel = document.querySelector<HTMLElement>(`[data-testid="settings-section-${section}"]`);
    await expect.element(page.getByTestId(`settings-section-${section}`)).toBeVisible();
    const live = () => document.querySelector<HTMLElement>(`[data-testid="settings-section-${section}"]`)!;
    await expect.poll(() => live().querySelectorAll('[data-settings-resource-list] button').length, { timeout: 5000 }).toBeGreaterThan(0);
    expect(live().querySelector('[role=combobox]')).toBeNull();
    for (const row of live().querySelectorAll('[data-settings-resource-list] button')) expect(row.querySelector('svg, img')).not.toBeNull();
    for (const image of live().querySelectorAll<HTMLImageElement>('.container-service-brand img')) {
      await image.decode();
      expect(image.naturalWidth).toBeGreaterThan(0);
    }
    await page.screenshot();
    live().querySelector<HTMLButtonElement>('[data-settings-resource-list] button')!.click();
    await expect.poll(() => document.querySelector('.redeven-settings-header-resource [role=combobox]')).not.toBeNull();
    expect(live().querySelector('[data-settings-resource-list]')).toBeNull();
    const header = document.querySelector<HTMLElement>('.redeven-settings-header-resource')!;
    if (width === 320) expect(header.querySelector('[role=combobox]')!.getBoundingClientRect().width).toBeGreaterThan(150);
    await page.screenshot();
    expect(panel?.querySelector('[data-settings-resource-toolbar]')).toBeNull();
  }
});

it.each([320, 1440])('keeps the header stable without a back button when entering resources at %ipx', async width => {
  await mount(width, 'zh-CN');
  await expect.poll(() => getComputedStyle(document.querySelector<HTMLElement>('[role=dialog]')!).opacity).toBe('1');
  for (const section of ['containers', 'services', 'apps'] as const) {
    session.open({ section });
    const live = () => document.querySelector<HTMLElement>(`[data-testid="settings-section-${section}"]`)!;
    await expect.poll(() => live()?.querySelector('[data-settings-resource-list] button'), { timeout: 5000 }).not.toBeNull();
    const row = live().querySelector<HTMLButtonElement>('[data-settings-resource-list] button')!;
    const name = row.getAttribute('aria-label')!;
    const header = document.querySelector<HTMLElement>('[data-floe-dialog-header]')!;
    const anchor = () => header.querySelector<HTMLElement>(width >= 768 ? '.redeven-settings-breadcrumb > span' : '.redeven-settings-mobile-nav')!;
    const before = anchor().getBoundingClientRect();
    await userEvent.click(row);
    await expect.poll(() => header.querySelector('[data-settings-resource-path]')?.textContent).toContain(name);
    expect(header.querySelector('[data-settings-parent]')).toBeNull();
    expect(anchor().getBoundingClientRect().left).toBeCloseTo(before.left, 0);
    expect(anchor().getBoundingClientRect().top).toBeCloseTo(before.top, 0);
    expect(header.querySelectorAll('[data-settings-resource-picker]')).toHaveLength(1);
    const path = header.querySelector<HTMLElement>('[data-settings-resource-path]')!;
    expect(path.checkVisibility()).toBe(true);
    expect(path.querySelector('[role=combobox]')!.getBoundingClientRect().width).toBeGreaterThan(150);
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    expect(path.getBoundingClientRect().right).toBeLessThanOrEqual(header.getBoundingClientRect().right);
    await page.screenshot();
    const parent = header.querySelector<HTMLButtonElement>('[data-settings-category-parent]')!;
    if (width >= 768) await userEvent.click(parent);
    else {
      const category = header.querySelector<HTMLElement>('.redeven-settings-mobile-nav [role=combobox]')!;
      const name = category.textContent!.trim();
      await userEvent.click(category);
      await page.getByRole('option', { name, exact: true }).click();
    }
    await expect.poll(() => session.target()).toEqual({ section });
    expect(header.querySelector('[data-settings-resource-path]')).toBeNull();
    expect(api.mutations).not.toHaveBeenCalled();
  }
});

it.each([320, 1440])('embeds a usable lifecycle editor in the full settings dialog at %ipx', async width => {
  await mount(width, 'en-US', false, true);
  const panel = await openCategory('services');
  await page.getByRole('tab', { name: 'Lifecycle', exact: true }).click();
  await expect.poll(() => panel.querySelector('.monaco-editor .view-line'), { timeout: 15000 }).not.toBeNull();
  const editor = panel.querySelector<HTMLElement>('.floe-code-editor')!;
  expect(editor.getBoundingClientRect().height).toBeGreaterThanOrEqual(300);
  const surface = document.querySelector<HTMLElement>('[role=dialog]')!;
  expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
  await userEvent.click(editor.querySelector<HTMLElement>('.view-line')!);
  await userEvent.keyboard('{End}'); await userEvent.keyboard(' edited');
  await expect.poll(() => editor.textContent?.replaceAll('\u00a0', ' ')).toContain('echo start edited');
  await page.screenshot();
  session.open({ section: 'storage' });
  session.open({ section: 'services', resource: 'design-service' });
  await expect.element(page.getByTestId('settings-section-services')).toBeVisible();
  await expect.poll(() => panel.querySelector('.floe-code-editor')).toBe(editor);
  await expect.poll(() => editor.textContent?.replaceAll('\u00a0', ' ')).toContain('echo start edited');
});

it('finds translated fields and reveals the current category when reopening or following a target', async () => {
  await mount(1280, 'zh-CN');
  await openCategory('appearance');
  const search = () => page.getByRole('searchbox');
  for (const [word, section] of [['字体', 'terminal'], ['模型', 'ai'], ['代理', 'containers'], ['MCP', 'extensions'], ['插件', 'extensions'], ['技能', 'extensions']]) {
    await search().fill(word);
    expect(document.querySelector(`[data-settings-nav-item=${section}]`), word).not.toBeNull();
  }
  await search().fill('密码');
  expect(document.querySelectorAll('[data-settings-nav-item]')).toHaveLength(0);
  session.close();
  await expect.poll(session.present).toBe(false);
  const panel = await openCategory('logging');
  await expect.element(search()).toHaveValue('');
  inspectCategory('logging', panel, 'zh-CN');
  await search().fill('MCP');
  await openCategory('appearance');
  await expect.element(search()).toHaveValue('');
  expect(api.mutations).not.toHaveBeenCalled();
});

it('keeps the active category visible in the searchable mobile menu', async () => {
  await mount(390, 'zh-CN');
  await openCategory('logging');
  await userEvent.click(document.querySelector<HTMLElement>('.redeven-settings-mobile-nav [role=combobox]')!);
  await expect.poll(() => {
    const list = document.querySelector<HTMLElement>('[role=listbox]');
    const row = list?.querySelector('[aria-selected=true]')?.getBoundingClientRect();
    const viewport = list?.getBoundingClientRect();
    return row && viewport && row.top >= viewport.top && row.bottom <= viewport.bottom;
  }).toBe(true);
  await page.screenshot();
  await page.getByRole('searchbox').fill('MCP');
  await page.getByRole('option').click();
  await expect.poll(() => document.activeElement?.getAttribute('aria-selected')).toBe('true');
  expect(document.activeElement?.textContent).toContain('MCP');
});

it('cancels a pending category change on reselection and explicit close', async () => {
  await mount(1280);
  await openCategory('debug_console');
  const choose = (section: string) => document.querySelector<HTMLElement>(`[data-settings-nav-item=${section}]`)!.click();
  choose('logging');
  choose('debug_console');
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(session.target()?.section).toBe('debug_console');
  choose('logging');
  session.close();
  await expect.poll(session.present).toBe(false);
  expect(session.target()).toBeNull();
});

it('opens matching panels and focuses the requested field without a write', async () => {
  await mount(1280, 'zh-CN');
  for (const [query, section, selector] of [
    ['MCP', 'extensions', '[role=tab][id$="-mcp-tab"]'],
    ['插件', 'extensions', '[role=tab][id$="-plugins-tab"]'],
    ['模型提供商', 'flower_providers', '.flower-settings-providers-section'],
    ['字体', 'terminal', '[data-terminal-preview=font][open] > summary'],
    ['主题', 'appearance', '.floe-theme-picker'],
    ['模型', 'ai', '.flower-settings-current-model'],
    ['权限', 'flower_permissions', '.flower-settings-policy-card[aria-checked=true]'],
  ]) {
    await page.getByRole('searchbox', { name: '搜索设置', exact: true }).fill(query);
    await userEvent.click(document.querySelector<HTMLElement>(`[data-settings-nav-item=${section}]`)!);
    await expect.poll(() => document.activeElement?.matches(selector), { message: query }).toBe(true);
  }
  expect(api.mutations).not.toHaveBeenCalled();
});

it.each(['terminal', 'containers', 'services', 'apps'] as const)('returns to the %s index on active sidebar selection', async section => {
  await mount(1280);
  await openCategory(section);
  await userEvent.click(document.querySelector<HTMLElement>(`[data-settings-nav-item=${section}]`)!);
  await expect.poll(session.target).toEqual({ section });
  expect(session.present()).toBe(true);
  expect(api.mutations).not.toHaveBeenCalled();
});
