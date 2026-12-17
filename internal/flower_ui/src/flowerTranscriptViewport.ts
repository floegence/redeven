import { createFlowerScrollTailController, type FlowerScrollTailController, type FlowerScrollTailControllerOptions } from './flowerScrollTail';
import { readingRoot, type createFlowerReadingDocument } from './flowerReadingDocument';

export const requestTranscriptAnimationFrame = (callback: FrameRequestCallback): number => {
  if (typeof window.requestAnimationFrame === 'function') {
    return window.requestAnimationFrame(callback);
  }
  return window.setTimeout(() => callback(typeof performance !== 'undefined' ? performance.now() : Date.now()), 16);
};

export const cancelTranscriptAnimationFrame = (handle: number) => {
  if (typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(handle);
    return;
  }
  window.clearTimeout(handle);
};

export function createFlowerTranscriptScroll(options: Omit<FlowerScrollTailControllerOptions,
  'requestAnimationFrame' | 'cancelAnimationFrame' | 'smoothContentGrowth'> & {
  columnHost?: (viewport: HTMLDivElement) => HTMLElement | null | undefined;
  document: () => ReturnType<typeof createFlowerReadingDocument> | undefined;
}): FlowerScrollTailController {
  // Publish gutter changes in the existing layout frame. Portaled chats and
  // side conversations each own their scrollport, even when hidden and restored.
  let host: HTMLElement | null | undefined;
  let gutter: number | undefined;
  let pending = false;
  return createFlowerScrollTailController({
    ...options,
    onViewportResize: options.columnHost ? viewport => {
      if (!viewport.getClientRects().length) return;
      options.onViewportResize?.(viewport);
      const target = options.columnHost?.(viewport);
      const width = viewport.offsetWidth - viewport.clientWidth;
      if (host === target && width === gutter) return;
      host = target;
      gutter = width;
      pending = true;
    } : options.onViewportResize,
    onLayout: options.columnHost ? () => {
      if (pending && host) {
        host.style.setProperty('--flower-transcript-gutter', gutter + 'px');
        pending = false;
      }
      options.onLayout?.();
    } : options.onLayout,
    smoothContentGrowth: true,
    canFollowLatest: () => !options.document()?.hasMore(readingRoot, 'after') && (options.canFollowLatest?.() ?? true),
    canReadBefore: () => options.document()?.hasMore(readingRoot, 'before') ?? options.canReadBefore?.() ?? false,
    requestAnimationFrame: requestTranscriptAnimationFrame,
    cancelAnimationFrame: cancelTranscriptAnimationFrame,
  });
}
