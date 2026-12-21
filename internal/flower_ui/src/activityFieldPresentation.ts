import { createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import type { FlowerActivityField, FlowerActivityItem } from './contracts/flowerSurfaceContracts';
import { ActivityIdentityError, type createActivityFieldReader } from './activityFieldReader';
import type { ReadingNode } from './flowerReadingDocument';
import { readToolFields } from './flowerReadingTool';
import { mapFlowerActivityItem } from './flowerLiveMapper';
import { retainEqualValue } from './presentationIdentity';
import { replaceTerminalOutputSnapshot } from './flowerTerminalOutput';
import { recoverableHistoryRead } from './historyReadRecovery';

export function createActivityFieldPresentation(options: {
  reader: ReturnType<typeof createActivityFieldReader>;
  item: () => FlowerActivityItem;
  threadID: () => string;
  itemID: () => string;
  active: () => boolean;
  connection: () => unknown;
  execution?: () => readonly [string, string];
  committed?: () => ReadingNode;
  authorized?: () => boolean;
}) {
  type Reader = ReturnType<typeof createActivityFieldReader>;
  const [loaded, setLoaded] = createSignal<{ owner: string; key: string; reader: Reader; structure?: FlowerActivityItem; value: FlowerActivityItem; fields: readonly FlowerActivityField[] }>();
  const [failed, setFailed] = createSignal<false | 'unavailable' | 'retryable'>(false);
  const [loading, setLoading] = createSignal(false);
  const owner = createMemo(() => {
    const item = options.item(), pin = options.reader.reading;
    return JSON.stringify([options.threadID(), options.itemID(), item.tool_id, item.tool_name, item.renderer, options.execution?.(),
      pin?.parent.kind, pin?.parent.id, pin?.generation, options.authorized?.()]);
  });
  const summaryVersion = (item: FlowerActivityItem) => item.field_summary?.version ?? JSON.stringify(item.field_summary);
  const requestKey = createMemo(() => JSON.stringify([owner(), options.committed?.().revision ?? summaryVersion(options.item()), options.connection()]));
  const accepted = createMemo(() => loaded()?.owner === owner() ? loaded() : undefined);
  let scope = new AbortController();
  let lifetime = '';
  let disposed = false;
  let busy = false;
  let rejected = false;
  let requested: { key: string; owner: string; thread: string; id: string; item: FlowerActivityItem; node?: ReadingNode; reader: Reader } | undefined;
  const read = async () => {
    if (busy || !requested || disposed || untrack(accepted)?.key === requested.key || rejected) return;
    const request = requested;
    const reader = request.reader;
    const signal = scope.signal;
    busy = true; setLoading(true); setFailed(false);
    try {
      const structure = request.node ? await readToolFields(reader, request.thread, request.node, signal) : undefined;
      signal.throwIfAborted();
      const call = untrack(accepted)?.structure?.tool_id;
      if (call && structure?.tool_id !== call) throw new ActivityIdentityError('Tool call changed.');
      const item = structure ?? request.item;
      const summary = item.field_summary!;
      const fields = summary.fields.filter(field => field.path.startsWith('/payload/') && field.kind !== 'array'
        && field.path !== '/payload/goal' && (field.kind !== 'string' || (field.bytes ?? 0) <= (64 << 10)))
        .map(field => field.path.slice('/payload/'.length));
      const deferred = item.renderer === 'terminal' && summary.fields.some(field => field.path === '/payload/output'
        && field.kind === 'string' && (field.bytes ?? 0) > (64 << 10)) ? ['output'] : [];
      const snapshot = fields.length || deferred.length
        ? await reader.snapshot(request.thread, request.id, '/payload', signal, 256 << 10, 128, fields.length ? fields : ['status'], deferred.length ? deferred : undefined,
          item.renderer === 'file' ? 'manual' : 'automatic') : undefined;
      signal.throwIfAborted();
      const execution = options.execution?.();
      if (snapshot && execution && (snapshot.run_id !== execution[0] || snapshot.turn_id !== execution[1])) {
        throw new ActivityIdentityError('Activity detail execution changed.');
      }
      const payload = { ...(snapshot?.value ?? {}) as Record<string, unknown> };
      const goal = summary.fields.some(field => field.path === '/payload/goal' && field.kind === 'object')
        ? await reader.snapshot(request.thread, request.id, '/payload/goal', signal, 4096, 16,
          ['operation', 'applied', 'version', 'outcome'], ['text', 'evidence']) : undefined;
      if (goal) {
        if (execution && (goal.run_id !== execution[0] || goal.turn_id !== execution[1])) {
          throw new ActivityIdentityError('Goal execution changed.');
        }
        payload.goal = goal.value;
      }
      if (item.renderer === 'terminal' && payload.operation !== 'write') {
        const source = snapshot?.text_fields?.find(field => field.path === '/payload/output');
        const first = Number(payload.first_seq ?? 0), last = Number(payload.last_seq ?? 0);
        if (source) {
          if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 0 || last < 0
            || (source.bytes ? (first !== 0 || last !== 0) && (first < 1 || last < first) : first !== 0)) throw new Error('Invalid deferred terminal range.');
        } else {
          replaceTerminalOutputSnapshot(undefined, { output: String(payload.output ?? ''), first_seq: first, last_seq: last });
        }
      }
      signal.throwIfAborted();
      const mapped = mapFlowerActivityItem({ ...item, label: undefined, description: undefined, renderer: undefined, chips: undefined, target_refs: undefined, payload: undefined,
        presentation: { label: item.label, description: item.description, renderer: item.renderer, chips: item.chips, target_refs: item.target_refs, payload } });
      if (!mapped) throw new Error('Activity detail has no owner.');
      const value = { ...mapped, field_summary: summary };
      setLoaded(previous => ({ owner: request.owner, key: request.key, reader, structure,
        value: retainEqualValue(previous?.owner === request.owner ? previous.value : undefined, value),
        fields: [...(snapshot?.text_fields ?? []), ...(goal?.text_fields ?? [])] }));
    } catch (error) {
      if (!signal.aborted) {
        rejected = true;
        const failure = error as { status?: number; code?: string } | null;
        const denied = [401, 403, 404, 410, 423].includes(Number(failure?.status))
          || Boolean(request.node && failure?.code === 'flower_activity_identity_error');
        if (denied) setLoaded(undefined);
        setFailed(!denied && (request.item.renderer !== 'file' || recoverableHistoryRead(error)) ? 'retryable' : 'unavailable');
      }
    } finally {
      if (signal === scope.signal) { busy = false; setLoading(false); void read(); }
    }
  };
  createEffect(() => {
    const item = options.item();
    const key = owner();
    if (untrack(loaded)?.owner !== key) setLoaded(undefined);
    const node = options.committed?.();
    const active = Boolean((node || item.field_summary) && options.active() && options.authorized?.() !== false);
    const nextLifetime = JSON.stringify([key, active, node?.revision, options.connection()]);
    if (nextLifetime !== lifetime) {
      scope.abort(); scope = new AbortController(); lifetime = nextLifetime;
      busy = false; requested = undefined; rejected = false;
      setLoading(false); setFailed(false);
    }
    if (!active) return;
    requested = { key: requestKey(), owner: key, thread: options.threadID(), id: options.itemID(), item, node, reader: options.reader };
    void read();
  });
  onCleanup(() => { disposed = true; scope.abort(); });
  const source = createMemo(() => {
    const current = options.item(), structure = accepted()?.structure;
    if (!structure) return current;
    return { ...structure, status: current.status, approval_state: current.approval_state,
      target_refs: current.target_refs ?? structure.target_refs };
  });
  const presented = createMemo(() => {
    const current = source();
    const snapshot = accepted();
    if (!snapshot || !current.field_summary) return current;
    // Terminal bytes, sequence range, process identity and deferred sources
    // belong to one atomic read. A newer summary is only a progress hint.
    return { ...snapshot.value, ...current, payload: current.renderer === 'terminal'
      ? snapshot.value.payload : { ...snapshot.value.payload, ...current.payload } };
  });
  return {
    item: presented, source, owner,
    reader: () => accepted()?.reader ?? options.reader,
    hasCurrentSnapshot: () => accepted()?.key === requestKey(),
    sourcePayload: () => accepted()?.value.payload,
    field: (path: string) => accepted()?.fields.find(field => field.path === path),
    failed, loading,
    retry: () => { if (!disposed && options.active() && failed() === 'retryable') { rejected = false; void read(); } },
  };
}
