import '../index.css';
import './flower-feature.css';
import { expect, it, vi } from 'vitest';
import type { FlowerSurfaceAdapter, FlowerTurnLaunchReceipt } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { fixtureChunk, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const nextPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it.each(['receipt-first', 'page-first', 'separate-page', 'scoped-steering-first', 'deferred-body', 'new-thread', 'new-thread-page-first', 'reconnect'])('renders each send exactly once with paged history (%s)', async order => {
  const newThread = order.startsWith('new-thread');
  const steering = order === 'scoped-steering-first';
  const delayedPage = order === 'separate-page' || steering;
  const requestKey = (id: string) => steering ? `scoped-${id}` : id;
  const canonicalID = (id: string) => `${steering ? 'steer' : 'user'}:${requestKey(id)}`;
  const text = 'Repeat this request';
  const seed = thread({ thread_id: `paged-send-${order}`, messages: [] });
  const receipt = deferred<FlowerTurnLaunchReceipt>();
  const publication = deferred<void>();
  const entered = deferred<void>();
  const readStarted = deferred<void>();
  const releaseRead = deferred<void>();
  const send = vi.fn<FlowerSurfaceAdapter['launchTurn']>(() => receipt.promise);
  const user = (id: string, ordinal: number): ReadingNode => ({ key: { kind: 'item', id }, created_at: '2026-11-29T19:17:00Z',
    turn_id: `turn-${ordinal}`, run_id: `run-${ordinal}`, revision: 1, item: { kind: id.startsWith('steer:') ? 'steering' : 'user', canonical_ordinal: ordinal,
      ...(order === 'deferred-body' && id !== 'user:previous' ? { body: { field: 'content', source_id: id, bytes: text.length, preview_bytes: 0 } } : { text }) } });
  const rows = newThread ? [] : [user('user:previous', 1)];
  let readingRevision: number | undefined;
  let connections = 0;
  const history = () => {
    const latest = rows.at(-1);
    const admitted = latest && latest.key.id !== 'user:previous' ? latest : undefined;
    const turnID = admitted?.turn_id;
    const runID = admitted?.run_id;
    const roots: ReadingNode[] = rows.map(row => ({ ...row }));
    if (admitted && turnID && runID) roots.push({ key: { kind: 'process', id: turnID }, turn_id: turnID, run_id: runID, created_at: admitted.created_at, revision: 1 });
    return publishedTranscript(seed, roots, 0, { leaf: `leaf-${rows.length}`, current: { view_version: rows.length,
      ...(admitted ? { activity: 'active', turn_id: turnID, run_id: runID, run_progress: { phase: 'preparing' } } : {}) },
      turns: admitted && turnID && runID ? { [turnID]: { run_id: runID, started_at: admitted.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } } : {},
      children: admitted && turnID ? new Map([[turnID, []]]) : undefined });
  };
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), ...history(), listThreads: async () => newThread && !rows.length ? [] : [seed], launchTurn: send,
    canonicalTurnRequestID: (_, id) => requestKey(id),
    loadHistoryBody: async (threadID, request) => {
      readStarted.resolve();
      await releaseRead.promise;
      return fixtureChunk(threadID, request, text);
    },
    resolveStorageGeneration: async () => 'a'.repeat(32), loadHistory: (id, request, signal) => {
      if (request.observer_id) readingRevision = request.reading_revision;
      return history().loadHistory(id, request, signal);
    },
    reading: { ...history().reading, page: async (...args) => {
      if (delayedPage && rows.length > 1) { readStarted.resolve(); await releaseRead.promise; }
      return history().reading.page(...args);
    } },
    async *connectLiveStream({ signal }) {
      const attempt = ++connections;
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: `sender-${attempt}`, summaries: newThread ? [] : [seed] };
      await publication.promise;
      if (order === 'reconnect' && attempt === 1) throw new Error('Connection lost after send');
      const snapshot = await history().loadHistory(seed.thread_id, { reading_tail: true }, signal);
      const window = { ...snapshot.current.window!, reading_page: delayedPage ? undefined : snapshot.current.window?.reading_page };
      const latest = rows.at(-1)!;
      const items = delayedPage ? [{ ...latest.item!, id: latest.key.id, ordinal: rows.length, turn_id: latest.turn_id, run_id: latest.run_id }] : [];
      yield { schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current: { ...snapshot.current, items, window }, window, reading_revision: readingRevision };
      entered.resolve();
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, newThread ? {} : { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  const bubbles = () => [...root.querySelectorAll<HTMLElement>('.flower-chat-transcript [data-flower-message-role="user"]')].filter(element =>
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  const invalidFrames: string[][] = [];
  let targetIDs: ReadonlySet<string> | undefined;
  let frame: number;
  const sample = () => {
    if (targetIDs) {
      const target = bubbles().filter(element => targetIDs!.has(element.dataset.flowerMessageId!));
      const row = target[0];
      const bounds = row?.getBoundingClientRect();
      const viewport = row?.closest('.flower-chat-transcript')?.getBoundingClientRect();
      if (target.length !== 1 || !row.innerText.includes(text) || !bounds || !viewport || bounds.bottom <= viewport.top || bounds.top >= viewport.bottom) {
        invalidFrames.push(target.map(element => element.dataset.flowerMessageId!));
      }
    }
    frame = requestAnimationFrame(sample);
  };
  frame = requestAnimationFrame(sample);
  try {
    const initialCount = rows.length;
    await waitFor(() => bubbles().length === initialCount && Boolean(root.querySelector('.flower-composer textarea')));
    const editor = root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    editor.value = text; editor.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-flower-primary-action="send"]')!.click();
    await Promise.resolve();
    const pending = root.querySelector<HTMLElement>('.flower-chat-transcript [data-flower-pending-message]');
    const id = pending?.dataset.flowerPendingMessage;
    if (!id) throw new Error('Submission must immediately appear in the transcript');
    targetIDs = new Set([`user:${id}`, canonicalID(id)]);
    await waitFor(() => send.mock.calls.length === 1 && bubbles().length === initialCount + 1);
    expect(send.mock.calls[0][0].client_request_id).toBe(id);
    const ack = () => receipt.resolve({ client_request_id: id, thread_id: seed.thread_id });
    if (newThread) expect(send.mock.calls[0][0].thread_id).toBeFalsy();
    const lateReceipt = order.endsWith('page-first') || steering;
    if (!lateReceipt) { ack(); await waitFor(() => !!root.querySelector('[data-flower-pending-message]')?.textContent?.includes('Received, syncing')); }
    rows.push(user(canonicalID(id), initialCount + 1)); publication.resolve();
    if (order === 'reconnect') await waitFor(() => connections === 2, 5000);
    await entered.promise;
    if (delayedPage || order === 'deferred-body') {
      await readStarted.promise;
      await nextPaint(); await nextPaint();
      expect(bubbles().filter(element => element.dataset.flowerMessageId !== 'user:previous')).toHaveLength(1);
      releaseRead.resolve();
    }
    await waitFor(() => !!root.querySelector(`[data-flower-reading-node] [data-flower-message-id="${canonicalID(id)}"]`));
    expect(bubbles().map(element => element.dataset.flowerMessageId)).toEqual(rows.map(row => row.key.id));
    expect(root.querySelector('[data-flower-pending-message]')).toBeNull();
    if (lateReceipt) ack();
    await nextPaint(); await nextPaint();
    expect(bubbles()).toHaveLength(initialCount + 1);
    expect(invalidFrames).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
  } finally { cancelAnimationFrame(frame); releaseRead.resolve(); publication.resolve(); }
});
