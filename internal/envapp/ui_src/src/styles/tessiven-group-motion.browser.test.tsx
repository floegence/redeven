import '../index.css';
import '../../../../tessiven_ui/src/tessiven.css';
import { render } from 'solid-js/web';
import { page } from 'vitest/browser';
import { afterEach, expect, it } from 'vitest';
import { TessivenGraph } from '../../../../tessiven_ui/src/TessivenGraph';
import { toRenderVersion } from '../../../../tessiven_ui/src/presentation';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import type { CanvasDocument, Version } from '../../../../tessiven_ui/src/types';
import hadoop from './fixtures/tessiven-hadoop.json';

let host: HTMLDivElement, dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); host?.remove(); });
it.each([false, true])('keeps the Hadoop spatial map while toggling groups (authored layers: %s)', async authoredLayers => {
  await page.viewport(1440, 900);
  const source = structuredClone(hadoop) as CanvasDocument;
  if (!authoredLayers) { delete source.presentation!.layers; delete source.presentation!.direction; }
  const original = JSON.stringify(source);
  host = document.createElement('div'); host.className = 'tessiven';
  host.style.cssText = 'width:1440px;height:820px;position:relative'; document.body.append(host);
  let state = '';
  dispose = render(() => <TessivenGraph version={toRenderVersion({ canvas_id: 'hadoop', number: 4, document: source } as Version)}
    historical={false} t={tessivenText('en-US')} onAsk={() => {}} onInspect={() => {}}
    onRenderState={value => { state = value; }} />, host);
  await expect.poll(() => state).toBe('rendered');
  await page.getByRole('button', { name: 'Fit canvas', exact: true }).hover();
  const groups = [...host.querySelectorAll<HTMLElement>('.floe-graph__group')];
  const read = () => ({ time: performance.now(), moving: !!host.querySelector('[data-layout-moving], [data-viewport-moving]'),
    transform: getComputedStyle(host.querySelector('.floe-infinite-canvas__viewport')!).transform,
    boxes: groups.map(g => { const r = g.getBoundingClientRect(); return { id: g.dataset.graphObject, x: r.x, y: r.y, w: r.width, h: r.height, connected: g.isConnected }; }) });
  for (const id of ['g-master', 'g-master', 'g-coord', 'g-coord']) {
    const frames = [read()];
    const button = host.querySelector<HTMLButtonElement>(`[data-graph-object="${id}"] .tessiven-group-toggle`)!;
    button.click();
    do { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); frames.push(read()); }
    while (state !== 'rendered' || host.querySelector('[data-layout-moving], [data-viewport-moving]'));
    expect(frames.every(f => f.transform === frames[0].transform)).toBe(true);
    expect(frames.every(f => f.boxes.every(b => b.connected))).toBe(true);
    const origin = frames[0].boxes.find(box => box.id === id)!;
    const target = frames.at(-1)!.boxes.find(box => box.id === id)!;
    expect(frames.some(frame => {
      const box = frame.boxes.find(box => box.id === id)!;
      return frame.moving && box.w > Math.min(origin.w, target.w) + 1 && box.w < Math.max(origin.w, target.w) - 1;
    }), 'Group size passes through visible intermediate frames').toBe(true);
    expect(Math.max(...frames.flatMap(frame => {
      const box = frame.boxes.find(box => box.id === id)!;
      return [Math.abs(box.x - origin.x), Math.abs(box.y - origin.y)];
    })), 'The group being toggled stays under the pointer').toBeLessThan(1);
    if (button.getAttribute('aria-expanded') === 'false') {
      for (const before of frames[0].boxes.filter(box => box.id !== id)) {
        const after = frames.at(-1)!.boxes.find(box => box.id === before.id)!;
        expect(Math.hypot(after.x - before.x, after.y - before.y), `Collapsing ${id} must not repack ${before.id}`).toBeLessThan(1);
      }
    }
    await page.screenshot({ element: host, path: `../../.vitest-attachments/hadoop-${authoredLayers}-${id}-${button.getAttribute('aria-expanded')}.png` });
  }
  // Reversing before the transition finishes must retain the owner and the
  // currently painted geometry rather than restarting from either endpoint.
  const group = host.querySelector<HTMLElement>('[data-graph-object="g-coord"]')!;
  const button = group.querySelector<HTMLButtonElement>('.tessiven-group-toggle')!;
  button.focus(); button.click();
  await expect.poll(() => host.querySelector('[data-layout-moving]')).not.toBeNull();
  const beforeReverse = group.getBoundingClientRect();
  button.click();
  const afterReverse = group.getBoundingClientRect();
  expect(Math.abs(afterReverse.width - beforeReverse.width)).toBeLessThan(1);
  expect(Math.abs(afterReverse.height - beforeReverse.height)).toBeLessThan(1);
  await expect.poll(() => state).toBe('rendered');
  await expect.poll(() => host.querySelector('[data-layout-moving]')).toBeNull();
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(group.querySelector('.tessiven-group-toggle')).toBe(button);
  expect(document.activeElement).toBe(button);
  expect(JSON.stringify(source)).toBe(original);
});
