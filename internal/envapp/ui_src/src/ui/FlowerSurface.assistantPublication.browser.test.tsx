import '../index.css';
import './flower-feature.css';
import { expect, it, onTestFinished } from 'vitest';
import { commands, page } from 'vitest/browser';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread } from './FlowerSurface.navigation.testHarness';
import { fixtureChunk, liveStream, publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it.each(['advance', 'invalidate', 'late notification', 'page first'])('paces a hydrated reply through streaming and finalizing before completion (%s)', async route => {
  await page.viewport(1180, 900);
  const seed = thread({ thread_id: 'streamed-answer', messages: [], updated_at_ms: Date.parse('2026-12-07T18:00:00Z') });
  const execution = { turn_id: 'turn', run_id: 'run' };
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, ...execution, revision: 1, created_at: '2026-12-07T18:00:00Z' };
  const question = publishedItem({ id: 'question', kind: 'user', ordinal: 2, canonical_ordinal: 2, ...execution, text: 'What did you find?' });
  let answer = Array.from({ length: 42 }, (_, index) => 'Analysis paragraph ' + index + '. ' + 'Some longer text. '.repeat(3)).join('\n\n');
  const body = () => ({ run_id: 'run', source_id: 'reply', field: 'content', bytes: answer.length, preview_bytes: 512 });
  const draft = { id: 'reply', kind: 'assistant' as const, ordinal: 3, ...execution, live: true, text: answer.slice(0, 512), body: body() };
  const reading = deferred<void>(), release = deferred<void>();
  let version = 1, leaf = 'writing', revision: number | undefined;
  const older = publishedItem({ id: 'earlier', kind: 'assistant', ordinal: 1, canonical_ordinal: 1, text: 'Past work.\n\n'.repeat(34) }, true);
  const history = () => publishedTranscript(seed, [older, question, leaf === 'writing' ? process : publishedItem({ ...draft, text: answer, body: undefined, canonical_ordinal: 3 }, true)], 0, {
    leaf, current: { ...execution, view_version: version, items: [],
      ...(leaf === 'done' ? { activity: 'idle', last_outcome: 'completed' } : { activity: 'active', run_progress: { phase: 'streaming' } }) },
    children: new Map([['turn', []]]),
    turns: { turn: { run_id: execution.run_id, started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      ...(leaf !== 'writing' && { outcome: 'completed', ended_at: process.created_at, final_boundary_complete: true }) } },
    beforeRead: async () => { if (leaf !== 'writing') { reading.resolve(); await release.promise; } },
  });
  const live = liveStream((await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current);
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    async loadHistory(id, request, signal) {
      if (request.observer_id) revision = request.reading_revision;
      if (leaf !== 'writing') { reading.resolve(); await release.promise; }
      return history().loadHistory(id, request, signal);
    },
    loadHistoryItem: async () => { throw new Error('Expected incremental text'); },
    loadHistoryBody: async (id, request) => fixtureChunk(id, request, answer),
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '680px';
  const paragraph = () => [...root.querySelectorAll<HTMLElement>('[data-flower-message-id="reply"] p')].at(-1);
  await expect.poll(() => root.querySelector('[data-flower-reading-item="question"]')).toBeTruthy();
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const atTail = () => viewport.scrollTop > 0 && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1;
  await expect.poll(atTail, { timeout: 5000 }).toBe(true);
  for (const kind of ['add', 'replace'] as const) {
    const item = kind === 'add' ? { ...draft, body: undefined, text: answer.slice(0, 180) } : draft;
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: revision, update: {
      thread_id: seed.thread_id, ...execution, base_version: version, view_version: ++version, reading_leaf: leaf,
      facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } }, items: [{ kind, item_id: draft.id, item }],
    } });
    await expect.poll(() => paragraph()?.textContent?.trimEnd()).toBe((kind === 'add' ? item.text : answer).split('\n\n').at(-1)!.trimEnd());
    await expect.poll(atTail, { timeout: 5000 }).toBe(true);
  }
  const publish = (next: string) => {
    leaf = next;
    const remove = route === 'page first' ? next === 'done' : next === 'sealed';
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: revision, update: {
      thread_id: seed.thread_id, ...execution, base_version: version, view_version: ++version, reading_leaf: route === 'advance' || route === 'page first' ? next : 'writing',
      reading_changed: next === 'done' || next === 'sealed' && route !== 'late notification', facts: next === 'done' ? { activity: 'idle', queue_count: 0, last_outcome: 'completed' }
        : { activity: 'active', queue_count: 0, run_progress: { phase: next === 'writing' ? 'streaming' : 'finalizing' } },
      items: next === 'writing' ? [{ kind: 'body', item_id: draft.id, body: body() }] : remove ? [{ kind: 'remove', item_id: draft.id,
        ...((route === 'late notification' || route === 'page first') && { draft_disposition: 'published' as const }) }] : [],
    } });
  };
  const frames: { copies: number; offset: number; bottom?: number; visible: boolean }[] = [];
  let frame = 0;
  const sample = () => {
    const copies = [...viewport.querySelectorAll('p')].filter(node => node.textContent === 'Last line');
    const bounds = viewport.getBoundingClientRect(), rect = copies[0]?.getBoundingClientRect();
    frames.push({ copies: copies.length, offset: viewport.scrollTop, bottom: rect?.bottom, visible: Boolean(rect?.height && rect.bottom > bounds.top && rect.top < bounds.bottom) });
    frame = requestAnimationFrame(sample);
  };
  try {
    for (const addition of ['First line', 'Second line', 'Last line']) {
      const offsets = [viewport.scrollTop];
      const before = viewport.clientHeight;
      const resize = new MutationObserver(() => {
        if (paragraph()?.textContent !== addition) return;
        resize.disconnect();
        root.style.height = addition === 'Second line' ? '684px' : '680px';
      });
      resize.observe(viewport, { subtree: true, childList: true, characterData: true });
      answer += '\n\n' + addition;
      publish('writing');
      for (let index = 0; index < 70; index++) {
        await paint(); offsets.push(viewport.scrollTop);
        if (paragraph()?.textContent === addition && atTail() && offsets.at(-2) === offsets.at(-1)) break;
      }
      resize.disconnect();
      expect(paragraph()?.textContent).toBe(addition);
      expect(atTail()).toBe(true);
      if (addition !== 'First line') expect(Math.abs(viewport.clientHeight - before)).toBe(4);
      expect(offsets).toEqual([...offsets].sort((left, right) => left - right));
      expect.soft(new Set(offsets).size).toBeGreaterThan(4);
    }
    sample();
    publish('sealed');
    if (route !== 'late notification') await reading.promise;
    if (route === 'page first') {
      release.resolve();
      await expect.poll(() => root.querySelector('[data-flower-reading-item="reply"]')?.textContent).toContain('Last line');
    }
    await paint(); await paint();
    expect.soft(paragraph()?.textContent).toBe('Last line');
    publish('done');
    await reading.promise;
    await paint(); await paint();
    expect.soft(paragraph()?.textContent).toBe('Last line');
    release.resolve();
    await expect.poll(() => root.querySelector('[data-flower-reading-item="reply"]')?.textContent).toContain('Last line');
    await expect.poll(() => viewport.querySelector('.flower-answer-actions')).toBeTruthy();
    await expect.poll(atTail).toBe(true);
    await paint(); await paint();
    expect(frames.filter(point => point.copies !== 1 || !point.visible)).toEqual([]);
    const bottoms = frames.map(point => point.bottom!);
    expect(Math.max(...bottoms) - Math.min(...bottoms), bottoms.join(',')).toBeLessThanOrEqual(1);
    expect(Math.min(...frames.map(point => point.offset))).toBeGreaterThanOrEqual(frames[0].offset - 1);
  } finally { release.resolve(); cancelAnimationFrame(frame); }
});

it.each([
  { width: 1200, transport: 'delta', long: false }, { width: 390, transport: 'delta', long: false },
  { width: 1200, transport: 'snapshot', long: true }, { width: 390, transport: 'snapshot', long: false },
  { width: 1200, transport: 'intermediate', long: false }, { width: 390, transport: 'intermediate', long: true },
])('keeps a direct reply and the preceding question steady through $transport completion at $width pixels', async ({ width, transport, long }) => {
  await page.viewport(width, 900);
  if (transport === 'delta' && width === 390) {
    const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
    await touch.emulateTouchInput(true);
    onTestFinished(() => touch.emulateTouchInput(false));
  }
  if (transport !== 'delta' && width === 390) {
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
  let finished = false, publishing = false, subscription: number | undefined;
  const history = () => publishedTranscript(seed, [...older, question, finished ? answer : process], 0, {
    leaf: finished ? 'done' : publishing ? 'publishing' : 'working', current: { view_version: (finished ? 2 : 1) + Number(publishing), turn_id: 'turn', run_id: 'run', items: finished || publishing ? [] : [draft],
      ...(finished ? { activity: 'idle', last_outcome: 'completed' } : { activity: 'active', run_progress: { phase: publishing ? 'finalizing' : 'streaming' } }) },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      ...(finished && { outcome: 'completed', ended_at: process.created_at, final_boundary_complete: true }) } },
    children: new Map([['turn', publishing && !finished ? [publishedItem({ ...draft, canonical_ordinal: 14 })] : []]]),
    beforeRead: async () => { if (finished) { reading.resolve(); await publish.promise; } },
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
      copies: root.querySelectorAll('[data-flower-message-id="direct"]').length, header: Boolean(root.querySelector('[data-flower-turn-header="turn"]')) };
  };
  await expect.poll(() => viewport.hasAttribute('data-flower-tail-preparing'), { timeout: 5000 }).toBe(false);
  await expect.poll(() => viewport.scrollTop).toBeGreaterThan(0);
  await expect.poll(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
  const frames = [sample()];
  let frame = requestAnimationFrame(function observe() { frames.push(sample()); frame = requestAnimationFrame(observe); });
  const snapshot = async () => {
    const { current } = await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000));
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: subscription, current, window: current.window });
  };
  try {
    if (transport === 'intermediate') {
      publishing = true;
      await snapshot();
      await expect.poll(() => viewport.querySelector('.flower-reading-process-body [data-flower-reading-item="direct"] p')).toBeTruthy();
      await paint(); await paint();
      expect(viewport.querySelector('.flower-answer-actions')).toBeNull();
    }
    finished = true;
    if (transport === 'delta') {
      live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: subscription, update: {
        thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', base_version: 1, view_version: 2, reading_leaf: 'done',
        facts: { activity: 'idle', last_outcome: 'completed', queue_count: 0 }, items: [{ kind: 'remove', item_id: draft.id }],
      } });
      await reading.promise;
      await paint(); await paint();
    } else await snapshot();
    publish.resolve();
    await expect.poll(() => root.querySelector('[data-flower-reading-item="direct"] p')).toBeTruthy();
    await expect.poll(() => viewport.querySelector('[data-flower-reading-item="direct"] .flower-answer-actions')).toBeTruthy();
    await expect.poll(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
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
    const gaps = frames.map(point => point.gap);
    const gap = Math.max(...gaps);
    expect.soft(gap - Math.min(...gaps), gaps.join(',')).toBeLessThanOrEqual(1);
    console.info('Direct reply completion', { width, transport, frames: frames.length, maximumReversal, gap });
    expect.soft(gap, 'blank area below text').toBeLessThanOrEqual(64);
    expect(frames.every(point => point.copies === 1), 'exactly one answer').toBe(true);
    expect(frames.some(point => point.header), 'empty process disclosure').toBe(false);
  } finally { publish.resolve(); cancelAnimationFrame(frame); }
});

it.each(['tool', 'tool body', 'completed', 'body', 'long body', 'short draft', 'corrected draft', 'partial tool body', 'withdrawn', 'withdrawn during read', 'new run', 'retry'] as const)('keeps assistant prose continuous through a %s delta', async boundary => {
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
      items: [{ kind: 'remove', item_id: draft.id, ...(boundary === 'withdrawn during read' && { draft_disposition: 'withdrawn' as const }) }],
    } });
    if (boundary === 'withdrawn during read') {
      await read.promise;
      await paint(); await paint();
      expect(count()).toBe(0);
      return;
    }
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

it.each((['retired first', 'publication first', 'unchanged source'] as const).flatMap(order => [
  { order, mode: 'following', full: false, dense: false }, { order, mode: 'paused', full: false, dense: false }, { order, mode: 'paused', full: true, dense: false },
  ...(order === 'publication first' ? [{ order, mode: 'following', full: false, dense: true }, { order, mode: 'paused', full: false, dense: true }, { order, mode: 'paused', full: true, dense: true }] : []),
]))('keeps long prose visible when the final answer moves out of the process ($order, $mode, full page $full, dense $dense)', async ({ order, mode, full, dense }) => {
  await page.viewport(1180, 900);
  const seed = thread({ thread_id: 'publication', messages: [] });
  const text = dense ? Array.from({ length: 420 }, (_, i) =>
    'Paragraph ' + i + (i % 6 ? '. Keep this line readable. '.repeat(1 + i % 7) : ' **stable formatting**')).join('\n\n') + '\n\nLast line.'
    : 'Continued delivery keeps this paragraph intact, with **stable formatting** and source links. '.repeat(140) + 'end.\n\nLast line.';
  const execution = { turn_id: 'turn', run_id: 'run' };
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, ...execution, revision: 1, created_at: '2026-12-06T18:00:00Z' };
  const draft = { id: 'answer-item', kind: 'assistant' as const, ordinal: full ? 41 : 1, live: true, text, ...execution };
  const body = { field: 'content', bytes: text.length, preview_bytes: 0, source_id: draft.id };
  const published = (done: boolean) => ({ ...publishedItem({ ...draft, canonical_ordinal: draft.ordinal + 1, body }, done), revision: done ? 4 : 3 });
  let phase = 1, subscription: number | undefined;
  const gate = deferred<void>(), finalBody = deferred<void>();
  const reads: number[] = [];
  // A paused reader can have a full page when a final answer arrives at row 41.
  const past = Array.from({ length: full ? 40 : 0 }, (_, i) => publishedItem({ id: 'past-' + i,
    kind: 'assistant', ordinal: i + 1, canonical_ordinal: i + 1, text: 'Previous reply ' + i }, true));
  const history = () => publishedTranscript(seed, [...past, { ...process, revision: phase === 3 ? 4 : phase },
    ...(phase === 3 ? [published(true)] : [])], full ? 1 : 0, {
    leaf: 'leaf-' + phase, current: { view_version: phase, ...execution, items: phase === 1 ? [draft] : [],
      ...(phase === 3 ? { activity: 'idle', last_outcome: 'completed' } : { activity: 'active', run_progress: { phase: phase === 1 ? 'streaming' : 'finalizing' } }) },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      ...(phase === 3 ? { outcome: 'completed', ended_at: '2026-12-06T18:00:09Z', final_boundary_complete: true } : {}) } },
    children: new Map([['turn', phase === 2 ? [published(false)] : []]]),
  });
  const live = liveStream((await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current);
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) subscription = request.reading_revision; return history().loadHistory(id, request, signal); },
    loadHistoryBody: async (id, request) => {
      reads.push(request.reading!.revision);
      if (request.reading?.revision === 3) {
        await gate.promise;
        if (order !== 'unchanged source') return { thread_id: id, item_id: request.item_id, bytes: 0, offset_bytes: 0, through_bytes: 0, field: '', text: '', source_changed: true, reading_leaf: 'leaf-3' };
      } else await finalBody.promise;
      return fixtureChunk(id, request, text);
    }, reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '740px';
  const advance = (version: number) => live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: subscription,
    update: { thread_id: seed.thread_id, ...execution, base_version: version - 1, view_version: version, reading_leaf: 'leaf-' + version, reading_changed: true,
      facts: version === 3 ? { activity: 'idle', last_outcome: 'completed', queue_count: 0 } : { activity: 'active', queue_count: 0, run_progress: { phase: 'finalizing' } },
      items: version === 2 ? [{ kind: 'remove', item_id: draft.id }] : [] } });
  const paragraphs = () => [...root.querySelectorAll<HTMLElement>('[data-flower-message-id="answer-item"] p')].filter(row => row.textContent === 'Last line.');
  await expect.poll(() => paragraphs().length).toBe(1);
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  await expect.poll(() => viewport.scrollTop).toBeGreaterThan(0);
  await paint(); await paint();
  const tailGap = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
  await expect.poll(tailGap).toBeLessThanOrEqual(1);
  if (mode === 'paused') {
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -250, bubbles: true }));
    viewport.scrollTop = Math.floor((viewport.scrollHeight - viewport.clientHeight) / 2);
    viewport.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 240));
  }
  const words = () => viewport.querySelectorAll<HTMLElement>('[data-flower-message-id="answer-item"] strong');
  const middle = [...words()].findIndex(word => word.getBoundingClientRect().top > viewport.getBoundingClientRect().top + 200);
  expect(middle).toBeGreaterThan(0);
  const paragraph = paragraphs()[0];
  const selectedNode = words()[middle].firstChild!;
  const selection = document.getSelection()!;
  if (mode === 'paused') selection.setBaseAndExtent(selectedNode, selectedNode.textContent!.length, selectedNode, 0);
  const selected = selection.toString();
  const initialHeight = viewport.scrollHeight;
  const positions: number[] = [words()[middle].getBoundingClientRect().top];
  const heights: number[] = [];
  let frame = requestAnimationFrame(function tick() {
    heights.push(viewport.scrollHeight);
    positions.push(words()[middle]?.getBoundingClientRect().top);
    frame = requestAnimationFrame(tick);
  });
  const violations: string[] = [];
  const deferredParagraphs = () => viewport.querySelectorAll('[data-flower-message-id="answer-item"] p[style*="content-visibility"]');
  let staged = false;
  const sample = () => {
    if (dense && deferredParagraphs().length) staged = true;
    if (root.querySelector('.flower-history-body-control, .flower-chat-notices [role="alert"]')) violations.push('failure');
    if (paragraphs().length !== 1) violations.push('missing or duplicate prose');
  };
  const observer = new MutationObserver(sample);
  observer.observe(root, { subtree: true, childList: true });
  try {
    phase = 2; advance(2);
    await expect.poll(() => reads).toEqual([3]);
    await new Promise(resolve => setTimeout(resolve, 280));
    expect(viewport.querySelector('[data-flower-turn-header="turn"]')).toBeNull();
    phase = 3;
    if (order === 'publication first') { advance(3); await expect.poll(() => reads).toEqual([3, 4]); }
    gate.resolve();
    if (order === 'retired first') await expect.poll(() => reads).toEqual([3, 4]);
    await paint(); await paint();
    if (order !== 'publication first') advance(3);
    await expect.poll(() => reads).toEqual([3, 4]);
    await paint(); await paint();
    finalBody.resolve();
    await expect.poll(() => viewport.querySelector('[data-flower-reading-item="answer-item"] [data-flower-prose-boundary]')).toBeNull();
    await paint(); await paint(); sample();
    if (dense) {
      expect(staged).toBe(true);
      await expect.poll(() => deferredParagraphs().length).toBe(0);
      const prose = paragraph.closest<HTMLElement>('.flower-chat-md-content')!;
      expect([...prose.innerText.matchAll(/Paragraph (\d+)/g)].map(m => Number(m[1]))).toEqual(Array.from({ length: 420 }, (_, i) => i));
    }
    expect(violations).toEqual([]);
    expect(positions.length).toBeGreaterThan(2);
    expect(paragraphs()[0]).toBe(paragraph);
    if (mode === 'paused') {
      expect(selected.length).toBeGreaterThan(0);
      expect(selection.toString()).toBe(selected);
      expect(selection.anchorNode).toBe(selectedNode);
      expect(selection.focusOffset).toBe(0);
    }
    expect(Math.max(...heights)).toBeLessThanOrEqual(initialHeight + 96);
    if (mode === 'paused') expect(Math.max(...positions) - Math.min(...positions)).toBeLessThanOrEqual(1);
    else await expect.poll(tailGap).toBeLessThanOrEqual(1);
    expect(reads).toEqual([3, ...Array(Math.ceil(text.length / 16384)).fill(4)]);
  } finally { selection.removeAllRanges(); cancelAnimationFrame(frame); gate.resolve(); finalBody.resolve(); observer.disconnect(); }
});
