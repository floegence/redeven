import { createEffect, createMemo, createSignal, onCleanup, untrack, type Accessor } from 'solid-js';
import { readingIdentity, readingRoot, createFlowerReadingDocument, type FlowerReadingTransport, type ReadingChoices, type ReadingExecution, type ReadingKey, type ReadingPage } from './flowerReadingDocument';
import type { FlowerScrollTailController, FlowerTailScrollOptions } from './flowerScrollTail';
import type { FlowerRuntimeCurrentView, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';

export function activeFlowerReadingExecution(thread?: FlowerThreadSnapshot) {
  return thread?.active_run_id && thread.active_run_id === thread.current_execution?.run_id ? thread.current_execution : undefined;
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
  const rect = row.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
  return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom;
}

export function createFlowerReadingSession(thread: Accessor<string>, transport: Accessor<FlowerReadingTransport | undefined>, scroll: FlowerScrollTailController, authority: Accessor<unknown>, activeExecution: (threadID: string) => ReadingExecution | undefined, privateKey?: (threadID: string) => string) {
  const [revision, notify] = createSignal(0);
  const [failure, setFailure] = createSignal<unknown>();
  const bookmarks = new Map<string, { generation: number; window?: ReturnType<ReturnType<typeof createFlowerReadingDocument>['retain']>; choices: ReadingChoices; anchor?: { key: ReadingKey; offset: number } }>();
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
    const document = createFlowerReadingDocument(threadID, (request, signal) => api.page(threadID, request, signal),
      () => { if (!retired) notify(value => value + 1); }, key => protectedNode(scroll.viewport(), key), () => scroll.preserveLayoutAnchor(), saved);
    onCleanup(() => { retired = true; document.dispose(); });
    setFailure(undefined);
    return { threadID, key, document, api, opening: undefined as ReadingPage | undefined, interruptedTurn: undefined as ReturnType<typeof interruptedOpeningTurn>, initialAnchor: undefined as ReadingKey | undefined,
      preparing: false, observed, setObserved, pending: '', live: false, refreshing: false, restored: false, prepared: Boolean(saved) };
  });
  const remember = () => {
    const owner = current(), viewport = scroll.viewport();
    if (!owner || !owner.prepared) return;
    const choices = owner.document.choices();
    let anchor: { key: ReadingKey; offset: number } | undefined;
    if (viewport && !scroll.followingLatest()) {
      const bounds = viewport.getBoundingClientRect();
      const row = [...viewport.querySelectorAll<HTMLElement>('[data-flower-reading-node]')].find(element => {
        const rect = element.getBoundingClientRect(); return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom && !element.querySelector('[data-flower-reading-node]');
      });
      if (row) {
        const [kind, id] = JSON.parse(row.dataset.flowerReadingNode!) as [ReadingKey['kind'], string];
        anchor = { key: { kind, id }, offset: row.getBoundingClientRect().top - bounds.top };
      }
    }
    bookmarks.delete(owner.key);
    bookmarks.set(owner.key, { choices, anchor, generation: owner.document.generation(), window: privateKey ? undefined : owner.document.retain() });
    if (bookmarks.size > 12) bookmarks.delete(bookmarks.keys().next().value!);
  };
  const restorePosition = () => {
    const owner = current(), viewport = scroll.viewport(), anchor = owner && (bookmarks.get(owner.key)?.anchor ?? (owner.initialAnchor && { key: owner.initialAnchor, offset: 16 }));
    if (!owner?.prepared || owner.restored || !viewport || !anchor) return false;
    const row = viewport.querySelector<HTMLElement>(`[data-flower-reading-node="${CSS.escape(readingIdentity(anchor.key))}"]`);
    if (!row || !row.getBoundingClientRect().height) return false;
    owner.restored = true;
    scroll.stopFollowing(); scroll.restoreReadingAnchor(row, viewport.getBoundingClientRect().top + anchor.offset, 'content');
    return true;
  };
  const open = async () => {
    const owner = current(); setFailure(undefined);
    if (!owner || owner.preparing) return;
    if (owner.prepared) return synchronize(owner);
    if (!owner.opening && !owner.document.ready()) return;
    if (privateKey && owner.opening && owner.opening.generation !== bookmarks.get(owner.key)?.generation) bookmarks.delete(owner.key);
    const bookmark = bookmarks.get(owner.key);
    owner.preparing = true;
    try {
      const interrupted = owner.interruptedTurn;
      if (!owner.document.ready() && owner.opening) {
        const process = interrupted && { kind: 'process' as const, id: interrupted.execution.turn_id };
        if (interrupted && process && !bookmark?.anchor && !bookmark?.choices.collapsed.includes(readingIdentity(process))) {
          await owner.document.openInterrupted(owner.opening, interrupted.execution, interrupted.assistantID);
          if (current() !== owner) return;
          if (interrupted.assistantID) owner.initialAnchor = { kind: 'item', id: interrupted.assistantID };
        } else owner.document.acceptOpening(owner.opening);
      }
      owner.opening = undefined;
      const target = bookmark?.anchor?.key;
      if (target && !owner.document.rows(readingRoot).some(row => readingIdentity(row.key) === readingIdentity(target))) {
        await owner.document.reveal(target, owner.api.locate);
      }
      if (current() !== owner) return;
      if (bookmark) await owner.document.restoreChoices(bookmark.choices);
      if (current() !== owner) return;
      owner.prepared = true; notify(value => value + 1);
    }
    catch (error) { if (current() === owner) setFailure(error); }
    finally { owner.preparing = false; }
  };
  const acceptOpening = (page: ReadingPage, snapshot: FlowerRuntimeCurrentView) => {
    const owner = current();
    if (!owner || owner.threadID !== page.thread_id) return;
    if (owner.prepared) {
      if (page.generation > owner.document.generation()) {
        owner.document.acceptOpening(page);
        setFailure(undefined);
        owner.setObserved(''); owner.pending = ''; owner.opening = undefined;
        return;
      }
      owner.opening = page.leaf_id !== owner.document.leaf() ? page : undefined;
      return;
    }
    owner.opening = page;
    owner.interruptedTurn = interruptedOpeningTurn(page, snapshot);
    if (!owner.prepared) void open();
  };
  async function synchronize(owner: NonNullable<ReturnType<typeof current>>) {
    if (untrack(failure) || owner.refreshing || !owner.pending || !owner.document.ready()) return;
    if (owner.pending === owner.document.leaf()) { owner.pending = ''; return; }
    owner.refreshing = true;
    try {
      let superseded: string | undefined;
      while (current() === owner && owner.pending && owner.document.canRefresh()) {
        const expected = owner.pending;
        const opening = owner.opening?.leaf_id === expected ? owner.opening : undefined;
        if (opening) owner.opening = undefined;
        const result = await owner.document.refresh(scroll.followingLatest(), activeExecution(owner.threadID), opening, owner.live);
        if (current() !== owner) return;
        if (owner.pending !== expected) {
          if (owner.pending === owner.document.leaf()) owner.pending = '';
          continue;
        }
        if (result === false) continue;
        if (result === true) { owner.pending = ''; return; }
        if (result.from === superseded) throw new Error('Reading pages returned a superseded journal leaf.');
        superseded = result.from;
        owner.pending = result.to;
      }
    } catch (error) { if (current() === owner) setFailure(error); }
    finally { owner.refreshing = false; }
  }
  const observe = (id: string, leaf: string | undefined, live = false) => {
    const owner = current();
    if (!leaf || !owner || owner.threadID !== id || owner.observed() === leaf) return;
    owner.pending = leaf; owner.live = live; owner.setObserved(leaf);
    void synchronize(owner);
  };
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
    await owner.document.reveal(key, owner.api.locate);
    if (owner !== current()) return false;
    const viewport = scroll.viewport();
    const target = viewport?.querySelector<HTMLElement>(`[data-flower-reading-node="${CSS.escape(readingIdentity(key))}"]`);
    if (!target || !viewport) return false;
    scroll.stopFollowing();
    viewport.scrollTop += target.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    scroll.preserveLayoutAnchor(target);
    return true;
  };
  const latest = async (motion: FlowerTailScrollOptions, failed: (error: unknown) => void) => {
    const owner = current();
    const moved = scroll.userInterruptionRevision();
    const stillRequested = () => current() === owner && moved === scroll.userInterruptionRevision();
    try {
      if (owner) await owner.document.latest(activeExecution(owner.threadID), stillRequested);
      if (stillRequested()) scroll.scrollToBottom(motion);
    } catch (error) { if (current() === owner && !(error instanceof DOMException && error.name === 'AbortError')) failed(error); }
  };
  const hasWindow = (id: string) => Boolean(endpoint && endpoint === transport() && scope === authority() && bookmarks.get(id)?.window);
  return { current, revision, failure, open, latest, acceptOpening, reveal, observe, remember, restorePosition, hasWindow, forget: (id: string) => bookmarks.delete(id) };
}
