import '../../index.css';
import { onCleanup, onMount, type ComponentProps } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page, commands, userEvent } from 'vitest/browser';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { createFlowerComposerDraftCoordinator, type FlowerConversationParts, type FlowerEmbeddedConversation } from '../../../../../flower_ui/src';
import { readUIStorageItem, removeUIStorageItem, writeUIStorageItem } from '../services/uiStorage';
import { bindSessionHTTP } from '../services/sessionHTTP';
import { I18nProvider } from '../i18n';
import { writeStoredLanguagePreference } from '../i18n/storage';
import { PluginCreationWorkspace } from './PluginCreationWorkspace';
import { loadPluginComment, removePluginComposer } from './pluginComposerPersistence';
import { screenshotSHA256 } from './pluginCommentSnapshot';
import { buildDesktopWindowChromeStyleText } from '../../../../../../desktop/src/shared/windowChromeContract';
import { resolveDesktopWindowChromeSnapshot } from '../../../../../../desktop/src/shared/windowChromePlatform';

type PreviewProps = ComponentProps<typeof import('./PluginAuthorPreview').PluginAuthorPreview>;
const surface = { props: undefined as PreviewProps | undefined, opens: 0, closes: 0, current: true, sequence: 0 };
vi.mock('./PluginAuthorPreview', () => ({ PluginAuthorPreview: (props: PreviewProps) => {
  surface.props = props;
  onMount(() => { surface.opens++; props.registerClose(async () => true); });
  onCleanup(() => { surface.closes++; props.registerClose(null); });
  return <iframe title="Preview fixture" srcdoc={`<style>body{margin:0;background:#172b42;color:white}canvas{display:block;width:100%;height:100%}</style><canvas></canvas><script>const c=document.querySelector('canvas'),g=c.getContext('webgl');let frame=0;function draw(){c.width=innerWidth;c.height=innerHeight;g.clearColor(.1,.2,.3,1);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.SCISSOR_TEST);g.scissor(Math.floor((Math.sin(frame/30)+1)*innerWidth/3),innerHeight/3,80,80);g.clearColor(1,.65,.1,1);g.clear(g.COLOR_BUFFER_BIT);g.disable(g.SCISSOR_TEST);window.framesDrawn=++frame;requestAnimationFrame(draw)}draw();</script>`} style={{ width: '100%', height: '100%', border: 0 }} />;
} }));
let dispose: (() => void) | undefined;
let release: (() => void) | undefined;
const id = 'canvas-comment-fixture';
afterEach(async () => { dispose?.(); release?.(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); writeStoredLanguagePreference('en-US'); await removePluginComposer(id); surface.opens = 0; surface.closes = 0; surface.current = true; delete window.redevenDesktopShell; removeUIStorageItem('redeven.plugin-creation.conversation-width.v1'); removeUIStorageItem('redeven.plugin-creation.preview-version:author-1'); await page.viewport(1280, 800); });
function mount(title = 'Focus Timer', pendingUpdate = false) {
  const warn = console.warn;
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    if (String(args[0]).includes('computations created outside')) throw new Error(args.join(' '));
    warn(...args);
  });
  if (pendingUpdate) writeUIStorageItem('redeven.plugin-creation.preview-version:author-1', 'artifact-1');
  let embedded!: FlowerEmbeddedConversation;
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/status')) return Response.json({ data: {
      artifacts: [...(pendingUpdate ? [{ artifact_id: 'artifact-2', version: '0.1.1', stages: [] }] : []), { artifact_id: 'artifact-1', version: '0.1.0', stages: [] }],
      preview: { artifact_id: 'artifact-1', plugin_instance_id: 'preview-1', generation: 1 },
    } });
    if (String(input).endsWith('/catalog/query')) return Response.json({ ok: true, data: { plugins: [{
      plugin_id: 'dev.example.focus', plugin_instance_id: 'preview-1', management_revision: 4,
      manifest: { plugin: { display_name: 'Focus Timer' }, surfaces: [{ kind: 'view', surface_id: 'focus.view' }] },
    }] } });
    return Response.json({ data: { id, title, lifecycle: 'active', revision: 3, workspace_id: 'author-1', thread_id: 'thread-1' } });
  });
  window.redevenDesktopShell = { captureScreenshot: async () => ({ png: new Uint8Array(await (commands as unknown as { capturePluginScreenshot: () => Promise<number[]> }).capturePluginScreenshot()) }) } as typeof window.redevenDesktopShell;
  vi.stubGlobal('fetch', fetch); release = bindSessionHTTP({ fetch, events: async function* () {} });
  const host = document.createElement('div'); host.style.cssText = 'height:800px;width:100%'; document.body.append(host);
  const submit = vi.fn<NonNullable<FlowerConversationParts['submitMessage']>>(async () => true);
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginCreationWorkspace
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
  await page.getByText('Comment', { exact: true }).click();
  await expect.element(page.getByRole('dialog', { name: 'Comment', exact: true })).toBeVisible();
  await expect.element(page.getByRole('tab', { name: 'Preview', exact: true })).toHaveAttribute('aria-selected', 'true');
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
  select(host);
  await expect.element(page.getByRole('img', { name: 'Frozen frame', exact: true })).toBeVisible();
  const capture = (await loadPluginComment(id))!.capture!;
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
  const source = { x: (left + right) / 2, y: (top + bottom) / 2 };
  const bounds = host.querySelector<SVGSVGElement>('[data-floe-image-annotation] svg')!.getBoundingClientRect();
  await page.getByRole('img', { name: 'Frozen frame', exact: true }).click({ position: { x: source.x * bounds.width / capture.width, y: source.y * bounds.height / capture.height } });
  await expect.poll(async () => (await loadPluginComment(id))?.capture?.annotation?.x).toBeCloseTo(source.x, 0);
  await expect.poll(async () => (await loadPluginComment(id))?.capture?.annotation?.y).toBeCloseTo(source.y, 0);
  await expect.element(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
}

it.each([390, 1280])('sends one immutable annotated WebGL screenshot comment at %ipx and retains the live frame', async width => {
  await page.viewport(width, 800);
  const { host, submit } = mount();
  await expect.poll(() => surface.opens).toBe(1);
  if (width < 720) await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  const frame = host.querySelector('iframe');
  await selectFrozen(host);
  const selected = (await loadPluginComment(id))!.capture!;
  expect(selected.annotation?.kind).toBe('point');
  expect(selected.original.size).toBeGreaterThan(500);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Make this clock stable');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  expect((await loadPluginComment(id))!.capture!.annotation).toEqual(selected.annotation);
  await page.getByRole('button', { name: 'Ask Flower to change', exact: true }).click();
  await expect.poll(() => submit.mock.calls.length).toBe(1);
  const input = submit.mock.calls[0][0];
  expect(input.prompt).toBe('Make this clock stable');
  expect(input.files).toHaveLength(2);
  const item = input.context!.context[0];
  if (item.kind !== 'text_snapshot') throw new Error('Expected screenshot reference');
  const visual = JSON.parse(item.content).visual_comment;
  expect(await screenshotSHA256(input.files![0])).toBe(visual.annotated_sha256);
  expect(await screenshotSHA256(input.files![1])).toBe(visual.original_sha256);
  expect(visual).toMatchObject({ artifact_id: 'artifact-1', version: '0.1.0', annotation: selected.annotation, original_sha256: selected.sha256 });
  const decoded = await createImageBitmap(input.files![0]);
  expect(decoded.width).toBe(selected.width); expect(decoded.height).toBe(selected.height); decoded.close();
  expect(host.querySelector('iframe')).toBe(frame); expect(surface.closes).toBe(0);
  await expect.poll(() => loadPluginComment(id)).toBeUndefined();
});

it('retains source pixels and original coordinates across resize, close and draft restoration', async () => {
  const first = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(first.host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Retained image comment');
  const saved = (await loadPluginComment(id))!;
  await page.getByRole('button', { name: 'Phone width', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change' })).toBeEnabled();
  expect((await loadPluginComment(id))!.capture!.annotation).toEqual(saved.capture!.annotation);
  await page.getByRole('button', { name: 'Close comment', exact: true }).click();
  dispose?.(); release?.(); first.host.remove();
  const second = mount();
  await expect.element(page.getByRole('textbox', { name: 'What would you like Flower to change?' })).toHaveValue('Retained image comment');
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change' })).toBeEnabled();
  expect((await loadPluginComment(id))!.capture!.sha256).toBe(saved.capture!.sha256);
  expect(second.submit).not.toHaveBeenCalled();
});

it('retakes without reusing coordinates or losing text and preserves the old frame on capture failure', async () => {
  const {host}=mount(); await expect.poll(()=>surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('textbox', {name:'What would you like Flower to change?'}).fill('Keep the description');
  await page.getByRole('button', {name:'Retake screenshot'}).click();
  await expect.poll(async()=> (await loadPluginComment(id))?.capture?.annotation).toBeUndefined();
  await expect.element(page.getByRole('button', {name:'Ask Flower to change'})).toBeDisabled();
  const original=(await loadPluginComment(id))!.capture!;
  window.redevenDesktopShell!.captureScreenshot=async()=>{throw new Error('Capture failure');};
  await page.getByRole('button', {name:'Retake screenshot'}).click();
  await expect.poll(() => host.querySelector('.plugin-snapshot-error')?.textContent).toContain('Could not capture');
  expect((await loadPluginComment(id))!.capture!.sha256).toBe(original.sha256);
  await expect.element(page.getByRole('textbox', {name:'What would you like Flower to change?'})).toHaveValue('Keep the description');
});

it('retains a frozen draft when another context-menu event arrives and rejects expired frame events', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1);
  surface.current = false; select(host);
  expect(host.querySelector('.plugin-snapshot-comment')).toBeNull();
  surface.current = true; await selectFrozen(host);
  const saved = (await loadPluginComment(id))!.capture!;
  select(host, { x: .8, y: .8 });
  expect((await loadPluginComment(id))!.capture!.annotation).toEqual(saved.annotation);
  expect((await loadPluginComment(id))!.capture!.sha256).toBe(saved.sha256);
});

it('keeps keyboard composition unsent and submits the confirmed frame with the explicit shortcut', async () => {
  const { host, submit } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  await page.getByRole('textbox', { name: 'What would you like Flower to change?' }).fill('Keep the roof');
  const editor = host.querySelector('.plugin-snapshot-editor textarea')!;
  editor.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', ctrlKey: true, isComposing: true }));
  expect(submit).not.toHaveBeenCalled();
  await expect.element(page.getByRole('button', { name: 'Ask Flower to change' })).toBeEnabled();
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  await expect.poll(() => submit.mock.calls.length).toBe(1);
});

it('uploads a reviewed PNG when browser capture is unavailable and clears the old selection', async () => {
  const { host } = mount(); await expect.poll(() => surface.opens).toBe(1); await selectFrozen(host);
  const capture = (await loadPluginComment(id))!.capture!;
  delete window.redevenDesktopShell;
  const files = new DataTransfer(); files.items.add(new File([capture.original], 'review.png', { type: 'image/png' }));
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
  input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  await expect.poll(async () => (await loadPluginComment(id))?.capture?.source).toBe('upload');
  const uploaded = (await loadPluginComment(id))!.capture!;
  expect(uploaded.sha256).toBe(capture.sha256); expect(uploaded.annotation).toBeUndefined();
});

it('rejects a late screenshot after close and retains the comment text', async()=>{
  const {host}=mount();await expect.poll(()=>surface.opens).toBe(1);
  let complete!: (value:{png:Uint8Array})=>void;
  window.redevenDesktopShell!.captureScreenshot=()=>new Promise(resolve=>{complete=resolve;});
  select(host);await expect.poll(()=>Boolean(complete)).toBe(true);
  await page.getByRole('textbox', {name:'What would you like Flower to change?'}).fill('Do not lose this');
  await page.getByRole('button', {name:'Close comment'}).click();complete({png:new Uint8Array([1])});
  await expect.poll(async()=> (await loadPluginComment(id))?.text).toBe('Do not lose this');
  expect((await loadPluginComment(id))!.capture).toBeUndefined();
});

it.each([{width:1280,theme:'light'},{width:1280,theme:'dark'},{width:390,theme:'dark'},{width:320,theme:'light'}])('shows a precise screenshot editor at $width in $theme',async({width,theme})=>{
  await page.viewport(width,800);document.documentElement.classList.add(theme);
  const {host}=mount();await expect.poll(()=>surface.opens).toBe(1);
  if(width<720)await page.getByRole('tab',{name:'Preview',exact:true}).click();
  await selectFrozen(host);await page.getByRole('textbox',{name:'What would you like Flower to change?'}).fill('Keep this scene stable and refine the selected clock.');
  await page.screenshot({path:`__screenshots__/snapshot-comment-${width}-${theme}.png`});
  const panel=host.querySelector('.plugin-snapshot-comment')!;expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  const coordinate = host.querySelector<HTMLElement>('.plugin-snapshot-coordinate')!;
  expect(coordinate.getBoundingClientRect().height).toBeLessThan(50);
  expect(coordinate.scrollWidth).toBeLessThanOrEqual(coordinate.clientWidth);
  if (width < 720) {
    const send = host.querySelector<HTMLElement>('.plugin-snapshot-actions > button')!;
    expect(send.getBoundingClientRect().top).toBeGreaterThanOrEqual(coordinate.getBoundingClientRect().bottom);
  }
  document.documentElement.classList.remove(theme);
});

it('keeps the live canvas and composer on package conflict and sends one explicit repair request', async () => {
  const fixture = mount('Focus Timer', true);
  await expect.poll(() => surface.opens).toBe(1);
  const original = fixture.fetch.getMockImplementation()!;
  fixture.fetch.mockImplementation(async input => String(input).endsWith('/inspect')
    ? Response.json({ error: { code: 'plugin_author_package_conflict', message: 'raw integrity error' } }, { status: 409 })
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
  expect(fixture.submit.mock.calls[0][0].prompt).toContain('Preserve plugin identity and data');
  expect(fixture.submit.mock.calls[0][0].context).toBeUndefined();
  await expect.element(page.getByRole('textbox', { name: 'Ordinary draft' })).toHaveValue('Keep this unsent note');
});

it('resizes with the pointer and keyboard, persists locally and clamps narrow windows without losing the preference', async () => {
  await page.viewport(1280, 800);
  const fixture = mount();
  await expect.poll(() => surface.opens).toBe(1);
  const handle = fixture.host.querySelector<HTMLElement>('[data-plugin-conversation-resizer]')!;
  const frame = fixture.host.querySelector('iframe');
  const initial = Number(handle.getAttribute('aria-valuenow'));
  await (commands as unknown as { resizePluginConversation: (delta: number) => Promise<void> }).resizePluginConversation(150);
  const resized = Number(handle.getAttribute('aria-valuenow'));
  expect(resized).toBeGreaterThan(initial + 140);
  expect(resized).toBeLessThan(initial + 180);
  expect(fixture.host.querySelector('iframe')).toBe(frame);
  expect(readUIStorageItem('redeven.plugin-creation.conversation-width.v1')).toBe(String(resized));
  handle.focus(); await userEvent.keyboard('{ArrowRight}');
  const saved = resized + 10;
  expect(readUIStorageItem('redeven.plugin-creation.conversation-width.v1')).toBe(String(saved));
  await page.viewport(760, 800);
  await expect.poll(() => handle.getAttribute('aria-valuenow')).toBe('400');
  expect(fixture.host.scrollWidth).toBeLessThanOrEqual(760);
  expect(readUIStorageItem('redeven.plugin-creation.conversation-width.v1')).toBe(String(saved));
  await page.viewport(390, 800);
  await expect.poll(() => fixture.host.querySelector('[data-plugin-conversation-resizer]')).toBeNull();
  await page.viewport(1280, 800);
  await expect.poll(() => fixture.host.querySelector('[data-plugin-conversation-resizer]')?.getAttribute('aria-valuenow')).toBe(String(saved));
  dispose?.(); release?.(); fixture.host.remove();
  const reopened = mount();
  await expect.poll(() => reopened.host.querySelector('[data-plugin-conversation-resizer]')?.getAttribute('aria-valuenow')).toBe(String(saved));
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
  await page.getByRole('button', { name: 'Close comment', exact: true }).click();
  await expect.poll(() => applied).toBe(true);
  await expect.poll(() => surface.opens).toBe(2);
  expect((await loadPluginComment(id))?.text).toBe('Keep this target while I describe the change');
});
