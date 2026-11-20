import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { I18nProvider, SUPPORTED_LOCALES } from '../i18n';
import { createTestI18nHelpers } from '../i18n/locales/testDictionaries';
import { pluginCategoryLabel } from './pluginCategory';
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
    loading={false} canManagePlugins canOpenPluginSurfaces onClose={() => {}} onCreatePlugin={() => {}} onOpenDrafts={() => {}} onRefresh={() => {}} onCommand={() => {}} />
  </I18nProvider></FloeConfigProvider>, host);
  const card = host.querySelector<HTMLElement>('[data-plugin-directory-card]')!;
  const name = [...card.querySelectorAll<HTMLElement>('[title]')].find(element => element.title === 'Metrics')!;
  const source = [...card.querySelectorAll<HTMLElement>('span')].find(element => element.textContent === 'Official')!;
  expect(Math.abs(name.getBoundingClientRect().top - source.getBoundingClientRect().top)).toBeLessThan(6);
  const search = host.querySelector('[data-plugin-center-search]')!.getBoundingClientRect();
  const sort = host.querySelector('[data-market-sort]')!.getBoundingClientRect();
  expect(Math.abs(search.top - sort.top)).toBeLessThan(2);
});

it('shows directory cards without stagger or fading on first inventory and tab entry', async () => {
  await page.viewport(1920, 900);
  const host = document.createElement('div');
  document.body.append(host);
  const [items, setItems] = createSignal<PluginInventoryItem[]>([]);
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginCenterView projection={{ items: items() }}
    loading={!items().length} canManagePlugins canOpenPluginSurfaces onRefresh={() => {}} onCommand={() => {}} />
  </I18nProvider></FloeConfigProvider>, host);
  const installed = Array.from({ length: 7 }, (_, index): PluginInventoryItem => ({
    ...item(), inventoryKey: `instance:${index}`, pluginID: `plugin-${index}`, pluginInstanceID: `instance-${index}`,
    displayName: `Plugin ${index}`, officialCatalog: undefined, lifecycleState: index === 0 ? 'update_available' : 'enabled',
  }));
  const expectReadyCards = (count: number) => {
    const cards = host.querySelectorAll('[data-plugin-directory-card]');
    expect(cards).toHaveLength(count);
    for (const card of cards) {
      const style = getComputedStyle(card);
      expect(style.animationName).toBe('none');
      expect(style.opacity).toBe('1');
      expect(style.transform).toBe('none');
    }
  };
  setItems([...installed, item()]);
  expectReadyCards(7);
  for (const [name, count] of [[/Discover/, 1], [/Updates/, 1], [/Installed/, 7]] as const) {
    await page.getByRole('tab', { name }).click();
    await expect.element(page.getByRole('tabpanel', { name })).toBeVisible();
    expectReadyCards(count);
  }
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
  { width: 1024, theme: 'light', locale: 'zh-TW' },
  { width: 1024, theme: 'dark', locale: 'de-DE' },
] as const) it(`keeps a composed marketplace at ${fixture.width}px in ${fixture.locale}`, async () => {
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, fixture.locale);
  document.documentElement.classList.add(fixture.theme);
  await page.viewport(fixture.width, 850);
  const host = document.createElement('div');
  host.style.cssText = 'height:100vh;width:100%;min-width:0';
  document.body.append(host);
  const [items, setItems] = createSignal([item()]);
  const [loading, setLoading] = createSignal(false);
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginCenterView projection={{ items: items() }}
    loading={loading()} canManagePlugins canOpenPluginSurfaces returnLabel={createTestI18nHelpers(fixture.locale).t('uiCopy.plugin.backToWorkbench')} onClose={() => {}} onCreatePlugin={() => {}} onOpenDrafts={() => {}} onRefresh={() => {}} onCommand={() => {}} />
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
  const geometry = () => [
    '[data-plugin-center-toolbar-primary]', '[data-plugin-center-toolbar-secondary]',
    '[data-plugin-center-shell]', '[data-plugin-center-search]',
  ].map(selector => {
    const rect = host.querySelector(selector)!.getBoundingClientRect();
    return { top: rect.top, height: rect.height };
  });
  expect(host.querySelector('[data-plugin-center-search]')!.getBoundingClientRect().width).toBeGreaterThanOrEqual(180);
  const back = host.querySelector<HTMLElement>('[data-plugin-center-close]')!;
  expect(back.textContent).toContain(createTestI18nHelpers(fixture.locale).t('uiCopy.plugin.backToWorkbench'));
  expect(back.scrollWidth).toBeLessThanOrEqual(back.clientWidth);
  expect(back.getBoundingClientRect().bottom).toBeLessThanOrEqual(host.querySelector('[data-plugin-center-search]')!.getBoundingClientRect().top);
  if (fixture.width < 1024) expect(back.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  const initialGeometry = geometry();
  setLoading(true);
  await expect.poll(() => host.querySelector('[data-plugin-center-refresh]')!.getAttribute('aria-busy')).toBe('true');
  expect(geometry()).toEqual(initialGeometry);
  setLoading(false);
  const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  const sortingTrigger = host.querySelector('[data-market-sort]')!.closest<HTMLElement>('[role=button], button')!;
  sortingTrigger.click();
  await expect.poll(() => document.querySelector('[role=menu]')).not.toBeNull();
  for (const index of [1, 2, 0, 2, 1, 0]) {
    tabs[index]!.click();
    await expect.poll(() => tabs[index]!.getAttribute('aria-selected')).toBe('true');
    await expect.poll(() => host.querySelector('[data-plugin-center-shell]')!.getAttribute('aria-labelledby')).toBe(tabs[index]!.id);
    expect(geometry()).toEqual(initialGeometry);
    await expect.poll(() => document.querySelector('[role=menu]')).toBeNull();
    expect(getComputedStyle(host.querySelector('[data-market-sort]')!).visibility).toBe(index === 0 ? 'visible' : 'hidden');
    if (index !== 0) {
      sortingTrigger.focus();
      expect(document.activeElement).not.toBe(sortingTrigger);
    }
  }
  card = host.querySelector<HTMLElement>('[data-plugin-directory-card]')!;
  const identity = card.querySelector<HTMLElement>('[data-plugin-card-identity]')!;
  const description = card.querySelector<HTMLElement>('[data-plugin-card-description]')!;
  const metrics = card.querySelector<HTMLElement>('[data-plugin-card-metadata]')!;
  expect(identity.getBoundingClientRect().bottom).toBeLessThanOrEqual(description.getBoundingClientRect().top);
  expect(description.getBoundingClientRect().bottom).toBeLessThanOrEqual(metrics.getBoundingClientRect().top);
  expect(metrics.getBoundingClientRect().bottom).toBeLessThanOrEqual(card.querySelector('[data-plugin-center-install]')!.getBoundingClientRect().top);
  if (fixture.width < 544) {
    const add = host.querySelector<HTMLElement>('.plugin-center-add-trigger')!;
    expect(add.getBoundingClientRect().height).toBeLessThanOrEqual(80);
    expect(description.getBoundingClientRect().height).toBeGreaterThan(20);
  }
  await expect.poll(() => getComputedStyle(host.querySelector('[data-plugin-center-view]')!).opacity).toBe('1');
  await page.screenshot({ path: `__screenshots__/marketplace-refined-${fixture.width}-${fixture.theme}-${fixture.locale}.png` });
});

for (const width of [390, 768, 1440]) it(`filters author categories without moving content at ${width}px`, async () => {
  await page.viewport(width, 850);
  const host = document.createElement('div');
  host.style.cssText = 'height:100vh;width:100%;min-width:0';
  document.body.append(host);
  const first = { ...item(), inventoryKey: 'catalog:data', pluginID: 'data', displayName: 'Data plugin', category: 'data' as const,
    officialCatalog: { ...catalog, pluginID: 'data', displayName: 'Data plugin', presentation: undefined } };
  const second = { ...item(), inventoryKey: 'catalog:productivity', pluginID: 'productivity', displayName: 'Productivity plugin', category: 'productivity' as const,
    sourceKind: 'community' as const, officialCatalog: { ...catalog, sourceKind: 'community' as const, pluginID: 'productivity', displayName: 'Productivity plugin', presentation: undefined } };
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginCenterView projection={{ items: [first, second] }}
    loading={false} canManagePlugins canOpenPluginSurfaces onClose={() => {}} onCreatePlugin={() => {}} onOpenDrafts={() => {}} onRefresh={() => {}} onCommand={() => {}} />
  </I18nProvider></FloeConfigProvider>, host);
  await Promise.all(host.getAnimations({ subtree: true }).map(animation => animation.finished));
  const contentTop = host.querySelector('[data-plugin-center-shell]')!.getBoundingClientRect().top;
  if (width < 1024) {
    await page.getByRole('button', { name: 'Filter plugins', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Plugin categories: All', exact: true }).click();
  } else {
    (host.querySelector('[data-plugin-center-filter="category"]') as HTMLElement).click();
  }
  await page.getByRole('menuitem', { name: 'Data', exact: true }).click();
  await expect.poll(() => host.querySelectorAll('[data-plugin-directory-card]').length).toBe(1);
  expect(host.querySelector('[data-plugin-directory-card]')!.textContent).toContain('Data plugin');
  expect(host.querySelector('[data-plugin-center-shell]')!.getBoundingClientRect().top).toBe(contentTop);
  if (width < 1024) {
    await page.getByRole('button', { name: 'Filter plugins', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Clear filters', exact: true }).click();
  } else {
    (host.querySelector('[data-plugin-center-clear-filters]') as HTMLButtonElement).click();
  }
  await expect.poll(() => host.querySelectorAll('[data-plugin-directory-card]').length).toBe(2);
});

const everydayCategories = ['games', 'lifestyle', 'health', 'education', 'finance', 'media'] as const;
for (const fixture of [
  ...SUPPORTED_LOCALES.map(locale => ({ width: 320, height: 568, locale })),
  { width: 390, height: 660, locale: 'zh-CN' as const },
  { width: 1440, height: 850, locale: 'de-DE' as const },
]) it(`finds everyday categories in discovery and installed plugins at ${fixture.width}px in ${fixture.locale}`, async () => {
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, fixture.locale);
  const i18n = createTestI18nHelpers(fixture.locale);
  await page.viewport(fixture.width, fixture.height);
  const host = document.createElement('div');
  host.style.cssText = 'height:100vh;width:100%;min-width:0';
  document.body.append(host);
  const items = everydayCategories.flatMap(category => {
    const entries: PluginInventoryItem[] = (['official', 'community'] as const).map(sourceKind => {
      const pluginID = `${sourceKind}-${category}`;
      return { ...item(), pluginID, inventoryKey: `catalog:${pluginID}`, category, sourceKind, displayName: pluginID,
        officialCatalog: { ...catalog, pluginID, sourceKind, displayName: pluginID, presentation: undefined } };
    });
    const installedID = `installed-${category}`;
    entries.push({ ...item(), category, inventoryKey: installedID, pluginID: installedID, pluginInstanceID: installedID,
      displayName: installedID, lifecycleState: 'enabled', officialCatalog: undefined });
    return entries;
  });
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginCenterView projection={{ items }}
    returnLabel={i18n.t('uiCopy.plugin.backToWorkbench')}
    loading={false} canManagePlugins canOpenPluginSurfaces onClose={() => {}} onCreatePlugin={() => {}}
    onOpenDrafts={() => {}} onRefresh={() => {}} onCommand={() => {}} />
  </I18nProvider></FloeConfigProvider>, host);
  await expect.poll(() => host.querySelector('[data-plugin-center-shell]')).not.toBeNull();
  await Promise.all(host.getAnimations({ subtree: true }).map(animation => animation.finished));
  const geometry = () => ['[data-plugin-center-toolbar]', '[data-plugin-center-shell]'].map(selector => {
    const rect = host.querySelector(selector)!.getBoundingClientRect();
    return { top: rect.top, height: rect.height };
  });
  const back = host.querySelector<HTMLElement>('[data-plugin-center-close]')!;
  expect(back.textContent).toContain(createTestI18nHelpers(fixture.locale).t('uiCopy.plugin.backToWorkbench'));
  expect(back.scrollWidth).toBeLessThanOrEqual(back.clientWidth);
  expect(back.getBoundingClientRect().bottom).toBeLessThanOrEqual(host.querySelector('[data-plugin-center-search]')!.getBoundingClientRect().top);
  if (fixture.width < 1024) expect(back.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  const initialGeometry = geometry();
  const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  let selected = i18n.t('uiCopy.plugin.categoryAll');
  for (const category of everydayCategories) {
    if (fixture.width < 1024) {
      await page.getByRole('button', { name: i18n.t('uiCopy.plugin.filterPlugins'), exact: true }).click();
      await page.getByRole('menuitem', { name: i18n.t('uiCopy.plugin.filterSelection', {
        dimension: i18n.t('uiCopy.plugin.categories'), value: selected,
      }), exact: true }).click();
    } else {
      (host.querySelector('[data-plugin-center-filter="category"]') as HTMLElement).click();
    }
    selected = pluginCategoryLabel(category, i18n);
    await expect.poll(() => document.querySelectorAll('[role=menuitem]').length).toBeGreaterThanOrEqual(14);
    await Promise.allSettled(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
    for (const menu of document.querySelectorAll<HTMLElement>('[role=menu]')) {
      const rect = menu.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(fixture.width);
      expect(rect.top).toBeGreaterThanOrEqual(0);
      expect(rect.bottom).toBeLessThanOrEqual(fixture.height);
    }
    if (category === 'games') {
      page.getByRole('menuitem', { name: selected, exact: true }).element().scrollIntoView({ block: 'nearest' });
      await page.screenshot({ path: `__screenshots__/everyday-category-menu-${fixture.width}-${fixture.locale}.png` });
    }
    await page.getByRole('menuitem', { name: selected, exact: true }).click();
    for (const tabIndex of [0, 1]) {
      tabs[tabIndex]!.click();
      await expect.poll(() => host.querySelectorAll('[data-plugin-directory-card]').length).toBe(tabIndex === 0 ? 2 : 1);
      for (const card of host.querySelectorAll('[data-plugin-directory-card]')) expect(card.textContent).toContain(`-${category}`);
      expect(geometry()).toEqual(initialGeometry);
    }
  }
  if (fixture.width < 1024) {
    await page.getByRole('button', { name: i18n.t('uiCopy.plugin.filterPlugins'), exact: true }).click();
    await page.getByRole('menuitem', { name: i18n.t('uiCopy.plugin.clearFilters'), exact: true }).click();
  } else {
    (host.querySelector('[data-plugin-center-clear-filters]') as HTMLButtonElement).click();
  }
  await page.getByRole('searchbox').fill(pluginCategoryLabel('games', i18n));
  for (const tabIndex of [0, 1]) {
    tabs[tabIndex]!.click();
    await expect.poll(() => host.querySelectorAll('[data-plugin-directory-card]').length).toBe(tabIndex === 0 ? 2 : 1);
    for (const card of host.querySelectorAll('[data-plugin-directory-card]')) expect(card.textContent).toContain('-games');
    expect(geometry()).toEqual(initialGeometry);
  }
  await page.screenshot({ path: `__screenshots__/everyday-categories-${fixture.width}-${fixture.locale}.png` });
});
