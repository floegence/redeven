import { validateImageAnnotation, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import type { PluginSurfaceContextMenuEvent } from '@floegence/redevplugin-ui';

export type PluginCommentRegion = Readonly<{
  annotation: ImageAnnotation;
  /** Historical visual hints only. Never execute this selector or treat it as authority. */
  target?: PluginSurfaceContextMenuEvent['target'];
}>;
export type PluginVisualComment = Readonly<{
  id: string;
  text: string;
  regions: readonly PluginCommentRegion[];
}>;
export type PluginCommentSnapshot = Readonly<{
  schema: 3;
  comments: readonly PluginVisualComment[];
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
  }>;
}>;
export const PLUGIN_COMMENT_LIMIT = 20;
export const emptyPluginComment = (): PluginCommentSnapshot => ({ schema: 3, comments: [{ id: crypto.randomUUID(), text: '', regions: [] }] });

/** One ordering for screen pins, exported PNG markers and model references. */
export function pluginCommentRegions(draft: PluginCommentSnapshot) {
  return draft.comments.flatMap((comment, commentIndex) => comment.regions.map((region, regionIndex) => ({ ...region, commentIndex, regionIndex })));
}

export function normalizePluginComment(value: unknown): PluginCommentSnapshot | undefined {
  if (value === undefined || value === null) return;
  if (typeof value === 'string') return { schema: 3, comments: [{ id: 'retained-1', text: value.slice(0, 4000), regions: [] }] };
  if (typeof value !== 'object') throw new Error('Invalid comment draft');
  // Released schema 1 has exactly one text/selection. Retain its immutable bytes
  // and convert the selection once into the ordered comment collection.
  const legacy = value as { schema: number; text?: string; capture?: PluginCommentSnapshot['capture'] & { annotation?: ImageAnnotation } };
  if (legacy.schema === 1) {
    if (typeof legacy.text !== 'string') throw new Error('Invalid comment draft');
    const { annotation, ...capture } = legacy.capture ?? {};
    return normalizePluginComment({ schema: 2, comments: [{ id: 'retained-1', text: legacy.text.slice(0, 4000), ...(annotation ? { annotation } : {}) }],
      ...(legacy.capture ? { capture } : {}) });
  }
  if (legacy.schema === 2) {
    const prior = value as { comments?: Array<{ id: string; text: string; annotation?: ImageAnnotation; target?: PluginCommentRegion['target'] }>; capture?: PluginCommentSnapshot['capture'] };
    if (!Array.isArray(prior.comments) || prior.comments.some(comment => !comment || (comment.target && !comment.annotation))) throw new Error('Invalid comment draft');
    return normalizePluginComment({ schema: 3, capture: prior.capture, comments: prior.comments.map(comment => ({
      id: comment.id, text: comment.text, regions: comment.annotation ? [{ annotation: comment.annotation, ...(comment.target ? { target: comment.target } : {}) }] : [],
    })) });
  }
  const draft = value as PluginCommentSnapshot;
  if (draft.schema !== 3 || !Array.isArray(draft.comments) || !draft.comments.length || draft.comments.length > PLUGIN_COMMENT_LIMIT) throw new Error('Invalid comment draft');
  const capture = draft.capture;
  if (capture && (!(capture.original instanceof File) || capture.original.type !== 'image/png' || capture.original.size > 32 * 1024 * 1024
    || capture.original.size === 0 || !/^[a-f0-9]{64}$/.test(capture.sha256)
    || typeof capture.artifactID !== 'string' || !capture.artifactID || !Number.isSafeInteger(capture.generation) || capture.generation < 0
    || typeof capture.version !== 'string' || typeof capture.capturedAt !== 'string' || !Number.isFinite(Date.parse(capture.capturedAt))
    || !['capture', 'upload'].includes(capture.source)
    || capture.width * capture.height > 32_000_000 || !validateImageAnnotation(capture, { kind: 'point', x: 0, y: 0 }))) throw new Error('Invalid comment screenshot');
  const ids = new Set<string>();
  let regionCount = 0;
  const comments = draft.comments.map(comment => {
    if (!comment || typeof comment.id !== 'string' || !comment.id || comment.id.length > 100 || ids.has(comment.id)
      || typeof comment.text !== 'string' || comment.text.length > 4000 || !Array.isArray(comment.regions)
      || (draft.comments.length > 1 && !comment.regions.length)) throw new Error('Invalid screenshot comment');
    ids.add(comment.id);
    const regions = comment.regions.map((region: PluginCommentRegion) => {
      if (!region || !capture || !validateImageAnnotation(capture, region.annotation)) throw new Error('Invalid screenshot region');
      regionCount++;
      const target = region.target;
      if (target && (Object.keys(target).some(key => !['tag', 'role', 'text', 'selector', 'bounds'].includes(key)) || !/^[a-z][a-z0-9-]{0,63}$/.test(target.tag)
        || typeof target.role !== 'string' || target.role.length > 64 || typeof target.text !== 'string' || target.text.length > 240
        || typeof target.selector !== 'string' || target.selector.length > 1024 || !target.bounds
        || Object.keys(target.bounds).some(key => !['x', 'y', 'width', 'height'].includes(key))
        || ![target.bounds.x, target.bounds.y, target.bounds.width, target.bounds.height].every(n => Number.isFinite(n) && n >= 0 && n <= 1)
        || target.bounds.x + target.bounds.width > 1.00000001 || target.bounds.y + target.bounds.height > 1.00000001)) throw new Error('Invalid screenshot target');
      return { annotation: region.annotation, ...(target ? { target } : {}) };
    });
    return { id: comment.id, text: comment.text, regions };
  });
  if (regionCount > PLUGIN_COMMENT_LIMIT) throw new Error('Too many screenshot regions');
  return { schema: 3, comments, ...(capture ? { capture } : {}) };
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
