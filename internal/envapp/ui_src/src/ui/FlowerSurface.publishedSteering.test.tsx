// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

it.each(['applied', 'cancelled'] as const)('updates the original user bubble when steering is %s', async outcome => {
  const seed = thread({ thread_id: 'steered-thread', messages: [] });
  let settled = false;
  let subscription: number | undefined;
  const created = '2026-12-07T09:52:43Z';
  const history = () => {
    const row: ReadingNode = { key: { kind: 'item', id: 'steer:guide' }, revision: settled ? 2 : 1, created_at: created, turn_id: 'turn', run_id: 'run',
      item: { kind: 'steering', canonical_ordinal: 2, text: 'continue', steering: settled ? { status: outcome, reason: outcome === 'cancelled' ? 'stopped' : undefined } : { status: 'pending' } } };
    return publishedTranscript(seed, [row], 0, { leaf: settled ? 'retried' : 'accepted', current: { view_version: row.revision } });
  };
  const baseline = (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(baseline);
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) subscription = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  const selector = '[data-flower-message-id="steer:guide"]';
  await waitFor(() => Boolean(root.querySelector(`${selector} [data-flower-steering-status="pending"]`)));
  const bubble = root.querySelector(selector);
  const waiting = bubble?.querySelector('[role="status"][aria-label="Sent · Waiting to be applied"]');
  expect(waiting?.querySelector('svg')).toBeTruthy();
  expect(bubble?.textContent).not.toContain('Sent · Waiting to be applied');
  expect(bubble?.querySelector('.flower-message-send-spinner')).toBeNull();
  settled = true;
  const { current } = await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000));
  live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: subscription });
  await waitFor(() => !root.querySelector(`${selector} [data-flower-steering-status="pending"]`));
  expect(root.querySelectorAll(selector)).toHaveLength(1);
  expect(root.querySelector(selector)).toBe(bubble);
  expect(bubble?.textContent).toContain('continue');
  if (outcome === 'cancelled') expect(bubble?.querySelector('[data-flower-steering-status="cancelled"]')).not.toBeNull();
  else expect(bubble?.querySelector('[data-flower-steering-status]')).toBeNull();
});
