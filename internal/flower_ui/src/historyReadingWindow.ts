import type { FlowerHistoryRequest, FlowerHistoryWindow, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView } from './contracts/flowerSurfaceContracts';

export const HISTORY_READING_ITEMS = 150;
// Leave space for window metadata and source growth below the canonical 512 KiB cap.
export const HISTORY_READING_BYTES = 448 * 1024;
export const HISTORY_PAGE_ITEMS = 40;
export const HISTORY_EDGE_MARGIN_PX = 960;
export function historyWindowSelection(input: FlowerHistoryRequest): FlowerHistoryRequest {
  const { observer_id: _observer, reading_revision: _revision, ...window } = input;
  return Object.keys(window).length ? window : { reading_tail: true };
}

export function snapshotHistorySelection(input: FlowerHistoryRequest): FlowerHistoryRequest {
  const selection = historyWindowSelection(input);
  return selection.reading_tail ? { ...selection, committed_only: true } : selection;
}

export function createHistoryReadAhead() {
  let lastMove = -Infinity, speed = 0, duration = 150;
  let lastDirection: 'before' | 'after' | undefined;
  return {
    move(direction: 'before' | 'after', pixels: number | undefined, now: number) {
      const interval = now - lastMove;
      if (direction !== lastDirection || interval > 120) { speed = 0; lastMove = now; }
      else if (pixels !== undefined && interval > 0) {
        speed = Math.abs(pixels) / Math.max(8, interval);
        lastMove = now;
      }
      lastDirection = direction;
    },
    received(ms: number) { duration = Math.min(500, Math.max(16, ms)); },
    margin(viewport: number, now: number) {
      return HISTORY_EDGE_MARGIN_PX + (now - lastMove <= 120 ? Math.min(viewport, speed * duration) : 0);
    },
  };
}
const itemSizes = new WeakMap<FlowerRuntimeCurrentItem, number>();
const encoder = new TextEncoder();
export function historyReadingItemBytes(item: FlowerRuntimeCurrentItem): number {
  let bytes = itemSizes.get(item);
  if (bytes === undefined) {
    // Go's JSON encoder escapes HTML and JavaScript line separators. Count
    // those bytes too; this value never includes separately hydrated bodies.
    const json = JSON.stringify(item).replace(/[<>&\u2028\u2029]/g, value => '\\u' + value.charCodeAt(0).toString(16).padStart(4, '0'));
    if (item.window_bytes !== undefined && (!Number.isSafeInteger(item.window_bytes) || item.window_bytes < 1))
      throw new Error('Invalid canonical history item byte cost.');
    bytes = Math.max(encoder.encode(json).length, item.window_bytes ?? 0) + 1;
    itemSizes.set(item, bytes);
  }
  return bytes;
}

// Edge reads acquire an adjacent page without changing the installed interest.
// The accepted selection then contains the retained interval and that page.
export function historyReadingRequest(window: FlowerHistoryWindow | undefined, geometry: Readonly<{ top: number; height: number; viewport: number }>,
  following: boolean, direction: 'before' | 'after' | undefined, accepted?: FlowerHistoryRequest, margin = HISTORY_EDGE_MARGIN_PX): FlowerHistoryRequest | undefined {
  if (!window || geometry.viewport <= 0) return;
  // Reversing at a short latest tail cannot move the viewport. It cancels
  // older demand without reinstalling a tail interest or reclaiming follow.
  if (direction === 'after' && !window.has_after && geometry.height <= geometry.viewport) return;
  if (!window.has_after && (accepted?.anchor_id || accepted?.item_ids?.length) && direction === 'after'
    && geometry.height - geometry.top - geometry.viewport <= 2) return { direction: 'before', limit: HISTORY_READING_ITEMS };
  const before = window.has_before && geometry.top < margin;
  const after = window.has_after && geometry.height - geometry.top - geometry.viewport < margin;
  // The latest baseline is filled before initial reveal. Opening a short tail
  // must not trigger a history traversal merely because both edges intersect.
  if (following && !window.has_after) return;
  if (direction === 'before' ? !before : direction === 'after' ? !after : !before && !after) return;
  const edge = direction ?? (before ? 'before' : 'after');
  const anchorID = edge === 'before' ? window.first_item_id : window.last_item_id;
  if (!anchorID) return;
  return { anchor_id: anchorID, direction: edge, limit: HISTORY_PAGE_ITEMS };
}

// A settled read can yield the same bounded edges (start/end or no progress).
// Only new intent or accepted bounds should schedule another request.
export function historyReadingKey(threadID: string, window: FlowerHistoryWindow, request: FlowerHistoryRequest, protectedIDs: readonly string[] = []) {
  return JSON.stringify([threadID, window.leaf_id, window.first_item_id, window.last_item_id, window.has_before, window.has_after, request.anchor_id, request.anchor_offset, request.direction, request.limit, [...new Set(protectedIDs)].sort()]);
}

export function assertAdjacentHistoryPage(request: FlowerHistoryRequest, anchor: FlowerRuntimeCurrentItem | undefined, page: FlowerRuntimeCurrentView) {
  if (!anchor || request.skip_folded || request.direction !== 'before' && request.direction !== 'after') return;
  const before = request.direction === 'before';
  if (!page.items?.some(item => before ? item.ordinal < anchor.ordinal : item.ordinal > anchor.ordinal)) throw new Error('History page did not advance.');
}


// This is disposable page membership only. The canonical owner rereads these
// identities in one baseline before the visible surface adopts the new range.
export function historyReadingSelection(retained: readonly string[], page: readonly string[], direction: 'before' | 'after',
  pinned: readonly string[], maximum = HISTORY_READING_ITEMS, ordinals?: ReadonlyMap<string, number>, itemBytes?: ReadonlyMap<string, number>): readonly string[] | undefined {
  if (new Set(retained).size !== retained.length || new Set(page).size !== page.length
    || retained.some(id => !id) || page.some(id => !id) || maximum < 1) throw new Error('Invalid history page membership.');
  const old = new Set(retained);
  const added = page.filter(id => !old.has(id));
  if (!added.length) return;
  const combined = direction === 'before' ? [...added, ...retained] : [...retained, ...added];
  if (ordinals) {
    if (combined.some(id => !Number.isSafeInteger(ordinals.get(id)) || ordinals.get(id)! < 1)) throw new Error('Invalid history membership position.');
    combined.sort((a, b) => ordinals.get(a)! - ordinals.get(b)!);
    if (combined.some((id, index) => index > 0 && ordinals.get(id) === ordinals.get(combined[index - 1]))) throw new Error('Ambiguous history membership position.');
  }
  const protectedIDs = new Set(pinned.filter(id => combined.includes(id)));
  const candidates = new Set(protectedIDs);
  const cost = (id: string) => itemBytes?.get(id) ?? 0;
  let bytes = [...protectedIDs].reduce((sum, id) => sum + cost(id), 0);
  if (itemBytes && bytes > HISTORY_READING_BYTES) return;
  const addedSet = new Set(added);
  const first = combined.findIndex(id => addedSet.has(id));
  const last = combined.length - 1 - [...combined].reverse().findIndex(id => addedSet.has(id));
  const ordered = direction === 'before'
    ? [...combined.slice(first), ...combined.slice(0, first).reverse()]
    : [...combined.slice(0, last + 1).reverse(), ...combined.slice(last + 1)];
  for (const id of ordered) {
    if (candidates.size >= maximum) break;
    if (candidates.has(id)) continue;
    if (itemBytes && bytes + cost(id) > HISTORY_READING_BYTES) break;
    candidates.add(id);
    bytes += cost(id);
  }
  // Protected islands stay mounted without retaining the intervening history.
  // A measured gap represents each evicted interval and drives ordinary scroll reads.
  if (!added.some(id => candidates.has(id))) return;
  return combined.filter(id => candidates.has(id));
}

export type HistoryReadingGap = Readonly<{ beforeID: string; afterID: string; first: number; last: number; height: number; folded?: boolean; requestGap?: boolean;
  outline?: NonNullable<FlowerHistoryWindow['folded_ranges']>[number];
  hiddenTools?: number; hiddenErrors?: number;
  sequence?: Readonly<{ turnID: string; runID: string }>;
}>;
type Member = Readonly<{ id: string; ordinal: number; kind?: string; activity?: Readonly<Record<string, unknown>> }>;

export function measureHistoryGapAnchor(viewport: HTMLElement | undefined, gaps: readonly HistoryReadingGap[], items: readonly Member[] | undefined) {
  if (!viewport || !gaps.length || !items?.length) return;
  const bounds = viewport.getBoundingClientRect();
  for (const node of viewport.querySelectorAll<HTMLElement>('[data-flower-history-gap]')) {
    const box = node.getBoundingClientRect();
    if (box.height <= 0 || box.top > bounds.top || box.bottom < bounds.bottom) continue;
    const first = Number(node.dataset.flowerHistoryGapFirst), last = Number(node.dataset.flowerHistoryGapLast);
    const ordinal = first + Math.floor((bounds.top - box.top) / box.height * (last - first));
    const item = items.find(item => item.ordinal === ordinal);
    return item ? { id: item.id, top: box.top + (ordinal - first) / (last - first) * box.height } : undefined;
  }
}

// Measure the space represented by rows before installing new membership.
export function measureHistoryReadingHeights(viewport: HTMLElement | undefined, previous: readonly Member[], next: readonly Member[]): ReadonlyMap<string, number> {
  const heights = new Map<string, number>();
  if (!viewport || next.length < 2) return heights;
  const retained = new Set(next.map(item => item.id));
  const first = next[0].ordinal, last = next[next.length - 1].ordinal;
  const removed = new Set(previous.filter(item => !retained.has(item.id) && item.ordinal > first && item.ordinal < last).map(item => item.id));
  // Live baselines normally preserve the reading document. Reading every
  // retained row here forces offscreen layout as that document grows. Only
  // evicted interior rows contribute new space to a reading gap.
  if (!removed.size) return heights;
  const rows = [...viewport?.querySelectorAll<HTMLElement>('[data-flower-row-message-id]') ?? []];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index], id = row.dataset.flowerRowMessageId!;
    if (!removed.has(id)) continue;
    const box = row.getBoundingClientRect();
    if (!box.height) continue;
    const nextRow = rows[index + 1];
    const gap = row.nextElementSibling?.matches('[data-flower-history-gap]') ? row.nextElementSibling : undefined;
    const end = (gap ?? nextRow)?.getBoundingClientRect().top ?? box.bottom;
    heights.set(id, (heights.get(id) ?? 0) + Math.max(0, end - box.top));
  }
  return heights;
}

// Retain geometry only for gaps between the current finite selection. No map
// grows with all previously visited history. Ordinals are public membership
// positions, not journal depths, so hidden control records cannot create gaps.
export function historyReadingGaps(previous: readonly Member[], next: readonly Member[], gaps: readonly HistoryReadingGap[],
  heights: ReadonlyMap<string, number>, skipped?: FlowerHistoryWindow['skipped_range'], proofs: FlowerHistoryWindow['sequence_gaps'] = [], requestID?: string,
  outlines: FlowerHistoryWindow['folded_ranges'] = []): readonly HistoryReadingGap[] {
  const result: HistoryReadingGap[] = [];
  const positions = new Map(next.map(item => [item.id, item.ordinal]));
  const certified = gaps.filter(gap => (gap.folded || gap.sequence) && positions.get(gap.beforeID) === gap.first - 1
    && positions.get(gap.afterID) === gap.last);
  const ranges = [...new Set([...outlines, ...certified.flatMap(gap => gap.outline ? [gap.outline] : [])])].filter(span => positions.get(span.first_item_id) === span.first_ordinal && positions.get(span.last_item_id) === span.last_ordinal);
  const sequences = proofs.filter(proof => proof.turn_id && proof.run_id && positions.get(proof.before_id) === proof.first - 1
    && positions.get(proof.after_id) === proof.last);
  const counted = new Set<string>();
  for (let index = 1; index < next.length; index++) {
    const before = next[index - 1], after = next[index];
    const first = before.ordinal + 1, last = after.ordinal;
    if (first >= last) continue;
    let height = 0;
    for (const gap of gaps) {
      const overlap = Math.max(0, Math.min(last, gap.last) - Math.max(first, gap.first));
      if (overlap) height += gap.height * overlap / (gap.last - gap.first);
    }
    for (const item of previous) if (item.ordinal >= first && item.ordinal < last) height += heights.get(item.id) ?? 0;
    const inRange = Boolean(skipped && before.ordinal >= skipped.first_ordinal && after.ordinal <= skipped.last_ordinal);
    const prior = certified.find(gap => first >= gap.first && last <= gap.last);
    const proof = sequences.find(proof => first >= proof.first && last <= proof.last);
    const continuity = proof
      ? { turnID: proof.turn_id, runID: proof.run_id } : prior?.sequence;
    const outline = ranges.find(span => before.ordinal >= span.first_ordinal && after.ordinal <= span.last_ordinal);
    let hiddenTools = 0, hiddenErrors = 0;
    if (outline && !counted.has(outline.first_item_id)) {
      counted.add(outline.first_item_id);
      const mounted = next.filter(item => item.ordinal >= outline.first_ordinal && item.ordinal <= outline.last_ordinal && item.kind === 'tool');
      hiddenTools = outline.counts.tool - mounted.length;
      hiddenErrors = outline.activity.error - mounted.filter(item => item.activity?.status === 'error').length;
    }
    const folded = inRange || Boolean(outline || prior?.folded || continuity);
    const requestGap = !folded && (before.id === requestID || gaps.some(gap => gap.requestGap && gap.beforeID === before.id && gap.afterID === after.id));
    result.push({ beforeID: before.id, afterID: after.id, first, last, height, ...(folded ? { folded: true } : {}), ...(requestGap ? { requestGap: true } : {}),
      ...(outline ? { outline, hiddenTools, hiddenErrors } : {}), ...(continuity ? { sequence: continuity } : {}) });
  }
  return result;
}

export function historyGapRequest(viewport: HTMLElement, direction: 'before' | 'after' | undefined, window?: FlowerHistoryWindow): FlowerHistoryRequest | undefined {
  const bounds = viewport.getBoundingClientRect();
  const markers = [...viewport.querySelectorAll<HTMLElement>('[data-flower-history-gap]')];
  const candidates = markers.flatMap(node => {
    const rect = node.getBoundingClientRect();
    if ((!rect.height && !rect.width) || rect.bottom < bounds.top - HISTORY_EDGE_MARGIN_PX || rect.top > bounds.bottom + HISTORY_EDGE_MARGIN_PX) return [];
    if (!rect.height && (direction === 'before' && window?.has_before && viewport.scrollTop <= 2
      || direction === 'after' && window?.has_after && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 2)) return [];
    const overlap = Math.min(rect.bottom, bounds.bottom) - Math.max(rect.top, bounds.top);
    const exposed = overlap >= (bounds.bottom - bounds.top) / 2 || (!rect.height && direction && overlap === 0);
    const ahead = direction === 'before' ? rect.top <= bounds.top : direction === 'after' ? rect.bottom >= bounds.bottom : true;
    return ahead || exposed ? [{ node, rect, exposed }] : [];
  });
  const exposed = candidates.filter(candidate => candidate.exposed);
  const chosen = exposed.length ? (direction === 'before' ? exposed[0] : exposed.at(-1))
    : direction === 'before' ? candidates.at(-1) : candidates[0];
  if (!chosen) return;
  const { node: gap, rect } = chosen;
  const before = gap.dataset.flowerHistoryGapBefore;
  const after = gap.dataset.flowerHistoryGapAfter;
  if (!before || !after) return;
  const first = Number(gap.dataset.flowerHistoryGapFirst), last = Number(gap.dataset.flowerHistoryGapLast);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last <= first) return;
  const limit = Math.min(HISTORY_PAGE_ITEMS, last - first);
  if (rect.top <= bounds.top && rect.bottom >= bounds.bottom) {
    const target = Math.min(last - 1, first + Math.floor((bounds.top - rect.top) / rect.height * (last - first)));
    return { anchor_id: before, anchor_offset: target - first + 1, direction: 'around', limit: HISTORY_PAGE_ITEMS };
  }
  // Read from the edge facing the viewport. The last scroll direction must
  // never turn a nearby gap into a read at its distant opposite end.
  const edge = !rect.height && chosen.exposed && direction ? direction : rect.top < bounds.top ? 'before' : 'after';
  // Do not read past a small missing interval into another retained island.
  // Overshooting would evict the opposite page and alternate between gaps.
  return { anchor_id: edge === 'before' ? after : before, direction: edge, limit };
}

// Resolve only the mounted anchor's disclosure. No historical scan or hidden
// page traversal is needed; the canonical owner validates every skipped fact.
export function historyFoldedNavigation(viewport: HTMLElement, input: FlowerHistoryRequest,
  members: () => { items: readonly FlowerRuntimeCurrentItem[]; protectedIDs: readonly string[] }): FlowerHistoryRequest | undefined {
  if (!input.anchor_id || input.anchor_offset || input.direction !== 'before' && input.direction !== 'after') return;
  const row = [...viewport.querySelectorAll<HTMLElement>('[data-flower-row-message-id]')]
    .find(node => node.dataset.flowerRowMessageId === input.anchor_id);
  if (!row || row.dataset.flowerTurnProcess !== 'true') return;
  const turn = row.dataset.flowerTurnId;
  const closedTurn = [...viewport.querySelectorAll<HTMLElement>('[data-flower-turn-id]')]
    .filter(node => node.dataset.flowerTurnId === turn)
    .some(node => node.querySelector('.flower-turn-summary-button')?.getAttribute('aria-expanded') === 'false');
  // Sequence DOM may be reparented into its first node. Its mounted disclosure
  // remains the only authority for a nested manual choice.
  const message = [...viewport.querySelectorAll<HTMLElement>('[data-flower-message-id]')]
    .find(node => node.dataset.flowerMessageId === input.anchor_id);
  const sequenceID = row.querySelector<HTMLElement>('[data-flower-sequence-owner]')?.dataset.flowerSequenceOwner;
  const sequence = sequenceID ? [...viewport.querySelectorAll<HTMLElement>('[data-flower-sequence]')].find(node => node.dataset.flowerSequence === sequenceID && node.querySelector('.flower-tool-sequence-toggle')) : message?.closest('[data-flower-sequence]');
  const closedTools = sequence?.querySelector('.flower-tool-sequence-toggle')?.getAttribute('aria-expanded') === 'false';
  if (!closedTurn && !closedTools) return;
  const { items, protectedIDs } = members();
  const source = items.find(item => item.id === input.anchor_id);
  if (!source || source.live) return;
  const limit = Math.min(input.limit ?? HISTORY_PAGE_ITEMS, HISTORY_PAGE_ITEMS);
  const available = new Set(items.map(item => item.id));
  const retained = new Set(protectedIDs.filter(id => available.has(id)));
  retained.add(input.anchor_id);
  // Keep mounted summary owners through prepend and preserve their focus.
  for (const summary of viewport.querySelectorAll('.flower-turn-summary-button')) {
    const id = summary.closest<HTMLElement>('[data-flower-row-message-id]')?.dataset.flowerRowMessageId;
    if (id && available.has(id)) retained.add(id);
  }
  const costs = new Map(items.map(item => [item.id, historyReadingItemBytes(item)]));
  let bytes = [...retained].reduce((sum, id) => sum + (costs.get(id) ?? 0), 0);
  const maximum = HISTORY_READING_ITEMS - limit - 2;
  const budget = HISTORY_READING_BYTES - limit * 4096;
  if (retained.size > maximum || bytes > budget) return;
  const ordered = input.direction === 'before' ? items : [...items].reverse();
  for (const item of ordered) {
    if (retained.has(item.id)) continue;
    if (retained.size >= maximum || bytes + costs.get(item.id)! > budget) break;
    retained.add(item.id); bytes += costs.get(item.id)!;
  }
  return { ...input, limit, skip_folded: closedTurn ? 'turn' : 'tools', retain_item_ids: [...retained] };
}
