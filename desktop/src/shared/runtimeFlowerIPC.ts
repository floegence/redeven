export const CANCEL_RUNTIME_FLOWER_READ_CHANNEL = 'redeven-desktop:runtime-flower-read-cancel';
export const REQUEST_RUNTIME_FLOWER_CHANNEL = 'redeven-desktop:runtime-flower-request';
export const START_RUNTIME_FLOWER_STREAM_CHANNEL = 'redeven-desktop:runtime-flower-stream-start';
export const CANCEL_RUNTIME_FLOWER_STREAM_CHANNEL = 'redeven-desktop:runtime-flower-stream-cancel';
export const RUNTIME_FLOWER_STREAM_EVENT_CHANNEL = 'redeven-desktop:runtime-flower-stream-event';

export const RUNTIME_FLOWER_COMPUTER_MEDIA_PATH = /^\/_redeven_proxy\/api\/ai\/threads\/[A-Za-z0-9_-]+\/computer-media\/[A-Za-z0-9_-]+\/[a-f0-9]{64}$/u;

export type RuntimeFlowerMedia = Readonly<{ bytes: Uint8Array; mime_type: string }>;
export const RUNTIME_FLOWER_TOOL_IMAGE_PATH = /^\/_redeven_proxy\/api\/ai\/threads\/[A-Za-z0-9_-]+\/tool-media\/(?:[a-f0-9]{64}\/(?:png|jpeg|webp)|locator\/[a-f0-9]{64})$/u;
export const RUNTIME_FLOWER_THREAD_READ_PATH = /^\/_redeven_proxy\/api\/ai\/threads\/[^/?#]+\/(history|history-page|history-item|history-body|turn-error|reading-page|reading-controls|reading-children|reading-locate|reading-details|reading-stop-scope|activity-value|activity-field|activity-structure|subagent-events|composer-prediction)$/u;
const SIDE_BODY_READ_PATH = /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/(?!(?:deletion|start)\/)[\w-]+\/history-body$/u;

export type RuntimeFlowerRequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type RuntimeFlowerRequest = Readonly<{
  read_id?: string;
  method: RuntimeFlowerRequestMethod;
  path: string;
  body?: unknown;
  environment_id?: string;
  expected_runtime_started_at_unix_ms?: number;
  staging_scope_id?: string;
  staging_capability?: string;
}>;

export type RuntimeFlowerError = Readonly<{
  code?: string;
  message: string;
  status?: number;
  retryAfterMs?: number;
  data?: unknown;
}>;

export type RuntimeFlowerFailureKind = 'response' | 'transport_unknown' | 'local';

export type RuntimeFlowerRequestResult = Readonly<
  | {
      ok: true;
      data: unknown;
      stagingCapability?: string;
    }
  | {
      ok: false;
      error: RuntimeFlowerError;
      failureKind: RuntimeFlowerFailureKind;
    }
>;

export type RuntimeFlowerStreamRequest = Readonly<{
  stream_id: string;
  path: string;
  environment_id?: string;
  expected_runtime_started_at_unix_ms?: number;
}>;

export type RuntimeFlowerStreamStartResult = Readonly<{
  ok: true;
  status: number;
  content_type?: string;
  retry_after?: string;
}> | Readonly<{
  ok: false;
  error: RuntimeFlowerError;
}>;

export type RuntimeFlowerStreamEvent = Readonly<{
  stream_id: string;
  kind: 'chunk';
  chunk: Uint8Array;
}> | Readonly<{
  stream_id: string;
  kind: 'end';
}> | Readonly<{
  stream_id: string;
  kind: 'error';
  message: string;
}>;

const RUNTIME_FLOWER_STREAM_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/u;

export function normalizeRuntimeFlowerStreamID(value: unknown): string | null {
  const streamID = String(value ?? '').trim();
  return RUNTIME_FLOWER_STREAM_ID_PATTERN.test(streamID) ? streamID : null;
}

export function normalizeRuntimeFlowerStreamRequest(value: unknown): RuntimeFlowerStreamRequest | null {
  const record = value && typeof value === 'object'
    ? value as Readonly<Record<string, unknown>>
    : null;
  const streamID = normalizeRuntimeFlowerStreamID(record?.stream_id);
  const path = typeof record?.path === 'string' ? record.path : '';
  const target = record?.environment_id;
  const started = record?.expected_runtime_started_at_unix_ms;
  if (target !== undefined && (typeof target !== 'string' || !target.trim() || target.trim() !== target || target.length > 256)) return null;
  if (started !== undefined && (!target || typeof started !== 'number' || !Number.isSafeInteger(started) || started <= 0)) return null;
  return streamID && path.length <= 4_096 && path.startsWith('/')
    ? { stream_id: streamID, path, ...(target ? {environment_id: target} : {}), ...(started !== undefined ? {expected_runtime_started_at_unix_ms: started} : {}) }
    : null;
}

export function normalizeRuntimeFlowerStreamEvent(value: unknown): RuntimeFlowerStreamEvent | null {
  const record = value && typeof value === 'object'
    ? value as Readonly<{ stream_id?: unknown; kind?: unknown; chunk?: unknown; message?: unknown }>
    : null;
  const streamID = normalizeRuntimeFlowerStreamID(record?.stream_id);
  if (!streamID) return null;
  if (record?.kind === 'chunk' && record.chunk instanceof Uint8Array) {
    return { stream_id: streamID, kind: 'chunk', chunk: record.chunk };
  }
  if (record?.kind === 'end') return { stream_id: streamID, kind: 'end' };
  if (record?.kind === 'error') {
    const message = String(record.message ?? '').trim();
    return message ? { stream_id: streamID, kind: 'error', message: message.slice(0, 1_000) } : null;
  }
  return null;
}

export function normalizeRuntimeFlowerReadID(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/u.test(value) ? value : null;
}

/** Cancellation eligibility only; the main-process route allowlist owns dispatch authorization. */
export function isRuntimeFlowerCancellableRead(request: RuntimeFlowerRequest): boolean {
  if (request.staging_scope_id !== undefined || request.staging_capability !== undefined) return false;
  return request.method === 'GET' && request.body === undefined
    || request.method === 'POST' && (RUNTIME_FLOWER_THREAD_READ_PATH.test(request.path) || SIDE_BODY_READ_PATH.test(request.path));
}
