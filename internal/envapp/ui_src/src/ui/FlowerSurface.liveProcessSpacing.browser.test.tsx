import '../index.css';
import './flower-feature.css';
import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

function geometry(root: HTMLElement) {
  const headers = root.querySelectorAll('[data-flower-turn-header]');
  const paragraphs = root.querySelectorAll('[data-flower-message-id="intro"] p');
  const tools = root.querySelectorAll('.flower-activity-inline-button, .flower-tool-sequence-toggle');
  if (headers.length !== 1 || paragraphs.length !== 1 || tools.length !== 1) return;
  const divider = headers[0].getBoundingClientRect();
  const paragraph = paragraphs[0].getBoundingClientRect();
  const tool = tools[0].getBoundingClientRect();
  if (divider.height && paragraph.height && tool.height) {
    return { divider: divider.bottom, paragraph: paragraph.top, inset: paragraph.top - divider.bottom, toolGap: tool.top - paragraph.bottom };
  }
}

it.each([1200, 390])('keeps live process spacing stationary from hosted search to parallel fetch at %i pixels', async width => {
  await page.viewport(width, 900);
  const seed = thread({ thread_id: 'search-spacing', messages: [] });
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-03T16:00:00Z' };
  const user: ReadingNode = { ...process, key: { kind: 'item', id: 'request' }, item: { kind: 'user', canonical_ordinal: 1, text: 'Weather today?' } };
  const draft = { id: 'intro', kind: 'assistant' as const, ordinal: 2, turn_id: 'turn', run_id: 'run', text: 'I will check the current weather and forecast.', created_at: process.created_at };
  const intro: ReadingNode = { ...process, key: { kind: 'item', id: draft.id }, item: { kind: draft.kind, canonical_ordinal: 2, text: draft.text } };
  const search = { id: 'search', kind: 'tool' as const, turn_id: 'turn', run_id: 'run', ordinal: 3, activity: {
    item_id: 'search', tool_id: 'search', kind: 'tool' as const, tool_name: 'web_search', status: 'success' as const,
    severity: 'quiet' as const, needs_attention: false, requires_approval: false, attention_reasons: [],
    presentation: { renderer: 'web_search', label: 'Weather', payload: { operation: 'search', query: 'Weather' } },
  } };
  const group: ReadingNode = { ...process, key: { kind: 'sequence', id: search.id }, tool_count: 4,
    sequence_previews: [1, 2, 3].map(index => ({ item_id: `fetch-${index}`, name: 'web_fetch', status: 'running' })) };
  let published = false, subscription: number | undefined;
  const waiting = deferred<void>(), resume = deferred<void>();
  const history = () => publishedTranscript(seed, [user, { ...process, tool_count: published ? 4 : 0 }], 0, {
    leaf: published ? 'fetching' : 'searching', turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } },
    current: { view_version: published ? 2 : 1, activity: 'active', turn_id: 'turn', run_id: 'run', run_progress: { phase: 'streaming' }, items: published ? [] : [draft, search] },
    beforeRead: async () => { if (published) { waiting.resolve(); await resume.promise; } }, children: new Map([['turn', published ? [intro, group] : []]]) });
  const currentView = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(await currentView());
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) subscription = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '850px';
  await expect.poll(() => geometry(root)).toBeDefined();
  const initial = geometry(root)!;
  expect(Math.round(initial.toolGap)).toBe(12);
  const frames = [geometry(root)];
  let frame = requestAnimationFrame(function sample() { frames.push(geometry(root)); frame = requestAnimationFrame(sample); });
  try {
    published = true;
    const current = await currentView();
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: subscription });
    await waiting.promise;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    resume.resolve();
    await expect.poll(() => root.querySelectorAll('[data-flower-sequence-preview]').length).toBe(3);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(root.querySelector('.flower-tool-sequence-toggle')?.getAttribute('aria-expanded')).toBe('false');
    expect(frames).not.toContain(undefined);
    const drift = Object.fromEntries((['divider', 'paragraph', 'inset', 'toolGap'] as const).map(key => [key, Math.max(...frames.map(sample => Math.abs(sample![key] - initial[key])))]));
    console.info('Live process spacing', { width, frames: frames.length, drift });
    for (const [key, distance] of Object.entries(drift)) expect(distance, `${key} drift in CSS pixels`).toBeLessThanOrEqual(1);
  } finally { resume.resolve(); cancelAnimationFrame(frame); }
});
