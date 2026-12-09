// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

import { FlowerReadDeadlineError } from './requestDeadline';
import { FlowerLiveSyncError } from './flowerLiveWire';
import { createLiveTransport } from './liveTransport';

function controlledConnections<T>() {
  const connections: {
    signal: AbortSignal;
    push: (value: T) => void;
    end: () => void;
    reject: (error: unknown) => void;
  }[] = [];
  const connect = vi.fn(({ signal }: Readonly<{ signal: AbortSignal }>) => {
    const values: IteratorResult<T>[] = [];
    let receive: ((value: IteratorResult<T>) => void) | undefined;
    let reject: ((error: unknown) => void) | undefined;
    const deliver = (value: IteratorResult<T>) => {
      if (receive) { receive(value); receive = undefined; reject = undefined; }
      else values.push(value);
    };
    // Ignore cancellation deliberately: stale adapters must never regain cache
    // ownership even when their pending read finishes after an abort.
    connections.push({ signal, push: value => deliver({ value, done: false }), end: () => deliver({ value: undefined, done: true }), reject: error => reject?.(error) });
    return {
      [Symbol.asyncIterator]: () => ({
        next: () => values.length ? Promise.resolve(values.shift()!) : new Promise<IteratorResult<T>>((resolve, fail) => { receive = resolve; reject = fail; }),
        return: async () => ({ value: undefined, done: true as const }),
      }),
    };
  });
  return { connect, connections };
}

afterEach(() => vi.useRealTimers());

describe('LiveTransport', () => {
  it('stops without publishing reactive boundaries into a disposing surface', async () => {
    const fixture = controlledConnections<number>();
    const onBoundary = vi.fn(), onState = vi.fn();
    const transport = createLiveTransport<number>();
    const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onBoundary, onState, onTerminalError: vi.fn() });
    onState.mockClear();
    stop();
    expect(fixture.connections[0].signal.aborted).toBe(true);
    expect(transport.state().status).toBe('stopped');
    expect(onBoundary).not.toHaveBeenCalled();
    expect(onState).not.toHaveBeenCalled();
    fixture.connections[0].end();
  });

  it('invalidates outstanding reads immediately on disconnect before reconnecting', async () => {
    vi.useFakeTimers();
    const transport = createLiveTransport<{ kind: string }>();
    let connectedEpoch = 0, disconnectedEpoch = 0;
    const stop = transport.start({
      connect: async function* () { yield { kind: 'ready' }; },
      onCurrent: () => { connectedEpoch = transport.connectionEpoch(); },
      onBoundary: () => { disconnectedEpoch = transport.connectionEpoch(); },
      onTerminalError: () => undefined,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(disconnectedEpoch).toBeGreaterThan(connectedEpoch);
    stop(); vi.useRealTimers();
  });
  it('rebuilds observation after a current-view failure without user action', async () => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const terminal = vi.fn();
    const onCurrent = vi.fn().mockImplementationOnce(() => { throw new Error('invalid current view'); });
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent, onTerminalError: terminal });
    fixture.connections[0].push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(301);
    expect(fixture.connect).toHaveBeenCalledTimes(2);
    expect(fixture.connections[0].signal.aborted).toBe(true);
    fixture.connections[1].push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(transport.state().status).toBe('ready');
    expect(fixture.connect).toHaveBeenCalledTimes(2);
    expect(terminal).not.toHaveBeenCalled();
    stop();
  });

});

describe('LiveTransport recovery ownership', () => {
  it('keeps its scheduled retry when recoverable failures arrive during backoff', async () => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const onTerminalError = vi.fn(); const onBoundary = vi.fn();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onBoundary, onTerminalError, isReady: value => value.kind === 'ready' });
    const firstEpoch = transport.connectionEpoch();
    fixture.connections[0].end();
    await vi.advanceTimersByTimeAsync(0);
    const retryEpoch = transport.connectionEpoch();
    expect(fixture.connections[0].signal.aborted).toBe(true);
    expect(transport.state().status).toBe('reconnecting');
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(150);
    transport.fail(new DOMException('Superseded read', 'AbortError'), retryEpoch);
    transport.fail({ status: 403 }, firstEpoch);
    transport.fail(new FlowerLiveSyncError('Observation gap'), retryEpoch);
    transport.fail(new Error('Read unavailable'), retryEpoch);
    expect(transport.state().status).toBe('reconnecting');
    expect(transport.connectionEpoch()).toBe(retryEpoch);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(151);
    expect(fixture.connect).toHaveBeenCalledTimes(2);
    fixture.connections[1].push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.state().status).toBe('ready');
    expect(onBoundary).toHaveBeenCalledOnce();
    expect(onTerminalError).not.toHaveBeenCalled();
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lets a current terminal authorization failure cancel reconnect backoff', async () => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const onTerminalError = vi.fn();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onTerminalError });
    fixture.connections[0].end();
    await vi.advanceTimersByTimeAsync(0);
    const retryEpoch = transport.connectionEpoch();
    const error = Object.assign(new Error('authorization revoked'), { status: 403 });
    transport.fail(error, retryEpoch);
    expect(transport.state()).toMatchObject({ status: 'failed', error });
    expect(onTerminalError).toHaveBeenCalledExactlyOnceWith(error);
    expect(vi.getTimerCount()).toBe(0);
    stop();
  });

  it.each([['2', 2_000], ['120', 60_000]])('honors Retry-After %s within the cap', async (retryAfter, delay) => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const fixture = controlledConnections<{ kind: string }>();
    const terminal = vi.fn();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onTerminalError: terminal });
    try {
      fixture.connections[0].reject({ status: 429, retryAfter });
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(fixture.connect).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      expect(fixture.connect).toHaveBeenCalledTimes(2);
      expect(terminal).not.toHaveBeenCalled();
    } finally { stop(); vi.restoreAllMocks(); }
  });

  it.each([503, 504])('recovers a lost subscription through HTTP %i handshakes without user action', async status => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const onCurrent = vi.fn(); const terminal = vi.fn();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent, onTerminalError: terminal, isReady: value => value.kind === 'ready' });
    fixture.connections[0].push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(0);
    const firstEpoch = transport.connectionEpoch();
    fixture.connections[0].reject(new FlowerLiveSyncError('subscription overflow'));
    await vi.advanceTimersByTimeAsync(301);
    fixture.connections[1].reject(Object.assign(new Error('baseline temporarily unavailable'), { status, code: 'unexpected_status' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.state().status).toBe('reconnecting');
    expect(fixture.connections[1].signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(601);
    expect(fixture.connect).toHaveBeenCalledTimes(3);
    fixture.connections[2].push({ kind: 'ready' });
    fixture.connections[0].push({ kind: 'stale' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(transport.state()).toEqual({ status: 'ready', connectionEpoch: transport.connectionEpoch() });
    expect(transport.connectionEpoch()).toBeGreaterThan(firstEpoch);
    expect(onCurrent.mock.calls.map(call => call[0])).toEqual([{ kind: 'ready' }, { kind: 'ready' }]);
    expect(terminal).not.toHaveBeenCalled();
    expect(fixture.connect).toHaveBeenCalledTimes(3);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('restarts through the same owner, aborts superseded connections, and rejects late frames and failures', async () => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const onCurrent = vi.fn(); const onBoundary = vi.fn(); const onTerminalError = vi.fn();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent, onBoundary, onTerminalError, isReady: value => value.kind === 'ready' });
    const firstEpoch = transport.connectionEpoch();
    fixture.connections[0]!.push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(0);
    onCurrent.mockClear();
    transport.restart(); transport.restart();
    const latestEpoch = transport.connectionEpoch();
    expect(fixture.connections.map(connection => connection.signal.aborted)).toEqual([true, false]);
    expect(latestEpoch).toBeGreaterThan(firstEpoch);
    fixture.connections[0]!.push({ kind: 'stale' });
    fixture.connections[0]!.reject(new Error('stale failure'));
    fixture.connections[1]!.push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(0);
    expect(onCurrent).toHaveBeenCalledExactlyOnceWith({ kind: 'ready' }, latestEpoch);
    expect(onTerminalError).not.toHaveBeenCalled();
    expect(transport.state()).toEqual({ status: 'ready', connectionEpoch: latestEpoch });
    expect(onBoundary).toHaveBeenCalledTimes(1);
    transport.fail(new Error('stale asynchronous application'), firstEpoch);
    expect(transport.state().status).toBe('ready');
    stop();
    expect(fixture.connections[1]!.signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a slow baseline alive until its owner reports failure or readiness', async () => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const onTerminalError = vi.fn();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onTerminalError, isReady: value => value.kind === 'ready' });
    fixture.connections[0]!.push({ kind: 'summary.batch' });
    await vi.advanceTimersByTimeAsync(300_000);
    expect(transport.state().status).toBe('connecting');
    expect(fixture.connections[0]!.signal.aborted).toBe(false);
    expect(fixture.connect).toHaveBeenCalledTimes(1);
    fixture.connections[0]!.push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(0);
    expect(onTerminalError).not.toHaveBeenCalled();
    expect(transport.state().status).toBe('ready');
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reconnects once after a deferred application failure and fences late failures', async () => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const onTerminalError = vi.fn(); const onBoundary = vi.fn();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onTerminalError, onBoundary, isReady: value => value.kind === 'ready' });
    fixture.connections[0]!.push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(0);
    const failedEpoch = transport.connectionEpoch();
    const error = new Error('deferred presentation failed');
    transport.fail(error, failedEpoch); transport.fail(error, failedEpoch);
    fixture.connections[0]!.push({ kind: 'late' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onTerminalError).not.toHaveBeenCalled();
    expect(onBoundary).toHaveBeenCalledOnce();
    expect(fixture.connect).toHaveBeenCalledTimes(2);
    fixture.connections[1].push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.state().status).toBe('ready');
    expect(vi.getTimerCount()).toBe(0);
    stop();
  });

  it.each(['eof', 'transport'])('retries %s and cancels a pending retry on manual restart', async (kind) => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const onTerminalError = vi.fn();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onTerminalError, isReady: value => value.kind === 'ready' });
    if (kind === 'eof') fixture.connections[0]!.end();
    else fixture.connections[0]!.reject(Object.assign(new Error('disconnected'), { code: 'transport' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.state().status).toBe('reconnecting');
    expect(onTerminalError).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(fixture.connect).toHaveBeenCalledTimes(2);
    fixture.connections[1]!.end();
    await vi.advanceTimersByTimeAsync(0);
    transport.restart();
    expect(fixture.connect).toHaveBeenCalledTimes(3);
    fixture.connections[2]!.push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fixture.connect).toHaveBeenCalledTimes(3);
    expect(transport.state().status).toBe('ready');
    stop();
  });

  it.each([400, 401, 403, 423, 426])('keeps HTTP %i actionable until an explicit restart', async status => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const onTerminalError = vi.fn();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onTerminalError, isReady: value => value.kind === 'ready' });
    const error = Object.assign(new Error('observation requires recovery'), { status, code: 'unexpected_status', retryAfter: '2' });
    fixture.connections[0]!.reject(error);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(transport.state()).toMatchObject({ status: 'failed', error });
    expect(fixture.connect).toHaveBeenCalledOnce();
    expect(onTerminalError).toHaveBeenCalledExactlyOnceWith(error);
    expect(vi.getTimerCount()).toBe(0);
    transport.restart();
    fixture.connections[1]!.push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.state().status).toBe('ready');
    stop();
  });

  it('keeps old cleanup handles from stopping a replacement owner', async () => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const transport = createLiveTransport<{ kind: string }>();
    const input = { ...fixture, onCurrent: vi.fn(), onTerminalError: vi.fn(), isReady: (value: { kind: string }) => value.kind === 'ready' };
    const stopFirst = transport.start(input);
    const stopSecond = transport.start(input);
    const epoch = transport.connectionEpoch();
    stopFirst();
    expect(transport.connectionEpoch()).toBe(epoch);
    expect(fixture.connections[1]!.signal.aborted).toBe(false);
    stopSecond();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fixture.connect).toHaveBeenCalledTimes(2);
    expect(transport.state().status).toBe('stopped');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retains a terminal failure through visibility cleanup and clears it only after a new ready', async () => {
    vi.useFakeTimers();
    const fixture = controlledConnections<{ kind: string }>();
    const transport = createLiveTransport<{ kind: string }>();
    const onTerminalError = vi.fn();
    const input = { ...fixture, onCurrent: vi.fn(), onTerminalError, isReady: (value: { kind: string }) => value.kind === 'ready' };
    const stopFirst = transport.start(input);
    const error = Object.assign(new Error('authorization required'), { status: 403, code: 'unexpected_status' });
    fixture.connections[0]!.reject(error);
    await vi.advanceTimersByTimeAsync(0);
    stopFirst();
    expect(transport.state()).toMatchObject({ status: 'failed', error });
    const stopSecond = transport.start(input);
    expect(transport.state()).toMatchObject({ status: 'connecting', error });
    fixture.connections[1]!.push({ kind: 'ready' });
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.state()).toEqual({ status: 'ready', connectionEpoch: transport.connectionEpoch() });
    expect(onTerminalError).toHaveBeenCalledExactlyOnceWith(error);
    stopSecond();
  });

  it('fences a retry callback already dispatched before manual restart', async () => {
    vi.useFakeTimers();
    const timeout = vi.spyOn(window, 'setTimeout');
    const fixture = controlledConnections<{ kind: string }>();
    const transport = createLiveTransport<{ kind: string }>();
    const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onTerminalError: vi.fn() });
    fixture.connections[0]!.end();
    await vi.advanceTimersByTimeAsync(0);
    const staleRetry = timeout.mock.calls.at(-1)![0] as () => void;
    transport.restart();
    const epoch = transport.connectionEpoch();
    staleRetry();
    expect(fixture.connect).toHaveBeenCalledTimes(2);
    expect(transport.connectionEpoch()).toBe(epoch);
    expect(fixture.connections[1]!.signal.aborted).toBe(false);
    stop(); timeout.mockRestore();
  });
});

it.each([401, 403, 423])('terminates observation after authorization status %s without retry', async (status) => {
  vi.useFakeTimers();
  const failure = Object.assign(new Error('not authorized'), { code: 'unexpected_status', status });
  const connect = vi.fn(() => ({ [Symbol.asyncIterator]: () => ({ next: async () => { throw failure; } }) }));
  const onTerminalError = vi.fn();
  const stop = createLiveTransport().start({ connect, onCurrent: vi.fn(), onTerminalError });
  try {
    await vi.advanceTimersByTimeAsync(60_000);
    expect(connect).toHaveBeenCalledOnce();
    expect(onTerminalError).toHaveBeenCalledExactlyOnceWith(failure);
  } finally { stop(); vi.useRealTimers(); }
});

it('recovers sync gaps through the same transport owner and fences repeated late failures', async () => {
  vi.useFakeTimers(); const h = controlledConnections<number>(); const terminal = vi.fn(); const boundary = vi.fn();
  const transport = createLiveTransport<number>(); const stop = transport.start({ connect: h.connect, onCurrent: () => undefined, onTerminalError: terminal, onBoundary: boundary });
  const epoch = transport.connectionEpoch(); transport.fail(new FlowerLiveSyncError('version gap'), epoch);
  expect(transport.state().status).toBe('reconnecting'); expect(boundary).toHaveBeenCalledOnce(); expect(terminal).not.toHaveBeenCalled();
  transport.fail(new FlowerLiveSyncError('late gap'), epoch);
  await vi.advanceTimersByTimeAsync(301); expect(h.connect).toHaveBeenCalledTimes(2);
  stop(); expect(vi.getTimerCount()).toBe(0);
});

// HTTP reading-interest baselines use the same owner as the stream. A transient
// read failure must fence old frames and reconnect, not leave the workspace dead.
it.each([
  new FlowerReadDeadlineError('read timed out'),
  Object.assign(new Error('read transport failed'), { code: 'transport' }),
  Object.assign(new Error('temporary HTTP failure'), { status: 503, code: 'HTTP_ERROR' }),
])('recovers a transient asynchronous baseline failure', async error => {
  vi.useFakeTimers();
  const fixture = controlledConnections<{ kind: string }>();
  const terminal = vi.fn(); const boundary = vi.fn();
  const transport = createLiveTransport<{ kind: string }>();
  const stop = transport.start({ ...fixture, onCurrent: vi.fn(), onTerminalError: terminal, onBoundary: boundary });
  const epoch = transport.connectionEpoch();
  transport.fail(error, epoch);
  expect(transport.state().status).toBe('reconnecting');
  expect(fixture.connections[0].signal.aborted).toBe(true);
  transport.fail(error, epoch);
  await vi.advanceTimersByTimeAsync(301);
  expect(fixture.connect).toHaveBeenCalledTimes(2);
  expect(boundary).toHaveBeenCalledOnce();
  expect(terminal).not.toHaveBeenCalled();
  stop();
});


it('awaits presentation capacity and never publishes ready from an obsolete owner', async () => {
  const fixture = controlledConnections<{ kind: string }>();
  const transport = createLiveTransport<{ kind: string }>();
  let release!: () => void;
  const onCurrent = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
  const terminal = vi.fn();
  const stop = transport.start({ ...fixture, onCurrent, onTerminalError: terminal, isReady: value => value.kind === 'ready' });
  fixture.connections[0].push({ kind: 'ready' });
  await Promise.resolve(); await Promise.resolve();
  expect(onCurrent).toHaveBeenCalledOnce();
  expect(transport.state().status).not.toBe('ready');
  stop(); release(); await Promise.resolve(); await Promise.resolve();
  expect(transport.state().status).not.toBe('ready');
  expect(terminal).not.toHaveBeenCalled();
});

 it('automatically recovers rate-limited observation without replaying commands', async () => {
  vi.useFakeTimers(); const fixture = controlledConnections<{kind:string}>();
  const terminal = vi.fn(); const transport = createLiveTransport<{kind:string}>();
  const stop = transport.start({...fixture,onCurrent:vi.fn(),onTerminalError:terminal,isReady:v=>v.kind==='ready'});
  fixture.connections[0].reject({status:429}); await vi.advanceTimersByTimeAsync(301);
  fixture.connections[1].push({kind:'ready'}); await vi.advanceTimersByTimeAsync(0);
  expect(transport.state().status).toBe('ready');expect(terminal).not.toHaveBeenCalled();stop();
 });
