import { expect, it, vi } from 'vitest';
import { createPluginFlowerExports } from '../host/pluginFlowerExports';
import type { FlowerSurfaceAdapter } from './contracts/flowerSurfaceContracts';

it('exports exact binary and empty files through the trusted destination action and retains pending download state', async () => {
  let finish!: () => void;
  const bridge = { exportFile: vi.fn(async () => new Promise<void>(resolve => { finish = resolve; })) };
  const bytes = new Uint8Array([0, 255, 1, 0]);
  const loadTaskFile = vi.fn(async () => new Blob([bytes], { type: 'application/pdf' }));
  const abort = new AbortController();
  const adapter = createPluginFlowerExports({ loadTaskFile } as unknown as FlowerSurfaceAdapter, bridge, abort.signal);
  const pending = adapter.downloadTaskFile!('thread-one', '/project/report.pdf', false);
  await vi.waitFor(() => expect(bridge.exportFile).toHaveBeenCalledOnce());
  expect(adapter.hasActiveTaskFileDownloads!('thread-one')).toBe(true);
  expect(adapter.hasActiveTaskFileDownloads!('thread-two')).toBe(false);
  expect(loadTaskFile).toHaveBeenCalledWith('thread-one', '/project/report.pdf', false, abort.signal, {complete:true});
  expect(bridge.exportFile).toHaveBeenLastCalledWith({ fileName: 'report.pdf', mediaType: 'application/pdf', bytes }, { signal: abort.signal });
  finish(); await pending;
  expect(adapter.hasActiveTaskFileDownloads!('thread-one')).toBe(false);
  const empty = adapter.exportFile!(new Blob([], { type: 'text/plain' }), 'empty.txt');
  await vi.waitFor(() => expect(bridge.exportFile).toHaveBeenCalledTimes(2));
  expect(bridge.exportFile).toHaveBeenLastCalledWith({ fileName: 'empty.txt', mediaType: 'text/plain', bytes: new Uint8Array() }, { signal: abort.signal });
  finish(); await empty;
  abort.abort();
  await expect(adapter.exportFile!(new Blob(['late']), 'late.txt')).rejects.toThrow();
  expect(bridge.exportFile).toHaveBeenCalledTimes(2);
});
