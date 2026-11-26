import { expect, it, vi } from 'vitest';
import { adapter, deferred, flush, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it.each([
  ['early', 'live'], ['late', 'live'], ['early', 'http'], ['late', 'http'],
] as const)('isolates the %s failure of the initially focused detail over %s', async (timing, transport) => {
  const a = thread({ thread_id: 'broken', title: 'Broken', messages: [] });
  const b = thread({ thread_id: 'healthy', title: 'Healthy' });
  const peer = thread({ thread_id: 'unselected', title: 'Unselected', messages: [] });
  const list = deferred<typeof a[]>();
  const bad = deferred<ReturnType<typeof liveBootstrap>>();
  const load = vi.fn(async (id: string) => {
    if (id === a.thread_id) return bad.promise;
    expect(id).toBe(b.thread_id);
    return liveBootstrap(b, 1);
  });
  const base = adapter(true);
  const surface = renderSurfaceWithAdapterProps({ ...base, disableLiveStream: transport === 'http', listThreadLiveEvents: undefined,
    listThreads: () => list.promise, loadThread: load, loadHistory: load,
  }, { focusThreadRequest: { request_id: 'restore-A', thread_id: a.thread_id } });
  // Live selection starts from the stream inventory. HTTP detail and list can race.
  if (transport === 'live') list.resolve([a, b, peer]);
  await waitFor(() => load.mock.calls.some(([id]) => id === a.thread_id));
  if (timing === 'early') { bad.reject(new Error('Broken conversation detail')); await flush(); }
  if (transport === 'http') list.resolve([a, b, peer]);
  const selectB = () => surface.querySelector<HTMLButtonElement>('[data-thread-id="healthy"] .flower-thread-card-select-button');
  await waitFor(() => Boolean(selectB()));
  expect(surface.querySelector('.flower-warmup')).toBeNull();
  expect(load.mock.calls.every(([id]) => id === a.thread_id)).toBe(true);
  selectB()!.click();
  await waitFor(() => Boolean(surface.querySelector('[data-flower-message-id="m1"]')));
  const editor = surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  editor.value = 'Healthy draft';
  editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
  if (timing === 'late') { bad.reject(new Error('Late failure from A')); await flush(); }
  expect(surface.querySelector('[data-flower-message-id="m1"]')?.textContent).toContain('Plan deploy');
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')?.value).toBe('Healthy draft');
  expect(surface.textContent).not.toContain('Late failure from A');
  surface.querySelector<HTMLButtonElement>('button[aria-label="New chat"]')!.click();
  await waitFor(() => Boolean(surface.querySelector('.flower-empty-state')));
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')?.value).toBe('');
  expect(base.launchTurn).not.toHaveBeenCalled();
});
