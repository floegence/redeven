import '../../index.css';
import { onCleanup, onMount, type ComponentProps } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, commands, userEvent } from 'vitest/browser';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { createFlowerComposerDraftCoordinator, type FlowerConversationParts, type FlowerEmbeddedConversation } from '../../../../../flower_ui/src';
import { readUIStorageItem, removeUIStorageItem, writeUIStorageItem } from '../services/uiStorage';
import { bindSessionHTTP } from '../services/sessionHTTP';
import { I18nProvider } from '../i18n';
import { writeStoredLanguagePreference } from '../i18n/storage';
import { AppCreationWorkspace } from './AppCreationWorkspace';
import { loadAppComment, removeAppComposer, saveAppComment } from './appComposerPersistence';
import { PLUGIN_COMMENT_LIMIT, screenshotSHA256 } from './appCommentSnapshot';
import { buildDesktopWindowChromeStyleText } from '../../../../../../desktop/src/shared/windowChromeContract';
import { resolveDesktopWindowChromeSnapshot } from '../../../../../../desktop/src/shared/windowChromePlatform';

type PreviewProps = ComponentProps<typeof import('./AppAuthorPreview').AppAuthorPreview>;
const surface = { props: undefined as PreviewProps | undefined, opens: 0, closes: 0, current: true, sequence: 0 };
vi.mock('./AppAuthorPreview', () => ({ AppAuthorPreview: (props: PreviewProps) => {
  surface.props = props;
  onMount(() => { surface.opens++; props.registerClose(async () => true); });
  onCleanup(() => { surface.closes++; props.registerClose(null); });
  return <iframe title="Preview fixture" srcdoc={`<style>body{margin:0;background:#172b42;color:white}canvas{display:block;width:100%;height:100%}</style><canvas></canvas><script>const c=document.querySelector('canvas'),g=c.getContext('webgl');let frame=0;function draw(){c.width=innerWidth;c.height=innerHeight;g.clearColor(.1,.2,.3,1);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.SCISSOR_TEST);g.scissor(Math.floor((Math.sin(frame/30)+1)*innerWidth/3),innerHeight/3,80,80);g.clearColor(1,.65,.1,1);g.clear(g.COLOR_BUFFER_BIT);g.disable(g.SCISSOR_TEST);window.framesDrawn=++frame;requestAnimationFrame(draw)}draw();</script>`} style={{ width: '100%', height: '100%', border: 0 }} />;
} }));
let dispose: (() => void) | undefined;
let release: (() => void) | undefined;
const id = 'canvas-comment-fixture';
beforeEach(async () => { document.documentElement.classList.remove('light', 'dark'); await page.viewport(1280, 800); });
afterEach(async () => { dispose?.(); release?.(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); writeStoredLanguagePreference('en-US'); await removeAppComposer(id); surface.opens = 0; surface.closes = 0; surface.current = true; delete window.redevenDesktopShell; removeUIStorageItem('redeven.app-creation.conversation-width.v1'); removeUIStorageItem('redeven.app-creation.preview-version:author-1'); await page.viewport(1280, 800); });
function mount(title = 'Focus Timer', pendingUpdate = false) {
  const warn = console.warn;
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    if (String(args[0]).includes('computations created outside')) throw new Error(args.join(' '));
    warn(...args);
  });
  if (pendingUpdate) writeUIStorageItem('redeven.app-creation.preview-version:author-1', 'artifact-1');
  let embedded!: FlowerEmbeddedConversation;
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/status')) return Response.json({ data: {
      artifacts: [...(pendingUpdate ? [{ artifact_id: 'artifact-2', version: '0.1.1', stages: [] }] : []), { artifact_id: 'artifact-1', version: '0.1.0', stages: [] }],
      preview: { artifact_id: 'artifact-1', plugin_instance_id: 'preview-1', generation: 1 },
    } });
    if (String(input).endsWith('/catalog/query')) return Response.json({ ok: true, data: { plugins: [{
      app_id: 'dev.example.focus', plugin_instance_id: 'preview-1', management_revision: 4,
      action_state: { can_open: true, can_enable: false, can_disable: true, can_check_for_update: false, can_uninstall: true },
      manifest: { app: { display_name: 'Focus Timer' }, surfaces: [{ kind: 'view', surface_id: 'focus.view' }] },
    }] } });
    return Response.json({ data: { id, title, lifecycle: 'active', revision: 3, workspace_id: 'author-1', thread_id: 'thread-1' } });
  });
  window.redevenDesktopShell = { captureScreenshot: async (request: { region: { x: number; y: number; width: number; height: number } }) => ({ png: new Uint8Array(await (commands as unknown as { capturePluginScreenshot: (region: typeof request.region) => Promise<number[]> }).capturePluginScreenshot(request.region)) }) } as typeof window.redevenDesktopShell;
  vi.stubGlobal('fetch', fetch); release = bindSessionHTTP({ fetch, events: async function* () {} });
  const host = document.createElement('div'); host.style.cssText = 'height:800px;width:100%'; document.body.append(host);
  const submit = vi.fn<NonNullable<FlowerConversationParts['submitMessage']>>(async () => true);
  dispose = render(() => <FloeConfigProvider><I18nProvider><AppCreationWorkspace
    draftCoordinator={createFlowerComposerDraftCoordinator()} draftID={id} visible canManage
    onBack={vi.fn()} onSaved={vi.fn()} onInstalled={vi.fn()}
    renderFlower={options => { embedded = options.embeddedConversation; return embedded.render({ conversation: <div>Conversation</div>, composer: <textarea aria-label="Ordinary draft" />,
      submit: vi.fn(), canSubmit: () => true, submitMessage: submit, canSubmitMessage: () => true,
      threadID: () => 'thread-1', actionLayout: () => 'chat', actions: () => [], actionOverlays: null,
    }); }} /></I18nProvider></FloeConfigProvider>, host);
  return { host, submit, fetch, embedded: () => embedded };
}
function select(host: HTMLElement, point = { x: .3, y: .4 }) {
  const frame = host.querySelector('iframe')!;
  surface.props!.onContextMenu!({ sequence: ++surface.sequence, frameGenerationId: 'frame_current', surfaceHandle: 'surface_current', isCurrent: () => surface.current,
    point, viewport: { width: frame.clientWidth, height: frame.clientHeight },
    target: { tag: 'button', role: '', text: 'Start', selector: 'button:nth-of-type(1)', bounds: { x: .2, y: .3, width: .2, height: .1 } },
  });
}
async function firstCapture() {
  const value = (await loadAppComment(id))!;
  return { ...value.capture!, annotation: value.comments[0].regions[0]?.annotation };
}
it('opens a compact comment with an already annotated screenshot attachment at the selected point', async () => {
  await page.viewport(1280, 800);
  const { host } = mount();
  await expect.poll(() => surface.opens).toBe(1);
  const frame = host.querySelector('iframe')!;
  const before = frame.getBoundingClientRect();
  select(host, { x: .3, y: .4 });
  await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
  const saved = (await firstCapture());
  expect(saved.annotation?.kind).toBe('point');
  expect(saved.annotation?.x).toBeCloseTo(saved.width * .3, 5);
  expect(saved.annotation?.y).toBeCloseTo(saved.height * .4, 5);
  const card = document.querySelector<HTMLElement>('.plugin-snapshot-comment')!;
  expect(card.getBoundingClientRect().width).toBeLessThanOrEqual(420);
  expect(card.getBoundingClientRect().height).toBeLessThan(360);
  expect(document.querySelector('.plugin-comment-detail [data-floe-image-annotation]')).toBeNull();
  expect(frame.getBoundingClientRect().toJSON()).toEqual(before.toJSON());
  expect(document.activeElement).toBe(card.querySelector('textarea'));
});

it('uses the verified preview name when the draft has no user-assigned title', async () => {
  const { host } = mount('');
  await expect.poll(() => surface.opens).toBe(1);
  await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Focus Timer');
  expect(host.querySelector('.plugin-creation-atmosphere')).toBeNull();
  expect(host.querySelector('.plugin-creation-blueprint')).toBeNull();
});
it('preserves the user-assigned draft title above the generated plugin name', async () => {
  mount('Daily routine');
  await expect.poll(() => surface.opens).toBe(1);
  await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Daily routine');
});
it('does not attach workspace instructions to ordinary messages', async () => {
  const fixture = mount();
  await expect.poll(() => surface.opens).toBe(1);
  expect(fixture.embedded().contextAction).toBeUndefined();
  expect(fixture.embedded().initialContextAction).toBeUndefined();
});
it.each(['darwin', 'win32', 'linux'] as const)('keeps the content toolbar compact below the %s shell chrome', async platform => {
  await page.viewport(1280, 800);
  const chrome = resolveDesktopWindowChromeSnapshot(platform, { fullScreen: false });
  const style = document.createElement('style');
  style.textContent = buildDesktopWindowChromeStyleText(chrome);
  document.head.append(style);
  try {
    const { host } = mount();
    await expect.poll(() => surface.opens).toBe(1);
    const toolbar = host.querySelector<HTMLElement>('.plugin-creation-toolbar')!;
    expect(host.querySelectorAll('header')).toHaveLength(1);
    for (const button of toolbar.querySelectorAll('button')) {
      const rect = button.getBoundingClientRect();
      if (!rect.width) continue;
      expect(rect.left).toBeGreaterThanOrEqual(10);
      expect(rect.right).toBeLessThanOrEqual(1270);
    }
    expect(toolbar.getAttribute('data-redeven-desktop-titlebar-drag-region')).toBeNull();
    expect(toolbar.getBoundingClientRect().height).toBe(44);
    expect(toolbar.getBoundingClientRect().height).toBeLessThanOrEqual(48);
  } finally { style.remove(); }
});
it.each([320, 390].flatMap(width => [false, true].map(pendingUpdate => ({ width, pendingUpdate }))))('retains usable toolbar touch targets at $width px with pending update $pendingUpdate', async ({ width, pendingUpdate }) => {
  await page.viewport(width, 800);
  const { host } = mount('Focus Timer', pendingUpdate);
  await expect.poll(() => surface.opens).toBe(1);
  const toolbar = host.querySelector<HTMLElement>('.plugin-creation-toolbar')!;
  expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
  expect(toolbar.querySelector('h1')!.getBoundingClientRect().width).toBeGreaterThanOrEqual(36);
  if (pendingUpdate) await page.screenshot({ path: `__screenshots__/canvas-pending-${width}.png` });
  for (const button of toolbar.querySelectorAll('button')) {
    const rect = button.getBoundingClientRect();
    if (!rect.width) continue;
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Comment', exact: true }).click();
  await expect.element(page.getByRole('region', { name: 'Comment mode', exact: true })).toBeVisible();
  expect(host.querySelector('.plugin-creation-workspace-body')?.getAttribute('data-active-tab')).toBe('preview');
});
it.each(['de-DE', 'fr-FR', 'ru-RU', 'zh-CN'] as const)('retains readable title space and touch controls at 320 px in %s', async locale => {
  await page.viewport(320, 800);
  writeStoredLanguagePreference(locale);
  const { host } = mount('Focus Timer', true);
  await expect.poll(() => surface.opens).toBe(1);
  const toolbar = host.querySelector<HTMLElement>('.plugin-creation-toolbar')!;
  expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
  expect(toolbar.querySelector('h1')!.getBoundingClientRect().width).toBeGreaterThanOrEqual(36);
  for (const button of toolbar.querySelectorAll('button')) {
    const rect = button.getBoundingClientRect();
    if (!rect.width) continue;
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBeGreaterThanOrEqual(44);
  }
});
async function selectFrozen(host: HTMLElement) {
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  select(host);
  await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment', exact: true })).toBeVisible();
  const capture = (await firstCapture());
  const bitmap = await createImageBitmap(capture.original);
  const pixels = document.createElement('canvas'); pixels.width = bitmap.width; pixels.height = bitmap.height;
  const paint = pixels.getContext('2d')!; paint.drawImage(bitmap, 0, 0); bitmap.close();
  const data = paint.getImageData(0, 0, pixels.width, pixels.height).data;
  let left = pixels.width, top = pixels.height, right = 0, bottom = 0;
  for (let y = 0; y < pixels.height; y++) for (let x = 0; x < pixels.width; x++) {
    const offset = (y * pixels.width + x) * 4;
    if (data[offset] > 240 && data[offset + 1] > 130 && data[offset + 1] < 200 && data[offset + 2] < 40) {
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  expect(right - left).toBeGreaterThan(40); expect(bottom - top).toBeGreaterThan(40);
  expect(capture.annotation?.kind).toBe('point');
  expect(capture.annotation?.x).toBeCloseTo(capture.width * .3, 5);
  expect(capture.annotation?.y).toBeCloseTo(capture.height * .4, 5);
  expect(document.querySelector('.plugin-comment-detail [data-floe-image-annotation]')).toBeNull();
}

it.each([390, 1280])('sends one immutable annotated WebGL screenshot comment at %ipx and retains the live frame', async width => {
  await page.viewport(width, 800);
  const { host, submit } = mount();
  await expect.poll(() => surface.opens).toBe(1);
  if (width < 720) await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  const frame = host.querySelector('iframe');
  await selectFrozen(host);
  const selected = (await firstCapture());
  expect(selected.annotation?.kind).toBe('point');
  expect(selected.original.size).toBeGreaterThan(500);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Make this clock stable');
  await page.getByRole('button', { name: 'View or adjust screenshot' }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  expect((await loadAppComment(id))!.comments[0].regions[0]?.annotation).toEqual(selected.annotation);
  await page.getByRole('dialog', { name: 'Screenshot', exact: true }).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Ask Flower to change', exact: true }).click();
  await expect.poll(() => submit.mock.calls.length).toBe(1);
  const input = submit.mock.calls[0][0];
  expect(input.prompt).toBe('[1] Make this clock stable');
  expect(input.files).toHaveLength(2);
  const item = input.context!.context[0];
  if (item.kind !== 'text_snapshot') throw new Error('Expected screenshot reference');
  const visual = JSON.parse(item.content).visual_comment;
  expect(await screenshotSHA256(input.files![0])).toBe(visual.annotated_sha256);
  expect(await screenshotSHA256(input.files![1])).toBe(visual.original_sha256);
  expect(visual).toMatchObject({ artifact_id: 'artifact-1', version: '0.1.0', comments: [{ regions: [{ marker: 1, annotation: selected.annotation }] }], original_sha256: selected.sha256 });
  const decoded = await createImageBitmap(input.files![0]);
  expect(decoded.width).toBe(selected.width); expect(decoded.height).toBe(selected.height); decoded.close();
  expect(host.querySelector('iframe')).toBe(frame); expect(surface.closes).toBe(0);
  await expect.poll(() => loadAppComment(id)).toBeUndefined();
});

it('adjusts the attached screenshot only when opened and returns to the same comment', async () => {
  const { host, submit } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Keep this comment');
  const original = (await firstCapture());
  await page.getByRole('button', { name: 'View or adjust screenshot' }).click();
  await expect.poll(() => document.querySelector('.plugin-comment-detail')?.closest('[data-floe-dialog-overlay-root]')?.getAttribute('data-floating-presence')).toBe('open');
  const image = document.querySelector<SVGSVGElement>('.plugin-comment-detail [data-floe-image-annotation] svg')!;
  await Promise.all(image.closest('[role="dialog"]')!.getAnimations({ subtree: true })
    .filter(animation => animation.effect?.getComputedTiming().iterations === 1).map(animation => animation.finished));
  let selected: { x: number; y: number; bounds: DOMRect } | undefined;
  image.addEventListener('pointerdown', event => {
    const bounds = image.getBoundingClientRect();
    selected = { x: event.clientX - bounds.left, y: event.clientY - bounds.top, bounds };
  }, { capture: true, once: true });
  await (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number }) => Promise<void> }).selectPluginScreenshotPoint({ x: .65, y: .55 });
  expect(selected).toBeDefined();
  const bounds = selected!.bounds;
  expect(Math.abs(selected!.x - bounds.width * .65)).toBeLessThan(1);
  expect(Math.abs(selected!.y - bounds.height * .55)).toBeLessThan(1);
  await expect.poll(async () => (await loadAppComment(id))?.comments[0].regions[0]?.annotation?.x).toBeCloseTo(original.width * selected!.x / bounds.width, 0);
  await expect.poll(async () => (await loadAppComment(id))?.comments[0].regions[0]?.annotation?.y).toBeCloseTo(original.height * selected!.y / bounds.height, 0);
  await page.getByRole('dialog', { name: 'Screenshot', exact: true }).getByRole('button', { name: 'Close' }).click();
  await expect.element(page.getByRole('textbox', { name: 'What would you like Flower to change?' })).toHaveValue('Keep this comment');
  await expect.poll(() => document.querySelector('.plugin-comment-detail')).toBeNull();
  expect(document.activeElement).toBe(document.querySelector('.plugin-snapshot-comment textarea'));
  expect((await firstCapture()).sha256).toBe(original.sha256);
  expect(submit).not.toHaveBeenCalled();
});

it('enters inspection from the toolbar without capturing or opening the editor', async () => {
  mount(); await expect.poll(() => surface.opens).toBe(1);
  const capture = vi.spyOn(window.redevenDesktopShell!, 'captureScreenshot');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  expect(surface.props!.selectionEnabled).toBe(true);
  expect(capture).not.toHaveBeenCalled();
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  await expect.element(page.getByRole('region', { name: 'Comment mode' })).toBeVisible();
  await page.getByRole('region', { name: 'Comment mode', exact: true }).getByRole('button', { name: 'Discard comments and exit' }).click();
  expect(surface.props!.selectionEnabled).toBe(false);
});

it.each(['review', 'canvas'])('keeps an existing screenshot draft without annotation available for completion through %s', async route => {
  const first = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(first.host);
  const capture = (await firstCapture());
  dispose?.(); release?.(); first.host.remove();
  await saveAppComment(id, { schema: 1, text: 'Finish this retained comment', capture: { ...capture, annotation: undefined } });
  const second = mount();
  await expect.element(page.getByRole('button', { name: 'Resume comments', exact: false })).toBeVisible();
  expect(second.host.querySelector('.plugin-comment-frozen-canvas')).toBeNull();
  expect(surface.props!.selectionEnabled).toBe(false);
  await page.getByRole('button', { name: 'Resume comments', exact: false }).click();
  await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change' })).toBeDisabled();
  if (route === 'review') {
    await page.getByRole('button', { name: 'View or adjust screenshot' }).click();
    await expect.poll(() => document.querySelector('.plugin-comment-detail')?.closest('[data-floe-dialog-overlay-root]')?.getAttribute('data-floating-presence')).toBe('open');
  } else {
    await page.getByRole('button', { name: 'New comment', exact: true }).click();
    await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  }
  await (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number }) => Promise<void> }).selectPluginScreenshotPoint({ x: .5, y: .5 });
  if (route === 'review') await page.getByRole('dialog', { name: 'Screenshot', exact: true }).getByRole('button', { name: 'Close' }).click();
  await expect.element(page.getByRole('textbox', { name: 'What would you like Flower to change?' })).toHaveValue('Finish this retained comment');
  expect((await loadAppComment(id))!.comments).toHaveLength(1);
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change' })).toBeEnabled();
  expect((await firstCapture()).sha256).toBe(capture.sha256);
  expect(second.submit).not.toHaveBeenCalled();
});

it('maps the selected point into the visible screenshot when the preview extends below the viewport', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  host.style.height = '1200px';
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const bounds = host.querySelector('iframe')!.getBoundingClientRect();
  expect(bounds.bottom).toBeGreaterThan(innerHeight);
  select(host);
  await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
  const capture = (await firstCapture());
  const left = Math.max(0, Math.floor(bounds.left)), top = Math.max(0, Math.floor(bounds.top));
  const width = Math.min(innerWidth, Math.ceil(bounds.right)) - left, height = innerHeight - top;
  expect(capture.annotation?.x).toBeCloseTo((bounds.left + bounds.width * .3 - left) / width * capture.width, 5);
  expect(capture.annotation?.y).toBeCloseTo((bounds.top + bounds.height * .4 - top) / height * capture.height, 5);
});

it('rejects a contextual point outside the captured pixels instead of moving its marker to an edge', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  host.style.height = '1200px';
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  select(host, { x: .5, y: .95 });
  await expect.element(page.getByRole('alert')).toHaveTextContent('Could not capture');
  expect((await loadAppComment(id))?.capture).toBeUndefined();
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change' })).toBeDisabled();
});

it('keeps capture failure compact and refuses a point from a resized preview', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  const frame = host.querySelector('iframe')!;
  const capture = vi.spyOn(window.redevenDesktopShell!, 'captureScreenshot');
  surface.props!.onContextMenu!({ sequence: ++surface.sequence, frameGenerationId: 'stale-size', surfaceHandle: 'surface_current', isCurrent: () => true,
    point: { x: .3, y: .4 }, viewport: { width: frame.clientWidth + 20, height: frame.clientHeight },
    target: { tag: 'canvas', role: '', text: '', selector: 'canvas', bounds: { x: 0, y: 0, width: 1, height: 1 } },
  });
  await expect.element(page.getByRole('alert')).toHaveTextContent('Could not capture');
  expect(capture).not.toHaveBeenCalled();
  expect(document.querySelector('.plugin-snapshot-comment')!.getBoundingClientRect().height).toBeLessThan(360);
  expect(document.querySelector('.plugin-comment-detail [data-floe-image-annotation]')).toBeNull();
  await page.getByRole('button', { name: 'Retake screenshot' }).click();
  await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
});

it('retains source pixels and original coordinates across resize and workspace reload', async () => {
  const first = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(first.host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Retained image comment');
  const saved = (await loadAppComment(id))!;
  await page.viewport(1100, 800);
  select(first.host);
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change' })).toBeEnabled();
  expect((await loadAppComment(id))!.comments[0].regions[0]?.annotation).toEqual(saved.comments[0].regions[0]?.annotation);
  dispose?.(); release?.(); first.host.remove();
  const second = mount();
  await page.getByRole('button', { name: 'Resume comments', exact: false }).click();
  await expect.element(page.getByRole('textbox', { name: 'What would you like Flower to change?' })).toHaveValue('Retained image comment');
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change' })).toBeEnabled();
  expect((await firstCapture()).sha256).toBe(saved.capture!.sha256);
  expect(second.submit).not.toHaveBeenCalled();
});

it('retakes without reusing coordinates or losing text and preserves the old frame on capture failure', async () => {
  const {host}=mount(); await expect.poll(()=>surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('textbox', {name:'What would you like Flower to change?'}).fill('Keep the description');
  await page.getByRole('button', {name:'View or adjust screenshot'}).click();
  await page.getByRole('button', {name:'Retake screenshot'}).click();
  await expect.poll(async()=> (await loadAppComment(id))?.comments[0].regions[0]?.annotation?.kind).toBe('rectangle');
  await expect.element(page.getByRole('dialog', {name:'Screenshot', exact:true}).getByRole('button', {name:'Ask Flower to change'})).toBeEnabled();
  const original=(await firstCapture());
  window.redevenDesktopShell!.captureScreenshot=async()=>{throw new Error('Capture failure');};
  await page.getByRole('button', {name:'Retake screenshot'}).click();
  await expect.poll(() => document.querySelector('.plugin-snapshot-error')?.textContent).toContain('Could not capture');
  expect((await firstCapture()).sha256).toBe(original.sha256);
  await page.getByRole('dialog', {name:'Screenshot', exact:true}).getByRole('button', {name:'Close'}).click();
  await expect.element(page.getByRole('textbox', {name:'What would you like Flower to change?'})).toHaveValue('Keep the description');
});

it('retains a frozen draft when another context-menu event arrives and rejects expired frame events', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  surface.current = false; select(host);
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  surface.current = true; await selectFrozen(host);
  const saved = (await firstCapture());
  select(host, { x: .8, y: .8 });
  expect((await loadAppComment(id))!.comments[0].regions[0]?.annotation).toEqual(saved.annotation);
  expect((await firstCapture()).sha256).toBe(saved.sha256);
});

it('keeps keyboard composition unsent and submits the confirmed frame with the explicit shortcut', async () => {
  const { host, submit } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Keep the roof');
  const editor = document.querySelector('.plugin-snapshot-comment textarea')!;
  editor.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', ctrlKey: true, isComposing: true }));
  expect(submit).not.toHaveBeenCalled();
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change' })).toBeEnabled();
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  await expect.poll(() => submit.mock.calls.length).toBe(1);
});

it('uploads a reviewed PNG when browser capture is unavailable and clears the old selection', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  const capture = (await firstCapture());
  delete window.redevenDesktopShell;
  const files = new DataTransfer(); files.items.add(new File([capture.original], 'review.png', { type: 'image/png' }));
  const input = document.querySelector<HTMLInputElement>('.plugin-snapshot-comment input[type=file]')!;
  input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  await expect.poll(async () => (await loadAppComment(id))?.capture?.source).toBe('upload');
  const uploaded = (await firstCapture());
  expect(uploaded.sha256).toBe(capture.sha256); expect(uploaded.annotation).toEqual({ kind: 'rectangle', x: 0, y: 0, width: uploaded.width, height: uploaded.height });
});

it('rejects a late screenshot and clears unsent text when the window is closed during capture', async()=>{
  const {host}=mount();await expect.poll(()=>surface.opens).toBe(1);
  let complete!: (value:{png:Uint8Array})=>void;
  window.redevenDesktopShell!.captureScreenshot=()=>new Promise(resolve=>{complete=resolve;});
  select(host);await expect.poll(()=>Boolean(complete)).toBe(true);
  await page.getByRole('textbox', {name:'What would you like Flower to change?'}).fill('Pending review');
  await page.getByRole('dialog', {name:'Comment', exact:true}).getByRole('button', {name:'Discard comments and exit'}).click();
  complete({png:new Uint8Array([1])});
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  expect(await loadAppComment(id)).toBeUndefined();
  expect(surface.props!.selectionEnabled).toBe(false);
});

it.each([{width:1280,theme:'light'},{width:1280,theme:'dark'},{width:390,theme:'dark'},{width:320,theme:'light'}])('keeps the annotated attachment card inside the viewport at $width in $theme',async({width,theme})=>{
  await page.viewport(width,800);document.documentElement.classList.add(theme);
  const {host}=mount();await expect.poll(()=>surface.opens).toBe(1);
  if(width<720)await page.getByRole('tab',{name:'Preview',exact:true}).click();
  await selectFrozen(host);await page.getByRole('textbox',{name:'What would you like Flower to change?'}).fill('Keep this scene stable and refine the selected clock.');
  await page.screenshot({path:`__screenshots__/snapshot-comment-${width}-${theme}.png`});
  const panel=document.querySelector('.plugin-snapshot-comment')!;expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  expect(panel.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
  expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(width);
  expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(800);
  const attachment = panel.querySelector<HTMLButtonElement>('.plugin-comment-attachment')!;
  const image = attachment.querySelector('img')!;
  const box = image.getBoundingClientRect();
  expect(attachment.textContent).toBe('');
  expect(box.toJSON()).toEqual(attachment.getBoundingClientRect().toJSON());
  expect(box.height).toBeGreaterThan(75);
  expect(box.width / box.height).toBeCloseTo(image.naturalWidth / image.naturalHeight, 2);
  if (width < 720) {
    const send = document.querySelector<HTMLElement>('.plugin-snapshot-comment .floe-prompt-card-submit')!;
    expect(send.getBoundingClientRect().top).toBeGreaterThanOrEqual(box.bottom);
  }
  document.documentElement.classList.remove(theme);
});

it('keeps the live canvas and composer on package conflict and sends one explicit repair request', async () => {
  const fixture = mount('Focus Timer', true);
  await expect.poll(() => surface.opens).toBe(1);
  const original = fixture.fetch.getMockImplementation()!;
  fixture.fetch.mockImplementation(async input => String(input).endsWith('/inspect')
    ? Response.json({ error: { code: 'app_author_package_conflict', message: 'raw integrity error' } }, { status: 409 })
    : original(input));
  const frame = fixture.host.querySelector('iframe');
  await page.getByRole('textbox', { name: 'Ordinary draft' }).fill('Keep this unsent note');
  await page.getByRole('button', { name: 'Install in this environment', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Ask Flower to fix', exact: true })).toBeVisible();
  expect(fixture.host.querySelector('iframe')).toBe(frame);
  expect(surface.closes).toBe(0);
  expect(fixture.fetch.mock.calls.some(([url]) => /\/(apply|install)$/.test(String(url)))).toBe(false);
  expect(fixture.submit).not.toHaveBeenCalled();
  expect(fixture.host.textContent).not.toContain('raw integrity error');
  await page.getByRole('button', { name: 'Ask Flower to fix', exact: true }).click();
  expect(fixture.submit).toHaveBeenCalledOnce();
  expect(fixture.submit.mock.calls[0][0].prompt).toContain('Preserve app identity and data');
  expect(fixture.submit.mock.calls[0][0].context).toBeUndefined();
  await expect.element(page.getByRole('textbox', { name: 'Ordinary draft' })).toHaveValue('Keep this unsent note');
});

it('resizes with the pointer and keyboard, persists locally and clamps narrow windows without losing the preference', async () => {
  await page.viewport(1280, 800);
  const fixture = mount();
  await expect.poll(() => surface.opens).toBe(1);
  const handle = fixture.host.querySelector<HTMLElement>('[data-app-conversation-resizer]')!;
  const frame = fixture.host.querySelector('iframe');
  const initial = Number(handle.getAttribute('aria-valuenow'));
  await (commands as unknown as { resizePluginConversation: (delta: number) => Promise<void> }).resizePluginConversation(150);
  const resized = Number(handle.getAttribute('aria-valuenow'));
  expect(resized).toBeGreaterThan(initial + 140);
  expect(resized).toBeLessThan(initial + 180);
  expect(fixture.host.querySelector('iframe')).toBe(frame);
  expect(readUIStorageItem('redeven.app-creation.conversation-width.v1')).toBe(String(resized));
  handle.focus(); await userEvent.keyboard('{ArrowRight}');
  const saved = resized + 10;
  expect(readUIStorageItem('redeven.app-creation.conversation-width.v1')).toBe(String(saved));
  await page.viewport(760, 800);
  await expect.poll(() => handle.getAttribute('aria-valuenow')).toBe('400');
  expect(fixture.host.scrollWidth).toBeLessThanOrEqual(760);
  expect(readUIStorageItem('redeven.app-creation.conversation-width.v1')).toBe(String(saved));
  await page.viewport(390, 800);
  await expect.poll(() => fixture.host.querySelector('[data-app-conversation-resizer]')).toBeNull();
  await page.viewport(1280, 800);
  await expect.poll(() => fixture.host.querySelector('[data-app-conversation-resizer]')?.getAttribute('aria-valuenow')).toBe(String(saved));
  dispose?.(); release?.(); fixture.host.remove();
  const reopened = mount();
  await expect.poll(() => reopened.host.querySelector('[data-app-conversation-resizer]')?.getAttribute('aria-valuenow')).toBe(String(saved));
});

it('defers a new preview while a canvas comment is being edited', async () => {
  const fixture = mount();
  await expect.poll(() => surface.opens).toBe(1);
  select(fixture.host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Keep this target while I describe the change');
  const original = fixture.fetch.getMockImplementation()!;
  let applied = false, observed = 0;
  fixture.fetch.mockImplementation(async input => {
    if (String(input).endsWith('/apply')) applied = true;
    if (/\/(apply|status)$/.test(String(input))) {
      observed++;
      return Response.json({ data: {
        artifacts: [{ artifact_id: 'artifact-2', version: '0.2.0', stages: [] }, { artifact_id: 'artifact-1', version: '0.1.0', stages: [] }],
        preview: { artifact_id: applied ? 'artifact-2' : 'artifact-1', plugin_instance_id: 'preview-1', generation: applied ? 2 : 1 },
      } });
    }
    return original(input);
  });
  await expect.poll(() => observed, { timeout: 6000 }).toBeGreaterThan(0);
  expect(applied).toBe(false);
  expect(surface.closes).toBe(0);
  await page.getByRole('region', { name: 'Comment mode', exact: true }).getByRole('button', { name: 'Discard comments and exit', exact: true }).click();
  await expect.poll(() => applied).toBe(true);
  await expect.poll(() => surface.opens).toBe(2);
  expect(await loadAppComment(id)).toBeUndefined();
});

function selectionEvent(host: HTMLElement, phase: 'hover' | 'select' | 'cancel', region = false) {
  const frame = host.querySelector('iframe')!;
  const bounds = { x: .2, y: .3, width: .2, height: .1 };
  surface.props!.onSelection!({ sequence: ++surface.sequence, frameGenerationId: 'frame_current', surfaceHandle: 'surface_current', isCurrent: () => surface.current,
    phase, point: { x: .3, y: .4 }, viewport: { width: frame.clientWidth, height: frame.clientHeight },
    bounds: phase === 'cancel' ? null : bounds,
    target: region || phase === 'cancel' ? null : { tag: 'button', role: 'button', text: 'Start', selector: 'button:nth-of-type(1)', bounds },
  });
}

it('previews hovered DOM bounds before selection and clears them on Escape or stale events', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  selectionEvent(host, 'hover');
  const highlight = host.querySelector<HTMLElement>('[data-app-comment-hover]')!;
  const frame = host.querySelector('iframe')!.getBoundingClientRect();
  expect(highlight.textContent).toContain('button');
  expect(highlight.getBoundingClientRect().width).toBeCloseTo(frame.width * .2, 0);
  expect(highlight.getBoundingClientRect().left).toBeCloseTo(frame.left + frame.width * .2, 0);
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  expect(await loadAppComment(id)).toBeUndefined();
  await page.screenshot({ path: '__screenshots__/comment-mode-hover.png' });
  selectionEvent(host, 'cancel');
  expect(host.querySelector('[data-app-comment-hover]')).toBeNull();
  expect(surface.props!.selectionEnabled).toBe(false);
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  surface.current = false; selectionEvent(host, 'hover'); selectionEvent(host, 'select');
  expect(host.querySelector('[data-app-comment-hover]')).toBeNull();
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
});

it('keeps the first drag painted from release through delayed image decode', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  await expect.poll(() => (host.querySelector('iframe')?.contentWindow as (Window & { framesDrawn?: number }) | null)?.framesDrawn ?? 0).toBeGreaterThan(1);
  const grab = vi.spyOn(window.redevenDesktopShell!, 'captureScreenshot');
  let finish!: () => void;
  const held = new Promise<void>(resolve => { finish = resolve; });
  const decode = HTMLImageElement.prototype.decode;
  vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(async function (this: HTMLImageElement) { await held; return decode.call(this); });
  try {
    await page.getByRole('button', { name: 'Comment', exact: true }).click();
    selectionEvent(host, 'hover'); expect(grab).not.toHaveBeenCalled();
    selectionEvent(host, 'hover', true);
    const hover = host.querySelector<HTMLElement>('.plugin-comment-hover')!;
    await expect.poll(() => host.querySelector('.plugin-comment-drag-image') && getComputedStyle(hover).opacity).toBe('1');
    const before = hover.getBoundingClientRect();
    selectionEvent(host, 'select', true);
    const visibleBox = () => [...host.querySelectorAll<SVGRectElement>('g[data-annotation-index="0"] rect:not([data-annotation-marker])')].some(rect => {
      const box = rect.getBoundingClientRect();
      return Math.abs(box.x - before.x) < 2 && Math.abs(box.width - before.width) < 2 && rect.checkVisibility({ opacityProperty: true });
    });
    for (let frame = 0; frame < 5; frame++) { await new Promise(requestAnimationFrame); expect(visibleBox(), `Missing drag ${JSON.stringify(before)} on frame ${frame}`).toBe(true); }
    finish();
    await expect.poll(() => host.querySelector('.plugin-comment-capture-plane')).toBeNull();
    expect(visibleBox()).toBe(true); expect(grab).toHaveBeenCalledOnce();
  } finally { finish(); }
});

it('discards a slow first drag sample on Escape without restoring a frame or a mark', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  let finish!: () => void;
  const bridge = vi.spyOn(window.redevenDesktopShell!, 'captureScreenshot').mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ png: new Uint8Array([1]) });
  }));
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  selectionEvent(host, 'hover', true);
  await expect.poll(() => bridge.mock.calls.length).toBe(1);
  selectionEvent(host, 'select', true); selectionEvent(host, 'cancel'); finish();
  await new Promise(requestAnimationFrame);
  expect(host.querySelector('.plugin-comment-drag-image, .plugin-comment-capture-plane, .plugin-comment-frozen-canvas')).toBeNull();
  expect(await loadAppComment(id)).toBeUndefined();
});

it.each([false, true])('captures a selected target with DOM metadata only for an element (region=%s)', async region => {
  const { host, submit } = mount(); await expect.poll(() => surface.opens).toBe(1);
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  selectionEvent(host, 'select', region);
  await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
  const draft = (await loadAppComment(id))!, comment = draft.comments[0];
  expect(comment.regions[0]?.annotation).toEqual({ kind: 'rectangle', x: expect.closeTo(draft.capture!.width * .2, 4), y: expect.closeTo(draft.capture!.height * .3, 4),
    width: expect.closeTo(draft.capture!.width * .2, 4), height: expect.closeTo(draft.capture!.height * .1, 4) });
  expect(Boolean(comment.regions[0]?.target)).toBe(!region);
  expect(surface.props!.selectionEnabled).toBe(true);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Refine this region');
  await page.getByRole('button', { name: 'Ask Flower to change', exact: true }).click();
  await expect.poll(() => submit.mock.calls.length).toBe(1);
  const context = submit.mock.calls[0][0].context!.context[0];
  if (context.kind !== 'text_snapshot') throw new Error('Missing visual context');
  const visual = JSON.parse(context.content).visual_comment;
  expect(visual.comments[0].regions[0].dom_target).toEqual(region ? undefined : { ...comment.regions[0]?.target, bounds_coordinate_system: 'normalized-preview-viewport' });
  expect(visual.comments[0].regions[0].marker).toBe(1);
});

it.each([390, 1280].flatMap(width => ['light', 'dark'].map(theme => ({ width, theme }))))('sends multiple comments on one immutable image with matching numbered targets at $width px in $theme', async ({ width, theme }) => {
  await page.viewport(width, 800);
  document.documentElement.classList.add(theme);
  const { host, submit } = mount(); await expect.poll(() => surface.opens).toBe(1);
  if (width < 720) {
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Comment', exact: true }).click();
  } else await page.getByRole('button', { name: 'Comment', exact: true }).click();
  selectionEvent(host, 'select');
  await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Make this button prominent');
  const initial = (await loadAppComment(id))!;
  await page.getByRole('button', { name: 'View or adjust screenshot', exact: true }).click();
  await page.getByRole('dialog', { name: 'Screenshot', exact: true }).getByRole('button', { name: 'New comment', exact: true }).click();
  await expect.element(page.getByText('Click or drag on the screenshot to place a comment.')).toBeVisible();
  // A new selection can start inside a previous region; only its numbered pin selects it.
  await (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number; end?: { x: number; y: number } }) => Promise<void> })
    .selectPluginScreenshotPoint({ x: .3, y: .38, end: { x: .55, y: .6 } });
  await page.getByRole('textbox', { name: 'Comment', exact: true }).fill('Increase the spacing here');
  const saved = (await loadAppComment(id))!;
  expect(saved.comments).toHaveLength(2); expect(saved.comments[0].regions[0]?.target).toBeDefined(); expect(saved.comments[1].regions[0]?.target).toBeUndefined();
  expect(saved.comments[1].regions[0]?.annotation?.kind).toBe('rectangle');
  expect(saved.capture!.sha256).toBe(initial.capture!.sha256);
  expect([...document.querySelectorAll('.plugin-comment-detail svg text')].map(item => item.textContent).sort()).toEqual(['1', '2']);
  await page.screenshot({ path: `__screenshots__/multi-comment-review-${width}-${theme}.png` });
  const dialog = document.querySelector<HTMLElement>('.plugin-comment-detail')!;
  expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
  expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(width);
  if (theme === 'dark') {
    await page.getByRole('dialog', { name: 'Screenshot', exact: true }).getByRole('button', { name: 'Send comments (2)', exact: true }).click();
  } else {
    await page.getByRole('dialog', { name: 'Screenshot', exact: true }).getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Send comments (2)', exact: true }).click();
  }
  await expect.poll(() => submit.mock.calls.length).toBe(1);
  const sent = submit.mock.calls[0][0]; expect(sent.files).toHaveLength(2);
  expect(sent.prompt).toBe('[1] Make this button prominent\n\n[2] Increase the spacing here');
  const item = sent.context!.context[0]; if (item.kind !== 'text_snapshot') throw new Error('Missing image context');
  const visual = JSON.parse(item.content).visual_comment;
  expect(visual.comments).toEqual(saved.comments.map((comment, index) => ({ text: comment.text, regions: [{ marker: index + 1, annotation: comment.regions[0]?.annotation,
    ...(comment.regions[0]?.target ? { dom_target: { ...comment.regions[0]?.target, bounds_coordinate_system: 'normalized-preview-viewport' } } : {}) }] })));
  expect(await screenshotSHA256(sent.files![0])).toBe(visual.annotated_sha256);
  expect(await screenshotSHA256(sent.files![1])).toBe(initial.capture!.sha256);
  const bitmap = await createImageBitmap(sent.files![0]);
  const rendered = document.createElement('canvas'); rendered.width = bitmap.width; rendered.height = bitmap.height;
  const paint = rendered.getContext('2d')!; paint.drawImage(bitmap, 0, 0); bitmap.close();
  for (const comment of saved.comments) {
    const mark = comment.regions[0].annotation;
    const pixel = paint.getImageData(Math.round(mark.x), Math.round(mark.y), 1, 1).data;
    expect(pixel[0]).toBeLessThan(100); expect(pixel[1]).toBeGreaterThan(60); expect(pixel[1]).toBeLessThan(170); expect(pixel[2]).toBeGreaterThan(200);
  }
});

it('edits, deletes and renumbers screenshot comments without replacing their source', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('First comment');
  const initial = (await loadAppComment(id))!.capture!;
  await page.getByRole('button', { name: 'View or adjust screenshot', exact: true }).click();
  await page.getByRole('dialog', { name: 'Screenshot', exact: true }).getByRole('button', { name: 'New comment', exact: true }).click();
  await expect.element(page.getByText('Click or drag on the screenshot to place a comment.')).toBeVisible();
  await (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number }) => Promise<void> }).selectPluginScreenshotPoint({ x: .7, y: .6 });
  await page.getByRole('textbox', { name: 'Comment', exact: true }).fill('Second comment');
  await page.getByRole('button', { name: 'Remove comment 1', exact: true }).click();
  await expect.element(page.getByRole('textbox', { name: 'Comment', exact: true })).toHaveValue('Second comment');
  await page.getByRole('textbox', { name: 'Comment', exact: true }).fill('Retained second comment');
  const saved = (await loadAppComment(id))!;
  expect(saved.comments).toHaveLength(1); expect(saved.comments[0].regions[0]?.target).toBeUndefined();
  expect(saved.capture!.sha256).toBe(initial.sha256);
  expect([...document.querySelectorAll('.plugin-comment-detail svg text')].map(item => item.textContent)).toEqual(['1']);
  await page.getByRole('dialog', { name: 'Screenshot', exact: true }).getByRole('button', { name: 'Close' }).click();
  await expect.element(page.getByRole('textbox', { name: 'What would you like Flower to change?' })).toHaveValue('Retained second comment');
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change', exact: true })).toBeEnabled();
});

it('adds a comment directly on the frozen preview and reopens an existing numbered pin', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('First target');
  const original = (await firstCapture()).sha256;
  await page.getByRole('button', { name: 'New comment', exact: true }).click();
  await (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number }) => Promise<void> }).selectPluginScreenshotPoint({ x: .75, y: .7 });
  await expect.element(page.getByRole('textbox', { name: 'What would you like Flower to change?' })).toHaveValue('');
  await expect.element(page.getByRole('button', { name: 'Send comments (2)', exact: true })).toBeDisabled();
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Second target');
  await page.getByRole('button', { name: 'Add region', exact: true }).click();
  const image = host.querySelector('.plugin-comment-frozen-canvas svg')!.getBoundingClientRect();
  const pin = host.querySelector('.plugin-comment-frozen-canvas [data-annotation-index="0"] rect[data-annotation-marker]')!.getBoundingClientRect();
  await (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number }) => Promise<void> }).selectPluginScreenshotPoint({
    x: (pin.x + pin.width / 2 - image.x) / image.width, y: (pin.y + pin.height / 2 - image.y) / image.height,
  });
  await expect.element(page.getByRole('textbox', { name: 'What would you like Flower to change?' })).toHaveValue('First target');
  await expect.element(page.getByRole('button', { name: 'Send comments (2)', exact: true })).toBeEnabled();
  const draft = (await loadAppComment(id))!;
  expect(draft.comments.map(comment => comment.text)).toEqual(['First target', 'Second target']);
  expect(draft.capture!.sha256).toBe(original);
  expect(document.querySelector('.plugin-comment-detail')).toBeNull();
});

it('shows a labeled comment entry in the preview at desktop and narrow widths', async () => {
  mount(); await expect.poll(() => surface.opens).toBe(1);
  const entry = page.getByRole('button', { name: 'Comment', exact: true });
  await expect.element(entry).toHaveTextContent('Comment');
  await page.viewport(390, 800);
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await expect.element(entry).toBeVisible();
  await expect.element(entry).toHaveTextContent('Comment');
});

it.each(['toolbar', 'editor', 'review', 'canvas', 'iframe'] as const)('discards the entire review and undo history when exiting from %s', async route => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Discard this review');
  if (route === 'toolbar') await page.getByRole('region', { name: 'Comment mode', exact: true }).getByRole('button', { name: 'Discard comments and exit', exact: true }).click();
  else if (route === 'iframe') selectionEvent(host, 'cancel');
  else {
    if (route === 'review') await page.getByRole('button', { name: 'View or adjust screenshot', exact: true }).click();
    if (route === 'canvas') await page.getByRole('button', { name: 'Add region', exact: true }).click();
    await userEvent.keyboard('{Escape}');
  }
  await expect.poll(() => loadAppComment(id)).toBeUndefined();
  await expect.poll(() => host.querySelector('.plugin-comment-frozen-canvas')).toBeNull();
  expect(surface.props!.selectionEnabled).toBe(false);
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Undo comment change', exact: true })).toBeDisabled();
  await expect.element(page.getByRole('button', { name: 'Redo comment change', exact: true })).toBeDisabled();
  selectionEvent(host, 'hover');
  expect(host.querySelector('[data-app-comment-hover]')).not.toBeNull();
});

it('exits comment mode from the floating window close button without sending or retaining the review', async () => {
  const { host, submit } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Unsent comment');
  await page.getByRole('dialog', { name: 'Comment', exact: true }).getByRole('button', { name: 'Discard comments and exit', exact: true }).click();
  expect(surface.props!.selectionEnabled).toBe(false);
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  await expect.poll(() => host.querySelector('.plugin-comment-frozen-canvas')).toBeNull();
  await expect.poll(() => loadAppComment(id)).toBeUndefined();
  expect(submit).not.toHaveBeenCalled();
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Undo comment change', exact: true })).toBeDisabled();
  await expect.element(page.getByRole('button', { name: 'Redo comment change', exact: true })).toBeDisabled();
});

it('cancels an in-flight first screenshot and rejects its late result', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  let complete!: (value: { png: Uint8Array }) => void;
  window.redevenDesktopShell!.captureScreenshot = () => new Promise(resolve => { complete = resolve; });
  select(host); await expect.poll(() => Boolean(complete)).toBe(true);
  await expect.poll(() => getComputedStyle(host.querySelector('.plugin-comment-toolbar')!).opacity).toBe('1');
  await page.getByRole('region', { name: 'Comment mode', exact: true }).getByRole('button', { name: 'Discard comments and exit', exact: true }).click();
  complete({ png: new Uint8Array([1]) });
  await expect.poll(() => loadAppComment(id)).toBeUndefined();
  expect(surface.props!.selectionEnabled).toBe(false);
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  expect(document.querySelector('[role="alert"]')).toBeNull();
});

it.each([320, 1280])('keeps the floating editor parked through seven drawn regions at %ipx', async width => {
  await page.viewport(width, 800);
  const { host, submit } = mount(); await expect.poll(() => surface.opens).toBe(1);
  if (width < 720) await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  selectionEvent(host, 'select', true);
  const editor = page.getByRole('textbox', { name: 'What would you like Flower to change?' });
  await editor.fill('Align these tiles');
  const original = (await loadAppComment(id))!;
  const frame = host.querySelector('iframe')!.getBoundingClientRect().toJSON();
  const parked = editor.element().closest('.plugin-snapshot-comment')!;
  const place = (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number; end: { x: number; y: number } }) => Promise<void> }).selectPluginScreenshotPoint;
  for (let i = 0; i < 6; i++) {
    const x = .06 + i * .14;
    await place({ x, y: .9, end: { x: x + .08, y: .82 } });
  }
  await expect.poll(() => host.querySelectorAll('.plugin-comment-frozen-canvas [data-annotation-index]').length).toBe(7);
  expect(parked.isConnected).toBe(true);
  await expect.element(editor).toBeVisible();
  await page.getByRole('button', { name: 'Add region', exact: true }).click();
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  const toolbar = page.getByRole('region', { name: 'Comment mode', exact: true });
  const resume = toolbar.getByRole('button', { name: 'Write comment', exact: true });
  await expect.element(resume).toBeVisible();
  expect(resume.element().textContent).toContain('Write comment');
  expect(toolbar.element().getBoundingClientRect().height).toBe(width < 720 ? 48 : 44);
  expect(host.querySelector('iframe')!.getBoundingClientRect().toJSON()).toEqual(frame);
  (toolbar.getByRole('button', { name: 'Review comments (1)' }).element() as HTMLButtonElement).focus();
  await userEvent.keyboard('{Tab}');
  await expect.element(resume).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.element(editor).toHaveFocus();
  await expect.element(editor).toHaveValue('Align these tiles');
  await expect.element(page.getByRole('button', { name: 'Select region 7', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect((await loadAppComment(id))!.comments.map(c => c.id)).toEqual([original.comments[0].id]);
  await page.getByRole('button', { name: 'Ask Flower to change', exact: true }).click();
  await expect.poll(() => submit.mock.calls[0]?.[0].prompt).toBe('[1, 2, 3, 4, 5, 6, 7] Align these tiles');
});

it('groups successive regions under one description and undoes region changes without losing that text', async () => {
  const { host, submit } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  const first = (await loadAppComment(id))!;
  const place = (point: { x: number; y: number }) => (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number }) => Promise<void> }).selectPluginScreenshotPoint(point);
  await page.getByRole('button', { name: 'Add region', exact: true }).click();
  await place({ x: .7, y: .2 });
  await expect.poll(async () => (await loadAppComment(id))!.comments[0].regions.length).toBe(2);
  await page.getByRole('button', { name: 'Add region', exact: true }).click();
  await place({ x: .15, y: .8 });
  const saved = (await loadAppComment(id))!;
  expect(saved.comments).toHaveLength(1);
  expect(saved.comments[0].regions).toHaveLength(3);
  await expect.poll(() => document.activeElement).toBe(document.querySelector('.plugin-snapshot-comment textarea'));
  await userEvent.keyboard('{Control>}{z}{/Control}');
  await expect.poll(async () => (await loadAppComment(id))!.comments[0].regions).toEqual(saved.comments[0].regions.slice(0, 2));
  await userEvent.keyboard('{Meta>}{Shift>}{z}{/Shift}{/Meta}');
  await expect.poll(async () => (await loadAppComment(id))!.comments[0].regions).toEqual(saved.comments[0].regions);
  expect(saved.comments[0].regions[0]).toEqual(first.comments[0].regions[0]);
  const editor = page.getByRole('textbox', { name: 'What would you like Flower to change?' });
  await editor.fill('Make these roofs brighter');
  await page.getByRole('button', { name: 'Undo comment change', exact: true }).click();
  await expect.poll(async () => (await loadAppComment(id))!.comments[0].regions.length).toBe(2);
  await expect.element(editor).toHaveValue('Make these roofs brighter');
  await page.getByRole('button', { name: 'Redo comment change', exact: true }).click();
  await expect.poll(async () => (await loadAppComment(id))!.comments[0].regions).toEqual(saved.comments[0].regions);
  await page.getByRole('button', { name: 'Select region 3', exact: true }).click();
  await page.getByRole('button', { name: 'Remove region 2', exact: true }).click();
  await expect.poll(async () => (await loadAppComment(id))!.comments[0].regions.length).toBe(2);
  await expect.element(page.getByRole('button', { name: 'Select region 2', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Undo comment change', exact: true }).click();
  await expect.element(editor).toHaveValue('Make these roofs brighter');
  await expect.element(page.getByRole('button', { name: 'Select region 3', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Ask Flower to change', exact: true }).click();
  await expect.poll(() => submit.mock.calls.length).toBe(1);
  const sent = submit.mock.calls[0][0];
  expect(sent.prompt).toBe('[1, 2, 3] Make these roofs brighter');
  const item = sent.context!.context[0]; if (item.kind !== 'text_snapshot') throw new Error('Missing context');
  const visual = JSON.parse(item.content).visual_comment;
  expect(visual.schema).toBe(3);
  expect(visual.comments).toHaveLength(1);
  expect(visual.comments[0].regions.map((region: { marker: number }) => region.marker)).toEqual([1, 2, 3]);
  expect(await screenshotSHA256(sent.files![1])).toBe(first.capture!.sha256);
});

it.each(['de-DE', 'fr-FR', 'ru-RU', 'zh-CN'] as const)('keeps comment recovery controls inside a 320 px preview in %s', async locale => {
  await page.viewport(320, 800); writeStoredLanguagePreference(locale);
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  await page.elementLocator(host.querySelector('[role="tab"][id="plugin-creation-tab-preview"]')!).click();
  await expect.poll(() => host.querySelector('.plugin-comment-entry')).not.toBeNull();
  await page.elementLocator(host.querySelector('.plugin-comment-entry')!).click();
  select(host); await expect.poll(async () => Boolean((await loadAppComment(id))?.capture)).toBe(true);
  const toolbar = host.querySelector<HTMLElement>('.plugin-comment-toolbar')!;
  expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
  for (const button of toolbar.querySelectorAll('button')) {
    const rect = button.getBoundingClientRect();
    expect(rect.width).toBeGreaterThanOrEqual(44); expect(rect.height).toBeGreaterThanOrEqual(44);
    expect(rect.left).toBeGreaterThanOrEqual(0); expect(rect.right).toBeLessThanOrEqual(320);
  }
  expect(toolbar.getBoundingClientRect().height).toBe(48);
  expect(toolbar.querySelector('.plugin-comment-write')!.getBoundingClientRect().right)
    .toBeLessThanOrEqual(toolbar.querySelector('.plugin-comment-actions')!.getBoundingClientRect().left);
});


it('reuses the existing header without consuming preview height and adds the next comment directly on the canvas', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  const toolbar = host.querySelector('.plugin-comment-toolbar')!;
  expect(toolbar.parentElement).toBe(host.querySelector('.plugin-creation-toolbar'));
  expect(toolbar.getBoundingClientRect().height).toBe(44);
  const initial = host.querySelector('iframe')!.getBoundingClientRect().toJSON();
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  expect(host.querySelector('iframe')!.getBoundingClientRect().toJSON()).toEqual(initial);
  selectionEvent(host, 'select');
  const editor = page.getByRole('textbox', { name: 'What would you like Flower to change?' });
  await expect.element(editor).toBeVisible();
  await editor.fill('First thoughtful comment');
  await page.getByRole('button', { name: 'New comment', exact: true }).click();
  expect(document.querySelector('.plugin-comment-detail')).toBeNull();
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  await (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number }) => Promise<void> }).selectPluginScreenshotPoint({ x: .8, y: .7 });
  await expect.element(editor).toHaveValue('');
  await editor.fill('Second thoughtful comment');
  expect((await loadAppComment(id))!.comments.map(item => item.text)).toEqual(['First thoughtful comment', 'Second thoughtful comment']);
  await page.getByRole('button', { name: 'Review comments (2)', exact: true }).click();
  await expect.element(page.getByRole('dialog', { name: 'Screenshot', exact: true })).toBeVisible();
  expect(toolbar.getBoundingClientRect().height).toBe(44);
});

it.each([390, 1280].flatMap(width => ['light', 'dark'].map(theme => ({ width, theme }))))('places several image regions before writing, restores them and sends matching comments at $width px in $theme', async ({ width, theme }) => {
  await page.viewport(width, 800); document.documentElement.classList.add(theme);
  const first = mount(); await expect.poll(() => surface.opens).toBe(1);
  if (width < 720) await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  const capture = vi.spyOn(window.redevenDesktopShell!, 'captureScreenshot');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  selectionEvent(first.host, 'select', true);
  const editor = page.getByRole('textbox', { name: 'What would you like Flower to change?' });
  await expect.element(editor).toBeVisible();
  await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
  const initial = (await loadAppComment(id))!;
  const add = page.getByRole('button', { name: 'New comment', exact: true });
  // Regression: the screenshot's empty editor used to disable Add comment.
  await expect.element(add).toBeEnabled();
  await add.click();
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  const place = (point: { x: number; y: number; end?: { x: number; y: number } }) => (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number; end?: { x: number; y: number } }) => Promise<void> }).selectPluginScreenshotPoint(point);
  await place({ x: .55, y: .6, end: { x: .85, y: .8 } });
  await expect.element(page.getByRole('button', { name: 'Send comments (2)', exact: true })).toBeDisabled();
  // The detailed review must retain blanks as well, including overlapping regions.
  await page.getByRole('button', { name: 'View or adjust screenshot', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Screenshot', exact: true });
  await dialog.getByRole('button', { name: 'New comment', exact: true }).click();
  await place({ x: .3, y: .38, end: { x: .55, y: .6 } });
  const saved = (await loadAppComment(id))!;
  expect(saved.comments).toHaveLength(3);
  expect(saved.comments[0]).toEqual(initial.comments[0]);
  expect(saved.comments.every(comment => !comment.text && !comment.regions[0]?.target && comment.regions[0]?.annotation?.kind === 'rectangle')).toBe(true);
  expect(saved.capture!.sha256).toBe(initial.capture!.sha256);
  expect(capture).toHaveBeenCalledTimes(1);
  const review = document.querySelector('.plugin-comment-detail')!;
  for (const element of document.querySelectorAll('.plugin-comment-toolbar button, .plugin-comment-detail button, .plugin-comment-detail svg[role="img"], .plugin-comment-detail [data-annotation-index] text, .plugin-comment-detail [data-corner]')) {
    expect(getComputedStyle(element).cursor).toBe('default');
  }
  expect(review.querySelectorAll('[data-corner]').length).toBe(4);
  await dialog.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await dialog.getByRole('button', { name: 'Pan image', exact: true }).click();
  expect(getComputedStyle(review.querySelector('svg[role="img"]')!).cursor).toBe('default');
  await expect.element(dialog.getByRole('button', { name: 'Send comments (3)', exact: true })).toBeDisabled();
  await page.screenshot({ path: `__screenshots__/unwritten-regions-${width}-${theme}.png` });
  dispose?.(); release?.(); first.host.remove();
  const second = mount();
  if (width < 720) await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await page.getByRole('button', { name: 'Resume comments', exact: false }).click();
  await expect.element(editor).toBeVisible();
  expect((await loadAppComment(id))!.comments).toEqual(saved.comments);
  expect((await firstCapture()).sha256).toBe(initial.capture!.sha256);
  const descriptions = ['Stabilize the church clock', 'Refine the market roofs', 'Make the castle windows brighter'];
  for (let index = 0; index < descriptions.length; index++) {
    await page.getByRole('group', { name: 'Comments', exact: true }).getByRole('button', { name: `Comment ${index + 1}`, exact: true }).click();
    await editor.fill(descriptions[index]);
    if (index < descriptions.length - 1) await expect.element(page.getByRole('button', { name: 'Send comments (3)', exact: true })).toBeDisabled();
  }
  await page.getByRole('button', { name: 'Send comments (3)', exact: true }).click();
  await expect.poll(() => second.submit.mock.calls.length).toBe(1);
  const sent = second.submit.mock.calls[0][0];
  expect(sent.prompt).toBe(descriptions.map((text, index) => `[${index + 1}] ${text}`).join('\n\n'));
  expect(sent.files).toHaveLength(2);
  const context = sent.context!.context[0]; if (context.kind !== 'text_snapshot') throw new Error('Missing image context');
  const visual = JSON.parse(context.content).visual_comment;
  expect(visual.comments).toEqual(saved.comments.map((comment, index) => ({ text: descriptions[index], regions: [{ marker: index + 1, annotation: comment.regions[0]?.annotation }] })));
  expect(await screenshotSHA256(sent.files![0])).toBe(visual.annotated_sha256);
  expect(await screenshotSHA256(sent.files![1])).toBe(initial.capture!.sha256);
});

it('keeps all unwritten markers at the limit and allows placement again after removal', async () => {
  const first = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(first.host);
  const initial = (await loadAppComment(id))!;
  dispose?.(); release?.(); first.host.remove();
  const comments = Array.from({ length: PLUGIN_COMMENT_LIMIT }, (_, index) => ({ id: `region-${index}`, text: '',
    regions: [{ annotation: { kind: 'point' as const, x: initial.capture!.width * (.05 + index % 5 * .12), y: initial.capture!.height * (.3 + Math.floor(index / 5) * .12) } }] }));
  await saveAppComment(id, { ...initial, comments });
  mount();
  await page.getByRole('button', { name: 'Resume comments', exact: false }).click();
  await expect.element(page.getByRole('button', { name: 'New comment', exact: true })).toBeDisabled();
  // Direct gestures must obey the same limit without replacing an unwritten marker.
  const place = () => (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number }) => Promise<void> }).selectPluginScreenshotPoint({ x: .85, y: .85 });
  await place();
  await expect.element(page.getByRole('alert')).toBeVisible();
  expect((await loadAppComment(id))!.comments).toEqual(comments);
  await page.getByRole('button', { name: 'Remove comment 1', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'New comment', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'New comment', exact: true }).click();
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  await place();
  const saved = (await loadAppComment(id))!;
  expect(saved.comments).toHaveLength(PLUGIN_COMMENT_LIMIT);
  expect(saved.comments.slice(0, -1)).toEqual(comments.slice(1));
  expect(saved.comments.at(-1)!.id).not.toBe(comments[0].id);
  expect(saved.capture!.sha256).toBe(initial.capture!.sha256);
});

it('undoes placement without erasing descriptions written later on surviving markers', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('button', { name: 'New comment', exact: true }).click();
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  await (commands as unknown as { selectPluginScreenshotPoint: (point: { x: number; y: number }) => Promise<void> }).selectPluginScreenshotPoint({ x: .8, y: .8 });
  const editor = page.getByRole('textbox', { name: 'What would you like Flower to change?' });
  await editor.fill('Second description');
  await page.getByRole('group', { name: 'Comments', exact: true }).getByRole('button', { name: 'Comment 1', exact: true }).click();
  await editor.fill('First description written after placement');
  const saved = (await loadAppComment(id))!;
  await page.getByRole('button', { name: 'Undo comment change', exact: true }).click();
  await expect.poll(async () => (await loadAppComment(id))!.comments).toEqual(saved.comments.slice(0, 1));
  await expect.element(editor).toHaveValue('First description written after placement');
  await page.getByRole('button', { name: 'Redo comment change', exact: true }).click();
  await expect.poll(async () => (await loadAppComment(id))!.comments).toEqual(saved.comments);
});

it('retains completed iframe drags in order while the first screenshot is pending', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  const take = window.redevenDesktopShell!.captureScreenshot!;
  let releaseCapture!: () => void;
  const gate = new Promise<void>(resolve => { releaseCapture = resolve; });
  const capture = vi.spyOn(window.redevenDesktopShell!, 'captureScreenshot').mockImplementation(async request => { await gate; return take(request); });
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  selectionEvent(host, 'select');
  await expect.poll(() => capture.mock.calls.length).toBe(1);
  selectionEvent(host, 'select'); // Another DOM click is not an image drag.
  selectionEvent(host, 'select', true);
  selectionEvent(host, 'select', true);
  releaseCapture();
  await expect.poll(async () => (await loadAppComment(id))?.comments[0].regions.length).toBe(3);
  const regions = (await loadAppComment(id))!.comments[0].regions;
  expect(regions.map(r => r.target?.tag)).toEqual(['button', undefined, undefined]);
  expect(capture).toHaveBeenCalledOnce();
});

it('keeps inspection active during screenshot acquisition and cancels it through the iframe', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  let complete!: (value: { png: Uint8Array }) => void;
  window.redevenDesktopShell!.captureScreenshot = () => new Promise(resolve => { complete = resolve; });
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  selectionEvent(host, 'select');
  await expect.poll(() => Boolean(complete)).toBe(true);
  expect(surface.props!.selectionEnabled).toBe(true);
  selectionEvent(host, 'select', true);
  selectionEvent(host, 'cancel');
  expect(surface.props!.selectionEnabled).toBe(false);
  complete({ png: new Uint8Array([1]) });
  await expect.poll(() => document.querySelector('.plugin-snapshot-comment')).toBeNull();
  expect(await loadAppComment(id)).toBeUndefined();
  expect(document.querySelector('[role="alert"]')).toBeNull();
});

it('keeps the frozen image at the live frame size and places the editor outside the selected rectangle', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  const style = document.createElement('style'); style.textContent = '::-webkit-scrollbar { width: 15px; height: 15px; }'; document.head.append(style);
  try {
    await page.getByRole('button', { name: 'Comment', exact: true }).click();
    selectionEvent(host, 'select', true);
    await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
    const frame = host.querySelector('iframe')!.getBoundingClientRect();
    await expect.poll(() => {
      const image = host.querySelector('.plugin-comment-frozen-canvas svg')?.getBoundingClientRect();
      return image ? Math.max(Math.abs(image.width - frame.width), Math.abs(image.height - frame.height), Math.abs(image.x - frame.x), Math.abs(image.y - frame.y)) : Infinity;
    }).toBeLessThan(1);
    const snapshot = (await loadAppComment(id))!, region = snapshot.comments[0].regions[0].annotation;
    if (region.kind !== 'rectangle') throw new Error('Expected rectangle');
    const scale = frame.width / snapshot.capture!.width;
    const left = frame.x + region.x * scale, top = frame.y + region.y * scale;
    await expect.poll(() => {
      const card = document.querySelector('.plugin-snapshot-comment')!.getBoundingClientRect();
      return Math.max(0, Math.min(card.right, left + region.width * scale) - Math.max(card.left, left))
        * Math.max(0, Math.min(card.bottom, top + region.height * scale) - Math.max(card.top, top));
    }).toBe(0);
    expect(document.querySelector('.plugin-snapshot-comment h2')!.textContent).toBe('Comment');
    expect(document.querySelectorAll('.plugin-comment-card-marker')).toHaveLength(0);
    expect(document.querySelectorAll('.plugin-comment-region-chip')).toHaveLength(1);
  } finally { style.remove(); }
});
