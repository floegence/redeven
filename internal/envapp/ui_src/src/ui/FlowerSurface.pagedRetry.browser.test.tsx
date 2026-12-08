import '../index.css';
import './flower-feature.css';
import { expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import type { ReadingNode, ReadingPage } from '../../../../flower_ui/src/flowerReadingDocument';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createI18nHelpers } from './i18n/createI18n';
import { loadEnvAppDictionary, type EnvAppTranslationKey } from './i18n/locales';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it.each([
  ['live-first', false, 1200, 'en-US'], ['receipt-first', false, 1200, 'en-US'], ['live-first', true, 1200, 'en-US'], ['receipt-first', true, 1200, 'en-US'],
  ['live-first', false, 390, 'en-US'], ['live-first', false, 390, 'zh-CN'], ['receipt-first', true, 390, 'zh-CN'],
] as const)('preserves reading across a %s reply retry with manual reading %s at width %i (%s)', async (order, reading, width, locale) => {
  await page.viewport(width, 850);
  const dictionary = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
  const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => dictionary.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => dictionary.tn(key as EnvAppTranslationKey, count, params) });
  const seed = thread({ thread_id: 'paged-retry', messages: [], status: 'failed', error: { code: 'provider_server_error', message: 'Service unavailable.' } });
  const created = '2026-12-06T00:00:00Z';
  const roots: ReadingNode[] = Array.from({ length: 22 }, (_, index) => ({ key: { kind: 'item', id: `message-${index}` }, revision: 1, created_at: created,
    item: { kind: 'user', canonical_ordinal: index + 1, text: `Published message ${index}` } }));
  const process = (id: string): ReadingNode => ({ key: { kind: 'process', id }, turn_id: id, run_id: `run-${id}`, created_at: created, revision: 1 });
  roots.push(process('failed'));
  const timing = { started_at: created, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 };
  const turns: NonNullable<ReadingPage['turns']> = { failed: { ...timing, run_id: 'run-failed', ended_at: created, outcome: 'failed', has_failure: true } };
  const receipt = deferred<void>(), publication = deferred<void>();
  let active = false, subscription: number | undefined;
  const history = () => publishedTranscript(seed, roots, 0, { leaf: active ? 'retry-leaf' : 'failed-leaf',
    turns: active ? { ...turns, retry: { ...timing, run_id: 'run-retry' } } : turns, children: new Map([['retry', []]]),
    current: active ? { view_version: 2, activity: 'active', turn_id: 'retry', run_id: 'run-retry', run_progress: { phase: 'preparing' } }
      : { view_version: 1, activity: 'idle', turn_id: 'failed', run_id: 'run-failed', last_outcome: 'failed', error: seed.error!.message, run_error_code: seed.error!.code },
  });
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const stream = liveStream(await snapshot());
  stream.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const retryThread = vi.fn(() => receipt.promise);
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: stream.connect, retryThread,
    loadTurnError: async () => seed.error!, loadHistory: async (id, request, signal) => {
      if (request.observer_id) subscription = request.reading_revision;
      if (active) await publication.promise;
      return history().loadHistory(id, request, signal);
    }, reading: { ...history().reading, page: async (...args) => {
      if (active) await publication.promise;
      return history().reading.page(...args);
    } },
  }, { copy, focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '750px';
  const retry = () => root.querySelector<HTMLButtonElement>('.flower-failure-retry');
  await expect.poll(() => Boolean(retry())).toBe(true);
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  await document.fonts.ready;
  await expect.poll(() => viewport.scrollTop > 100 && Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop) <= 1).toBe(true);
  const visibleMessage = () => {
    const bounds = viewport.getBoundingClientRect();
    const middle = (bounds.top + bounds.bottom) / 2;
    const message = [...viewport.querySelectorAll<HTMLElement>('[data-flower-message-id]')].find(element => {
      const rect = element.getBoundingClientRect();
      return rect.height > 0 && rect.top >= bounds.top && rect.top <= middle && rect.bottom <= bounds.bottom;
    });
    if (!message) throw new Error('Expected a visible published message');
    return message;
  };
  let anchor = visibleMessage();
  const screenY = () => anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  let baseline = screenY(), frame = 0;
  const positions: { y: number; outcomes: number; content: number }[] = [];
  const sample = () => {
    positions.push({ y: screenY(), outcomes: root.querySelectorAll('.flower-reply-outcome').length, content: viewport.scrollHeight });
    frame = requestAnimationFrame(sample);
  };
  try {
    if (!reading) sample();
    if (width === 390) {
      retry()!.focus({ preventScroll: true });
      await userEvent.keyboard('{Enter}');
    } else await userEvent.click(retry()!);
    await expect.poll(() => retryThread.mock.calls.length).toBe(1);
    if (reading) {
      const before = viewport.scrollTop;
      const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
      await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -200, preserveScroll: true });
      await expect.poll(() => viewport.scrollTop).toBeLessThan(before - 100);
      expect((viewport.firstElementChild as HTMLElement).style.minBlockSize).toBe('');
      anchor = visibleMessage(); baseline = screenY(); sample();
    }
    active = true; roots.push(process('retry'));
    const current = await snapshot();
    const notify = () => {
      const window = { ...current.window!, reading_page: undefined };
      stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current: { ...current, window }, window, reading_revision: subscription });
    };
    if (order === 'live-first') {
      notify();
      await expect.poll(() => retry() === null).toBe(true);
      await paint(); await paint();
      receipt.resolve(); publication.resolve();
    } else {
      receipt.resolve(); publication.resolve();
      await expect.poll(() => retry() === null).toBe(true);
      await paint(); await paint(); notify();
    }
    await expect.poll(() => root.querySelector<HTMLElement>('[data-flower-reading-node][data-flower-turn-id="retry"]')?.hidden).toBe(true);
    expect(root.querySelector('[data-flower-turn-header="retry"]')).toBeNull();
    const text = 'First reply from the new run.';
    const firstOutput = { ...current, view_version: 3, run_progress: { phase: 'streaming' as const }, items: [
      { id: 'first-output', kind: 'assistant' as const, ordinal: 24, turn_id: 'retry', run_id: 'run-retry', live: true, text },
    ] };
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current: firstOutput, window: current.window, reading_revision: subscription });
    await expect.poll(() => root.querySelector('[data-flower-message-id="first-output"]')?.textContent).toContain(text);
    if (!reading) await expect.poll(() => Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop)).toBeLessThanOrEqual(1);
    await paint(); await paint();
    expect(anchor.isConnected).toBe(true);
    expect(positions.length).toBeGreaterThan(3);
    expect(root.querySelectorAll('[data-flower-turn-id="failed"] .flower-reply-outcome')).toHaveLength(1);
    expect(root.querySelectorAll('.flower-reply-outcome')).toHaveLength(1);
    let previousMinimum = baseline;
    for (const [index, position] of positions.entries()) {
      expect(position.outcomes, `failed turn outcomes at frame ${index}`).toBe(1);
      const displacement = reading ? Math.abs(position.y - baseline) : position.y - previousMinimum;
      expect(displacement, `paragraph displacement at frame ${index}: ${JSON.stringify([positions[Math.max(0, index - 1)], position])}`).toBeLessThanOrEqual(1);
      previousMinimum = Math.min(previousMinimum, position.y);
    }
    const extended = { ...firstOutput, view_version: 4, items: [{ ...firstOutput.items[0], text: Array(12).fill(text).join('\n\n') }] };
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current: extended, window: current.window, reading_revision: subscription });
    await expect.poll(() => root.querySelector('[data-flower-message-id="first-output"]')?.textContent?.length ?? 0).toBeGreaterThan(text.length * 10);
    await expect.poll(() => (viewport.firstElementChild as HTMLElement).style.minBlockSize).toBe('');
  } finally { cancelAnimationFrame(frame); receipt.resolve(); publication.resolve(); }
});
