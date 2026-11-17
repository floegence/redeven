import { toRenderVersion } from '../../../../tessiven_ui/src/presentation';
import '../index.css';
import '../../../../tessiven_ui/src/tessiven.css';
import { render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TessivenGraph } from '../../../../tessiven_ui/src/TessivenGraph';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import { sharedHostsVersion } from './tessiven-shared-hosts.fixture';
import type { Version } from '../../../../tessiven_ui/src/types';

let host: HTMLDivElement;
let dispose: (() => void) | undefined;
function mount(transformed = false, version: Version = sharedHostsVersion(), locate?: string) {
  host = document.createElement('div');
  host.className = 'tessiven';
  host.style.cssText = `width:1250px;height:740px;position:relative;${transformed ? 'transform:scale(.8);transform-origin:top left' : ''}`;
  document.body.append(host);
  if (transformed) {
    host.setAttribute('data-floe-surface-portal-layer','true');
    host.setAttribute('data-floe-dialog-surface-host','true');
  }
  const ask = vi.fn(), inspect = vi.fn();
  dispose = render(() => <TessivenGraph version={toRenderVersion(version)} historical={false} t={tessivenText('en-US')} onAsk={ask} onInspect={inspect} locate={locate} />, host);
  return { ask, inspect };
}
afterEach(() => { dispose?.(); host?.remove(); document.documentElement.removeAttribute('style'); document.documentElement.classList.remove('dark'); });
const frames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const media = commands as unknown as { emulateMediaPreferences: (preferences: { forcedColors?: 'active' | 'none'; reducedMotion?: 'reduce' | 'no-preference' }) => Promise<void> };
function applyTheme(preset: (typeof builtInShellThemePresets)[number]) {
  document.documentElement.removeAttribute('style');
  document.documentElement.classList.toggle('dark',preset.mode === 'dark');
  for (const [name,value] of Object.entries(preset.semanticTokens ?? {})) if (value) document.documentElement.style.setProperty(name,value);
}

describe('shared host canvas interactions', () => {
  it('shows a co-located call inside its host with exact relation details and Flower context', async () => {
    await page.viewport(1300, 800);
    const version = sharedHostsVersion();
    version.document.nodes = version.document.nodes!.slice(0, 1);
    version.document.instances = version.document.instances!.filter(instance => instance.nodeRef === 'node-1');
    version.document.groups = [{ id: 'hdfs', name: 'Core services', nodeRefs: ['node-1'], instanceRefs: ['nn-1', 'zk-1'] }];
    version.document.presentation = { initiallyExpanded: ['hdfs'] };
    const { ask } = mount(false, version);
    await expect.poll(() => host.querySelectorAll('.tessiven-local-relation').length).toBe(1);
    expect(host.querySelectorAll('.floe-graph__edge')).toHaveLength(0);
    const row = host.querySelector<HTMLElement>('.tessiven-local-relation')!;
    expect(row.closest('.tessiven-node')).not.toBeNull();
    expect(row.textContent).toContain('NameNode');
    expect(row.textContent).toContain('ZooKeeper');
    expect(row.closest('.tessiven-local-relations')?.querySelector('h3')?.textContent).toBe('Service calls / access');
    expect(parseFloat(getComputedStyle(row.closest('.tessiven-local-relations')!).borderTopWidth)).toBeGreaterThan(0);
    expect(host.querySelector('.tessiven-service-link-preview')).toBeNull();
    await userEvent.hover(row);
    await expect.poll(() => host.querySelectorAll('.tessiven-service-link-preview path[data-relation-id="nn-zk"]').length).toBe(1);
    expect(host.querySelector('.tessiven-popup')).toBeNull();
    expect([...host.querySelectorAll('.tessiven-service[data-relation-endpoint]')].map(service => service.getAttribute('data-service-id'))).toEqual(['nn', 'zookeeper']);
    await userEvent.hover(page.getByRole('button', { name: 'Fit canvas', exact: true }));
    await expect.poll(() => host.querySelector('.tessiven-service-link-preview')).toBeNull();
    for (const theme of builtInShellThemePresets) {
      applyTheme(theme);
      await frames();
      const bounds = row.closest('.tessiven-node')!.getBoundingClientRect();
      expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(bounds.bottom - 5);
      await userEvent.click(row);
      await expect.element(page.getByRole('dialog', { name: 'Details' })).toBeVisible();
      expect(document.querySelector('.tessiven-detail-object > code')?.textContent).toBe('nn-zk');
      expect(document.querySelector('.tessiven-ask-flower-mark svg')).not.toBeNull();
      await page.screenshot({ path: `../../.vitest-attachments/local-call-${theme.name}.png` });
      await page.getByRole('button', { name: 'Close', exact: true }).click();
    }
    await userEvent.click(row);
    await page.getByRole('button', { name: 'Ask Flower', exact: true }).click();
    expect(ask).toHaveBeenCalledWith({ canvas_id: 'hadoop', version_id: 3, object_refs: ['nn-zk'] });
    await page.getByRole('button', { name: 'Collapse group', exact: true }).click();
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(0);
    expect(host.querySelector('.tessiven-local-relation')).toBeNull();
    await userEvent.click(host.querySelector<HTMLElement>('.tessiven-pool-relations')!);
    await userEvent.click(document.querySelector<HTMLElement>('[data-summary-key]')!);
    expect(document.querySelector('[data-exact-relation-id="nn-zk"]')).not.toBeNull();

  });

  it.each([false, true])('previews exact instance endpoints around intervening services in a projected card: %s', async transformed => {
    await page.viewport(1300, 800);
    const version = sharedHostsVersion();
    version.document.nodes = version.document.nodes!.slice(0, 1);
    version.document.groups = [{ id: 'core', name: 'Core services', nodeRefs: ['node-1'] }];
    version.document.instances = version.document.instances!.filter(instance => instance.nodeRef === 'node-1');
    version.document.services!.push({ id: 'worker', name: 'Background worker', kind: 'worker' });
    version.document.instances.splice(1, 0, { id: 'worker-1', nodeRef: 'node-1', serviceRef: 'worker', role: 'standalone' });
    version.document.relations = [
      { id: 'nn-zk', from: 'nn-1', to: 'zk-1', kind: 'accesses', evidenceRefs: ['design'] },
      { id: 'zk-nn', from: 'zk-1', to: 'nn-1', kind: 'calls', evidenceRefs: ['design'] },
    ];
    version.document.presentation = { initiallyExpanded: ['core'] };
    mount(transformed, version);
    await expect.poll(() => host.querySelectorAll('.tessiven-local-relation').length).toBe(2);
    const preview = async (id: string) => {
      await userEvent.hover(page.elementLocator(host.querySelector(`[data-relation-id="${id}"]`)!));
      await expect.poll(() => host.querySelector(`.tessiven-service-link-preview path[data-relation-id="${id}"]`)).not.toBeNull();
      const line = host.querySelector<SVGPathElement>(`.tessiven-service-link-preview path[data-relation-id="${id}"]`)!;
      const from = host.querySelector<HTMLElement>('.tessiven-service[data-relation-endpoint="source"]')!;
      const to = host.querySelector<HTMLElement>('.tessiven-service[data-relation-endpoint="target"]')!;
      const start = line.getPointAtLength(0), end = line.getPointAtLength(line.getTotalLength());
      expect(start.x).toBeCloseTo(from.offsetLeft); expect(start.y).toBeCloseTo(from.offsetTop + from.offsetHeight / 2);
      expect(end.x).toBeCloseTo(to.offsetLeft); expect(end.y).toBeCloseTo(to.offsetTop + to.offsetHeight / 2);
      expect(from.offsetLeft).toBe(0);
      expect(from.offsetWidth).toBe(from.parentElement!.clientWidth);
      expect(getComputedStyle(from.closest('.tessiven-node') ?? from.closest('.tessiven-group')!).overflow).toBe('visible');
      expect(getComputedStyle(line.closest('svg')!).overflow).toBe('visible');
      expect(line.getBBox().x).toBeLessThanOrEqual(-20);
      let outsideInventory = false;
      for (let distance = 0; distance <= line.getTotalLength(); distance += 2) {
        const point = line.getPointAtLength(distance);
        expect(point.x).toBeLessThanOrEqual(from.offsetLeft);
        outsideInventory ||= point.x < 0;
      }
      expect(outsideInventory).toBe(true);
      expect(host.querySelectorAll('.tessiven-service[data-relation-endpoint]')).toHaveLength(2);
      expect(host.querySelector('.tessiven-popup')).toBeNull();
      expect(host.querySelector('[role="alert"]')).toBeNull();
    };
    for (const theme of builtInShellThemePresets.filter(theme => ['porcelain-light', 'porcelain-dark', 'classic-light', 'classic-dark'].includes(theme.name))) {
      applyTheme(theme);
      await preview('nn-zk');
      await page.screenshot({ path: `../../.vitest-attachments/local-link-${theme.name}-${transformed ? 'projected' : 'plain'}.png` });
      await preview('zk-nn');
    }
    await userEvent.hover(page.getByRole('button', { name: 'Fit canvas', exact: true }));
    await expect.poll(() => host.querySelector('.tessiven-service-link-preview')).toBeNull();
    await userEvent.keyboard('{Tab}');
    host.querySelector<HTMLElement>('.tessiven-local-relation[data-relation-id="nn-zk"]')!.focus();
    await expect.poll(() => host.querySelector('.tessiven-service-link-preview')).not.toBeNull();
    host.querySelector<HTMLButtonElement>('.tessiven-canvas-tools button')!.focus();
    await expect.poll(() => host.querySelector('.tessiven-service-link-preview')).toBeNull();
    await page.getByRole('button', { name: 'Collapse group', exact: true }).click();
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(0);
    await userEvent.hover(host.querySelector<HTMLElement>('.tessiven-pool-relations')!);
    expect(host.querySelector('.tessiven-service-link-preview')).toBeNull();
    await page.getByRole('button', { name: 'Expand group', exact: true }).click();
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(1);
    await expect.poll(() => host.querySelector('.tessiven-service-link-preview')).toBeNull();
  });

  it('keeps calls between instances of one service inside the single inventory row', async () => {
    await page.viewport(1300, 800);
    const version = sharedHostsVersion();
    version.document.nodes = version.document.nodes!.slice(0, 1);
    version.document.groups = [{ id: 'core', name: 'Core services', nodeRefs: ['node-1'] }];
    version.document.services = version.document.services!.slice(0, 1);
    version.document.instances = [
      { id: 'nn-1', nodeRef: 'node-1', serviceRef: 'nn', role: 'primary' },
      { id: 'nn-2', nodeRef: 'node-1', serviceRef: 'nn', role: 'replica' },
    ];
    version.document.relations = [{ id: 'replication', from: 'nn-1', to: 'nn-2', kind: 'replicates', evidenceRefs: ['design'] }];
    version.document.presentation = { initiallyExpanded: ['core'] };
    mount(false, version);
    await expect.poll(() => host.querySelectorAll('.tessiven-local-relation').length).toBe(1);
    await userEvent.hover(page.elementLocator(host.querySelector('.tessiven-local-relation')!));
    await expect.poll(() => host.querySelector('.tessiven-service-self-link')).not.toBeNull();
    expect(host.querySelector('.tessiven-service[data-relation-endpoint="both"]')?.getAttribute('data-service-id')).toBe('nn');
    expect(host.querySelector('.tessiven-service-link-preview')).toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await userEvent.hover(page.getByRole('button', { name: 'Fit canvas', exact: true }));
    await expect.poll(() => host.querySelector('.tessiven-service-self-link')).toBeNull();
  });

  it('clears local routes while a cached canvas is hidden and restores measured endpoints on reentry', async () => {
    await page.viewport(1300, 800);
    mount();
    await expect.poll(() => host.querySelectorAll('.tessiven-local-relation').length).toBeGreaterThan(0);
    const row = host.querySelector<HTMLElement>('.tessiven-local-relation')!;
    await userEvent.hover(row);
    await expect.poll(() => host.querySelector('.tessiven-service-link-preview')).not.toBeNull();
    host.style.display = 'none';
    await frames();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('.tessiven-service-link-preview')).toBeNull();
    host.style.display = '';
    await userEvent.hover(page.getByRole('button', { name: 'Fit canvas', exact: true }));
    await userEvent.hover(row);
    await expect.poll(() => host.querySelector('.tessiven-service-link-preview')).not.toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await userEvent.keyboard('{Tab}');
    row.focus();
    await expect.poll(() => row.dataset.active).toBe('true');
    await userEvent.hover(row);
    await userEvent.hover(page.getByRole('button', { name: 'Fit canvas', exact: true }));
    await expect.poll(() => host.querySelector('.tessiven-service-link-preview')).toBeNull();
  });

  it('does not connect a folded service to a different visible row', async () => {
    await page.viewport(1300, 800);
    const version = sharedHostsVersion();
    version.document.nodes = version.document.nodes!.slice(0, 1);
    version.document.groups = [{ id: 'core', name: 'Core services', nodeRefs: ['node-1'] }];
    version.document.services = Array.from({ length: 9 }, (_, i) => ({ id: `service-${i}`, name: `Service ${i}`, kind: 'worker' }));
    version.document.instances = version.document.services.map(service => ({ id: `${service.id}-instance`, nodeRef: 'node-1', serviceRef: service.id, role: 'standalone' }));
    version.document.relations = [{ id: 'call', from: 'service-0', to: 'service-8', kind: 'calls', evidenceRefs: ['design'] }];
    version.document.presentation = { initiallyExpanded: [] };
    mount(false, version);
    await expect.poll(() => host.querySelectorAll('.tessiven-service').length).toBe(4);
    await userEvent.click(host.querySelector<HTMLElement>('.tessiven-more')!);
    expect([...document.querySelectorAll('.tessiven-detail-object > strong')].map(item => item.textContent))
      .toEqual(version.document.services.map(service => service.name));
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await userEvent.hover(page.elementLocator(host.querySelector('.tessiven-pool-relations')!));
    await frames();
    expect(host.querySelector('.tessiven-service-link-preview')).toBeNull();
    expect(host.querySelector('.tessiven-service-self-link')).toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await userEvent.click(host.querySelector<HTMLElement>('.tessiven-pool-relations')!);
    await userEvent.click(document.querySelector<HTMLElement>('[data-summary-key]')!);
    await userEvent.click(document.querySelector<HTMLElement>('[data-exact-relation-id="call"]')!);
    expect(document.querySelector('.tessiven-detail-object > code')?.textContent).toBe('call');
  });

  it('shows full inventories and highlights every appearance without a hover popup', async () => {
    await page.viewport(1300,800);
    mount();
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(5);
    const group = host.querySelector<HTMLElement>('[data-graph-object="hdfs"]')!;
    expect(parseFloat(group.style.width)).toBeGreaterThan(550);
    const copies = [...host.querySelectorAll<HTMLElement>('.tessiven-node[data-node-id="node-1"]')];
    expect(copies).toHaveLength(2);
    for (const copy of copies) expect([...copy.querySelectorAll('.tessiven-service strong')].map(row => row.textContent)).toEqual(['NameNode','ZooKeeper']);
    await userEvent.hover(page.elementLocator(copies[0].querySelector('header')!));
    await expect.poll(() => copies.every(copy => copy.dataset.linked === 'true')).toBe(true);
    expect(host.querySelector('.tessiven-popup')).toBeNull();
    await userEvent.hover(page.getByRole('button',{name:'Fit canvas',exact:true}));
    await expect.poll(() => copies.every(copy => copy.dataset.linked === 'false')).toBe(true);
    copies[1].parentElement!.focus();
    await expect.poll(() => copies.every(copy => copy.dataset.linked === 'true')).toBe(true);
    expect(host.querySelector('.tessiven-popup')).toBeNull();
  });

  it('uses the existing details popup for memberships and canonical Ask context', async () => {
    await page.viewport(1300,800);
    const { ask } = mount(true);
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(5);
    const copy = host.querySelector<HTMLElement>('.tessiven-node[data-node-id="node-1"]')!;
    copy.parentElement!.focus();
    copy.parentElement!.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',bubbles:true}));
    await expect.element(page.getByRole('dialog', { name:'Details' })).toBeVisible();
    const popup = document.querySelector<HTMLElement>('.tessiven-popup')!;
    expect(document.querySelectorAll('.tessiven-popup')).toHaveLength(1);
    expect(popup.closest('[data-floe-surface-portal-layer]')).toBe(host);
    expect(popup.closest('[data-floe-local-interaction-surface="true"]')).not.toBeNull();
    expect(popup.style.position).not.toBe('fixed');
    expect(popup.querySelector('.tessiven-detail-object > code')?.textContent).toBe('node-1');
    expect(popup.querySelectorAll('.tessiven-memberships button')).toHaveLength(2);
    const memberships = popup.querySelector<HTMLElement>('.tessiven-memberships')!;
    expect(memberships.dataset.shared).toBe('true');
    expect(memberships.textContent).toContain('Belongs to multiple groups');
    expect(memberships.querySelector('.tessiven-membership-count')?.textContent).toBe('2');
    expect(copy.querySelector('.tessiven-shared-host')?.textContent).toContain('Shared · 2');
    expect(copy.querySelector('.tessiven-shared-host')?.getAttribute('aria-label')).toBe('Belongs to 2 groups');
    expect(popup.textContent).toContain('conceptual:demo/node-1');
    expect(document.querySelector('.tessiven-ask-flower-mark svg')).not.toBeNull();
    const askButton = popup.querySelector<HTMLElement>('.tessiven-ask-flower')!;
    const flowerMark = popup.querySelector<HTMLElement>('.tessiven-ask-flower-mark')!;
    for (const theme of builtInShellThemePresets) {
      applyTheme(theme);
      const membershipStyle = getComputedStyle(memberships);
      expect(membershipStyle.borderLeftWidth, theme.name).toBe('3px');
      expect(membershipStyle.borderLeftStyle, theme.name).toBe('solid');
      expect(membershipStyle.borderLeftColor, theme.name).not.toBe(getComputedStyle(popup).backgroundColor);
      expect(getComputedStyle(askButton).borderTopWidth, theme.name).toBe('0px');
      expect(getComputedStyle(askButton).backgroundColor, theme.name).not.toBe(getComputedStyle(popup).backgroundColor);
      expect(getComputedStyle(flowerMark).borderTopWidth, theme.name).toBe('0px');
      expect(getComputedStyle(flowerMark).borderRadius, theme.name).toBe('0px');
      expect(getComputedStyle(flowerMark).backgroundColor, theme.name).toBe('rgba(0, 0, 0, 0)');
      if (['porcelain-light', 'porcelain-dark'].includes(theme.name)) {
        await page.screenshot({path: `../../.vitest-attachments/shared-memberships-${theme.name}.png`});
      }
    }
    await page.getByRole('button', {name:'Ask Flower',exact:true}).click();
    expect(ask).toHaveBeenCalledWith({canvas_id:'hadoop',version_id:3,object_refs:['node-1']});
  });

  it('makes group expansion a visible, theme-aware action', async () => {
    await page.viewport(1300, 800);
    const version = sharedHostsVersion();
    version.document.presentation!.initiallyExpanded = [];
    mount(false, version);
    await expect.poll(() => host.querySelectorAll('.tessiven-group').length).toBe(2);
    const group = host.querySelector<HTMLElement>('[data-graph-object="hdfs"] .tessiven-group')!;
    const toggle = group.querySelector<HTMLButtonElement>('.tessiven-group-toggle')!;
    expect(toggle.getAttribute('aria-label')).toBe('Expand group');
    expect(toggle.getAttribute('title')).toBe('Expand group');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    for (const theme of builtInShellThemePresets) {
      applyTheme(theme);
      const style = getComputedStyle(toggle);
      expect(toggle.getBoundingClientRect().height, theme.name).toBeGreaterThanOrEqual(28);
      expect(style.backgroundColor, theme.name).not.toBe(getComputedStyle(group).backgroundColor);
    }
    await userEvent.click(toggle);
    await expect.poll(() => host.querySelector('[data-graph-object="hdfs"] .tessiven-group-toggle')?.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('[data-graph-object="hdfs"] .tessiven-group-toggle')?.getAttribute('aria-label')).toBe('Collapse group');
  });

  it('locates an instance in its own logical group on a shared host', async () => {
    await page.viewport(1300,800);
    const version = sharedHostsVersion();
    version.document.presentation!.initiallyExpanded = [];
    mount(false,version,'zk-1');
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(3);
    expect(host.querySelector('.tessiven-node[data-node-id="node-1"]')?.getAttribute('data-group-id')).toBe('zk');
    await expect.element(page.getByRole('dialog',{name:'Details'})).toBeVisible();
    expect(document.querySelector('.tessiven-detail-object > code')?.textContent).toBe('zk-1');
  });

  it('locates the same host in a collapsed group and restores focus without changing its reference', async () => {
    await page.viewport(1300,800);
    const { ask } = mount(true);
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(5);
    const group = host.querySelector<HTMLElement>('[data-graph-object="zk"]')!;
    await userEvent.click(group.querySelector('button')!);
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(2);
    await page.getByRole('button', {name:'Fit canvas',exact:true}).click();
    await userEvent.click(host.querySelector('.tessiven-node > header strong')!);
    await page.getByRole('button',{name:'Locate in ZooKeeper / Core',exact:true}).click();
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(5);
    expect(document.querySelectorAll('.tessiven-popup')).toHaveLength(1);
    expect(document.querySelector('.tessiven-detail-object > code')?.textContent).toBe('node-1');
    await page.getByRole('button',{name:'Close',exact:true}).click();
    expect(document.activeElement?.getAttribute('data-graph-object')).toBe('zk::node-1');
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    await expect.element(page.getByRole('menu')).toBeVisible();
    expect(document.querySelector('[role="menu"] .tessiven-ask-flower-mark svg')).not.toBeNull();
    await page.getByRole('menuitem',{name:'Ask Flower'}).click();
    expect(ask).toHaveBeenCalledWith({canvas_id:'hadoop',version_id:3,object_refs:['node-1']});
  });

  it('keeps service rows focused on real instances and preserves inspection', async () => {
    await page.viewport(1300,800);
    const version = sharedHostsVersion();
    version.document.instances![0].binding = { owner:'managed_service',resourceId:'namenode-service' };
    const { inspect, ask } = mount(false,version);
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(5);
    const copy = host.querySelector('.tessiven-node[data-node-id="node-1"][data-group-id="zk"]')!;
    await userEvent.click(copy.querySelector('.tessiven-service')!);
    await expect.element(page.getByRole('dialog',{name:'Details'})).toBeVisible();
    expect(document.querySelector('.tessiven-detail-object > code')?.textContent).toBe('nn-1');
    expect(document.querySelectorAll('.tessiven-memberships button')).toHaveLength(1);
    await page.getByRole('button',{name:'Inspect service',exact:true}).click();
    expect(inspect).toHaveBeenCalledWith(version.document.instances![0]);
    await userEvent.click(copy.querySelector('.tessiven-service')!);
    await page.getByRole('button',{name:'Ask Flower',exact:true}).click();
    expect(ask).toHaveBeenCalledWith({canvas_id:'hadoop',version_id:3,object_refs:['nn-1']});
  });

  it.each(['one','two','same','mixed'] as const)('renders complete physical inventory and own group emphasis for %s', async scenario => {
    await page.viewport(1300,800);
    const version = sharedHostsVersion(scenario);
    mount(false,version);
    const views = version.document.groups!.reduce((n,group) => n + group.nodeRefs.length,scenario === 'mixed' ? 1 : 0);
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(views);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    for (const copy of host.querySelectorAll<HTMLElement>('.tessiven-node')) {
      const instances = version.document.instances!.filter(i => i.nodeRef === copy.dataset.nodeId);
      const services = [...new Set(instances.map(i => i.serviceRef))];
      expect(copy.querySelectorAll('.tessiven-service')).toHaveLength(services.length);
      const group = version.document.groups!.find(g => g.id === copy.dataset.groupId);
      if (group) {
        for (const [n,row] of [...copy.querySelectorAll<HTMLElement>('.tessiven-service')].entries()) {
          expect(row.dataset.member).toBe(String(instances.some(i => i.serviceRef === services[n] && group.instanceRefs!.includes(i.id))));
        }
      }
    }
    for (const theme of builtInShellThemePresets.filter(t => ['porcelain-light','porcelain-dark'].includes(t.name))) {
      applyTheme(theme);
      await frames();
      await page.screenshot({element:host,path:`../../.vitest-attachments/shared-hosts-${scenario}-${theme.name}.png`});
    }
  });

  it('keeps linked surfaces identical across every theme and accessible preferences', async () => {
    await page.viewport(1300,800);
    mount();
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(5);
    for (const theme of builtInShellThemePresets) {
      applyTheme(theme);
      const copies = [...host.querySelectorAll<HTMLElement>('.tessiven-node[data-node-id="node-1"]')];
      copies[0].parentElement!.dispatchEvent(new PointerEvent('pointerenter'));
      await expect.poll(() => copies.every(copy => copy.dataset.linked === 'true')).toBe(true);
      await frames();
      const styles = copies.map(copy => [getComputedStyle(copy).backgroundColor,getComputedStyle(copy).borderColor,getComputedStyle(copy.querySelector('header')!).backgroundColor]);
      expect(styles[0],theme.name).toEqual(styles[1]);
      expect(host.querySelector('.tessiven-popup')).toBeNull();
      expect(copies.every(copy => !copy.hasAttribute('title') && !copy.querySelector('[title]'))).toBe(true);
      await page.screenshot({element:host,path:`../../.vitest-attachments/shared-hosts-hover-${theme.name}.png`});
    }
    await media.emulateMediaPreferences({reducedMotion:'reduce'});
    expect(getComputedStyle(host.querySelector('.tessiven-node')!).transitionDuration).toBe('0s');
    await media.emulateMediaPreferences({forcedColors:'active'});
    const linked = host.querySelector('.tessiven-node[data-linked="true"]')!;
    expect(getComputedStyle(linked).outlineStyle).toBe('solid');
    await media.emulateMediaPreferences({forcedColors:'none',reducedMotion:'no-preference'});
  });

  it.each([390,320])('clamps node details in a narrow %s px canvas', async width => {
    await page.viewport(width,740);
    mount();
    host.style.width = `${width}px`;
    await expect.poll(() => host.querySelectorAll('.tessiven-node').length).toBe(5);
    await userEvent.click(host.querySelector('.tessiven-node > header strong')!);
    await expect.element(page.getByRole('dialog',{name:'Details'})).toBeVisible();
    const popup = document.querySelector<HTMLElement>('.tessiven-popup')!;
    const bounds = popup.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(width);
    expect(popup.scrollWidth).toBeLessThanOrEqual(popup.clientWidth + 1);
    await page.screenshot({path:`../../.vitest-attachments/shared-hosts-details-${width}.png`});
  });
});
