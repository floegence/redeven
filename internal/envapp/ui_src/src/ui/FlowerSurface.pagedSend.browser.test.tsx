import '../index.css';
import './flower-feature.css';
import { expect, it, vi } from 'vitest';
import type { FlowerSurfaceAdapter, FlowerTurnLaunchReceipt } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

it.each(['receipt-first', 'page-first', 'separate-page', 'new-thread', 'reconnect'])('renders each send exactly once with paged history (%s)', async order => {
  const newThread = order === 'new-thread';
  const seed = thread({ thread_id: `paged-send-${order}`, messages: [] });
  const receipt = deferred<FlowerTurnLaunchReceipt>();
  const publication = deferred<void>();
  const entered = deferred<void>();
  const send = vi.fn<FlowerSurfaceAdapter['launchTurn']>(() => receipt.promise);
  const user = (id: string, ordinal: number): ReadingNode => ({ key: { kind: 'item', id: `user:${id}` }, created_at: '2026-11-29T19:17:00Z',
    turn_id: `turn-${ordinal}`, run_id: `run-${ordinal}`, revision: 1, item: { kind: 'user', canonical_ordinal: ordinal, text: 'hi' } });
  const rows = newThread ? [] : [user('previous', 1)];
  let readingRevision: number | undefined;
  let connections = 0;
  const history = () => {
    const latest = rows.at(-1);
    const admitted = latest && latest.key.id !== 'user:previous' ? latest : undefined;
    const turnID = admitted?.turn_id;
    const runID = admitted?.run_id;
    const roots: ReadingNode[] = rows.filter(row => row !== admitted).map(({ turn_id, run_id, ...row }) => row);
    if (admitted && turnID && runID) roots.push({ key: { kind: 'process', id: turnID }, turn_id: turnID, run_id: runID, created_at: admitted.created_at, revision: 1 });
    return publishedTranscript(seed, roots, 0, { leaf: `leaf-${rows.length}`, current: { view_version: rows.length,
      ...(admitted ? { activity: 'active', turn_id: turnID, run_id: runID, run_progress: { phase: 'preparing' } } : {}) },
      turns: admitted && turnID && runID ? { [turnID]: { run_id: runID, started_at: admitted.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } } : {},
      children: admitted && turnID ? new Map([[turnID, [admitted]]]) : undefined });
  };
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), ...history(), listThreads: async () => newThread && !rows.length ? [] : [seed], launchTurn: send,
    resolveStorageGeneration: async () => 'a'.repeat(32), loadHistory: (id, request, signal) => {
      if (request.observer_id) readingRevision = request.reading_revision;
      return history().loadHistory(id, request, signal);
    },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) },
    async *connectLiveStream({ signal }) {
      const attempt = ++connections;
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: `sender-${attempt}`, summaries: newThread ? [] : [seed] };
      await publication.promise;
      if (order === 'reconnect' && attempt === 1) throw new Error('Connection lost after send');
      const snapshot = await history().loadHistory(seed.thread_id, { reading_tail: true }, signal);
      const window = { ...snapshot.current.window!, reading_page: order === 'separate-page' ? undefined : snapshot.current.window?.reading_page };
      yield { schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current: { ...snapshot.current, window }, window, reading_revision: readingRevision };
      entered.resolve();
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, newThread ? {} : { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  const bubbles = () => [...root.querySelectorAll<HTMLElement>('[data-flower-message-id]')].filter(element => element.checkVisibility() && element.dataset.flowerMessageId?.startsWith('user:'));
  const duplicateFrames: string[][] = [];
  let frame: number;
  const sample = () => {
    const keys = bubbles().map(element => element.dataset.flowerMessageId!);
    if (new Set(keys).size < keys.length) duplicateFrames.push(keys);
    frame = requestAnimationFrame(sample);
  };
  frame = requestAnimationFrame(sample);
  try {
    const initialCount = rows.length;
    await waitFor(() => bubbles().length === initialCount && Boolean(root.querySelector('.flower-composer textarea')));
    const editor = root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    editor.value = 'hi'; editor.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-flower-primary-action="send"]')!.click();
    await waitFor(() => send.mock.calls.length === 1 && bubbles().length === initialCount + 1);
    const id = send.mock.calls[0][0].client_request_id;
    const ack = () => receipt.resolve({ client_request_id: id, thread_id: seed.thread_id });
    if (newThread) expect(send.mock.calls[0][0].thread_id).toBeFalsy();
    if (order !== 'page-first') { ack(); await waitFor(() => !!root.querySelector('[data-flower-pending-message]')?.textContent?.includes('Received, syncing')); }
    rows.push(user(id, initialCount + 1)); publication.resolve();
    if (order === 'reconnect') await waitFor(() => connections === 2, 5000);
    await entered.promise;
    await waitFor(() => !!root.querySelector(`[data-flower-reading-node] [data-flower-message-id="user:${id}"]`));
    expect(bubbles().map(element => element.dataset.flowerMessageId)).toEqual(rows.map(row => row.key.id));
    expect(root.querySelector('[data-flower-pending-message]')).toBeNull();
    if (order === 'page-first') ack();
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(bubbles()).toHaveLength(initialCount + 1);
    expect(duplicateFrames).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
  } finally { cancelAnimationFrame(frame); publication.resolve(); }
});
