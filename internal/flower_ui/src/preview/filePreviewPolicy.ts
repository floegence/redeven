/** Byte budgets are independent of upload limits and model context. */
export const INLINE_HTML_BYTES = 2 << 20;
export const DOCUMENT_BYTES = 20 << 20;
export const TEXT_PAGE_BYTES = 2 << 20;
export const SVG_BYTES = 512 << 10;
export const isHTMLFile = (name: string, mime = '') => /\.(?:html?|xhtml)$/i.test(name) || /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(mime);

export function previewSize(bytes: number) {
  // Don't round a rejected file down to the advertised limit.
  if (bytes > DOCUMENT_BYTES && bytes < DOCUMENT_BYTES + 0.05 * 1048576) return '> 20 MiB';
  return bytes < 1024 ? bytes + ' B' : bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB';
}

export type PreviewProgress = { loaded: number; total: number };
export type PreviewRead = { complete?: boolean; offset?: number; inline?: boolean; progress?: (value: PreviewProgress) => void };
export type TextPage = { offset: number; size: number };
export type PreviewBlob = Blob & { readonly textPage?: TextPage };
export type PreviewLoader = (signal: AbortSignal, read?: PreviewRead) => Promise<PreviewBlob>;

export class PreviewTooLarge extends Error {
  constructor(readonly size: number) { super('File exceeds the preview size limit.'); }
}

export function checkDocumentSize(size: number, inline = false) {
  if (size > DOCUMENT_BYTES) throw new PreviewTooLarge(size);
  if (inline && size > INLINE_HTML_BYTES) {
    throw Object.assign(new Error('Open this HTML file to preview it.'), { status: 413, code: 'html_preview_deferred', data: { size } });
  }
}

// Fetch up to three lookahead bytes. Complete each split rune on the page
// that owns its leading byte, never at the beginning of the next page.
export function textPageBytes(bytes: Uint8Array<ArrayBuffer>, offset: number) {
  let start = 0, end = Math.min(bytes.length, TEXT_PAGE_BYTES);
  const continuation = (n: number) => (bytes[n] & 0xc0) === 0x80;
  if (offset) while (start < 3 && start < end && continuation(start)) start++;
  while (end < bytes.length && end < TEXT_PAGE_BYTES + 3 && continuation(end)) end++;
  return bytes.subarray(start, end);
}

export function pagedTextBlob(part: Blob, offset: number, size: number): PreviewBlob {
  if (!Number.isSafeInteger(size) || !Number.isSafeInteger(offset) || offset % TEXT_PAGE_BYTES !== 0 || offset < 0 || offset >= size || part.size > TEXT_PAGE_BYTES + 3) throw new Error('Invalid text page.');
  return Object.assign(part, { textPage: { offset, size } });
}
