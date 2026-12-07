import '../index.css';
import './flower-feature.css';
import { expect, it } from 'vitest';
import { commands, page } from 'vitest/browser';
import { adapter, renderSurfaceWithAdapterProps, thread } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';

const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it.each([[390, false], [1200, false], [390, true], [1200, true]] as const)('preserves nested link geometry at %i px with history reading %s', async (width, reading) => {
  await page.viewport(width, 800);
  const seed = thread({ thread_id: 'streaming-links', messages: [] });
  const request: ReadingNode = { key: { kind: 'item', id: 'prompt' }, revision: 1, created_at: '2026-12-06T18:00:00Z',
    item: { kind: 'user', canonical_ordinal: 1, text: 'Inspect the results.' } };
  const process: ReadingNode = { ...request, key: { kind: 'process', id: 'turn' }, item: undefined, turn_id: 'turn', run_id: 'run' };
  let text = Array.from({ length: 45 }, (_, index) => `Reading anchor ${index}.`).join('\n\n') + '\n\n> - See [Implementation](';
  const history = publishedTranscript(seed, [request, process], 0, {
    current: { activity: 'active', turn_id: 'turn', run_id: 'run', run_progress: { phase: 'streaming' }, items: [{ id: 'answer', kind: 'assistant', ordinal: 2, turn_id: 'turn', run_id: 'run', text, live: true }] },
    children: new Map([['turn', []]]), turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } },
  });
  const live = liveStream((await history.loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current);
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  let subscription: number | undefined, version = 1;
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect, reading: history.reading,
    loadHistory: (id, input, signal) => { if (input.observer_id) subscription = input.reading_revision; return history.loadHistory(id, input, signal); } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '740px';
  root.style.width = `${width}px`;
  const viewport = () => root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const row = () => viewport().querySelector<HTMLElement>('[data-flower-message-id="answer"]')!;
  await expect.poll(() => row()?.querySelector('li')?.textContent).toContain('Implementation');
  await expect.poll(() => viewport().scrollHeight - viewport().clientHeight - viewport().scrollTop).toBeLessThanOrEqual(1);
  if (reading) {
    const wheel = commands as unknown as { wheelScrollRegion(input: { regionSelector: string; deltaY: number; preserveScroll: boolean }): Promise<void> };
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -350, preserveScroll: true });
    await expect.poll(() => viewport().scrollHeight - viewport().clientHeight - viewport().scrollTop).toBeGreaterThan(100);
  }
  const bounds = viewport().getBoundingClientRect();
  const anchor = [...row().querySelectorAll('p')].find(element => { const rect = element.getBoundingClientRect(); return rect.top >= bounds.top && rect.bottom <= bounds.bottom; })!;
  const initial = { height: viewport().scrollHeight, top: viewport().scrollTop, anchor: anchor.getBoundingClientRect().top };
  const destination = '/synthetic/' + 'long-component/'.repeat(40) + 'source.go';
  const samples: number[] = [];
  let frame = requestAnimationFrame(function sample() {
    samples.push(Math.abs(viewport().scrollHeight - initial.height), Math.abs(viewport().scrollTop - initial.top), Math.abs(anchor.getBoundingClientRect().top - initial.anchor));
    frame = requestAnimationFrame(sample);
  });
  try {
    for (const delta of [...destination.match(/.{1,64}/g)!, ')']) {
      live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: subscription, update: {
        thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', base_version: version++, view_version: version,
        facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } }, items: [{ kind: 'append', item_id: 'answer', append: { offset_bytes: new TextEncoder().encode(text).length, text: delta } }],
      } });
      text += delta;
      await paint(); await paint();
      expect(row().querySelector('li')?.textContent).toBe('See Implementation');
    }
    await expect.poll(() => row().querySelector('li a[href]')?.getAttribute('href')).toBe(destination);
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: subscription, update: {
      thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', base_version: version++, view_version: version,
      facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'tool_execution' } }, items: [{ kind: 'replace', item_id: 'answer',
        item: { id: 'answer', kind: 'assistant', ordinal: 2, turn_id: 'turn', run_id: 'run', text, live: false } }],
    } });
    await paint(); await paint();
    expect(row().querySelector('li a[href]')?.getAttribute('href')).toBe(destination);
    expect(samples.length).toBeGreaterThan(3);
    expect(Math.max(...samples)).toBeLessThanOrEqual(1);
  } finally { cancelAnimationFrame(frame); }
});
