import '../index.css';
import './flower-feature.css';
import { expect, it, onTestFinished } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const execution = { turn_id: 'turn', run_id: 'run' };
const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, ...execution, revision: 1, created_at: '2026-12-07T18:00:00Z' };

async function openReply(work: 'direct' | 'goal' | 'tool') {
  const seed = thread({ thread_id: 'reply-continuity', messages: [], context_usage: { confirmed: {
    phase: 'provider_usage', pressure_status: 'stable', updated_at_ms: 1, input_tokens: 600, context_window_tokens: 1000,
    available: true, measured: true, characters_available: true,
    characters: { source: 'prepared_characters_v1', unit: 'unicode_code_points', total_characters: 600, categories: [{ category: 'system', characters: 600 }] },
  } } });
  const past = Array.from({ length: 20 }, (_, i) => publishedItem({ id: 'past-' + i, kind: 'assistant', ordinal: i + 1,
    canonical_ordinal: i + 1, text: 'Previous work. '.repeat(12) }, true));
  const question = publishedItem({ id: 'question', kind: 'user', ordinal: 21, canonical_ordinal: 21, ...execution, text: 'What did you find?' });
  const mixed = work !== 'direct';
  const draft = { id: 'reply', kind: 'assistant' as const, ...execution, live: true, ordinal: mixed ? 40 : 22,
    text: 'I checked the service.\n\nThe current process is still active.\n\n**Status** remains unchanged.' };
  const first = { ...draft, text: draft.text.split('\n\n')[0] };
  const prefix: ReadingNode[] = mixed ? [
    publishedItem({ id: 'intro', kind: 'assistant', ...execution, ordinal: 22, canonical_ordinal: 22, text: 'Checking a few details.' }),
    { ...process, key: { kind: 'sequence', id: 'batch' }, tool_count: 15 },
    publishedItem({ id: 'steer', kind: 'user', ...execution, ordinal: 38, canonical_ordinal: 38, text: 'Use the other terminal.' }),
    { ...process, key: { kind: 'item', id: 'last-tool' }, tool: work === 'tool'
      ? { name: 'terminal_exec', status: 'success', renderer: 'terminal', description: 'Last tool' }
      : { name: 'goal_manage', status: 'success', renderer: 'structured', facts: 8, goal: { operation: 'review', applied: true, version: 3, outcome: 'blocked' } } },
  ] : [];
  const answer = (final: boolean) => publishedItem({ ...draft, canonical_ordinal: draft.ordinal }, final);
  const requested = deferred<void>(), release = deferred<void>();
  onTestFinished(() => release.resolve());
  let version = 1, revision: number | undefined;
  const history = () => {
    const done = version === 4, publishing = version === 3;
    const group = { ...process, revision: version, tool_count: mixed ? 16 : 0 };
    return publishedTranscript(seed, [...past, question, ...(!done || mixed ? [group] : []), ...(done ? [answer(true)] : [])], 0, {
      leaf: done ? 'done' : publishing ? 'publishing' : 'writing', current: { ...execution, view_version: version,
        items: done || publishing ? [] : [version === 1 ? first : draft],
        ...(done ? { activity: 'idle', last_outcome: 'completed' } : { activity: 'active', run_progress: { phase: publishing ? 'finalizing' : 'streaming' } }) },
      turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
        ...(done && { outcome: 'completed', ended_at: '2026-12-07T18:00:22Z', final_boundary_complete: true }) } },
      children: new Map([['turn', publishing ? [...prefix, answer(false)] : prefix]]),
      beforeRead: async () => { if (done) { requested.resolve(); await release.promise; } },
    });
  };
  const current = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(await current());
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) revision = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '930px';
  const reply = '[data-flower-message-id="reply"]';
  await expect.poll(() => root.querySelector(reply + ' p')).toBeTruthy();
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const last = () => [...viewport.querySelectorAll<HTMLElement>(reply + ' p')].at(-1);
  const atTail = () => viewport.scrollTop > 0 && Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop) <= 1;
  await document.fonts.ready;
  const settled = () => expect.poll(async () => {
    const before = viewport.scrollTop;
    await paint(); await paint();
    return !viewport.hasAttribute('data-flower-tail-preparing') && atTail() && viewport.scrollTop === before;
  }, { timeout: 5000 }).toBe(true);
  await settled();
  const offsets = [viewport.scrollTop];
  let frame = requestAnimationFrame(function tick() { offsets.push(viewport.scrollTop); frame = requestAnimationFrame(tick); });
  try {
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: revision, update: {
      thread_id: seed.thread_id, ...execution, base_version: version, view_version: ++version, reading_leaf: 'writing',
      facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } }, items: [{ kind: 'replace', item_id: draft.id, item: draft }],
    } });
    await expect.poll(() => last()?.textContent).toBe('Status remains unchanged.');
    await settled();
    expect(viewport.scrollTop).toBeGreaterThan(offsets[0]);
    expect(offsets.every((top, index) => !index || top >= offsets[index - 1] - 1), 'stream reversed: ' + offsets.join(',')).toBe(true);
  } finally { cancelAnimationFrame(frame); }
  const publish = async () => {
    version++;
    const snapshot = await current();
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: revision, current: snapshot, window: snapshot.window });
    await expect.poll(() => viewport.querySelector('.flower-reading-process-body [data-flower-reading-item="reply"] p')).toBeTruthy();
    await paint(); await paint();
  };
  const finish = async () => {
    // Let the completion event overtake the final history page.
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: revision, update: {
      thread_id: seed.thread_id, ...execution, base_version: version, view_version: ++version, reading_leaf: 'done', reading_changed: true,
      facts: { activity: 'idle', queue_count: 0, last_outcome: 'completed' }, items: [],
    } });
    await requested.promise;
    await paint(); await paint();
    expect(viewport.querySelector(reply + ' .flower-answer-actions')).toBeNull();
    release.resolve();
    await expect.poll(() => viewport.querySelectorAll(reply + ' .flower-answer-actions').length).toBe(1);
    await settled();
  };
  return { root, viewport, last, reply, anchor: mixed ? 'steer' : 'question', publish, finish };
}

it.each([
  { work: 'direct', input: 'gutter' }, { work: 'goal', input: 'none' }, { work: 'goal', input: 'gutter' },
  { work: 'goal', input: 'popup' }, { work: 'tool', input: 'gutter' }, { work: 'goal', input: 'paragraph' },
  { work: 'goal', input: 'fast' }, { work: 'tool', input: 'reduced motion' },
  { work: 'goal', input: 'touch' },
] as const)('holds the reply and preceding message throughout publication ($work, $input)', async ({ work, input }) => {
  await page.viewport(input === 'touch' ? 390 : 1510, 1000);
  const touch = commands as unknown as { emulateTouchInput(enabled: boolean): Promise<void>; clickVisibleControl(selector: string, input: 'touch'): Promise<void> };
  if (input === 'touch') {
    await touch.emulateTouchInput(true);
    onTestFinished(() => touch.emulateTouchInput(false));
  }
  if (input === 'reduced motion') {
    const media = commands as unknown as { emulateMediaPreferences(preference: { reducedMotion: 'reduce' | 'no-preference' }): Promise<void> };
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: 'no-preference' }));
  }
  const { root, viewport, last, reply, anchor, publish, finish } = await openReply(work);
  const sample = () => {
    const line = last();
    const prior = viewport.querySelector('[data-flower-reading-item="' + anchor + '"]');
    const bounds = viewport.getBoundingClientRect();
    const top = prior?.getBoundingClientRect().top ?? -Infinity, bottom = line?.getBoundingClientRect().bottom ?? Infinity;
    return { top, bottom, visible: prior?.checkVisibility() && line?.checkVisibility() && top >= bounds.top && bottom <= bounds.bottom,
      copies: viewport.querySelectorAll(reply).length, text: line?.textContent, spacer: getComputedStyle(viewport, '::after').height,
      slots: viewport.querySelectorAll('[data-flower-answer-tail], ' + reply + ' .flower-answer-actions').length };
  };
  const frames = [sample()];
  let frame = requestAnimationFrame(function tick() { frames.push(sample()); frame = requestAnimationFrame(tick); });
  try {
    let popup: HTMLElement | null = null;
    if (input === 'popup') {
      const trigger = root.querySelector<HTMLElement>('.flower-composer-context-progress')!;
      await userEvent.hover(trigger);
      popup = document.getElementById(trigger.getAttribute('aria-controls')!);
      await expect.poll(() => popup?.dataset.open).toBe('true');
    }
    await publish();
    expect(viewport.querySelector(reply + ' .flower-answer-actions')).toBeNull();
    if (input === 'touch') await touch.clickVisibleControl(reply, 'touch');
    else if (input === 'paragraph') await userEvent.click(last()!, { delay: 80, position: { x: last()!.clientWidth - 10, y: 10 } });
    else if (input !== 'none') {
      const position = { x: viewport.clientWidth - 65, y: viewport.clientHeight - 85 };
      const rect = viewport.getBoundingClientRect();
      expect(document.elementFromPoint(rect.left + position.x, rect.top + position.y)).toBe(viewport);
      await userEvent.click(viewport, { delay: input === 'fast' ? 0 : 80, position });
    }
    await paint(); await paint();
    if (popup) await expect.poll(() => popup?.dataset.open).not.toBe('true');
    await finish();
    frames.push(sample());
    const drift = (field: 'top' | 'bottom') => {
      const values = frames.map(f => f[field]);
      return Math.max(...values) - Math.min(...values);
    };
    console.info('Reply publication', { work, input, frames: frames.length, priorDrift: drift('top'), replyDrift: drift('bottom') });
    expect(frames.every(f => f.visible && f.copies === 1 && f.text === 'Status remains unchanged.')).toBe(true);
    for (const field of ['top', 'bottom'] as const) {
      expect.soft(drift(field), field + ' drift: ' + frames.map(f => f[field]).join(',')).toBeLessThanOrEqual(1);
    }
    expect(new Set(frames.map(f => f.spacer)), 'unchanged prose must not need scroll compensation').toEqual(new Set(['0px']));
    expect(new Set(frames.map(f => f.slots)), 'one reservation or one final toolbar per frame').toEqual(new Set([1]));
  } finally { cancelAnimationFrame(frame); }
});
