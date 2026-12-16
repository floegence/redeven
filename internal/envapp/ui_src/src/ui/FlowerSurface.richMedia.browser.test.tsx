import '../index.css';
import './flower-feature.css';
import previewVideo from '../../scripts/fixtures/media/preview.mp4?url';
import previewAudio from '../../scripts/fixtures/media/preview.m4a?url';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { FloeConfigProvider, LayoutProvider } from '@floegence/floe-webapp-core';
import { MarkdownPreviewUnavailable } from '@floegence/floe-webapp-core/chat-media';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import { createFlowerLinkedContextNavigation } from './flower/linkedContextNavigation';
import { FilePreviewSurface } from './widgets/FilePreviewSurface';
import { floatingWindowStorageKey } from './widgets/PersistentFloatingWindow';
import { removeUIStorageItem } from './services/uiStorage';
import { FlowerMarkdownBlock } from '../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';
import { createFlowerPictureLayouts } from '../../../../flower_ui/src/chat/markdown/inlinePictures';
import { markdownMediaEnUS } from '../../../../flower_ui/src/chat/markdown/mediaCopy';
import { adapter, liveBootstrap, renderSurfaceWithAdapter, thread, waitFor } from './FlowerSurface.media.test-support';
import { FlowerSurface, createFlowerComposerDraftCoordinator, type FlowerSurfaceAdapter } from '../../../../flower_ui/src';

async function imageBlob(): Promise<Blob> {
  const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 440;
  const ctx = canvas.getContext('2d')!;
  const background = ctx.createLinearGradient(0, 0, 960, 440);
  background.addColorStop(0, '#edf3ed'); background.addColorStop(1, '#d4e2e5');
  ctx.fillStyle = background; ctx.fillRect(0, 0, 960, 440);
  ctx.fillStyle = '#274940'; ctx.font = '500 17px system-ui'; ctx.fillText('REDEVEN  /  WORKSPACE', 52, 64);
  ctx.font = '600 42px system-ui'; ctx.fillText('Everything, in view.', 52, 145);
  ctx.font = '20px system-ui'; ctx.fillStyle = '#557168'; ctx.fillText('Your environments. Your tools. One place.', 52, 187);
  for (let index = 0; index < 3; index++) {
    ctx.fillStyle = '#ffffffaa'; ctx.beginPath(); ctx.roundRect(52 + index * 285, 245, 265, 140, 14); ctx.fill();
    ctx.fillStyle = '#65796f'; ctx.font = '16px system-ui'; ctx.fillText(['Environments', 'Running services', 'All systems'][index], 74 + index * 285, 282);
    ctx.fillStyle = '#294f40'; ctx.font = '600 34px system-ui'; ctx.fillText(['3 connected', '12 active', 'Healthy'][index], 74 + index * 285, 338);
  }
  return new Promise(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'));
}

describe('Flower inline media', () => {
  it.each([[300, 320, 300, 320], [1920, 1080, 896, 504], [320, 1200, 153.6, 576], [48, 12, 48, 96]])(
    'reserves a validated %i×%i screenshot before resolution, including error and retry', async (width, height, renderedWidth, reservedHeight) => {
      await page.viewport(1280, 800);
      const root = document.createElement('div'); root.style.width = '896px'; document.body.append(root);
      const layouts = createFlowerPictureLayouts();
      const ref = `computer://target/${'a'.repeat(64)}`;
      layouts.observeFrame('thread', { target_id: 'target', session_id: 'viewer', sequence: 1, viewer_revision: 1,
        mime_type: 'image/png', resource_ref: ref, sha256: 'a'.repeat(64), width, height });
      const src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`);
      const resolve = vi.fn(async () => ({ src })).mockRejectedValueOnce(new Error('Unavailable'));
      const dispose = render(() => <FlowerMarkdownBlock content={`![Capture](${ref})\n\nReading position.`} mediaEnabled
        admitPictures={live => layouts.admit('thread', 'message', live)} resolveMedia={resolve} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
      onTestFinished(() => { dispose(); root.remove(); });
      const geometry = () => ['.chat-media-viewport', '.chat-media-header', '.flower-chat-md-committed-segment:last-child p'].map(selector => {
        const rect = root.querySelector(selector)!.getBoundingClientRect(); return [rect.y, rect.width, rect.height];
      });
      const initial = geometry();
      expect(initial[0][2]).toBeCloseTo(reservedHeight, 0);
      expect(initial[1][1]).toBeCloseTo(Math.max(240, renderedWidth), 0);
      await waitFor(() => Boolean(root.querySelector('.chat-media-retry')));
      expect(geometry()).toEqual(initial);
      root.querySelector<HTMLButtonElement>('.chat-media-retry')!.click();
      await waitFor(() => Boolean(root.querySelector('img[data-flower-media-loaded]')));
      expect(geometry()).toEqual(initial);
      const image = root.querySelector('img')!.getBoundingClientRect();
      expect(image.width).toBeCloseTo(renderedWidth, 0);
      expect(image.height).toBeCloseTo(Math.min(height, reservedHeight), 0);
      root.style.width = '280px';
      expect(root.scrollWidth).toBe(280);
      expect(geometry()[0][2]).toBeCloseTo(Math.min(576, Math.max(96, height * Math.min(1, 280 / width))), 0);
    });

  it('pins the first picture layout through draft publication and reuses decoded dimensions only for a new message', async () => {
    await page.viewport(1280, 900);
    const root = document.createElement('div'); root.style.width = '896px'; document.body.append(root);
    const layouts = createFlowerPictureLayouts();
    const ref = `computer://target/${'a'.repeat(64)}`;
    const src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="320"/>');
    const mount = (message: string, live: boolean, content: string) => render(() => <FlowerMarkdownBlock content={content} mediaEnabled
      streaming={live} admitPictures={streaming => layouts.admit('thread', message, streaming)} resolveMedia={async () => ({ src })}
      copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    const pair = `![First](${ref})\n\n![Second](/local.png)`;
    let dispose = mount('draft', true, pair);
    onTestFinished(() => { dispose(); root.remove(); });
    const heights = () => [...root.querySelectorAll('.chat-media-viewport')].map(node => node.clientHeight);
    await waitFor(() => Boolean(root.querySelector('img[data-flower-media-loaded]')));
    expect(heights()).toEqual([504, 320]);
    dispose(); dispose = mount('draft', false, pair);
    expect(heights()).toEqual([504, 320]);
    dispose(); dispose = mount('next', false, `![First](${ref})\n\nSeparate.\n\n![Second](/local.png)`);
    expect(heights()).toEqual([320, 320]);
  });

  it.each(['\n\n', '\n', '  \n', ' · ', ' | ', '｜', '\n·\n', '\n\n·\n\n', ' • '])('pairs only adjacent standalone pictures at reading width with separator %j', async separator => {
    await page.viewport(1280, 900);
    const root = document.createElement('div');
    root.style.width = '896px'; document.body.append(root);
    const content = `[查看浅色截图](/light.png)${separator}[查看深色截图](/dark.png)\n\nReading position.\n\n![Single](/single.png)\n\nText ![Mixed](/mixed.png)`;
    const src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="320"/>');
    const resolve = vi.fn(async () => ({ src, preview: { label: 'Preview', onSelect: vi.fn() }, reveal: { label: 'Folder', onSelect: vi.fn() } }));
    const dispose = render(() => <FlowerMarkdownBlock content={content} mediaEnabled resolveMedia={resolve} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    const canvases = [...root.querySelectorAll<HTMLElement>('.chat-media-viewport')];
    expect(canvases).toHaveLength(4);
    const geometry = () => canvases.map(node => { const rect = node.getBoundingClientRect(); return [rect.left, rect.top, rect.width, rect.height]; });
    const before = geometry();
    expect(before[0].slice(2)).toEqual([440, 320]);
    expect(before[1]).toEqual([before[0][0] + 456, before[0][1], 440, 320]);
    expect(before.slice(2).map(rect => rect[2])).toEqual([896, 896]);
    expect(before[2][3]).toBe(320);
    await waitFor(() => root.querySelectorAll('img[data-flower-media-loaded]').length >= 2);
    expect(geometry()).toEqual(before);
    const picture = root.querySelector('img')!;
    expect([picture.width, picture.height]).toEqual([300, 320]);
    expect(root.querySelector('.chat-media-header')!.querySelectorAll('button')).toHaveLength(2);
    expect(document.elementFromPoint(before[0][0] + 400, before[0][1] + 80)?.closest('button')).toBeNull();
    expect(document.elementFromPoint(before[0][0] + 150, before[0][1] + 80)?.closest('button')).not.toBeNull();
    root.style.width = '390px';
    expect(root.innerText).not.toMatch(/[·|｜•]/u);
    expect(geometry().map(rect => rect[2])).toEqual([390, 390, 390, 390]);
    expect(geometry()[1][1]).toBeGreaterThan(geometry()[0][1] + 219);
    root.style.width = '896px';
    expect(geometry()).toEqual(before);
    expect(root.querySelector('img')).toBe(picture);
  });

  it('keeps prose, code, captions and unpaired punctuation visible', async () => {
    await page.viewport(1280, 900);
    const root = document.createElement('div'); root.style.width = '896px'; document.body.append(root);
    const content = ['[Light](/a.png) · comparison [Dark](/b.png)', '[First](/a.png) `|` [Second](/b.png)',
      '· [Third](/a.png) · [Fourth](/b.png)', '[Last](/a.png) |', '·', '![Remote](https://example.com/image.png)'].join('\n\n');
    const dispose = render(() => <FlowerMarkdownBlock content={content} mediaEnabled resolveMedia={() => new Promise(() => {})}
      copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    expect(root.querySelector('[data-picture-column]')).toBeNull();
    expect(root.innerText).toContain('· comparison');
    expect(root.innerText.match(/[·|]/gu)).toHaveLength(6);
    expect([...root.querySelectorAll('.chat-media-viewport')].at(-1)?.clientHeight).toBe(504);
  });

  it('does not reflow an admitted image when its neighbour streams in or the answer seals', async () => {
    await page.viewport(1280, 900);
    const root = document.createElement('div'); root.style.width = '896px'; document.body.append(root);
    const [content, setContent] = createSignal('![First](/first.png)\n\n');
    const [live, setLive] = createSignal(true);
    const resolve = vi.fn(async () => ({ src: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="320"/>') }));
    const dispose = render(() => <FlowerMarkdownBlock content={content()} mediaEnabled streaming={live()} resolveMedia={resolve} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    await waitFor(() => Boolean(root.querySelector('img[data-flower-media-loaded]')));
    const first = root.querySelector('.chat-media-viewport')!;
    const before = first.getBoundingClientRect().toJSON();
    for (const delta of ['![Second]', '(/second.png)', '\n\n', 'Reading position.']) {
      setContent(previous => previous + delta);
      expect(root.querySelector('.chat-media-viewport')!.getBoundingClientRect().toJSON()).toEqual(before);
    }
    setLive(false);
    expect(root.querySelector('.chat-media-viewport')).toBe(first);
    expect(first.getBoundingClientRect().toJSON()).toEqual(before);
    expect(root.querySelectorAll('.chat-media-viewport')[1].getBoundingClientRect().top).toBeGreaterThan(before.bottom);
    await waitFor(() => root.querySelectorAll('img[data-flower-media-loaded]').length === 2);
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('keeps odd pictures full width and drops obsolete pairs on a corrected snapshot', async () => {
    await page.viewport(1280, 900);
    const root = document.createElement('div'); root.style.width = '656px'; document.body.append(root);
    const first = '![Light](/light.png)';
    const second = '![Dark](/dark.png)';
    const [content, setContent] = createSignal(`${first}\n\n·\n\n${second} | ${first}\n\nText.\n\n${second}`);
    const dispose = render(() => <FlowerMarkdownBlock content={content()} mediaEnabled resolveMedia={() => new Promise(() => {})}
      copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    const widths = () => [...root.querySelectorAll('.chat-media-viewport')].map(node => node.clientWidth);
    expect(widths()).toEqual([320, 320, 656, 656]);
    const retained = root.querySelector('.chat-media-viewport');
    setContent(`${first}\n\nCorrected.\n\n${second}\n\n- ${first}\n\n${second}\n\n\`\`\`text\n${first}\n\n\`\`\`\n\n${second}`);
    expect(root.querySelector('.chat-media-viewport')).toBe(retained);
    expect(widths()).toEqual([656, 656, expect.any(Number), 656, 656]);
    expect(widths()[2]).toBeGreaterThan(600);
    expect(root.querySelector('li .chat-media-viewport')).toBeTruthy();
    expect(root.querySelector('pre .chat-media-viewport')).toBeNull();
    expect(root.querySelector('[data-picture-column]')).toBeNull();
  });

  it.each([1280, 390])('keeps the paragraph after a delayed Markdown image steady through failure and retry at %ipx', async width => {
    await page.viewport(width, 800);
    const root = document.createElement('div');
    root.style.cssText = 'max-width:896px;height:70vh;overflow:auto;overflow-anchor:none';
    document.body.append(root);
    let release!: (value: { src: string }) => void;
    const resolve = vi.fn(() => new Promise<{ src: string }>(done => { release = done; }));
    const content = `![Portrait](/portrait.png)\n\nReading position.\n\n${'More text.\n\n'.repeat(45)}`;
    const dispose = render(() => <FlowerMarkdownBlock content={content} mediaEnabled resolveMedia={resolve} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    await waitFor(() => resolve.mock.calls.length === 1);
    const canvas = root.querySelector<HTMLElement>('.chat-media-viewport')!;
    const header = root.querySelector<HTMLElement>('.chat-media-header')!;
    const paragraph = [...root.querySelectorAll('p')].find(node => node.textContent === 'Reading position.')!;
    root.scrollTop = 80;
    const geometry = () => [canvas.clientHeight, header.clientHeight, paragraph.getBoundingClientRect().top, root.scrollTop];
    const before = geometry();
    const expectSteady = () => geometry().forEach((value, index) => expect(Math.abs(value - before[index])).toBeLessThanOrEqual(1));
    expect(canvas.clientHeight).toBeGreaterThan(100);
    expect(getComputedStyle(canvas, '::before').content).not.toBe('none');
    release({ src: 'data:image/png;base64,AA==' });
    await waitFor(() => Boolean(root.querySelector('.chat-media-retry')));
    expectSteady();
    root.querySelector<HTMLButtonElement>('.chat-media-retry')!.click();
    await waitFor(() => resolve.mock.calls.length === 2);
    expectSteady();
    release({ src: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="800"/>') });
    await waitFor(() => root.querySelector<HTMLImageElement>('img')?.naturalWidth === 300);
    expectSteady();
    expect(getComputedStyle(canvas, '::before').content).toBe('none');
    expect(root.querySelector('img')!.getBoundingClientRect().width / root.querySelector('img')!.getBoundingClientRect().height).toBeCloseTo(3 / 8, 2);
  });

  it.each([1600, 950, 390])('aligns visual deliverables with the composer at %ipx while audio and user tiles stay compact', async width => {
    await page.viewport(1600, 900);
    const src = '/api/ai/uploads/upl_image?thread_id=column&turn_id=turn';
    const upload = { type: 'image' as const, src, alt: 'Portrait' };
    const content = [
      '| Attachment | Description |', '| --- | --- |', '| ![Portrait](/test.svg) | Design |', '',
      '![Clip](/test.mp4)', '', '![Sound](/test.m4a)', '', '```html preview', '<main>Result</main>', '```',
    ].join('\n');
    const seed = thread({ thread_id: 'column', messages: [
      { id: 'user', role: 'user', turn_id: 'turn', created_at_ms: 1, status: 'complete', content: '', blocks: [upload] },
      { id: 'reply', role: 'assistant', turn_id: 'turn', created_at_ms: 2, status: 'complete', content, blocks: [{ type: 'markdown', content }, upload] },
    ] });
    const portrait = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="12" height="32"/>'], {type:'image/svg+xml'});
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1),
      loadMessageFile: async ({path}) => path.endsWith('.svg') ? portrait : (await fetch(path.endsWith('.mp4') ? previewVideo : previewAudio)).blob(),
      loadMessageAttachment: async () => portrait });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="column"] button')));
    await userEvent.click(runtime.querySelector<HTMLButtonElement>('[data-thread-id="column"] button')!);
    const reply = '[data-flower-message-id="reply"]';
    await waitFor(() => Boolean(runtime.querySelector(`${reply} [data-media-kind="html"]`)));
    await page.viewport(width, 900);
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    const column = runtime.querySelector('.flower-composer')!.getBoundingClientRect();
    if (width === 1600) expect(column.width).toBe(896);
    for (const selector of ['.flower-chat-md-table-scroll', '.flower-chat-md-table-previews [data-media-kind="image"]',
      '[data-media-kind="video"]', '[data-media-kind="html"]', '.flower-message-image']) {
      const rect = runtime.querySelector(`${reply} ${selector}`)!.getBoundingClientRect();
      expect.soft(rect.left, selector).toBeCloseTo(column.left, 0);
      expect.soft(rect.right, selector).toBeCloseTo(column.right, 0);
    }
    for (const kind of ['video', 'audio']) {
      runtime.querySelector(`${reply} [data-media-kind="${kind}"]`)!.scrollIntoView();
      await waitFor(() => Boolean(runtime.querySelector(`${reply} ${kind}`)));
      const player = runtime.querySelector<HTMLMediaElement>(`${reply} ${kind}`)!;
      player.muted = true;
      await player.play();
      await waitFor(() => player.currentTime > 0);
      player.pause();
      expect(player.getBoundingClientRect().width).toBe(kind === 'video' ? column.width : Math.min(column.width, 448));
    }
    expect(runtime.querySelector('[data-flower-message-id="user"] .flower-message-image')!.getBoundingClientRect().width).toBeLessThanOrEqual(160);
    runtime.querySelector(`${reply} [data-media-kind="image"]`)!.scrollIntoView();
    await waitFor(() => Boolean(runtime.querySelector(`${reply} .chat-media-image`)));
    const picture = runtime.querySelector<HTMLImageElement>(`${reply} .chat-media-image`)!;
    await picture.decode();
    expect([picture.width,picture.height]).toEqual([12,32]);
    const attachment = runtime.querySelector(`${reply} .flower-message-image`)!;
    attachment.scrollIntoView();
    await waitFor(() => Boolean(runtime.querySelector<HTMLImageElement>(`${reply} .flower-message-image img`)?.naturalHeight));
    const delivered = runtime.querySelector<HTMLImageElement>(`${reply} .flower-message-image img`)!;
    expect([delivered.width, delivered.height]).toEqual([12,32]);
    expect(runtime.querySelector('.flower-chat-transcript')!.scrollWidth).toBe(runtime.querySelector('.flower-chat-transcript')!.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });
  it.each([1600, 390])('reserves the same assistant image frame through loading, decoding and fallback at %ipx', async width => {
    await page.viewport(1600, 900);
    const url = (name: string) => `/api/ai/uploads/${name}?thread_id=states&turn_id=turn`;
    const seed = thread({ thread_id: 'states', messages: [{ id: 'reply', role: 'assistant', status: 'complete', created_at_ms: 1,
      turn_id: 'turn', content: '', blocks: [{ type: 'image', src: url('portrait'), alt: 'Portrait' },
        { type: 'image', src: url('broken'), alt: 'Broken image' }, { type: 'file', mimeType: 'text/plain', name: 'Notes', size: 5, url: url('notes') }] }] });
    const requests = new Map<string, (blob: Blob) => void>();
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1),
      loadMessageAttachment: ({url}) => new Promise(resolve => requests.set(url, resolve)) });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="states"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="states"] button')!.click();
    await waitFor(() => runtime.querySelectorAll('[data-loading="true"].flower-message-image').length === 2);
    await page.viewport(width, 900);
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    const stack = runtime.querySelector('[data-flower-message-id="reply"] .flower-message-block-stack-assistant')!;
    const geometry = () => [...stack.querySelectorAll('.flower-message-image, .flower-message-file')].map(node => {
      const rect = node.getBoundingClientRect();
      return [rect.width, rect.height, rect.top - stack.getBoundingClientRect().top];
    });
    const before = geometry();
    expect(before).toHaveLength(3);
    expect(before[0][0]).toBe(runtime.querySelector('.flower-composer')!.getBoundingClientRect().width);
    for (const [index, name] of ['portrait','broken'].entries()) {
      stack.querySelectorAll('.flower-message-image')[index].scrollIntoView();
      await waitFor(() => requests.has(url(name)));
      requests.get(url(name))!(index ? new Blob(['invalid bytes'], {type: 'image/png'})
        : new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="400" height="1600"/>'], {type: 'image/svg+xml'}));
      await waitFor(() => index ? Boolean(stack.querySelector('[data-image-fallback]')) : Boolean(stack.querySelector<HTMLImageElement>('img')?.naturalWidth));
      expect(geometry()).toEqual(before);
      if (index === 0) {
        const photo = stack.querySelector('img')!.getBoundingClientRect();
        expect(photo.width / photo.height).toBeCloseTo(0.25, 3);
        expect(photo.height).toBeLessThanOrEqual(before[0][1]);
      }
    }
  });
  it('keeps a repository SVG citation inline without requesting it and decodes an explicit image', async () => {
    const pageURL = 'https://github.com/example/project/blob/abc/assets/icon.svg';
    const rawURL = 'https://example.org/assets/icon.svg';
    const content = `我也核对了线上目录返回的 SVG 与[已提交的图标](${pageURL})一致。\n\n![Icon](${rawURL})`;
    const svg = URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>'], { type: 'image/svg+xml' }));
    const resolve = vi.fn(async () => ({ src: svg }));
    const root = document.createElement('div'); document.body.append(root);
    const dispose = render(() => <FlowerMarkdownBlock content={content} mediaEnabled resolveMedia={resolve} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    onTestFinished(() => { dispose(); root.remove(); URL.revokeObjectURL(svg); });
    await waitFor(() => root.querySelector<HTMLImageElement>('img')?.naturalWidth === 32);
    const link = root.querySelector<HTMLAnchorElement>('p a');
    expect(link?.href).toBe(pageURL);
    expect(link?.closest('p')?.textContent).toBe('我也核对了线上目录返回的 SVG 与已提交的图标一致。');
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({ src: rawURL }), expect.any(AbortSignal));
  });

  it('waits for a completed standalone remote link and never previews it once it becomes prose', async () => {
    const url = 'https://example.org/icon.svg';
    const [content, setContent] = createSignal(`[Icon](${url})`);
    const [live, setLive] = createSignal(true);
    const resolve = vi.fn(async () => ({ src: previewVideo }));
    const root = document.createElement('div'); document.body.append(root);
    const dispose = render(() => <FlowerMarkdownBlock content={content()} streaming={live()} mediaEnabled resolveMedia={resolve} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    await waitFor(() => Boolean(root.querySelector('a')));
    expect(root.querySelector('[data-media-kind]')).toBeNull();
    setContent(content() + ' is the source.'); setLive(false);
    expect(root.querySelector('[data-media-kind]')).toBeNull();
    expect(resolve).not.toHaveBeenCalled();
    setContent(`[Icon](${url})`);
    await waitFor(() => Boolean(root.querySelector('[data-media-kind="image"]')));
    expect(root.querySelector('p a')?.getAttribute('href')).toBe(url);
    setContent(content() + ' is the source.');
    expect(root.querySelector('[data-media-kind]')).toBeNull();
  });

  const diagram = new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="2030" viewBox="0 0 1200 2030">
    <title>Service map</title><metadata>Architecture and sequence</metadata>
    <defs><style>.card{fill:#24405c}text{font:25px sans-serif;fill:white}.arrow{stroke:#084;marker-end:url(#end)}</style>
    <marker id="end" markerWidth="4" markerHeight="4"><path d="M0 0L4 2 0 4Z"/></marker></defs>
    <rect class="card" width="1200" height="800"/><text x="30" y="50">Router</text><path class="arrow" d="M30 1000H900"/>
  </svg>`], { type: 'image/svg+xml' });

  async function showDiagramReply(content: string, files: Partial<FlowerSurfaceAdapter>) {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'diagram', messages: [{ id: 'reply', role: 'assistant', status: 'complete', turn_id: 'turn', created_at_ms: 2, content }] });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1), ...files });
    runtime.style.height = '850px';
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="diagram"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="diagram"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('.chat-media, a.flower-chat-md-link')));
    return runtime;
  }

  it('keeps a PNG full width and opens its SVG original only on click in the Desktop viewer', async () => {
    const loadMessageFile = vi.fn(async ({ path }: { path: string }) => path.endsWith('.svg') ? diagram : imageBlob());
    const runtime = await showDiagramReply('![Sequence](/scratch/sequence.png)\n\n[Download original](/exports/map%20A.svg)', { loadMessageFile });
    await waitFor(() => runtime.querySelector<HTMLImageElement>('.chat-media-image')?.naturalWidth === 960);
    expect(runtime.querySelectorAll('[data-media-kind="image"]')).toHaveLength(1);
    expect(runtime.querySelector('[data-picture-column], .chat-media-retry')).toBeNull();
    expect(loadMessageFile.mock.calls.map(([input]) => input.path)).toEqual(['/scratch/sequence.png']);
    const link = runtime.querySelector<HTMLAnchorElement>('a.flower-chat-md-link[href$=".svg"]')!;
    expect(link.textContent).toContain('Download original');
    await userEvent.click(link);
    const image = () => document.querySelector<HTMLImageElement>('.flower-attachment-preview-image');
    await waitFor(() => image()?.naturalHeight === 2030);
    expect(image()!.naturalWidth).toBe(1200);
    expect(image()!.src).toMatch(/^blob:/);
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.drawImage(image()!, 0, 0);
    expect([...canvas.getImageData(10, 10, 1, 1).data]).toEqual([36, 64, 92, 255]);
    expect(loadMessageFile.mock.calls.map(([input]) => input.path)).toEqual(['/scratch/sequence.png', '/exports/map A.svg']);
    expect(runtime.querySelector('.chat-media-retry, svg marker')).toBeNull();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => !document.querySelector('.flower-attachment-preview-window'));
    expect(document.activeElement).toBe(link);
  });

  it('routes a relative SVG link to the Env file viewer without an inline read', async () => {
    const openMessageFile = vi.fn(async () => undefined);
    const loadMessageFile = vi.fn();
    const runtime = await showDiagramReply('[Source](./figures/map.svg)', { loadMessageFile, openMessageFile });
    await userEvent.click(runtime.querySelector<HTMLAnchorElement>('a.flower-chat-md-link')!);
    await vi.waitFor(() => expect(openMessageFile).toHaveBeenCalledWith(expect.objectContaining({ path: '/workspace/redeven/figures/map.svg', action: 'preview' })));
    expect(loadMessageFile).not.toHaveBeenCalled();
  });

  it.each([
    { status: 403, reason: markdownMediaEnUS.fileDenied },
    { status: 404, reason: markdownMediaEnUS.fileMissing },
    { status: 415, reason: markdownMediaEnUS.unsupportedFile },
    { status: 415, code: 'svg_preview_unsupported', reason: markdownMediaEnUS.svgUnsupported },
    { status: 413, code: 'svg_preview_too_large', reason: markdownMediaEnUS.svgTooLarge },
  ])('keeps only authorized actions for an embedded SVG after HTTP $status $reason', async ({ status, code, reason }) => {
    const openMessageFile = vi.fn(async () => undefined);
    let reject!: (reason: unknown) => void;
    const loadMessageFile = vi.fn(() => new Promise<Blob>((_, fail) => { reject = fail; }));
    const runtime = await showDiagramReply('![Diagram](/workspace/output/map.svg)\n\nNext paragraph.', { loadMessageFile, openMessageFile });
    await waitFor(() => loadMessageFile.mock.calls.length === 1);
    const height = () => runtime.querySelector('.chat-media')!.getBoundingClientRect().height;
    const before = height();
    reject(Object.assign(new Error('Read failed'), { status, code }));
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-file-error]')));
    const panel = runtime.querySelector<HTMLElement>('[data-flower-file-error]')!;
    expect(panel.textContent).toContain(reason);
    expect(panel.textContent).toContain('Diagram');
    expect(height()).toEqual(before);
    expect(panel.querySelector('a, img, .chat-media-retry')).toBeNull();
    const buttons = Array.from(panel.querySelectorAll('button'));
    expect(buttons.map(button => button.textContent)).toEqual(code ? [markdownMediaEnUS.revealInFolder] : []);
    if (code) {
      await userEvent.click(buttons[0]!);
      expect(openMessageFile).toHaveBeenCalledWith({ path: '/workspace/output/map.svg', action: 'reveal' });
    }
    expect(loadMessageFile).toHaveBeenCalledTimes(1);
  });

  it('drops a denied SVG state on a new resolver without moving narrow-screen text', async () => {
    await page.viewport(390, 820);
    const host = document.createElement('div');
    host.style.width = '340px';
    document.body.append(host);
    const [allowed, setAllowed] = createSignal(false);
    const denied = async () => { throw new MarkdownPreviewUnavailable(markdownMediaEnUS.fileDenied); };
    const src = URL.createObjectURL(diagram);
    const approved = async () => ({ src });
    const dispose = render(() => <FlowerMarkdownBlock content={'![Map](./map.svg)\n\nCaption'} mediaEnabled
      resolveMedia={allowed() ? approved : denied} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, host);
    onTestFinished(() => { dispose(); host.remove(); URL.revokeObjectURL(src); });
    await waitFor(() => Boolean(host.querySelector('[data-flower-file-error]')));
    const caption = () => host.querySelector('.flower-chat-md-committed-segment:last-child p')!.getBoundingClientRect().top;
    const top = caption();
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
    setAllowed(true);
    await waitFor(() => host.querySelector<HTMLImageElement>('.chat-media-image')?.naturalHeight === 2030);
    expect(host.querySelector('[data-flower-file-error]')).toBeNull();
    expect(caption()).toEqual(top);
  });

  it('offers the read-only Desktop folder picker for a rejected SVG original', async () => {
    const listWorkingDirectoryEntries = vi.fn(async ({ path }: { path: string }) => [{ name: 'map.png', path: path + '/map.png', isDirectory: false }]);
    const loadMessageFile = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Read failed'), { status: 415, code: 'svg_preview_unsupported' }))
      .mockResolvedValueOnce(await imageBlob());
    const runtime = await showDiagramReply('[Original](/workspace/output/map.svg)', {
      loadMessageFile, listWorkingDirectoryEntries,
      getWorkingDirectoryPathContext: async () => ({ agentHomePathAbs: '/workspace', homePathAbs: '/workspace', defaultRootId: 'home',
        roots: [{ id: 'home', label: 'Home', pathAbs: '/workspace', kind: 'home', permissions: { read: true, write: false } }] }),
    });
    await userEvent.click(runtime.querySelector<HTMLAnchorElement>('a.flower-chat-md-link')!);
    await waitFor(() => Boolean(document.querySelector('.flower-attachment-preview-error')));
    const error = document.querySelector<HTMLElement>('.flower-attachment-preview-error')!;
    expect(error.textContent).toContain(markdownMediaEnUS.svgUnsupported);
    expect(error.querySelector('button')!.textContent).toBe(markdownMediaEnUS.revealInFolder);
    await userEvent.click(error.querySelector('button')!);
    const sibling = () => document.querySelector<HTMLElement>('[role="dialog"] [role="option"][title="map.png"]');
    await waitFor(() => Boolean(sibling()));
    expect(listWorkingDirectoryEntries).toHaveBeenCalledWith(expect.objectContaining({ path: '/workspace/output' }));
    expect(loadMessageFile).toHaveBeenCalledTimes(1);
    await userEvent.dblClick(sibling()!);
    await waitFor(() => document.querySelector<HTMLImageElement>('.flower-attachment-preview-image')?.naturalWidth === 960);
    expect(loadMessageFile).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/workspace/output/map.png' }));
  });

  it('retries a transient SVG read in place and decodes the explicit diagram', async () => {
    const loadMessageFile = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 503 })).mockResolvedValueOnce(diagram);
    const runtime = await showDiagramReply('![Diagram](/workspace/output/map.svg)', { loadMessageFile });
    await waitFor(() => Boolean(runtime.querySelector('.chat-media-retry')));
    const media = runtime.querySelector('.chat-media')!;
    await userEvent.click(media.querySelector<HTMLButtonElement>('.chat-media-retry')!);
    await waitFor(() => media.querySelector<HTMLImageElement>('img')?.naturalHeight === 2030);
    expect(media.querySelector('.chat-media-retry, [data-flower-file-error]')).toBeNull();
    expect(loadMessageFile).toHaveBeenCalledTimes(2);
  });

  it('renders an authorized static SVG file as a real image without a retry placeholder', async () => {
    await page.viewport(1200, 900);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#385a83"/></svg>';
    const seed = thread({ thread_id: 'svg-icon', messages: [{ id: 'icon', role: 'assistant', status: 'complete', turn_id: 'turn', created_at_ms: 2, content: '![Plugin icon](/managed/source/ui/assets/app-icon.svg)' }] });
    const loadMessageFile = vi.fn(async () => new Blob([svg], { type: 'image/svg+xml' }));
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1), loadMessageFile });
    runtime.style.height = '850px';
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="svg-icon"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="svg-icon"] button')!.click();
    await waitFor(() => runtime.querySelector<HTMLImageElement>('.chat-media-image')?.naturalWidth === 32);
    expect(loadMessageFile).toHaveBeenCalledWith(expect.objectContaining({ path: '/managed/source/ui/assets/app-icon.svg' }));
    expect(runtime.querySelector('[data-media-state=error]')).toBeNull();
  });

  it('offers the original remote page when an embedded image cannot decode', async () => {
    await page.viewport(1200, 900);
    const url = new URL('/', location.href).href;
    const seed = thread({ thread_id: 'remote-page', messages: [{ id: 'icon', role: 'assistant', status: 'complete', turn_id: 'turn', created_at_ms: 2, content: `![Submitted icon](${url})` }] });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1) });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="remote-page"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="remote-page"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('[data-media-kind="image"]')));
    runtime.querySelector('[data-media-kind="image"]')!.scrollIntoView();
    await waitFor(() => Boolean(runtime.querySelector('.chat-media-retry')));
    const link = runtime.querySelector<HTMLAnchorElement>('[data-media-kind="image"] a');
    expect(link?.href).toBe(url);
    expect(link?.textContent).toBe(markdownMediaEnUS.open);
    expect(link?.rel).toBe('noopener noreferrer');
  });

  it('keeps embedded application HTML as source while preserving references and file opening', async () => {
    const source = '/managed/source/ui/index.html';
    const seed = thread({ thread_id: 'owned-canvas', messages: [{
      id: 'reply', role: 'assistant', status: 'complete', turn_id: 'turn', created_at_ms: 2,
      content: `[Application source](${source})\n\n![Reference](/project/reference.png)\n\n\`\`\`html preview\n<button>Source example</button>\n\`\`\``,
    }] });
    const loadMessageFile = vi.fn(async () => imageBlob());
    const openMessageFile = vi.fn(async () => undefined);
    const surfaceAdapter: FlowerSurfaceAdapter = { ...adapter(true), listThreads: async () => [seed],
      loadThread: async () => liveBootstrap(seed, 1), loadMessageFile, openMessageFile,
      connectLiveStream: async function* ({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [seed] };
        if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    };
    const host = document.createElement('div'); host.style.height = '850px'; document.body.append(host);
    const dispose = render(() => <FloeConfigProvider><LayoutProvider><FlowerSurface adapter={surfaceAdapter}
      draftCoordinator={createFlowerComposerDraftCoordinator()}
      embeddedConversation={{ scope: 'owned-canvas', threadID: seed.thread_id, htmlPreviews: false,
        render: parts => <>{parts.conversation}{parts.composer}</> }}
      notify={notice => { throw new Error(notice.message); }} /></LayoutProvider></FloeConfigProvider>, host);
    onTestFinished(() => { dispose(); host.remove(); });
    await waitFor(() => Boolean(host.querySelector('.flower-chat-md-link')) && Boolean(host.querySelector<HTMLImageElement>('.chat-media-image')?.naturalWidth));
    expect(host.querySelector('[data-media-kind="html"], iframe')).toBeNull();
    expect(host.querySelector('pre')?.textContent).toContain('Source example');
    expect(loadMessageFile).toHaveBeenCalledTimes(1);
    expect(loadMessageFile).toHaveBeenCalledWith(expect.objectContaining({ path: '/project/reference.png' }));
    await userEvent.click(host.querySelector<HTMLAnchorElement>('.flower-chat-md-link')!);
    await vi.waitFor(() => expect(openMessageFile).toHaveBeenCalledWith(expect.objectContaining({ path: source, action: 'preview' })));
  });

  it('updates explicit HTML placement without discarding unrelated media', async () => {
    const root = document.createElement('div'); document.body.append(root);
    const [htmlPreviews, setHTMLPreviews] = createSignal(false);
    const resolve = vi.fn(async () => ({ src: previewVideo }));
    const dispose = render(() => <FlowerMarkdownBlock content={'[Clip](/demo.mp4)\n\n```html preview\n<button>Example</button>\n```'}
      mediaEnabled htmlPreviews={htmlPreviews()} resolveMedia={resolve} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    await waitFor(() => Boolean(root.querySelector('video')));
    const video = root.querySelector('video');
    expect(root.querySelector('iframe')).toBeNull();
    setHTMLPreviews(true);
    await waitFor(() => Boolean(root.querySelector('iframe')));
    expect(root.querySelector('video')).toBe(video);
    setHTMLPreviews(false);
    await waitFor(() => !root.querySelector('iframe'));
    expect(root.querySelector('pre')?.textContent).toContain('Example');
    expect(root.querySelector('video')).toBe(video);
  });

  it.each([1000, 360])('previews a complete HTML document in a content-first canvas at %ipx', async (width) => {
    await page.viewport(width, 800);
    const root = document.createElement('div'); document.body.appendChild(root);
    const html = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"></head><body><button>Live preview</button></body></html>';
    const content = ['```html', html, '```'].join('\n');
    const dispose = render(() => <FlowerMarkdownBlock content={content} mediaEnabled
      copyCodeLabel="Copy code" codeCopiedLabel="Copied" mediaLabels={markdownMediaEnUS} />, root);
    onTestFinished(() => { dispose(); root.remove(); });

    await waitFor(() => Boolean(root.querySelector('.chat-html-canvas iframe')));
    const canvas = root.querySelector<HTMLElement>('.chat-html-canvas')!.getBoundingClientRect();
    const sheet = root.querySelector<HTMLElement>('.chat-html-sheet')!.getBoundingClientRect();
    const preview = root.querySelector<HTMLButtonElement>('[data-chat-media-action=preview]')!;
    const button = preview.getBoundingClientRect();
    expect(preview.disabled).toBe(false);
    expect(preview.getAttribute('aria-label')).toBe(markdownMediaEnUS.previewHTMLWindow);
    expect(button.width).toBe(button.height);
    expect(getComputedStyle(preview).borderRadius).toBe('50%');
    expect(button.x).toBeGreaterThan(canvas.x + canvas.width / 2);
    expect(button.bottom).toBeLessThan(sheet.y);
    expect(sheet.width / canvas.width).toBeGreaterThan(.92);
    expect(sheet.height / canvas.height).toBeGreaterThan(.82);
    expect(root.scrollWidth).toBeLessThanOrEqual(width);
    expect(root.querySelector('.flower-chat-md-code-block')).toBeNull();
    expect(root.querySelector('.chat-html-canvas iframe')?.getAttribute('sandbox')).toBe('allow-scripts allow-pointer-lock');
    await userEvent.click(root.querySelector<HTMLButtonElement>('[data-chat-media-action="source"]')!);
    expect(root.querySelector('.chat-html-source')?.textContent).toBe(html);
  });

  it('retains one bounded canvas while HTML streams, stops, closes, and moves before later text', async () => {
    await page.viewport(1000, 800);
    const root = document.createElement('div'); document.body.appendChild(root);
    root.style.maxWidth = '680px';
    const fence = '```html preview\n';
    const html = '<button onclick="this.textContent=String(Number(this.textContent)+1)">0</button>';
    const [content, setContent] = createSignal(fence + html.slice(0, 16));
    const [streaming, setStreaming] = createSignal(true);
    const dispose = render(() => <FlowerMarkdownBlock content={content()} streaming={streaming()} mediaEnabled
      copyCodeLabel="Copy code" codeCopiedLabel="Copied" mediaLabels={markdownMediaEnUS} />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    await waitFor(() => Boolean(root.querySelector('.chat-html-canvas')));
    const canvas = root.querySelector<HTMLElement>('.chat-html-canvas')!;
    const height = canvas.getBoundingClientRect().height;
    expect(getComputedStyle(canvas).borderWidth).toBe('0px');
    expect(canvas.dataset.state).toBe('generating');
    const preview = canvas.querySelector<HTMLButtonElement>('[data-chat-media-action=preview]')!;
    expect(preview.disabled).toBe(true);
    expect(root.querySelector('iframe')).toBeNull();
    expect(canvas.querySelector('.chat-html-skeleton')).toBeNull();
    expect(getComputedStyle(canvas.querySelector('.chat-html-sheet')!).visibility).toBe('hidden');
    const status = canvas.querySelector<HTMLElement>('.chat-html-loading [data-floe-progress-shimmer=text]')!;
    expect(status.textContent).toBe(markdownMediaEnUS.generating);
    expect(getComputedStyle(status).animationName).toBe('floe-progress-shimmer');
    expect(getComputedStyle(canvas.querySelector('.chat-html-sheen')!).animationName).toBe('chat-html-sweep');
    const textBounds = status.getBoundingClientRect();
    const canvasBounds = canvas.getBoundingClientRect();
    expect(Math.abs(textBounds.x + textBounds.width / 2 - canvasBounds.x - canvasBounds.width / 2)).toBeLessThan(1);
    expect(Math.abs(textBounds.y + textBounds.height / 2 - canvasBounds.y - canvasBounds.height / 2)).toBeLessThan(1);
    expect(root.querySelector('.flower-chat-md-tail')).toBeNull();
    await userEvent.click(canvas.querySelector<HTMLButtonElement>('[data-chat-media-action=source]')!);
    setContent(fence + html);
    expect(canvas.querySelector('pre')?.textContent).toBe(html);
    setStreaming(false);
    expect(canvas.dataset.state).toBe('incomplete');
    expect(preview.disabled).toBe(true);
    expect(root.querySelector('iframe')).toBeNull();
    await userEvent.click(canvas.querySelector<HTMLButtonElement>('[data-chat-media-action=source]')!);
    expect(canvas.querySelector('[data-floe-progress-shimmer]')).toBeNull();
    expect(getComputedStyle(canvas.querySelector('.chat-html-sheen')!).animationName).toBe('none');
    await userEvent.click(canvas.querySelector<HTMLButtonElement>('[data-chat-media-action=source]')!);
    setStreaming(true);
    setContent(fence + html + '\n```');
    await waitFor(() => Boolean(canvas.querySelector('iframe')));
    expect(preview.disabled).toBe(false);
    expect(root.querySelector('.chat-html-canvas')).toBe(canvas);
    expect(canvas.dataset.view).toBe('source');
    expect(canvas.getBoundingClientRect().height).toBe(height);
    const frame = canvas.querySelector('iframe');
    setContent(fence + html + '\n```\n\nA new paragraph');
    setStreaming(false);
    expect(root.querySelector('.chat-html-canvas')).toBe(canvas);
    expect(canvas.querySelector('iframe')).toBe(frame);
    await userEvent.click(canvas.querySelector<HTMLButtonElement>('[data-chat-media-action=source]')!);
    await userEvent.click(canvas.querySelector<HTMLButtonElement>('[data-chat-media-action=expand]')!);
    expect(canvas.querySelector('iframe')).toBe(frame);
    await page.viewport(320, 800);
    expect(root.scrollWidth).toBeLessThanOrEqual(320);
  });
  it('opens a fenced HTML copy and routes links with the bound thread directory', async () => {
    const warnings = vi.spyOn(console, 'warn');
    onTestFinished(() => {
      const unowned = warnings.mock.calls.filter(([message]) => String(message).includes('computations created outside'));
      warnings.mockRestore();
      expect(unowned).toEqual([]);
    });
    await page.viewport(1200, 900);
    const html = '<h1>Daily brief</h1><a href="#economy">Economy</a><a href="https://example.com/news">News source</a><a href="./details.html">Related file</a><a href="javascript:alert(1)">Unsupported link</a><section id="economy" style="margin-top:1200px">Economy</section>';
    const seed = thread({ thread_id: 'html-links', title: 'Daily brief', working_dir: '/workspace/news', messages: [{
      id: 'reply', role: 'assistant', status: 'complete', turn_id: 'turn', created_at_ms: 2,
      content: `\`\`\`html preview\n${html}\n\`\`\``,
    }] });
    const openMessageFile = vi.fn(async () => undefined);
    const openMessageURL = vi.fn(async () => undefined);
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed],
      loadThread: async () => liveBootstrap(seed, 1), openMessageFile, openMessageURL,
    });
    runtime.style.height = '850px';
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="html-links"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="html-links"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('[data-media-kind="html"] iframe')));
    const frame = runtime.querySelector('iframe');
    const trigger = runtime.querySelector<HTMLButtonElement>('[data-chat-media-action=preview]');
    expect(trigger, 'Fenced HTML needs an independent preview action').toBeTruthy();
    const clickLink = (commands as unknown as { clickHtmlPreviewLink: (selector: string, name: string) => Promise<{ url: string; scrollY: number }> }).clickHtmlPreviewLink;
    const anchor = await clickLink('.chat-html-sheet iframe', 'Economy');
    expect(anchor.url).toBe('about:srcdoc');
    expect(anchor.scrollY).toBeGreaterThan(500);
    await clickLink('.chat-html-sheet iframe', 'News source');
    await vi.waitFor(() => expect(openMessageURL).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://example.com/news' })));
    await clickLink('.chat-html-sheet iframe', 'Related file');
    await vi.waitFor(() => expect(openMessageFile).toHaveBeenCalledWith(expect.objectContaining({ path: '/workspace/news/details.html', action: 'preview' })));
    await clickLink('.chat-html-sheet iframe', 'Unsupported link');
    await vi.waitFor(() => expect(runtime.querySelector('[role="alert"]')?.textContent).toContain('protocol'));
    expect(runtime.querySelector('iframe')).toBe(frame);
    await userEvent.click(trigger!);
    await waitFor(() => Boolean(document.querySelector('.chat-media-preview-window iframe')));
    expect(runtime.querySelector('iframe')).toBe(frame);
    await clickLink('.chat-media-preview-window iframe', 'Related file');
    await vi.waitFor(() => expect(openMessageFile).toHaveBeenCalledTimes(2));
    document.querySelector<HTMLButtonElement>('.chat-media-preview-window [data-floe-floating-window-control="close"]')!.click();
    await waitFor(() => !document.querySelector('.chat-media-preview-window'));
    expect(document.activeElement).toBe(trigger);
  });

  it('retains ready media for thirty seconds of host updates and reloads for thread, directory, and adapter changes', async () => {
    await page.viewport(1200, 900);
    const blob = await imageBlob();
    const [revision, setRevision] = createSignal(0);
    const seeds = ['first', 'second'].map(name => thread({ thread_id: name, title: name, working_dir: `/workspace/${name}`, messages: [{
      id: `${name}-reply`, role: 'assistant', status: 'complete', turn_id: `${name}-turn`, created_at_ms: 2,
      content: '![Workspace](./frame.png)',
    }] }));
    const loadMessageFile = vi.fn(async () => { revision(); return blob; });
    let changeWorkingDirectory: () => void = () => { throw new Error('Workspace stream is not ready'); };
    const initial: FlowerSurfaceAdapter = {
      ...adapter(true), listThreads: async () => seeds,
      loadThread: async id => {
        const seed = seeds.find(seed => seed.thread_id === id)!;
        return liveBootstrap(seed, seed.settings_revision ?? 1);
      }, loadMessageFile,
      connectLiveStream: async function* ({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: seeds };
        const updated = await new Promise<typeof seeds[number] | undefined>(resolve => {
          changeWorkingDirectory = () => {
            seeds[1] = { ...seeds[1], working_dir: '/workspace/moved', updated_at_ms: 3, settings_revision: 2 };
            resolve(seeds[1]);
          };
          if (signal.aborted) resolve(undefined);
          else signal.addEventListener('abort', () => resolve(undefined), { once: true });
        });
        if (updated) yield { schema_version: 3, kind: 'summary.batch', summaries: [updated] };
        if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    };
    const [surfaceAdapter, setSurfaceAdapter] = createSignal(initial);
    const [filesystemScope, setFilesystemScope] = createSignal('media-scope-one');
    const host = document.createElement('div'); host.style.height = '850px'; document.body.append(host);
    const dispose = render(() => <FloeConfigProvider><LayoutProvider>
      <FlowerSurface adapter={surfaceAdapter()} filesystemScopeKey={filesystemScope()} draftCoordinator={createFlowerComposerDraftCoordinator()} notify={notice => { throw new Error(notice.message); }} />
    </LayoutProvider></FloeConfigProvider>, host);
    onTestFinished(() => { dispose(); host.remove(); });
    await waitFor(() => Boolean(host.querySelector('[data-thread-id="first"] button')));
    host.querySelector<HTMLButtonElement>('[data-thread-id="first"] button')!.click();
    await waitFor(() => Boolean(host.querySelector<HTMLImageElement>('.chat-media-image')?.naturalWidth));
    const image = host.querySelector<HTMLImageElement>('.chat-media-image')!;
    const src = image.src;
    expect(loadMessageFile).toHaveBeenCalledTimes(1);
    expect(loadMessageFile).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/workspace/first/frame.png' }));
    for (let index = 0; index < 60; index++) {
      setRevision(index + 1);
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(host.querySelector('.chat-media-image')).toBe(image);
      expect(image.src).toBe(src);
    }
    expect(loadMessageFile).toHaveBeenCalledTimes(1);
    await page.screenshot({ path: './__screenshots__/redeven-flower-media-stability.png' });
    host.querySelector<HTMLButtonElement>('[data-thread-id="second"] button')!.click();
    await vi.waitFor(() => expect(loadMessageFile, 'thread switch').toHaveBeenCalledTimes(2));
    expect(loadMessageFile).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/workspace/second/frame.png' }));
    changeWorkingDirectory();
    await vi.waitFor(() => expect(loadMessageFile, 'directory switch').toHaveBeenCalledTimes(3));
    expect(loadMessageFile).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/workspace/moved/frame.png' }));
    const replacementLoad = vi.fn(async () => blob);
    setSurfaceAdapter({ ...initial, loadMessageFile: replacementLoad });
    await waitFor(() => replacementLoad.mock.calls.length > 0);
    expect(replacementLoad).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/workspace/moved/frame.png' }));
    await waitFor(() => Boolean(host.querySelector<HTMLImageElement>('.chat-media-image')?.naturalWidth));
    host.querySelector<HTMLButtonElement>('.chat-media-image-button')!.click();
    await waitFor(() => Boolean(document.querySelector('.chat-media-full-image')));
    setFilesystemScope('media-scope-two');
    await vi.waitFor(() => expect(replacementLoad).toHaveBeenCalledTimes(2));
    await waitFor(() => document.querySelector('.chat-media-full-image') === null);
    await waitFor(() => Boolean(host.querySelector<HTMLImageElement>('.chat-media-image')?.naturalWidth));
  }, 45000);

  it.each(['light', 'dark'] as const)('opens the existing file preview and containing folder from a chat image in %s mode', async (mode) => {
    await page.viewport(1200, 900);
    document.documentElement.classList.add(mode);
    document.documentElement.dataset.floeShellTheme = mode === 'dark' ? 'classic-dark' : 'paper';
    removeUIStorageItem(floatingWindowStorageKey('file-preview'));
    const blob = await imageBlob();
    const imageURL = URL.createObjectURL(blob);
    const [item, setItem] = createSignal<FileItem>();
    const [open, setOpen] = createSignal(false);
    const previewHost = document.createElement('div');
    document.body.appendChild(previewHost);
    const dispose = render(() => <FloeConfigProvider><LayoutProvider>
      <FilePreviewSurface open={open()} onOpenChange={setOpen} item={item()} descriptor={{ mode: 'image' }} objectUrl={imageURL}
        onCopyPath={async () => true} onDownload={vi.fn()} onAskFlower={vi.fn()} />
    </LayoutProvider></FloeConfigProvider>, previewHost);
    onTestFinished(() => {
      dispose(); previewHost.remove(); URL.revokeObjectURL(imageURL);
      document.documentElement.classList.remove(mode);
      document.documentElement.removeAttribute('data-floe-shell-theme');
      removeUIStorageItem(floatingWindowStorageKey('file-preview'));
    });
    const openFilePreview = vi.fn(async (file: FileItem) => { setItem(file); setOpen(true); });
    const openFileBrowserAtPath = vi.fn(async () => undefined);
    const navigation = createFlowerLinkedContextNavigation({
      openFilePreview, openFileBrowserAtPath,
      notifyInvalidFilePath: vi.fn(), notifyInvalidDirectoryPath: vi.fn(),
    });
    const seed = thread({ thread_id: 'image-actions', title: 'Workspace design', messages: [{
      id: 'image-reply', role: 'assistant', status: 'complete', turn_id: 'turn-image', created_at_ms: 2,
      content: 'Here is the updated workspace.\n\n![Workspace overview](/workspace/design/overview.png)\n\nOpen the image to take a closer look, or jump to its folder.',
    }] });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed],
      loadThread: async () => liveBootstrap(seed, 1), loadMessageFile: async () => blob,
      openMessageFile: navigation.openMessageFile,
    });
    runtime.style.height = '880px';
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="image-actions"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="image-actions"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('.chat-media-image')));
    const image = runtime.querySelector<HTMLImageElement>('.chat-media-image')!;
    await waitFor(() => image.complete && image.naturalWidth > 0);
    const media = image.closest<HTMLElement>('.chat-media')!;
    const trigger = media.querySelector<HTMLButtonElement>('.chat-media-image-button')!;
    const folder = media.querySelector<HTMLButtonElement>('button[aria-label="Open containing folder"]')!;
    const preview = media.querySelector<HTMLButtonElement>('button[aria-label="Preview image"]')!;
    expect(media.querySelector('a')).toBeNull();
    expect(folder).toBeTruthy();
    expect(preview).toBeTruthy();
    expect(folder.title).toBe('Open containing folder');
    expect(preview.title).toBe('Preview image');
    const canvas = media.querySelector<HTMLElement>('.chat-media-viewport')!;
    const actions = folder.parentElement!;
    expect(getComputedStyle(canvas, '::before').content).toBe('none');
    expect(getComputedStyle(image).objectFit).toBe('contain');
    expect(getComputedStyle(actions).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(actions).borderWidth).toBe('0px');
    expect(getComputedStyle(actions).opacity).toBe('1');
    for (const button of [folder, preview]) {
      const bounds = button.getBoundingClientRect();
      expect(bounds.width).toBe(bounds.height);
      expect(getComputedStyle(button).borderRadius).toBe('50%');
      expect(bounds.top).toBeGreaterThanOrEqual(image.getBoundingClientRect().bottom - 1);
    }
    await userEvent.hover(trigger);
    await waitFor(() => getComputedStyle(folder.parentElement!).opacity === '1');
    await page.screenshot({ path: `./__screenshots__/redeven-flower-image-actions-${mode}.png` });
    await userEvent.click(folder);
    expect(openFileBrowserAtPath).toHaveBeenCalledWith('/workspace/design', { title: 'design', openStrategy: 'focus_latest_or_create' });
    expect(openFilePreview).not.toHaveBeenCalled();
    expect(document.querySelector('.file-preview-floating-window')).toBeNull();
    await userEvent.click(trigger);
    await waitFor(() => Boolean(document.querySelector('.file-preview-floating-window .redeven-file-preview img')));
    const window = document.querySelector<HTMLElement>('.file-preview-floating-window')!;
    expect(openFilePreview).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/workspace/design/overview.png' }), { focus: true, reusePolicy: 'same_file_or_create' });
    expect(window.querySelector('h2')!.textContent).toBe('overview.png');
    expect(document.querySelector('.chat-media-preview-window')).toBeNull();
    expect(document.querySelector('[aria-modal="true"]')).toBeNull();
    const fullImage = window.querySelector<HTMLImageElement>('img')!;
    await waitFor(() => fullImage.complete && fullImage.naturalWidth > 0 && getComputedStyle(window).opacity === '1');
    await page.screenshot({ path: `./__screenshots__/redeven-flower-image-window-${mode}.png` });
    // Repeated requests retain the same host surface.
    preview.click();
    await waitFor(() => openFilePreview.mock.calls.length === 2);
    expect(openFilePreview).toHaveBeenCalledTimes(2);
    expect(document.querySelector('.file-preview-floating-window')).toBe(window);
    window.querySelector<HTMLButtonElement>('[data-floe-floating-window-control="close"]')!.click();
    await waitFor(() => !document.querySelector('.file-preview-floating-window'));
    preview.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => Boolean(document.querySelector('.file-preview-floating-window')));
    expect(openFilePreview).toHaveBeenCalledTimes(3);
    document.querySelector<HTMLButtonElement>('.file-preview-floating-window [data-floe-floating-window-control="close"]')!.click();
    await waitFor(() => !document.querySelector('.file-preview-floating-window'));
    await page.viewport(390, 844);
    await waitFor(() => image.getBoundingClientRect().width <= 390);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    expect(folder.getBoundingClientRect().right).toBeLessThanOrEqual(media.getBoundingClientRect().right);
    expect(preview.getBoundingClientRect().top).toBeGreaterThanOrEqual(image.getBoundingClientRect().bottom - 1);
  });

  it('opens a local HTML file in the existing floating preview and distinguishes expansion states', async () => {
    await page.viewport(1200, 900);
    removeUIStorageItem(floatingWindowStorageKey('file-preview'));
    const html = '<h1>Interactive report</h1><button>Update report</button>';
    const [item, setItem] = createSignal<FileItem>();
    const [open, setOpen] = createSignal(false);
    const previewHost = document.createElement('div');
    document.body.appendChild(previewHost);
    const dispose = render(() => <FloeConfigProvider><LayoutProvider>
      <FilePreviewSurface open={open()} onOpenChange={setOpen} item={item()} descriptor={{ mode: 'html' }} text={html}
        onCopyPath={async () => true} onDownload={vi.fn()} onAskFlower={vi.fn()} />
    </LayoutProvider></FloeConfigProvider>, previewHost);
    onTestFinished(() => { dispose(); previewHost.remove(); removeUIStorageItem(floatingWindowStorageKey('file-preview')); });
    const openFilePreview = vi.fn(async (file: FileItem) => { setItem(file); setOpen(true); });
    const openFileBrowserAtPath = vi.fn(async () => undefined);
    const navigation = createFlowerLinkedContextNavigation({
      openFilePreview, openFileBrowserAtPath, notifyInvalidFilePath: vi.fn(), notifyInvalidDirectoryPath: vi.fn(),
    });
    const seed = thread({ thread_id: 'html-actions', title: 'Interactive report', messages: [{
      id: 'html-reply', role: 'assistant', status: 'complete', turn_id: 'html-turn', created_at_ms: 2,
      content: '[Interactive report](/workspace/reports/report.html)',
    }] });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed],
      loadThread: async () => liveBootstrap(seed, 1), loadMessageFile: async () => new Blob([html], { type: 'text/plain' }),
      openMessageFile: navigation.openMessageFile,
    });
    runtime.style.height = '850px';
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="html-actions"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="html-actions"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('[data-media-kind="html"] iframe')));
    const media = runtime.querySelector<HTMLElement>('[data-media-kind="html"]')!;
    const frame = media.querySelector('iframe');
    const expansion = media.querySelector<HTMLButtonElement>('button[aria-label="Expand preview"]')!;
    const expandIcon = expansion.querySelector('svg')!.innerHTML;
    expect(media.getBoundingClientRect().width).toBeGreaterThan(350);
    expect(getComputedStyle(media.querySelector('.chat-html-canvas')!).borderWidth).toBe('0px');
    await userEvent.click(expansion);
    expect(expansion.getAttribute('aria-expanded')).toBe('true');
    expect(expansion.getAttribute('aria-label')).toBe('Collapse preview');
    expect(expansion.querySelector('svg')!.innerHTML).not.toBe(expandIcon);
    expect(media.querySelector('iframe')).toBe(frame);
    // Expanding a tall canvas moves its toolbar as the transcript follows the tail.
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    expansion.scrollIntoView({ block: 'center' });
    await waitFor(() => {
      const box = expansion.getBoundingClientRect();
      return expansion.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    await userEvent.click(expansion);
    expect(expansion.getAttribute('aria-expanded')).toBe('false');
    const more = media.querySelector<HTMLElement>('[aria-label="More actions"]')!;
    const preview = media.querySelector<HTMLButtonElement>('[data-chat-media-action=preview]')!;
    expect(preview.getAttribute('aria-label')).toBe('Open file preview');
    await userEvent.click(preview);
    await waitFor(() => Boolean(document.querySelector('.file-preview-floating-window iframe.html-preview-frame')));
    const window = document.querySelector<HTMLElement>('.file-preview-floating-window')!;
    expect(openFilePreview).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/workspace/reports/report.html' }), { focus: true, reusePolicy: 'same_file_or_create' });
    expect(window.querySelector('h2')!.textContent).toBe('report.html');
    expect(media.querySelector('iframe')).toBe(frame);
    await page.screenshot({ path: './__screenshots__/redeven-flower-html-preview-window.png' });
    window.querySelector<HTMLButtonElement>('[data-floe-floating-window-control="close"]')!.click();
    await waitFor(() => !document.querySelector('.file-preview-floating-window'));
    await userEvent.click(more);
    await userEvent.click(page.getByRole('menuitem', { name: 'Open containing folder' }));
    expect(openFileBrowserAtPath).toHaveBeenCalledWith('/workspace/reports', { title: 'reports', openStrategy: 'focus_latest_or_create' });
    await page.viewport(390, 844);
    await waitFor(() => media.getBoundingClientRect().width <= 390);
    expect(media.getBoundingClientRect().width).toBeGreaterThan(200);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });

  it('renders an assistant screenshot, file preview, and web link through the real conversation surface', async () => {
    await page.viewport(1600, 950);
    const ref = `computer://browser-main/${'a'.repeat(64)}`;
    const seed = thread({ thread_id: 'rich-media', title: 'Visual report', messages: [{ id: 'reply', role: 'assistant', status: 'complete', turn_id: 'turn-1', created_at_ms: 2,
      content: `Here is the result.\n\n![Workspace overview](${ref})\n\n[Interactive report](/workspace/redeven/report.html)\n\n[Read the guide](https://example.com/guide.html)` }] });
    const loadComputerFrame = vi.fn(async () => imageBlob());
    const loadMessageFile = vi.fn(async () => new Blob(['<style>body{padding:20px;background:#f5f7f4;color:#213c31}h1{font-size:28px;margin:10px 0}p{color:#64796d}button{background:#315f49;color:white;border:0;border-radius:8px;padding:10px 18px;cursor:pointer}</style><small>WORKSPACE INSIGHTS</small><h1>Ready for your next idea.</h1><p>A self-contained preview, directly in the conversation.</p><button onclick="this.textContent=\'Updated\'">Update report</button>'], { type: 'text/plain; charset=utf-8' }));
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1), loadComputerFrame, loadMessageFile });
    runtime.style.height = '850px';
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="rich-media"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="rich-media"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('.chat-media-image')));
    expect(loadComputerFrame).toHaveBeenCalledWith(expect.objectContaining({ thread_id: 'rich-media', resource_ref: ref }));
    const preview = runtime.querySelector<HTMLElement>('[data-media-kind="html"]')!;
    preview.scrollIntoView();
    await waitFor(() => Boolean(preview.querySelector('iframe')));
    expect(loadMessageFile).toHaveBeenCalledWith(expect.objectContaining({ path: '/workspace/redeven/report.html' }));
    expect(preview.querySelector('iframe')!.sandbox.value).toBe('allow-scripts allow-pointer-lock');
    const image = runtime.querySelector<HTMLImageElement>('.chat-media-image')!;
    await waitFor(() => image.complete && image.naturalWidth > 0);
    for (const element of [image, image.parentElement!, image.closest('.chat-media')!]) {
      expect(getComputedStyle(element).borderWidth).toBe('0px');
    }
    const expectAligned = () => {
      const column = runtime.querySelector('.flower-composer')!.getBoundingClientRect();
      const viewport = image.closest<HTMLElement>('.chat-media-viewport')!;
      expect(getComputedStyle(viewport, '::before').content).toBe('none');
      expect(image.getBoundingClientRect().height).toBeLessThanOrEqual(viewport.clientHeight + 1);
      for (const frame of [preview, image.closest('.chat-media')!]) {
        const rect = frame.getBoundingClientRect();
        expect(rect.left).toBeCloseTo(column.left, 0);
        expect(rect.right).toBeCloseTo(column.right, 0);
      }
      const slot = image.closest('button')!.getBoundingClientRect();
      const scale = Math.min(1, slot.width / image.naturalWidth, slot.height / image.naturalHeight);
      const pixels = image.getBoundingClientRect();
      expect(Math.abs(pixels.width - image.naturalWidth * scale)).toBeLessThan(1);
      expect(Math.abs(pixels.height - image.naturalHeight * scale)).toBeLessThan(1);
      expect(pixels.left).toBeCloseTo(slot.left, 0);
      expect(pixels.top + pixels.height / 2).toBeCloseTo(slot.top + slot.height / 2, 0);
    };
    expectAligned();
    expect(getComputedStyle(image.closest('.chat-media')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    const link = runtime.querySelector<HTMLAnchorElement>('a[href="https://example.com/guide.html"]')!;
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.querySelector('svg')).toBeNull();
    expect(runtime.querySelectorAll('[data-media-kind="html"]').length).toBe(1);
    expect(loadMessageFile).toHaveBeenCalledTimes(1);
    const transcript = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
    transcript.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
    transcript.scrollTop = 0;
    await page.screenshot({ path: './__screenshots__/redeven-flower-rich-media.png' });
    await page.viewport(390, 844);
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    transcript.scrollTop = 0;
    await waitFor(() => image.getBoundingClientRect().width <= 390);
    expect(image.getBoundingClientRect().top).toBeGreaterThanOrEqual(transcript.getBoundingClientRect().top);
    expectAligned();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    await page.screenshot({ path: './__screenshots__/redeven-flower-rich-media-mobile.png' });
  });

  it.each(['./report.md', './nested/report.md', '../report.md'])('opens local Markdown report link %s relative to the conversation directory', async href => {
    await page.viewport(1200, 900);
    const reportPath = new URL(href, 'file:///workspace/reports/openai-cache-audit/').pathname;
    const seed = thread({ thread_id: 'markdown-report-link', title: 'Markdown report', working_dir: '/workspace/reports/openai-cache-audit', messages: [{
      id: 'report-reply', role: 'assistant', status: 'complete', turn_id: 'report-turn', created_at_ms: 2,
      content: `| File | Notes |\n| --- | --- |\n| [View the full report](${href}) | Reference |`,
    }] });
    const openMessageFile = vi.fn(async () => undefined);
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed],
      loadThread: async () => liveBootstrap(seed, 1), openMessageFile,
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="markdown-report-link"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="markdown-report-link"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('a.flower-chat-md-link')));
    const link = runtime.querySelector<HTMLAnchorElement>('a.flower-chat-md-link')!;
    await userEvent.click(link);
    await vi.waitFor(() => expect(openMessageFile).toHaveBeenCalledWith(expect.objectContaining({ path: reportPath, action: 'preview' })));
    expect(link.getAttribute('href')).toBe(href);
  });

  it('keeps media nodes and their resource resolution stable through streaming and completion', async () => {
    const root = document.createElement('div'); document.body.appendChild(root);
    const prefix = '![Clip](/project/demo.mp4)\n\n```html preview\n<button>Preview</button>\n```\n\n';
    const [content, setContent] = createSignal(`${prefix}Working`);
    const [streaming, setStreaming] = createSignal(true);
    const resolve = vi.fn(async () => ({ src: previewVideo }));
    const dispose = render(() => <FlowerMarkdownBlock content={content()} streaming={streaming()} mediaEnabled copyCodeLabel="Copy code" codeCopiedLabel="Copied" mediaLabels={markdownMediaEnUS} resolveMedia={resolve} />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    await waitFor(() => Boolean(root.querySelector('video')) && Boolean(root.querySelector('iframe')));
    const video = root.querySelector('video')!; const frame = root.querySelector('iframe');
    for (let index = 0; index < 100; index++) { setContent(`${prefix}Working ${index}`); await Promise.resolve(); }
    setStreaming(false);
    await Promise.resolve();
    expect(root.querySelector('video')).toBe(video);
    expect(getComputedStyle(video.closest('.chat-media')!).borderWidth).toBe('0px');
    expect(getComputedStyle(video).borderWidth).toBe('0px');
    await waitFor(() => video.readyState >= 1);
    video.muted = true;
    await video.play();
    await waitFor(() => video.currentTime > 0);
    video.pause();
    expect(root.querySelector('iframe')).toBe(frame);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('keeps media semantics and mounted nodes stable while labels become ready', async () => {
    const root = document.createElement('div'); document.body.appendChild(root);
    const [labels, setLabels] = createSignal<typeof markdownMediaEnUS>();
    let completeHTML!: (html: string) => void;
    const resolve = vi.fn(async () => ({ loadHTML: () => new Promise<string>(done => { completeHTML = done; }) }));
    const dispose = render(() => <FlowerMarkdownBlock content="[Report](/Users/demo/report.html)" mediaEnabled
      copyCodeLabel="Copy code" codeCopiedLabel="Copied" mediaLabels={labels()} resolveMedia={resolve} />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    expect(root.querySelector('a')).toBeNull();
    expect(root.querySelector('[data-floe-markdown-media]')).toBeTruthy();
    await waitFor(() => resolve.mock.calls.length === 1);
    const media = root.querySelector<HTMLElement>('.chat-media')!;
    expect(media.textContent).toContain(markdownMediaEnUS.loading);
    expect(media.querySelector('a, iframe')).toBeNull();
    expect(media.querySelector('[data-chat-media-action=source]')).toBeTruthy();
    setLabels({ ...markdownMediaEnUS, loading: 'Preparing preview…', html: 'HTML preview' });
    await waitFor(() => media.textContent?.includes('Preparing preview…') === true);
    expect(root.querySelector('.chat-media')).toBe(media);
    expect(root.querySelector('a')).toBeNull();
    expect(resolve).toHaveBeenCalledTimes(1);
    completeHTML('<h1>Ready</h1>');
    await waitFor(() => Boolean(media.querySelector('iframe')));
    expect(root.querySelector('.chat-media')).toBe(media);
    expect(media.querySelector('iframe')?.title).toBe('Report');
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it.each(['/Users/example-user/Downloads/code/test/pelican-ride.html', './pelican-ride.html'])(
    'keeps the chat document and scroll position while HTML preview %s loads', async (source) => {
    await page.viewport(1200, 900);
    let resolveFile!: (value: Blob) => void;
    const loadMessageFile = vi.fn(() => new Promise<Blob>(resolve => { resolveFile = resolve; }));
    const openMessageFile = vi.fn(async () => undefined);
    const seed = thread({ thread_id: 'html-loading', title: 'Loading report', working_dir: '/Users/example-user/Downloads/code/test', messages: [{
      id: 'html-loading-reply', role: 'assistant', status: 'complete', turn_id: 'html-loading-turn', created_at_ms: 2,
      content: `${'Report details.\n\n'.repeat(30)}[Interactive report](${source})\n\n${'More report details.\n\n'.repeat(30)}`,
    }] });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1), loadMessageFile, openMessageFile,
    });
    runtime.style.height = '850px';
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="html-loading"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="html-loading"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('[data-media-kind="html"]')));
    const media = runtime.querySelector<HTMLElement>('[data-media-kind="html"]')!;
    media.scrollIntoView();
    await waitFor(() => loadMessageFile.mock.calls.length === 1);
    expect(media.querySelector('a')).toBeNull();
    expect(media.textContent).toContain('Loading preview');
    expect(media.querySelector('iframe')).toBeNull();
    const transcript = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
    transcript.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, bubbles: true }));
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    const initialURL = window.location.href;
    const initialRoot = document.documentElement;
    const initialScroll = transcript.scrollTop;
    expect(initialScroll).toBeGreaterThan(0);
    const loadingHeight = media.querySelector('.chat-html-canvas')!.getBoundingClientRect().height;
    await userEvent.click(media.querySelector<HTMLElement>('.chat-html-loading')!);
    expect(window.location.href).toBe(initialURL);
    expect(document.documentElement).toBe(initialRoot);
    expect(runtime.isConnected).toBe(true);
    expect(runtime.querySelector('.flower-chat-transcript')).toBe(transcript);
    expect(transcript.scrollTop).toBe(initialScroll);
    expect(openMessageFile).not.toHaveBeenCalled();
    expect(loadMessageFile).toHaveBeenCalledWith(expect.objectContaining({ path: '/Users/example-user/Downloads/code/test/pelican-ride.html' }));

    resolveFile(new Blob(['<h1>Ready</h1>'], { type: 'text/plain' }));
    await waitFor(() => Boolean(media.querySelector('iframe')));
    expect(media.querySelector('a')).toBeNull();
    expect(media.querySelector('.chat-html-canvas')!.getBoundingClientRect().height).toBe(loadingHeight);
    expect(media.querySelector<HTMLButtonElement>('button[aria-label="Expand preview"]')).toBeTruthy();
    await userEvent.click(media.querySelector<HTMLElement>('[aria-label="More actions"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Open file preview' }));
    await vi.waitFor(() => expect(openMessageFile).toHaveBeenCalled());
    expect(openMessageFile).toHaveBeenCalledWith({ path: '/Users/example-user/Downloads/code/test/pelican-ride.html', action: 'preview' });
  });

  it.each([
    { status: 403, reason: markdownMediaEnUS.fileDenied },
    { status: 404, reason: markdownMediaEnUS.fileMissing },
    { status: 413, reason: markdownMediaEnUS.htmlTooLarge, code: 'html_preview_too_large' },
  ])('shows only authorized recovery for a historical HTML link after HTTP $status', async ({ status, reason, code }) => {
    const path = '/workspace/report.html';
    const seed = thread({ thread_id: 'file-error', messages: [{ id: 'reply', role: 'assistant', status: 'complete',
      turn_id: 'turn', created_at_ms: 2, content: `[Report](${path})` }] });
    const openMessageFile = vi.fn(async () => undefined);
    const loadMessageFile = vi.fn().mockRejectedValue(Object.assign(new Error('File read failed'), { status, code }));
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed],
      loadThread: async () => liveBootstrap(seed, 1), loadMessageFile, openMessageFile });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="file-error"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="file-error"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('.chat-html-canvas[data-state="error"]')));
    const card = runtime.querySelector<HTMLElement>('.chat-html-canvas')!;
    expect(card.textContent).toContain(reason);
    expect(card.querySelector('iframe, a, .chat-html-toolbar')).toBeNull();
    const actions = Array.from(card.querySelectorAll('button'));
    expect(actions.map(button => button.textContent)).toEqual(code ? [markdownMediaEnUS.revealInFolder] : []);
    if (code) {
      await userEvent.click(actions[0]!);
      expect(openMessageFile).toHaveBeenCalledWith({ path, action: 'reveal' });
    } else expect(openMessageFile).not.toHaveBeenCalled();
    expect(loadMessageFile).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('opens deferred HTML only on a gesture (host viewer %s)', async hostViewer => {
    const path = '/workspace/report.html';
    const seed = thread({ thread_id: 'deferred', messages: [{ id: 'reply', role: 'assistant', status: 'complete',
      turn_id: 'turn', created_at_ms: 2, content: '[Report](/workspace/report.html)' }] });
    const openMessageFile = vi.fn(async () => undefined);
    const loadMessageFile = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Deferred'),
      {status: 413, code: 'html_preview_deferred', data: {size: 3 << 20}}))
      .mockResolvedValue(new Blob(['<main>Report</main><!--', 'x'.repeat(3 << 20), '-->'], {type:'text/plain'}));
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed],
      loadThread: async () => liveBootstrap(seed, 1), loadMessageFile, openMessageFile: hostViewer ? openMessageFile : undefined });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="deferred"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="deferred"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-deferred-html] button')));
    const card = runtime.querySelector<HTMLElement>('[data-flower-deferred-html]')!;
    expect(card.textContent).toContain('3.0 MiB');
    expect(card.querySelector('iframe')).toBeNull();
    expect(loadMessageFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({path, inline: true}));
    expect(openMessageFile).not.toHaveBeenCalled();
    await userEvent.click(card.querySelector('button')!);
    if (hostViewer) {
      expect(openMessageFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({path, action:'preview'}));
      expect(loadMessageFile).toHaveBeenCalledTimes(1);
    } else {
      await waitFor(() => Boolean(document.querySelector('.flower-attachment-preview-window iframe')));
      expect(loadMessageFile).toHaveBeenCalledTimes(2);
      expect(loadMessageFile.mock.calls[1][0].inline).toBeUndefined();
      expect(document.querySelector('.flower-attachment-preview-window iframe')?.getAttribute('sandbox')).toBe('allow-scripts allow-pointer-lock');
    }
  });

  it('retries a failed HTML file in place and restores its preview', async () => {
    const loadMessageFile = vi.fn().mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce(new Blob(['<h1>Recovered</h1>'], { type: 'text/plain' }));
    const seed = thread({ thread_id: 'html-retry', messages: [{ id: 'html-retry-reply', role: 'assistant', status: 'complete',
      turn_id: 'html-retry-turn', created_at_ms: 2, content: '[Report](./report.html)' }] });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [seed],
      loadThread: async () => liveBootstrap(seed, 1), loadMessageFile });
    runtime.style.height = '850px';
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="html-retry"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="html-retry"] button')!.click();
    await waitFor(() => Boolean(runtime.querySelector('.chat-media-retry')));
    const media = runtime.querySelector<HTMLElement>('[data-media-kind="html"]')!;
    expect(media.querySelector('a, iframe')).toBeNull();
    expect(media.querySelectorAll('.chat-media-retry')).toHaveLength(1);
    expect(media.querySelector('[data-chat-media-action=source]')).toBeTruthy();
    expect(media.querySelector('[data-chat-media-action=expand]')).toBeTruthy();
    const initialURL = window.location.href;
    await userEvent.click(media.querySelector<HTMLButtonElement>('.chat-media-retry')!);
    await waitFor(() => Boolean(media.querySelector('iframe')));
    expect(window.location.href).toBe(initialURL);
    expect(runtime.querySelector('[data-media-kind="html"]')).toBe(media);
    expect(media.querySelector('a, .chat-media-retry')).toBeNull();
    expect(loadMessageFile).toHaveBeenCalledTimes(2);
  });

  it('offers retry after a failed load and does not dispatch incomplete streaming references', async () => {
    const root = document.createElement('div'); document.body.appendChild(root);
    const [content, setContent] = createSignal('![Screenshot](/project/image.png)');
    const resolve = vi.fn(async () => { throw new Error('unavailable'); });
    const dispose = render(() => <FlowerMarkdownBlock content={content()} streaming mediaEnabled copyCodeLabel="Copy code" codeCopiedLabel="Copied" mediaLabels={markdownMediaEnUS} resolveMedia={resolve} />, root);
    onTestFinished(() => { dispose(); root.remove(); });
    await new Promise<void>(done => requestAnimationFrame(() => done()));
    expect(resolve).not.toHaveBeenCalled();
    setContent('![Screenshot](/project/image.png)\n\nMore');
    await waitFor(() => root.textContent?.includes('Preview unavailable') === true);
    root.querySelector<HTMLButtonElement>('.chat-media-retry')!.click();
    await waitFor(() => resolve.mock.calls.length === 2);
  });
});
