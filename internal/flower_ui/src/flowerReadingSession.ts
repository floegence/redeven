import { createEffect, createMemo, createSignal, onCleanup, untrack, type Accessor } from 'solid-js';
import { readingIdentity, readingRoot, createFlowerReadingDocument, type FlowerReadingTransport, type ReadingChoices, type ReadingExecution, type ReadingKey, type ReadingPage } from './flowerReadingDocument';
import type { FlowerScrollTailController, FlowerTailScrollOptions } from './flowerScrollTail';
import type { FlowerRuntimeCurrentView, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import type { ThreadReadingPublication } from './threadCache';

type ReadingPosition = { kind: 'latest' } | { kind: 'history'; key: ReadingKey; offset: number };
type ReadingDemand = Readonly<{ leaf: string; live: boolean; page?: ReadingPage; stillRetired?: () => boolean }>;

function invalidReadingBoundary(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'flower_reading_cursor_invalid' || code === 'flower_reading_node_unavailable';
}

export function activeFlowerReadingExecution(thread?: FlowerThreadSnapshot) {
  return thread?.active_run_id && thread.active_run_id === thread.current_execution?.run_id ? thread.current_execution : undefined;
}

export function isSettlingFlowerReply(activeRunID: string | undefined, runID: string | undefined,
  facts?: Pick<FlowerRuntimeCurrentView, 'activity' | 'last_outcome'>) {
  return Boolean(runID && runID === activeRunID && facts?.activity === 'idle' && facts.last_outcome === 'completed');
}

function interruptedOpeningTurn(page: ReadingPage, current: FlowerRuntimeCurrentView) {
  const { thread_id, turn_id, run_id, activity, last_outcome } = current;
  if (thread_id !== page.thread_id || !turn_id || !run_id || activity === 'active') return;
  if (last_outcome !== 'cancelled' && last_outcome !== 'interrupted' && last_outcome !== 'failed') return;
  const content = current.window?.turn_content;
  if (content && !content.has_final_text) return { execution: { turn_id, run_id }, assistantID: content.latest_assistant_item_id };
}

function protectedNode(viewport: HTMLElement | undefined, key: ReadingKey) {
  if (!viewport) return false;
  const document = viewport.ownerDocument;
  const selection = document.getSelection();
  const selector = `[data-flower-reading-node="${CSS.escape(readingIdentity(key))}"]`;
  for (const target of [document.activeElement, selection?.anchorNode, selection?.focusNode]) {
    const element = target?.nodeType === 1 ? target as Element : target?.parentElement;
    if (element && viewport.contains(element) && element.closest(selector)) return true;
  }
  const row = viewport.querySelector(selector);
  if (!row) return false;
  if (key.kind === 'sequence' && row.querySelector('[data-flower-manual-open="true"][aria-expanded="true"]')) return true;
  const rect = row.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
  return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom;
}

export function createFlowerReadingSession(thread: Accessor<string>, transport: Accessor<FlowerReadingTransport | undefined>, scroll: FlowerScrollTailController, authority: Accessor<unknown>, activeExecution: (threadID: string) => ReadingExecution | undefined, privateKey?: (threadID: string) => string) {
  const [revision, notify] = createSignal(0);
  const bookmarks = new Map<string, { generation: number; window?: ReturnType<ReturnType<typeof createFlowerReadingDocument>['retain']>; choices: ReadingChoices; position: ReadingPosition }>();
  let scope: unknown, endpoint: FlowerReadingTransport | undefined;
  const current = createMemo(() => {
    const threadID = thread(), api = transport(), nextScope = authority();
    if (scope !== nextScope || (!privateKey && endpoint !== api)) bookmarks.clear();
    scope = nextScope;
    endpoint = api;
    if (!threadID || !api) return;
    let retired = false;
    // Private endpoints are bound per child. Restore only position and disclosures
    // after a fresh authorized opening, never retained private content.
    const key = privateKey?.(threadID) ?? threadID;
    const saved = bookmarks.get(key)?.window;
    const [observed, setObserved] = createSignal('');
    const [pending, setPending] = createSignal<ReadingDemand | 'opening'>();
    const document = createFlowerReadingDocument(threadID, (request, signal) => api.page(threadID, request, signal),
      () => { if (!retired) notify(value => value + 1); }, key => protectedNode(scroll.viewport(), key), () => scroll.preserveLayoutAnchor(), saved, (leaf, stillRetired) => {
        if (retired) return;
        // A body response can request a fresh page, never advance the
        // observation watermark. Discard any older in-flight page.
        const expected = untrack(pending);
        if (expected && expected !== 'opening' && expected.leaf === leaf) {
          setPending({ ...expected, stillRetired });
        } else {
          document.cancelRefresh();
          setPending({ leaf, live: false, stillRetired });
        }
        notify(value => value + 1);
      });
    onCleanup(() => { retired = true; document.dispose(); });
    const [failure, setFailure] = createSignal<unknown>();
    const [latestRetry, setLatestRetry] = createSignal<() => void>();
    return { threadID, key, document, api, opening: undefined as ReadingPage | undefined, interruptedTurn: undefined as ReturnType<typeof interruptedOpeningTurn>, initialAnchor: undefined as ReadingKey | undefined,
      preparing: false, observed, setObserved, failure, setFailure, latestRetry, setLatestRetry, pending, setPending,
      refreshing: false, restored: false, prepared: Boolean(saved) };
  });
  const failure = () => current()?.failure();
  const remember = () => {
    const owner = current(), viewport = scroll.viewport();
    if (!owner || !owner.prepared) return;
    const choices = owner.document.choices();
    let position: ReadingPosition = { kind: 'latest' };
    if (viewport && !scroll.followingLatest()) {
      const bounds = viewport.getBoundingClientRect();
      const row = [...viewport.querySelectorAll<HTMLElement>('[data-flower-reading-node]')].find(element => {
        const rect = element.getBoundingClientRect(); return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom && !element.querySelector('[data-flower-reading-node]');
      });
      if (row) {
        const [kind, id] = JSON.parse(row.dataset.flowerReadingNode!) as [ReadingKey['kind'], string];
        position = { kind: 'history', key: { kind, id }, offset: row.getBoundingClientRect().top - bounds.top };
      }
    }
    bookmarks.delete(owner.key);
    // A pending return already owns the destination. Its outgoing page can
    // still end in history, so reopen at the authorized tail in that case.
    const staleTail = position.kind === 'latest' && owner.document.hasMore(readingRoot, 'after');
    bookmarks.set(owner.key, { choices, position, generation: owner.document.generation(), window: privateKey || staleTail ? undefined : owner.document.retain() });
    if (bookmarks.size > 12) bookmarks.delete(bookmarks.keys().next().value!);
  };
  const restorePosition = () => {
    const owner = current(), viewport = scroll.viewport();
    if (!owner?.prepared || owner.restored || !viewport) return false;
    const position = bookmarks.get(owner.key)?.position;
    const anchor = position?.kind === 'history' ? position : owner.initialAnchor && { key: owner.initialAnchor, offset: 16 };
    if (!anchor) return false;
    const row = viewport.querySelector<HTMLElement>(`[data-flower-reading-node="${CSS.escape(readingIdentity(anchor.key))}"]`);
    if (!row || !row.getBoundingClientRect().height) return false;
    owner.restored = true;
    scroll.stopFollowing(); scroll.restoreReadingAnchor(row, viewport.getBoundingClientRect().top + anchor.offset, 'content');
    return true;
  };
  const open = async () => {
    const owner = current();
    if (!owner || owner.preparing) return;
    owner.setFailure(undefined);
    if (owner.prepared) return synchronize(owner);
    if (!owner.opening && !owner.document.ready()) return;
    if (privateKey && owner.opening && owner.opening.generation !== bookmarks.get(owner.key)?.generation) bookmarks.delete(owner.key);
    const bookmark = bookmarks.get(owner.key);
    owner.preparing = true;
    try {
      const interrupted = owner.interruptedTurn;
      if (!owner.document.ready() && owner.opening) {
        const process = interrupted && { kind: 'process' as const, id: interrupted.execution.turn_id };
        if (interrupted && process && bookmark?.position.kind !== 'history' && !bookmark?.choices.collapsed.includes(readingIdentity(process))) {
          await owner.document.openInterrupted(owner.opening, interrupted.execution, interrupted.assistantID);
          if (current() !== owner) return;
          if (interrupted.assistantID) owner.initialAnchor = { kind: 'item', id: interrupted.assistantID };
        } else owner.document.acceptOpening(owner.opening);
      }
      owner.opening = undefined;
      const target = bookmark?.position.kind === 'history' ? bookmark.position.key : undefined;
      if (target && !owner.document.rows(readingRoot).some(row => readingIdentity(row.key) === readingIdentity(target))) {
        await owner.document.reveal(target, owner.api.locate);
      }
      if (current() !== owner) return;
      if (bookmark) await owner.document.restoreChoices(bookmark.choices);
      if (current() !== owner) return;
      owner.prepared = true; notify(value => value + 1);
    }
    catch (error) { if (current() === owner) owner.setFailure(error); }
    finally { owner.preparing = false; }
  };
  const publish = (publication: ThreadReadingPublication | undefined, live: boolean) => {
    if (!publication) return;
    const owner = current();
    if (!owner || owner.threadID !== publication.threadID) return;
    const { opening, leaf } = publication;
    const page = opening?.window?.reading_page;
    if (opening && page) {
      if (page.thread_id !== owner.threadID || page.generation < owner.document.generation()) return;
      if (!owner.prepared) {
        owner.opening = page;
        owner.interruptedTurn = interruptedOpeningTurn(page, opening);
        void open();
      } else if (page.generation > owner.document.generation()) {
        owner.setPending(undefined);
        owner.setObserved('');
        owner.document.acceptOpening(page);
        owner.setFailure(undefined);
      } else if (untrack(owner.failure)) {
        owner.setFailure(undefined);
        owner.setObserved('');
      }
    }
    if (!leaf || untrack(owner.observed) === leaf) {
      if (page && untrack(owner.pending) === 'opening') owner.setPending(undefined);
      else if (!page && publication.changed && !untrack(owner.pending)) owner.setPending('opening');
      return;
    }
    owner.setObserved(leaf);
    if (owner.prepared && invalidReadingBoundary(untrack(owner.failure))) owner.setFailure(undefined);
    const authorizedPage = page?.leaf_id === leaf ? page : undefined;
    if (authorizedPage) owner.document.cancelRefresh();
    const pending = untrack(owner.pending);
    owner.setPending({ leaf, live, page: authorizedPage, stillRetired: pending && pending !== 'opening' ? pending.stillRetired : undefined });
    void synchronize(owner);
  };
  async function synchronize(owner: NonNullable<ReturnType<typeof current>>) {
    if (!owner.prepared || owner.refreshing || untrack(owner.failure)) return;
    owner.refreshing = true;
    try {
      let superseded: string | undefined;
      while (current() === owner && owner.document.canRefresh()) {
        const expected = untrack(owner.pending);
        if (!expected || expected === 'opening') return;
        if (expected.leaf === owner.document.leaf() && !expected.stillRetired?.()) { owner.setPending(undefined); return; }
        let result;
        try {
          result = await owner.document.refresh(scroll.followingLatest(), activeExecution(owner.threadID), expected.page, expected.live);
        } catch (error) {
          if (owner.pending() !== expected && invalidReadingBoundary(error)) continue;
          throw error;
        }
        if (current() !== owner) return;
        if (owner.pending() !== expected || result === false) continue;
        if (result === true) {
          if (expected.stillRetired?.()) throw new Error('Reading page retained the retired answer.');
          owner.setPending(undefined);
          return;
        }
        if (result.from === superseded) throw new Error('Reading pages returned a superseded journal leaf.');
        superseded = result.from;
        owner.setPending({ leaf: result.to, live: expected.live, stillRetired: expected.stillRetired });
      }
    } catch (error) { if (current() === owner) owner.setFailure(error); }
    finally { owner.refreshing = false; }
  }
  createEffect(() => {
    revision();
    const owner = current();
    if (!owner) return;
    queueMicrotask(() => { if (owner === current()) scroll.flushLayout(false); });
    untrack(() => void synchronize(owner));
  });
  const reveal = async (key: ReadingKey) => {
    const owner = current();
    if (!owner) return false;
    owner.setLatestRetry(undefined);
    await owner.document.reveal(key, owner.api.locate);
    if (owner !== current()) return false;
    const viewport = scroll.viewport();
    const target = viewport?.querySelector<HTMLElement>(`[data-flower-reading-node="${CSS.escape(readingIdentity(key))}"]`);
    if (!target || !viewport) return false;
    scroll.stopFollowing();
    owner.restored = true;
    scroll.restoreReadingAnchor(target, viewport.getBoundingClientRect().top, 'content');
    return true;
  };
  const latest = async (motion: FlowerTailScrollOptions, requested?: () => boolean) => {
    const owner = current();
    if (requested && !requested()) return;
    owner?.setLatestRetry(undefined);
    // Record the destination before loading so a switch cannot bookmark the
    // outgoing history row. An edit already owns its replacement ticket.
    if (owner) owner.restored = true;
    const ticket = !requested && !scroll.followingLatest() ? scroll.deferReturn(motion) : undefined;
    const active = requested ?? ticket?.current;
    const moved = scroll.userInterruptionRevision();
    const stillRequested = () => current() === owner && moved === scroll.userInterruptionRevision() && (!active || active());
    try {
      if (owner) await owner.document.latest(activeExecution(owner.threadID), stillRequested);
      if (stillRequested()) scroll.scrollToBottom(motion, active && stillRequested);
    } catch (error) {
      if (!owner || !stillRequested() || error instanceof DOMException && error.name === 'AbortError') return;
      owner.setLatestRetry(() => () => {
        if (stillRequested()) void latest(motion, active);
        else owner.setLatestRetry(undefined);
      });
    }
  };
  const hasWindow = (id: string) => Boolean(endpoint && endpoint === transport() && scope === authority() && bookmarks.get(id)?.window);
  return { current, revision, failure, open, latest, publish, reveal, remember, restorePosition, hasWindow, forget: (id: string) => bookmarks.delete(id) };
}
