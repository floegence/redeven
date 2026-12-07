import '../index.css';
import './flower-feature.css';
import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread } from './FlowerSurface.navigation.testHarness';
import { fixtureChunk, liveStream, publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it.each(['tool', 'completed', 'body', 'long body', 'withdrawn', 'new run', 'retry'] as const)('keeps assistant prose continuous through a %s delta', async boundary => {
  await page.viewport(1000, 800);
  const seed = thread({ thread_id: 'publication', messages: [] });
  const sentinel = 'Checking the query plan.';
  const text = boundary === 'long body' ? 'Prior paragraph. '.repeat(1200) + '\n\n' + sentinel : sentinel;
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-06T18:00:00Z' };
  const draft = { id: 'answer', kind: 'assistant' as const, ordinal: 1, live: true, text, turn_id: 'turn', run_id: 'run' };
  const deferredBody = boundary === 'body' || boundary === 'long body';
  const finished = boundary === 'completed' || deferredBody;
  const published = publishedItem({ ...draft, canonical_ordinal: 2, body: deferredBody ? { field: 'content', bytes: text.length, preview_bytes: 0, source_id: draft.id } : undefined }, finished);
  const gate = deferred<void>(), read = deferred<void>(), bodyGate = deferred<void>(), bodyRead = deferred<void>();
  let advanced = false, subscription: number | undefined;
  const history = () => publishedTranscript(seed, finished && advanced ? [process, published] : [process], 0, {
    leaf: advanced ? 'published' : 'opening', current: { view_version: advanced ? 2 : 1, turn_id: 'turn', run_id: 'run', items: advanced ? [] : [draft],
      ...(finished && advanced ? { activity: 'idle', last_outcome: 'completed' } : { activity: 'active', run_progress: { phase: 'streaming' } }) },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } },
    children: new Map([['turn', advanced && !finished ? [published] : []]]),
    beforeRead: async () => { if (advanced) { read.resolve(); await gate.promise; } },
  });
  const baseline = (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(baseline);
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) subscription = request.reading_revision; return history().loadHistory(id, request, signal); },
    loadHistoryBody: async (id, request) => { bodyRead.resolve(); await bodyGate.promise; return fixtureChunk(id, request, text); },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '740px';
  const count = () => [...root.querySelectorAll<HTMLElement>('[data-flower-message-id="answer"] p')].filter(element => {
    const rect = element.getBoundingClientRect(), bounds = element.closest('.flower-chat-transcript')?.getBoundingClientRect();
    return element.innerText === sentinel && rect.height > 0 && bounds && rect.bottom > bounds.top && rect.top < bounds.bottom;
  }).length;
  await expect.poll(count).toBe(1);
  const frames: number[] = [];
  let frame = requestAnimationFrame(function sample() { frames.push(count()); frame = requestAnimationFrame(sample); });
  try {
    advanced = boundary !== 'withdrawn';
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: subscription, update: {
      thread_id: seed.thread_id, turn_id: 'turn', run_id: boundary === 'new run' ? 'next' : 'run', base_version: 1, view_version: 2, reading_leaf: advanced ? 'published' : 'opening',
      facts: finished ? { activity: 'idle', last_outcome: 'completed', queue_count: 0 } : { activity: 'active', queue_count: 0, run_progress: boundary === 'retry'
        ? { phase: 'retrying', retry: { retry: 1, max_retries: 2, next_attempt_at: '2026-12-06T18:01:00Z', reason: 'transient', replaced_attempt_epoch: 1 } }
        : { phase: 'tool_execution' } },
      items: [{ kind: 'remove', item_id: draft.id }],
    } });
    if (!advanced || boundary === 'new run' || boundary === 'retry') { await expect.poll(count).toBe(0); return; }
    await read.promise;
    await paint(); await paint();
    gate.resolve();
    if (deferredBody) { await bodyRead.promise; await paint(); await paint(); bodyGate.resolve(); }
    await expect.poll(() => root.querySelector('[data-flower-reading-item="answer"] p:last-of-type') && count()).toBe(1);
    expect([...root.querySelectorAll('[data-flower-reading-item="answer"] p')].at(-1)?.textContent).toBe(sentinel);
    await paint(); await paint();
    expect(new Set(frames)).toEqual(new Set([1]));
  } finally { gate.resolve(); bodyGate.resolve(); cancelAnimationFrame(frame); }
});
