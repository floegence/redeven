import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocalApiError } from '../services/localApi';
import {
  aiReadinessFromLocalApiError,
  createAIReadinessController,
  normalizeAIReadinessSnapshot,
  type AIReadinessSnapshot,
} from './aiReadiness';

const ready = (): AIReadinessSnapshot => ({
  state: 'ready',
  reason_code: '',
  retryable: false,
  safe_to_retry: false,
});

const inspecting = (): AIReadinessSnapshot => ({
  state: 'inspecting',
  reason_code: '',
  retryable: false,
  safe_to_retry: false,
});

const busy = (): AIReadinessSnapshot => ({
  state: 'blocked',
  reason_code: 'temporarily_blocked',
  retryable: true,
  safe_to_retry: true,
});

async function flushAsync(): Promise<void> {
  for (let step = 0; step < 10; step += 1) await Promise.resolve();
}

function deferred<T>(): Readonly<{
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

class TestVisibilitySource {
  visibilityState: DocumentVisibilityState = 'visible';
  private listeners = new Set<() => void>();

  addEventListener(_type: 'visibilitychange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'visibilitychange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  setVisibility(state: DocumentVisibilityState): void {
    this.visibilityState = state;
    for (const listener of this.listeners) listener();
  }

  listenerCount(): number {
    return this.listeners.size;
  }
}

describe('AI readiness model', () => {
  it('preserves the storage optimization startup phase', () => {
    expect(normalizeAIReadinessSnapshot({
      state: 'optimizing', reason_code: '', retryable: false, safe_to_retry: false,
      startup_phase: 'optimizing',
    })).toMatchObject({ state: 'optimizing', startup_phase: 'optimizing' });
  });

  it('preserves safe diagnostics while startup is inspecting', () => {
    expect(normalizeAIReadinessSnapshot({
      state: 'inspecting',
      reason_code: '',
      retryable: false,
      safe_to_retry: false,
      trace_id: 'ai-start-3',
      startup_phase: 'inspecting',
    })).toEqual({
      state: 'inspecting',
      reason_code: '',
      retryable: false,
      safe_to_retry: false,
      trace_id: 'ai-start-3',
      startup_phase: 'inspecting',
    });
  });

  it('preserves safe recovering diagnostics without exposing raw storage details', () => {
    expect(normalizeAIReadinessSnapshot({
      state: 'recovering',
      reason_code: 'temporarily_blocked',
      retryable: true,
      safe_to_retry: true,
      trace_id: 'ai-start-2a',
      startup_phase: 'recovering',
      retry_reason: 'temporary_store_open',
      raw_path: '/private/agent.sqlite',
    })).toEqual({
      state: 'recovering',
      reason_code: 'temporarily_blocked',
      retryable: true,
      safe_to_retry: true,
      trace_id: 'ai-start-2a',
      startup_phase: 'recovering',
      retry_reason: 'temporary_store_open',
    });
  });

  it('accepts only a counted host-settings degraded state', () => {
    expect(normalizeAIReadinessSnapshot({
      state: 'degraded', reason_code: 'host_thread_settings_missing', issue_count: 2,
      retryable: false, safe_to_retry: false,
    })).toEqual({
      state: 'degraded', reason_code: 'host_thread_settings_missing', issue_count: 2,
      retryable: false, safe_to_retry: false,
    });
    expect(normalizeAIReadinessSnapshot({
      state: 'degraded', reason_code: 'host_thread_settings_missing', issue_count: 0,
      retryable: false, safe_to_retry: false,
    }).state).toBe('blocked');
  });

  it('normalizes only sanitized wire facts', () => {
    expect(normalizeAIReadinessSnapshot({
      state: 'blocked',
      reason_code: ' store_io_error ',
      retryable: true,
      safe_to_retry: true,
      secret_path: '/private/store.db',
    })).toEqual({
      state: 'blocked',
      reason_code: 'store_io_error',
      retryable: true,
      safe_to_retry: true,
    });

  });

  it.each([
    { ...busy(), state: 'future_state' },
    { ...busy(), reason_code: 'database /private/store.db' },
    { ...ready(), reason_code: 'future_reason' },
    { ...busy(), retryable: 1 },
    { ...busy(), retryable: false, safe_to_retry: true },
    { ...busy(), reason_code: 'obsolete_startup_reason' },
    { ...ready(), reason_code: 'store_io_error' },
    { state: 'ready' },
    null,
  ])('fails closed for an unknown or malformed contract: %#', (value) => {
    expect(normalizeAIReadinessSnapshot(value)).toEqual({
      state: 'blocked',
      reason_code: 'ai_readiness_contract_error',
      retryable: false,
      safe_to_retry: false,
    });
  });

  it('extracts error facts only from LocalApiError.data.readiness', () => {
    expect(aiReadinessFromLocalApiError(new LocalApiError({
      message: 'irrelevant',
      data: { readiness: busy() },
    }))).toEqual(busy());

    expect(aiReadinessFromLocalApiError(new Error(JSON.stringify({ readiness: ready() })))).toBeNull();
    expect(aiReadinessFromLocalApiError(new LocalApiError({
      message: JSON.stringify({ readiness: ready() }),
      data: null,
    }))).toBeNull();
  });
});

describe('createAIReadinessController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not start or report an in-flight load when autoStart is false', async () => {
    const request = vi.fn(async () => ready());
    const controller = createAIReadinessController({
      request,
      visibilitySource: null,
      autoStart: false,
    });

    await flushAsync();
    expect(request).not.toHaveBeenCalled();
    expect(controller.loading()).toBe(false);

    await controller.refresh();
    expect(request).toHaveBeenCalledOnce();
    expect(controller.snapshot()).toEqual(ready());
    controller.dispose();
  });

  it('loads the current typed snapshot from the readiness endpoint', async () => {
    const request = vi.fn(async () => ready());
    const controller = createAIReadinessController({ request, visibilitySource: null });

    expect(controller.loading()).toBe(true);
    await flushAsync();

    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith('/_redeven_proxy/api/ai/readiness', { method: 'GET', signal: expect.any(AbortSignal) });
    expect(controller.loading()).toBe(false);
    expect(controller.snapshot()).toEqual(ready());
    controller.dispose();
  });

  it('fails closed when a synchronous request transport returns no readiness payload', async () => {
    const request = vi.fn(() => undefined);
    const refreshController = createAIReadinessController({
      request,
      visibilitySource: null,
      autoStart: false,
    });

    await expect(refreshController.refresh()).resolves.toEqual({
      state: 'blocked',
      reason_code: 'ai_readiness_contract_error',
      retryable: false,
      safe_to_retry: false,
    });
    expect(refreshController.loading()).toBe(false);
    refreshController.dispose();

    const retryController = createAIReadinessController({
      request,
      visibilitySource: null,
      autoStart: false,
    });
    await expect(retryController.retry()).resolves.toEqual({
      state: 'blocked',
      reason_code: 'ai_readiness_contract_error',
      retryable: false,
      safe_to_retry: false,
    });
    expect(retryController.retryPending()).toBe(false);
    expect(request.mock.calls).toEqual([
      ['/_redeven_proxy/api/ai/readiness', { method: 'GET', signal: expect.any(AbortSignal) }],
      ['/_redeven_proxy/api/ai/readiness/retry', { method: 'POST', signal: expect.any(AbortSignal) }],
    ]);
    retryController.dispose();
  });

  it.each([
    [new Error('transport failure'), 'unavailable'],
    [new LocalApiError({ message: 'locked', status: 423 }), 'access'],
    [new LocalApiError({ message: 'upstream unavailable', status: 503 }), 'unavailable'],
  ] as const)('keeps a failed request separate from the store status (%s)', async (error, failure) => {
    const request = vi.fn(() => {
      throw error;
    });
    const controller = createAIReadinessController({ request, visibilitySource: null });

    await flushAsync();

    expect(controller.snapshot()).toEqual({
      state: 'blocked',
      reason_code: '',
      requestFailure: failure,
      retryable: false,
      safe_to_retry: false,
    });
    expect(controller.loading()).toBe(false);
    controller.dispose();
  });

  it('uses LocalApiError.data.readiness without parsing its message', async () => {
    const request = vi.fn(async () => {
      throw new LocalApiError({
        message: JSON.stringify({ readiness: ready() }),
        data: { readiness: busy() },
      });
    });
    const controller = createAIReadinessController({ request, visibilitySource: null });

    await flushAsync();

    expect(controller.snapshot()).toEqual(busy());
    controller.dispose();
  });

  it('leaves retries user-controlled after a terminal temporary block', async () => {
    const request = vi.fn(async () => busy());
    const controller = createAIReadinessController({
      request,
      visibilitySource: null,
      foregroundDelayMs: 10,
    });
    await flushAsync();
    await vi.advanceTimersByTimeAsync(100);
    await flushAsync();

    expect(request.mock.calls).toEqual([
      ['/_redeven_proxy/api/ai/readiness', { method: 'GET', signal: expect.any(AbortSignal) }],
    ]);
    expect(controller.retryPending()).toBe(false);
    controller.dispose();
  });

  it('records one long-start completion after thirty seconds', async () => {
    vi.setSystemTime(new Date('2026-09-01T00:00:00Z'));
    const responses = [inspecting(), ready(), ready()];
    const request = vi.fn(async () => responses.shift() ?? ready());
    const controller = createAIReadinessController({
      request,
      visibilitySource: null,
      foregroundDelayMs: 60_000,
    });
    await flushAsync();
    expect(controller.busyStartedAt()).not.toBeNull();
    expect(controller.longStartupReadySequence()).toBe(0);
    await vi.advanceTimersByTimeAsync(30_000);
    await controller.refresh();
    expect(controller.snapshot()).toEqual(ready());
    expect(controller.busyStartedAt()).toBeNull();
    expect(controller.startupElapsedMs()).toBe(30_000);
    expect(controller.longStartupReadySequence()).toBe(1);
    await controller.refresh();
    expect(controller.longStartupReadySequence()).toBe(1);
    controller.dispose();
  });

  it('freezes elapsed startup time when processing stops', async () => {
    vi.setSystemTime(new Date('2026-09-01T00:00:00Z'));
    const responses: AIReadinessSnapshot[] = [inspecting(), {
      state: 'blocked',
      reason_code: 'store_io_error',
      retryable: false,
      safe_to_retry: false,
    }];
    const request = vi.fn(async () => responses.shift()!);
    const controller = createAIReadinessController({
      request,
      visibilitySource: null,
      foregroundDelayMs: 60_000,
    });
    await flushAsync();
    await vi.advanceTimersByTimeAsync(10_000);
    await controller.refresh();

    expect(controller.snapshot().state).toBe('blocked');
    expect(controller.busyStartedAt()).toBeNull();
    expect(controller.startupElapsedMs()).toBe(10_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(controller.startupElapsedMs()).toBe(10_000);
    controller.dispose();
  });

  it('polls transient states more slowly while hidden and reschedules on visibility changes', async () => {
    const visibilitySource = new TestVisibilitySource();
    visibilitySource.setVisibility('hidden');
    const request = vi.fn(async () => inspecting());
    const controller = createAIReadinessController({
      request,
      visibilitySource,
      foregroundDelayMs: 10,
      backgroundDelayMs: 100,
    });
    await flushAsync();

    await vi.advanceTimersByTimeAsync(50);
    expect(request).toHaveBeenCalledTimes(1);

    visibilitySource.setVisibility('visible');
    await vi.advanceTimersByTimeAsync(9);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(2);

    controller.dispose();
    expect(visibilitySource.listenerCount()).toBe(0);
  });

  it('deduplicates manual retries and exposes pending state synchronously', async () => {
    const retryResponse = deferred<AIReadinessSnapshot>();
    const request = vi.fn((url: string) => {
      if (url.endsWith('/retry')) return retryResponse.promise;
      return Promise.resolve(busy());
    });
    const controller = createAIReadinessController({
      request,
      visibilitySource: null,
    });
    await flushAsync();

    const first = controller.retry();
    const second = controller.retry();
    const refreshDuringRetry = controller.refresh();
    expect(first).toBe(second);
    expect(first).toBe(refreshDuringRetry);
    expect(controller.retryPending()).toBe(true);
    expect(request.mock.calls.filter(([url]) => String(url).endsWith('/retry'))).toHaveLength(1);

    retryResponse.resolve(ready());
    await first;
    expect(controller.retryPending()).toBe(false);
    expect(controller.snapshot()).toEqual(ready());
    controller.dispose();
  });

  it('does not allow an older request generation to overwrite a retry result', async () => {
    const initialResponse = deferred<AIReadinessSnapshot>();
    const request = vi.fn((url: string) => (
      url.endsWith('/retry') ? Promise.resolve(ready()) : initialResponse.promise
    ));
    const controller = createAIReadinessController({ request, visibilitySource: null });

    await controller.retry();
    expect(controller.snapshot()).toEqual(ready());
    expect(controller.loading()).toBe(false);

    initialResponse.resolve(busy());
    await flushAsync();
    expect(controller.snapshot()).toEqual(ready());
    controller.dispose();
  });

  it('observes a transport rejection when paused in the same turn', async () => {
    const aborted = vi.fn();
    const request = vi.fn((_url: string, init: RequestInit) => {
      init.signal!.onabort = aborted;
      return Promise.reject(new Error('Connection closed'));
    });
    const controller = createAIReadinessController({ request, visibilitySource: null, autoStart: false });
    const first = controller.refresh();
    controller.pause();
    await first;
    expect(aborted).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(controller.snapshot().state).toBe('unavailable');
    expect(controller.loading()).toBe(false);
    controller.dispose();
  });

  it('pauses an in-flight generation and prevents its late result from scheduling polls', async () => {
    const firstResponse = deferred<AIReadinessSnapshot>();
    const request = vi.fn()
      .mockImplementationOnce(() => firstResponse.promise)
      .mockResolvedValue(ready());
    const controller = createAIReadinessController({
      request,
      visibilitySource: null,
      foregroundDelayMs: 10,
      autoStart: false,
      initialPaused: true,
    });

    const firstRefresh = controller.resume();
    expect(request).toHaveBeenCalledTimes(1);
    expect(controller.loading()).toBe(true);

    controller.pause();
    expect(controller.loading()).toBe(false);
    expect(controller.busyStartedAt()).toBeNull();
    expect(controller.snapshot().state).toBe('unavailable');
    await controller.refresh();
    await controller.retry();
    expect(request).toHaveBeenCalledTimes(1);

    firstResponse.resolve(inspecting());
    await firstRefresh;
    await vi.advanceTimersByTimeAsync(100);
    await flushAsync();
    expect(request).toHaveBeenCalledTimes(1);
    expect(controller.snapshot().state).toBe('unavailable');

    await controller.resume();
    expect(request).toHaveBeenCalledTimes(2);
    expect(controller.snapshot()).toEqual(ready());
    controller.dispose();
  });

  it('blocks manual requests until an initially paused controller is resumed', async () => {
    const request = vi.fn().mockResolvedValue(ready());
    const controller = createAIReadinessController({
      request,
      visibilitySource: null,
      initialPaused: true,
    });

    expect(controller.loading()).toBe(false);
    await controller.refresh();
    await controller.retry();
    expect(request).not.toHaveBeenCalled();

    await controller.resume();
    await controller.resume();
    expect(request).toHaveBeenCalledTimes(1);
    expect(controller.snapshot()).toEqual(ready());
    controller.dispose();
  });

  it('clears a scheduled poll while paused and resumes with one GET', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(inspecting())
      .mockResolvedValue(ready());
    const controller = createAIReadinessController({
      request,
      visibilitySource: null,
      foregroundDelayMs: 10,
      initialPaused: true,
    });
    await controller.resume();
    expect(controller.busyStartedAt()).not.toBeNull();

    controller.pause();
    await vi.advanceTimersByTimeAsync(100);
    await controller.retry();
    expect(request.mock.calls).toEqual([
      ['/_redeven_proxy/api/ai/readiness', { method: 'GET', signal: expect.any(AbortSignal) }],
    ]);
    expect(controller.busyStartedAt()).toBeNull();

    await controller.resume();
    expect(request.mock.calls).toEqual([
      ['/_redeven_proxy/api/ai/readiness', { method: 'GET', signal: expect.any(AbortSignal) }],
      ['/_redeven_proxy/api/ai/readiness', { method: 'GET', signal: expect.any(AbortSignal) }],
    ]);
    expect(controller.snapshot()).toEqual(ready());
    controller.dispose();
  });

  it('stops timers, listeners, and late publications when disposed', async () => {
    const visibilitySource = new TestVisibilitySource();
    const response = deferred<AIReadinessSnapshot>();
    const request = vi.fn(() => response.promise);
    const controller = createAIReadinessController({
      request,
      visibilitySource,
      foregroundDelayMs: 10,
    });

    const beforeDispose = controller.snapshot();
    controller.dispose();
    response.resolve(inspecting());
    await flushAsync();
    await vi.advanceTimersByTimeAsync(100);

    expect(controller.snapshot()).toEqual(beforeDispose);
    expect(request).toHaveBeenCalledTimes(1);
    expect(visibilitySource.listenerCount()).toBe(0);
  });
});

it.each(['refresh', 'retry', 'stop'] as const)('keeps a slow %s owned until explicit pause without replay', async (command) => {
  vi.useFakeTimers();
  const response = deferred<AIReadinessSnapshot>();
  const request = vi.fn().mockResolvedValueOnce({ ...inspecting(), stoppable: true }).mockImplementationOnce(() => response.promise).mockResolvedValue(ready());
  const controller = createAIReadinessController({ request, autoStart: false, visibilitySource: null });
  await controller.refresh();
  const pending = controller[command]();
  await vi.advanceTimersByTimeAsync(300_000);
  expect(request).toHaveBeenCalledTimes(2);
  expect(controller.snapshot().state).not.toBe('blocked');
  const signal = request.mock.calls[1][1].signal as AbortSignal;
  expect(signal.aborted).toBe(false);
  controller.pause(); await pending;
  expect(signal.aborted).toBe(true);
  await controller.resume();
  response.resolve({ ...inspecting(), state: 'stopped' }); await flushAsync();
  expect(controller.snapshot()).toEqual(ready());
  expect(request).toHaveBeenCalledTimes(3); controller.dispose();
});

it('stops immediately, deduplicates stop requests, and polls until rollback completes', async () => {
  const response = deferred<AIReadinessSnapshot>();
  const request = vi.fn().mockResolvedValueOnce({ ...inspecting(), stoppable: true }).mockImplementationOnce(() => response.promise);
  const controller = createAIReadinessController({ request, autoStart: false, visibilitySource: null });
  await controller.refresh();
  const pending = controller.stop();
  expect(controller.snapshot().state).toBe('stopping');
  expect(controller.stop()).toBe(pending);
  expect(controller.refresh()).toBe(pending);
  expect(controller.retry()).toBe(pending);
  response.resolve({ ...inspecting(), state: 'stopped' });
  await pending;
  expect(controller.snapshot().state).toBe('stopped');
  expect(controller.busyStartedAt()).toBeNull();
  expect(request.mock.calls.filter(([url]) => String(url).endsWith('/stop'))).toHaveLength(1);
  controller.dispose();
});

it('retains known work totals and rejects impossible progress', () => {
  expect(normalizeAIReadinessSnapshot({ ...inspecting(), state: 'indexing', work_completed: 3, work_total: 10, stoppable: true })).toMatchObject({ state: 'indexing', work_completed: 3, work_total: 10, stoppable: true });
  expect(normalizeAIReadinessSnapshot({ ...inspecting(), work_completed: 11, work_total: 10 }).reason_code).toBe('ai_readiness_contract_error');
});

it('ignores a pre-stop refresh and never leaves loading stuck after cancellation', async () => {
  const oldRefresh = deferred<AIReadinessSnapshot>();
  const stopResponse = deferred<AIReadinessSnapshot>();
  const request = vi.fn()
    .mockResolvedValueOnce({ ...inspecting(), stoppable: true })
    .mockImplementationOnce(() => oldRefresh.promise)
    .mockImplementationOnce(() => stopResponse.promise);
  const controller = createAIReadinessController({ request, autoStart: false, visibilitySource: null });
  await controller.refresh();
  const old = controller.refresh();
  expect(controller.loading()).toBe(true);
  const stopping = controller.stop();
  expect(controller.loading()).toBe(false);
  oldRefresh.resolve(ready());
  await old;
  expect(controller.snapshot().state).toBe('stopping');
  stopResponse.resolve({ ...inspecting(), state: 'stopped' });
  await stopping;
  expect(controller.loading()).toBe(false);
  expect(controller.snapshot().state).toBe('stopped');
  controller.dispose();
});
