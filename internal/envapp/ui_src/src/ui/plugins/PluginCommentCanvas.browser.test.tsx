import '../../index.css';
import './plugin-creation-workspace.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { commands, page } from 'vitest/browser';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import type { ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import { I18nProvider } from '../i18n';
import { PluginCommentCanvas } from './PluginCommentCanvas';
import type { PluginCommentSnapshot } from './pluginCommentSnapshot';

let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); vi.restoreAllMocks(); document.body.replaceChildren(); });

it('accepts a drag before the screenshot entrance frame and stops input immediately on exit', async () => {
  await page.viewport(1280, 800);
  const image = document.createElement('canvas'); image.width = 1000; image.height = 600;
  image.getContext('2d')!.fillRect(0, 0, image.width, image.height);
  const original = new File([await new Promise<Blob>(resolve => image.toBlob(blob => resolve(blob!), 'image/png'))], 'frame.png', { type: 'image/png' });
  const draft: PluginCommentSnapshot = { schema: 3, comments: [{ id: 'comment', text: '', regions: [] }], capture: {
    original, width: 1000, height: 600, sha256: 'a'.repeat(64), artifactID: 'artifact', generation: 1,
    version: '1.0.0', capturedAt: '2026-11-17T00:00:00Z', source: 'capture',
  } };
  // Hold visual scheduling only. Native pointer events still reach the actual
  // published annotation surface, as when a busy renderer delays its next frame.
  const frames = new Map<number, FrameRequestCallback>();
  let frameID = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.set(++frameID, callback); return frameID; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id); });
  const [active, setActive] = createSignal(true);
  const onAdd = vi.fn<(annotation: ImageAnnotation) => void>();
  const host = document.createElement('div'); host.style.cssText = 'position:absolute;left:20px;top:40px;width:1000px;height:600px'; document.body.append(host);
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginCommentCanvas owner={host} active={active()} draft={draft}
    capturing={false} editing={false} sending={false} newComment={false} onAdd={onAdd} onSelect={() => {}} /></I18nProvider></FloeConfigProvider>, host);
  await expect.poll(() => host.querySelector('.plugin-comment-frozen-canvas')?.getAttribute('data-floating-presence')).toBe('entering');
  const select = (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number; end: { x: number; y: number } }) => Promise<void> }).selectPluginScreenshotPoint;
  await select({ x: .2, y: .2, end: { x: .7, y: .7 } });
  expect(onAdd).toHaveBeenCalledOnce();
  expect(onAdd).toHaveBeenCalledWith({ kind: 'rectangle', x: expect.closeTo(200, 0), y: expect.closeTo(120, 0), width: expect.closeTo(500, 0), height: expect.closeTo(300, 0) });
  setActive(false);
  await expect.poll(() => host.querySelector('.plugin-comment-frozen-canvas')?.getAttribute('data-floating-presence')).toBe('exiting');
  await select({ x: .3, y: .3, end: { x: .6, y: .6 } });
  expect(onAdd).toHaveBeenCalledOnce();
});
