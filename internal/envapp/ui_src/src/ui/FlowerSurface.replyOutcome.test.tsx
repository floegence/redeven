// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

it('keeps one reply outcome when its published process is opened and folded', async () => {
  const seed = thread({ thread_id: 'reply-outcome', messages: [] });
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-01T12:00:00Z' };
  const failure = { code: 'provider_server_error', message: 'Provider unavailable' };
  const history = publishedTranscript(seed, [process], 0, {
    current: { turn_id: 'turn', run_id: 'run', last_outcome: 'failed', error: failure.message, run_error_code: failure.code },
    turns: { turn: { run_id: 'run', started_at: process.created_at, ended_at: process.created_at, outcome: 'failed', has_failure: true, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } },
    children: new Map([['turn', []]]),
  });
  const loadTurnError = vi.fn(async () => failure);
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), ...history, loadTurnError, listThreads: async () => [seed] },
    { focusThreadRequest: { thread_id: seed.thread_id, request_id: 'open-outcome' } });
  await waitFor(() => Boolean(root.querySelector('.flower-run-error') && root.querySelector('.flower-turn-summary-button')));
  const header = root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
  if (header.getAttribute('aria-expanded') !== 'true') header.click();
  await waitFor(() => header.getAttribute('aria-expanded') === 'true');
  const outcome = root.querySelector('.flower-run-error')!;
  expect(root.querySelector('[data-flower-turn-id="turn"] .flower-reply-outcome')).toBe(outcome);
  expect(root.querySelectorAll('.flower-reply-outcome')).toHaveLength(1);
  header.click();
  expect(root.querySelector('.flower-run-error')).toBe(outcome);
  expect(loadTurnError).not.toHaveBeenCalled();
});

it('does not send a reply retry if preflight finds a different failed run of the same turn', async () => {
  const failed = thread({ status: 'failed', error: { code: 'floret_engine_failed', message: 'Engine unavailable' } });
  const snapshot = liveBootstrap(failed);
  const view = (runID: string, version: number) => ({ ...snapshot, current: { ...snapshot.current!, turn_id: 'turn', run_id: runID, view_version: version },
    thread: { ...failed, current_execution: { turn_id: 'turn', run_id: runID, status: failed.status } } });
  const loadThread = vi.fn(async () => view('first', 1));
  const base = { ...adapter(true), listThreads: async () => [failed], loadThread };
  const root = renderSurfaceWithAdapterProps(base, { focusThreadRequest: { thread_id: failed.thread_id, request_id: 'preflight' } });
  await waitFor(() => !!root.querySelector('.flower-failure-retry'));
  loadThread.mockResolvedValueOnce(view('second', 2));
  const calls = loadThread.mock.calls.length;
  root.querySelector<HTMLButtonElement>('.flower-failure-retry')!.click();
  await waitFor(() => loadThread.mock.calls.length > calls && root.querySelector<HTMLButtonElement>('.flower-failure-retry')?.disabled === false);
  expect(base.retryThread).not.toHaveBeenCalled();
});
