import { pagedTextBlob, type PreviewBlob, type PreviewRead, type TextPage } from '../src/preview/filePreviewPolicy';

/** Only the scoped file reader can authorize a page. Never turn generic
 * errors, media or attachments into filesystem reads. */
export function messageFilePath(path: string, read?: PreviewRead): string {
  const params = new URLSearchParams({ path, preview: '1' });
  if (read?.inline) params.set('inline', '1');
  else if (read?.offset !== undefined) params.set('text_offset', String(read.offset));
  return '/_redeven_proxy/api/fs/file?' + params;
}

export type MessageTextPage = TextPage & { text: string };
export async function loadScopedPreview(
  path: string, read: PreviewRead, signal: AbortSignal,
  load: (url: string) => Promise<Blob>, page: (url: string) => Promise<MessageTextPage>,
): Promise<PreviewBlob> {
  if (read.offset === undefined) {
    try { return await load(messageFilePath(path, read)); }
    catch (error) {
      if (read.inline || !(error && typeof error === 'object' && 'status' in error && error.status === 413 && 'code' in error && error.code === 'text_preview_paged')) throw error;
    }
  }
  signal.throwIfAborted();
  const offset = read.offset ?? 0;
  const data = await page(messageFilePath(path, { offset }));
  signal.throwIfAborted();
  if (data.offset !== offset || typeof data.text !== 'string') throw new Error('Invalid text page.');
  return pagedTextBlob(new Blob([data.text], { type: 'text/plain' }), offset, data.size);
}
