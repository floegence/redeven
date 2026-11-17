import '../index.css';
import '../../../../tessiven_ui/src/tessiven.css';
import { render } from 'solid-js/web';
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
const area = () => {
  const boxes = geometry();
  return (Math.max(...boxes.map(b => b.x + b.w)) - Math.min(...boxes.map(b => b.x)))
    * (Math.max(...boxes.map(b => b.y + b.h)) - Math.min(...boxes.map(b => b.y)));
};
async function mount(authoredLayers = false, width = 1440, browseState?: GraphBrowseState) {
  await page.viewport(width, 900);
  const source = structuredClone(hadoop) as CanvasDocument;
  if (!authoredLayers) { delete source.presentation!.layers; delete source.presentation!.direction; }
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
