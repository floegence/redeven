import { describe, expect, it, vi } from 'vitest';
import { flowerMarkdownFilePath, htmlPreviewSourceDirectory, openHtmlPreviewLink, resolveFlowerMarkdownMedia } from './flowerMarkdownMedia';
import { markdownMediaEnUS } from './mediaCopy';
import { createFlowerPictureLayouts } from './inlinePictures';
import type { FlowerSurfaceAdapter } from '../../contracts/flowerSurfaceContracts';

describe('Flower Markdown resource resolution', () => {
  it('only carries validated screenshot geometry across messages of the same thread, target and revision', () => {
    const pictures = createFlowerPictureLayouts();
    const sha256 = 'a'.repeat(64);
    const ref = `computer://target/${sha256}`;
    const frame = { session_id: 'viewer', target_id: 'target', mime_type: 'image/png', viewer_revision: 4, sequence: 3,
      sha256, resource_ref: ref, width: 300, height: 320 };
    const draft = pictures.admit('one', 'draft', true);
    expect(draft.size(ref)).toBeUndefined();
    for (const changes of [{ frame_id: 'private' }, { target_id: 'other' }, { sha256: 'b'.repeat(64) }, { width: 0 },
      { height: -1 }, { width: 1.5 }, { width: Infinity }, { width: 16384, height: 16384 }]) pictures.observeFrame('one', { ...frame, ...changes });
    expect(pictures.admit('one', 'unverified', false).size(ref)).toBeUndefined();
    pictures.observeFrame('one', frame);
    expect(pictures.admit('one', 'draft', false)).toBe(draft);
    expect(draft.size(ref)).toBeUndefined();
    const next = pictures.admit('one', 'next', false);
    expect(next.size(ref)).toEqual({ width: 300, height: 320 });
    expect(next.size(`computer://other/${sha256}`)).toBeUndefined();
    expect(next.size(`computer://target/${'b'.repeat(64)}`)).toBeUndefined();
    expect(pictures.admit('two', 'next', false).size(ref)).toBeUndefined();
    for (const path of ['/capture.png', 'https://example.com/image.png']) {
      next.decoded(path, { naturalWidth: 300, naturalHeight: 320 } as HTMLImageElement);
      expect(pictures.admit('one', 'later', false).size(path)).toBeUndefined();
    }
  });
  it('opens a source citation with a filesystem path and a separate line destination', async () => {
    const openMessageFile = vi.fn(async () => undefined);
    const signal = new AbortController().signal;
    await openHtmlPreviewLink('/project/AutomationWorkspace.tsx#L2232', '', signal, { adapter: { openMessageFile }, copy: markdownMediaEnUS });
    expect(openMessageFile).toHaveBeenCalledWith({ path: '/project/AutomationWorkspace.tsx', location: { line: 2232 }, action: 'preview', signal });
  });
  it('routes HTML links using the bound source directory without an application URL', async () => {
    const openMessageFile = vi.fn(async () => undefined);
    const openMessageURL = vi.fn(async () => undefined);
    const signal = new AbortController().signal;
    const context = { adapter: { openMessageFile, openMessageURL }, copy: markdownMediaEnUS };
    const fenceDirectory = htmlPreviewSourceDirectory({ kind: 'html', html: '<h1>Report</h1>', title: '' }, '/workspace/thread');
    const fileDirectory = htmlPreviewSourceDirectory({ kind: 'html', src: './reports/index.html', title: '' }, '/workspace/thread');
    expect(fenceDirectory).toBe('/workspace/thread');
    expect(fileDirectory).toBe('/workspace/thread/reports');
    await openHtmlPreviewLink('./details.html', fenceDirectory, signal, context);
    await openHtmlPreviewLink('../report%20one.pdf', fileDirectory, signal, context);
    await openHtmlPreviewLink('/runtime/absolute.html', '', signal, context);
    await openHtmlPreviewLink('https://example.com/news#economy', '', signal, context);
    expect(openMessageFile.mock.calls).toEqual([
      [{ path: '/workspace/thread/details.html', action: 'preview', signal }],
      [{ path: '/workspace/thread/report one.pdf', action: 'preview', signal }],
      [{ path: '/runtime/absolute.html', action: 'preview', signal }],
    ]);
    expect(openMessageURL).toHaveBeenCalledWith({ url: 'https://example.com/news#economy', signal });
  });

  it('rejects unsafe, unbound, unavailable, cancelled and failed HTML opens explicitly', async () => {
    const openMessageFile = vi.fn(async () => undefined);
    const openMessageURL = vi.fn(async () => undefined);
    const controller = new AbortController();
    const context = { adapter: { openMessageFile, openMessageURL }, copy: markdownMediaEnUS };
    for (const href of ['javascript:alert(1)', 'data:text/html,hello', 'file:///secret', 'https://user:password@example.com']) {
      await expect(openHtmlPreviewLink(href, '/workspace', controller.signal, context)).rejects.toThrow(markdownMediaEnUS.unsupportedLink);
    }
    for (const href of ['//other-host/path', '#economy', '\\secret', 'bad%zz.html', '\u0000file.html']) {
      await expect(openHtmlPreviewLink(href, '/workspace', controller.signal, context)).rejects.toThrow(markdownMediaEnUS.invalidLink);
    }
    await expect(openHtmlPreviewLink('./details.html', '', controller.signal, context)).rejects.toThrow(markdownMediaEnUS.relativePathUnavailable);
    expect(openMessageFile).not.toHaveBeenCalled();
    expect(openMessageURL).not.toHaveBeenCalled();
    await expect(openHtmlPreviewLink('/workspace/a.html', '', controller.signal, { adapter: {}, copy: markdownMediaEnUS })).rejects.toThrow(markdownMediaEnUS.linkUnavailable);
    for (const message of ['Permission denied', 'File not found', 'Browser failed']) {
      openMessageFile.mockRejectedValueOnce(new Error(message));
      await expect(openHtmlPreviewLink('/workspace/a.html', '', controller.signal, context)).rejects.toThrow(message);
    }
    controller.abort();
    await expect(openHtmlPreviewLink('https://example.com', '', controller.signal, context)).rejects.toThrow();
    expect(openMessageURL).not.toHaveBeenCalled();
  });

  it.each(['image://' + 'b'.repeat(64) + '/jpeg', 'media:v1:' + 'b'.repeat(64)])('loads canonical tool image %s through thread membership without reopening the source file', async ref => {
    const loadToolImage = vi.fn(async () => new Blob(['pixels'], { type: 'image/jpeg' }));
    const loadMessageFile = vi.fn();
    const adapter = { loadToolImage, loadMessageFile } as unknown as FlowerSurfaceAdapter;
    const controller = new AbortController();
    const resource = await resolveFlowerMarkdownMedia({ kind: 'image', title: 'photo.jpg', src: ref }, controller.signal, { adapter, threadID: 'thread-a', workingDirectory: '/project', copy: markdownMediaEnUS, onActionError: vi.fn() });
    expect(loadToolImage).toHaveBeenCalledWith({ thread_id: 'thread-a', resource_ref: ref, signal: controller.signal });
    expect(loadMessageFile).not.toHaveBeenCalled();
    expect(resource.src).toMatch(/^blob:/);
    expect(resource.reveal).toBeUndefined();
    controller.abort();
  });
  it('resolves paths without granting URL or application API authority', () => {
    expect(flowerMarkdownFilePath('./reports/a b.html', '/project')).toBe('/project/reports/a b.html');
    expect(flowerMarkdownFilePath('../image.png', '/project/reports')).toBe('/project/image.png');
    for (const source of ['//host/secret', 'file:///secret', 'javascript:alert(1)', 'data:image/png,secret', '\\host\\file', '\u0000a']) {
      expect(flowerMarkdownFilePath(source, '/project')).toBeUndefined();
    }
  });
  it('uses thread-authorized screenshot loading and releases its object URL on disposal', async () => {
    const loadComputerFrame = vi.fn(async () => new Blob(['pixels'], { type: 'image/png' }));
    const adapter = { loadComputerFrame } as unknown as FlowerSurfaceAdapter;
    const controller = new AbortController();
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const ref = `computer://browser-main/${'a'.repeat(64)}`;
    const resource = await resolveFlowerMarkdownMedia({ kind: 'image', title: 'Screenshot', src: ref }, controller.signal, { adapter, threadID: 'thread-a', workingDirectory: '/project', copy: markdownMediaEnUS, onActionError: vi.fn() });
    expect(loadComputerFrame).toHaveBeenCalledWith(expect.objectContaining({ thread_id: 'thread-a', resource_ref: ref }));
    expect(resource.src).toMatch(/^blob:/);
    expect(resource.openURL).toBeUndefined();
    expect(resource.preview).toBeUndefined();
    expect(resource.reveal).toBeUndefined();
    controller.abort();
    expect(revoke).toHaveBeenCalledWith(resource.src);
    revoke.mockRestore();
  });
  it('rejects type mismatches and cancelled reads before creating a media URL', async () => {
    const controller = new AbortController();
    const adapter = { loadMessageFile: async () => new Blob(['html'], { type: 'text/plain' }) } as unknown as FlowerSurfaceAdapter;
    const context = { adapter, threadID: 'thread-a', workingDirectory: '/project', copy: markdownMediaEnUS, onActionError: vi.fn() };
    await expect(resolveFlowerMarkdownMedia({ kind: 'video', title: '', src: '/project/a.mp4' }, controller.signal, context)).rejects.toMatchObject({ message: markdownMediaEnUS.unsupportedFile, reveal: undefined });
    controller.abort();
    await expect(resolveFlowerMarkdownMedia({ kind: 'html', title: '', src: '/project/a.html' }, controller.signal, context)).rejects.toThrow();
  });
  it('exposes preview and reveal actions for local HTML files', async () => {
    // Only file-backed HTML opts into the file viewer's budget.
    const openMessageFile = vi.fn(async () => undefined);
    const controller = new AbortController();
    const adapter = {
      loadMessageFile: vi.fn(async () => new Blob(['<main>preview</main>'], { type: 'text/plain' })),
      openMessageFile,
    } as unknown as FlowerSurfaceAdapter;
    const resolved = await resolveFlowerMarkdownMedia({ kind: 'html', title: 'Report', src: './report.html' }, controller.signal, {
      adapter,
      threadID: 'thread-a',
      workingDirectory: '/project',
      copy: markdownMediaEnUS,
      onActionError: vi.fn(),
    });

    expect(resolved.preview?.label).toBe(markdownMediaEnUS.previewHTML);
    expect(resolved.htmlMaxBytes).toBe(2_097_152);
    expect(resolved.reveal?.label).toBe(markdownMediaEnUS.revealInFolder);
    resolved.preview?.onSelect();
    resolved.reveal?.onSelect();
    expect(openMessageFile.mock.calls).toEqual([
      [{ path: '/project/report.html', action: 'preview' }],
      [{ path: '/project/report.html', action: 'reveal' }],
    ]);
  });

  it('uses exact UTF-8 byte limits, with or without an HTTP transport', async () => {
    const doc = '界'.repeat(699050) + 'ab';
    const source = { kind: 'html' as const, title: 'Report', src: '/project/report.html' };
    const openMessageFile = vi.fn(async () => {});
    const load = (blob: Blob) => resolveFlowerMarkdownMedia(source, new AbortController().signal, {
      adapter: { loadMessageFile: async () => blob, openMessageFile } as unknown as FlowerSurfaceAdapter,
      threadID: 'thread-a', workingDirectory: '/project', copy: markdownMediaEnUS, onActionError: vi.fn(),
    });
    const accepted = await load(new Blob([doc], {type: 'text/plain'}));
    expect(await accepted.loadHTML?.(new AbortController().signal)).toBe(doc);
    await expect(load(new Blob([doc, 'a'], {type: 'text/plain'}))).rejects.toMatchObject({ message: markdownMediaEnUS.previewHTML, size: 2097153, open: expect.any(Function), reveal: expect.any(Object) });
    await expect(load(new Blob([new Uint8Array((20 << 20)+1)], {type:'text/plain'}))).rejects.toMatchObject({ message: markdownMediaEnUS.htmlTooLarge });
    await expect(load(new Blob([doc], {type: 'text/plain-other'}))).rejects.toMatchObject({message: markdownMediaEnUS.unsupportedFile, reveal: undefined});
  });

  it('bounds SVG images from host readers and expires the ready folder action on disposal', async () => {
    const controller = new AbortController();
    const revealFile = vi.fn();
    const read = (length: number) => resolveFlowerMarkdownMedia({ kind: 'image', title: 'Map', src: './map.svg' }, controller.signal, {
      adapter: { loadMessageFile: async () => new Blob([new Uint8Array(length)], { type: 'image/svg+xml;charset=utf-8' }) } as unknown as FlowerSurfaceAdapter,
      threadID: 'test', workingDirectory: '/project', copy: markdownMediaEnUS, onActionError: vi.fn(), revealFile,
    });
    await expect(read(524289)).rejects.toMatchObject({ message: markdownMediaEnUS.svgTooLarge, reveal: expect.any(Object) });
    const resolved = await read(524288);
    expect(resolved.src).toMatch(/^blob:/);
    resolved.reveal!.onSelect();
    controller.abort();
    resolved.reveal!.onSelect();
    expect(revealFile.mock.calls).toEqual([['/project/map.svg']]);
  });

  it('only offers a folder action for an authorized file rejection', async () => {
    const openMessageFile = vi.fn(async () => {});
    const source = {kind: 'html' as const, title: '', src: './report.html'};
    const fail = (status: number, code?: string, canReveal = true) => resolveFlowerMarkdownMedia(source, new AbortController().signal, {
      adapter: { openMessageFile: canReveal ? openMessageFile : undefined, loadMessageFile: async () => { throw Object.assign(new Error('transport'), { status, code }); } } as unknown as FlowerSurfaceAdapter,
      threadID: 'test', workingDirectory: '/project', copy: markdownMediaEnUS, onActionError: vi.fn(),
    });
    for (const status of [401, 403]) await expect(fail(status)).rejects.toMatchObject({ message: markdownMediaEnUS.fileDenied, reveal: undefined });
    await expect(fail(404)).rejects.toMatchObject({ message: markdownMediaEnUS.fileMissing, reveal: undefined });
    await expect(fail(415)).rejects.toMatchObject({ message: markdownMediaEnUS.unsupportedFile, reveal: undefined });
    await expect(fail(413, 'html_preview_too_large', false)).rejects.toMatchObject({ message: markdownMediaEnUS.htmlTooLarge, reveal: undefined });
    await expect(fail(503)).rejects.toThrow('transport');
    await expect(fail(413)).rejects.toMatchObject({ message: markdownMediaEnUS.unavailable, reveal: undefined });
    const error = await fail(413, 'html_preview_too_large').catch(error => error);
    expect(error.message).toBe(markdownMediaEnUS.htmlTooLarge);
    error.reveal.onSelect();
    expect(openMessageFile.mock.calls).toEqual([[{path:'/project/report.html', action:'reveal'}]]);
  });
  it('opens an authorized local file or its folder through distinct host actions', async () => {
    const openMessageFile = vi.fn(async () => undefined);
    const onActionError = vi.fn();
    const controller = new AbortController();
    const adapter = { loadMessageFile: vi.fn(async () => new Blob(['pixels'], { type: 'image/png' })), openMessageFile } as unknown as FlowerSurfaceAdapter;
    let copy = markdownMediaEnUS;
    const resolved = await resolveFlowerMarkdownMedia({ kind: 'image', title: 'Chart', src: './figures/chart.png' }, controller.signal, {
      adapter, threadID: 't', workingDirectory: '/project', get copy() { return copy; }, onActionError,
    });
    expect(resolved.preview!.label).toBe(copy.previewImage);
    copy = { ...copy, previewImage: 'Preview selected image', revealInFolder: 'Show image folder' };
    expect(resolved.preview!.label).toBe(copy.previewImage);
    expect(resolved.reveal!.label).toBe(copy.revealInFolder);
    expect(adapter.loadMessageFile).toHaveBeenCalledTimes(1);
    expect(resolved.openURL).toBeUndefined();
    resolved.preview!.onSelect();
    resolved.reveal!.onSelect();
    expect(openMessageFile.mock.calls).toEqual([[{ path: '/project/figures/chart.png', action: 'preview' }], [{ path: '/project/figures/chart.png', action: 'reveal' }]]);
    openMessageFile.mockRejectedValueOnce(new Error('access denied'));
    resolved.preview!.onSelect();
    await Promise.resolve();
    expect(onActionError).toHaveBeenCalledWith(expect.objectContaining({ message: 'access denied' }));
    controller.abort();
    resolved.preview!.onSelect();
    expect(openMessageFile).toHaveBeenCalledTimes(3);
  });
  it('never fetches local bytes for an arbitrary web address', async () => {
    const loadMessageFile = vi.fn();
    const context = { adapter: { loadMessageFile } as unknown as FlowerSurfaceAdapter, threadID: 't', workingDirectory: '/project', copy: markdownMediaEnUS, onActionError: vi.fn() };
    expect(await resolveFlowerMarkdownMedia({ kind: 'video', title: '', src: 'https://example.com/demo.mp4' }, new AbortController().signal, context)).toEqual({ src: 'https://example.com/demo.mp4', openURL: 'https://example.com/demo.mp4' });
    expect(loadMessageFile).not.toHaveBeenCalled();
  });
});
