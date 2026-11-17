import '../index.css';
import '../../../../tessiven_ui/src/tessiven.css';
import { render } from 'solid-js/web';
import { createGraphLayoutEngine } from '@floegence/floe-webapp-core/graph';
import { TessivenThumbnail } from '../../../../tessiven_ui/src/TessivenThumbnail';
import { commands, page } from 'vitest/browser';
import { afterEach, expect, it } from 'vitest';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { TessivenGraph, type GraphBrowseState, type TessivenViewportControl } from '../../../../tessiven_ui/src/TessivenGraph';
import { toRenderVersion } from '../../../../tessiven_ui/src/presentation';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import type { CanvasDocument, Version } from '../../../../tessiven_ui/src/types';
import hadoop from './fixtures/tessiven-hadoop.json';

const media = commands as unknown as { emulateMediaPreferences: (value: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
let host: HTMLDivElement, dispose: (() => void) | undefined;
afterEach(async () => {
  dispose?.(); host?.remove(); document.documentElement.removeAttribute('style'); document.documentElement.classList.remove('dark');
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
});
const moving = () => !!host.querySelector('[data-layout-moving], [data-viewport-moving]');
const transform = () => getComputedStyle(host.querySelector('.floe-infinite-canvas__viewport')!).transform;
const objects = () => [...host.querySelectorAll<HTMLElement>('.tessiven-group, .tessiven-resource')].map(card => card.parentElement!);
const geometry = () => objects().map(g => ({ id: g.dataset.graphObject, x: parseFloat(g.style.left), y: parseFloat(g.style.top), w: parseFloat(g.style.width), h: parseFloat(g.style.height) }));
function expectSpatialOrder(before: ReturnType<typeof geometry>, after = geometry()) {
  for (const a of before) for (const b of before) {
    if (a.id === b.id) continue;
    const ca = after.find(node => node.id === a.id)!;
    const cb = after.find(node => node.id === b.id)!;
    if (a.x + a.w <= b.x) expect(ca.x + ca.w, `${a.id} remains left of ${b.id}`).toBeLessThanOrEqual(cb.x);
    if (a.y + a.h <= b.y) expect(ca.y + ca.h, `${a.id} remains above ${b.id}`).toBeLessThanOrEqual(cb.y);
    if (Math.abs(a.x + a.w / 2 - b.x - b.w / 2) < 0.01)
      expect(ca.x + ca.w / 2, `${a.id} and ${b.id} keep their shared column`).toBeCloseTo(cb.x + cb.w / 2, 2);
  }
}
const area = () => {
  const boxes = geometry();
  return (Math.max(...boxes.map(b => b.x + b.w)) - Math.min(...boxes.map(b => b.x)))
    * (Math.max(...boxes.map(b => b.y + b.h)) - Math.min(...boxes.map(b => b.y)));
};
async function mount(authoredLayers = false, width = 1440, browseState?: GraphBrowseState, direction?: 'RIGHT' | 'DOWN' | 'LEFT' | 'UP') {
  await page.viewport(width, 900);
  const source = structuredClone(hadoop) as CanvasDocument;
  if (!authoredLayers) { delete source.presentation!.layers; delete source.presentation!.direction; }
  if (direction) source.presentation!.direction = direction;
  const original = JSON.stringify(source);
  host = document.createElement('div'); host.className = 'tessiven';
  host.style.cssText = `width:${width}px;height:820px;position:relative`; document.body.append(host);
  let state = '', controls!: TessivenViewportControl, saved: GraphBrowseState | undefined;
  dispose = render(() => <TessivenGraph version={toRenderVersion({ canvas_id: 'hadoop', number: 4, document: source } as Version)}
    historical={false} t={tessivenText('zh-CN')} onAsk={() => {}} onInspect={() => {}}
    browseState={browseState} onBrowseState={value => { saved = value; }}
    onViewportControl={value => { controls = value; }} onRenderState={value => { state = value; }} />, host);
  const settled = async () => {
    await expect.poll(() => state, { timeout: 10000 }).toBe('rendered');
    await expect.poll(moving).toBe(false);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  };
  await settled();
  return { source, original, controls, settled, saved: () => saved };
}

it.each([
  ['classic-light', false, 1440], ['classic-dark', false, 1440],
  ['porcelain-light', true, 1440], ['porcelain-dark', false, 900],
] as const)('compacts and smoothly frames the Hadoop overview: %s, layers %s, width %s', async (name, layers, width) => {
  const theme = builtInShellThemePresets.find(theme => theme.name === name)!;
  document.documentElement.classList.toggle('dark', theme.mode === 'dark');
  for (const [key, value] of Object.entries(theme.semanticTokens ?? {})) if (value) document.documentElement.style.setProperty(key, value);
  const current = await mount(layers, width), before = area(), initialTransform = transform();
  current.controls.collapseAll();
  await expect.poll(() => host.querySelector('[data-viewport-moving]'), { timeout: 10000 }).not.toBeNull();
  const frames: string[] = [];
  do { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); frames.push(transform()); } while (moving());
  await current.settled();
  expect(area(), 'Collapsed cards release the expanded layout whitespace').toBeLessThan(before * 0.65);
  expect(frames.some(value => value !== initialTransform && value !== frames.at(-1)), 'Camera passes through intermediate painted positions').toBe(true);
  const bounds = host.getBoundingClientRect();
  const navigator = host.querySelector('.floe-graph__minimap')!.getBoundingClientRect();
  for (const object of objects()) {
    const r = object.getBoundingClientRect();
    expect(r.left).toBeGreaterThanOrEqual(bounds.left + 40);
    expect(r.right).toBeLessThanOrEqual(bounds.right - 40);
    expect(r.top).toBeGreaterThanOrEqual(bounds.top + 40);
    expect(r.bottom).toBeLessThanOrEqual(bounds.bottom - 40);
    expect(r.bottom <= navigator.top || r.right <= navigator.left || r.left >= navigator.right, 'Overview controls do not cover fitted cards').toBe(true);
    for (const row of object.querySelectorAll('.tessiven-service, .tessiven-more')) expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(r.bottom - 3);
  }
  expect(host.querySelector('.tessiven-local-relation')).toBeNull();
  expect(host.querySelectorAll('.tessiven-group')).toHaveLength(5);
  await page.screenshot({ element: host, path: `../../.vitest-attachments/hadoop-overview-${name}-${width}.png` });
  const compactGeometry = geometry(), compactTransform = transform();
  current.controls.collapseAll(); await current.settled();
  expect(geometry()).toEqual(compactGeometry);
  expect(transform()).toBe(compactTransform);
  expect(JSON.stringify(current.source)).toBe(current.original);
});

it('restores a collapsed overview without changing its framing or coordinates', async () => {
  const current = await mount();
  current.controls.collapseAll(); await current.settled();
  const before = { geometry: geometry(), transform: transform() };
  dispose?.(); dispose = undefined; host.remove();
  await mount(false, 1440, current.saved());
  expect({ geometry: geometry(), transform: transform() }).toEqual(before);
});

it('lets direct navigation interrupt both pending and painted overview motion', async () => {
  const current = await mount();
  current.controls.collapseAll(); current.controls.pan(37, -19);
  const manual = transform();
  await current.settled(); expect(transform()).toBe(manual);
  current.controls.expandAll();
  await expect.poll(() => host.querySelector('[data-viewport-moving]'), { timeout: 10000 }).not.toBeNull();
  current.controls.zoom(1.1, 400, 300);
  const interrupted = transform();
  await current.settled(); expect(transform()).toBe(interrupted);
  current.controls.collapseAll();
  await expect.poll(() => host.querySelector('[data-viewport-moving]'), { timeout: 10000 }).not.toBeNull();
  current.controls.expandAll();
  await current.settled();
  expect(host.querySelectorAll('.tessiven-node')).toHaveLength(10);
  expect(JSON.stringify(current.source)).toBe(current.original);
});

it('settles the compact overview immediately with reduced motion', async () => {
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  const current = await mount();
  const before = area();
  current.controls.collapseAll(); await current.settled();
  expect(area()).toBeLessThan(before * 0.65);
  expect(moving()).toBe(false);
});

it('preserves the authored vertical Hadoop order when collapsing and expanding all groups', async () => {
  const current = await mount();
  const expanded = geometry();
  const roots = ['r-ha-proxy', 'g-access', 'g-master', 'g-coord', 'g-worker'];
  const assertVertical = () => {
    const boxes = geometry();
    for (let i = 1; i < roots.length; i++) {
      const before = boxes.find(box => box.id === roots[i - 1])!;
      const after = boxes.find(box => box.id === roots[i])!;
      expect(after.y, `${roots[i]} stays below ${roots[i - 1]}`).toBeGreaterThanOrEqual(before.y + before.h);
    }
  };
  assertVertical();
  current.controls.collapseAll(); await current.settled();
  assertVertical(); expectSpatialOrder(expanded);
  current.controls.expandAll(); await current.settled();
  assertVertical();
  expect(geometry()).toEqual(expanded);
});

it.each([
  ['RIGHT', 'x', 'w', 1], ['DOWN', 'y', 'h', 1],
  ['LEFT', 'x', 'w', -1], ['UP', 'y', 'h', -1],
] as const)('retains %s layer direction across collapse, reopen and expand', async (direction, axis, size, sign) => {
  let current = await mount(true, 1440, undefined, direction);
  const full = geometry();
  const assertDirection = () => {
    const boxes = geometry();
    const order = ['r-ha-proxy', 'g-access', 'g-master', 'g-coord', 'g-worker', 'g-eco'];
    for (let i = 1; i < order.length; i++) {
      const a = boxes.find(box => box.id === order[i - 1])!;
      const b = boxes.find(box => box.id === order[i])!;
      expect(sign * (b[axis] + b[size] / 2 - a[axis] - a[size] / 2), `${order[i - 1]} → ${order[i]}`).toBeGreaterThan(0);
    }
  };
  assertDirection();
  current.controls.collapseAll(); await current.settled(); assertDirection();
  const compact = geometry();
  expectSpatialOrder(full, compact);
  dispose?.(); dispose = undefined; host.remove();
  current = await mount(true, 1440, current.saved(), direction);
  assertDirection(); expect(geometry()).toEqual(compact);
  current.controls.expandAll(); await current.settled(); assertDirection();
  expect(geometry()).toEqual(full);
});

it('keeps a manually framed viewport during individual group toggles', async () => {
  const current = await mount();
  current.controls.zoom(1.4, 400, 250);
  current.controls.pan(70, -30);
  const manual = transform();
  for (const id of ['g-master', 'g-master']) {
    host.querySelector<HTMLButtonElement>(`[data-graph-object="${id}"] .tessiven-group-toggle`)!.click();
    await current.settled();
    expect(transform()).toBe(manual);
  }
});

it('shows the same vertical spatial map in an initially collapsed preview', async () => {
  const current = await mount();
  current.controls.collapseAll(); await current.settled();
  const compact = geometry();
  const source = structuredClone(current.source);
  source.presentation!.initiallyExpanded = [];
  const model = toRenderVersion({ canvas_id: 'hadoop', number: 4, document: source } as Version).view.model;
  dispose?.(); dispose = undefined; host.replaceChildren();
  const engine = createGraphLayoutEngine();
  try {
    dispose = render(() => <TessivenThumbnail model={model} t={tessivenText('zh-CN')} engine={engine} />, host);
    await expect.poll(() => host.querySelectorAll('[data-preview-object]').length, { timeout: 10000 }).toBe(compact.length);
    for (const box of compact) {
      const preview = host.querySelector(`[data-preview-object="${box.id}"]`)!;
      expect(['x', 'y', 'width', 'height'].map(attr => Number(preview.getAttribute(attr)))).toEqual([box.x, box.y, box.w, box.h]);
    }
  } finally { engine.dispose(); }
});
