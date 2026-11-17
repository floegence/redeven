import type { FlowerChatContextChip, FlowerChatContextDisplay, FlowerChatContextTone } from '../contracts/flowerChatContextTypes';
import type { FlowerMessageReference } from '../contracts/flowerSurfaceContracts';
import {
  parseAskFlowerContextActionEnvelope,
  parseThreadReferenceSnapshot,
  type ContextActionContextItem,
} from '../contextActionWire';
import { basenameFromPath, compact, formatBytes, processLabel, processSnapshotText } from './contextItemUtils';

const REFERENCE_DETAIL_CODE_POINTS = 96;

function referenceTone(kind: FlowerMessageReference['kind']): FlowerChatContextTone {
  switch (kind) {
    case 'thread': return 'thread';
    case 'text': return 'selection';
    case 'file': return 'file';
    case 'directory': return 'directory';
    case 'terminal': return 'terminal';
    case 'process': return 'process';
  }
}

function referenceTextPreview(text: string): string {
  const compacted = compact(text);
  const codePoints = Array.from(compacted);
  return codePoints.length <= REFERENCE_DETAIL_CODE_POINTS
    ? compacted
    : `${codePoints.slice(0, REFERENCE_DETAIL_CODE_POINTS).join('')}...`;
}

// Recognize the host's frozen Activity-page facts for presentation only. The
// text remains opaque preview content and never grants navigation authority.
function textReferenceTone(text: string): FlowerChatContextTone {
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object'
      && typeof value.environment?.id === 'string' && typeof value.environment?.name === 'string'
      && typeof value.page?.id === 'string' && typeof value.page?.name === 'string'
      && typeof value.captured_at === 'string' && Number.isFinite(Date.parse(value.captured_at))) return 'page_context';
  } catch { /* Ordinary selected text is not a page snapshot. */ }
  return 'selection';
}

function buildCanonicalReferenceChip(
  reference: FlowerMessageReference,
  index: number,
): FlowerChatContextChip {
  if (reference.kind === 'thread') {
    let snapshot = null;
    try { snapshot = parseThreadReferenceSnapshot(JSON.parse(reference.text)); } catch { /* Invalid snapshots have no navigation action. */ }
    return {
      id: reference.reference_id, kind: reference.kind, tone: 'thread', label: reference.label, detail: '',
      action: snapshot && snapshot.thread_id === reference.referenced_thread_id ? { type: 'open_thread_preview', title: reference.label,
        subtitle: '', body: reference.text, thread: snapshot, context_index: index } : null,
    };
  }
  const visibleText = 'text' in reference ? reference.text : undefined;
  const preview = visibleText
    ? visualCommentPreview(visibleText) ?? referenceTextPreview(visibleText)
    : '';
  return {
    id: reference.reference_id,
    kind: reference.kind,
    tone: reference.kind === 'text' ? textReferenceTone(reference.text ?? '') : referenceTone(reference.kind),
    label: reference.label,
    detail: preview,
    truncated: reference.truncated,
    action: reference.kind === 'file' || reference.kind === 'directory'
      ? {
          type: 'open_canonical_reference',
          reference_id: reference.reference_id,
        }
      : visibleText
        ? {
          type: 'open_text_preview',
          title: reference.label,
          subtitle: '',
          body: visibleText,
          context_index: index,
          truncated: reference.truncated,
        }
        : null,
  };
}

function visualCommentPreview(text: string): string | undefined {
  try {
    const visual = JSON.parse(text)?.visual_comment;
    if (typeof visual?.version !== 'string') return;
    if (visual.schema === 2 || visual.schema === 3) {
      if (!Array.isArray(visual.comments) || !visual.comments.length || visual.comments.length > 20) return;
      if (visual.schema === 3 && !visual.comments.every((comment: { regions?: unknown[] }) => Array.isArray(comment?.regions) && comment.regions.length)) return;
      const regions = visual.schema === 3 ? visual.comments.flatMap((comment: { regions: unknown[] }) => comment.regions) : visual.comments;
      if (!regions.length || regions.length > 20 || !regions.every((comment: { marker?: number; annotation?: { kind?: string; x?: number; y?: number } }, index: number) =>
          comment?.marker === index + 1 && comment.annotation && ['point', 'rectangle'].includes(comment.annotation.kind ?? '')
          && [comment.annotation.x, comment.annotation.y].every(Number.isFinite))) return;
      const markers = regions.slice(0, 3).map((comment: { marker: number; annotation: { x: number; y: number } }) =>
        `${comment.marker} · ${Math.round(comment.annotation.x)}, ${Math.round(comment.annotation.y)}`).join(' / ');
      return `${visual.version} · ${markers}${regions.length > 3 ? ' …' : ''}`;
    }
    if (visual.schema !== 1 || !visual.annotation || !['point', 'rectangle'].includes(visual.annotation.kind)
      || ![visual.annotation.x, visual.annotation.y].every(Number.isFinite)) return;
    const point = `${Math.round(visual.annotation.x)}, ${Math.round(visual.annotation.y)}`;
    return `${visual.version} · ① ${point}`;
  } catch { return; }
}

/** Presentation hint only. Never creates image authority or rewrites messages. */
export function visualCommentOriginalName(references: readonly FlowerMessageReference[] | undefined): string | undefined {
  for (const reference of references ?? []) {
    if (reference.kind !== 'text' || !reference.text) continue;
    try {
      const value = JSON.parse(reference.text)?.visual_comment;
      if ([1, 2, 3].includes(value?.schema) && value.annotated_name === 'comment.png' && value.original_name === 'comment-original.png'
        && /^[a-f0-9]{64}$/.test(value.original_sha256) && /^[a-f0-9]{64}$/.test(value.annotated_sha256)) return value.original_name;
    } catch { /* Ordinary text is not a visual comment. */ }
  }
}

export function parseChatMessageReferences(
  references: readonly FlowerMessageReference[] | undefined,
): FlowerChatContextDisplay | null {
  if (!references || references.length === 0) return null;
  return {
    authority: 'canonical_references',
    chips: references.map((reference, index) => buildCanonicalReferenceChip(reference, index)),
  };
}

// -- per-kind chip builders --

function buildFilePathChip(item: Extract<ContextActionContextItem, { kind: 'file_path' }>, index: number): FlowerChatContextChip {
  const label = basenameFromPath(item.path, 'file');
  const tone: FlowerChatContextTone = item.is_directory ? 'directory' : 'file';
  return {
    id: `ctx-${index}-${item.is_directory ? 'dir' : 'file'}`,
    kind: 'file_path',
    tone,
    label,
    detail: item.path,
    action: item.is_directory
      ? { type: 'open_linked_directory_browser', path: item.path, context_index: index }
      : { type: 'open_linked_file_preview', path: item.path, context_index: index },
  };
}

function buildTerminalSelectionChip(item: Extract<ContextActionContextItem, { kind: 'terminal_selection' }>, index: number): FlowerChatContextChip {
  const selection = compact(item.selection);
  const workingDir = compact(item.working_dir) || 'Terminal';
  const metadataOnly = !selection && item.selection_chars > 0;
  return {
    id: `ctx-${index}-terminal`,
    kind: 'terminal_selection',
    tone: 'terminal',
    label: selection ? 'Selected output' : 'Terminal context',
    detail: metadataOnly
      ? `${workingDir} · ${item.selection_chars.toLocaleString()} characters · content not included`
      : `${workingDir}${selection ? '' : ' · no selection'}`,
    action: selection
      ? {
          type: 'open_text_preview',
          title: 'Terminal output',
          subtitle: compact(item.working_dir) || 'Terminal',
          body: item.selection,
          context_index: index,
          source_path: item.working_dir,
        }
      : null,
  };
}

function buildProcessSnapshotChip(item: Extract<ContextActionContextItem, { kind: 'process_snapshot' }>, index: number): FlowerChatContextChip {
  const subtitle = `${compact(item.username) || 'system'} · ${Number(item.cpu_percent ?? 0).toFixed(1)}% CPU · ${formatBytes(Number(item.memory_bytes ?? 0))}`;
  return {
    id: `ctx-${index}-process`,
    kind: 'process_snapshot',
    tone: 'process',
    label: processLabel(item),
    detail: subtitle,
    action: {
      type: 'open_process_preview',
      title: 'Process snapshot',
      subtitle,
      body: processSnapshotText(item),
      pid: Math.trunc(Number(item.pid ?? 0)),
      context_index: index,
    },
  };
}

function buildTextSnapshotChip(item: Extract<ContextActionContextItem, { kind: 'text_snapshot' }>, index: number): FlowerChatContextChip {
  const label = compact(item.title) || 'Snapshot';
  const detail = visualCommentPreview(item.content) ?? compact(item.detail);
  return {
    id: `ctx-${index}-snapshot`,
    kind: 'text_snapshot',
    tone: textReferenceTone(item.content) === 'page_context' ? 'page_context' : 'snapshot',
    label,
    detail,
    action: {
      type: 'open_text_preview',
      title: label,
      subtitle: detail,
      body: item.content,
      context_index: index,
    },
  };
}

function buildChip(item: ContextActionContextItem, index: number): FlowerChatContextChip {
  switch (item.kind) {
    case 'reference_snapshot': return buildCanonicalReferenceChip({ reference_id: `ctx-${index}-snapshot`, ...item.reference_snapshot }, index);
    case 'thread_reference': return {
      id: `ctx-${index}-thread`, kind: item.kind, tone: 'thread', label: item.thread.title || item.thread.thread_id, detail: '',
      action: { type: 'open_thread_preview', title: item.thread.title || item.thread.thread_id, subtitle: '',
        body: JSON.stringify(item.thread), thread: item.thread, context_index: index },
    };
    case 'tessiven_selection': return buildTextSnapshotChip({ kind: 'text_snapshot', title: 'Tessiven', detail: `${item.canvas_id} · v${item.version_id}`, content: JSON.stringify(item) }, index);
    case 'file_path': return buildFilePathChip(item, index);
    case 'terminal_selection': return buildTerminalSelectionChip(item, index);
    case 'process_snapshot': return buildProcessSnapshotChip(item, index);
    case 'text_snapshot': return buildTextSnapshotChip(item, index);
  }
}

// -- main parse function --

export function parseChatContextAction(rawAction: unknown): FlowerChatContextDisplay | null {
  try {
    const action = parseAskFlowerContextActionEnvelope(rawAction);
    if (!action) return null;
    const chips = action.context.map((item, index) => buildChip(item, index));

    if (chips.length === 0) return null;

    return {
      authority: 'queued_context_action',
      surface: action.source.surface,
      target: action.target.target_id,
      chips,
    };
  } catch {
    return null;
  }
}
