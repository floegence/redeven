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
  document: () => ReturnType<typeof createFlowerReadingDocument> | undefined;
}): FlowerScrollTailController {
  return createFlowerScrollTailController({
    ...options,
    smoothContentGrowth: true,
    canFollowLatest: () => !options.document()?.hasMore(readingRoot, 'after') && (options.canFollowLatest?.() ?? true),
    canReadBefore: () => options.document()?.hasMore(readingRoot, 'before') ?? options.canReadBefore?.() ?? false,
    requestAnimationFrame: requestTranscriptAnimationFrame,
    cancelAnimationFrame: cancelTranscriptAnimationFrame,
  });
}
