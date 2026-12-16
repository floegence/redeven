import { batch, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, untrack } from 'solid-js';
import { AlertCircle, Check, ChevronRight, Clock, XCircle } from '@floegence/floe-webapp-core/icons';
import type { FlowerParentEvent, FlowerParentEventPage, FlowerParentEventQuery } from './contracts/flowerSurfaceContracts';
import type { FlowerSubagentsCopy } from './copy';
import { SubagentAvatar } from './SubagentAvatar';
import { createFlowerActivityDisclosureMotion } from './activityDisclosure';
import { hasSelectedRange } from './flowerSelection';
import { MissingReportBodyError, validateParentEventPage } from './parentEventPage';
import { createActivityReadQueue } from './activityReadQueue';
import { FlowerReadDeadlineError, withFlowerReadDeadline } from './requestDeadline';
import { recoverHistoryRead } from './historyReadRecovery';
import { historyReadingSelection } from './historyReadingWindow';
import type { FlowerScrollTailController } from './flowerScrollTail';
import { retainKeyedItems } from './presentationIdentity';
import { FlowerMessageTime } from './FlowerMessageTime';
import { FlowerFailureRetry } from './FlowerInlineFailure';

type ParentEventReader = (threadID: string, query: FlowerParentEventQuery, signal?: AbortSignal) => Promise<FlowerParentEventPage>;

type ReportBody = Readonly<
  { status: 'reading' | 'failed' | 'unavailable' } | { status: 'ready'; message: string; bytes: number }
>;

function readyReport(message: string): ReportBody {
  return { status: 'ready', message, bytes: new TextEncoder().encode(message).length };
}

type EventReadRequest = Readonly<{ threadID: string; query: FlowerParentEventQuery;
  completionKey?: string; intervalQueries?: readonly FlowerParentEventQuery[]; replaceInterval?: boolean; tailFirst?: number }>;
export type ParentEventReadingInterval = Readonly<{ first: number; last: number; hasAfter: boolean; leafID?: string;
  spans?: readonly Readonly<{ first: number; last: number }>[]; revision?: number }>;
type EventReadState = Readonly<
  { status: 'idle' } | { status: 'reading' | 'failed'; request: EventReadRequest; failure?: 'error' | 'timeout' }
>;

// Only presentation pages live here. Floret remains the event and admission owner.
export function createParentEventReading(props: Readonly<{
  threadID: string; page?: FlowerParentEventPage; read?: ParentEventReader;
  connectionEpoch?: number; timeoutMessage?: string; scroll?: FlowerScrollTailController;
  interval?: ParentEventReadingInterval;
}>) {
  const [retained, setRetained] = createSignal<readonly FlowerParentEvent[]>([]);
  const [gaps, setGaps] = createSignal<readonly { beforeID: string; afterID: string; height: number }[]>([]);
  const coveredEmpty = new Map<string, { after: number; before: number }>();
  const [coverageRevision, setCoverageRevision] = createSignal(0);
  const neighbors = new Map<string, { before?: string; after?: string; beforeOrdinal?: number; afterOrdinal?: number; leaf?: string }>();
  const [beforeCursor, setBeforeCursor] = createSignal('');
  const detailQueue = createActivityReadQueue();
  const pageQueue = createActivityReadQueue();
  // Published receipts can be outside the retained event pages. Keep the text
  // and its read state together for the lifetime of the queried thread.
  const demanded = new Map<string, { scope: AbortController; consumers: Set<object>; body: ReportBody; accessed: number }>();
  const [detailRevision, setDetailRevision] = createSignal(0);
  const body = (id: string) => { detailRevision(); return demanded.get(id)?.body; };
  let accessSequence = 0;
  const pruneBodies = () => {
    let bytes = 0;
    const candidates: string[] = [];
    for (const [id, owner] of demanded) {
      if (owner.body.status !== 'ready') continue;
      bytes += owner.body.bytes;
      if (!owner.consumers.size) candidates.push(id);
    }
    if (demanded.size <= 64 && bytes <= (512 << 10)) return;
    candidates.sort((a, b) => demanded.get(a)!.accessed - demanded.get(b)!.accessed);
    for (const id of candidates) {
      if (demanded.size <= 64 && bytes <= (512 << 10)) break;
      const value = demanded.get(id)!.body;
      if (value.status === 'ready') bytes -= value.bytes;
      demanded.delete(id);
    }
    setDetailRevision(value => value + 1);
  };
  const readBody = async (id: string) => {
    const owner = demanded.get(id);
    const reader = props.read;
    if (!owner || !owner.consumers.size) return;
    if (!reader) { owner.body = { status: 'failed' }; setDetailRevision(value => value + 1); return; }
    const threadID = props.threadID;
    const signal = owner.scope.signal;
    owner.body = { status: 'reading' }; setDetailRevision(value => value + 1);
    try {
      const query = { action: 'read' as const, event_id: id };
      const result = validateParentEventPage(await recoverHistoryRead(() => detailQueue.run(JSON.stringify([threadID, id]), signal,
        transportSignal => withFlowerReadDeadline(readSignal => reader(threadID, query, readSignal),
          props.timeoutMessage ?? 'Event read timed out.', transportSignal, 0)), signal), threadID, query);
      signal.throwIfAborted();
      if (demanded.get(id) !== owner || props.threadID !== threadID) return;
      const report = result.events[0];
      if (report.kind !== 'report' || !report.message) throw new MissingReportBodyError();
      owner.body = readyReport(report.message);
      owner.accessed = ++accessSequence;
      pruneBodies();
    } catch (error) {
      if (!signal.aborted && demanded.get(id) === owner) {
        owner.body = { status: error instanceof MissingReportBodyError ? 'unavailable' : 'failed' };
      }
    } finally { if (demanded.get(id) === owner) setDetailRevision(value => value + 1); }
  };
  const releaseBodies = () => {
    for (const owner of demanded.values()) owner.scope.abort();
    demanded.clear(); setDetailRevision(value => value + 1);
  };
  onCleanup(releaseBodies);
  const [cursor, setCursor] = createSignal('');
  const [state, setState] = createSignal<EventReadState>({ status: 'idle' });
  let generation = 0;
  let controller: AbortController | undefined;
  let previousThread = '';
  let previousRange = '';
  let previousFirst = '';
  let previousEpoch: number | undefined;
  let previousReader: ParentEventReader | undefined;
  let previousPage: FlowerParentEventPage | undefined;
  let previousInterval = '';
  let previousReadingRevision: number | undefined;
  let pendingAlignment: EventReadRequest | undefined;
  // Immutable source-bound pages are presentation cache, not a lifecycle.
  // Repeated tail alignment must not download or reinstall the same receipts.
  const pagesByQuery = new Map<string, FlowerParentEventPage>();
  let pagesLeaf = '';
  const readPage = async (reader: ParentEventReader, threadID: string, query: FlowerParentEventQuery, signal: AbortSignal, baseline?: FlowerParentEventPage) => {
    const key = query.leaf_id ? JSON.stringify(query) : '';
    const cached = key && pagesByQuery.get(key);
    if (cached) { signal.throwIfAborted(); return cached; }
    const page = validateParentEventPage(baseline ?? await recoverHistoryRead(() => withFlowerReadDeadline(
      readSignal => pageQueue.run(JSON.stringify([threadID, query]), readSignal, signal => reader(threadID, query, signal)), props.timeoutMessage ?? 'Event read timed out.', signal, 0), signal), threadID, query);
    signal.throwIfAborted();
    if (key && pagesLeaf === query.leaf_id) {
      pagesByQuery.set(key, page);
      if (pagesByQuery.size > 32) pagesByQuery.delete(pagesByQuery.keys().next().value!);
    }
    return page;
  };
  const [initialReady, setInitialReady] = createSignal(true);
  let refreshController: AbortController | undefined;
  let requestedLeaf = '';
  let acceptedLeaf = '';
  const [refreshFailure, setRefreshFailure] = createSignal(false);
  const cancelRefresh = () => { refreshController?.abort(); refreshController = undefined; requestedLeaf = ''; acceptedLeaf = ''; setRefreshFailure(false); };
  onCleanup(cancelRefresh);
  const invalidate = () => { generation++; controller?.abort(); controller = undefined; pendingAlignment = undefined; };
  onCleanup(invalidate);
  const currentPage = createMemo(() => props.page);
  const hasReceipts = createMemo(() => Boolean(currentPage()?.first_event_id));
  const readingInterval = createMemo(() => hasReceipts() ? props.interval : undefined);
  const events = createMemo<readonly FlowerParentEvent[]>(previous => retainKeyedItems(previous, retained().map(event => {
    const detail = body(event.id);
    return detail?.status === 'ready' ? { ...event, message: detail.message } : event;
  }), event => event.id));
  const rows = () => [...(props.scroll?.viewport()?.querySelectorAll<HTMLElement>('[data-parent-event]') ?? [])];
  const protectedIDs = () => {
    const bounds = props.scroll?.viewport()?.getBoundingClientRect();
    const selection = document.getSelection();
    return rows().filter(row => {
      const rect = row.getBoundingClientRect();
      return bounds && rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom
        || row.contains(document.activeElement)
        || Boolean(hasSelectedRange(selection) && Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i)).some(range => range.intersectsNode(row)));
    }).map(row => row.dataset.parentEvent!);
  };
  const preserve = (change: () => void) => {
    const scroll = props.scroll;
    const bounds = scroll && !scroll.followingLatest() ? scroll.viewport()?.getBoundingClientRect() : undefined;
    const anchor = bounds && [...(scroll?.viewport()?.querySelectorAll<HTMLElement>('[data-parent-event], [data-flower-message-id]') ?? [])].find(row => {
      const rect = row.getBoundingClientRect();
      return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom;
    });
    if (anchor && !scroll!.followingLatest()) scroll!.preserveLayoutAnchor(anchor);
    batch(change);
    if (anchor) requestAnimationFrame(() => { if (anchor.isConnected) scroll!.finishDisclosure(anchor); });
  };
  const rememberNeighbors = (page: FlowerParentEventPage, query?: FlowerParentEventQuery, tailFirst?: number) => {
    const exhausted = page.events.length < (query?.limit ?? 50);
    const lower = query?.after_ordinal ?? (query?.latest ? tailFirst : undefined);
    for (const [index, event] of page.events.entries()) {
      const old = neighbors.get(event.id);
      const sameSource = old?.leaf === page.leaf_id;
      neighbors.set(event.id, {
        leaf: page.leaf_id,
        beforeOrdinal: index === 0 && exhausted && lower !== undefined ? lower : sameSource ? old?.beforeOrdinal : undefined,
        afterOrdinal: index === page.events.length - 1 && query?.before_ordinal !== undefined ? query.before_ordinal : sameSource ? old?.afterOrdinal : undefined,
        before: page.events[index - 1]?.id ?? query?.after_event_id ?? (event.id === page.first_event_id ? undefined : old?.before),
        after: page.events[index + 1]?.id ?? query?.before_event_id ?? (event.id === page.last_event_id ? undefined : old?.after),
      });
    }
    if (query?.after_event_id && page.events.length) {
      neighbors.set(query.after_event_id, { ...neighbors.get(query.after_event_id), after: page.events[0].id });
    }
    if (query?.before_event_id && page.events.length) {
      neighbors.set(query.before_event_id, { ...neighbors.get(query.before_event_id), before: page.events.at(-1)!.id });
    }
  };
  const install = (page: FlowerParentEventPage, query: FlowerParentEventQuery, reset = false, remember = true) => {
    const previous = retained();
    // Empty receipt pages still advance their source leaf; they do not own
    // transcript geometry and must not scan every message on each update.
    if (!previous.length && !page.events.length) {
      if (remember) rememberNeighbors(page, query);
      if (gaps().length) setGaps([]);
      setBeforeCursor(''); setCursor('');
      return;
    }
    const direction = query.before_event_id || query.latest ? 'before' : 'after';
    const combined = new Map(previous.map(event => [event.id, event]));
    for (const event of page.events) combined.set(event.id, event);
    const ordinals = [...combined.values()].every(event => event.canonical_ordinal !== undefined)
      ? new Map([...combined.values()].map(event => [event.id, event.canonical_ordinal!])) : undefined;
    const selected = reset ? page.events.map(event => event.id) : readingInterval() && ordinals
      ? [...combined.keys()].sort((a, b) => ordinals.get(a)! - ordinals.get(b)!)
      : historyReadingSelection(previous.map(event => event.id), page.events.map(event => event.id), direction, protectedIDs(), 150, ordinals)
      ?? previous.map(event => event.id);
    const selectedSet = new Set(selected);
    const heights = new Map(rows().map(row => [row.dataset.parentEvent!, row.getBoundingClientRect().height]));
    if (remember) rememberNeighbors(page, query);
    const next = selected.map(id => combined.get(id)!);
    const nextGaps: { beforeID: string; afterID: string; height: number }[] = [];
    for (let i = 1; i < next.length; i++) {
      const before = next[i - 1], after = next[i];
      if (neighbors.get(before.id)?.after === after.id || neighbors.get(after.id)?.before === before.id
        || neighbors.get(before.id)?.leaf === page.leaf_id && (neighbors.get(before.id)?.afterOrdinal ?? -Infinity) >= (after.canonical_ordinal ?? Infinity)
        || neighbors.get(after.id)?.leaf === page.leaf_id && (neighbors.get(after.id)?.beforeOrdinal ?? Infinity) <= (before.canonical_ordinal ?? -Infinity)) continue;
      let height = 0;
      const first = previous.findIndex(event => event.id === before.id), last = previous.findIndex(event => event.id === after.id);
      if (first >= 0 && last > first) {
        for (const event of previous.slice(first + 1, last)) height += heights.get(event.id) ?? 0;
        for (const gap of gaps()) {
          const index = previous.findIndex(event => event.id === gap.beforeID);
          if (index >= first && index < last) height += gap.height;
        }
      }
      nextGaps.push({ beforeID: before.id, afterID: after.id, height: Math.max(1, height) });
    }
    for (const id of neighbors.keys()) if (!selectedSet.has(id)) neighbors.delete(id);
    preserve(() => {
      setRetained(next); setGaps(nextGaps);
      // Cursors belong to the finite retained window, including evicted ends.
      setBeforeCursor(next.length && next[0].id !== page.first_event_id ? next[0].id : '');
      setCursor(next.length && next.at(-1)!.id !== page.last_event_id ? next.at(-1)!.id : '');
    });
  };
  const read = async (request: EventReadRequest, baseline?: FlowerParentEventPage) => {
    const { replaceInterval, intervalQueries } = request;
    const reader = props.read;
    if (state().status === 'reading') return;
    if (!reader) { setState({ status: 'failed', request, failure: 'error' }); return; }
    const current = ++generation;
    const scope = new AbortController(); controller = scope;
    const previous = state();
    setState({ status: 'reading', request, ...(previous.status === 'failed' ? { failure: previous.failure } : {}) });
    try {
      const pages: { page: FlowerParentEventPage; query: FlowerParentEventQuery }[] = [];
      for (const query of intervalQueries ?? [request.query]) {
        const page = await readPage(reader, request.threadID, query, scope.signal, baseline);
        if (current !== generation) return;
        pages.push({ page, query });
      }
      // Latest is the canonical owner's bounded reverse seek. Filtering its
      // small result avoids reading an arbitrarily dense receipt-only tail
      // forward from the last message. Keep each span's adjacency independent.
      for (const value of pages) {
        if (value.query.latest && request.tailFirst !== undefined) value.page = { ...value.page,
          events: value.page.events.filter(event => event.canonical_ordinal! >= request.tailFirst!) };
      }
      const result = pages.length === 1 ? pages[0].page : { ...pages[0].page,
        events: pages.flatMap(value => value.page.events).sort((a, b) => a.canonical_ordinal! - b.canonical_ordinal!) };
      if (current !== generation) return;
      if (!result.events.length && (request.query.after_event_id || request.query.before_event_id)) {
        if (request.query.after_event_id === result.last_event_id) setCursor('');
        else if (request.query.before_event_id === result.first_event_id) setBeforeCursor('');
        else throw new Error('Flower contract error: event continuation made no progress.');
        setState({ status: 'idle' }); return;
      }
      const loaded = new Set(retained().map(event => event.id));
      // A gap read may legitimately rejoin a retained island. Reject only
      // identities on the wrong side of its exclusive cursor.
      const anchorID = request.query.after_event_id ?? request.query.before_event_id;
      const anchorIndex = retained().findIndex(event => event.id === anchorID);
      if (!replaceInterval && anchorIndex >= 0) {
        const forbidden = new Set((request.query.after_event_id ? retained().slice(0, anchorIndex + 1)
          : retained().slice(anchorIndex)).map(event => event.id));
        if (result.events.some(event => forbidden.has(event.id))) throw new Error('Flower contract error: event continuation crossed its cursor.');
      }
      if (!replaceInterval && result.events.length && result.events.every(event => loaded.has(event.id))) throw new Error('Flower contract error: event continuation repeated loaded events.');
      if (request.query.after_ordinal !== undefined && request.query.before_ordinal !== undefined && result.events.length < (request.query.limit ?? 50)) {
        const coverage = { after: request.query.after_ordinal, before: request.query.before_ordinal };
        for (const [key, value] of coveredEmpty) {
          if (value.before < coverage.after || value.after > coverage.before) continue;
          coverage.after = Math.min(coverage.after, value.after);
          coverage.before = Math.max(coverage.before, value.before);
          coveredEmpty.delete(key);
        }
        coveredEmpty.set(JSON.stringify([coverage.after, coverage.before]), coverage);
        setCoverageRevision(value => value + 1);
      }
      if (replaceInterval) {
        // The active document retains every displayed interval. Keep its
        // receipts as well, so warm scrolling cannot split a tool group.
        const pinned = new Set(protectedIDs());
        const interval = readingInterval();
        const spans = interval?.spans ?? (interval ? [{ first: interval.first, last: interval.last }] : []);
        preserve(() => {
          setRetained(retained().filter(event => pinned.has(event.id) || event.canonical_ordinal !== undefined && spans.some((span, index) =>
            event.canonical_ordinal! >= span.first && (index === spans.length - 1 && !interval!.hasAfter || event.canonical_ordinal! <= span.last))));
          for (const value of pages) rememberNeighbors(value.page, value.query, request.tailFirst);
          install(result, request.query, retained().length === 0, false);
          setInitialReady(true);
        });
      } else install(result, request.query);
      setState({ status: 'idle' });
    } catch (error) {
      if (current === generation) setState({ status: 'failed', request, failure: error instanceof FlowerReadDeadlineError ? 'timeout' : 'error' });
    } finally { if (current === generation) {
      controller = undefined;
      const next = pendingAlignment; pendingAlignment = undefined;
      if (next) void read(next); else void refresh();
    } }
  };
  // The default component only contains its first page. Refresh the finite
  // retained intervals against the new source, including status changes beyond
  // that page. One accepted read completes while newer notifications coalesce.
  const refresh = async () => {
    const reader = props.read;
    const leaf = requestedLeaf;
    if (!reader || !leaf || leaf === acceptedLeaf || refreshController || controller || refreshFailure()) return;
    const current = retained();
    if (!current.length || current.some(event => event.canonical_ordinal === undefined)) { acceptedLeaf = leaf; return; }
    const thread = props.threadID;
    const scope = new AbortController(); refreshController = scope;
    let intervals: FlowerParentEvent[][] = [];
    for (const event of current) {
      const last = intervals.at(-1)?.at(-1);
      if (!last || neighbors.get(last.id)?.after !== event.id && neighbors.get(event.id)?.before !== last.id) intervals.push([]);
      intervals.at(-1)!.push(event);
    }
    const updated = new Map<string, FlowerParentEvent>();
    const pages: { page: FlowerParentEventPage; query: FlowerParentEventQuery }[] = [];
    try {
      // A successful old-leaf seek proves that the retained path is still an
      // ancestor. Settled facts then need no retransmission; only admission
      // and interaction state can change. A replaced path uses the
      // ordinary bounded interval refresh, never a guessed identity merge.
      let samePath = false;
      if (acceptedLeaf && acceptedLeaf !== leaf && current.some(event => event.admitted && !event.interaction_id)) {
        const query: FlowerParentEventQuery = { action: 'list', leaf_id: acceptedLeaf, limit: 1 };
        const proof = await recoverHistoryRead(async () => {
          try {
            return validateParentEventPage(await withFlowerReadDeadline(signal => pageQueue.run(JSON.stringify([thread, query]), signal,
              transportSignal => reader(thread, query, transportSignal)), props.timeoutMessage ?? 'Event read timed out.', scope.signal, 0), thread, query);
          } catch (error) {
            if ((error as { code?: string })?.code === 'history_source_changed') return undefined;
            throw error;
          }
        }, scope.signal);
        samePath = Boolean(proof);
      }
      const ownedCurrent = samePath ? current.filter(event => !event.admitted || Boolean(event.interaction_id)
        || neighbors.get(event.id)?.leaf !== acceptedLeaf && neighbors.get(event.id)?.leaf !== leaf) : current;
      if (samePath) {
        const mutable = new Set(ownedCurrent.map(event => event.id));
        intervals = intervals.flatMap(interval => {
          const values: FlowerParentEvent[][] = [];
          let contiguous = false;
          for (const event of interval) {
            if (!mutable.has(event.id)) { contiguous = false; continue; }
            if (!contiguous) values.push([]);
            values.at(-1)!.push(event); contiguous = true;
          }
          return values;
        });
      } else { coveredEmpty.clear(); }
      for (const interval of intervals) {
        const lower = interval[0].canonical_ordinal! - 1;
        let upper = interval.at(-1)!.canonical_ordinal! + 1;
        let remaining = interval.length;
        while (remaining > 0) {
          const query: FlowerParentEventQuery = { action: 'list', leaf_id: leaf, after_ordinal: lower, before_ordinal: upper, limit: Math.min(100, remaining) };
          const page = validateParentEventPage(await recoverHistoryRead(() => withFlowerReadDeadline(
            signal => pageQueue.run(JSON.stringify([thread, query]), signal, transportSignal => reader(thread, query, transportSignal)), props.timeoutMessage ?? 'Event read timed out.', scope.signal, 0), scope.signal), thread, query);
          scope.signal.throwIfAborted();
          pages.push({ page, query });
          for (const event of page.events) updated.set(event.id, event);
          if (!page.events.length) break;
          upper = page.events[0].canonical_ordinal!;
          remaining -= page.events.length;
        }
      }
      scope.signal.throwIfAborted();
      // A navigation response may already have accepted newer identities. Only
      // replace the interval this read owned; retain newer baseline facts.
      const owned = new Set(ownedCurrent.map(event => event.id));
      const retainedIDs = new Set(retained().map(event => event.id));
      // Keep only the parts of the accepted intervals that navigation still
      // owns. A replacement identity is no reason to refill an evicted gap or
      // prefix, including when a selected receipt pins a separate island.
      const surviving: { first: number; last: number }[] = [];
      for (const interval of intervals) {
        let span: { first: number; last: number } | undefined;
        for (const event of interval) {
          if (!retainedIDs.has(event.id)) { span = undefined; continue; }
          if (span) span.last = event.canonical_ordinal!;
          else { span = { first: event.canonical_ordinal!, last: event.canonical_ordinal! }; surviving.push(span); }
        }
      }
      const newer = props.page?.leaf_id !== leaf ? new Map(props.page?.events.map(event => [event.id, event])) : undefined;
      let next = retained().flatMap(event => !owned.has(event.id) ? [event] : updated.has(event.id)
        ? [newer?.get(event.id) ?? updated.get(event.id)!] : []);
      if (props.page?.leaf_id === leaf) {
        const known = new Set(next.map(event => event.id));
        // Navigation can evict a refreshed identity while this read is in
        // flight. Only genuinely new path members may join; old members must
        // never reappear merely because their status refresh completed later.
        const replacements = [...updated.values()].filter(event => !known.has(event.id) && !owned.has(event.id)
          && surviving.some(span => event.canonical_ordinal! >= span.first && event.canonical_ordinal! <= span.last));
        if (replacements.length) {
          const values = new Map([...next, ...replacements].map(event => [event.id, event]));
          const ordinals = new Map([...values].map(([id, event]) => [id, event.canonical_ordinal!]));
          const selected = historyReadingSelection(next.map(event => event.id), replacements.map(event => event.id),
            direction ?? 'after', protectedIDs(), 150, ordinals);
          if (selected) next = selected.map(id => values.get(id)!);
        }
        next.sort((a, b) => a.canonical_ordinal! - b.canonical_ordinal!);
      }
      if (samePath) for (const value of neighbors.values()) if (value.leaf === acceptedLeaf) value.leaf = leaf;
      for (const { page, query } of pages) rememberNeighbors(page, query);
      const ids = new Set(next.map(event => event.id));
      for (const id of neighbors.keys()) if (!ids.has(id)) neighbors.delete(id);
      preserve(() => {
        setRetained(next);
        setGaps(previous => previous.filter(gap => ids.has(gap.beforeID) && ids.has(gap.afterID)));
        setBeforeCursor(next.length && next[0].id !== props.page?.first_event_id ? next[0].id : '');
        setCursor(next.length && next.at(-1)!.id !== props.page?.last_event_id ? next.at(-1)!.id : '');
      });
      acceptedLeaf = leaf; setCoverageRevision(value => value + 1);
    } catch { if (!scope.signal.aborted) setRefreshFailure(true); }
    finally {
      if (refreshController === scope) { refreshController = undefined; if (requestedLeaf !== leaf) void refresh(); }
    }
  };
  const request = (direction: 'before' | 'after'): EventReadRequest | undefined => {
    const edge = direction === 'before' ? beforeCursor() : cursor();
    if (!edge || props.page?.thread_id !== props.threadID) return;
    return { threadID: props.threadID, query: { action: 'list', ...(props.page?.leaf_id ? { leaf_id: props.page.leaf_id } : {}), ...(direction === 'before' ? { before_event_id: edge } : { after_event_id: edge }), limit: 50 } };
  };
  let frame = 0;
  let direction: 'before' | 'after' | undefined;
  const schedule = (intent?: 'before' | 'after') => {
    if (intent) direction = intent;
    const interrupted = state();
    if (intent && interrupted.status === 'failed') { void read(interrupted.request); return; }
    if (frame || !props.scroll) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const viewport = props.scroll?.viewport();
      if (!viewport || state().status !== 'idle') return;
      if (!direction && cursor() && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1) direction = 'after';
      if (!direction) return;
      const bounds = viewport.getBoundingClientRect();
      const gap = [...viewport.querySelectorAll<HTMLElement>('[data-parent-event-gap]')].find(row => {
        const rect = row.getBoundingClientRect();
        return rect.bottom > bounds.top - 600 && rect.top < bounds.bottom + 600;
      });
      if (gap) {
        const before = gap.getBoundingClientRect().top < bounds.top;
        void read({ threadID: props.threadID, query: { action: 'list', ...(props.page?.leaf_id ? { leaf_id: props.page.leaf_id } : {}), ...(before ? { before_event_id: gap.dataset.parentEventAfter } : { after_event_id: gap.dataset.parentEventBefore }), limit: 50 } });
        return;
      }
      const edge = direction === 'before' ? rows()[0] : rows().at(-1);
      if (!edge || edge.getBoundingClientRect().height === 0) return;
      const rect = edge.getBoundingClientRect();
      if (direction === 'before' ? rect.top < bounds.top - 600 || rect.top > bounds.bottom : rect.bottom > bounds.bottom + 600 || rect.bottom < bounds.top) return;
      const next = request(direction);
      if (next) void read(next);
    });
  };
  onCleanup(() => cancelAnimationFrame(frame));
  createEffect(() => { retained(); state(); schedule(); });
  createEffect(() => {
    const threadID = props.threadID;
    const page = props.page;
    const epoch = props.connectionEpoch;
    if (pagesLeaf !== page?.leaf_id || epoch !== previousEpoch || props.read !== previousReader || props.threadID !== previousThread) {
      pagesByQuery.clear(); pagesLeaf = page?.leaf_id ?? '';
      if (epoch !== previousEpoch || props.read !== previousReader || props.threadID !== previousThread) {
        coveredEmpty.clear(); setCoverageRevision(value => value + 1);
      }
    }
    const reader = props.read;
    const interval = readingInterval();
    const spans = interval?.spans ?? (interval ? [{ first: interval.first, last: interval.last }] : []);
    const intervalKey = interval ? JSON.stringify([spans.map((span, index) => [span.first,
      index === spans.length - 1 && !interval.hasAfter ? null : span.last]), interval.hasAfter]) : '';
    const range = JSON.stringify([page?.first_event_id, page?.last_event_id]);
    const changed = threadID !== previousThread || range !== previousRange || epoch !== previousEpoch || reader !== previousReader;
    const interruptedOwner = threadID !== previousThread || page?.first_event_id !== previousFirst || epoch !== previousEpoch || reader !== previousReader;
    const align = Boolean(interval && reader && page?.leaf_id && page.first_event_id
      && (intervalKey !== previousInterval || interruptedOwner
        || !interval.hasAfter && range !== previousRange
        || untrack(retained).length === 0 && page.leaf_id !== requestedLeaf));
    const navigating = interval?.revision !== previousReadingRevision;
    const freshPage = page !== previousPage && (!previousThread || epoch === previousEpoch && reader === previousReader);
    // Interval access reads the shared cache. Read confirmations and other
    // metadata can update that cache without changing any receipt source.
    // Preserve the accepted array so those notifications do not re-project
    // every message, group and disclosure in the transcript.
    if (page === previousPage && !interruptedOwner && !align && !navigating) return;
    const sameRange = threadID === previousThread && range === previousRange;
    const interrupted = untrack(state);
    if (interruptedOwner || align && navigating) invalidate();
    if (threadID !== previousThread) { releaseBodies(); cancelRefresh(); }
    else if (epoch !== previousEpoch || reader !== previousReader) {
      cancelRefresh();
      for (const [id, owner] of demanded) {
        owner.scope.abort(); owner.scope = new AbortController();
        if (owner.consumers.size && owner.body.status !== 'ready') void readBody(id);
      }
    }
    untrack(() => {
      if (threadID !== previousThread || page?.first_event_id !== previousFirst || !retained().length) {
        if (threadID !== previousThread || page?.first_event_id !== previousFirst) setInitialReady(!align);
        cancelRefresh();
        neighbors.clear(); direction = undefined;
        if (retained().length) setRetained([]);
        if (gaps().length) setGaps([]);
        setBeforeCursor(''); setCursor('');
        if (page) install({ ...page, events: interval ? page.events.filter(event => event.canonical_ordinal !== undefined
          && spans.some((span, index) => event.canonical_ordinal! >= span.first
            && (index === spans.length - 1 && !interval.hasAfter || event.canonical_ordinal! <= span.last))) : page.events }, { action: 'list' }, true);
        acceptedLeaf = page?.leaf_id ?? '';
      } else if (page) {
        // Live admission/status updates replace matching facts without replacing
        // mounted rows or losing disclosure bodies. New adjacent receipts join.
        const known = new Set(retained().map(event => event.id));
        const updates = page.events.filter(event => known.has(event.id));
        const append = page.events.filter(event => !known.has(event.id));
        const contiguous = !cursor() && page.events.some(event => event.id === retained().at(-1)?.id);
        install({ ...page, events: contiguous ? [...updates, ...append] : updates }, { action: 'list' });
      }
      previousPage = page; previousThread = threadID; previousFirst = page?.first_event_id ?? ''; previousRange = range; previousEpoch = epoch; previousReader = reader; previousInterval = intervalKey; previousReadingRevision = interval?.revision;
      if (requestedLeaf !== page?.leaf_id) setRefreshFailure(false);
      requestedLeaf = page?.leaf_id ?? '';
      if (align) {
        setInitialReady(false);
        const queries: FlowerParentEventQuery[] = spans.map((span, index) => ({ action: 'list', leaf_id: page!.leaf_id,
          ...(index === spans.length - 1 && !interval!.hasAfter ? { latest: true }
            : { after_ordinal: span.first - 1, before_ordinal: span.last + 1 }),
          limit: Math.max(1, Math.floor(50 / spans.length)) }));
        const completeTail = freshPage && queries.length === 1 && queries[0].latest && interval!.leafID === page!.leaf_id
          && page!.thread_id === threadID && !page!.next_after_event_id && !page!.previous_before_event_id
          && page!.events.length <= queries[0].limit! && page!.events[0]?.id === page!.first_event_id
          && page!.events.at(-1)?.id === page!.last_event_id && page!.events.every(event => event.canonical_ordinal !== undefined);
        const request = { threadID, query: queries[0], replaceInterval: true, intervalQueries: queries,
          tailFirst: !interval!.hasAfter ? spans.at(-1)!.first : undefined };
        if (controller) pendingAlignment = request;
        else { setState({ status: 'idle' }); void read(request, completeTail ? page : undefined); }
        return;
      }
      void refresh();
      if (changed && interruptedOwner) {
        setState(sameRange && interrupted.status !== 'idle' ? { ...interrupted, status: 'failed' } : { status: 'idle' });
        if (sameRange && interrupted.status !== 'idle') void read(interrupted.request);
      }
    });
  });
  // Missing receipts can interrupt any tool sequence crossing their interval.
  // They never authorize more reads just to make a group count available.
  const missingIntervals = createMemo<readonly Readonly<{ after: number; before: number }>[]>((previous = []) => {
    const rows = events();
    const positions = new Map(rows.map(event => [event.id, event.canonical_ordinal]));
    void props.page?.leaf_id;
    const leaf = acceptedLeaf;
    const boundary = (id: string | undefined, side: 'beforeOrdinal' | 'afterOrdinal') => {
      const value = id ? neighbors.get(id) : undefined;
      return value?.leaf === leaf ? value?.[side] : undefined;
    };
    coverageRevision();
    const next = [
      ...(beforeCursor() ? [{ after: -Infinity, before: boundary(rows[0]?.id, 'beforeOrdinal') ?? rows[0]?.canonical_ordinal ?? Infinity }] : []),
      ...gaps().map(gap => ({ after: boundary(gap.beforeID, 'afterOrdinal') ?? positions.get(gap.beforeID) ?? -Infinity, before: boundary(gap.afterID, 'beforeOrdinal') ?? positions.get(gap.afterID) ?? Infinity })),
      ...(cursor() ? [{ after: boundary(rows.at(-1)?.id, 'afterOrdinal') ?? rows.at(-1)?.canonical_ordinal ?? -Infinity, before: Infinity }] : []),
    ].flatMap(gap => {
      let pieces = [gap];
      for (const covered of coveredEmpty.values()) pieces = pieces.flatMap(value => covered.after >= value.before || covered.before <= value.after ? [value]
        : [...(covered.after > value.after ? [{ after: value.after, before: covered.after }] : []), ...(covered.before < value.before ? [{ after: covered.before, before: value.before }] : [])]);
      return pieces.filter(value => value.before - value.after > 1);
    });
    // A leaf revision does not change coverage by itself. Keep equal coverage
    // stable so live source notifications cannot invalidate every timeline row.
    return previous.length === next.length && next.every((gap, index) =>
      gap.after === previous[index].after && gap.before === previous[index].before) ? previous : next;
  });
  // Explicitly expanded groups may fill missing receipts inside their finite
  // canonical bounds. Reuse this reader's single request/authorization owner.
  const [completionRevision, setCompletionRevision] = createSignal(0);
  const completions = new Map<string, { first: number; last: number }>();
  let completionFrame = 0;
  createEffect(() => {
    const gaps = missingIntervals();
    const current = state();
    completionRevision();
    const thread = props.threadID, leaf = props.page?.leaf_id;
    if (completionFrame) cancelAnimationFrame(completionFrame);
    if (current.status !== 'idle' || !initialReady() || !leaf || !props.read || !completions.size) return;
    completionFrame = requestAnimationFrame(() => {
      completionFrame = 0;
      for (const [key, span] of completions) {
        const gap = gaps.find(gap => gap.after < span.last && gap.before > span.first);
        if (!gap) continue;
        const after = Math.max(span.first - 1, gap.after);
        const before = Math.min(span.last + 1, gap.before);
        void read({ completionKey: key, threadID: thread, query: { action: 'list', leaf_id: leaf, after_ordinal: after, before_ordinal: before, limit: 50 } });
        break;
      }
    });
  });
  onCleanup(() => cancelAnimationFrame(completionFrame));
  createEffect(on(() => [props.threadID, props.connectionEpoch], () => { completions.clear(); setCompletionRevision(value => value + 1); }));
  return { events, cursor, beforeCursor, gaps, schedule, initialReady, missingIntervals,
    completing: () => { const current = state(); return current.status === 'reading' && Boolean(current.request.completionKey); },
    complete(key: string, span?: { first: number; last: number }) {
      const prior = completions.get(key);
      if (prior?.first === span?.first && prior?.last === span?.last) return;
      if (span) completions.set(key, span); else completions.delete(key);
      if (!span) queueMicrotask(() => {
        const current = state();
        if (!completions.has(key) && current.status === 'reading' && current.request.completionKey === key) {
          invalidate(); setState({ status: 'idle' });
        }
      });
      setCompletionRevision(value => value + 1);
    },
    retainBody: (id: string, inline?: string) => {
      const consumer = {};
      let owner = demanded.get(id);
      if (!owner) {
        const message = inline ?? currentPage()?.events.find(event => event.id === id)?.message;
        owner = { scope: new AbortController(), consumers: new Set(), accessed: 0,
          body: message?.trim() ? readyReport(message) : { status: 'reading' } };
        demanded.set(id, owner);
      }
      owner.consumers.add(consumer);
      owner.accessed = ++accessSequence;
      if (owner.consumers.size === 1) {
        if (owner.body.status === 'ready') setDetailRevision(value => value + 1);
        else void readBody(id);
      }
      const current = owner;
      return () => {
        current.consumers.delete(consumer);
        if (current.consumers.size || demanded.get(id) !== current) return;
        if (current.body.status !== 'ready') {
          current.scope.abort();
          demanded.delete(id);
          setDetailRevision(value => value + 1);
        } else pruneBodies();
      };
    },
    body,
    bodyState: (id: string) => body(id)?.status,
    retryBody: (id: string) => {
      const status = demanded.get(id)?.body.status;
      if (status === 'failed' || status === 'unavailable') void readBody(id);
    },
    busy: () => state().status === 'reading', failed: () => state().status === 'failed',
    recovering: () => { const current = state(); return refreshFailure() || current.status !== 'idle' && current.failure !== undefined; },
    timedOut: () => { const current = state(); return current.status !== 'idle' && current.failure === 'timeout'; },
    retry: () => { const current = state(); return current.status === 'failed' ? read(current.request) : Promise.resolve(); },
    previous: () => { const next = request('before'); return next && state().status !== 'failed' ? read(next) : Promise.resolve(); },
    more: () => { const next = request('after'); return next && state().status !== 'failed' ? read(next) : Promise.resolve(); } };
}

export function parentEventLabel(event: FlowerParentEvent, copy: FlowerSubagentsCopy): string {
  switch (event.kind) {
    case 'report': return copy.events.report;
    case 'input_required': return copy.events.input;
    case 'approval_required': return copy.events.approval;
    case 'interrupted': return copy.events.interrupted;
    case 'cancelled': return copy.statusLabels.canceled;
    default: return copy.statusLabels[event.kind];
  }
}

export function ParentEventRow(props: Readonly<{
  event: FlowerParentEvent; copy: FlowerSubagentsCopy; sourceName: string;
  canOpenSource: boolean; onOpenSource: () => void;
  expanded: boolean; onExpandedChange: (expanded: boolean) => void;
  visible?: boolean; loadingLabel?: string; scroll?: FlowerScrollTailController;
  reading?: Pick<ReturnType<typeof createParentEventReading>, 'retainBody' | 'body' | 'retryBody'>;
}>) {
  const report = () => props.event.kind === 'report';
  const bodyID = () => 'flower-parent-event-body-' + encodeURIComponent(props.event.parent_thread_id + ':' + props.event.id);
  let trigger!: HTMLButtonElement;
  const ReportDetails = () => {
    const scroll = props.scroll;
    const detail = createMemo(() => props.reading?.body(props.event.id));
    const message = createMemo(() => {
      const value = detail();
      if (value?.status === 'ready') return value.message;
      return props.event.message?.trim() ? props.event.message : undefined;
    });
    const loading = () => !message() && (detail()?.status === 'reading' || (!detail() && Boolean(props.reading)));
    createEffect(on([() => props.expanded, () => props.visible, () => props.event.id], () => {
      if (!props.expanded || props.visible === false) return;
      const release = props.reading?.retainBody(props.event.id, props.event.message);
      if (release) onCleanup(release);
    }));
    const motion = createFlowerActivityDisclosureMotion(() => props.expanded, {
      reducedMotion: scroll && (() => scroll.isPreparing() || scroll.reducedMotionPreferred()),
      adaptive: true,
      resizeKey: () => detail()?.status,
      onLayoutFrame: scroll?.measureAfterLayout,
      onMotionEnd: () => scroll?.finishDisclosure(trigger),
    });
    onCleanup(() => scroll?.releaseDisclosure(trigger));
    return <Show when={motion.mounted()}>
      <div ref={motion.bindViewport} class="flower-activity-inline-details" id={bodyID()} inert={!props.expanded}
        data-state={motion.state()} style={{ height: motion.height() }}>
        <div ref={motion.bindContent} class="flower-activity-inline-details-content flower-parent-event-body"
          data-parent-event-body={props.event.id} aria-busy={loading()}>
          <Switch>
            <Match when={message()}>{text => text()}</Match>
            <Match when={loading()}><span role="status" class="flower-parent-event-loading">{props.loadingLabel}</span></Match>
            <Match when={props.expanded && props.visible !== false}>
              <div class="flower-inline-failure" role="status">
                <div class="flower-error-actions">
                  <span>{detail()?.status === 'failed' ? props.copy.events.reportFailed : props.copy.events.unavailable}</span>
                  <Show when={props.reading}>
                    <FlowerFailureRetry onClick={() => {
                      trigger.focus({ preventScroll: true });
                      props.reading?.retryBody(props.event.id);
                    }}>{props.copy.detailRetry}</FlowerFailureRetry>
                  </Show>
                </div>
              </div>
            </Match>
          </Switch>
        </div>
      </div>
    </Show>;
  };
  return <article class="flower-parent-event" data-parent-event={props.event.id} data-parent-event-kind={props.event.kind}>
    <div class="flower-parent-event-heading flower-activity-inline-button" classList={{ 'flower-activity-inline-button-static': !report() }}>
      <SubagentAvatar threadID={props.event.source_thread_id} class="flower-parent-event-avatar" />
      <Show when={props.canOpenSource} fallback={<span class="flower-parent-event-source" title={props.event.source_thread_id}>{props.sourceName}</span>}>
        <button type="button" class="flower-parent-event-source" title={props.sourceName} onClick={props.onOpenSource}>{props.sourceName}</button>
      </Show>
      <Show when={report()} fallback={<>
        <span class="flower-parent-event-status">
          <Show when={props.event.kind === 'completed'} fallback={
            <Show when={props.event.kind === 'cancelled'} fallback={
              <Show when={props.event.kind === 'timed_out' || props.event.kind === 'interrupted'} fallback={<AlertCircle aria-hidden="true" />}>
                <Clock aria-hidden="true" />
              </Show>
            }><XCircle aria-hidden="true" /></Show>
          }><Check aria-hidden="true" /></Show>
          {parentEventLabel(props.event, props.copy)}
        </span>
        <FlowerMessageTime timestamp={props.event.received_at} />
      </>}>
        <button ref={trigger} type="button" class="flower-parent-event-disclosure" data-flower-disclosure-trigger
          aria-label={props.sourceName + ' · ' + (props.expanded ? props.copy.events.collapse : props.copy.events.read)}
          aria-expanded={props.expanded} aria-controls={bodyID()}
          onClick={() => {
            props.scroll?.activateDisclosure(trigger);
            props.onExpandedChange(!props.expanded);
          }}>
          <span>{props.copy.events.report}</span>
          <FlowerMessageTime timestamp={props.event.received_at} />
          <ChevronRight class="flower-activity-inline-chevron h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </Show>
    </div>
    <Show when={report()}><ReportDetails /></Show>
  </article>;
}
