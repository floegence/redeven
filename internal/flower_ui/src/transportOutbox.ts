import type {
  FlowerGoalInput,
  FlowerQueuedTurn,
  FlowerPermissionType,
  FlowerReasoningSelection,
  FlowerRuntimeCurrentView,
  FlowerTurnLaunchInput,
} from './contracts/flowerSurfaceContracts';
import type { FlowerComposerDraftAttachment, FlowerComposerDraftReference } from './composer/createFlowerComposerDraftCoordinator';
import type { ReadingNode } from './flowerReadingDocument';

export type TransportOutboxInput = FlowerTurnLaunchInput;

export type TransportOutboxProvisionalThreadSettings = Readonly<{
  tessiven_canvas_id?: string;
  model_id: string;
  working_dir: string;
  permission_type: FlowerPermissionType;
  reasoning_selection?: FlowerReasoningSelection;
}>;

export type TransportOutboxEntry = Readonly<{
  /** Submission feedback only; canonical current decides execution and queue admission. */
  presentation?: 'composer' | 'queue';
  /** Display snapshot for consuming an existing queue item; never resubmitted as new input. */
  queuedTurn?: FlowerQueuedTurn;
  /** Captured input cannot dispatch until the transport owner completes preparation. */
  preparation?: 'pending';
  operation?: 'context_compaction' | 'goal';
  /** Frozen compaction intent. Older entries without it remain pure compaction. */
  continueGoal?: boolean;
  goalInput?: FlowerGoalInput;
  /** A separate desktop repair conversation requested from this thread. */
  desktopRepair?: boolean;
  /** Product routing for a child command; canonical lifecycle stays upstream. */
  parentThreadId?: string;
  requestId: string;
  threadId: string;
  input: TransportOutboxInput;
  attachmentLabels: readonly string[];
  /** Unadmitted composer references available for explicit draft recovery. */
  draftReferences?: readonly FlowerComposerDraftReference[];
  draftText?: string;
  draftTextRevision?: number;
  draftAttachments?: readonly FlowerComposerDraftAttachment[];
  createdAtMs: number;
  /** Frozen effective settings for provisional UI only; never authorization evidence. */
  provisionalThreadSettings?: TransportOutboxProvisionalThreadSettings;
  /** A durable terminal state that must not be retried automatically. */
  terminalError?: 'attachments_unavailable_after_restart' | 'preparation_unavailable_after_restart' | 'storage_restored';
  /** Request delivery only; canonical current remains the queue authority. */
  delivery?: 'pending' | 'accepted' | 'failed' | 'unknown';
  deliveryError?: string;
  deliveryErrorCode?: string;
}>;

export type TransportOutboxReconciliation = Readonly<{
  outbox: TransportOutbox;
  admitted: readonly TransportOutboxEntry[];
}>;

export type TransportOutboxReconciliationOptions = Readonly<{
  canConfirm?: (entry: TransportOutboxEntry) => boolean;
  requestKey?: (entry: TransportOutboxEntry, threadID: string) => string;
}>;

export type TransportAdmissionObservation = Pick<FlowerRuntimeCurrentView, 'thread_id'> & Partial<FlowerRuntimeCurrentView> & { publishedRows?: readonly ReadingNode[] };

export type TransportOutboxStorage = Readonly<{
  read(): Promise<readonly TransportOutboxEntry[]>;
  write(puts: readonly TransportOutboxEntry[], deletes: readonly string[]): Promise<void>;
  /** Retain unresolved delivery until canonical reconciliation or explicit recovery. */
  retainUncertain?: boolean;
}>;
type TransportOutboxOptions = Readonly<{ onExpired?: () => void; storage?: TransportOutboxStorage }>;

export type TransportOutbox = Readonly<{
  entries: ReadonlyMap<string, TransportOutboxEntry>;
  put(entry: TransportOutboxEntry): TransportOutbox;
  bindAcceptedThread(requestId: string, threadId: string): TransportOutbox;
  dropThread(threadId: string): TransportOutbox;
  drop(requestId: string): TransportOutbox;
  pruneExpired(nowMs?: number): TransportOutbox;
  reconcile(
    current: TransportAdmissionObservation,
    options?: TransportOutboxReconciliationOptions,
  ): TransportOutboxReconciliation;
  matchCurrent(
    current: TransportAdmissionObservation,
    options?: TransportOutboxReconciliationOptions,
  ): readonly TransportOutboxEntry[];
  forThread(threadId: string): readonly TransportOutboxEntry[];
  persistenceError(): Error | null;
  flushPersistence(): Promise<void>;
  dispose(): void;
}>;

const OUTBOX_DB = 'redeven-flower-transport';
const OUTBOX_STORE = 'outbox';
const OUTBOX_DB_VERSION = 1;
const OUTBOX_ENTRY_TTL_MS = 24 * 60 * 60 * 1000;
const OUTBOX_STALE_RECHECK_MS = 60 * 1000;

function clean(value: unknown): string {
  return String(value ?? '').trim();
}

function openOutboxDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OUTBOX_DB, OUTBOX_DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(OUTBOX_STORE)) {
        database.createObjectStore(OUTBOX_STORE, { keyPath: 'requestId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Flower transport outbox is unavailable.'));
  });
}

async function persistEntries(puts: readonly TransportOutboxEntry[], deletes: readonly string[]): Promise<void> {
  const database = await openOutboxDatabase();
  if (!database) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(OUTBOX_STORE, 'readwrite');
      const store = transaction.objectStore(OUTBOX_STORE);
      for (const requestId of deletes) store.delete(requestId);
      for (const entry of puts) store.put(entry);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Flower transport outbox write failed.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Flower transport outbox write was aborted.'));
    });
  } finally {
    database.close();
  }
}

function durableEntry(entry: TransportOutboxEntry): TransportOutboxEntry {
  const { staging_scope: _stagingScope, ...durableInput } = entry.input;
  return {
    ...entry,
    input: durableInput,
  };
}

type persistenceTracker = {
  latest: Promise<void>;
  error: Error | null;
  onExpired?: () => void;
  storage?: TransportOutboxStorage;
};

let persistenceTail: Promise<void> = Promise.resolve();

function errorFrom(value: unknown): Error {
  return value instanceof Error ? value : new Error(clean(value) || 'Flower transport outbox persistence failed.');
}

function persist(before: ReadonlyMap<string, TransportOutboxEntry>, after: ReadonlyMap<string, TransportOutboxEntry>, tracker: persistenceTracker): void {
  const puts = [...after].filter(([id, entry]) => before.get(id) !== entry).map(([, entry]) => durableEntry(entry));
  const deletes = [...before.keys()].filter(id => !after.has(id));
  const write = (tracker.storage ? tracker.latest : persistenceTail).then(() => (tracker.storage?.write ?? persistEntries)(puts, deletes));
  tracker.latest = write;
  const settled = write.then(
    () => {
      tracker.error = null;
    },
    (value) => {
      const error = errorFrom(value);
      tracker.error = error;
      console.error('Flower transport outbox persistence failed.', error);
    },
  );
  if (!tracker.storage) persistenceTail = settled;
}

function pruneEntries(entries: ReadonlyMap<string, TransportOutboxEntry>, nowMs: number, retainUncertain = false): Map<string, TransportOutboxEntry> {
  const cutoff = nowMs - OUTBOX_ENTRY_TTL_MS;
  return new Map([...entries].filter(([, entry]) => retainUncertain && (entry.delivery === 'unknown' || entry.delivery === 'accepted' || entry.delivery === 'pending') || Number.isFinite(entry.createdAtMs) && entry.createdAtMs >= cutoff));
}

export function admittedMessageRequestKey(kind: string | undefined, id: string): string | undefined {
  const prefix = kind === 'steering' ? 'steer:' : kind === 'user' ? 'user:' : undefined;
  if (prefix && id.startsWith(prefix)) return id.slice(prefix.length);
}

export function observedTurnRequestKeys(current: TransportAdmissionObservation): ReadonlySet<string> {
  const threadId = clean(current.thread_id);
  const confirmed = new Set<string>();
  if (!threadId) return confirmed;
  const confirm = (kind: string | undefined, id: string) => {
    const key = admittedMessageRequestKey(kind, id);
    if (key) confirmed.add(key);
  };
  for (const item of current.items ?? []) confirm(item.kind, clean(item.id));
  const page = current.window?.reading_page;
  const published = current.publishedRows ?? (page?.thread_id === threadId && !page.parent.kind && !page.parent.id ? page.nodes : []);
  for (const node of published) if (node.key.kind === 'item') confirm(node.item?.kind, node.key.id);
  for (const queued of current.queue ?? []) {
    const key = clean(queued.request_key);
    if (key) confirmed.add(key);
  }
  return confirmed;
}

function matchingEntries(
  entries: ReadonlyMap<string, TransportOutboxEntry>,
  current: TransportAdmissionObservation,
  options?: TransportOutboxReconciliationOptions,
): readonly TransportOutboxEntry[] {
  const threadId = clean(current.thread_id);
  if (!threadId || entries.size === 0) return [];
  const confirmed = observedTurnRequestKeys(current);
  const matched: TransportOutboxEntry[] = [];
  const byCanonicalKey = options?.requestKey
    ? new Map([...entries.values()].map(entry => [options.requestKey!(entry, threadId), entry]))
    : entries;
  for (const requestId of confirmed) {
    const entry = byCanonicalKey.get(requestId);
    if (!entry) continue;
    const admittedThreadId = clean(entry.input.thread_id);
    if (admittedThreadId && admittedThreadId !== threadId) continue;
    if (options?.canConfirm && !options.canConfirm(entry)) continue;
    matched.push(entry);
  }
  return matched;
}

function create(
  entries: ReadonlyMap<string, TransportOutboxEntry>,
  tracker: persistenceTracker = { latest: Promise.resolve(), error: null },
): TransportOutbox {
  let currentEntries = entries;
  let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
  const stopCleanup = () => {
    if (cleanupTimer === undefined) return;
    clearTimeout(cleanupTimer);
    cleanupTimer = undefined;
  };
  const scheduleCleanup = () => {
    stopCleanup();
    if (currentEntries.size === 0) return;
    const nowMs = Date.now();
    let nextExpiryMs = Number.POSITIVE_INFINITY;
    for (const entry of currentEntries.values()) {
      if (!Number.isFinite(entry.createdAtMs)) {
        nextExpiryMs = nowMs + OUTBOX_STALE_RECHECK_MS;
        break;
      }
      nextExpiryMs = Math.min(nextExpiryMs, entry.createdAtMs + OUTBOX_ENTRY_TTL_MS + 1);
    }
    const delayMs = nextExpiryMs <= nowMs
      ? OUTBOX_STALE_RECHECK_MS
      : Math.max(1, nextExpiryMs - nowMs);
    cleanupTimer = setTimeout(() => {
      cleanupTimer = undefined;
      const next = pruneEntries(currentEntries, Date.now(), tracker.storage?.retainUncertain);
      if (next.size !== currentEntries.size) {
        persist(currentEntries, next, tracker);
        currentEntries = next;
        tracker.onExpired?.();
      }
      scheduleCleanup();
    }, delayMs);
  };
  const replace = (next: ReadonlyMap<string, TransportOutboxEntry>): TransportOutbox => {
    stopCleanup();
    persist(currentEntries, next, tracker);
    return create(next, tracker);
  };
  const outbox: TransportOutbox = {
    get entries() {
      return currentEntries;
    },
    put(entry) {
      const requestId = clean(entry.requestId);
      if (!requestId) return this;
      const next = new Map(currentEntries);
      next.set(requestId, {
        ...entry,
        requestId,
        threadId: clean(entry.threadId),
        input: { ...entry.input, client_request_id: requestId },
        attachmentLabels: entry.attachmentLabels.map(clean).filter(Boolean),
        terminalError: (entry.terminalError === 'attachments_unavailable_after_restart' || entry.terminalError === 'preparation_unavailable_after_restart' || entry.terminalError === 'storage_restored')
          ? entry.terminalError
          : undefined,
      });
      return replace(next);
    },
    bindAcceptedThread(requestId, threadId) {
      const id = clean(requestId);
      const acceptedThreadId = clean(threadId);
      const entry = currentEntries.get(id);
      if (!id || !acceptedThreadId || !entry) return this;
      const requestedThreadId = clean(entry.input.thread_id);
      if (requestedThreadId && requestedThreadId !== acceptedThreadId) return this;
      if (entry.threadId === acceptedThreadId && requestedThreadId === acceptedThreadId) return this;
      const next = new Map(currentEntries);
      for (const [pendingId, pendingEntry] of currentEntries) {
        if (pendingId !== id && (entry.desktopRepair || pendingEntry.desktopRepair)) continue;
        if (pendingId !== id && (requestedThreadId || pendingEntry.threadId !== entry.threadId || clean(pendingEntry.input.thread_id))) continue;
        next.set(pendingId, {
          ...pendingEntry,
          threadId: acceptedThreadId,
          input: { ...pendingEntry.input, thread_id: acceptedThreadId },
        });
      }
      return replace(next);
    },
    dropThread(threadId) {
      const id = clean(threadId);
      if (!id) return this;
      const next = new Map([...currentEntries].filter(([, entry]) => entry.threadId !== id));
      if (next.size === currentEntries.size) return this;
      return replace(next);
    },
    drop(requestId) {
      const id = clean(requestId);
      if (!id || !currentEntries.has(id)) return this;
      const next = new Map(currentEntries);
      next.delete(id);
      return replace(next);
    },
    pruneExpired(nowMs = Date.now()) {
      const next = pruneEntries(currentEntries, Number.isFinite(nowMs) ? nowMs : Date.now(), tracker.storage?.retainUncertain);
      if (next.size === currentEntries.size) return this;
      return replace(next);
    },
    reconcile(current, options) {
      const admitted = matchingEntries(currentEntries, current, options);
      if (admitted.length === 0) return { outbox: this, admitted: [] };
      const next = new Map(currentEntries);
      for (const entry of admitted) next.delete(entry.requestId);
      return { outbox: replace(next), admitted };
    },
    matchCurrent(current, options) {
      return matchingEntries(currentEntries, current, options);
    },
    forThread(threadId) {
      const id = clean(threadId);
      return [...currentEntries.values()].filter((entry) => entry.threadId === id).sort((a, b) => a.createdAtMs - b.createdAtMs);
    },
    persistenceError() {
      return tracker.error;
    },
    flushPersistence() {
      return tracker.latest;
    },
    dispose() {
      stopCleanup();
    },
  };
  scheduleCleanup();
  return outbox;
}

export function createTransportOutbox(options: TransportOutboxOptions = {}): TransportOutbox {
  return create(new Map(), { latest: Promise.resolve(), error: null, onExpired: options.onExpired, storage: options.storage });
}

export async function restoreTransportOutbox(options: TransportOutboxOptions = {}): Promise<TransportOutbox> {
  let entries: readonly TransportOutboxEntry[];
  if (options.storage) entries = await options.storage.read();
  else {
  const database = await openOutboxDatabase();
  if (!database) return createTransportOutbox(options);
  try {
    entries = await new Promise<TransportOutboxEntry[]>((resolve, reject) => {
      const request = database.transaction(OUTBOX_STORE, 'readonly').objectStore(OUTBOX_STORE).getAll();
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error ?? new Error('Flower transport outbox read failed.'));
    });
  } finally {
    database.close();
  }
  }
  const restored = new Map<string, TransportOutboxEntry>();
  for (const entry of entries) {
    const requestId = clean(entry.requestId);
    if (!requestId) continue;
    const legacy = entry as TransportOutboxEntry & { text?: unknown; attachmentNames?: unknown };
    const input = entry.input && typeof entry.input === 'object'
      ? { ...entry.input, client_request_id: requestId }
      : { client_request_id: requestId, thread_id: clean(entry.threadId) || undefined, prompt: String(legacy.text ?? '') };
    restored.set(requestId, {
      ...entry,
      requestId,
      threadId: clean(entry.threadId),
      input,
      ...(entry.preparation === 'pending' ? { delivery: 'failed' as const } : entry.terminalError ? {} : { delivery: entry.delivery === 'accepted' || entry.delivery === 'failed' ? entry.delivery : 'unknown' }),
      attachmentLabels: Array.isArray(entry.attachmentLabels)
        ? entry.attachmentLabels.map(clean).filter(Boolean)
        : Array.isArray(legacy.attachmentNames) ? legacy.attachmentNames.map(clean).filter(Boolean) : [],
      terminalError: entry.preparation === 'pending' ? 'preparation_unavailable_after_restart' : (entry.terminalError === 'attachments_unavailable_after_restart' || entry.terminalError === 'preparation_unavailable_after_restart' || entry.terminalError === 'storage_restored') ? entry.terminalError : (
        (Array.isArray(input.attachment_ids) && input.attachment_ids.length > 0)
          ? 'attachments_unavailable_after_restart'
          : undefined
      ),
    });
  }
  return create(restored, { latest: Promise.resolve(), error: null, onExpired: options.onExpired, storage: options.storage }).pruneExpired();
}
