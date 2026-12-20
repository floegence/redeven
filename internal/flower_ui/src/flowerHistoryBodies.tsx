import { Show, batch, createEffect, createMemo, createSignal, onCleanup, onMount, untrack, type Accessor } from 'solid-js';
import type { ActivityReadQueue, ActivityReadPriority } from './activityReadQueue';
import type { FlowerChatMessage, FlowerSurfaceAdapter } from './contracts/flowerSurfaceContracts';
import type { ThreadCache } from './threadCache';
import type { FlowerSurfaceCopy } from './copy';
import { HistoryReadFailure, HistoryReadPending } from './FlowerHistoryLoading';
import { readingIdentity, validateCommittedChunk } from './flowerReadingDocument';
import type { ThinkingRecord } from './flowerThinkingRecords';
import type { ReadingMessageOwner } from './FlowerReadingMessage';
import type { FlowerScrollTailController } from './flowerScrollTail';
import { createHistoryBodyLoader, createHistoryBodyVisibility, HISTORY_BODY_VIEWPORT_MARGIN_PX } from './historyBodyLoader';
import { HISTORY_EDGE_MARGIN_PX } from './historyReadingWindow';

export function createFlowerHistoryBodies(options: {
  copy: Accessor<FlowerSurfaceCopy>;
  queue: ActivityReadQueue;
  connection: Accessor<number>;
  load: Accessor<FlowerSurfaceAdapter['loadHistoryBody']>;
  cache: Accessor<ThreadCache>;
  lifetime: Accessor<AbortSignal>;
  loadItem?: Accessor<FlowerSurfaceAdapter['loadHistoryItem']>;
  itemHydrated?: (threadID: string) => void;
  layoutChanged?: () => void;
}) {
  const { copy } = options;
  const [historyBodyRevision, setHistoryBodyRevision] = createSignal(0);
  const historyBodies = createHistoryBodyLoader(() => copy().chat.syncTimeout, () => setHistoryBodyRevision(value => value + 1), options.queue);
  const historyBodyVisibility = createHistoryBodyVisibility();
  const historyBoundaryVisibility = createHistoryBodyVisibility(HISTORY_EDGE_MARGIN_PX);
  onMount(() => {
    window.addEventListener('online', historyBodies.resume);
    onCleanup(() => window.removeEventListener('online', historyBodies.resume));
  });
  onCleanup(historyBodies.dispose);
  const historyBodyKey = (threadID: string, itemID: string) => JSON.stringify([threadID, itemID]);
  const historyBodyState = (threadID: string, itemID: string) => {
    historyBodyRevision();
    return historyBodies.state(historyBodyKey(threadID, itemID));
  };
  const historyBodyControl = (threadID: Accessor<string>, itemID: Accessor<string>, retained?: Accessor<boolean>) => {
    const state = () => historyBodyState(threadID(), itemID());
    return <Show when={state() === 'failed'} fallback={<Show when={state() === 'loading' && !retained?.()}><HistoryReadPending /></Show>}>
      <HistoryReadFailure retry={() => historyBodies.retry(historyBodyKey(threadID(), itemID()))} />
    </Show>;
  };
  const historyProseBoundary = (threadID: Accessor<string>, scroll: FlowerScrollTailController, itemID: string, direction: 'before' | 'after', request: (signal: AbortSignal) => void, handoff?: Accessor<boolean>) => {
    let marker!: HTMLDivElement;
    const [visible, setVisible] = createSignal(false);
    onMount(() => createEffect(() => {
      const viewport = scroll.viewport();
      if (viewport) onCleanup(historyBoundaryVisibility.observe(marker, viewport, setVisible));
    }));
    // Intersection can arrive after live handoff has already started the read.
    const wanted = createMemo(() => visible() || handoff?.() === true);
    createEffect(() => {
      const tid = threadID();
      options.connection();
      if (!tid || !wanted()) return;
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      untrack(() => request(controller.signal));
    });
    return <div ref={marker} data-flower-prose-boundary={direction} data-flower-reading-boundary={direction}>{historyBodyControl(threadID, () => itemID, handoff)}</div>;
  };
  const requestReadingText = (reading: Omit<ReadingMessageOwner, 'transport'>, direction: 'before' | 'after', signal: AbortSignal, priority: ActivityReadPriority) => {
    const node = reading.node;
    const body = node.item?.body;
    if (!body) return;
    const reverse = direction === 'before' && (node.item?.kind === 'assistant' || node.item?.kind === 'user') && !body.run_id && body.field === 'content';
    const offset = reverse ? node.textRange?.start ?? body.bytes : node.textRange?.end ?? 0;
    const identity = JSON.stringify([readingIdentity(reading.parent), reading.document.generation(), node.revision, direction, offset]);
    historyBodies.request(historyBodyKey(reading.threadID, node.key.id), identity, signal, async interest => {
      const read = options.load();
      if (!read) throw new Error('Body transport unavailable.');
      return reading.document.hydrateText(reading.parent, node, read, interest, reverse ? 'before' : 'after');
    }, priority);
  };
  const readingBoundary = (reading: Omit<ReadingMessageOwner, 'transport'>, scroll: FlowerScrollTailController,
    direction: 'before' | 'after', visible: Accessor<boolean>) => {
    const handoff = createMemo(() => visible() && reading.presentedText?.() !== undefined);
    return historyProseBoundary(() => reading.threadID, scroll, reading.node.key.id, direction,
      signal => requestReadingText(reading, direction, signal, 'visible'), handoff);
  };
  const loadHistoryItem = (threadID: string, itemID: string, visibleSignal?: AbortSignal, viewportScope?: FlowerScrollTailController, priority?: ActivityReadPriority) => {
    const currentItem = () => options.cache().runtimeItem(threadID, itemID);
    const initial = currentItem();
    if (!initial || !initial.body && !initial.activity_bodies?.length) return;
    const lifetime = options.lifetime();
    const signal = visibleSignal ? [lifetime, visibleSignal] : lifetime;
    const epoch = options.connection();
    const identity = initial.body ? JSON.stringify([initial.turn_id, initial.run_id, initial.body.run_id, initial.body.source_id, initial.body.entry_id, initial.body.field]) : initial;
    historyBodies.request(historyBodyKey(threadID, itemID), identity, signal, async readSignal => {
      const expected = currentItem();
      if (!expected || !expected.body && !expected.activity_bodies?.length) return;
      const body = expected.body;
      const offset = options.cache().bodyOffset(threadID, itemID);
      const read = options.load();
      const loadItem = options.loadItem?.();
      const incremental = body && offset !== undefined && read;
      const chunk = incremental ? await read(threadID, {
        item_id: itemID, run_id: body.run_id, source_id: body.source_id, entry_id: body.entry_id,
        field: body.field, through_bytes: body.bytes, offset_bytes: offset,
      }, readSignal) : undefined;
      if (chunk?.source_changed) return 'source_changed' as const;
      const item = !incremental && loadItem ? await loadItem(threadID, itemID, readSignal) : undefined;
      readSignal.throwIfAborted();
      if (epoch !== options.connection()) throw new DOMException('Read was superseded.', 'AbortError');
      if (!chunk && !item) throw new Error('Body transport unavailable.');
      if (chunk && (!body || chunk.thread_id !== threadID || chunk.item_id !== itemID || chunk.run_id !== body.run_id
        || chunk.source_id !== body.source_id || chunk.entry_id !== body.entry_id || chunk.field !== body.field
        || chunk.offset_bytes !== offset || chunk.through_bytes !== (body.run_id ? body.bytes : Math.min(body.bytes, chunk.bytes)))) {
        throw new Error('Body response differs from its request.');
      }
      const reading = viewportScope && !viewportScope.followingLatest() ? viewportScope : undefined;
      reading?.preserveLayoutAnchor();
      const hydrated = batch(() => {
        const cache = options.cache();
        if (chunk) return cache.appendBody(threadID, chunk);
        if (!item || !cache.hydrateItem(threadID, expected, item)) return 'rejected';
        options.itemHydrated?.(threadID);
        return 'applied';
      });
      if (hydrated === 'superseded') return;
      const remaining = currentItem();
      const pending = Boolean(remaining?.body || remaining?.activity_bodies?.length);
      if (hydrated === 'rejected' && pending) throw new Error('Body changed during read.');
      if (hydrated === 'applied') {
        options.layoutChanged?.();
        if (!remaining?.body) reading?.flushLayout(false);
      }
      return pending;
    }, priority ?? (initial.live ? 'interactive' : 'visible'));
  };
  const observeMessageBody = (input: {
    threadID: Accessor<string>;
    message: Accessor<FlowerChatMessage>;
    element: Accessor<HTMLElement | undefined>;
    scroll: FlowerScrollTailController;
    reading?: ReadingMessageOwner;
    enabled?: Accessor<boolean>;
    thinking?: Accessor<boolean>;
    expanded?: Accessor<boolean>;
  }) => {
    const { message, scroll, reading } = input;
    const [visible, setVisible] = createSignal(false);
    const needsBody = createMemo(() => message().body_pending?.kind === 'text'
      && (!input.thinking?.() || message().live === true || input.expanded?.() === true));
    const observesBody = createMemo(() => (input.enabled?.() ?? true) && (message().live === true || needsBody()));
    onMount(() => createEffect(() => {
      if (!observesBody()) return;
      const element = input.element();
      const viewport = scroll.viewport();
      if (element && viewport) {
        onCleanup(historyBodyVisibility.observe(element, viewport, setVisible));
        onCleanup(() => setVisible(false));
      }
    }));
    const owner = createMemo(() => JSON.stringify([input.threadID(), message().id, options.connection()]));
    const readController = createMemo(() => {
      owner();
      if (!visible() || !observesBody()) return;
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      return controller;
    });
    let verifiedLiveReader: AbortController | undefined;
    createEffect(() => {
      const pending = message().body_pending;
      void pending?.bytes;
      void message().canonical_ordinal;
      const threadID = input.threadID();
      const itemID = message().id;
      const node = reading?.node;
      if (!needsBody() || node?.textRange || node?.item?.kind === 'assistant' || !reading && scroll.isPreparing()) return;
      const controller = readController();
      if (!controller) return;
      if (!message().live || verifiedLiveReader !== controller) {
        const viewport = scroll.viewport();
        const element = input.element();
        if (!element || !viewport) return;
        const bounds = viewport.getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        if (rect.height <= 0 || rect.bottom <= bounds.top - HISTORY_BODY_VIEWPORT_MARGIN_PX || rect.top >= bounds.bottom + HISTORY_BODY_VIEWPORT_MARGIN_PX) return;
        verifiedLiveReader = message().live ? controller : undefined;
      }
      untrack(() => {
        const priority = input.thinking?.() ? 'interactive' : 'visible';
        if (reading && node) requestReadingText(reading, 'after', controller.signal, priority);
        else loadHistoryItem(threadID, itemID, controller.signal, scroll, priority);
      });
    });
  };
  // Keep inspected text local to the panel. Never hydrate transcript messages
  // with it, and cancel the queue consumer on collapse or owner replacement.
  const readThinking = async (threadID: string, sources: NonNullable<ThinkingRecord['sources']>, signal: AbortSignal) => {
    const fetch = options.load();
    if (!fetch) throw new Error('Body transport unavailable.');
    const epoch = options.connection();
    const interest = AbortSignal.any([signal, options.lifetime()]);
    const key = JSON.stringify(['thinking', epoch, threadID, sources]);
    return options.queue.run(key, interest, async active => {
      const sections: string[] = [];
      for (const { id, bytes, reading } of sources) {
        const parts: string[] = [];
        for (let offset = 0; offset < bytes;) {
          active.throwIfAborted();
          const request = { reading, item_id: id, source_id: id, field: 'reasoning', through_bytes: bytes, offset_bytes: offset };
          const chunk = await fetch(threadID, request, active);
          active.throwIfAborted();
          if (epoch !== options.connection()) throw new Error('Body read superseded.');
          const part = validateCommittedChunk(threadID, request, chunk, bytes);
          parts.push(part.text);
          offset = part.end;
        }
        const text = parts.join('');
        if (text.trim()) sections.push(text);
      }
      return sections.join('\n\n');
    }, 'interactive');
  };
  return { historyBodies, historyBodyKey, historyBodyState, historyBodyRevision, historyBodyControl, historyProseBoundary, readingBoundary, loadHistoryItem, observeMessageBody,
    readThinking, canReadThinking: () => Boolean(options.load()), connection: options.connection };
}
