import '../../../index.css';
import '../../flower-feature.css';
import { BUILT_IN_SHELL_THEME_DEFAULTS, FloeProvider } from '@floegence/floe-webapp-core';
import { redevenShellPresets } from '../../../../../../../desktop/src/shared/appearanceFields';
import { createSignal, onCleanup } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { watchSolidOwnership } from '../../../test/solidOwnership';
import { EnvSettingsDialog } from './EnvSettingsDialog';
import { createSettingsSession } from '../../../../../../settings_ui/src/settingsSession';
import { createFlowerModelReadResource } from '../../../../../../flower_ui/src/modelDirectory';
import type { FlowerSettingsSnapshot } from '../../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { TerminalSettingsAttachmentsProvider, terminalSettingsResource, useTerminalSettingsAttachments, type TerminalSettingsAttachment } from '../../services/terminalSettingsTargets';
import { envComputerViewerFrameRate } from '../../services/computerViewerPreferences';
import { readWorkbenchLocalPreferences, writeWorkbenchTheme } from '../../services/workbenchLocalPreferences';
import { useTerminalPreferences } from '../../services/terminalPreferences';
import { personalUIFixture } from '../../../test/personalUIFixture';
import type { EnvSettingsPageContextValue } from './EnvSettingsPageContext';
import { SettingsPanelContext, type SettingsPanelRegistration } from '../../../../../../settings_ui/src/SettingsPanelHost';
import { FlowerComputerConnections } from '../../../../../../flower_ui/src/FlowerComputerConnections';
import { computerUseEnUS } from '../../../../../../flower_ui/src/computerUseCopy';
import { agentPluginsFixture } from '../../flower/agentPluginsFixture';
import { I18nProvider } from '../../i18n';
import { writeStoredLanguagePreference } from '../../i18n/storage';
let session: ReturnType<typeof createSettingsSession>;
let dispose: (() => void) | undefined;
let admin: () => boolean;
let setAdmin: (value: boolean) => void;
let loading: () => boolean;
let setLoading: (value: boolean) => void;
let settingsError: () => Error | null;
let setSettingsError: (value: Error | null) => void;
let fromFlower = false;
let openContextualBrowser: (value: boolean) => void;
const changes = vi.fn();
const refresh = vi.fn(async () => undefined);
const returnToFlower = vi.fn(() => session.close());
const snapshot: FlowerSettingsSnapshot = {
  defaults: { permission_type: 'approval_required' },
  model_profile: { schema_version: 1, current_model_id: 'openai/gpt-5.2', providers: [{ id: 'openai', name: 'OpenAI', type: 'openai', models: [{ model_name: 'gpt-5.2', context_window: 400000, input_modalities: ['text'] }] }] },
  provider_secrets: [{ provider_id: 'openai', provider_api_key_configured: true, web_search_api_key_configured: false }],
};
const storageTaskOwner = vi.hoisted(() => ({ canvasID: '' }));
const storageNavigation = vi.hoisted(() => ({ thread: vi.fn(), plugins: vi.fn(), surface: vi.fn(), files: vi.fn(), workbench: vi.fn(), canvas: vi.fn(), automation: vi.fn() }));
const terminals = vi.hoisted(() => ({ attach: vi.fn(), takeover: vi.fn(), configure: vi.fn(), getLayout: vi.fn(), putWidget: vi.fn(), stream: vi.fn(), refresh: vi.fn() }));
const retention = { effective: { max_lines: 1000, max_bytes: 1048576 }, defaults: { max_lines: 1000, max_bytes: 1048576 }, overrides: null };
const layout = { seq: 1, revision: 1, updated_at_unix_ms: 1, widgets: [{ widget_id: 'widget-a', widget_type: 'redeven.terminal', x: 0, y: 0, width: 600, height: 400, z_index: 1, created_at_unix_ms: 1 }], widget_states: [{ widget_id: 'widget-a', widget_type: 'redeven.terminal', revision: 1, updated_at_unix_ms: 1, state: { kind: 'terminal', session_ids: ['session-a'], font_size: 14, font_family_id: 'jetbrains' } }], sticky_notes: [], annotations: [], background_layers: [] };
vi.mock('../../services/terminalSessionCatalog', () => ({ useTerminalSessionCatalog: () => ({ sessions: () => [{ id: 'session-a', name: 'Workspace terminal' }, { id: 'unattached', name: 'Unattached terminal' }], refresh: terminals.refresh }) }));
vi.mock('../../services/workbenchLayoutApi', async original => ({ ...await original<object>(), getWorkbenchLayoutSnapshot: terminals.getLayout, putWorkbenchWidgetState: terminals.putWidget, connectWorkbenchLayoutEventStream: terminals.stream }));
function LiveTerminalFixture() {
  const registry = useTerminalSettingsAttachments()!;
  onCleanup(registry.register({ widgetID: 'widget-a', ready: () => true, controllers: () => new Map([['session-a', 'controller-a']]), transport: { attach: terminals.attach, takeover: terminals.takeover, historyRetention: async () => retention, configureHistoryRetention: terminals.configure } } as unknown as TerminalSettingsAttachment));
  onCleanup(registry.register({ widgetID: null, ready: () => true, controllers: () => new Map([['exec-a', 'controller-exec']]), sessions: () => [{ id: 'exec-a', name: 'Container shell' }], transport: { attach: terminals.attach, takeover: terminals.takeover, historyRetention: async () => retention, configureHistoryRetention: terminals.configure } } as unknown as TerminalSettingsAttachment));
  return null;
}
const save = vi.fn(async () => { setLoading(true); return snapshot; });
const adapter = { runtime: { display_name: 'Test environment' }, computerManagement: { loadEnvironment: vi.fn(async () => ({ hostname: 'Test environment', platform: 'linux', managed: { state: 'ready' }, desktop: { state: 'ready' }, chrome: { installations: [], profiles: [] } })), loadExtensionStatus: vi.fn(async () => ({ installations: [], profiles: [] })), setupExtension: vi.fn(), openExtension: vi.fn() }, loadSettings: async () => snapshot, canMutate: true, saveComputerUseEnabled: vi.fn(async (enabled: boolean) => ({ ...snapshot, defaults: { ...snapshot.defaults, computer_use_enabled: enabled } })), saveDefaultPermission: save, saveModelProfile: () => save(), extensions: {
  canInteract: () => true, canAdmin: () => true, plugins: agentPluginsFixture(),
  listSkills: async () => ({ skills: [], catalog_version: 1 }), listSkillSources: async () => ({ items: [] }), listMCP: async () => ({ servers: [] }),
} };
const env = {
  sendFlowerTurn: vi.fn(async (_request: import('../../../../../../flower_ui/src/FlowerTurnLauncherWindow').FlowerTurnLauncherSubmitInput) => 'theme-thread'),
  openFlowerTurnLauncher: vi.fn(),
  openFlowerConversation: storageNavigation.thread, openSurface: storageNavigation.surface, openFileBrowserAtPath: storageNavigation.files, setViewMode: storageNavigation.workbench,
  env_id: () => 'one', flowerScopeKey: () => 'one:incarnation', env: () => ({ permissions: { can_admin: true, can_read: true, can_write: true, can_execute: true } }),
  settingsSeq: () => 0, settingsOrigin: () => fromFlower ? { kind: 'flower' } : null, returnFromSettingsOrigin: returnToFlower, settingsFocusSeq: () => session.revision(), settingsFocusSection: () => session.target()?.section,
  openSettings: (section: string, target?: { resource?: string }) => session.open({ section: section as never, ...target }), bumpSettingsSeq: () => changes(),
  createSettingsFlowerAdapter: async () => adapter,
};
vi.mock('../EnvContext', async original => ({ ...await original<object>(), useEnvContext: () => env }));
vi.mock('./EnvSettingsPageContext', async original => {
  const actual = await original<typeof import('./EnvSettingsPageContext')>();
  return { ...actual, EnvSettingsPageProvider: (props: { children: import('solid-js').JSX.Element }) => {
    const [searchQuery, setSearchQuery] = createSignal('');
    const settings = Object.defineProperties(() => ({ runtime: { agent_home_dir: '/workspace', shell: '/bin/zsh' } }), { loading: { get: loading }, error: { get: settingsError } });
    const value = { env, protocol: { status: () => 'connected' }, activeSection: () => session.target()?.section ?? 'appearance', setActiveSection: () => {}, searchQuery, setSearchQuery,
      settings, canAdmin: () => admin(), canInteract: () => !loading() && !settingsError(), refreshSettingsPage: refresh, } as unknown as EnvSettingsPageContextValue;
    return <actual.EnvSettingsPageCtx.Provider value={value}>{props.children}</actual.EnvSettingsPageCtx.Provider>;
  } };
});
vi.mock('./sections/ConnectionSection', () => ({ ConnectionSection: () => <p>Generic current connection</p> }));
vi.mock('../../services/localApi', async original => ({ ...await original<object>(), fetchLocalApiJSON: async (url: string) => {
  if (url.endsWith('/storage/tasks')) return { entries: [{ id: 'thread-storage', tessiven_canvas_id: storageTaskOwner.canvasID, title: 'Storage conversation', available: true, can_clean: true, complete: true, bytes: 100, files: 1 }], next_cursor: '' };
  if (url.endsWith('/storage')) return { scanning: false, completed: 5, sampled_at: 1794801600000, volume: { total: 1000000000000, free: 640000000000, used: 360000000000 }, entries: ['apps', 'skills', 'flower', 'snapshots', 'task_files', 'automation'].map(id => ({ id, path: `/environment/${id}`, kind: 'persistent', backup: 'environment', bytes: 1000, present: true, complete: true, sampled_at: 1794801600000, files: 12, directories: 2, parts: [{ name: 'data', kind: 'directory', bytes: 1000, files: 12 }], other_bytes: 0, other_count: 0 })) };
  if (url.includes('history-retention?')) return retention;
  if (url.includes('history-retention')) return { supported: true, can_manage: true, defaults: { max_lines: 1000, max_bytes: 1048576 } };
  throw new Error(`Unexpected settings request: ${url}`);
} }));
beforeEach(watchSolidOwnership);
beforeEach(async () => { fromFlower = false; storageTaskOwner.canvasID = ''; writeStoredLanguagePreference('en-US'); await page.viewport(1440, 1000); terminals.getLayout.mockResolvedValue(layout); terminals.stream.mockImplementation(({ signal }: { signal: AbortSignal }) => new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))); });
afterEach(() => { dispose?.(); localStorage.clear(); document.body.replaceChildren(); window.history.replaceState({}, '', '/'); vi.clearAllMocks(); vi.restoreAllMocks(); });
function mount(section: 'terminal' | 'ai' | 'flower_providers' | 'flower_permissions' | 'runtime' | 'extensions' | 'browser' | 'appearance' | 'storage', contextualBrowser = false) {
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => {
    session = createSettingsSession({ history: true });
    [loading, setLoading] = createSignal(false);
    [settingsError, setSettingsError] = createSignal<Error | null>(null);
    [admin, setAdmin] = createSignal(true);
    const [registrations, setRegistrations] = createSignal<readonly SettingsPanelRegistration[]>([]);
    const [browserOpen, setBrowserOpen] = createSignal(false); openContextualBrowser = setBrowserOpen;
    const register = (entry: SettingsPanelRegistration) => { setRegistrations(items => [...items, entry]); return () => setRegistrations(items => items.filter(item => item !== entry)); };
    if (!session.target()) session.open({ section });
    return <I18nProvider><FloeProvider config={{theme: {shellPresets: redevenShellPresets, defaultShellPreset: BUILT_IN_SHELL_THEME_DEFAULTS}}}><TerminalSettingsAttachmentsProvider><LiveTerminalFixture /><SettingsPanelContext.Provider value={{ ...session, register, supportsResourceHeader: true }}>
      {contextualBrowser && <FlowerComputerConnections open={browserOpen()} onOpenChange={setBrowserOpen} threadID="context-thread" installationOnly adapter={adapter as never} copy={computerUseEnUS} />}
      <EnvSettingsDialog onOpenAutomation={storageNavigation.automation} onOpenServiceCanvas={storageNavigation.canvas} onOpenPluginCenter={storageNavigation.plugins} session={session} panels={registrations()} onThemeSourceChange={() => true} onShellThemeChange={() => true} /></SettingsPanelContext.Provider></TerminalSettingsAttachmentsProvider></FloeProvider></I18nProvider>;
  }, host);
}
it.each([1440, 390])('keeps Flower suggestions compact and the disclosure inset at %ipx', async width => {
  writeStoredLanguagePreference('zh-CN');
  await page.viewport(width, 960);
  vi.spyOn(env, 'createSettingsFlowerAdapter').mockResolvedValue({ ...adapter,
    loadSettings: async () => ({ ...snapshot, conversation_preferences: { composer_predictions: true, revision: 1, reasoning_by_model: {} } }),
    predictComposer: vi.fn(), saveConversationPreferences: vi.fn(),
    globalRules: { environment: 'Local Environment', load: async () => ({ text: '', revision: '1' }), save: vi.fn() },
  } as typeof adapter);
  mount('ai');
  const toggle = page.getByRole('switch', { name: '回复完成后建议下一条消息' });
  await expect.element(toggle).toBeVisible();
  await expect.poll(() => document.querySelector('[role=dialog]')?.getAttribute('data-floating-presence')).toBe('open');
  await document.fonts.ready;
  const button = toggle.element();
  const hint = document.getElementById(button.getAttribute('aria-describedby')!)!;
  const group = button.closest('.flower-settings-toggle-group')!;
  const box = group.getBoundingClientRect();
  const defaults = document.querySelector('[data-testid=conversation-defaults-settings]')!.getBoundingClientRect();
  const gap = box.top - defaults.bottom;
  const heading = document.querySelector('[data-testid=conversation-defaults-settings] .floe-settings-section__heading > p')!;
  const list = document.querySelector('[data-testid=conversation-defaults-settings] .floe-settings-list')!;
  expect(list.getBoundingClientRect().top - heading.getBoundingClientRect().bottom).toBeLessThanOrEqual(12);
  await page.screenshot();
  expect.soft(box.bottom - hint.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(9);
  expect(gap).toBeGreaterThanOrEqual(8);
  expect(gap).toBeLessThanOrEqual(16);
  expect(group.scrollWidth).toBeLessThanOrEqual(group.clientWidth);
  expect(document.querySelector('.flower-settings-policy-card')).toBeNull();
});

it('opens the provider list at the top from Models without repeating the settings read', async () => {
  await page.viewport(1024, 480);
  const base = snapshot.model_profile!.providers[0];
  const load = vi.spyOn(adapter, 'loadSettings').mockResolvedValue({ ...snapshot,
    conversation_preferences: { working_dir: '/project', composer_predictions: true, reasoning_by_model: {}, revision: 1 },
    model_profile: { ...snapshot.model_profile!, providers: [base, ...Array.from({ length: 18 }, (_, i) => ({ ...base, id: 'other-' + i }))] },
  });
  mount('ai');
  await expect.poll(() => document.querySelector('.flower-settings-current-model')?.checkVisibility()).toBe(true);
  expect(document.querySelector('.flower-settings-provider-card')?.checkVisibility()).toBeFalsy();
  const viewport = page.getByTestId('settings-section-ai').element();
  viewport.scrollTop = viewport.scrollHeight;
  expect(viewport.scrollTop).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Providers', exact: true }).click();
  const add = page.getByRole('button', { name: 'Add provider', exact: true });
  await expect.element(add).toBeVisible();
  expect(viewport.scrollTop).toBe(0);
  expect(add.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top);
  viewport.scrollTop = viewport.scrollHeight;
  await page.getByRole('searchbox').fill('API key');
  expect(document.querySelector('[data-settings-nav-item=ai]')).toBeNull();
  await page.getByRole('button', { name: /Providers/ }).click();
  await expect.poll(() => document.activeElement?.classList.contains('flower-settings-providers-section')).toBe(true);
  expect(add.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top);
  expect(session.target()?.section).toBe('flower_providers');
  expect(document.querySelector('.flower-settings-current-model')?.checkVisibility()).toBeFalsy();
  expect(load).toHaveBeenCalledOnce();
});

it('retains the rules draft and one snapshot through permission links, search and browser history', async () => {
  const load = vi.fn(async () => snapshot);
  const rules = { load: vi.fn(async () => ({ text: '', revision: '1' })), save: vi.fn() };
  vi.spyOn(env, 'createSettingsFlowerAdapter').mockResolvedValue({ ...adapter, loadSettings: load, globalRules: rules } as typeof adapter);
  window.history.replaceState({}, '', '/?settings=flower_permissions');
  mount('appearance');
  const current = page.getByRole('radio', { name: 'Approval required', exact: true });
  await expect.element(current).toBeChecked();
  expect(document.querySelector('.flower-settings-provider-card')).toBeNull();
  expect(rules.load).not.toHaveBeenCalled();
  await page.getByRole('searchbox').fill('Global rules');
  expect(document.querySelector('[data-settings-nav-item=flower_permissions]')).toBeNull();
  await page.getByRole('button', { name: 'Models', exact: true }).click();
  await page.getByRole('button', { name: /Global rules/ }).click();
  const editor = page.getByRole('textbox', { name: /AGENTS.md/ });
  await editor.fill('Keep this local draft');
  const field = editor.element();
  await page.getByRole('searchbox').fill('approval');
  expect(document.querySelector('[data-settings-nav-item=ai]')).toBeNull();
  await page.getByRole('button', { name: 'Permissions', exact: true }).click();
  await expect.element(current).toHaveFocus();
  expect(new URL(location.href).searchParams.get('settings')).toBe('flower_permissions');
  expect(field.checkVisibility()).toBe(false);
  await page.screenshot();
  history.back();
  await expect.element(editor).toHaveValue('Keep this local draft');
  expect(editor.element()).toBe(field);
  history.forward();
  await expect.element(current).toBeChecked();
  expect(load).toHaveBeenCalledOnce();
  expect(rules.load).toHaveBeenCalledOnce();
  expect(rules.save).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it('keeps personal changes, rule saves and model exports scoped to the presented editor', async () => {
  let preferences = { working_dir: '/project', composer_predictions: true, revision: 1, reasoning_by_model: {} };
  const update = vi.fn(async (patch: Partial<typeof preferences>) => {
    preferences = { ...preferences, ...patch, revision: preferences.revision + 1 };
    return preferences;
  });
  const rules = { load: async () => ({ text: '', revision: '1' }), save: vi.fn(async (doc: { text: string }) => ({ ...doc, revision: '2' })) };
  const modelFile = vi.fn(async () => ({ version: 1, providers: [], current_model_id: '' }));
  vi.spyOn(env, 'createSettingsFlowerAdapter').mockResolvedValue({ ...adapter,
    loadSettings: async () => ({ ...snapshot, conversation_preferences: preferences }),
    predictComposer: vi.fn(), saveConversationPreferences: update, globalRules: rules, modelFile,
  } as typeof adapter);
  const saveFile = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  mount('ai');
  await page.getByRole('button', { name: 'Use environment default', exact: true }).click();
  await page.getByRole('switch', { name: 'Suggest my next message after a reply' }).click();
  await expect.poll(() => update.mock.calls).toEqual([[{ working_dir: '' }], [{ composer_predictions: false }]]);
  await page.getByRole('button', { name: /Global rules/ }).click();
  const editor = page.getByRole('textbox', { name: /AGENTS.md/ });
  await editor.fill('Use project conventions');
  session.open({ section: 'flower_permissions' });
  await expect.element(page.getByRole('radio', { name: 'Approval required' })).toBeVisible();
  expect(rules.save).not.toHaveBeenCalled();
  session.open({ section: 'ai' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect(rules.save).toHaveBeenCalledOnce();
  expect(rules.save.mock.calls[0][0]).toEqual({ text: 'Use project conventions', revision: '1' });
  session.open({ section: 'flower_providers' });
  const download = page.getByRole('button', { name: 'Export JSON' });
  setAdmin(false);
  await expect.element(download).toBeDisabled();
  setAdmin(true);
  await download.click();
  await expect.poll(() => saveFile.mock.calls.length).toBe(1);
  expect(modelFile).toHaveBeenCalledExactlyOnceWith({ action: 'export', provider: undefined });
});

it('shares one Flower settings read and keeps the last provider switch confirmed through a failed refresh', async () => {
  let current: FlowerSettingsSnapshot = { ...snapshot, conversation_preferences: { working_dir: '/personal', reasoning_by_model: {}, revision: 3 } };
  let failRefresh!: (reason: Error) => void;
  const read = vi.fn(async () => current);
  const [revision, setRevision] = createSignal(0);
  const resource = createFlowerModelReadResource({ scope: () => String(revision()), loadConfiguration: read,
    loadDirectory: async () => ({ current_model_id: 'openai/gpt-5.2', sources: [], models: [] }) });
  vi.spyOn(env, 'settingsSeq').mockImplementation(revision);
  vi.spyOn(env, 'bumpSettingsSeq').mockImplementation(() => setRevision(value => value + 1));
  const load = vi.spyOn(adapter, 'loadSettings').mockImplementation(resource.loadSettings);
  const saveProvider = vi.spyOn(adapter, 'saveModelProfile').mockImplementation(async () => {
    current = { ...snapshot, model_profile: { ...snapshot.model_profile!, providers: [{ ...snapshot.model_profile!.providers[0], enabled: false }] } };
    return current;
  });
  mount('ai');
  await expect.poll(() => document.querySelector('[data-testid=conversation-defaults-settings] fieldset')).not.toBeNull();
  session.open({ section: 'flower_providers' });
  const toggle = page.getByRole('switch', { name: 'Disable OpenAI' });
  await expect.element(toggle).toBeEnabled();
  expect(load).toHaveBeenCalledTimes(1);
  const defaults = document.querySelector('[data-testid="conversation-defaults-settings"] fieldset');
  expect(defaults).not.toBeNull();
  read.mockImplementationOnce(() => new Promise((_, reject) => { failRefresh = reject; }));
  const switchNode = toggle.element();
  await toggle.click();
  await expect.poll(() => switchNode.getAttribute('aria-checked')).toBe('false');
  await expect.poll(() => typeof failRefresh).toBe('function');
  expect(document.activeElement).toBe(switchNode);
  expect(document.querySelector('[data-testid="conversation-defaults-settings"] fieldset')).toBe(defaults);
  expect(defaults?.textContent).toContain('/personal');
  failRefresh(new Error('private transport detail'));
  const notice = page.getByRole('alert');
  await expect.element(notice).toHaveTextContent('Could not refresh Flower settings. Showing the last confirmed settings.');
  expect(document.body.textContent).not.toContain('private transport detail');
  expect(document.body.textContent).not.toContain('Flower settings are still loading.');
  expect(switchNode.getAttribute('aria-checked')).toBe('false');
  await page.getByRole('button', { name: 'Retry loading' }).click();
  await expect.element(notice).not.toBeInTheDocument();
  expect(load).toHaveBeenCalledTimes(3);
  expect(saveProvider).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-testid="conversation-defaults-settings"] fieldset')).toBe(defaults);
});

it.each([1440, 390])('groups the localized Flower load error and read-only retry at %ipx', async width => {
  writeStoredLanguagePreference('zh-CN');
  await page.viewport(width, 900);
  const load = vi.spyOn(adapter, 'loadSettings').mockRejectedValueOnce(new Error('private transport detail'));
  mount('ai');
  const alert = page.getByRole('alert');
  await expect.element(alert).toHaveTextContent('无法加载 Flower 设置。');
  const retry = page.getByRole('button', { name: '重新加载' });
  const text = alert.element().getBoundingClientRect();
  const button = retry.element().getBoundingClientRect();
  if (width < 600) {
    expect(button.top).toBeGreaterThanOrEqual(text.bottom);
    expect(Math.abs(button.left - text.left)).toBeLessThan(2);
  } else {
    expect(button.left).toBeGreaterThanOrEqual(text.right);
    expect(button.top).toBeLessThan(text.bottom);
  }
  expect(document.body.textContent).not.toContain('Flower 设置仍在加载');
  await page.screenshot();
  await retry.click();
  await expect.element(alert).not.toBeInTheDocument();
  expect(load).toHaveBeenCalledTimes(2);
  expect(save).not.toHaveBeenCalled();
});

it('retires personal defaults when read authority changes during a Flower refresh', async () => {
  const [allowed, setAllowed] = createSignal(true);
  const [revision, setRevision] = createSignal(0);
  vi.spyOn(env, 'env').mockImplementation(() => ({ permissions: { can_read: allowed(), can_write: true, can_execute: true, can_admin: true } }));
  vi.spyOn(env, 'settingsSeq').mockImplementation(revision);
  let finish!: (settings: FlowerSettingsSnapshot) => void;
  const load = vi.spyOn(adapter, 'loadSettings');
  mount('ai');
  await expect.poll(() => document.querySelector('.flower-settings-current-model')?.checkVisibility()).toBe(true);
  load.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  setRevision(1);
  await expect.poll(() => typeof finish).toBe('function');
  setAllowed(false);
  expect(document.querySelector('[data-testid="conversation-defaults-settings"]')).toBeNull();
  finish({ ...snapshot, conversation_preferences: { working_dir: '/old-authority', reasoning_by_model: {}, revision: 7 } });
  setAllowed(true);
  await expect.poll(() => document.querySelector('.flower-settings-current-model')?.checkVisibility()).toBe(true);
  expect(document.body.textContent).not.toContain('/old-authority');
});

it('retries a failed generic settings read within the current domain category', async () => {
  mount('appearance');
  setSettingsError(new Error('Settings connection interrupted'));
  await expect.element(page.getByRole('alert')).toHaveTextContent('Settings connection interrupted');
  expect(document.querySelector('[data-floe-dialog-header] button[aria-label="Refresh"]')).toBeNull();
  const retry = page.getByRole('alert').getByRole('button', { name: 'Retry', exact: true });
  await expect.element(retry).toBeEnabled();
  refresh.mockImplementationOnce(async () => { setLoading(true); });
  await retry.click();
  expect(refresh).toHaveBeenCalledOnce();
  await expect.element(retry).toBeDisabled();
  setLoading(false); setSettingsError(null);
  await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  expect(session.target()?.section).toBe('appearance');
});
it('dismisses from the backdrop without saving or losing a retained draft and restores focus', async () => {
  const opener = document.createElement('button'); opener.textContent = 'Open settings';
  const backgroundAction = vi.fn(); opener.addEventListener('click', backgroundAction);
  opener.style.cssText = 'position: fixed; inset: 0;';
  document.body.append(opener); opener.focus();
  mount('terminal');
  await expect.poll(() => document.querySelector('[data-terminal-history-settings] input')).not.toBeNull();
  const field = document.querySelector<HTMLInputElement>('[data-terminal-history-settings] input')!;
  await userEvent.fill(field, '2345');
  expect(session.target()?.section).toBe('terminal');
  await userEvent.click(document.querySelector<HTMLElement>('.floe-floating-backdrop')!, { position: { x: 5, y: 100 } });
  await expect.poll(() => document.querySelectorAll('[role=dialog]').length).toBe(0);
  await expect.poll(() => document.activeElement).toBe(opener);
  expect(session.target()).toBeNull();
  expect(new URL(location.href).searchParams.has('settings')).toBe(false);
  expect(terminals.configure).not.toHaveBeenCalled();
  expect(backgroundAction).not.toHaveBeenCalled();
  session.open({ section: 'terminal' });
  await expect.poll(() => field.checkVisibility()).toBe(true);
  expect(document.querySelector('[data-terminal-history-settings] input')).toBe(field);
  expect(field.value).toBe('2345');
});
it('dismisses only the top nested dialog when its backdrop is clicked', async () => {
  mount('runtime');
  await page.getByRole('button', { name: 'Add Root', exact: true }).click();
  await expect.poll(() => document.querySelectorAll('[role=dialog]').length).toBe(2);
  const backdrops = [...document.querySelectorAll<HTMLElement>('.floe-floating-backdrop')];
  await userEvent.click(backdrops.at(-1)!, { position: { x: 5, y: 100 } });
  await expect.poll(() => document.querySelectorAll('[role=dialog]').length).toBe(1);
  expect(session.target()?.section).toBe('runtime');
});
it.each([1440, 390])('places category navigation and close in one dialog header at %ipx', async width => {
  await page.viewport(width, 1000);
  const opener = document.createElement('button'); opener.textContent = 'Open settings';
  document.body.append(opener); opener.focus();
  mount('appearance');
  await expect.element(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
  const dialog = document.querySelector<HTMLElement>('.redeven-unified-settings-dialog')!;
  const header = dialog.querySelector<HTMLElement>('[data-floe-dialog-header]')!;
  expect(dialog.querySelectorAll('[data-floe-dialog-header]')).toHaveLength(1);
  expect(header.querySelector('.redeven-settings-header')).not.toBeNull();
  expect(dialog.querySelector('[data-floe-dialog-body] .redeven-settings-header')).toBeNull();
  const refreshButton = header.querySelector<HTMLButtonElement>('button[aria-label="Refresh"]')!;
  const closeButton = header.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
  expect(refreshButton).toBeNull(); expect(closeButton).not.toBeNull();
  expect(dialog.querySelectorAll(`#${CSS.escape(dialog.getAttribute('aria-labelledby')!)}`)).toHaveLength(1);
  expect(header.getBoundingClientRect().height).toBeLessThan(70);
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  expect(closeButton.getBoundingClientRect().bottom).toBeLessThanOrEqual(header.getBoundingClientRect().bottom);
  if (width < 768) {
    await choose('Settings', 'Terminal');
    await expect.poll(() => session.target()?.section).toBe('terminal');
    await expect.element(page.getByRole('combobox', { name: 'Settings', exact: true })).toHaveTextContent('Terminal');
  } else {
    expect(header.querySelector('.redeven-settings-breadcrumb')!.textContent).toContain('Appearance & Language');
  }
  expect(refresh).not.toHaveBeenCalled();
  await userEvent.click(closeButton);
  await expect.poll(() => document.querySelectorAll('[role="dialog"]').length).toBe(0);
  await expect.poll(() => document.activeElement).toBe(opener);
  session.open({ section: 'appearance' });
  await expect.poll(() => header.isConnected).toBe(true);
  expect(document.querySelector('[data-floe-dialog-header]')).toBe(header);
});
it.each([1440, 320])('fits a localized category and actions within the single header at %ipx', async width => {
  await page.viewport(width, 1000); writeStoredLanguagePreference('de-DE');
  mount('appearance');
  await expect.element(page.getByRole('dialog', { name: 'Einstellungen', exact: true })).toBeVisible();
  const header = document.querySelector<HTMLElement>('[data-floe-dialog-header]')!;
  const refreshButton = header.querySelector<HTMLElement>('button[aria-label="Aktualisieren"]')!;
  const closeButton = header.querySelector<HTMLElement>('button[aria-label="Schließen"]')!;
  expect(refreshButton).toBeNull(); expect(closeButton.checkVisibility()).toBe(true);
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  expect(header.getBoundingClientRect().height).toBeLessThan(70);
  expect(closeButton.getBoundingClientRect().right).toBeLessThanOrEqual(header.getBoundingClientRect().right);
  if (width < 768) {
    const navigation = page.getByRole('combobox', { name: 'Einstellungen', exact: true });
    await expect.element(navigation).toHaveTextContent('Darstellung & Sprache');
    await navigation.click();
    await expect.element(page.getByRole('option', { name: 'Host-Apps und Desktop', exact: true })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(session.target()?.section).toBe('appearance');
  } else {
    expect(header.querySelector('.redeven-settings-breadcrumb')!.textContent).toContain('Darstellung & Sprache');
  }
});
it('uses one close action without unrelated refresh or root back navigation', async () => {
  fromFlower = true; mount('appearance');
  await expect.element(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
  const header = document.querySelector<HTMLElement>('[data-floe-dialog-header]')!;
  expect(header.querySelector('[aria-label="Back to Flower"]')).toBeNull();
  expect(header.querySelector('[aria-label="Refresh"]')).toBeNull();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(() => document.querySelectorAll('[role="dialog"]').length).toBe(0);
  expect(returnToFlower).not.toHaveBeenCalled();
});
it('presents language, canvas and markdown as compact Floe setting rows', async () => {
  mount('appearance');
  await expect.element(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
  const panel = document.querySelector('[data-testid="settings-section-appearance"]')!;
  expect(panel.querySelector('[data-envapp-language-menu="inline"]')).toBeNull();
  expect(panel.querySelectorAll('.floe-setting-row').length).toBeGreaterThanOrEqual(3);
  expect(panel.querySelector('h1')).toBeNull();
});
it('hands the unsaved studio document to Flower from appearance settings', async () => {
  await page.viewport(1280, 900);
  writeStoredLanguagePreference('zh-CN');
  mount('appearance');
  const settings = page.getByRole('dialog', { name: '设置', exact: true });
  const create = settings.getByRole('button', { name: '新建主题', exact: true });
  await expect.element(create).toBeVisible();
  await settings.screenshot();
  await create.click();
  const studio = page.getByRole('dialog', { name: '新建主题', exact: true });
  await studio.getByRole('textbox', {name: '主题名称'}).fill('Harbor');
  await studio.getByRole('button', {name: '用 Flower 设计'}).click();
  const designer = page.getByRole('dialog', {name: '用 Flower 设计', exact: true});
  await expect.element(designer).toBeVisible();
  await expect.element(designer.getByRole('textbox')).toHaveValue('请设计一个新主题，并将它直接导入当前 Redeven。');
  expect(designer.element().textContent).not.toContain('工作目录');
  await expect.element(designer.getByRole('button', {name: 'Harbor.floe-theme.json', exact: true})).toBeVisible();
  await designer.getByRole('button', {name: '主题格式与交付指南', exact: true}).click();
  const reference = page.getByRole('dialog', {name: '主题格式与交付指南', exact: true});
  await expect.element(reference.getByRole('heading', {name: 'Document fields'})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(designer.getByRole('textbox')).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(studio.getByRole('textbox', {name: '主题名称'})).toHaveValue('Harbor');
  const launch = studio.getByRole('button', {name: '用 Flower 设计'});
  expect(launch.element().querySelector('svg.redeven-flower-icon')).toBeTruthy();
  await launch.click();
  await designer.getByRole('textbox').fill('Design a harbor palette');
  env.sendFlowerTurn.mockRejectedValueOnce(new Error('Disconnected'));
  await designer.getByTestId('flower-turn-launcher-inline-send').click();
  await expect.element(designer.getByText(/Disconnected/)).toBeVisible();
  await expect.element(designer.getByRole('textbox')).toHaveValue('Design a harbor palette');
  expect(env.openFlowerConversation).not.toHaveBeenCalled();
  await designer.getByTestId('flower-turn-launcher-inline-send').click();
  await expect.poll(() => env.openFlowerConversation.mock.calls).toEqual([['theme-thread']]);
  await expect.poll(() => document.querySelectorAll('[role=dialog]').length).toBe(0);
  const {intent, prompt} = env.sendFlowerTurn.mock.lastCall![0];
  expect(prompt).toBe('Design a harbor palette');
  const snapshot = intent.context_items.find(item => item.kind === 'text_snapshot');
  expect(snapshot!.content).toContain('theme export --file');
  expect(snapshot!.content).toContain(`--request ${intent.id}`);
  expect(snapshot!.content).toContain('https://json-schema.org/draft/2020-12/schema');
  expect(intent.context_action).toMatchObject({context: [snapshot]});
  expect(JSON.parse(await intent.pending_attachments![0].text())).toMatchObject({version: 2, name: 'Harbor'});
  expect(intent.suggested_working_dir).toBeUndefined();
});
it.for([390, 1280])('designs, exchanges and installs a terminal-only palette at %i px', async (width, { onTestFinished }) => {
  const profile = await personalUIFixture(`terminal-palette-${width}`);
  onTestFinished(profile.dispose);
  await page.viewport(width,900); writeStoredLanguagePreference('zh-CN'); mount('terminal');
  const gallery = () => document.querySelector<HTMLDetailsElement>('[data-terminal-preview="theme"]')!;
  await expect.poll(gallery).toBeTruthy(); await userEvent.click(gallery().querySelector('summary')!);
  const settings = page.getByRole('dialog',{name:'设置',exact:true});
  await settings.getByRole('button',{name:'新建主题',exact:true}).click();
  const editor = page.getByRole('dialog',{name:'新建主题',exact:true});
  const name = editor.getByRole('textbox',{name:'主题名称'});
  await name.fill('Tide'); const hex = editor.getByRole('textbox',{name:'HEX'});
  await hex.fill('#cc'); await expect.element(editor.getByRole('button',{name:'保存主题'})).toBeDisabled();
  await hex.fill('#98bacd');
  expect(getComputedStyle(editor.element().querySelector('.terminal-palette-screen')!).color).toBe('rgb(152, 186, 205)');
  expect(editor.element().querySelectorAll('.terminal-palette-swatches button')).toHaveLength(22);
  expect(editor.element().scrollWidth).toBeLessThanOrEqual(editor.element().clientWidth + 1);
  const rect = (selector:string) => editor.element().querySelector(selector)!.getBoundingClientRect();
  const preview = rect('.terminal-palette-preview'), fields = rect('.terminal-palette-fields');
  expect(width < 600 ? preview.bottom <= fields.top + 1 : preview.right <= fields.left + 1).toBe(true);
  await editor.screenshot();
  await editor.getByRole('button',{name:'用 Flower 设计'}).click();
  const designer = page.getByRole('dialog',{name:'用 Flower 设计',exact:true});
  await expect.element(designer.getByRole('textbox')).toHaveValue('请设计一个新的终端主题，并将它直接导入当前 Redeven。');
  expect(designer.element().textContent).not.toContain('工作目录');
  await userEvent.keyboard('{Escape}'); await expect.element(name).toHaveValue('Tide');
  await editor.getByRole('button',{name:'保存主题'}).click(); const prefs = useTerminalPreferences();
  await expect.poll(() => prefs.customTheme(prefs.userTheme())?.name).toBe('Tide');
  await settings.getByRole('button',{name:'用 Flower 设计'}).click();
  await designer.getByTestId('flower-turn-launcher-inline-send').click();
  await expect.poll(() => env.openFlowerConversation.mock.calls).toEqual([['theme-thread']]);
  await expect.poll(() => document.querySelectorAll('[role=dialog]').length).toBe(0);
  const intent = env.sendFlowerTurn.mock.lastCall![0].intent;
  const guide = intent.context_items.find(item => item.kind === 'text_snapshot')!;
  expect(guide.content).toContain('theme terminal export --file'); expect(guide.content).toContain(`--request ${intent.id}`); expect(guide.content).toContain('brightMagenta');
  expect(intent.context_action).toMatchObject({context:[guide]});
  const draft = JSON.parse(await intent.pending_attachments![0].text()); expect(draft).toMatchObject({kind:'terminal',name:'Tide',colors:{foreground:'#98bacd'}});
  session.open({section:'terminal'});
  await expect.element(settings).toBeVisible();
  if (!gallery().open) await userEvent.click(gallery().querySelector('summary')!);
  await expect.poll(() => prefs.customTheme(prefs.userTheme())).toEqual(draft);
  let exported: Blob | undefined;
  vi.spyOn(URL,'createObjectURL').mockImplementation(blob => { exported=blob as Blob; return 'blob:acceptance'; });
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(() => {});
  await settings.getByRole('button',{name:'导出主题'}).click(); expect(JSON.parse(await exported!.text())).toEqual(draft);
  const prior = prefs.userTheme(); const transfer = new DataTransfer(); transfer.items.add(new File([await exported!.text()],'Tide.terminal-theme.json'));
  const upload = gallery().querySelector<HTMLInputElement>('input[type=file]')!; upload.files=transfer.files; upload.dispatchEvent(new Event('change',{bubbles:true}));
  await expect.element(name).toHaveValue('Tide'); expect(prefs.userTheme()).toBe(prior);
  await editor.getByRole('button',{name:'保存主题'}).click(); await expect.poll(prefs.userTheme).not.toBe(prior);
  expect(prefs.customTheme(prefs.userTheme())).toEqual(draft);
});
it('retains actual terminal history drafts across categories, invalid resources and browser history', async () => {
  mount('terminal');
  await expect.poll(() => document.querySelectorAll('[data-terminal-history-settings] input').length).toBe(2);
  const field = document.querySelector<HTMLInputElement>('[data-terminal-history-settings] input')!;
  await userEvent.fill(field, '2345');
  session.open({ section: 'appearance' }); session.open({ section: 'terminal' });
  await expect.poll(() => field.checkVisibility()).toBe(true);
  expect(document.querySelector('[data-terminal-history-settings] input')).toBe(field); expect(field.value).toBe('2345');
  session.open({ section: 'connection', resource: 'other-environment' });
  await expect.element(page.getByRole('alert')).toBeVisible(); expect(document.body.innerText).not.toContain('Generic current connection');
  window.history.back();
  await expect.poll(() => session.target()?.section).toBe('terminal');
  expect(document.querySelector('[data-terminal-history-settings] input')).toBe(field); expect(field.value).toBe('2345');
  window.history.forward(); await expect.poll(() => session.target()?.resource).toBe('other-environment');
  session.open({ section: 'terminal' }); expect(field.value).toBe('2345');
});
it('hides retained runtime root editors when the host closes and restores their drafts', async () => {
  mount('runtime');
  await page.getByRole('button', { name: 'Add Root', exact: true }).click();
  await page.getByPlaceholder('/path/to/folder').fill('/unsaved/root');
  session.close();
  await expect.poll(() => document.querySelectorAll('[role="dialog"]').length).toBe(0);
  session.open({ section: 'runtime' });
  await expect.element(page.getByPlaceholder('/path/to/folder')).toHaveValue('/unsaved/root');
  await expect.element(page.getByPlaceholder('/path/to/folder')).toBeVisible();
  await expect.poll(() => document.querySelectorAll('[role="dialog"]').length).toBe(2);
  expect([...document.querySelectorAll('[data-floe-dialog-mode]')].map(node => node.getAttribute('data-floe-dialog-mode'))).toEqual(['global', 'global']);
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => document.querySelectorAll('[role="dialog"]').length).toBe(1);
  expect(session.target()?.section).toBe('runtime');
});
it('opens the requested project extension tab when settings are already mounted', async () => {
  mount('extensions');
  const current = () => document.querySelector('[data-testid="flower-extensions"] [role="tabpanel"]:not([hidden])')?.id;
  await expect.poll(current).toMatch(/-plugins-panel$/);
  for (const resource of ['mcp', 'plugins', 'skills']) {
    session.open({section:'extensions',resource});
    await expect.poll(current).toMatch(new RegExp(`-${resource}-panel$`));
  }
});
it('opens and focuses the matching extension tab from settings search', async () => {
  await page.viewport(1280, 850);
  mount('appearance');
  for (const name of ['Skills', 'MCP', 'Plugins']) {
    await page.getByRole('searchbox', { name: 'Search settings', exact: true }).fill(name);
    await page.getByRole('button', { name: /Extensions/ }).click();
    const tab = page.getByRole('tab', { name, exact: true });
    await expect.element(tab).toHaveAttribute('aria-selected', 'true');
    await expect.element(tab).toHaveFocus();
  }
});
it('hides extension portals on invalid targets and restores the original draft', async () => {
  mount('extensions');
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Add server', exact: true }).click();
  await page.getByRole('textbox', { name: 'Endpoint URL', exact: true }).fill('https://draft.example.com/mcp');
  session.open({ section: 'extensions', resource: 'unsupported' });
  await expect.poll(() => document.querySelectorAll('[role="dialog"]').length).toBe(1);
  await expect.element(page.getByRole('alert')).toBeVisible();
  session.open({ section: 'extensions' });
  await expect.element(page.getByRole('textbox', { name: 'Endpoint URL', exact: true })).toHaveValue('https://draft.example.com/mcp');
});
it('confirms a permission save exactly once while parent settings refreshes', async () => {
  mount('flower_permissions');
  await expect.poll(() => document.querySelectorAll('[role="radio"]').length).toBeGreaterThan(0);
  const readonly = document.querySelector<HTMLButtonElement>('[role="radio"]')!;
  await userEvent.click(readonly);
  await expect.poll(() => save.mock.calls.length).toBe(1);
  await expect.poll(() => changes.mock.calls.length).toBe(1);
  expect(loading()).toBe(true);
  expect(document.querySelector('[role="alert"]')).toBeNull();
});
it.each(['ai', 'flower_providers'])('restores a %s provider link, gates its nested portal and retains unsaved credentials', async section => {
  window.history.replaceState({}, '', '/?settings=' + section + '&settings_resource=' + encodeURIComponent(JSON.stringify({ providerID: 'openai', modelName: '' })));
  mount('ai');
  await expect.poll(() => document.querySelectorAll('[role="dialog"]').length).toBe(2);
  expect(session.target()?.section).toBe('flower_providers');
  const input = document.querySelector<HTMLInputElement>('.flower-provider-dialog input[type="password"]')!;
  expect(input).not.toBeNull(); await userEvent.fill(input, 'unsaved-secret');
  session.open({ section: 'flower_permissions' });
  await expect.poll(() => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter(node => node.checkVisibility() && !node.inert).length).toBe(1);
  await expect.element(page.getByRole('radio', { name: 'Approval required' })).toBeVisible();
  session.open({ section: 'appearance' });
  session.open({ section: 'ai' });
  await expect.poll(() => document.querySelector('.flower-settings-current-model')?.checkVisibility()).toBe(true);
  expect(document.querySelector('.flower-provider-dialog')?.checkVisibility()).toBeFalsy();
  session.open({ section: 'flower_providers' });
  await expect.poll(() => document.querySelector<HTMLInputElement>('.flower-provider-dialog input[type="password"]')?.value).toBe('unsaved-secret');
  session.close(); await expect.poll(() => document.querySelectorAll('[role="dialog"]').length).toBe(0);
});

it('revokes retained terminal history mutation authority without losing its draft', async () => {
  mount('terminal');
  await expect.poll(() => document.querySelectorAll('[data-terminal-history-settings] input').length).toBe(2);
  const field = document.querySelector<HTMLInputElement>('[data-terminal-history-settings] input')!;
  await userEvent.fill(field, '2345');
  const saveDefaults = page.getByRole('button', { name: 'Save for new sessions', exact: true });
  await expect.element(saveDefaults).toBeEnabled();
  setAdmin(false); await expect.element(saveDefaults).toBeDisabled();
  expect(field.value).toBe('2345');
  setAdmin(true); await expect.element(saveDefaults).toBeEnabled();
  expect(field.value).toBe('2345');
});

async function choose(label: string, option: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
function visibleTerminalBody() {
  return [...document.querySelectorAll<HTMLElement>('.terminal-settings-body')].find(body => body.checkVisibility())!;
}
it('discovers terminal targets in the actual dialog without attaching, taking control or changing a widget', async () => {
  mount('terminal');
  await expect.element(page.getByRole('combobox', { name: 'Settings target', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Settings target', exact: true }).click();
  for (const name of ['Default preferences', 'Workspace terminal', 'Unattached terminal', 'Container shell', 'Workbench terminal 1']) {
    await expect.element(page.getByRole('option', { name, exact: true })).toBeVisible();
  }
  await page.getByRole('option', { name: 'Unattached terminal', exact: true }).click();
  expect(session.target()?.resource).toBe(terminalSettingsResource({ kind: 'session', id: 'unattached' }));
  await expect.element(page.getByText('Attach this session in Terminal before changing its history limits. Viewing settings never takes terminal control.', { exact: true })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Apply to current session', exact: true })).toBeDisabled();
  await choose('Settings target', 'Workbench terminal 1');
  await expect.element(page.getByRole('combobox', { name: 'Session history', exact: true })).toBeVisible();
  expect(visibleTerminalBody().querySelector<HTMLElement>('.terminal-settings-preview')!.style.fontSize).toBe('14px');
  await choose('Session history', 'Workspace terminal');
  expect(session.target()?.resource).toBe(terminalSettingsResource({ kind: 'widget', id: 'widget-a', sessionId: 'session-a' }));
  await expect.element(page.getByRole('button', { name: 'Apply to current session', exact: true })).toBeEnabled();
  expect(terminals.attach).not.toHaveBeenCalled(); expect(terminals.takeover).not.toHaveBeenCalled(); expect(terminals.configure).not.toHaveBeenCalled(); expect(terminals.putWidget).not.toHaveBeenCalled();
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
});

it('keeps separate native radio groups for retained terminal targets and updates their shared preference', async ({ onTestFinished }) => {
  const profile = await personalUIFixture('retained-terminal-targets');
  onTestFinished(profile.dispose);
  mount('terminal');
  await expect.poll(() => visibleTerminalBody()?.querySelectorAll('input[type="radio"]').length ?? 0).toBeGreaterThan(1);
  const defaultsBody = visibleTerminalBody();
  const defaultsInput = defaultsBody.querySelector<HTMLInputElement>('input[type="radio"]')!;
  await choose('Settings target', 'Workbench terminal 1');
  const widgetBody = visibleTerminalBody();
  expect(widgetBody).not.toBe(defaultsBody);
  const widgetInput = widgetBody.querySelector<HTMLInputElement>('input[type="radio"]')!;
  expect(widgetInput.name).not.toBe(defaultsInput.name);
  await userEvent.click(widgetBody.querySelector('details[data-terminal-preview="theme"] summary')!);
  const theme = widgetBody.querySelector<HTMLInputElement>('input[type="radio"][value="monokai"]')!;
  await userEvent.click(theme.closest('label')!);
  await expect.poll(useTerminalPreferences().userTheme).toBe('monokai');
  expect(widgetBody.querySelectorAll('input[type="radio"]:checked')).toHaveLength(1);
  expect(defaultsBody.querySelectorAll('input[type="radio"]:checked')).toHaveLength(1);
  expect(defaultsBody.querySelector<HTMLInputElement>('input[type="radio"]:checked')!.value).toBe('monokai');
  await choose('Settings target', 'Default preferences');
  expect(visibleTerminalBody()).toBe(defaultsBody);
  expect(terminals.attach).not.toHaveBeenCalled(); expect(terminals.takeover).not.toHaveBeenCalled();
});

it('allows re-enabling from a disabled browser deep link without probing or opening Flower basic settings', async () => {
  const disabled = { ...snapshot, defaults: { ...snapshot.defaults, computer_use_enabled: false } };
  vi.spyOn(adapter, 'loadSettings').mockResolvedValue(disabled);
  window.history.replaceState({}, '', '?settings=browser');
  mount('appearance');
  const toggle = page.getByRole('switch', { name: 'Enable computer use' });
  await expect.element(toggle).not.toBeChecked();
  expect(adapter.computerManagement.loadEnvironment).not.toHaveBeenCalled();
  expect(document.querySelector('[data-flower-computer-panel], [data-testid=browser-display-settings]')).toBeNull();
  setAdmin(false); await expect.element(toggle).toBeDisabled();
  setAdmin(true); await expect.element(toggle).toBeEnabled();
  const input = toggle.element() as HTMLInputElement;
  adapter.saveComputerUseEnabled.mockRejectedValueOnce(new Error('Unable to save computer preference'));
  input.focus(); await userEvent.keyboard(' ');
  await expect.element(page.getByRole('alert')).toHaveTextContent('Unable to save computer preference');
  await expect.element(toggle).not.toBeChecked();
  expect(adapter.computerManagement.loadEnvironment).not.toHaveBeenCalled();
  input.focus(); await userEvent.keyboard(' ');
  await expect.element(toggle).toBeChecked();
  await expect.element(page.getByRole('combobox', { name: 'Frame rate' })).toBeVisible();
  expect(adapter.computerManagement.loadEnvironment).toHaveBeenCalledOnce();
  input.focus(); await userEvent.keyboard(' ');
  await expect.element(toggle).not.toBeChecked();
  expect(document.querySelector('[data-flower-computer-panel], [data-testid=browser-display-settings]')).toBeNull();
  expect(session.target()).toEqual({ section: 'browser' });
  expect(changes).toHaveBeenCalledTimes(2);
});

it.each([1440, 390])('keeps AI browser navigation, deep links and shared cadence reachable at %ipx', async width => {
  await page.viewport(width, 1000);
  envComputerViewerFrameRate.write(5);
  writeWorkbenchTheme('workbench:local_preferences:one', 'mica');
  window.history.replaceState({}, '', '?settings=browser');
  mount('appearance');
  await expect.element(page.getByRole('combobox', { name: 'Frame rate', exact: true })).toBeVisible();
  await expect.element(page.getByRole('switch', { name: 'Enable computer use' })).toBeChecked();
  const browserNavigation = document.querySelector<HTMLElement>('[data-settings-nav-item=browser]')!;
  const aiGroup = browserNavigation.closest('.floe-settings-navigation__group')!;
  expect(aiGroup.querySelector('.floe-settings-navigation__label')?.textContent).toBe('Flower');
  expect([...aiGroup.querySelectorAll('[data-settings-nav-item]')].map(item => item.getAttribute('data-settings-nav-item'))).toEqual(['ai', 'flower_providers', 'flower_permissions', 'browser', 'extensions']);
  expect(document.querySelector('[data-settings-nav-item=apps]')?.closest('.floe-settings-navigation__group')?.querySelector('.floe-settings-navigation__label')?.textContent).toBe('Apps & services');
  expect(browserNavigation.textContent).toBe('Browser and desktop');
  expect(document.querySelector('[data-floe-dialog-header]')?.textContent).toContain('Browser and desktop');
  expect(document.querySelector('[data-settings-nav-item=applications]')?.closest('.floe-settings-navigation__group')?.querySelector('.floe-settings-navigation__label')?.textContent).toBe('Apps & services');
  await choose('Frame rate', '15 FPS');
  expect(envComputerViewerFrameRate.read()).toBe(15);
  expect(document.querySelector('.flower-computer-stage')).toBeNull();
  session.open({ section: 'appearance' });
  await expect.element(page.getByRole('combobox', { name: 'Workbench canvas theme', exact: true })).toBeVisible();
  await choose('Workbench canvas theme', 'Aurora');
  expect(readWorkbenchLocalPreferences('workbench:local_preferences:one').theme).toBe('aurora');
  writeWorkbenchTheme('workbench:local_preferences:one', 'midnight');
  await expect.element(page.getByRole('combobox', { name: 'Workbench canvas theme', exact: true })).toHaveTextContent('Midnight');
  envComputerViewerFrameRate.write(30);
  if (width < 768) {
    await page.getByRole('combobox', { name: 'Settings', exact: true }).click();
    const options = [...document.querySelectorAll<HTMLElement>('[role=option]')].map(option => option.textContent?.trim());
    const flower = options.indexOf('Models');
    expect(options.slice(flower, flower + 5)).toEqual(['Models', 'Providers', 'Permissions', 'Browser and desktop', 'Extensions']);
    await page.getByRole('option', { name: 'Browser and desktop', exact: true }).click();
  } else {
    await page.getByRole('searchbox', { name: 'Search settings', exact: true }).fill('computer use');
    await page.getByRole('button', { name: 'Browser and desktop', exact: true }).click();
  }
  await expect.poll(() => session.target()).toEqual({ section: 'browser' });
  expect(new URL(location.href).searchParams.get('settings')).toBe('browser');
  await expect.element(page.getByRole('combobox', { name: 'Frame rate', exact: true })).toHaveTextContent('30 FPS');
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.getBoundingClientRect().width).toBeLessThanOrEqual(width);
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  expect(terminals.attach).not.toHaveBeenCalled(); expect(terminals.takeover).not.toHaveBeenCalled();
});

it('keeps storage overview separate and opens exact owner destinations', async () => {
  mount('storage');
  const panel = page.getByTestId('settings-section-storage');
  await expect.element(panel.getByRole('button', { name: 'View Apps storage' })).toBeVisible();
  expect(document.querySelector('.ai-readiness-settings')).toBeNull();
  await panel.getByRole('button', { name: 'View Apps storage' }).click();
  expect(storageNavigation.plugins).not.toHaveBeenCalled();
  await panel.getByRole('button', { name: 'Open App Center', exact: true }).click();
  expect(storageNavigation.plugins).toHaveBeenCalledOnce();
  expect(document.querySelector('button[aria-label="Manage Recovery snapshots"]')).toBeNull();
  await panel.getByRole('button', { name: 'View Flower storage' }).click();
  await panel.getByRole('button', { name: 'Open Flower', exact: true }).click();
  expect(session.target()).toBeNull();
  expect(storageNavigation.surface).toHaveBeenCalledWith('ai');
});

async function returnToCategory(width: number) {
  const header = document.querySelector<HTMLElement>('[data-floe-dialog-header]')!;
  expect(header.querySelector('[data-settings-parent]')).toBeNull();
  if (width >= 768) await userEvent.click(header.querySelector<HTMLButtonElement>('[data-settings-category-parent]')!);
  else {
    const category = header.querySelector<HTMLElement>('.redeven-settings-mobile-nav [role=combobox]')!;
    const name = category.textContent!.trim();
    await userEvent.click(category);
    await page.getByRole('option', { name, exact: true }).click();
  }
}

it.each([1440, 390, 320])('returns through terminal path selectors without saving or closing at %ipx', async width => {
  mount('terminal'); await page.viewport(width, 900);
  session.open({ section: 'terminal', resource: terminalSettingsResource({ kind: 'widget', id: 'widget-a', sessionId: 'session-a' }) });
  const header = document.querySelector<HTMLElement>('[data-floe-dialog-header]')!;
  await expect.poll(() => header.querySelector('[data-settings-resource-path]')?.textContent, { timeout: 5000 }).toContain('Workspace terminal');
  const path = header.querySelector<HTMLElement>('[data-settings-resource-path]')!;
  expect(path.textContent).toContain('Workbench terminal 1');
  expect(path.textContent).toContain('Workspace terminal');
  const pickers = [...path.querySelectorAll<HTMLElement>('[role=combobox]')].map(picker => picker.getBoundingClientRect());
  expect(pickers).toHaveLength(2);
  const minimum = width >= 768 ? 220 : width === 320 ? 150 : 110;
  for (const picker of pickers) expect(picker.width).toBeGreaterThan(minimum);
  if (width === 390) {
    expect(pickers[0].top).toBe(pickers[1].top);
    expect(header.getBoundingClientRect().height).toBeLessThan(120);
  }
  if (width === 320) expect(pickers[1].top).toBeGreaterThan(pickers[0].top);
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  expect(header.querySelector('[data-settings-parent]')).toBeNull();
  await page.screenshot();
  await userEvent.click(path.querySelectorAll<HTMLElement>('[role=combobox]')[1]);
  await userEvent.click(document.querySelector<HTMLElement>('[role=option]')!);
  await expect.poll(() => session.target()).toEqual({ section: 'terminal', resource: terminalSettingsResource({ kind: 'widget', id: 'widget-a' }) });
  await returnToCategory(width);
  await expect.poll(() => session.target()).toEqual({ section: 'terminal' });
  expect(session.present()).toBe(true);
  expect(document.querySelector('[data-settings-parent]')).toBeNull();
  expect(terminals.configure).not.toHaveBeenCalled();
  expect(terminals.attach).not.toHaveBeenCalled();
});

it.each([1440, 320])('projects browser subpages into the header and retires hidden navigation at %ipx', async width => {
  mount('browser'); await page.viewport(width, 900);
  const panel = () => document.querySelector<HTMLElement>('[data-testid=settings-section-browser]')!;
  await expect.poll(() => panel().querySelector('.flower-computer-capability-action')).not.toBeNull();
  await userEvent.click(panel().querySelector<HTMLElement>('.flower-computer-capability-action')!);
  const header = document.querySelector<HTMLElement>('[data-floe-dialog-header]')!;
  await expect.poll(() => header.querySelector('[data-settings-resource-path]')?.textContent).toContain('Built-in browser');
  expect(panel().querySelector('[data-computer-subpage-navigation]')).toBeNull();
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  await page.screenshot();
  session.open({ section: 'appearance' });
  await expect.poll(() => header.querySelector('[data-settings-resource-path]')).toBeNull();
  session.open({ section: 'browser' });
  await expect.poll(() => header.querySelector('[data-settings-resource-path]')?.textContent).toContain('Built-in browser');
  session.open({ section: 'browser', resource: 'unavailable-owner' });
  await expect.poll(() => header.querySelector('[data-settings-resource-path]')).toBeNull();
  session.open({ section: 'browser' });
  await expect.poll(() => header.querySelector('[data-settings-resource-path]')?.textContent).toContain('Built-in browser');
  await returnToCategory(width);
  await expect.poll(() => panel().querySelector('[data-flower-computer-panel]')?.getAttribute('data-flower-computer-panel')).toBe('overview');
  expect(header.querySelector('[data-settings-resource-path]')).toBeNull();
  expect(header.querySelector('[data-settings-parent]')).toBeNull();
});

it.each([1440, 320])('shows each browser setup ancestor and returns one level at %ipx', async width => {
  mount('browser'); await page.viewport(width, 900);
  const panel = () => document.querySelector<HTMLElement>('[data-testid=settings-section-browser]')!;
  await expect.poll(() => panel().querySelectorAll<HTMLButtonElement>('.flower-computer-capability-action')[1]?.disabled).toBe(false);
  await userEvent.click(panel().querySelectorAll<HTMLButtonElement>('.flower-computer-capability-action')[1]);
  const setup = () => [...panel().querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === computerUseEnUS.setupChrome);
  await expect.poll(setup).toBeDefined();
  await userEvent.click(setup()!);
  const header = document.querySelector<HTMLElement>('[data-floe-dialog-header]')!;
  const path = () => header.querySelector<HTMLElement>('[data-settings-resource-path]')!;
  await expect.poll(() => path()?.textContent).toContain(computerUseEnUS.connectionTitle);
  expect(path().textContent).toContain(computerUseEnUS.chromeTitle);
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  await page.screenshot();
  await userEvent.click(path().querySelector<HTMLButtonElement>('button')!);
  await expect.poll(() => panel().querySelector('[data-flower-computer-panel]')?.getAttribute('data-flower-computer-panel')).toBe('chrome');
  expect(path().textContent).not.toContain(computerUseEnUS.connectionTitle);
  await returnToCategory(width);
  await expect.poll(() => panel().querySelector('[data-flower-computer-panel]')?.getAttribute('data-flower-computer-panel')).toBe('overview');
  expect(path()).toBeNull();
  expect(adapter.computerManagement.setupExtension).not.toHaveBeenCalled();
  expect(adapter.computerManagement.openExtension).not.toHaveBeenCalled();
});

it.each([1440, 320])('shows the path of a contextual browser owner without transferring its context at %ipx', async width => {
  mount('appearance', true); await page.viewport(width, 900);
  openContextualBrowser(true);
  const header = () => document.querySelector<HTMLElement>('[data-floe-dialog-header]')!;
  await expect.poll(() => header().querySelector('[data-settings-resource-path]')?.textContent).toContain('Built-in browser');
  expect(session.target()).toEqual({ section: 'browser', resource: 'context-thread' });
  await expect.element(page.getByRole('switch', { name: 'Enable computer use' })).not.toBeInTheDocument();
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1);
  expect(header().scrollWidth).toBeLessThanOrEqual(header().clientWidth);
  session.open({ section: 'appearance' });
  await expect.poll(() => header().querySelector('[data-settings-resource-path]')).toBeNull();
  session.open({ section: 'browser', resource: 'context-thread' });
  await expect.poll(() => header().querySelector('[data-settings-resource-path]')?.textContent).toContain('Built-in browser');
  await returnToCategory(width);
  await expect.poll(() => session.target()).toEqual({ section: 'browser' });
  expect(header().querySelector('[data-settings-resource-path]')).toBeNull();
  session.open({ section: 'browser', resource: 'context-thread' });
  await expect.poll(() => header().querySelector('[data-settings-resource-path]')?.textContent).toContain('Built-in browser');
  session.close();
  session.open({ section: 'appearance' });
  await expect.poll(() => header().querySelector('[data-settings-resource-path]')).toBeNull();
});

it.each([1440, 320])('renders storage in the actual retained dialog with one category title at %ipx', async width => {
  mount('storage'); await page.viewport(width, 900);
  await expect.poll(() => document.querySelectorAll('.storage-usage-main').length).toBe(5);
  expect(document.querySelector('[data-settings-card] h1')).toBeNull();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const list = dialog.querySelector<HTMLElement>('.storage-usage-group')!;
  expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
  expect(list.getBoundingClientRect().right).toBeLessThanOrEqual(dialog.getBoundingClientRect().right);
  await expect.poll(() => getComputedStyle(dialog).opacity).toBe('1');
  await page.screenshot();
});

it('opens the exact Flower conversation from storage and closes Settings', async () => {
  mount('storage');
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  await page.getByRole('button', { name: 'Working files by conversation', exact: true }).click();
  await page.getByRole('button', { name: 'Open conversation: Storage conversation' }).click();
  expect(storageNavigation.thread).toHaveBeenCalledWith('thread-storage');
  expect(session.target()).toBeNull();
});

it('opens a storage conversation in its canvas owner without falling back to ordinary Flower', async () => {
  storageTaskOwner.canvasID = 'commerce';
  mount('storage');
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  await page.getByRole('button', { name: 'Working files by conversation', exact: true }).click();
  await page.getByRole('button', { name: 'Open conversation: Storage conversation' }).click();
  expect(storageNavigation.canvas).toHaveBeenCalledWith({ canvasID: 'commerce', threadID: 'thread-storage', nonce: expect.any(Number) });
  expect(storageNavigation.thread).not.toHaveBeenCalled();
  expect(session.target()).toBeNull();
});

it('dismisses a storage explanation with Escape while retaining Settings and its detail', async () => {
  mount('storage');
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  await page.getByRole('button', { name: 'About Storage breakdown', exact: true }).click();
  await expect.element(page.getByRole('tooltip')).toHaveTextContent('Flower conversation data');
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  expect(session.target()?.section).toBe('storage');
  await expect.element(page.getByRole('region', { name: 'Storage details for Flower' })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  expect(session.target()).toBeNull();
});

it('opens Automation from its storage owner without exposing a database browser', async () => {
  mount('storage');
  const panel = page.getByTestId('settings-section-storage');
  await panel.getByRole('button', { name: 'View Automations storage' }).click();
  await panel.getByRole('button', { name: 'Open Automations', exact: true }).click();
  expect(storageNavigation.automation).toHaveBeenCalledOnce();
  expect(session.target()).toBeNull();
  expect(storageNavigation.files).not.toHaveBeenCalled();
});

function traverseSettingsHistory(direction: 'back' | 'forward') {
  const popped = new Promise<void>(resolve => window.addEventListener('popstate', () => resolve(), { once: true }));
  window.history[direction]();
  return popped;
}

function mountHistorySession() {
  dispose?.();
  dispose = render(() => {
    session = createSettingsSession({ history: true });
    return null;
  }, document.createElement('div'));
}

it.each(['dialog', 'direct link'])('keeps explicitly closed settings entries retired while preserving work history from a %s', async entry => {
  window.history.replaceState({ work: 'previous' }, '', '/?work=previous#files');
  const direct = entry === 'direct link';
  window.history.pushState({ work: 'session' }, '', `/?work=one${direct ? '&settings=terminal&settings_resource=widget' : ''}#editor`);
  mountHistorySession();
  if (!direct) session.open({ section: 'terminal', resource: 'widget' });
  expect(session.target()).toEqual({ section: 'terminal', resource: 'widget' });
  session.open({ section: 'logging' });
  session.open({ section: 'appearance' });
  await traverseSettingsHistory('back');
  expect(session.target()).toEqual({ section: 'logging' });
  await traverseSettingsHistory('forward');
  expect(session.target()).toEqual({ section: 'appearance' });
  await traverseSettingsHistory('back');
  const returned = new Promise<void>(resolve => window.addEventListener('popstate', () => resolve(), { once: true }));
  session.close();
  expect(session.target()).toBeNull();
  await returned;
  expect(window.location.search + window.location.hash).toBe('?work=one#editor');
  expect(window.history.state).toEqual({ work: 'session' });
  mountHistorySession();
  await traverseSettingsHistory('back');
  expect(window.location.search + window.location.hash).toBe('?work=previous#files');
  expect(window.history.state).toEqual({ work: 'previous' });
  await traverseSettingsHistory('forward');
  expect(window.location.search + window.location.hash).toBe('?work=one#editor');
  await traverseSettingsHistory('forward');
  expect(session.target()).toBeNull();
  expect(window.location.search + window.location.hash).toBe('?work=one#editor');
  expect(window.history.state).toEqual({ work: 'session' });
  await traverseSettingsHistory('forward');
  expect(session.target()).toBeNull();
});

it('keeps a fresh settings deep link at its work position even without randomUUID', async () => {
  window.history.replaceState({ work: 'previous' }, '', '/?work=previous#files');
  window.history.pushState(null, '', '/?work=one&settings=terminal&settings_resource=a%2Fb#editor');
  const descriptor = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
  Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
  try {
    mountHistorySession();
    expect(session.target()).toEqual({ section: 'terminal', resource: 'a/b' });
    session.close();
    expect(window.location.search + window.location.hash).toBe('?work=one#editor');
    expect(window.history.state).toBeNull();
    await traverseSettingsHistory('back');
    expect(window.location.search + window.location.hash).toBe('?work=previous#files');
  } finally {
    if (descriptor) Object.defineProperty(crypto, 'randomUUID', descriptor);
    else Reflect.deleteProperty(crypto, 'randomUUID');
  }
});

it.each(['before', 'after'])('preserves an independent work navigation %s closing the settings trail', async order => {
  window.history.replaceState({ work: 'one' }, '', '/?work=one#editor');
  mountHistorySession();
  session.open({ section: 'terminal' });
  session.open({ section: 'logging' });
  if (order === 'after') session.close();
  const url = new URL(window.location.href);
  url.searchParams.set('app_draft', 'new');
  window.history.pushState({ ...window.history.state, work: 'draft' }, '', url);
  if (order === 'before') session.close();
  await new Promise(requestAnimationFrame);
  expect(window.location.search + window.location.hash).toBe('?work=one&app_draft=new#editor');
  expect(window.history.state).toEqual({ work: 'draft' });
  expect(session.target()).toBeNull();
  await traverseSettingsHistory('back');
  expect(window.location.search + window.location.hash).toBe('?work=one#editor');
  expect(session.target()).toBeNull();
});

it.each(['synchronous', 'queued'])('preserves an immediate reopen after closing a settings trail (%s)', async timing => {
  window.history.replaceState({ work: 'one' }, '', '/?work=one#editor');
  mountHistorySession();
  session.open({ section: 'appearance' });
  session.open({ section: 'storage' });
  session.close();
  if (timing === 'queued') await Promise.resolve();
  session.open({ section: 'terminal', resource: 'widget-2' });
  await new Promise(requestAnimationFrame);
  expect(session.target()).toEqual({ section: 'terminal', resource: 'widget-2' });
  expect(window.location.search + window.location.hash).toBe('?work=one&settings=terminal&settings_resource=widget-2#editor');
  await traverseSettingsHistory('back');
  expect(session.target()).toBeNull();
  expect(window.location.search + window.location.hash).toBe('?work=one#editor');
});

it('restores a settings deep link with legacy state and keeps unrelated query encoding intact', () => {
  window.history.replaceState({ work: 'one', redevenSettingsTrail: 'old' }, '', '/?q=a%20b~&settings=storage&tag=1&tag=2#editor');
  mountHistorySession();
  expect(session.target()).toEqual({ section: 'storage' });
  session.close();
  expect(window.history.state).toEqual({ work: 'one' });
  expect(window.location.search + window.location.hash).toBe('?q=a%20b~&tag=1&tag=2#editor');
});

it('preserves an independent settings deep link that inherits the previous work state', () => {
  window.history.replaceState({ work: 'one' }, '', '/?work=one#editor');
  mountHistorySession();
  session.open({ section: 'storage' });
  const next = '?work=two&settings=terminal&settings_resource=widget-b#panel';
  window.history.pushState({ ...window.history.state, work: 'two' }, '', next);
  session.close();
  expect(window.location.search + window.location.hash).toBe(next);
  expect(window.history.state).toEqual({ work: 'two' });
  mountHistorySession();
  expect(session.target()).toEqual({ section: 'terminal', resource: 'widget-b' });
  session.close();
  expect(window.location.search + window.location.hash).toBe('?work=two#panel');
});

it('restores the last Markdown percentage for blank or out-of-range input and offers a reset', async () => {
  mount('appearance');
  const field = () => document.querySelector<HTMLInputElement>('[data-testid=appearance-settings] input[type=number][min="50"]')!;
  await expect.poll(field).toBeTruthy();
  for (const value of ['', '999']) {
    const previous = field().value;
    field().focus();
    field().value = value;
    field().dispatchEvent(new Event('change', { bubbles: true }));
    field().blur();
    expect(field().value).toBe(previous);
    expect(field().getAttribute('aria-describedby')).toBeTruthy();
  }
  const reset = field().closest('.floe-setting-row')!.querySelector('button')!;
  reset.click();
  expect(field().value).toBe('100');
  expect(field().hasAttribute('aria-describedby')).toBe(false);
});
