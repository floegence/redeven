import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import { createFilePreviewController } from './createFilePreviewController';

const openReadFileStreamChannelMock = vi.fn();

vi.mock('../services/localApi', () => ({prepareLocalApiRequestInit: vi.fn(async (init: RequestInit) => init)}));

vi.mock('../utils/fileStreamReader', () => ({
  openReadFileStreamChannel: (...args: unknown[]) => openReadFileStreamChannelMock(...args),
}));

function flushAsync(): Promise<void> {
  return Promise.resolve().then(() => Promise.resolve());
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createTextChannel(text: string, truncated = false) {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return {
    meta: {
      content_len: bytes.length,
      truncated,
    },
    channel: {
      reader: {
        readExactly: vi.fn(async (size: number) => {
          const next = bytes.slice(offset, offset + size);
          offset += next.length;
          return next;
        }),
      },
      close: vi.fn(async () => undefined),
      stream: {
        reset: vi.fn(),
      },
    },
  };
}

afterEach(() => {
  openReadFileStreamChannelMock.mockReset();
});

describe('createFilePreviewController', () => {
  it.each([false, true])('keeps presentation bytes intact and rejects truncated inputs (%s)', async truncated => {
    const file = { id: '/deck.pptx', name: 'deck.pptx', path: '/deck.pptx', type: 'file' } satisfies FileItem;
    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('PK synthetic presentation', truncated));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => null, canWrite: () => true });
      return disposeRoot;
    });
    try {
      await controller.openPreview(file);
      expect(controller.descriptor().mode).toBe(truncated ? 'unsupported' : 'pptx');
      if (truncated) expect(controller.bytes()).toBeNull();
      else expect(Array.from(controller.bytes()!)).toEqual(Array.from(new TextEncoder().encode('PK synthetic presentation')));
      expect(controller.editing()).toBe(false);
      if (truncated) expect(controller.message()).toBe('This presentation is too large to preview.');
    } finally { dispose(); }
  });

  it.each([false, true])('passes original XLSX bytes to the renderer without parsing (%s)', async truncated => {
    const file = { id: '/book.xlsx', name: 'book.xlsx', path: '/book.xlsx', type: 'file' } satisfies FileItem;
    // Deliberately not parseable: transport must not own the workbook parser.
    const data = 'PK workbook bytes with comments';
    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel(data, truncated));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => null, canWrite: () => true });
      return disposeRoot;
    });
    try {
      await controller.openPreview(file);
      expect(controller.descriptor().mode).toBe(truncated ? 'unsupported' : 'xlsx');
      if (truncated) expect(controller.bytes()).toBeNull();
      else expect(Array.from(controller.bytes()!)).toEqual(Array.from(new TextEncoder().encode(data)));
      expect(controller.error()).toBeNull();
      expect(controller.canEdit()).toBe(false);
    } finally { dispose(); }
  });

  it('retains presentation references only until the mounted preview releases them', async () => {
    const file = { id: '/report.html', name: 'report.html', path: '/report.html', type: 'file' } satisfies FileItem;
    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('<h1>Report</h1>'));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => null, canWrite: () => true });
      return disposeRoot;
    });
    try {
      await controller.openPreview(file);
      const release = controller.retainContent();
      const bytes = controller.bytes();
      controller.closePreview();
      expect(controller.open()).toBe(false);
      expect(controller.item()).toBe(file);
      expect(controller.bytes()).toBe(bytes);
      expect(controller.text()).toBe('<h1>Report</h1>');
      controller.beginEditing();
      controller.updateDraft('Stale edit');
      await controller.retry();
      expect(controller.editing()).toBe(false);
      expect(controller.draftText()).toBe('<h1>Report</h1>');
      expect(openReadFileStreamChannelMock).toHaveBeenCalledOnce();
      release();
      expect(controller.item()).toBeNull();
      expect(controller.bytes()).toBeNull();
      expect(controller.text()).toBe('');
      release();
    } finally { dispose(); }
  });

  it('does not let an older presentation release clear a reopened preview', async () => {
    const first = { id: '/first.html', name: 'first.html', path: '/first.html', type: 'file' } satisfies FileItem;
    const second = { ...first, id: '/second.html', name: 'second.html', path: '/second.html' };
    openReadFileStreamChannelMock.mockImplementation(async ({ path }) => createTextChannel(path));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => null, canWrite: () => false });
      return disposeRoot;
    });
    try {
      await controller.openPreview(first);
      const releaseFirst = controller.retainContent();
      controller.closePreview();
      await controller.openPreview(second);
      const releaseSecond = controller.retainContent();
      releaseFirst();
      expect(controller.open()).toBe(true);
      expect(controller.text()).toBe('/second.html');
      controller.closePreview();
      releaseFirst();
      expect(controller.item()).toBe(second);
      releaseSecond();
      expect(controller.item()).toBeNull();
    } finally { dispose(); }
  });

  it('cancels an in-flight read immediately while the exiting presentation remains mounted', async () => {
    const file = { id: '/report.html', name: 'report.html', path: '/report.html', type: 'file' } satisfies FileItem;
    const read = deferred<Uint8Array<ArrayBuffer>>();
    const channel = createTextChannel('X');
    channel.channel.reader.readExactly.mockImplementation(() => read.promise);
    openReadFileStreamChannelMock.mockResolvedValue(channel);
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => null, canWrite: () => false });
      return disposeRoot;
    });
    try {
      const opening = controller.openPreview(file);
      await vi.waitFor(() => expect(channel.channel.reader.readExactly).toHaveBeenCalledOnce());
      const release = controller.retainContent();
      controller.closePreview();
      expect(channel.channel.stream.reset).toHaveBeenCalledOnce();
      expect(channel.channel.close).toHaveBeenCalledOnce();
      expect(controller.item()).toBe(file);
      read.resolve(new Uint8Array([88]));
      await opening;
      expect(controller.text()).toBe('');
      release();
      expect(controller.item()).toBeNull();
      expect(controller.loading()).toBe(false);
    } finally { dispose(); }
  });

  it('releases retained content on owner disposal without waiting for a surface callback', async () => {
    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('<h1>Report</h1>'));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => null, canWrite: () => false });
      return disposeRoot;
    });
    await controller.openPreview({ id: '/report.html', name: 'report.html', path: '/report.html', type: 'file' });
    const release = controller.retainContent();
    dispose();
    expect(controller.item()).toBeNull();
    expect(controller.bytes()).toBeNull();
    expect(controller.text()).toBe('');
    release();
  });

  it('keeps a dirty draft through confirmed exit and releases its bytes afterwards', async () => {
    const file = { id: '/report.html', name: 'report.html', path: '/report.html', type: 'file' } satisfies FileItem;
    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('<h1>Saved</h1>'));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => null, canWrite: () => true });
      return disposeRoot;
    });
    try {
      await controller.openPreview(file);
      const release = controller.retainContent();
      controller.beginEditing();
      controller.updateDraft('<h1>Draft</h1>');
      controller.closePreview();
      expect(controller.open()).toBe(true);
      expect(controller.closeConfirmOpen()).toBe(true);
      await controller.confirmDiscardAndContinue();
      expect(controller.open()).toBe(false);
      expect(controller.closeConfirmOpen()).toBe(false);
      expect(controller.editing()).toBe(true);
      expect(controller.draftText()).toBe('<h1>Draft</h1>');
      expect(await controller.saveCurrent()).toBe(false);
      release();
      expect(controller.item()).toBeNull();
      expect(controller.draftText()).toBe('');
      expect(controller.dirty()).toBe(false);
    } finally { dispose(); }
  });

  it('revokes an image object URL only when its exiting presentation releases', async () => {
    const file = { id: '/photo.png', name: 'photo.png', path: '/photo.png', type: 'file' } satisfies FileItem;
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview-image');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('image bytes'));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => null, canWrite: () => false });
      return disposeRoot;
    });
    try {
      await controller.openPreview(file);
      const release = controller.retainContent();
      controller.closePreview();
      expect(controller.objectUrl()).toBe('blob:preview-image');
      expect(revokeUrl).not.toHaveBeenCalled();
      release();
      expect(controller.objectUrl()).toBe('');
      expect(revokeUrl).toHaveBeenCalledExactlyOnceWith('blob:preview-image');
    } finally { dispose(); createUrl.mockRestore(); revokeUrl.mockRestore(); }
  });

  it('rejects an image load that closes while stream teardown is pending', async () => {
    const file = { id: '/photo.png', name: 'photo.png', path: '/photo.png', type: 'file' } satisfies FileItem;
    const closed = deferred<undefined>();
    const channel = createTextChannel('image bytes');
    channel.channel.close.mockImplementation(() => closed.promise);
    openReadFileStreamChannelMock.mockResolvedValue(channel);
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => null, canWrite: () => false });
      return disposeRoot;
    });
    try {
      const opening = controller.openPreview(file);
      await vi.waitFor(() => expect(channel.channel.close).toHaveBeenCalled());
      controller.closePreview();
      closed.resolve(undefined);
      await opening;
      expect(createUrl).not.toHaveBeenCalled();
      expect(controller.bytes()).toBeNull();
      expect(controller.objectUrl()).toBe('');
    } finally { dispose(); createUrl.mockRestore(); }
  });

  it('opens HTML in page mode and preserves save, discard, and dirty-close behavior', async () => {
    const file = { id: '/workspace/report.html', name: 'report.html', path: '/workspace/report.html', type: 'file' } satisfies FileItem;
    const original = '<h1>Original report</h1>';
    const saved = '<h1>Saved report</h1>';
    const writeFile = vi.fn(async () => ({ success: true }));
    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel(original));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => ({ fs: { writeFile } } as any), canWrite: () => true });
      return disposeRoot;
    });
    try {
      await controller.openPreview(file);
      expect(controller.descriptor().mode).toBe('html');
      expect(controller.text()).toBe(original);
      expect(controller.editing()).toBe(false);
      expect(controller.canEdit()).toBe(true);
      controller.beginEditing();
      controller.updateDraft(saved);
      expect(controller.dirty()).toBe(true);
      expect(await controller.saveCurrent()).toBe(true);
      expect(writeFile).toHaveBeenCalledWith({ path: file.path, content: saved, encoding: 'utf8', createDirs: false });
      controller.revertCurrent();
      expect(controller.editing()).toBe(false);
      expect(controller.text()).toBe(saved);
      controller.beginEditing();
      controller.updateDraft('<h1>Unsaved report</h1>');
      controller.closePreview();
      expect(controller.closeConfirmOpen()).toBe(true);
      controller.cancelPendingAction();
      controller.revertCurrent();
      expect(controller.draftText()).toBe(saved);
      expect(controller.dirty()).toBe(false);
    } finally { dispose(); }
  });

  it.each([true, false])('rejects incomplete HTML without executing a partial document (known size: %s)', async knownSize => {
    const file = { id: '/report.html', name: 'report.html', path: '/report.html', type: 'file', size: knownSize ? 21 * 1024 * 1024 : undefined } satisfies FileItem;
    const channel = createTextChannel('<script>incomplete', true);
    openReadFileStreamChannelMock.mockResolvedValue(channel);
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => undefined, canWrite: () => true });
      return disposeRoot;
    });
    try {
      await controller.openPreview(file);
      expect(controller.descriptor().mode).toBe('unsupported');
      expect(controller.text()).toBe('');
      expect(controller.canEdit()).toBe(false);
      expect(controller.message()).toBe('This file is too large to preview.');
      if (knownSize) expect(openReadFileStreamChannelMock).not.toHaveBeenCalled();
      else expect(channel.channel.close).toHaveBeenCalledOnce();
    } finally { dispose(); }
  });

  it('keeps a PDF draft dirty after a failed binary save and confirms before closing', async () => {
    const file = { id: '/workspace/form.pdf', name: 'form.pdf', path: '/workspace/form.pdf', type: 'file' } satisfies FileItem;
    const writeFile = vi.fn().mockRejectedValueOnce(new Error('Disk is full')).mockResolvedValue({ success: true });
    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('%PDF-1.7 fixture'));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => ({ fs: { writeFile } } as any), canWrite: () => true });
      return disposeRoot;
    });
    try {
      await controller.openPreview(file);
      expect(controller.canEdit()).toBe(true);
      controller.beginEditing();
      const sourceBytes = controller.bytes()!;
      const savedBytes = new Uint8Array([37, 80, 68, 70, 0, 255]);
      const editor = controller.bindPdfEditor({ sourceBytes, save: async () => savedBytes });
      editor.markDirty();
      expect(await controller.saveCurrent()).toBe(false);
      expect(controller.dirty()).toBe(true);
      expect(controller.saveError()).toBe('Disk is full');
      controller.closePreview();
      expect(controller.closeConfirmOpen()).toBe(true);
      controller.cancelPendingAction();
      expect(await controller.saveCurrent()).toBe(true);
      expect(writeFile).toHaveBeenLastCalledWith({ path: file.path, content: 'JVBERgD/', encoding: 'base64', createDirs: false });
      expect(controller.dirty()).toBe(false);
      // A successful save must not replace the active bytes and jump back to page one.
      expect(controller.bytes()).toBe(sourceBytes);
      editor.markDirty();
      controller.revertCurrent();
      expect(controller.bytes()).toEqual(savedBytes);
      expect(controller.editing()).toBe(false);
      editor.markDirty();
      expect(controller.dirty()).toBe(false);
    } finally { dispose(); }
  });

  it('rejects stale PDF editors and rechecks write permission after serialization', async () => {
    const file = { id: '/form.pdf', name: 'form.pdf', path: '/form.pdf', type: 'file' } satisfies FileItem;
    const writeFile = vi.fn();
    const bytes = deferred<Uint8Array<ArrayBuffer>>();
    const [canWrite, setCanWrite] = createSignal(true);
    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('%PDF-1.7 fixture'));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot(disposeRoot => {
      controller = createFilePreviewController({ client: () => ({} as any), rpc: () => ({ fs: { writeFile } } as any), canWrite });
      return disposeRoot;
    });
    try {
      await controller.openPreview(file);
      controller.beginEditing();
      const editor = controller.bindPdfEditor({ sourceBytes: controller.bytes()!, save: () => bytes.promise });
      editor.markDirty();
      const saving = controller.saveCurrent();
      setCanWrite(false);
      bytes.resolve(new Uint8Array([37, 80, 68, 70]));
      expect(await saving).toBe(false);
      expect(writeFile).not.toHaveBeenCalled();
      expect(controller.dirty()).toBe(true);
      await controller.confirmDiscardAndContinue();
      controller.revertCurrent();
      editor.markDirty();
      expect(controller.dirty()).toBe(false);
    } finally { dispose(); }
  });

  it('loads a text preview, tracks dirty state, and saves edits through rpc.fs.writeFile', async () => {
    const file = { id: '/workspace/demo.ts', name: 'demo.ts', path: '/workspace/demo.ts', type: 'file' } satisfies FileItem;
    const writeFile = vi.fn(async () => ({ success: true }));
    const onSaved = vi.fn();

    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('const value = 1;\n'));

    const [client] = createSignal({} as any);
    const [rpc] = createSignal({ fs: { writeFile } } as any);
    const [canWrite] = createSignal(true);

    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite, onSaved });
      return disposeRoot;
    });

    try {
      await controller.openPreview(file);
      await flushAsync();

      expect(controller.text()).toBe('const value = 1;\n');
      expect(controller.draftText()).toBe('const value = 1;\n');
      expect(controller.canEdit()).toBe(true);

      controller.beginEditing();
      controller.updateDraft('const value = 2;\n');

      expect(controller.editing()).toBe(true);
      expect(controller.dirty()).toBe(true);

      await controller.saveCurrent();

      expect(writeFile).toHaveBeenCalledWith({
        path: '/workspace/demo.ts',
        content: 'const value = 2;\n',
        encoding: 'utf8',
        createDirs: false,
      });
      expect(controller.text()).toBe('const value = 2;\n');
      expect(controller.draftText()).toBe('const value = 2;\n');
      expect(controller.dirty()).toBe(false);
      expect(onSaved).toHaveBeenCalledWith('/workspace/demo.ts');
    } finally {
      dispose();
    }
  });

  it('requires confirmation before discarding dirty changes when opening another file or closing', async () => {
    const firstFile = { id: '/workspace/demo.ts', name: 'demo.ts', path: '/workspace/demo.ts', type: 'file' } satisfies FileItem;
    const secondFile = { id: '/workspace/demo.toml', name: 'demo.toml', path: '/workspace/demo.toml', type: 'file' } satisfies FileItem;

    openReadFileStreamChannelMock
      .mockResolvedValueOnce(createTextChannel('const value = 1;\n'))
      .mockResolvedValueOnce(createTextChannel('title = "redeven"\n'));

    const [client] = createSignal({} as any);
    const [rpc] = createSignal({ fs: { writeFile: vi.fn(async () => ({ success: true })) } } as any);
    const [canWrite] = createSignal(true);

    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite });
      return disposeRoot;
    });

    try {
      await controller.openPreview(firstFile);
      await flushAsync();

      controller.beginEditing();
      controller.updateDraft('const value = 2;\n');
      await controller.openPreview(secondFile);

      expect(controller.closeConfirmOpen()).toBe(true);
      expect(controller.closeConfirmMessage()).toContain('demo.ts');
      expect(controller.closeConfirmMessage()).toContain('demo.toml');
      expect(controller.item()?.path).toBe('/workspace/demo.ts');

      await controller.confirmDiscardAndContinue();
      await flushAsync();

      expect(controller.closeConfirmOpen()).toBe(false);
      expect(controller.item()?.path).toBe('/workspace/demo.toml');
      expect(controller.text()).toBe('title = "redeven"\n');
      expect(controller.dirty()).toBe(false);

      controller.beginEditing();
      controller.updateDraft('title = "changed"\n');
      controller.closePreview();

      expect(controller.closeConfirmOpen()).toBe(true);
      expect(controller.closeConfirmMessage()).toContain('close the preview');

      await controller.confirmDiscardAndContinue();

      expect(controller.open()).toBe(false);
      expect(controller.item()).toBe(null);
    } finally {
      dispose();
    }
  });

  it('exits edit mode when discard is pressed before any changes are made', async () => {
    const file = { id: '/workspace/demo.ts', name: 'demo.ts', path: '/workspace/demo.ts', type: 'file' } satisfies FileItem;

    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('const value = 1;\n'));

    const [client] = createSignal({} as any);
    const [rpc] = createSignal({ fs: { writeFile: vi.fn(async () => ({ success: true })) } } as any);
    const [canWrite] = createSignal(true);

    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite });
      return disposeRoot;
    });

    try {
      await controller.openPreview(file);
      await flushAsync();

      controller.beginEditing();

      expect(controller.editing()).toBe(true);
      expect(controller.dirty()).toBe(false);

      controller.revertCurrent();

      expect(controller.editing()).toBe(false);
      expect(controller.dirty()).toBe(false);
      expect(controller.draftText()).toBe('const value = 1;\n');
    } finally {
      dispose();
    }
  });

  it('shows a clear unsupported preview state for broken symlinks without opening a read stream', async () => {
    const brokenLink = {
      id: '/workspace/broken',
      name: 'broken',
      path: '/workspace/broken',
      type: 'file',
      link: { kind: 'symbolic', targetType: 'broken' },
    } satisfies FileItem;

    const [client] = createSignal({} as any);
    const [rpc] = createSignal({ fs: { writeFile: vi.fn(async () => ({ success: true })) } } as any);
    const [canWrite] = createSignal(true);

    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite });
      return disposeRoot;
    });

    try {
      await controller.openPreview(brokenLink);

      expect(openReadFileStreamChannelMock).not.toHaveBeenCalled();
      expect(controller.open()).toBe(true);
      expect(controller.item()?.path).toBe('/workspace/broken');
      expect(controller.descriptor()).toEqual({ mode: 'unsupported' });
      expect(controller.error()).toBe('This symbolic link target is unavailable.');
      expect(controller.message()).toBe('This symbolic link target is unavailable.');
    } finally {
      dispose();
    }
  });

  it('waits for the connection and retries the latest preview request', async () => {
    const file = { id: '/workspace/demo.ts', name: 'demo.ts', path: '/workspace/demo.ts', type: 'file' } satisfies FileItem;

    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('const value = 1;\n'));

    const [client, setClient] = createSignal<any>(null);
    const [rpc] = createSignal({ fs: { writeFile: vi.fn(async () => ({ success: true })) } } as any);
    const [canWrite] = createSignal(true);

    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite });
      return disposeRoot;
    });

    try {
      await controller.openPreview(file);
      await flushAsync();

      expect(controller.open()).toBe(true);
      expect(controller.item()?.path).toBe('/workspace/demo.ts');
      expect(controller.loading()).toBe(false);
      expect(controller.errorType()).toBe('connection_error');
      expect(controller.message()).toBe('Waiting for connection...');
      expect(openReadFileStreamChannelMock).not.toHaveBeenCalled();

      setClient({ id: 'client-ready' });
      await flushAsync();

      expect(openReadFileStreamChannelMock).toHaveBeenCalledTimes(1);
      expect(openReadFileStreamChannelMock).toHaveBeenCalledWith({
        client: { id: 'client-ready' },
        path: '/workspace/demo.ts',
        offset: 0,
        maxBytes: expect.any(Number),
        signal: expect.any(AbortSignal),
        requireComplete: false,
      });
      expect(controller.loading()).toBe(false);
      expect(controller.error()).toBe(null);
      expect(controller.message()).toBe('');
      expect(controller.text()).toBe('const value = 1;\n');
    } finally {
      dispose();
    }
  });

  it('cancels a connection retry when the preview is closed before the client is ready', async () => {
    const file = { id: '/workspace/demo.ts', name: 'demo.ts', path: '/workspace/demo.ts', type: 'file' } satisfies FileItem;

    const [client, setClient] = createSignal<any>(null);
    const [rpc] = createSignal({ fs: { writeFile: vi.fn(async () => ({ success: true })) } } as any);
    const [canWrite] = createSignal(true);

    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite });
      return disposeRoot;
    });

    try {
      await controller.openPreview(file);
      await flushAsync();

      controller.closePreview();
      setClient({ id: 'client-ready' });
      await flushAsync();

      expect(controller.open()).toBe(false);
      expect(controller.item()).toBe(null);
      expect(openReadFileStreamChannelMock).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('settles rejected stream teardown promises when an in-flight preview closes', async () => {
    const file = { id: '/workspace/demo.ts', name: 'demo.ts', path: '/workspace/demo.ts', type: 'file' } satisfies FileItem;
    const read = deferred<Uint8Array<ArrayBuffer>>();
    const reset = vi.fn(() => Promise.reject(new Error('reset rejected during teardown')));
    const close = vi.fn(() => Promise.reject(new Error('close rejected during teardown')));
    openReadFileStreamChannelMock.mockResolvedValue({
      meta: { content_len: 1, truncated: false },
      channel: {
        reader: { readExactly: vi.fn(() => read.promise) },
        stream: { reset },
        close,
      },
    });
    const [client] = createSignal({ id: 'client-ready' } as any);
    const [rpc] = createSignal({ fs: { writeFile: vi.fn(async () => ({ success: true })) } } as any);
    const [canWrite] = createSignal(true);
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite });
      return disposeRoot;
    });

    try {
      const opening = controller.openPreview(file);
      await vi.waitFor(() => expect(openReadFileStreamChannelMock).toHaveBeenCalledTimes(1));
      controller.closePreview();
      await flushAsync();

      expect(reset).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
      expect(controller.open()).toBe(false);

      read.resolve(new Uint8Array([65]));
      await opening;
      await flushAsync();
      expect(controller.open()).toBe(false);
    } finally {
      dispose();
    }
  });

  it('opens media previews as resource URLs without waiting for a Flowersec file stream', async () => {
    const videoFile = {
      id: '/workspace/demo.mp4',
      name: 'demo.mp4',
      path: '/workspace/demo.mp4',
      type: 'file',
      size: 128 * 1024 * 1024,
    } satisfies FileItem;
    const audioFile = {
      id: '/workspace/audio.mp3',
      name: 'audio.mp3',
      path: '/workspace/audio.mp3',
      type: 'file',
    } satisfies FileItem;

    const [client] = createSignal<any>(null);
    const [rpc] = createSignal({ fs: { writeFile: vi.fn(async () => ({ success: true })) } } as any);
    const [canWrite] = createSignal(true);

    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite });
      return disposeRoot;
    });

    try {
      await controller.openPreview(videoFile);
      await flushAsync();

      expect(openReadFileStreamChannelMock).not.toHaveBeenCalled();
      expect(controller.open()).toBe(true);
      expect(controller.loading()).toBe(false);
      expect(controller.error()).toBe(null);
      expect(controller.message()).toBe('');
      expect(controller.descriptor().mode).toBe('video');
      expect(controller.resourceUrl()).toBe('/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Fdemo.mp4');
      expect(controller.bytes()).toBe(null);
      expect(controller.objectUrl()).toBe('');

      await controller.openPreview(audioFile);
      await flushAsync();

      expect(openReadFileStreamChannelMock).not.toHaveBeenCalled();
      expect(controller.descriptor().mode).toBe('audio');
      expect(controller.resourceUrl()).toBe('/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Faudio.mp3');
    } finally {
      dispose();
    }
  });

  it('clears stale media resource URLs when switching back to a byte-loaded preview', async () => {
    const videoFile = { id: '/workspace/demo.mp4', name: 'demo.mp4', path: '/workspace/demo.mp4', type: 'file' } satisfies FileItem;
    const textFile = { id: '/workspace/demo.ts', name: 'demo.ts', path: '/workspace/demo.ts', type: 'file' } satisfies FileItem;

    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('const value = 1;\n'));

    const [client] = createSignal({ id: 'client-ready' } as any);
    const [rpc] = createSignal({ fs: { writeFile: vi.fn(async () => ({ success: true })) } } as any);
    const [canWrite] = createSignal(true);

    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite });
      return disposeRoot;
    });

    try {
      await controller.openPreview(videoFile);
      await flushAsync();
      expect(controller.resourceUrl()).toBe('/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Fdemo.mp4');

      await controller.openPreview(textFile);
      await flushAsync();

      expect(openReadFileStreamChannelMock).toHaveBeenCalledTimes(1);
      expect(controller.descriptor().mode).toBe('text');
      expect(controller.text()).toBe('const value = 1;\n');
      expect(controller.resourceUrl()).toBe('');
    } finally {
      dispose();
    }
  });

  it('loads only the newest pending preview after the connection becomes ready', async () => {
    const firstFile = { id: '/workspace/first.ts', name: 'first.ts', path: '/workspace/first.ts', type: 'file' } satisfies FileItem;
    const secondFile = { id: '/workspace/second.ts', name: 'second.ts', path: '/workspace/second.ts', type: 'file' } satisfies FileItem;

    openReadFileStreamChannelMock.mockResolvedValue(createTextChannel('const second = true;\n'));

    const [client, setClient] = createSignal<any>(null);
    const [rpc] = createSignal({ fs: { writeFile: vi.fn(async () => ({ success: true })) } } as any);
    const [canWrite] = createSignal(true);

    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose = createRoot((disposeRoot) => {
      controller = createFilePreviewController({ client, rpc, canWrite });
      return disposeRoot;
    });

    try {
      await controller.openPreview(firstFile);
      await controller.openPreview(secondFile);
      await flushAsync();

      expect(controller.item()?.path).toBe('/workspace/second.ts');
      expect(openReadFileStreamChannelMock).not.toHaveBeenCalled();

      setClient({ id: 'client-ready' });
      await flushAsync();

      expect(openReadFileStreamChannelMock).toHaveBeenCalledTimes(1);
      expect(openReadFileStreamChannelMock).toHaveBeenCalledWith(expect.objectContaining({
        path: '/workspace/second.ts',
      }));
      expect(controller.text()).toBe('const second = true;\n');
    } finally {
      dispose();
    }
  });
});

describe('file preview recovery', () => {
  it('retains the missing state while retrying once and replaces it only after success', async () => {
    const file = {id:'/missing.txt',name:'missing.txt',path:'/missing.txt',type:'file'} satisfies FileItem;
    const retry = deferred<ReturnType<typeof createTextChannel>>();
    openReadFileStreamChannelMock.mockRejectedValueOnce(Object.assign(new Error('Access denied text must not override status'),{code:404})).mockReturnValueOnce(retry.promise);
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose=createRoot(dispose=>{controller=createFilePreviewController({client:()=>({} as any),rpc:()=>undefined,canWrite:()=>false});return dispose;});
    try {
      await controller.openPreview(file);
      expect(controller.errorType()).toBe('not_found');
      const retained=controller.error();
      const pending=controller.retry();
      await controller.retry();
      expect(controller.loading()).toBe(true);
      expect(controller.error()).toBe(retained);
      expect(openReadFileStreamChannelMock).toHaveBeenCalledTimes(2);
      retry.resolve(createTextChannel('restored'));
      await pending;
      expect(controller.error()).toBeNull();
      expect(controller.text()).toBe('restored');
    } finally {dispose();}
  });

  it('ignores a delayed retry after switching to another target', async () => {
    const old={id:'/old.txt',name:'old.txt',path:'/old.txt',type:'file'} satisfies FileItem;
    const next={...old,id:'/next.txt',name:'next.txt',path:'/next.txt'};
    const retry=deferred<ReturnType<typeof createTextChannel>>();
    openReadFileStreamChannelMock.mockRejectedValueOnce(Object.assign(new Error('gone'),{code:404})).mockReturnValueOnce(retry.promise).mockResolvedValueOnce(createTextChannel('new target'));
    let controller!: ReturnType<typeof createFilePreviewController>;
    const dispose=createRoot(dispose=>{controller=createFilePreviewController({client:()=>({} as any),rpc:()=>undefined,canWrite:()=>false});return dispose;});
    try {
      await controller.openPreview(old);
      const pending=controller.retry();
      await controller.openPreview(next);
      const stale=createTextChannel('old target');retry.resolve(stale);await pending;
      expect(controller.item()?.path).toBe('/next.txt');
      expect(controller.text()).toBe('new target');
      expect(stale.channel.close).toHaveBeenCalledOnce();
    } finally {dispose();}
  });

  it.each([[404,'not_found'],[403,'permission_denied'],[409,'type_changed'],[200,'render_error']] as const)('classifies media failure using authorized HEAD %s',async(status,kind)=>{
    const fetchMock=vi.fn(async()=>new Response(null,{status,statusText:status===409?'path is a directory':'Unavailable'}));vi.stubGlobal('fetch',fetchMock);
    let controller!:ReturnType<typeof createFilePreviewController>;
    const dispose=createRoot(dispose=>{controller=createFilePreviewController({client:()=>undefined,rpc:()=>undefined,canWrite:()=>false});return dispose;});
    try {
      await controller.openPreview({id:'/movie.mp4',name:'movie.mp4',path:'/movie.mp4',type:'file'});
      await controller.reportResourceError('/movie.mp4',controller.resourceUrl());
      expect(controller.errorType()).toBe(kind);
      expect(fetchMock).toHaveBeenCalledWith(controller.resourceUrl(),expect.objectContaining({method:'HEAD',cache:'no-store'}));
      fetchMock.mockResolvedValueOnce(new Response(null,{status:200}));
      await controller.retry();
      expect(controller.error()).toBeNull();
      expect(controller.resourceUrl()).toContain('movie.mp4');
      expect(openReadFileStreamChannelMock).not.toHaveBeenCalled();
    } finally {dispose();vi.unstubAllGlobals();}
  });
});
