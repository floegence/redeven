import { validateImageAnnotation, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';

export type PluginCommentSnapshot = Readonly<{
  schema: 1;
  text: string;
  capture?: Readonly<{
    original: File;
    width: number;
    height: number;
    sha256: string;
    artifactID: string;
    generation: number;
    version: string;
    capturedAt: string;
    source: 'capture' | 'upload';
    annotation?: ImageAnnotation;
  }>;
}>;

export function normalizePluginComment(value: unknown): PluginCommentSnapshot | undefined {
  // Released text-only drafts have no visual authority; preserve their text.
  if (typeof value === 'string') return { schema: 1, text: value.slice(0, 4000) };
  if (!value || typeof value !== 'object') return;
  const draft = value as PluginCommentSnapshot;
  if (draft.schema !== 1 || typeof draft.text !== 'string') throw new Error('Invalid comment draft');
  const capture = draft.capture;
  if (capture && (!(capture.original instanceof File) || capture.original.type !== 'image/png' || capture.original.size > 32 * 1024 * 1024
    || capture.original.size === 0 || !/^[a-f0-9]{64}$/.test(capture.sha256)
    || typeof capture.artifactID !== 'string' || !capture.artifactID || !Number.isSafeInteger(capture.generation) || capture.generation < 0
    || typeof capture.version !== 'string' || typeof capture.capturedAt !== 'string' || !Number.isFinite(Date.parse(capture.capturedAt))
    || !['capture', 'upload'].includes(capture.source)
    || capture.width * capture.height > 32_000_000 || !validateImageAnnotation(capture, capture.annotation ?? { kind: 'point', x: 0, y: 0 }))) throw new Error('Invalid comment screenshot');
  return { schema: 1, text: draft.text.slice(0, 4000), ...(capture ? { capture } : {}) };
}

export async function screenshotSHA256(file: Blob): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(value => value.toString(16).padStart(2, '0')).join('');
}

/** Verify retained bytes before making restored coordinates editable or usable. */
export async function verifyPluginComment(snapshot: PluginCommentSnapshot | undefined): Promise<PluginCommentSnapshot | undefined> {
  const capture = snapshot?.capture;
  if (!capture) return snapshot;
  if (await screenshotSHA256(capture.original) !== capture.sha256) throw new Error('Comment screenshot contents changed');
  const bitmap = await createImageBitmap(capture.original);
  try {
    if (bitmap.width !== capture.width || bitmap.height !== capture.height) throw new Error('Comment screenshot dimensions changed');
  } finally { bitmap.close(); }
  return snapshot;
}
