export type LiveTransportConnect<T> = (input: Readonly<{ signal: AbortSignal }>) => AsyncIterable<T>;

export type LiveTransportState = Readonly<{
  status: 'connecting' | 'ready' | 'reconnecting' | 'failed' | 'stopped';
  connectionEpoch: number;
  error?: unknown;
}>;

type LiveTransportInput<T> = Readonly<{
  connect: LiveTransportConnect<T>;
  onCurrent: (value: T, connectionEpoch: number) => void | Promise<void>;
  isReady?: (value: T) => boolean;
  onState?: (state: LiveTransportState) => void;
  onBoundary?: () => void;
  onTerminalError: (error: unknown) => void;
}>;

export type LiveTransport<T> = Readonly<{
  connectionEpoch: () => number;
  state: () => LiveTransportState;
  start(input: LiveTransportInput<T>): () => void;
  restart: () => void;
  fail: (error: unknown, connectionEpoch?: number) => void;
}>;

const RECONNECT_DELAYS_MS = [250, 500, 1_000, 2_000, 4_000, 10_000] as const;
const MAX_RETRY_AFTER_MS = 60_000;

export function lostHistoryObserver(error: unknown): boolean {
  const failure = error as { status?: number; code?: string } | undefined;
  return failure?.status === 409 && failure.code === 'flower_history_observer_unavailable';
}

export function canReadAfterStreamFailure(state: LiveTransportState): boolean {
  const failure = state.error as { status?: number; code?: string } | undefined;
  return state.status === 'failed' && failure?.code !== 'flower_live_version_error'
    && [400, 404, 405].includes(Number(failure?.status));
}

// Observation can always be rebuilt without replaying commands. Authorization
// and explicit protocol incompatibility require a user or software change.
function recoverable(error: unknown): boolean {
  if (error === undefined || lostHistoryObserver(error)) return true;
  const status = Number((error as { status?: unknown })?.status ?? 0);
  const code = String((error as { code?: unknown })?.code ?? '').trim();
  if (status >= 400 && status < 500) return status === 408 || status === 429;
  return code !== 'flower_live_version_error';
}

function retryAfterDelay(error: unknown): number | undefined {
  if (Number((error as { status?: unknown })?.status ?? 0) !== 429) return undefined;
  const raw = (error as { retryAfter?: unknown; retry_after?: unknown })?.retryAfter
    ?? (error as { retry_after?: unknown })?.retry_after;
  if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
  const value = String(raw).trim();
  if (!value) return undefined;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1_000 : Date.parse(value) - Date.now();
  return Number.isFinite(delay) && delay > 0 ? Math.min(MAX_RETRY_AFTER_MS, Math.round(delay)) : undefined;
}

type ConnectionAttempt = {
  epoch: number;
  controller: AbortController;
  connectedAt: number;
};

type TransportOwner<T> = {
  input: LiveTransportInput<T>;
  stopped: boolean;
  reconnectAttempt: number;
  attempt?: ConnectionAttempt;
  retryTimer?: number;
};

export function createLiveTransport<T>(): LiveTransport<T> {
  let epoch = 0;
  let owner: TransportOwner<T> | undefined;
  let state: LiveTransportState = { status: 'stopped', connectionEpoch: epoch };
  const setState = (current: TransportOwner<T>, status: LiveTransportState['status'], error?: unknown) => {
    state = { status, connectionEpoch: epoch, ...(error === undefined ? {} : { error }) };
    current.input.onState?.(state);
  };
  const currentAttempt = (current: TransportOwner<T>, attempt: ConnectionAttempt): boolean => (
    owner === current && !current.stopped && current.attempt === attempt && attempt.epoch === epoch
  );
  const invalidate = (current: TransportOwner<T>, notify = true) => {
    epoch++;
    if (current.retryTimer !== undefined) window.clearTimeout(current.retryTimer);
    current.retryTimer = undefined;
    const attempt = current.attempt;
    current.attempt = undefined;
    attempt?.controller.abort();
    if (notify) current.input.onBoundary?.();
  };
  const scheduleReconnect = (current: TransportOwner<T>, error?: unknown, connectedFor?: number) => {
    if (current.retryTimer !== undefined) return;
    if (connectedFor !== undefined && connectedFor >= 30_000) current.reconnectAttempt = 0;
    invalidate(current, false);
    const base = RECONNECT_DELAYS_MS[Math.min(current.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    current.reconnectAttempt++;
    const backoffDelay = Math.round(base * (0.8 + Math.random() * 0.4));
    const retryAfter = retryAfterDelay(error);
    const retryAfterJitter = retryAfter === undefined ? 0
      : Math.random() * Math.min(5_000, MAX_RETRY_AFTER_MS - retryAfter);
    const delay = Math.min(MAX_RETRY_AFTER_MS, Math.max(backoffDelay, retryAfter ?? 0) + retryAfterJitter);
    const retryEpoch = epoch;
    current.retryTimer = window.setTimeout(() => {
      if (owner !== current || current.stopped || epoch !== retryEpoch) return;
      current.retryTimer = undefined;
      connect(current, true);
    }, delay);
    current.input.onBoundary?.();
    setState(current, 'reconnecting', error);
  };
  const fail = (error: unknown, connectionEpoch = epoch) => {
    const current = owner;
    if (!current || current.stopped || connectionEpoch !== epoch || state.status === 'failed') return;
    if (recoverable(error)) {
      if (current.retryTimer !== undefined) return;
      if (current.attempt) {
        disconnect(current, current.attempt, error);
        return;
      }
      scheduleReconnect(current, error);
      return;
    }
    invalidate(current);
    setState(current, 'failed', error);
    current.input.onTerminalError(error);
  };
  const disconnect = (current: TransportOwner<T>, attempt: ConnectionAttempt, error?: unknown) => {
    if (!currentAttempt(current, attempt)) return;
    if (!recoverable(error)) {
      fail(error, attempt.epoch);
      return;
    }
    scheduleReconnect(current, error, Date.now() - attempt.connectedAt);
  };
  const connect = (current: TransportOwner<T>, reconnecting = false) => {
    const attempt: ConnectionAttempt = { epoch: ++epoch, controller: new AbortController(), connectedAt: Date.now() };
    current.attempt = attempt;
    setState(current, reconnecting ? 'reconnecting' : 'connecting', state.error);
    void (async () => {
      try {
        for await (const value of current.input.connect({ signal: attempt.controller.signal })) {
          if (!currentAttempt(current, attempt)) return;
          try {
            const capacity = current.input.onCurrent(value, attempt.epoch);
            if (capacity) await capacity;
            if (!currentAttempt(current, attempt)) return;
            if (state.status !== 'ready' && (!current.input.isReady || current.input.isReady(value))) {
              setState(current, 'ready');
            }
          } catch (error) {
            fail(error, attempt.epoch);
            return;
          }
        }
        disconnect(current, attempt);
      } catch (error) {
        disconnect(current, attempt, error);
      }
    })();
  };
  const stop = (current: TransportOwner<T>) => {
    if (current.stopped) return;
    current.stopped = true;
    if (owner !== current) return;
    // Disposal runs while Solid is tearing down children. Publishing cache or
    // connection signals here can recreate rows and subscriptions whose owners
    // have already been cleaned. Reconnection still publishes its boundary.
    owner = undefined;
    invalidate(current, false);
    state = { ...state, status: state.status === 'failed' ? 'failed' : 'stopped', connectionEpoch: epoch };
  };
  return {
    connectionEpoch: () => epoch,
    state: () => state,
    start(input) {
      if (owner) stop(owner);
      const current: TransportOwner<T> = { input, stopped: false, reconnectAttempt: 0 };
      owner = current;
      connect(current);
      return () => stop(current);
    },
    restart() {
      if (!owner || owner.stopped) return;
      // Repeated recovery actions share the already connecting observation.
      if (owner.attempt && (state.status === 'connecting' || state.status === 'reconnecting')) return;
      invalidate(owner);
      owner.reconnectAttempt = 0;
      connect(owner);
    },
    fail,
  };
}
