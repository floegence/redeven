import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { MarketAdoption, MarketSortControl } from './MarketAdoption';
import { ServiceTemplateIdentity, type ServiceTemplatePresentation } from '../pages/ServiceTemplateCatalog';
import { PluginCenterView } from '../plugins/PluginCenterView';
import { OFFICIAL_PLUGIN_CATALOG_SEED } from '../plugins/officialPluginCatalog.test-fixture';
import { type AdoptionCount, type MarketSort } from './adoption';
import type { PluginInventoryItem } from '../plugins/pluginTypes';
let dispose: (()=>void)|undefined;
afterEach(()=>{dispose?.();document.body.replaceChildren()});
for (const width of [320,390,768,1440]) it(`keeps statistics and controls stable at ${width}px`,async()=>{
 await page.viewport(width,900);const host=document.createElement('div');document.body.append(host);
 const [value,setValue]=createSignal<AdoptionCount>();const [sort,setSort]=createSignal<MarketSort>('popular');
 dispose=render(()=><I18nProvider><div style={{width:'100%',padding:'16px'}}><MarketSortControl value={sort()} onChange={setSort}/><div><MarketAdoption kind="template" value={value()}/></div><button data-below>Deploy</button></div></I18nProvider>,host);
 const before=host.querySelector('[data-below]')!.getBoundingClientRect();setValue({total:123456789,recent:2000,started_at:1,sampled_at:Date.now()});
 await expect.poll(()=>host.querySelector('[data-market-adoption]')?.textContent).toContain('deployments');
 expect(host.querySelector('[data-below]')!.getBoundingClientRect().top).toBe(before.top);
 expect(host.scrollWidth).toBeLessThanOrEqual(width);
 await page.getByRole('button',{name:'Sort',exact:true}).click();await page.getByText('Total adoption',{exact:true}).click();expect(sort()).toBe('total');
});
for (const width of [320,390,768,1440]) it(`renders ranked plugin cards without overlapping toolbar at ${width}px`,async()=>{
 await page.viewport(width,900);const host=document.createElement('div');host.style.height='850px';document.body.append(host);
 const catalog=OFFICIAL_PLUGIN_CATALOG_SEED[0]!;const item:PluginInventoryItem={inventoryKey:'catalog:test',pluginID:catalog.pluginID,displayName:catalog.displayName,description:catalog.description,publisher:catalog.publisher,iconFallback:'generic',category:'infrastructure',searchKeywords:[],lifecycleState:'not_installed',sourceKind:'official',pinned:false,officialCatalog:{...catalog,adoption:{total:123456,recent:321,started_at:1,sampled_at:Date.now()}}};
 dispose=render(()=><I18nProvider><PluginCenterView projection={{items:[item]}} loading={false} canManagePlugins canOpenPluginSurfaces onRefresh={()=>{}} onCommand={()=>{}} /></I18nProvider>,host);
 const discover=page.getByRole('tab',{name:/Discover/});await discover.click();await expect.element(page.getByRole('button',{name:'Sort',exact:true})).toBeVisible();
 const sorting=host.querySelector('[data-market-sort]')!.getBoundingClientRect(),search=host.querySelector('[data-plugin-center-search]')!.getBoundingClientRect();
 expect(sorting.right).toBeLessThanOrEqual(width+1);expect(search.right).toBeLessThanOrEqual(width+1);
 const overlap=Math.min(sorting.right,search.right)-Math.max(sorting.left,search.left)>1&&Math.min(sorting.bottom,search.bottom)-Math.max(sorting.top,search.top)>1;expect(overlap).toBe(false);
 await page.screenshot({path:`__screenshots__/adoption-plugin-${width}.png`});
});

for (const width of [320, 390, 768, 1440]) it(`preserves template row geometry when evidence arrives at ${width}px`, async () => {
  await page.viewport(width, 900);
  const host = document.createElement('div');
  document.body.append(host);
  const [adoption, setAdoption] = createSignal<AdoptionCount>();
  const template: ServiceTemplatePresentation = {
    id: 'template-a', name: 'A service with a long descriptive name', description: 'Service', source: 'git',
    marketplace: true, classification: 'official', kind: 'compose', deploymentLabel: 'Docker Compose',
    defaultReleaseLabel: '1.20.345', revision: 1, developerPreview: false, available: true,
    installed: false, duplicateable: true, editable: false,
  };
  dispose = render(() => <I18nProvider><div style={{ padding: '16px', width: '100%' }}>
    <ServiceTemplateIdentity template={{ ...template, adoption: adoption() }} compact />
    <button data-below>Deploy</button>
  </div></I18nProvider>, host);
  const before = host.querySelector('[data-below]')!.getBoundingClientRect();
  for (const total of [1, 999999999]) {
    setAdoption({ total, recent: 1, started_at: 1, sampled_at: Date.now() });
    await expect.poll(() => host.querySelector('[data-market-adoption]')?.textContent).toContain('deployments');
    expect(host.querySelector('[data-below]')!.getBoundingClientRect().top).toBe(before.top);
    expect(host.scrollWidth).toBeLessThanOrEqual(width);
  }
  await page.screenshot({ path: `__screenshots__/adoption-template-${width}.png` });
});

it('ranks official and community cards together while passive evidence preserves pointer targets', async () => {
  await page.viewport(1440, 900);
  const host = document.createElement('div');
  host.style.height = '850px';
  document.body.append(host);
  const catalog = OFFICIAL_PLUGIN_CATALOG_SEED[0]!;
  const item = (id: string, sourceKind: 'official' | 'community', total: number, recent: number): PluginInventoryItem => ({
    inventoryKey: id, pluginID: id, displayName: 'Same name', description: catalog.description,
    publisher: catalog.publisher, iconFallback: 'generic', category: 'infrastructure', searchKeywords: [],
    lifecycleState: 'not_installed', sourceKind, pinned: false,
    officialCatalog: { ...catalog, pluginID: id, sourceKind, adoption: { total, recent, started_at: 1, sampled_at: Date.now() } },
  });
  const [items, setItems] = createSignal([item('official:a', 'official', 100, 1), item('community:b', 'community', 10, 8)]);
  dispose = render(() => <I18nProvider><PluginCenterView projection={{ items: items() }} loading={false}
    canManagePlugins canOpenPluginSurfaces onRefresh={() => {}} onCommand={() => {}} /></I18nProvider>, host);
  await page.getByRole('tab', { name: /Discover/ }).click();
  const order = () => [...host.querySelectorAll('[data-plugin-directory-card]')].map(el => el.getAttribute('data-plugin-directory-card'));
  expect(order()).toEqual(['community:b', 'official:a']);
  setItems([item('official:a', 'official', 200, 99), item('community:b', 'community', 10, 8)]);
  await expect.poll(() => host.querySelector('[data-plugin-directory-card="official:a"] [data-market-adoption]')?.textContent).toContain('200');
  expect(order()).toEqual(['community:b', 'official:a']);
  await page.getByRole('button', { name: 'Sort', exact: true }).click();
  await page.getByText('Total adoption', { exact: true }).click();
  expect(order()).toEqual(['official:a', 'community:b']);
});
