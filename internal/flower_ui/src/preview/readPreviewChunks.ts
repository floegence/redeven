import { readFlowerFileChunks, type FlowerFileChunk } from '../../../flower_host_ui/src/flowerFileChunks';
import { isRichFilePreview } from './previewKinds';
import { checkDocumentSize, isHTMLFile, pagedTextBlob, TEXT_PAGE_BYTES, textPageBytes, type PreviewBlob, type PreviewRead } from './filePreviewPolicy';

/** Keep the same owner, version checks and cancellation as the download reader.
 * Bounded text pages always stay source-only. Never page HTML or a structured document. */
export async function readPreviewChunks(
  read: (offset: number) => Promise<FlowerFileChunk>, signal: AbortSignal,
  options: PreviewRead, name: string, mime?: string,
): Promise<PreviewBlob> {
  const offset = options.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset % TEXT_PAGE_BYTES !== 0) throw new Error('Invalid text offset.');
  let type: string | undefined, loaded = 0, page: Uint8Array<ArrayBuffer> | undefined;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const stream = readFlowerFileChunks(async position => {
    const chunk = await read(position);
    const current = mime ?? chunk.media_type ?? 'application/octet-stream';
    if (type && type !== current) throw new Error('File media type changed during preview.');
    type = current;
    return chunk;
  }, signal, offset);
  for await (const {bytes, size} of stream) {
    const text = !options.complete && !options.inline && !isHTMLFile(name, type) && !isRichFilePreview(name)
      && type?.split(';')[0].toLowerCase() === 'text/plain';
    if (offset && !text) throw new Error('Only plain text can be paged.');
    if (text && (offset || size > TEXT_PAGE_BYTES)) {
      page ??= new Uint8Array(Math.min(size - offset, TEXT_PAGE_BYTES + 3));
      const count = Math.min(page.length - loaded, bytes.length);
      page.set(bytes.subarray(0, count), loaded);
      loaded += count;
      options.progress?.({loaded, total: page.length});
      if (loaded === page.length) {
        signal.throwIfAborted();
        return pagedTextBlob(new Blob([textPageBytes(page, offset)], {type}), offset, size);
      }
    } else {
      checkDocumentSize(size, options.inline);
      parts.push(bytes);
      loaded += bytes.length;
      options.progress?.({loaded, total: size});
    }
  }
  signal.throwIfAborted();
  return new Blob(parts, {type});
}
