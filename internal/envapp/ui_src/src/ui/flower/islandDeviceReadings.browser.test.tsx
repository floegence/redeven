import { createRoot, createSignal } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { createIslandDeviceReadings } from './islandDeviceReadings';

const snapshot = { cpuUsage: 18, networkSpeedSent: 1024, networkSpeedReceived: 4096, timestampMs: 9 };
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); vi.useRealTimers(); vi.restoreAllMocks(); });

it('suspends reads without visible idle demand, coalesces reentry and rejects a retired session', async () => {
  vi.useFakeTimers();
  const [scope, setScope] = createSignal<number | null>(1);
  const [wanted, setWanted] = createSignal(false);
  let resolve!: (sample: typeof snapshot) => void;
  const read = vi.fn(() => new Promise<typeof snapshot>(done => { resolve = done; }));
  const sample = createRoot(cleanup => { dispose = cleanup; return createIslandDeviceReadings(scope, wanted, read); });
  await vi.advanceTimersByTimeAsync(30000);
  expect(read).not.toHaveBeenCalled();
  setWanted(true);
  await vi.advanceTimersByTimeAsync(6000);
  setWanted(false); setWanted(true);
  await vi.advanceTimersByTimeAsync(12000);
  expect(read).toHaveBeenCalledTimes(1);
  setScope(null); resolve(snapshot);
  await vi.advanceTimersByTimeAsync(12000);
  expect(sample()).toBeNull();
  setScope(2);
  await vi.advanceTimersByTimeAsync(240);
  resolve(snapshot);
  await vi.advanceTimersByTimeAsync(0);
  expect(sample()).toMatchObject({ cpuUsage: 18 });
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(read).toHaveBeenCalledTimes(2);
  hidden.mockReturnValue(false); document.dispatchEvent(new Event('visibilitychange'));
  expect(sample()).toBeNull();
  await vi.advanceTimersByTimeAsync(240);
  expect(read).toHaveBeenCalledTimes(3);
});

it('never shows fabricated zeroes or keeps calling after read access is denied', async () => {
  vi.useFakeTimers();
  const read = vi.fn().mockResolvedValueOnce({ ...snapshot, timestampMs: 0 }).mockRejectedValue(new Error('read permission denied'));
  const sample = createRoot(cleanup => { dispose = cleanup; return createIslandDeviceReadings(() => 1, () => true, read); });
  await vi.advanceTimersByTimeAsync(40000);
  expect(sample()).toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
});
