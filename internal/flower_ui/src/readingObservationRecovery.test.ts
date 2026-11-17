// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createReadingObservationRecovery } from './readingObservationRecovery';

afterEach(() => vi.useRealTimers());

it('coalesces each repair, paces repeated invalidations and never exhausts visible demand', async () => {
  vi.useFakeTimers();
  const owner = createReadingObservationRecovery();
  const signal = new AbortController().signal;
  const read = vi.fn(async () => {});
  for (let attempt = 0; attempt < 9; attempt++) {
    expect(owner.schedule('epoch:thread', signal, read)).toBe(true);
    expect(owner.schedule('epoch:thread', signal, read)).toBe(false);
    await vi.advanceTimersByTimeAsync(199);
    expect(read).toHaveBeenCalledTimes(attempt);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(attempt + 1);
  }
  owner.healthy();
  owner.schedule('epoch:thread', signal, read);
  await vi.advanceTimersByTimeAsync(200);
  expect(read).toHaveBeenCalledTimes(10);
  owner.reset();
  expect(vi.getTimerCount()).toBe(0);
});

it('cancels pending and in-flight repair on navigation and reconnect without affecting a sibling owner', async () => {
  vi.useFakeTimers();
  const root = createReadingObservationRecovery(), child = createReadingObservationRecovery();
  const navigation = new AbortController();
  const read = vi.fn(async (signal: AbortSignal) => new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true })));
  const childRead = vi.fn(async () => {});
  root.schedule('root', navigation.signal, read); child.schedule('child', navigation.signal, childRead);
  await vi.advanceTimersByTimeAsync(200);
  root.reset();
  expect(read.mock.calls[0][0].aborted).toBe(true);
  expect(childRead).toHaveBeenCalledOnce();
  root.schedule('replacement', navigation.signal, read);
  navigation.abort();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(read).toHaveBeenCalledOnce();
  root.reset(); child.reset();
  expect(vi.getTimerCount()).toBe(0);
});

it('retains an invalidation received while the replacement baseline is settling', async () => {
  vi.useFakeTimers();
  const owner = createReadingObservationRecovery();
  const signal = new AbortController().signal;
  let finish!: () => void;
  const read = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  owner.schedule('epoch:thread', signal, read);
  await vi.advanceTimersByTimeAsync(200);
  expect(owner.schedule('epoch:thread', signal, read)).toBe(true);
  finish();
  await vi.advanceTimersByTimeAsync(599);
  expect(read).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  expect(read).toHaveBeenCalledTimes(2);
  finish();
  await vi.advanceTimersByTimeAsync(0);
  owner.reset();
  expect(vi.getTimerCount()).toBe(0);
});
