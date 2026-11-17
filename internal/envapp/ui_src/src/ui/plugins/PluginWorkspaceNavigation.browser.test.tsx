import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import axe from 'axe-core';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { I18nProvider, SUPPORTED_LOCALES } from '../i18n';
import { createTestI18nHelpers } from '../i18n/locales/testDictionaries';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { PluginWorkspaceNavigation } from './PluginWorkspaceNavigation';
import { PluginDraftLibrary } from './PluginDraftLibrary';
import { bindSessionHTTP } from '../services/sessionHTTP';

let dispose: (() => void) | undefined;
let release: (() => void) | undefined;
afterEach(() => {
  dispose?.(); release?.(); document.body.replaceChildren();
  localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY);
  document.documentElement.classList.remove('light', 'dark');
});

it.each([{ width: 1440, theme: 'light' }, { width: 1024, theme: 'dark' }, { width: 390, theme: 'light' }, { width: 320, theme: 'dark' }])(
  'composes history and shared navigation at $width px in $theme', async ({ width, theme }) => {
    await page.viewport(width, 850);
    localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'zh-CN');
    document.documentElement.classList.add(theme);
    release = bindSessionHTTP({ fetch: async () => Response.json({ ok: true, data:
      ['Focus timer', 'Workspace insights', 'Daily check-in'].map((title, index) => ({ id: `draft-${index}`, title, revision: 1,
        lifecycle: 'active', created_at: 1, updated_at: Date.UTC(2026, 10, 16, 12 - index) })) }), events: async function* () {} });
    const host = document.createElement('main'); host.dataset.pluginPageViewport = '';
    host.style.cssText = 'height:100vh;display:flex;flex-direction:column;overflow:hidden'; document.body.append(host);
    dispose = render(() => <FloeConfigProvider><I18nProvider>
      <PluginWorkspaceNavigation mode="workbench" page="history" onNavigate={async () => true} />
      <div class="min-h-0 flex-1"><PluginDraftLibrary shellNavigation onOpen={() => {}} onBack={() => {}} /></div>
    </I18nProvider></FloeConfigProvider>, host);
    await expect.poll(() => host.querySelectorAll('[data-plugin-history-entry]').length).toBe(3);
    await document.fonts.ready;
    for (const selector of ['.plugin-history-tools', '[data-plugin-page-navigation]']) {
      const element = host.querySelector<HTMLElement>(selector)!;
      expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    }
    await page.screenshot({ path: `__screenshots__/plugin-workspace-history-${width}-${theme}.png` });
    expect((await axe.run(host, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  },
);

for (const locale of SUPPORTED_LOCALES) it(`keeps the workspace exit stable and readable in ${locale}`, async () => {
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, locale);
  const t = createTestI18nHelpers(locale).t;
  const host = document.createElement('main');
  host.dataset.pluginPageViewport = ''; host.style.height = '100vh'; document.body.append(host);
  const [destination, setDestination] = createSignal<'center' | 'history' | 'creation'>('center');
  const onNavigate = vi.fn(async () => true);
  dispose = render(() => <FloeConfigProvider><I18nProvider>
    <PluginWorkspaceNavigation mode="workbench" page={destination()} onNavigate={onNavigate} />
  </I18nProvider></FloeConfigProvider>, host);
  for (const width of [320, 768, 1280]) {
    await page.viewport(width, 800);
    const root = host.querySelector<HTMLElement>('[data-plugin-workspace-return]')!;
    await expect.element(page.elementLocator(root)).toBeVisible();
    await document.fonts.ready;
    const bounds = root.getBoundingClientRect().toJSON();
    for (const route of ['history', 'creation', 'center'] as const) {
      setDestination(route);
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      expect(root.getBoundingClientRect().toJSON()).toEqual(bounds);
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
      expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
      expect(root.getAttribute('aria-label')).toBe(t('uiCopy.plugin.backToWorkbench'));
      if (width < 768) expect(root.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
  }
  await page.elementLocator(host.querySelector('[data-plugin-workspace-return]')!).click();
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('workspace');
  expect((await axe.run(host, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
});

it('makes ancestors accessible from the compact path without hiding the workspace exit', async () => {
  await page.viewport(320, 800);
  const host = document.createElement('main'); host.dataset.pluginPageViewport = ''; document.body.append(host);
  const [active, setActive] = createSignal(true);
  let finish!: (accepted: boolean) => void;
  const onNavigate = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
  dispose = render(() => <FloeConfigProvider><I18nProvider>
    <PluginWorkspaceNavigation mode="workbench" page="creation" active={active()} onNavigate={onNavigate} />
  </I18nProvider></FloeConfigProvider>, host);
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Creation history', exact: true }).click();
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('history');
  await expect.element(page.getByRole('button', { name: 'Back to Workbench', exact: true })).toBeDisabled();
  finish(false);
  await expect.element(page.getByRole('button', { name: 'Back to Workbench', exact: true })).toBeEnabled();
  await expect.element(page.getByRole('button', { name: 'More actions', exact: true })).toHaveFocus();
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await expect.element(page.getByRole('menuitem', { name: 'Creation history', exact: true })).toBeVisible();
  setActive(false);
  await expect.poll(() => document.querySelector('[role="menu"]')).toBeNull();
  setActive(true);
  expect(document.querySelector('[role="menu"]')).toBeNull();
});

it('restores the direct return control after canceled departure', async () => {
  await page.viewport(1280, 800);
  const host = document.createElement('main'); document.body.append(host);
  let finish!: (accepted: boolean) => void;
  const onNavigate = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
  dispose = render(() => <FloeConfigProvider><I18nProvider>
    <PluginWorkspaceNavigation mode="workbench" page="creation" onNavigate={onNavigate} />
  </I18nProvider></FloeConfigProvider>, host);
  const control = page.getByRole('button', { name: 'Back to Workbench', exact: true });
  await control.click();
  await userEvent.keyboard('{Enter}');
  expect(onNavigate).toHaveBeenCalledTimes(1);
  await expect.element(control).toHaveFocus();
  finish(false);
  await expect.element(control).toBeEnabled();
  await expect.element(control).toHaveFocus();
});
