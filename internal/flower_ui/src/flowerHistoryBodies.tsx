import { Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, untrack, type Accessor } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import type { ActivityReadQueue, ActivityReadPriority } from './activityReadQueue';
import type { FlowerSurfaceAdapter } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import { HistoryReadPending } from './FlowerHistoryLoading';
import { readingIdentity } from './flowerReadingDocument';
import type { ReadingMessageOwner } from './FlowerReadingMessage';
import type { FlowerScrollTailController } from './flowerScrollTail';
import { createHistoryBodyLoader, createHistoryBodyVisibility } from './historyBodyLoader';
import { HISTORY_EDGE_MARGIN_PX } from './historyReadingWindow';

export function createFlowerHistoryBodies(options: {
  copy: Accessor<FlowerSurfaceCopy>;
  queue: ActivityReadQueue;
  connection: Accessor<number>;
  load: Accessor<FlowerSurfaceAdapter['loadHistoryBody']>;
  scroll: (threadID: string) => FlowerScrollTailController | undefined;
}) {
  const { copy } = options;
  const [historyBodyRevision, setHistoryBodyRevision] = createSignal(0);
  const historyBodies = createHistoryBodyLoader(() => copy().chat.syncTimeout, () => setHistoryBodyRevision(value => value + 1), options.queue);
  const historyBoundaryVisibility = createHistoryBodyVisibility(HISTORY_EDGE_MARGIN_PX);
  let surfaceDisposed = false;
  onMount(() => {
    window.addEventListener('online', historyBodies.resume);
    onCleanup(() => window.removeEventListener('online', historyBodies.resume));
  });
  onCleanup(() => { surfaceDisposed = true; historyBodies.dispose(); });
  const historyBodyKey = (threadID: string, itemID: string) => JSON.stringify([threadID, itemID]);
  const historyBodyState = (threadID: string, itemID: string) => {
    historyBodyRevision();
    return historyBodies.state(historyBodyKey(threadID, itemID));
  };
  const historyBodyControl = (threadID: Accessor<string>, itemID: Accessor<string>) => {
    const state = () => historyBodyState(threadID(), itemID());
    const correctFailureLayout = () => {
      if (surfaceDisposed) return;
      const scroll = options.scroll(threadID());
      if (!scroll) return;
      if (scroll.followingLatest()) scroll.scrollToBottom({ smooth: false });
      else scroll.flushLayout(false);
    };
    createEffect(on(() => state() === 'failed', () => queueMicrotask(correctFailureLayout), { defer: true }));
    return <Show when={state()}><Show when={state() === 'failed'} fallback={<HistoryReadPending />}>
      <div class="flower-history-body-control" role="status" aria-busy="false">
        <span>{copy().chat.history.failed}</span>
        <Button size="xs" variant="ghost" onClick={() => historyBodies.retry(historyBodyKey(threadID(), itemID()))}>{copy().chat.handlerRetry}</Button>
      </div>
    </Show></Show>;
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
    return <div ref={marker} data-flower-prose-boundary={direction} data-flower-reading-boundary={direction}>{historyBodyControl(threadID, () => itemID)}</div>;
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
  return { historyBodies, historyBodyKey, historyBodyState, historyBodyRevision, historyBodyControl, historyProseBoundary, readingBoundary, requestReadingText };
}
