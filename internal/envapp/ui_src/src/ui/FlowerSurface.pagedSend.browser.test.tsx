import '../index.css';
import './flower-feature.css';
import { expect, it, vi } from 'vitest';
import { commands, userEvent } from 'vitest/browser';
import type { FlowerSurfaceAdapter, FlowerTurnLaunchReceipt } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { fixtureChunk, liveStream, publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const nextPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it.each([
  { reading: false, lines: 1 }, { reading: true, lines: 1 }, { reading: false, lines: 5 },
])('keeps the visible paragraph stable through Enter and short reply settlement (reading=$reading, lines=$lines)', async ({ reading, lines }) => {
  const message = Array(lines).fill('Hello').join('\n');
  const seed = thread({ thread_id: 'ordinary-enter', updated_at_ms: Date.parse('2026-12-07T16:28:17Z'), messages: [] });
  const roots: ReadingNode[] = Array.from({ length: 24 }, (_, index) => publishedItem({ id: `old-${index}`, kind: 'assistant', ordinal: index + 1, canonical_ordinal: index + 1, text: `Earlier answer ${index}` }, true));
  const receipt = deferred<FlowerTurnLaunchReceipt>();
  const submit = vi.fn<FlowerSurfaceAdapter['launchTurn']>(() => receipt.promise);
  const execution = { turn_id: 'new-turn', run_id: 'new-run' };
  const answer = { ...execution, id: 'short-answer', kind: 'assistant' as const, ordinal: 26, canonical_ordinal: 26, text: 'Hello!' };
  const started = '2026-12-07T16:28:17Z';
  let revision: number | undefined, stage = 0;
  const history = () => publishedTranscript(seed, roots, 0, { leaf: `leaf-${stage}`, current: { view_version: stage + 1,
    ...(stage ? { ...execution, activity: stage === 3 ? 'idle' : 'active', ...(stage === 3 ? { last_outcome: 'completed' } : { run_progress: { phase: stage === 1 ? 'preparing' : 'streaming' } }) } : {}),
    items: stage === 2 ? [{ ...answer, live: true }] : [] }, turns: { 'new-turn': { run_id: execution.run_id, started_at: started, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      ...(stage === 3 ? { ended_at: started, outcome: 'completed' } : {}) } }, children: new Map([['new-turn', []]]) });
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(await snapshot());
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'enter', baseline_complete: true, summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], launchTurn: submit, connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) revision = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '750px';
  await expect.poll(() => Boolean(root.querySelector('[data-flower-message-id="old-21"]'))).toBe(true);
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const publish = async () => {
    stage++;
    const current = await snapshot();
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: revision });
  };
  await document.fonts.ready;
  await waitFor(() => viewport.scrollTop > 100 && Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop) <= 1);
  const visibleMessage = () => {
    const bounds = viewport.getBoundingClientRect();
    const message = [...viewport.querySelectorAll<HTMLElement>('[data-flower-message-id]')].find(element => {
      const rect = element.getBoundingClientRect();
      return rect.height > 0 && rect.top >= (bounds.top + bounds.bottom) / 2 && rect.bottom < bounds.bottom;
    });
    if (!message) throw new Error('Expected a visible paragraph');
    return message;
  };
  let anchor = visibleMessage();
  const screenY = () => anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  const positions: number[] = [];
  let frame = 0;
  const gaps: number[] = [];
  const opacities: number[] = [];
  const previous = viewport.querySelector<HTMLElement>('[data-flower-message-id="old-23"]')!;
  const sample = () => {
    positions.push(screenY());
    const bubble = viewport.querySelector<HTMLElement>('.flower-message-bubble-user');
    if (bubble) {
      gaps.push(bubble.getBoundingClientRect().top - previous.getBoundingClientRect().bottom);
      opacities.push(Number(getComputedStyle(bubble).opacity));
    }
    frame = requestAnimationFrame(sample);
  };
  try {
    const editor = root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    await userEvent.fill(editor, message);
    if (lines > 1) {
      await waitFor(() => editor.clientHeight > 90 && !root.querySelector('[data-flower-composer-motion]')
        && Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop) <= 1);
      anchor = visibleMessage();
    }
    if (!reading) sample();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => submit.mock.calls.length === 1);
    const request = submit.mock.calls[0][0];
    expect(request.submission_mode).toBe('steer');
    expect(root.querySelector('[data-flower-pending-message]')).not.toBeNull();
    await nextPaint(); await nextPaint();
    if (reading) {
      const start = viewport.scrollTop;
      await (commands as unknown as { wheelScrollRegion(options: object): Promise<void> }).wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -200, preserveScroll: true });
      await waitFor(() => viewport.scrollTop < start - 100);
      anchor = visibleMessage();
      sample();
    }
    receipt.resolve({ client_request_id: request.client_request_id, thread_id: seed.thread_id });
    roots.push(publishedItem({ ...execution, id: `user:${request.client_request_id}`, kind: 'user', ordinal: 25, canonical_ordinal: 25, text: message }),
      { ...execution, key: { kind: 'process', id: execution.turn_id }, revision: 1, created_at: started });
    await publish();
    await waitFor(() => Boolean(root.querySelector('[data-flower-reading-node][data-flower-turn-id="new-turn"][hidden]')));
    expect(root.querySelector('[data-flower-turn-header="new-turn"]')).toBeNull();
    await publish();
    const rendered = () => root.querySelector<HTMLElement>('[data-flower-message-id="short-answer"]');
    await waitFor(() => rendered()?.textContent?.includes(answer.text) === true);
    if (!reading) await waitFor(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1);
    roots.splice(-1, 1, publishedItem(answer, true));
    await publish();
    await waitFor(() => Boolean(root.querySelector('[data-flower-reading-node] [data-flower-message-id="short-answer"]')) && !root.querySelector('[data-flower-turn-header="new-turn"]'));
    for (let index = 0; index < 8; index++) await nextPaint();
    expect(anchor.isConnected).toBe(true);
    expect(positions.length).toBeGreaterThan(4);
    if (!reading) {
      const bottomGap = viewport.getBoundingClientRect().bottom - rendered()!.getBoundingClientRect().bottom;
      expect(bottomGap).toBeLessThan(110);
      expect(gaps.length).toBeGreaterThan(3);
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
      for (let index = 1; index < positions.length; index++) {
        expect(positions[index - 1] - positions[index]).toBeLessThanOrEqual(32);
      }
      for (let index = 1; index < opacities.length; index++) {
        expect(opacities[index]).toBeGreaterThanOrEqual(opacities[index - 1] - 0.001);
      }
    }
    let minimum = positions[0];
    for (const position of positions) {
      expect(reading ? Math.abs(position - positions[0]) : position - minimum, JSON.stringify(positions)).toBeLessThanOrEqual(1);
      minimum = Math.min(minimum, position);
    }
  } finally { cancelAnimationFrame(frame); }
});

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
