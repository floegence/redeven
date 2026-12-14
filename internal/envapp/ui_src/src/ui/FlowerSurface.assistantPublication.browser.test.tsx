import '../index.css';
import './flower-feature.css';
import { expect, it, onTestFinished } from 'vitest';
import { commands, page } from 'vitest/browser';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread } from './FlowerSurface.navigation.testHarness';
import { fixtureChunk, liveStream, publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it.each([
  { width: 1200, transport: 'delta', long: false }, { width: 390, transport: 'delta', long: false },
  { width: 1200, transport: 'snapshot', long: true }, { width: 390, transport: 'snapshot', long: false },
])('keeps a direct reply and the preceding question steady through $transport completion at $width pixels', async ({ width, transport, long }) => {
  await page.viewport(width, 900);
  if (transport === 'snapshot' && width === 390) {
    const media = commands as unknown as { emulateMediaPreferences: (input: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: 'no-preference' }));
  }
  const seed = thread({ thread_id: 'direct-reply', updated_at_ms: Date.parse('2026-12-07T18:00:00Z'), messages: [] });
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-07T18:00:00Z' };
  const older = Array.from({ length: 12 }, (_, index) => publishedItem({ id: `earlier-${index}`, kind: 'assistant', ordinal: index + 1, canonical_ordinal: index + 1, text: 'An earlier paragraph. '.repeat(6) }, true));
  const question = publishedItem({ id: 'question', kind: 'user', ordinal: 13, canonical_ordinal: 13, turn_id: 'turn', run_id: 'run', text: 'What makes the design work?' });
  const draft = { id: 'direct', kind: 'assistant' as const, ordinal: 14, live: true, turn_id: 'turn', run_id: 'run',
    text: 'A stable reference.\n\n' + (long ? 'Earlier in the passage. '.repeat(160) + '\n\n' : '') + 'It keeps the current passage easy to follow.' };
  const answer = publishedItem({ ...draft, canonical_ordinal: 14 }, true);
  const reading = deferred<void>(), publish = deferred<void>();
  let finished = false, subscription: number | undefined;
  const history = () => publishedTranscript(seed, [...older, question, finished ? answer : process], 0, {
    leaf: finished ? 'done' : 'working', current: { view_version: finished ? 2 : 1, turn_id: 'turn', run_id: 'run', items: finished ? [] : [draft],
      ...(finished ? { activity: 'idle', last_outcome: 'completed' } : { activity: 'active', run_progress: { phase: 'streaming' } }) },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      ...(finished && { outcome: 'completed', ended_at: process.created_at }) } },
    children: new Map([['turn', []]]), beforeRead: async () => { if (finished) { reading.resolve(); await publish.promise; } },
  });
  const live = liveStream((await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current);
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) subscription = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '680px';
  await expect.poll(() => root.querySelector('[data-flower-message-id="direct"] p')).toBeTruthy();
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const sample = () => {
    const paragraphs = root.querySelectorAll('[data-flower-message-id="direct"] p');
    const last = paragraphs[paragraphs.length - 1]?.getBoundingClientRect();
    return { offset: viewport.scrollTop, question: root.querySelector('[data-flower-reading-item="question"]')!.getBoundingClientRect().top,
      answer: paragraphs[0]?.getBoundingClientRect().top, bottom: last?.bottom, gap: viewport.getBoundingClientRect().bottom - (last?.bottom ?? -Infinity),
      viewportHeight: viewport.clientHeight, scrollHeight: viewport.scrollHeight, tailSpace: viewport.style.getPropertyValue('--flower-reading-tail-space'),
      published: Boolean(root.querySelector('[data-flower-reading-item="direct"] p')), header: Boolean(root.querySelector('[data-flower-turn-header="turn"]')?.getBoundingClientRect().height) };
  };
  await expect.poll(() => viewport.hasAttribute('data-flower-tail-preparing'), { timeout: 5000 }).toBe(false);
  await expect.poll(() => viewport.scrollTop).toBeGreaterThan(0);
  await expect.poll(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
  const frames = [sample()];
  let frame = requestAnimationFrame(function observe() { frames.push(sample()); frame = requestAnimationFrame(observe); });
  try {
    finished = true;
    if (transport === 'delta') {
      live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: subscription, update: {
        thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', base_version: 1, view_version: 2, reading_leaf: 'done',
        facts: { activity: 'idle', last_outcome: 'completed', queue_count: 0 }, items: [{ kind: 'remove', item_id: draft.id }],
      } });
      await reading.promise;
      await paint(); await paint();
    } else {
      const { current } = await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000));
      live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: subscription, current, window: current.window });
    }
    publish.resolve();
    await expect.poll(() => root.querySelector('[data-flower-reading-item="direct"] p')).toBeTruthy();
    await paint(); await paint(); frames.push(sample());
    let maximumReversal = 0;
    for (const field of ['offset', 'question', 'answer', 'bottom'] as const) {
      let highest = -Infinity, reversal = 0;
      for (const frame of frames) {
        const value = frame[field];
        expect(value, `${field} missing during publication`).toBeDefined();
        const forward = field === 'offset' ? value! : -value!;
        highest = Math.max(highest, forward);
        reversal = Math.max(reversal, highest - forward);
      }
      expect.soft(reversal, `${field} reversed in CSS pixels: ${JSON.stringify(frames)}`).toBeLessThanOrEqual(1);
      maximumReversal = Math.max(maximumReversal, reversal);
    }
    const gap = Math.max(...frames.map(point => point.gap));
    console.info('Direct reply completion', { width, transport, frames: frames.length, maximumReversal, gap });
    expect.soft(gap, 'blank area below text').toBeLessThanOrEqual(64);
    expect(frames.some(point => point.header), 'empty process disclosure').toBe(false);
  } finally { publish.resolve(); cancelAnimationFrame(frame); }
});

it.each(['tool', 'tool body', 'completed', 'body', 'long body', 'short draft', 'corrected draft', 'partial tool body', 'withdrawn', 'new run', 'retry'] as const)('keeps assistant prose continuous through a %s delta', async boundary => {
  await page.viewport(1000, 800);
  const seed = thread({ thread_id: 'publication', messages: [] });
  const sentinel = 'Checking the query plan.';
  const changedDraft = boundary === 'short draft' || boundary === 'corrected draft';
  const text = changedDraft || boundary === 'long body' || boundary === 'tool body' || boundary === 'partial tool body' ? 'Prior paragraph. '.repeat(3000) + '\n\n' + sentinel + (boundary === 'short draft' ? '\n\nFinal addition.' : '') : sentinel;
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-06T18:00:00Z' };
  const draftText = boundary === 'short draft' ? text.slice(0, text.indexOf('\n\nFinal addition.')) : boundary === 'corrected draft' ? text.replace('Prior', 'Draft') : text;
  const draft = { id: 'answer', kind: 'assistant' as const, ordinal: 1, live: true, text: draftText, turn_id: 'turn', run_id: 'run' };
  const deferredBody = changedDraft || boundary === 'body' || boundary === 'long body' || boundary === 'tool body' || boundary === 'partial tool body';
  const finished = changedDraft || boundary === 'completed' || boundary === 'body' || boundary === 'long body';
  const published = publishedItem({ ...draft, canonical_ordinal: 2, body: deferredBody ? { field: 'content', bytes: text.length, preview_bytes: 0, source_id: draft.id } : undefined }, finished);
  const partial = boundary === 'partial tool body' ? { ...published, textRange: { start: 0, end: 16 * 1024, extent: text.length, parts: [{ start: 0, text: text.slice(0, 16 * 1024) }] } } : published;
  const gate = deferred<void>(), read = deferred<void>(), bodyGate = deferred<void>(), bodyRead = deferred<void>();
  let advanced = false, subscription: number | undefined;
  const history = () => publishedTranscript(seed, finished && advanced ? [process, published] : [process], 0, {
    leaf: advanced ? 'published' : 'opening', current: { view_version: advanced ? 2 : 1, turn_id: 'turn', run_id: 'run', items: advanced ? [] : [draft],
      ...(finished && advanced ? { activity: 'idle', last_outcome: 'completed' } : { activity: 'active', run_progress: { phase: 'streaming' } }) },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } },
    children: new Map([['turn', advanced && !finished ? [partial] : []]]),
    beforeRead: async () => { if (advanced) { read.resolve(); await gate.promise; } },
  });
  const baseline = (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(baseline);
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const offsets: number[] = [];
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) subscription = request.reading_revision; return history().loadHistory(id, request, signal); },
    loadHistoryBody: async (id, request) => { offsets.push(request.offset_bytes); bodyRead.resolve(); await bodyGate.promise; return fixtureChunk(id, request, text); },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '740px';
  const count = () => [...root.querySelectorAll<HTMLElement>('[data-flower-message-id="answer"] p')].filter(element => {
    const rect = element.getBoundingClientRect(), bounds = element.closest('.flower-chat-transcript')?.getBoundingClientRect();
    return element.innerText === sentinel && rect.height > 0 && bounds && rect.bottom > bounds.top && rect.top < bounds.bottom;
  }).length + Number(Boolean(root.querySelector('[data-flower-reading-item="answer"] [data-flower-passage-text]')?.textContent?.includes(sentinel)));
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
    if (deferredBody) {
      await bodyRead.promise; await paint(); await paint();
      expect([...root.querySelectorAll('[data-flower-reading-item="answer"] p')].at(-1)?.textContent).toBe(sentinel);
      bodyGate.resolve();
    }
    await expect.poll(() => Boolean(root.querySelector('[data-flower-reading-item="answer"] p:last-of-type')) && count() === 1).toBe(true);
    if (deferredBody) {
      await expect.poll(() => root.querySelector('[data-flower-reading-item="answer"] [data-flower-prose-boundary]')).toBeNull();
      expect(offsets).toEqual(Array.from({ length: Math.ceil(text.length / 16384) }, (_, i) => i * 16384).slice(boundary === 'partial tool body' ? 1 : 0));
    }
    const paragraphs = [...root.querySelectorAll('[data-flower-reading-item="answer"] p')];
    expect(paragraphs.at(-1)?.textContent).toBe(boundary === 'short draft' ? 'Final addition.' : sentinel);
    if (changedDraft) expect(paragraphs[0].textContent).toBe(text.split('\n\n')[0]);
    await paint(); await paint();
    expect(new Set(frames)).toEqual(new Set([1]));
  } finally { gate.resolve(); bodyGate.resolve(); cancelAnimationFrame(frame); }
});
