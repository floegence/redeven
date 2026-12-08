/** File identity only. Authentication and file access remain owned by the session. */
import { FILE_PREVIEW_WINDOW } from './filePreviewWindowRoute';
import { isFilePreviewLocation, type FilePreviewLocation } from './filePreviewLocation';
export { FILE_PREVIEW_WINDOW } from './filePreviewWindowRoute';
export const OPEN_FILE_PREVIEW_WINDOW_CHANNEL = 'redeven-desktop:shell-open-file-preview-window';
export type FilePreviewWindowRequest = Readonly<{ path: string; location?: FilePreviewLocation }>;
export type FilePreviewWindowResponse = Readonly<{ ok: boolean }>;

export function parseFilePreviewWindowRequest(value: unknown): FilePreviewWindowRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => key !== 'path' && key !== 'location') || typeof input.path !== 'string') return null;
  if (input.location !== undefined && !isFilePreviewLocation(input.location)) return null;
  const path = input.path;
  if (!path.startsWith('/') || path === '/' || path.length > 4096 || [...path].some(char => char === '\\' || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    || path.split('/').slice(1).some(part => !part || part === '.' || part === '..')) return null;
  return input.location ? { path, location: input.location } : { path };
}

export function filePreviewWindowURL(entryURL: string, request: FilePreviewWindowRequest): string {
  if (!parseFilePreviewWindowRequest(request)) throw new Error('Invalid file preview path');
  const url = new URL(entryURL);
  url.search = '';
  url.hash = '';
  url.searchParams.set('window', FILE_PREVIEW_WINDOW);
  url.searchParams.set('path', request.path);
  if (request.location) url.hash = new URLSearchParams({ at: JSON.stringify(request.location), visit: crypto.randomUUID() }).toString();
  return url.toString();
}

export function readFilePreviewWindowRequest(search: string, hash = ''): FilePreviewWindowRequest | null {
  const params = new URLSearchParams(search);
  if (params.getAll('window').length !== 1 || params.get('window') !== FILE_PREVIEW_WINDOW || params.getAll('path').length !== 1) return null;
  const location = new URLSearchParams(hash.replace(/^#/, '')).getAll('at');
  if (location.length > 1) return null;
  try { return parseFilePreviewWindowRequest({ path: params.get('path'), location: location.length ? JSON.parse(location[0]) : undefined }); }
  catch { return null; }
}
