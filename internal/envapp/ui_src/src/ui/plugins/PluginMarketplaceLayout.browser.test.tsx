import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { PluginCenterView } from './PluginCenterView';
import { OFFICIAL_PLUGIN_CATALOG_SEED } from './officialPluginCatalog.test-fixture';
import type { PluginInventoryItem } from './pluginTypes';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY);
  document.documentElement.classList.remove('light', 'dark');
});

const catalog = OFFICIAL_PLUGIN_CATALOG_SEED[0]!;
function item(total?: number): PluginInventoryItem {
  return {
    inventoryKey: 'catalog:metrics', pluginID: catalog.pluginID, displayName: 'Metrics',
    description: 'Explore system health and resource usage across your connected environments.',
    publisher: 'Floegence', iconFallback: 'generic', category: 'infrastructure',
    searchKeywords: [], lifecycleState: 'not_installed', sourceKind: 'official', pinned: false,
    officialCatalog: { ...catalog, displayName: 'Metrics',
      description: 'Explore system health and resource usage across your connected environments.',
      publisher: 'Floegence', adoption: total === undefined ? undefined : { total, recent: 42, started_at: 1, sampled_at: Date.now() } },
  };
}

it('groups identity on two lines and keeps compact sorting beside search', async () => {
  await page.viewport(390, 850);
  const host = document.createElement('div');
  host.style.cssText = 'height:100vh;width:100%;min-width:0';
  document.body.append(host);
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginCenterView projection={{ items: [item(123456)] }}
    loading={false} canManagePlugins canOpenPluginSurfaces onRefresh={() => {}} onCommand={() => {}} />
  </I18nProvider></FloeConfigProvider>, host);
  const card = host.querySelector<HTMLElement>('[data-plugin-directory-card]')!;
  const name = [...card.querySelectorAll<HTMLElement>('[title]')].find(element => element.title === 'Metrics')!;
  const source = [...card.querySelectorAll<HTMLElement>('span')].find(element => element.textContent === 'Official')!;
  expect(Math.abs(name.getBoundingClientRect().top - source.getBoundingClientRect().top)).toBeLessThan(6);
  const search = host.querySelector('[data-plugin-center-search]')!.getBoundingClientRect();
  const sort = host.querySelector('[data-market-sort]')!.getBoundingClientRect();
  expect(Math.abs(search.top - sort.top)).toBeLessThan(2);
});

it('retains the card while actions use the latest immutable inventory revision', async () => {
  await page.viewport(390, 850);
  const host = document.createElement('div');
  host.style.height = '850px';
  document.body.append(host);
  const original: PluginInventoryItem = Object.freeze({ ...item(), officialCatalog: undefined,
    inventoryKey: 'instance:metrics', pluginInstanceID: 'metrics', lifecycleState: 'disabled', managementRevision: 1 });
  const [items, setItems] = createSignal([original]);
  const onCommand = vi.fn();
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginCenterView projection={{ items: items() }}
    loading={false} canManagePlugins canOpenPluginSurfaces onRefresh={() => {}} onCommand={onCommand} />
  </I18nProvider></FloeConfigProvider>, host);
  const card = host.querySelector('[data-plugin-directory-card]')!;
  setItems([Object.freeze({ ...original, managementRevision: 8, version: '2.0.0' })]);
  await expect.poll(() => card.textContent).toContain('v2.0.0');
  expect(host.querySelector('[data-plugin-directory-card]')).toBe(card);
  expect(original.managementRevision).toBe(1);
  expect(original.version).toBeUndefined();
  await page.getByRole('button', { name: 'Enable', exact: true }).click();
  expect(onCommand).toHaveBeenCalledWith({ type: 'enable', pluginInstanceID: 'metrics', expectedManagementRevision: 8 }, expect.any(AbortSignal));
});

for (const fixture of [
  { width: 320, theme: 'light', locale: 'en-US' },
  { width: 390, theme: 'dark', locale: 'zh-CN' },
  { width: 768, theme: 'light', locale: 'de-DE' },
  { width: 1440, theme: 'dark', locale: 'en-US' },
]) it(`keeps a composed marketplace at ${fixture.width}px in ${fixture.locale}`, async () => {
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, fixture.locale);
  document.documentElement.classList.add(fixture.theme);
  await page.viewport(fixture.width, 850);
  const host = document.createElement('div');
  host.style.cssText = 'height:100vh;width:100%;min-width:0';
  document.body.append(host);
  const [items, setItems] = createSignal([item()]);
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginCenterView projection={{ items: items() }}
    loading={false} canManagePlugins canOpenPluginSurfaces onRefresh={() => {}} onCommand={() => {}} />
  </I18nProvider></FloeConfigProvider>, host);
  await expect.poll(() => host.querySelector('[data-plugin-directory-card]')).not.toBeNull();
  await Promise.all(host.getAnimations({ subtree: true }).map(animation => animation.finished));
  let card = host.querySelector<HTMLElement>('[data-plugin-directory-card]')!;
  const primary = card.querySelector<HTMLElement>('[data-plugin-center-install]')!;
  primary.focus({ preventScroll: true });
  const before = primary.getBoundingClientRect();
  setItems([item(123456789)]);
  await expect.poll(() => host.querySelector('[data-market-adoption]')?.getAttribute('title')).toContain('123');
  await Promise.all(host.getAnimations({ subtree: true }).map(animation => animation.finished));
  card = host.querySelector<HTMLElement>('[data-plugin-directory-card]')!;
  const refreshedPrimary = card.querySelector<HTMLElement>('[data-plugin-center-install]')!;
  expect(refreshedPrimary).toBe(primary);
  expect(document.activeElement).toBe(primary);
  expect(refreshedPrimary.getBoundingClientRect().top).toBe(before.top);
  const toolbar = host.querySelector<HTMLElement>('[data-plugin-center-toolbar]')!;
  const list = host.querySelector<HTMLElement>('[data-plugin-center-list]')!;
  expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
  expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
  const identity = card.querySelector<HTMLElement>('[data-plugin-card-identity]')!;
  const description = card.querySelector<HTMLElement>('[data-plugin-card-description]')!;
  const metrics = card.querySelector<HTMLElement>('[data-plugin-card-metadata]')!;
  expect(identity.getBoundingClientRect().bottom).toBeLessThanOrEqual(description.getBoundingClientRect().top);
  expect(description.getBoundingClientRect().bottom).toBeLessThanOrEqual(metrics.getBoundingClientRect().top);
  expect(metrics.getBoundingClientRect().bottom).toBeLessThanOrEqual(refreshedPrimary.getBoundingClientRect().top);
  if (fixture.width < 544) {
    const add = host.querySelector<HTMLElement>('.plugin-center-add-trigger')!;
    expect(add.getBoundingClientRect().height).toBeLessThanOrEqual(80);
    expect(description.getBoundingClientRect().height).toBeGreaterThan(20);
  }
  await expect.poll(() => getComputedStyle(host.querySelector('[data-plugin-center-view]')!).opacity).toBe('1');
  await page.screenshot({ path: `__screenshots__/marketplace-refined-${fixture.width}-${fixture.theme}-${fixture.locale}.png` });
});
