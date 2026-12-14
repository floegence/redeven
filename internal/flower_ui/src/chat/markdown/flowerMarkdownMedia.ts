import { MarkdownPreviewUnavailable, safeMarkdownMediaURL, type MarkdownMediaSource } from '@floegence/floe-webapp-core/chat-media';
import { HTML_FILE_PREVIEW_MAX_BYTES } from '../../htmlFilePreviewLimit';
import type { ResolvedMarkdownMedia } from '@floegence/floe-webapp-core/chat';
import type { FlowerMarkdownMediaCopy } from './mediaCopy';
import type { FlowerSurfaceAdapter } from '../../contracts/flowerSurfaceContracts';

import { resolveFileLinkTarget } from '../../preview/fileLinkTarget';
export { flowerMarkdownFilePath } from '../../preview/fileLinkTarget';

export const computerPicture = /^computer:\/\/([a-zA-Z0-9_-]+)\/([a-f0-9]{64})$/u;

export function htmlPreviewSourceDirectory(source: MarkdownMediaSource, workingDirectory: string): string {
  if (source.html !== undefined) return workingDirectory;
  const path = resolveFileLinkTarget(source.src ?? '', workingDirectory)?.path;
  return path ? path.slice(0, path.lastIndexOf('/')) || '/' : '';
}

export async function openHtmlPreviewLink(
  href: string,
  directory: string,
  signal: AbortSignal,
  context: Readonly<{
    adapter: Pick<FlowerSurfaceAdapter, 'openMessageFile' | 'openMessageURL'>;
    copy: Pick<FlowerMarkdownMediaCopy, 'linkUnavailable' | 'relativePathUnavailable' | 'invalidLink' | 'unsupportedLink'>;
  }>,
): Promise<void> {
  signal.throwIfAborted();
  const raw = href.trim();
  if (!raw || [...href].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 || char === '\\')) {
    throw new Error(context.copy.invalidLink);
  }
  const url = safeMarkdownMediaURL(raw);
  if (url) {
    if (!context.adapter.openMessageURL) throw new Error(context.copy.linkUnavailable);
    await context.adapter.openMessageURL({ url, signal });
    return;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) throw new Error(context.copy.unsupportedLink);
  if (raw.startsWith('//') || raw.startsWith('#')) throw new Error(context.copy.invalidLink);
  if (!raw.startsWith('/') && !directory.startsWith('/')) throw new Error(context.copy.relativePathUnavailable);
  const target = resolveFileLinkTarget(raw, directory);
  if (!target) throw new Error(context.copy.invalidLink);
  if (!context.adapter.openMessageFile) throw new Error(context.copy.linkUnavailable);
  signal.throwIfAborted();
  await context.adapter.openMessageFile({ ...target, action: 'preview', signal });
}

// Only a rejection issued after the Runtime opened the scoped file establishes
// a recovery target. A path in Markdown or a generic HTTP error cannot do so.
function messageFileFailure(error: unknown, copy: FlowerMarkdownMediaCopy, reveal?: () => void) {
  if (!error || typeof error !== 'object' || !('status' in error)) return;
  const code = 'code' in error ? error.code : undefined;
  const folder = reveal && { label: copy.revealInFolder, onSelect: reveal };
  switch (error.status) {
    case 401:
    case 403: return new MarkdownPreviewUnavailable(copy.fileDenied);
    case 404: return new MarkdownPreviewUnavailable(copy.fileMissing);
    case 413:
      if (code === 'html_preview_too_large') return new MarkdownPreviewUnavailable(copy.htmlTooLarge, folder);
      if (code === 'svg_preview_too_large') return new MarkdownPreviewUnavailable(copy.svgTooLarge, folder);
      return new MarkdownPreviewUnavailable(copy.unavailable);
    case 415: return code === 'svg_preview_unsupported'
      ? new MarkdownPreviewUnavailable(copy.svgUnsupported, folder)
      : new MarkdownPreviewUnavailable(copy.unsupportedFile);
    case 400:
    case 409: return new MarkdownPreviewUnavailable(copy.unsupportedFile);
  }
}

export async function readMessageFilePreview(
  load: NonNullable<FlowerSurfaceAdapter['loadMessageFile']>,
  path: string,
  signal: AbortSignal,
  copy: FlowerMarkdownMediaCopy,
  reveal?: () => void,
): Promise<Blob> {
  signal.throwIfAborted();
  let blob: Blob;
  try {
    blob = await load({ path, signal });
  } catch (error) {
    signal.throwIfAborted();
    throw messageFileFailure(error, copy, reveal) ?? error;
  }
  signal.throwIfAborted();
  if (blob.type.split(';', 1)[0] === 'image/svg+xml' && blob.size > 512 * 1024) {
    throw new MarkdownPreviewUnavailable(copy.svgTooLarge, reveal && { label: copy.revealInFolder, onSelect: reveal });
  }
  return blob;
}

export async function resolveFlowerMarkdownMedia(
  source: MarkdownMediaSource,
  signal: AbortSignal,
  context: Readonly<{
    adapter: FlowerSurfaceAdapter;
    threadID: string;
    itemID?: string;
    workingDirectory: string;
    copy: FlowerMarkdownMediaCopy;
    onActionError: (error: unknown) => void;
    revealFile?: (path: string) => void;
  }>,
): Promise<ResolvedMarkdownMedia> {
  const remote = safeMarkdownMediaURL(source.src ?? '');
  if (remote) {
    if (source.kind === 'html') throw new Error('Remote HTML must be saved locally before previewing');
    return { src: remote, openURL: remote };
  }
  const frame = computerPicture.exec(source.src ?? '');
  let blob: Blob;
  let preview: (() => void) | undefined;
  let reveal: (() => void) | undefined;
  if (frame && source.kind === 'image' && context.adapter.loadComputerFrame) {
    blob = await context.adapter.loadComputerFrame({ thread_id: context.threadID, target_id: frame[1], sha256: frame[2], resource_ref: source.src!, signal });
  } else if ((/^media:v1:[a-f0-9]{64}$/u.test(source.src ?? '') || /^image:\/\/[a-f0-9]{64}\/(png|jpeg|webp)$/u.test(source.src ?? '')) && source.kind === 'image' && context.adapter.loadToolImage) {
    blob = await context.adapter.loadToolImage({ thread_id: context.threadID, ...(context.itemID && { item_id: context.itemID }), resource_ref: source.src!, signal });
  } else {
    const path = resolveFileLinkTarget(source.src ?? '', context.workingDirectory)?.path;
    if (!path || !context.adapter.loadMessageFile) throw new MarkdownPreviewUnavailable(context.copy.linkUnavailable);
    const open = context.adapter.openMessageFile;
    const revealFile = context.revealFile;
    if (open) {
      preview = () => { if (!signal.aborted) void open({ path, action: 'preview' }).catch(context.onActionError); };
      reveal = () => { void open({ path, action: 'reveal' }).catch(context.onActionError); };
    } else if (revealFile) {
      reveal = () => revealFile(path);
    }
    blob = await readMessageFilePreview(context.adapter.loadMessageFile, path, signal, context.copy, reveal);
  }
  signal.throwIfAborted();
  const folder = reveal && {
    get label() { return context.copy.revealInFolder; },
    onSelect: () => { if (!signal.aborted) reveal?.(); },
  };
  if (source.kind === 'html') {
    if (blob.type.split(';', 1)[0] !== 'text/plain') throw new MarkdownPreviewUnavailable(context.copy.unsupportedFile);
    if (blob.size > HTML_FILE_PREVIEW_MAX_BYTES) {
      throw new MarkdownPreviewUnavailable(context.copy.htmlTooLarge, reveal && { label: context.copy.revealInFolder, onSelect: reveal });
    }
    return {
      htmlMaxBytes: HTML_FILE_PREVIEW_MAX_BYTES,
      loadHTML: async () => blob.text(),
      ...(preview && { preview: { get label() { return context.copy.previewHTML; }, onSelect: preview } }),
      reveal: folder,
    };
  }
  if (!blob.type.startsWith(`${source.kind}/`)) throw new MarkdownPreviewUnavailable(context.copy.unsupportedFile);
  const src = URL.createObjectURL(blob);
  signal.addEventListener('abort', () => URL.revokeObjectURL(src), { once: true });
  return {
    src,
    ...(source.kind !== 'image' ? { openURL: src } : {}),
    ...(preview && source.kind === 'image' && { preview: { get label() { return context.copy.previewImage; }, onSelect: preview } }),
    reveal: folder,
  };
}
