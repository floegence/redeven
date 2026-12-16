import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { createDesktopI18n } from '../shared/i18n';
import { DesktopSettingsDialog } from './DesktopSettingsDialog';
import type { FlowerSurfaceAdapter } from '../../../internal/flower_ui/src/contracts/flowerSurfaceContracts';
import { EnvironmentSettingsDialog } from './EnvironmentSettingsDialog';
import { createEnvironmentSettingsController } from './environmentSettingsSession';
import { runtimeConnectionFixture } from '../testSupport/runtimeConnectionFixture';
import { SettingsPanelContext, type SettingsPanelRegistration } from '../../../internal/settings_ui/src/SettingsPanelHost';
import { createSettingsSession } from '../../../internal/settings_ui/src/settingsSession';
let dispose: (() => void) | undefined;
beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { dispose?.(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it('retargets the canonical connection form, preserves locale drafts and cancels the exact opening on close', async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const a = runtimeConnectionFixture({ kind: 'ssh_environment' }).snapshot.environments.find(entry => entry.kind === 'ssh_environment' && entry.can_edit)!;
  const b = { ...a, id: 'environment-b', label: 'Environment B' };
  const closed = vi.fn(); const adapter = vi.fn();
  let session!: ReturnType<typeof createSettingsSession>;
  let controller!: ReturnType<typeof createEnvironmentSettingsController<string>>;
  let locale!: (value: 'en-US' | 'zh-CN') => void;
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => {
    session = createSettingsSession();
    controller = createEnvironmentSettingsController<string>({ load: async () => ({ ok: false, error: 'unused' }), save: async () => ({ ok: false, error: 'unused' }), closed, lateError: () => undefined });
    const [panels, setPanels] = createSignal<readonly SettingsPanelRegistration[]>([]);
    const [language, setLanguage] = createSignal<'en-US' | 'zh-CN'>('en-US'); locale = setLanguage;
    const registry = { ...session, register: (entry: SettingsPanelRegistration) => { setPanels(items => [...items, entry]); return () => setPanels(items => items.filter(item => item !== entry)); } };
    return <FloeProvider><SettingsPanelContext.Provider value={registry}>
      <EnvironmentSettingsDialog open={!!controller.session()} environment={controller.session()?.environment ?? null} tab="connection" i18n={createDesktopI18n(language())}
        onClose={controller.close} onTabChange={() => undefined} connection={<input aria-label="Connection draft" />} access={null} />
      <DesktopSettingsDialog session={session} panels={panels()} i18n={createDesktopI18n(language())} flowerScope="" available={false} createFlowerAdapter={adapter} changed={() => undefined} appearance={() => <input aria-label="Appearance draft" />} connections={() => <span>Connection list</span>} />
    </SettingsPanelContext.Provider></FloeProvider>;
  }, host);
  controller.open(a, 'a'); await vi.waitFor(() => expect(document.querySelector('[aria-label="Connection draft"]')).not.toBeNull());
  const input = document.querySelector<HTMLInputElement>('[aria-label="Connection draft"]')!; input.value = 'unsaved';
  const token = controller.session()!.token; locale('zh-CN');
  expect(document.querySelector('[aria-label="Connection draft"]')).toBe(input); expect(input.value).toBe('unsaved');
  session.open({ section: 'appearance' }); session.open({ section: 'connection', resource: a.id });
  expect(document.querySelector('[aria-label="Connection draft"]')).toBe(input);
  controller.open(b, 'b'); await vi.waitFor(() => expect(session.target()?.resource).toBe(b.id));
  expect(closed).toHaveBeenCalledWith(token); expect(document.body.textContent).toContain('Environment B');
  const nextToken = controller.session()!.token; session.close(); await vi.waitFor(() => expect(controller.session()).toBeNull());
  expect(closed).toHaveBeenCalledWith(nextToken);
  session.open({ section: 'browser', resource: 'removed-thread' });
  await vi.waitFor(() => expect(document.querySelector('[role="alert"]')).not.toBeNull());
  expect(adapter).not.toHaveBeenCalled();
});

it('gives appearance one dialog identity and no separate scope strip', async () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320);
  const host = document.createElement('div'); document.body.append(host);
  const session = createSettingsSession();
  dispose = render(() => <FloeProvider><DesktopSettingsDialog session={session} panels={[]} i18n={createDesktopI18n('en-US')}
    flowerScope="local" available={false} createFlowerAdapter={vi.fn()} changed={() => undefined}
    appearance={() => <span data-appearance-content />} connections={() => <span />} /></FloeProvider>, host);
  session.open({ section: 'appearance' });
  await vi.waitFor(() => expect(document.querySelector('[data-appearance-content]')).not.toBeNull());
  expect(document.querySelector('.floe-settings-navigation__item[aria-current]')?.textContent).toBe('Appearance & Language');
  const groups = [...document.querySelectorAll('.floe-settings-navigation__group')];
  expect(groups).toHaveLength(2);
  expect(groups[1].querySelector('.floe-settings-navigation__label')?.textContent).toBe('Flower');
  expect([...groups[1].querySelectorAll('button')].map(node => node.textContent)).toEqual(['Models', 'Providers', 'Permissions', 'Browser and desktop', 'Extensions']);
  expect(document.querySelector('.redeven-unified-settings-dialog-header')?.textContent).toContain('Appearance & Language');
  document.querySelector<HTMLButtonElement>('.redeven-settings-dialog-mobile [role=combobox]')!.click();
  await vi.waitFor(() => expect(document.querySelectorAll('[role=listbox]')).toHaveLength(1));
  const revision = session.revision();
  const option = [...document.querySelectorAll<HTMLElement>('[role=option]')].find(node => node.textContent?.trim() === 'Environment settings')!;
  option.click();
  expect(session.target()?.section).toBe('connection');
  expect(session.revision()).toBe(revision + 1);
  session.open({ section: 'browser' });
  expect(document.querySelector('.redeven-unified-settings-dialog-root')?.textContent).not.toContain('Local Environment');
});

it('shares one Flower owner across categories and finishes a permission save after switching to models', async () => {
  const session = createSettingsSession();
  const snapshot = { defaults: { permission_type: 'approval_required' }, model_profile: null, provider_secrets: [] };
  const loadSettings = vi.fn(async () => snapshot);
  const saveDefaultPermission = vi.fn(async (permission_type: string) => ({ ...snapshot, defaults: { permission_type } }));
  const createAdapter = vi.fn(() => ({ loadSettings, saveDefaultPermission }) as unknown as FlowerSurfaceAdapter);
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><DesktopSettingsDialog session={session} panels={[]} i18n={createDesktopI18n('en-US')}
    flowerScope="local" available createFlowerAdapter={createAdapter} changed={() => undefined} appearance={() => null} connections={() => null} /></FloeProvider>, host);
  session.open({ section: 'flower_permissions' });
  const selected = () => document.querySelector('.flower-settings-policy-card[aria-checked=true]')?.textContent;
  await vi.waitFor(() => expect(selected()).toBe('Approval required'));
  expect(document.querySelector('.flower-settings-current-model')).toBeNull();
  document.querySelector<HTMLButtonElement>('.flower-settings-policy-card')!.click();
  session.open({ section: 'ai' });
  await vi.waitFor(() => expect(document.querySelector('.flower-settings-current-model')).not.toBeNull());
  expect(document.querySelector('.flower-settings-policy-card')).toBeNull();
  expect(document.querySelector('.flower-settings-provider-add')).toBeNull();
  session.open({ section: 'flower_providers' });
  await vi.waitFor(() => expect(document.querySelector('.flower-settings-provider-add')).not.toBeNull());
  await vi.waitFor(() => expect(saveDefaultPermission).toHaveBeenCalledExactlyOnceWith('readonly'), { timeout: 2000 });
  session.open({ section: 'flower_permissions' });
  expect(selected()).toBe('Read only');
  expect(createAdapter).toHaveBeenCalledOnce();
  expect(loadSettings).toHaveBeenCalledOnce();
});

it('keeps the environment switch on the Chinese browser page, including after a failed read', async () => {
  const session = createSettingsSession();
  let enabled = false;
  const settings = () => ({ defaults: { permission_type: 'approval_required', computer_use_enabled: enabled }, model_profile: null, provider_secrets: [] });
  const load = vi.fn(async () => settings()).mockRejectedValueOnce(new Error('Settings unavailable'));
  const save = vi.fn(async (value: boolean) => { enabled = value; return settings(); });
  const probe = vi.fn();
  const changed = vi.fn();
  const adapter = { runtime: { display_name: 'Local' }, loadSettings: load, saveComputerUseEnabled: save, computerManagement: { loadEnvironment: probe } } as unknown as FlowerSurfaceAdapter;
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider config={{ storage: { enabled: false } }}><DesktopSettingsDialog session={session} panels={[]} i18n={createDesktopI18n('zh-CN')}
    flowerScope="local" available createFlowerAdapter={() => adapter} changed={changed} appearance={() => null} connections={() => null} /></FloeProvider>, host);
  session.open({ section: 'appearance' });
  await vi.waitFor(() => expect(document.querySelectorAll('.floe-settings-navigation__group')).toHaveLength(2));
  expect(load).not.toHaveBeenCalled();
  const group = document.querySelectorAll('.floe-settings-navigation__group')[1];
  expect(group.querySelector('.floe-settings-navigation__label')?.textContent).toBe('Flower');
  expect([...group.querySelectorAll('button')].map(button => button.textContent)).toEqual(['模型', '模型提供商', '权限', '浏览器与桌面', '扩展']);
  session.open({ section: 'browser' });
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toContain('Settings unavailable'));
  expect(document.querySelector('[data-flower-computer-panel]')).toBeNull();
  document.querySelector<HTMLButtonElement>('[role=alert] + button')!.click();
  const toggle = () => document.querySelector<HTMLInputElement>('[role=switch][aria-label="启用电脑操作"]');
  await vi.waitFor(() => expect(toggle()?.checked).toBe(false));
  expect(probe).not.toHaveBeenCalled();
  toggle()!.click();
  await vi.waitFor(() => expect(probe).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith(true);
  expect(changed).toHaveBeenCalledOnce();
  toggle()!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-flower-computer-panel]')).toBeNull());
  expect(session.target()).toEqual({ section: 'browser' });
});
