import { beforeEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../index.css';
import './flower-feature.css';
import './FlowerSurface.modelMenu.test.shared';
beforeEach(() => page.viewport(1280, 900));

import { expect, it, onTestFinished, vi } from 'vitest';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { createLocalizedFlowerSurfaceCopy, type FlowerSurfaceTranslator } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import type { FlowerModelDirectory, FlowerSettingsSnapshot } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { backendModelsForProviderType } from '../../../../flower_ui/testing/providerCatalogFixture';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import { SUPPORTED_LOCALES } from './i18n/localeMeta';
import type { EnvAppTranslationKey } from './i18n/locales';
import { expectSingleLineButtonLabels } from '../test/buttonLayoutAssertions';
import { adapter, composerModelTrigger, deferred, liveBootstrap, renderSurfaceWithAdapter, renderSurfaceWithAdapterProps, settingsSnapshot, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it.each([390, 1280])('repairs only the current thread from the disabled model trigger at %s px', async width => {
  const sourceModel = { id: 'cc/sol', model_name: 'sol', label: 'CC-Switch / GPT-6.1-Sol',
    source: 'runtime_config' as const, provider_id: 'cc', provider_name: 'CC-Switch', state: 'ready' as const };
  const enabled = { ...sourceModel, id: 'flow/sol', label: 'FlowNode / GPT-6.1-Sol', provider_id: 'flow', provider_name: 'FlowNode' };
  const directory: FlowerModelDirectory = { current_model_id: enabled.id, models: [sourceModel, enabled], sources: [] };
  const blocked: FlowerModelDirectory = { ...directory, models: [{ ...sourceModel, state: 'unavailable', reason: 'provider_disabled' }, enabled],
    sources: [{ id: 'cc', kind: 'runtime_config', state: 'unavailable', reason: 'provider_disabled' }] };
  const conversation = thread({ model_id: sourceModel.id });
  const response = deferred<ReturnType<typeof liveBootstrap>>();
  const setThreadModel = vi.fn(() => response.promise);
  const base = adapter();
  const persistDefaultModel = vi.fn(base.persistDefaultModel);
  const saveConversationPreferences = vi.fn();
  const launchTurn = vi.fn(base.launchTurn);
  let publish!: (value: FlowerModelDirectory) => void;
  const surface = renderSurfaceWithAdapter({ ...base, setThreadModel, persistDefaultModel, saveConversationPreferences, launchTurn,
    listThreads: async () => [conversation], loadThread: async () => liveBootstrap(conversation),
    loadSettings: async () => ({ ...settingsSnapshot(), model_directory: directory }), loadModelDirectory: async () => directory,
    subscribeModelDirectory: listener => { publish = listener; return () => undefined; },
  });
  surface.style.cssText = 'width:100%;height:100vh';
  await waitFor(() => Boolean(surface.querySelector('[data-thread-id="thread-1"] button')));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="thread-1"] button')!.click();
  await waitFor(() => surface.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false' && surface.querySelector('.flower-model-reasoning-model-label')?.textContent === sourceModel.label);
  await page.viewport(width, 900);
  const editor = surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  editor.focus(); editor.value = 'Continue the review'; editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
  const submit = surface.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
  await waitFor(() => !submit.disabled);
  const height = editor.closest('.flower-composer')!.getBoundingClientRect().height;
  publish(blocked);
  await waitFor(() => submit.disabled);
  expect(surface.querySelector('.flower-setup-inline')).toBeNull();
  expect(editor.closest('.flower-composer')!.getBoundingClientRect().height).toBeCloseTo(height, 0);
  publish(directory);
  await waitFor(() => !submit.disabled);
  publish(blocked);
  editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }));
  expect(document.querySelector('.flower-model-menu')).toBeNull();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => document.activeElement?.matches('.flower-model-menu[data-floating-presence="open"] input') === true);
  expect(document.querySelector('button.flower-model-reasoning-model-trigger')?.textContent).toContain('Disabled');
  expect(document.querySelector('.flower-model-menu-group-label')?.textContent).toBe('FlowNode');
  const choices = document.querySelectorAll<HTMLButtonElement>('.flower-model-menu-item');
  expect(choices).toHaveLength(1);
  await userEvent.click(choices[0]);
  expect(setThreadModel).toHaveBeenCalledWith(conversation.thread_id, enabled.id);
  expect(submit.disabled).toBe(true);
  response.resolve(liveBootstrap({ ...conversation, model_id: enabled.id, settings_revision: (conversation.settings_revision ?? 0) + 1, updated_at_ms: conversation.updated_at_ms + 1 }, conversation.updated_at_ms + 1));
  await waitFor(() => !submit.disabled && document.activeElement === editor && !document.querySelector('.flower-model-menu'));
  expect(editor.value).toBe('Continue the review');
  expect(surface.querySelector('.flower-model-reasoning-model-label')?.textContent).toBe(enabled.label);
  expect(launchTurn).not.toHaveBeenCalled();
  expect(persistDefaultModel).not.toHaveBeenCalled();
  expect(saveConversationPreferences).not.toHaveBeenCalled();
});

it.each([390, 1280])('keeps model search and management visible at %s px', async (width) => {
  await page.viewport(width, 900);
  const base = settingsSnapshot();
  const snapshot = { ...base, model_profile: { schema_version: 1 as const, current_model_id: 'local/agent-0', providers: [{
    id: 'local', name: 'Local models', type: 'ollama' as const, models: Array.from({ length: 40 }, (_, i) => ({
      model_name: `agent-${i}`, display_name: `agent-${i} with a deliberately long model name that must stay inside the picker`, context_window: 131072, quantization: 'Q8_0',
    })),
  }] } };
  const surface = renderSurfaceWithAdapter({ ...adapter(), loadSettings: async () => snapshot, listThreads: async () => [] });
  surface.style.cssText = 'width:100%;height:100vh';
  await waitFor(() => surface.querySelector('.flower-model-reasoning-model-label')?.textContent?.includes('agent-0') === true);
  await waitFor(() => Boolean(document.querySelector(':is(.flower-composer-control-slot, .flower-composer-more-control) button.flower-model-reasoning-model-trigger')) || Boolean(surface.querySelector('.flower-composer-more-button')));
  if (!document.querySelector(':is(.flower-composer-control-slot, .flower-composer-more-control) button.flower-model-reasoning-model-trigger')) surface.querySelector<HTMLButtonElement>('.flower-composer-more-button')!.click();
  await waitFor(() => Boolean(document.querySelector(':is(.flower-composer-control-slot, .flower-composer-more-control) button.flower-model-reasoning-model-trigger')));
  document.querySelector<HTMLButtonElement>(':is(.flower-composer-control-slot, .flower-composer-more-control) button.flower-model-reasoning-model-trigger')!.click();
  await waitFor(() => Boolean(document.querySelector('.flower-model-menu input')));
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const menu = document.querySelector<HTMLElement>('.flower-model-menu')!;
  const list = menu.querySelector<HTMLElement>('.flower-model-menu-list')!;
  const bounds = menu.getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(width);
  expect(bounds.top).toBeGreaterThanOrEqual(0);
  expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
  expect(menu.scrollWidth).toBeLessThanOrEqual(menu.clientWidth);
  expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
  const name = menu.querySelector<HTMLElement>('.flower-model-menu-name')!;
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
  expect(getComputedStyle(name).textOverflow).toBe('ellipsis');
  const composerFontSize = Number.parseFloat(getComputedStyle(surface.querySelector('textarea')!).fontSize);
  for (const action of menu.querySelectorAll('.flower-model-menu-footer button')) {
    expect(Number.parseFloat(getComputedStyle(action).fontSize)).toBeLessThan(composerFontSize);
  }
  expect([...menu.querySelectorAll('[role="status"]')].some(status => !status.textContent?.trim())).toBe(false);
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  const footer = menu.querySelector<HTMLElement>('.flower-model-menu-footer')!.getBoundingClientRect();
  expect(footer.bottom).toBeLessThanOrEqual(menu.getBoundingClientRect().bottom);
  expect(footer.top).toBeGreaterThanOrEqual(menu.getBoundingClientRect().top);
  await page.screenshot({ element: menu, path: `__screenshots__/model-menu-${width}.png` });
});

it.each(SUPPORTED_LOCALES)('keeps the %s picker compact, readable, and keyboard usable across themed widths', async locale => {
  const i18n = createTestI18nHelpers(locale);
  const translator: FlowerSurfaceTranslator = { locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) };
  const copy = createLocalizedFlowerSurfaceCopy(translator);
  const snapshot: FlowerSettingsSnapshot = { ...settingsSnapshot(), model_profile: { schema_version: 1, current_model_id: 'deepseek/deepseek-v4-flash', providers: [
    { id: 'deepseek', name: 'DeepSeek', type: 'deepseek' as const, models: [
      { model_name: 'deepseek-v4-flash', display_name: 'DeepSeek V4.1 Flash', context_window: 950000, max_output_tokens: 393216, input_modalities: ['text', 'image'], web_search: { status: 'available', reason: 'catalog_supported' } },
      { model_name: 'deepseek-v4-pro', display_name: 'DeepSeek V4 Pro', context_window: 950000, max_output_tokens: 393216, input_modalities: ['text', 'image'], web_search: { status: 'available', reason: 'catalog_supported' } },
    ] },
    { id: 'gateway', name: 'CC-Switch', type: 'openai' as const, models: [
      { model_name: 'gpt-6.1-sol', display_name: 'GPT-6.1 Sol' },
      { model_name: 'gpt-6-astra', display_name: 'GPT-6 Astra' },
    ] },
    { id: 'anthropic', name: 'Anthropic', type: 'anthropic' as const, models: [
      { model_name: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' },
      { model_name: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' },
    ] },
    { id: 'local', name: 'Ollama Qwen 3.8 27B', type: 'ollama' as const, models: [{ model_name: 'qwen3.8:27b', unavailable: true }] },
  ] }, provider_secrets: ['deepseek', 'gateway', 'anthropic'].map(provider_id => ({ provider_id, provider_api_key_configured: true, web_search_api_key_configured: false })) };
  const surface = renderSurfaceWithAdapterProps({ ...adapter(), loadSettings: async () => snapshot, listThreads: async () => [] }, { copy });
  surface.style.cssText = 'width:100%;height:100vh';
  const root = document.documentElement;
  const attributes = ['class', 'style', 'data-floe-shell-theme'].map(name => [name, root.getAttribute(name)] as const);
  onTestFinished(() => { for (const [name, value] of attributes) { if (value === null) root.removeAttribute(name); else root.setAttribute(name, value); } });
  await waitFor(() => surface.querySelector('.flower-model-reasoning-model-label')?.textContent?.includes('Flash') === true);
  const trigger = await composerModelTrigger(surface);
  trigger.click();
  await waitFor(() => Boolean(document.querySelector('.flower-model-menu input')));
  for (const theme of ['paper', 'porcelain-dark']) {
    const preset = builtInShellThemePresets.find(preset => preset.name === theme)!;
    root.removeAttribute('style');
    root.classList.toggle('dark', preset.mode === 'dark');
    root.classList.toggle('light', preset.mode === 'light');
    root.dataset.floeShellTheme = theme;
    for (const [name, value] of Object.entries(preset.semanticTokens ?? {})) if (value) root.style.setProperty(name, value);
    for (const width of [1280, 320]) {
      await page.viewport(width, 900);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (!document.querySelector(':is(.flower-composer-control-slot, .flower-composer-more-control) button.flower-model-reasoning-model-trigger')) {
        surface.querySelector<HTMLButtonElement>('.flower-composer-more-button')!.click();
        await waitFor(() => Boolean(document.querySelector(':is(.flower-composer-control-slot, .flower-composer-more-control) button.flower-model-reasoning-model-trigger')));
      }
      if (!document.querySelector('.flower-model-menu:not([inert])')) document.querySelector<HTMLButtonElement>(':is(.flower-composer-control-slot, .flower-composer-more-control) button.flower-model-reasoning-model-trigger')!.click();
      await waitFor(() => Boolean(document.querySelector('.flower-model-menu:not([inert])')));
      const menu = document.querySelector<HTMLElement>('.flower-model-menu:not([inert])')!;
      await Promise.all(menu.getAnimations().map(animation => animation.finished));
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const bounds = menu.getBoundingClientRect();
      expect(bounds.width).toBeLessThanOrEqual(320);
      expect(bounds.height).toBeLessThanOrEqual(320);
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(width);
      expect(menu.scrollWidth).toBeLessThanOrEqual(menu.clientWidth);
      const heading = menu.querySelector<HTMLElement>('.flower-model-menu-heading')!;
      const search = menu.querySelector<HTMLInputElement>('input')!;
      const close = menu.querySelector<HTMLElement>('.flower-model-menu-close')!;
      const headingBounds = heading.getBoundingClientRect();
      const searchBounds = search.getBoundingClientRect();
      expect(Math.abs(headingBounds.top + headingBounds.height / 2 - (searchBounds.top + searchBounds.height / 2))).toBeLessThanOrEqual(1);
      expect(headingBounds.right).toBeLessThanOrEqual(searchBounds.left);
      expect(searchBounds.right).toBeLessThanOrEqual(close.getBoundingClientRect().left);
      expect(searchBounds.width).toBeGreaterThanOrEqual(96);
      expect(Number.parseFloat(getComputedStyle(heading).fontSize)).toBeLessThanOrEqual(12);
      expect(Number.parseFloat(getComputedStyle(search).fontSize)).toBeLessThanOrEqual(12);
      expectSingleLineButtonLabels(menu.querySelector('.flower-model-menu-footer')!);
      expect(menu.querySelectorAll('.flower-model-menu-group')).toHaveLength(4);
      expect(menu.querySelector('.flower-model-menu-meta, [data-web-search]')).toBeNull();
      const rows = [...menu.querySelectorAll<HTMLElement>('.flower-model-menu-item:not(:disabled)')];
      expect(rows.map(row => row.querySelector('.flower-model-menu-copy')?.textContent)).toEqual(['DeepSeek V4.1 Flash', 'DeepSeek V4 Pro', 'GPT-6.1 Sol', 'GPT-6 Astra', 'Claude Opus 5.5', 'Claude Sonnet 5.5']);
      expect(menu.querySelectorAll('.flower-model-menu-check')).toHaveLength(1);
      for (const row of rows) {
        const bounds = row.getBoundingClientRect();
        expect(bounds.height).toBeGreaterThanOrEqual(24);
        expect(bounds.height).toBeLessThanOrEqual(32);
        expect(Number.parseFloat(getComputedStyle(row.querySelector('.flower-model-menu-name')!).fontSize)).toBeLessThanOrEqual(12);
        for (const child of row.querySelectorAll('.flower-model-menu-icon, .flower-model-menu-name, .flower-model-menu-check')) {
          const rect = child.getBoundingClientRect();
          expect(Math.abs(rect.top + rect.height / 2 - (bounds.top + bounds.height / 2))).toBeLessThanOrEqual(1);
        }
      }
      const scrollList = menu.querySelector<HTMLElement>('.flower-model-menu-list')!;
      expect(scrollList.scrollWidth).toBeLessThanOrEqual(scrollList.clientWidth);
      expect(menu.querySelector<HTMLButtonElement>('.flower-model-menu-item:disabled')?.textContent).toContain('qwen3.8:27b');
      expect(menu.querySelector('.flower-model-menu-item:disabled')?.getAttribute('aria-description')).toBeTruthy();
      const footer = menu.querySelector('.flower-model-menu-footer')!.getBoundingClientRect();
      const list = menu.querySelector('.flower-model-menu-list')!.getBoundingClientRect();
      expect(footer.top - list.bottom).toBeLessThan(16);
      await page.screenshot({ element: page.getByRole('dialog', { name: copy.settings.dialog.catalog.search }), path: `__screenshots__/model-menu-${locale}-${theme}-${width}.png` });
    }
  }
  const menu = document.querySelector<HTMLElement>('.flower-model-menu')!;
  const activeTrigger = document.querySelector<HTMLButtonElement>(':is(.flower-composer-control-slot, .flower-composer-more-control) button.flower-model-reasoning-model-trigger')!;
  menu.querySelector<HTMLInputElement>('input')!.focus();
  await userEvent.keyboard('{ArrowDown}');
  const selected = menu.querySelector('.flower-model-menu-item')!;
  expect(document.activeElement).toBe(selected);
  expect(getComputedStyle(selected).outlineStyle).toBe('solid');
  expect(Number.parseFloat(getComputedStyle(selected).outlineWidth)).toBeGreaterThanOrEqual(2);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => !document.querySelector('.flower-model-menu'));
  await waitFor(() => document.activeElement === activeTrigger);
  const moreLayer = activeTrigger.closest<HTMLElement>('.flower-composer-more-layer');
  expect(moreLayer, 'narrow-screen trigger retains its current anchored surface').not.toBeNull();
  expect(getComputedStyle(moreLayer!).visibility).toBe('visible');
  expect(moreLayer!.inert).toBe(false);
  activeTrigger.click();
  await waitFor(() => Boolean(document.querySelector('.flower-model-menu-close')));
  document.querySelector<HTMLButtonElement>('.flower-model-menu-close')!.click();
  await waitFor(() => document.activeElement === activeTrigger);
  await waitFor(() => !document.querySelector('.flower-model-menu'));
});


it.each([1280, 1024, 768, 390, 320].flatMap(width => [false, true].map(existing => ({ width, existing }))))('keeps picker position, rows and exit stable at $width px (existing thread: $existing)', async ({ width, existing }) => {
  await page.viewport(width, 900);
  const flash = backendModelsForProviderType('deepseek').find(model => model.model_name === 'deepseek-flash')!;
  expect(flash.display_name).toBe('DeepSeek V4.1 Flash 1214');
  const initial: FlowerSettingsSnapshot = { ...settingsSnapshot(), model_profile: { schema_version: 1, current_model_id: 'gateway/short', providers: [
    { id: 'gateway', name: 'Gateway', type: 'openai', models: [{ model_name: 'short', display_name: 'Sol' }] },
    { id: 'deepseek', name: 'DeepSeek', type: 'deepseek', models: [flash] },
  ] }, provider_secrets: ['gateway', 'deepseek'].map(provider_id => ({ provider_id, provider_api_key_configured: true, web_search_api_key_configured: false })) };
  let snapshot = initial;
  let conversation = thread({ model_id: 'gateway/short' });
  const surface = renderSurfaceWithAdapter({ ...adapter(), loadSettings: async () => snapshot,
    persistDefaultModel: async modelID => (snapshot = { ...snapshot, model_profile: { ...snapshot.model_profile!, current_model_id: modelID } }),
    listThreads: async () => existing ? [conversation] : [],
    loadThread: async () => liveBootstrap(conversation),
    setThreadModel: async (_threadID, model_id) => { conversation = { ...conversation, model_id, settings_revision: (conversation.settings_revision ?? 0) + 1, updated_at_ms: conversation.updated_at_ms + 1 }; return liveBootstrap(conversation, conversation.updated_at_ms); },
  });
  surface.style.cssText = 'width:100%;height:100vh';
  if (existing) {
    if (width < 768) await page.viewport(1280, 900);
    await waitFor(() => Boolean(surface.querySelector('[data-thread-id="thread-1"] button')));
    surface.querySelector<HTMLButtonElement>('[data-thread-id="thread-1"] button')!.click();
    await waitFor(() => surface.querySelector('main')?.dataset.flowerSelectedThreadId === 'thread-1' && surface.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
    if (width < 768) await page.viewport(width, 900);
  }
  await waitFor(() => surface.querySelector('.flower-model-reasoning-model-label')?.textContent?.includes('Sol') === true);
  let originalLeft: number | undefined;
  let originalOrder: string[] | undefined;
  for (const name of [flash.display_name!, 'Sol', flash.display_name!, 'Sol']) {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const trigger = await composerModelTrigger(surface);
    await waitFor(() => !trigger.disabled);
    trigger.click();
    await waitFor(() => Boolean(document.querySelector('.flower-model-menu:not([inert])')));
    const menu = document.querySelector<HTMLElement>('.flower-model-menu:not([inert])')!;
    await waitFor(() => menu.dataset.floatingPresence === 'open');
    await Promise.all(menu.getAnimations().map(animation => animation.finished));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const bounds = menu.getBoundingClientRect();
    const order = [...menu.querySelectorAll<HTMLElement>('.flower-model-menu-name')].map(row => row.textContent!);
    const groups = [...menu.querySelectorAll<HTMLElement>('.flower-model-menu-group-label')].map(row => row.textContent!);
    expect(groups).toEqual(['Gateway', 'DeepSeek']);
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(width);
    if (originalLeft === undefined) { originalLeft = bounds.left; originalOrder = order; }
    else { expect(Math.abs(bounds.left - originalLeft)).toBeLessThanOrEqual(1); expect(order).toEqual(originalOrder); }
    const before = menu.closest<HTMLElement>('.flower-model-menu-layer')!.getBoundingClientRect();
    [...menu.querySelectorAll<HTMLButtonElement>('.flower-model-menu-item')].find(row => row.querySelector('.flower-model-menu-name')?.textContent === name)!.click();
    const exitDeadline = performance.now() + 1500;
    while (menu.isConnected && performance.now() < exitDeadline) {
      const layer = menu.closest<HTMLElement>('.flower-model-menu-layer')!.getBoundingClientRect();
      expect(Math.abs(layer.left - before.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(layer.top - before.top)).toBeLessThanOrEqual(1);
      expect([...menu.querySelectorAll<HTMLElement>('.flower-model-menu-name')].map(row => row.textContent!)).toEqual(order);
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    expect(menu.isConnected).toBe(false);
    await waitFor(() => surface.querySelector('.flower-model-reasoning-model-label')?.textContent?.includes(name) === true);
    const savedID = existing ? conversation.model_id : snapshot.model_profile?.current_model_id;
    expect(savedID).toBe(name === 'Sol' ? 'gateway/short' : 'deepseek/deepseek-flash');
    await waitFor(() => document.activeElement === document.querySelector('button.flower-model-reasoning-model-trigger') || document.activeElement === surface.querySelector('.flower-composer-more-button'));
  }
});


it('restores selection focus after a delayed save without overriding a newer typing target', async () => {
  const initial = settingsSnapshot();
  const snapshot: FlowerSettingsSnapshot = { ...initial, model_profile: { ...initial.model_profile!, providers: initial.model_profile!.providers.map(provider => ({ ...provider,
    models: [...provider.models, { model_name: 'second', display_name: 'Second model' }],
  })) } };
  let saved = deferred<FlowerSettingsSnapshot>();
  const surface = renderSurfaceWithAdapter({ ...adapter(), loadSettings: async () => snapshot, listThreads: async () => [], persistDefaultModel: () => saved.promise });
  surface.style.cssText = 'width:100%;height:100vh';
  await waitFor(() => surface.querySelector('.flower-model-reasoning-model-label')?.textContent?.includes('gpt-5.2') === true);
  const trigger = await composerModelTrigger(surface);
  trigger.click();
  await waitFor(() => Boolean(document.querySelector('.flower-model-menu:not([inert])')));
  [...document.querySelectorAll<HTMLButtonElement>('.flower-model-menu-item')].find(row => row.textContent?.includes('Second model'))!.click();
  await waitFor(() => !document.querySelector('.flower-model-menu'));
  expect(trigger.disabled).toBe(true);
  saved.resolve(snapshot);
  await waitFor(() => document.activeElement === trigger && !trigger.disabled);
  saved = deferred<FlowerSettingsSnapshot>();
  trigger.click();
  await waitFor(() => Boolean(document.querySelector('.flower-model-menu:not([inert])')));
  [...document.querySelectorAll<HTMLButtonElement>('.flower-model-menu-item')].find(row => row.textContent?.includes('gpt-5.2'))!.click();
  const composer = surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  composer.focus();
  saved.resolve(snapshot);
  await waitFor(() => !trigger.disabled && !document.querySelector('.flower-model-menu'));
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  expect(document.activeElement).toBe(composer);
});
