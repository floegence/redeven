import { vi } from 'vitest';
import { readingRoot, type ReadingKey, type ReadingNode, type ReadingPage } from '../../../../flower_ui/src/flowerReadingDocument';
import type { FlowerHistoryBodyRequest, FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView, FlowerSurfaceAdapter, FlowerThreadSnapshot } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';

export function liveStream(initial: FlowerRuntimeCurrentView) {
  let latest = initial;
  const values: FlowerLiveStreamEnvelope[] = [];
  let wake: (() => void) | undefined;
  return {
    current: () => latest,
    envelope(value: FlowerLiveStreamEnvelope) { values.push(value); wake?.(); },
    push(value: FlowerRuntimeCurrentView) { latest = value; values.push({ schema_version: 3, kind: 'thread.batch', thread_id: value.thread_id, current: value }); wake?.(); },
    async *connect({ signal }: { signal: AbortSignal }) {
      const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
      try { while (!signal.aborted) { const value = values.shift(); if (value) yield value; else await new Promise<void>((resolve) => { wake = resolve; }); } }
      finally { signal.removeEventListener('abort', abort); }
    },
  };
}

export function publishedItem(row: FlowerRuntimeCurrentItem, final = false): ReadingNode {
  const { id, run_id, turn_id, created_at, kind, canonical_ordinal, text, body } = row;
  if (!canonical_ordinal) throw new Error('Published fixture item requires a canonical ordinal');
  const node = { key: { kind: 'item' as const, id }, turn_id, run_id, created_at: created_at ?? '2026-10-01T00:00:00Z', revision: 1 };
  if (row.activity) {
    const { tool_name: name, status } = row.activity;
    if (typeof name !== 'string' || typeof status !== 'string') throw new Error('Published fixture tool requires a name and status');
    return { ...node, tool: { name, status } };
  }
  return { ...node, item: { kind, canonical_ordinal, final, ...(body ? { body: { ...body, preview_bytes: 0 } } : { text }) } };
}

export function fixtureChunk(threadID: string, request: FlowerHistoryBodyRequest, text: string, maximum = 16384) {
  const bytes = new TextEncoder().encode(text);
  let start = request.before ? Math.max(0, request.offset_bytes - maximum) : request.offset_bytes;
  let end = request.before ? request.offset_bytes : Math.min(bytes.length, start + maximum);
  // A committed read may end early to keep each chunk valid UTF-8.
  if (request.before) {
    while (start < end && (bytes[start] & 0xc0) === 0x80) start++;
  } else {
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
  }
  return { ...request, thread_id: threadID, bytes: bytes.length, offset_bytes: start, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(start, end)) };
}

export function publishedTranscript(seed: FlowerThreadSnapshot, roots: readonly ReadingNode[], openingStart: number,
  options: { leaf?: string; current?: Partial<FlowerRuntimeCurrentView>; turnContent?: NonNullable<FlowerRuntimeCurrentView['window']>['turn_content']; turns?: ReadingPage['turns']; children?: ReadonlyMap<string, readonly ReadingNode[]>; beforeRead?: () => Promise<void> } = {}) {
  const threadID = seed.thread_id;
  const page = (parent: ReadingKey, nodes: readonly ReadingNode[], next?: ReadingKey): ReadingPage => ({
    parent, nodes, thread_id: threadID, generation: 1, leaf_id: options.leaf ?? 'published',
    turns: Object.fromEntries(Object.entries(options.turns ?? {}).filter(([id]) => nodes.some(row => row.turn_id === id))),
    next: next && { thread_id: threadID, generation: 1, parent, anchor: next, scope: 'fixture' },
  });
  const loadHistory = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistory']>>(async (_id, request) => {
    if (!request.reading_tail) throw new Error('Expected the reading baseline');
    const current: FlowerRuntimeCurrentView = { view_version: 1, activity: 'idle', items: [], thread_id: threadID, ...options.current,
      window: { has_before: false, has_after: false, leaf_id: options.leaf ?? 'published', reading_generation: 1,
        turn_content: options.turnContent,
        reading_page: page(readingRoot, roots.slice(openingStart), openingStart ? roots[openingStart].key : undefined) } };
    return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
  });
  const read = vi.fn<NonNullable<FlowerSurfaceAdapter['reading']>['page']>(async (_id, request) => {
    await options.beforeRead?.();
    const rows = request.parent.kind ? options.children?.get(request.parent.id) : roots;
    if (!rows) throw new Error('Unexpected reading parent');
    const anchor = request.start_at ?? request.cursor?.anchor;
    const index = anchor ? rows.findIndex(row => row.key.kind === anchor.kind && row.key.id === anchor.id) : -1;
    if (anchor && index < 0) throw new Error('Unknown reading anchor');
    const before = request.direction === 'before';
    const edge = anchor ? index + Number(before === Boolean(request.start_at)) : before ? rows.length : 0;
    const nodes = before ? rows.slice(Math.max(0, edge - request.limit), edge) : rows.slice(edge, edge + request.limit);
    const more = before ? edge > nodes.length : edge + nodes.length < rows.length;
    return page(request.parent, nodes, more ? (before ? nodes[0] : nodes.at(-1)!).key : undefined);
  });
  return { loadHistory, reading: { page: read, async locate(): Promise<never> { throw new Error('Unexpected locate'); }, async details(): Promise<never> { throw new Error('Unexpected details'); } } };
}
