import envCSS from '../index.css?inline';
import flowerCSS from './flower-feature.css?inline';
import desktopCSS from '../../../../../desktop/src/welcome/index.css?inline';
import { FloeProvider, builtInShellThemePresets, useTheme } from '@floegence/floe-webapp-core';
import { Shell } from '@floegence/floe-webapp-core/layout';
import { createSignal, onMount, Show } from 'solid-js';
import { render } from 'solid-js/web';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { watchSolidOwnership } from '../test/solidOwnership';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { FlowerSurface } from '../../../../flower_ui/src/FlowerSurface';
import type { FlowerSurfaceAdapter, FlowerSettingsSnapshot } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { withModelDirectoryFixture } from '../../../../flower_ui/testing/modelDirectoryFixture';

beforeEach(watchSolidOwnership);

const copy = DEFAULT_FLOWER_SURFACE_COPY;
function mount(dark: boolean, surface: 'env' | 'desktop' = 'env', withShell = false, globalRules?: FlowerSurfaceAdapter['globalRules']) {
  const style = document.createElement('style');
  style.textContent = surface === 'desktop' ? desktopCSS : envCSS + flowerCSS;
  document.head.append(style);
  if (surface === 'desktop') document.documentElement.style.setProperty('--redeven-desktop-titlebar-height', '40px');
  let snapshot: FlowerSettingsSnapshot = withModelDirectoryFixture({
    defaults: { permission_type: 'approval_required' },
    model_profile: { schema_version: 1, current_model_id: 'openai/gpt-5.2', providers: [{
      id: 'openai', name: 'OpenAI', type: 'openai', models: [{ model_name: 'gpt-5.2', context_window: 400000 }],
    }] },
    provider_secrets: [{ provider_id: 'openai', provider_api_key_configured: true, web_search_api_key_configured: false }],
  });
  const [revision, setRevision] = createSignal(0);
  const loadSettings = vi.fn(async () => snapshot);
  const unused = async (): Promise<never> => { throw new Error('Unexpected conversation mutation'); };
  const adapter: FlowerSurfaceAdapter = {
    runtime: { runtime_id: 'settings-dialog', runtime_kind: 'env_local', carrier_kind: 'runtime', display_name: 'Local Environment', subtitle: '' },
    globalRules, loadSettings, loadModelDirectory: async () => snapshot.model_directory!,
    saveDefaultPermission: async permission => (snapshot = { ...snapshot, defaults: { ...snapshot.defaults, permission_type: permission } }),
    saveModelProfile: async draft => (snapshot = { ...snapshot, model_profile: draft.model_profile }),
    listThreads: async () => [], loadThread: unused, loadSubagentDetail: unused,
    markThreadRead: unused, persistDefaultModel: unused, resolveHandler: async () => ({
      decision_id: 'settings-dialog-ready', decision_revision: 1, route: 'env_local', reason_code: 'runtime_available',
      selected_handler: { handler_id: 'local', handler_kind: 'env_local', display_name: 'Local Environment', carrier_kind: 'runtime', state: 'online', selection_source: 'router_default', supports_thread_kinds: ['chat'] },
      available_handlers: [], unavailable_handlers: [], handler_selection: { can_switch: false, requires_user_visible_confirmation: true },
      decision_scope: { thread_kind: 'chat', client_surface: 'flower_surface' }, runtime_presence: { schema_version: 1, runtime_id: 'settings-dialog', runtime_kind: 'env_local', carrier_kind: 'runtime', display_name: 'Local Environment', state: 'online', endpoint: { visibility: 'local' }, capabilities: ['chat'], last_seen_at_unix_ms: 1 }, allowed_actions: ['start_thread'], ui_chips: [], blocker: null, created_at_unix_ms: 1,
    }),
    launchTurn: unused, retryThread: unused, stopThread: unused, submitInput: unused, submitApproval: unused,
  };
  const host = document.createElement('div');
  host.style.cssText = 'height:100vh;width:100%';
  document.body.append(host);
  function SettingsTheme() {
    const theme = useTheme();
    onMount(() => theme.selectShellTheme(dark ? 'dark' : 'light', dark ? 'porcelain-dark' : 'porcelain-light'));
    return null;
  }
  const content = () => <FlowerSurface adapter={adapter} settingsRevision={revision} draftCoordinator={createFlowerComposerDraftCoordinator()} notify={vi.fn()} />;
  const dispose = render(() => <FloeProvider config={{ theme: { shellPresets: builtInShellThemePresets } }}><SettingsTheme /><Show when={withShell} fallback={content()}><Shell fillParent>{content()}</Shell></Show></FloeProvider>, host);
  onTestFinished(() => { dispose(); host.remove(); style.remove(); document.documentElement.style.removeProperty('--redeven-desktop-titlebar-height'); });
  return { host, setRevision, loadSettings, snapshot: () => snapshot };
}

it('saves a retained global rules draft from standalone Flower settings', async () => {
  const save = vi.fn(async (doc: { text: string }) => ({ ...doc, revision: '2' }));
  mount(false, 'env', false, { load: async () => ({ text: '', revision: '1' }), save });
  await page.getByRole('button', { name: copy.chat.settingsLabel, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.settings.title, exact: true });
  await dialog.getByRole('button', { name: /Global rules/ }).click();
  await dialog.getByRole('textbox', { name: /AGENTS.md/ }).fill('Use project conventions');
  await dialog.getByRole('radio', { name: copy.settings.read.permissions, exact: true }).click();
  expect(save).not.toHaveBeenCalled();
  await dialog.getByRole('radio', { name: copy.settings.read.models, exact: true }).click();
  await dialog.getByRole('button', { name: copy.settings.globalRules.save, exact: true }).click();
  expect(save).toHaveBeenCalledOnce();
  expect(save.mock.calls[0][0]).toEqual({ text: 'Use project conventions', revision: '1' });
});

it.each([{ width: 1280, dark: false }, { width: 390, dark: true }])(
  'keeps nested editors and scrolling inside settings at $width px', async ({ width, dark }) => {
    await page.viewport(width, 850);
    const previous = document.documentElement.className;
    document.documentElement.classList.toggle('dark', dark);
    onTestFinished(() => { document.documentElement.className = previous; });
    mount(dark);
    const trigger = page.getByRole('button', { name: copy.chat.settingsLabel, exact: true });
    await userEvent.click(trigger);
    const dialog = page.getByRole('dialog', { name: copy.settings.title, exact: true });
    await expect.element(dialog).toBeVisible();
    await expect.element(page.getByRole('button', { name: copy.settings.changeModel, exact: true })).toBeVisible();
    await expect.poll(() => dialog.element().getAttribute('data-floating-presence')).toBe('open');
    await expect.poll(() => Number(getComputedStyle(dialog.element()).opacity)).toBe(1);
    const bounds = dialog.element().getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(width);
    expect(bounds.bottom).toBeLessThanOrEqual(850);
    expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth);
    await page.screenshot();
    const permissions = dialog.getByRole('radio', { name: copy.settings.read.permissions, exact: true });
    await permissions.click();
    await expect.element(dialog.getByRole('radio', { name: copy.settings.permissionTypes.readonly.label })).toBeVisible();
    expect(dialog.element().querySelector<HTMLElement>('.flower-settings-model-edit')!.checkVisibility()).toBe(false);
    expect(Math.abs(dialog.element().getBoundingClientRect().top - bounds.top)).toBeLessThanOrEqual(1);
    await dialog.getByRole('radio', { name: copy.settings.read.models, exact: true }).click();
    await userEvent.click(page.getByRole('button', { name: copy.settings.changeModel, exact: true }));
    await expect.element(page.getByRole('dialog', { name: copy.settings.changeModel, exact: true })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('dialog', { name: copy.settings.changeModel, exact: true })).not.toBeInTheDocument();
    await expect.element(dialog).toBeVisible();
    await page.getByRole('radio', { name: copy.settings.providersTitle, exact: true }).click();
    await userEvent.click(page.getByRole('button', { name: copy.settings.editProvider, exact: true }));
    const provider = page.getByRole('dialog', { name: `${copy.settings.dialog.editTitle} · OpenAI`, exact: true });
    await expect.element(provider).toBeVisible();
    await userEvent.click(provider.getByRole('button', { name: copy.settings.dialog.discard, exact: true }));
    await expect.element(provider).not.toBeInTheDocument();
    await expect.element(dialog).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
    await userEvent.click(trigger);
    await expect.element(dialog).toBeVisible();
    await expect.poll(() => dialog.element().getAttribute('data-floating-presence')).toBe('open');
    const backdrop = document.querySelector<HTMLElement>('[data-floe-dialog-backdrop]')!;
    await userEvent.click(backdrop, { position: { x: 2, y: 2 } });
    await expect.element(dialog).not.toBeInTheDocument();
  },
);

for (const surface of ['env', 'desktop'] as const) for (const width of [1280, 390]) {
  it(`keeps Flower settings and nested editors below the ${surface} header at ${width}px`, async () => {
    const height = width === 1280 ? 500 : 420;
    await page.viewport(width, height);
    const { host } = mount(width === 390, surface, true);
    const trigger = page.getByRole('button', { name: copy.chat.settingsLabel, exact: true });
    await userEvent.click(trigger);
    const assertBounds = async (title: string) => {
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      await expect.element(dialog).toBeVisible();
      await expect.poll(() => getComputedStyle(dialog.element()).opacity).toBe('1');
      const headerBottom = host.querySelector('[data-floe-shell-slot=top-bar]')!.getBoundingClientRect().bottom;
      const rect = dialog.element().getBoundingClientRect();
      expect(rect.top).toBeGreaterThanOrEqual(headerBottom);
      expect(rect.bottom).toBeLessThanOrEqual(height);
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(width);
      const body = dialog.element().querySelector<HTMLElement>('[data-floe-dialog-body]')!;
      expect(body.clientHeight).toBeGreaterThan(0);
      if (body.scrollHeight > body.clientHeight) { body.scrollTop = body.scrollHeight; expect(body.scrollTop).toBeGreaterThan(0); body.scrollTop = 0; }
      return dialog;
    };
    const settings = await assertBounds(copy.settings.title);
    await expect.element(page.getByRole('button', { name: copy.settings.changeModel, exact: true })).toBeVisible();
    await page.screenshot();
    await userEvent.click(page.getByRole('button', { name: copy.settings.changeModel, exact: true }));
    await assertBounds(copy.settings.changeModel);
    await userEvent.keyboard('{Escape}');
    await page.getByRole('radio', { name: copy.settings.providersTitle, exact: true }).click();
    await userEvent.click(page.getByRole('button', { name: copy.settings.editProvider, exact: true }));
    const provider = await assertBounds(`${copy.settings.dialog.editTitle} · OpenAI`);
    await userEvent.click(provider.getByRole('button', { name: copy.settings.dialog.discard, exact: true }));
    await expect.element(provider).not.toBeInTheDocument();
    await expect.element(settings).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(settings).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
  });
}


it.each([{ width: 1280, dark: false }, { width: 390, dark: true }])(
  'keeps settings controls stationary through a slow refresh, failure and retry at $width px', async ({ width, dark }) => {
    await page.viewport(width, 850);
    const fixture = mount(dark);
    await userEvent.click(page.getByRole('button', { name: copy.chat.settingsLabel, exact: true }));
    const dialog = page.getByRole('dialog', { name: copy.settings.title, exact: true });
    const change = page.getByRole('button', { name: copy.settings.changeModel, exact: true });
    await expect.element(change).toBeVisible();
    await expect.poll(() => dialog.element().getAttribute('data-floating-presence')).toBe('open');
    await expect.poll(() => Number(getComputedStyle(dialog.element()).opacity)).toBe(1);
    const node = change.element();
    const original = node.getBoundingClientRect();
    const dialogRect = dialog.element().getBoundingClientRect();
    let reject!: (error: Error) => void;
    fixture.loadSettings.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    fixture.setRevision(1);
    await expect.poll(() => document.querySelector('.flower-settings-content [aria-busy="true"]')).not.toBeNull();
    const assertStable = () => {
      expect(change.element()).toBe(node);
      expect(Math.abs(node.getBoundingClientRect().top - original.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(dialog.element().getBoundingClientRect().height - dialogRect.height)).toBeLessThanOrEqual(1);
    };
    assertStable();
    await page.screenshot();
    reject(new Error('Settings temporarily unavailable'));
    await expect.poll(() => document.querySelector('.flower-settings-content [role="alert"]')).not.toBeNull();
    assertStable();
    await userEvent.click(dialog.getByRole('button', { name: copy.chat.handlerRetry, exact: true }));
    await expect.poll(() => document.querySelector('.flower-settings-content .flower-settings-read-status')).toBeNull();
    assertStable();
  },
);
