// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import type { FlowerHistoryRequest, FlowerLiveStreamEnvelope } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, deferred, disposeRenderedSurface, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it('opens uncached conversations on fresh mounts while repeated handshakes fail and hands off to the live observer', async () => {
  const entries = [thread(), thread({ thread_id: 'peer', title: 'Other conversation' })];
  const listThreads = vi.fn(async () => entries);
  let recover = false;
  const connectLiveStream = vi.fn(async function* ({ signal }: { signal: AbortSignal }): AsyncGenerator<FlowerLiveStreamEnvelope> {
    if (!recover) throw Object.assign(new Error('subscription recovering'), { status: 503 });
    yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'new-observer', summaries: entries };
    if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
  });
  const held = deferred<void>();
  const loadHistory = vi.fn(async (id: string, request: FlowerHistoryRequest) => {
    if (!request.observer_id && id === 'peer') await held.promise;
    const detail = liveBootstrap(entries.find(entry => entry.thread_id === id)!, 7);
    return detail;
  });
  const loadThread = vi.fn(async () => { throw new Error('unexpected full read'); });
  const mount = () => renderSurfaceWithAdapterProps({ ...adapter(), listThreads, loadThread, loadHistory, connectLiveStream }, {});
  for (let index = 0; index < 2; index++) {
    const root = mount();
    try {
      await waitFor(() => Boolean(root.querySelector('[data-thread-id="peer"] button')));
      root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
      await waitFor(() => loadHistory.mock.calls.some(([id, request]) => id === 'peer' && !request.observer_id));
      if (!index) {
        await waitFor(() => connectLiveStream.mock.calls.length >= 2);
        held.resolve();
      }
      await waitFor(() => Boolean(root.querySelector('[data-flower-message-id]')));
      expect(listThreads).toHaveBeenCalledTimes(index + 1);
      expect(loadHistory.mock.calls.filter(([id, request]) => id === 'peer' && !request.observer_id)).toHaveLength(index + 1);
      if (index) {
        recover = true;
        await waitFor(() => loadHistory.mock.calls.some(([id, request]) => id === 'peer' && request.observer_id === 'new-observer'), 3000);
        expect(root.querySelector('[data-flower-message-id]')).not.toBeNull();
      }
    } finally { disposeRenderedSurface(root); }
  }
  expect(loadThread).not.toHaveBeenCalled();
});

it.each([401, 403, 423, 426])('never starts independent history after a terminal %i handshake', async status => {
  const base = adapter();
  const loadHistory = vi.fn(async () => liveBootstrap(thread(), 1));
  const root = renderSurfaceWithAdapterProps({ ...base, loadHistory,
    async *connectLiveStream(): AsyncGenerator<FlowerLiveStreamEnvelope> {
      yield Promise.reject(Object.assign(new Error('terminal'), { status }));
    },
  }, {});
  try {
    await waitFor(() => Boolean(root.querySelector('.flower-warmup-panel button')));
    expect(base.listThreads).not.toHaveBeenCalled();
    expect(loadHistory).not.toHaveBeenCalled();
  } finally { disposeRenderedSurface(root); }
});
