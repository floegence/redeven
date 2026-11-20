import type { FlowerLiveStreamEnvelope } from './contracts/flowerSurfaceContracts';
import { FlowerTurnPresentationError } from './runtimeCurrentView';

type Diagnostic = Readonly<Record<string, string | number | boolean>>;
// A failed Error owns a small structural receipt. No envelope or history is kept.
const failures = new WeakMap<object, Diagnostic>();
const windowAdmissions = new WeakMap<object, Diagnostic>();
const failedAdmissions = new WeakMap<object, Diagnostic>();
export function recordFlowerWindowAdmission(document: object, detail: Readonly<{
  source: 'observed' | 'independent'; admitted: boolean; previousVersion: number; candidateVersion: number;
  previousCount: number; candidateCount: number; epoch: number; revision: number; ownerEpoch: number; ownerRevision: number; slot: 'root' | 'child' | 'none';
}>): void { windowAdmissions.set(document, Object.freeze(detail)); }
export function captureFlowerWindowAdmission(error: unknown, document: object): unknown {
  const detail = windowAdmissions.get(document);
  if (detail && error && typeof error === 'object') failedAdmissions.set(error, detail);
  return error;
}
const identity = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9:_-]{1,160}$/.test(value);
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function captureFlowerLiveFailure(error: unknown, envelope: FlowerLiveStreamEnvelope, epoch: number): unknown {
  if (!error || typeof error !== 'object' || failures.has(error)) return error;
  const current = envelope.current ?? envelope.subagent_current;
  const update = envelope.update ?? envelope.subagent_update;
  const source = update ?? current;
  const changes = Array.isArray(update?.items) ? update.items : [];
  const turns = update?.turns?.value ?? current?.turns;
  const kinds = ['ready', 'summary.batch', 'thread.batch', 'viewer.read_state', 'computer.frame', 'computer.status', 'model_directory.changed', 'settings.changed'];
  const detail: Record<string, string | number | boolean> = {
    ...(count(epoch) ? { failed_connection_epoch: epoch } : {}), envelope_kind: kinds.includes(envelope.kind) ? envelope.kind : 'unknown',
    detail_kind: envelope.subagent_current || envelope.subagent_update ? 'child' : 'root',
    publication_kind: current ? 'baseline' : update ? 'delta' : 'facts',
    changed_items: changes.length, baseline_items: Array.isArray(current?.items) ? current.items.length : 0,
    turn_count: Array.isArray(turns) ? turns.length : 0,
    has_item_order: Boolean(update?.item_order),
  };
  for (const [key, value] of Object.entries({ thread_id: source?.thread_id ?? envelope.thread_id, turn_id: source?.turn_id, run_id: source?.run_id })) {
    if (identity(value)) detail[key] = value;
  }
  for (const [key, value] of Object.entries({ reading_revision: envelope.reading_revision, base_version: update?.base_version, view_version: source?.view_version })) {
    if (count(value)) detail[key] = value;
  }
  // Counts preserve mutation shape without retaining IDs, bodies or arguments.
  for (const kind of ['add', 'replace', 'remove', 'append', 'body'] as const) {
    const value = changes.filter(item => item?.kind === kind).length;
    if (value) detail[`changes_${kind}`] = value;
  }
  failures.set(error, Object.freeze(detail));
  return error;
}

export function flowerSyncFailureDiagnostic(error: unknown): Diagnostic {
  if (!error || typeof error !== 'object') return {};
  const detail: Record<string, string | number | boolean> = { ...failures.get(error) };
  for (const [key, value] of Object.entries(failedAdmissions.get(error) ?? {})) detail[`admission_${key}`] = value;
  if (error instanceof FlowerTurnPresentationError) {
    detail.contract_field = error.field;
    detail.contract_reason = error.reason;
    const ref = error.reference;
    for (const [key, value] of Object.entries({ reference_thread_id: ref?.threadID, reference_turn_id: ref?.turnID, reference_run_id: ref?.runID, reference_item_id: ref?.itemID })) {
      if (identity(value)) detail[key] = value;
    }
    if (count(ref?.viewVersion)) detail.candidate_version = ref.viewVersion;
    if (count(ref?.observedCount)) detail.candidate_items = ref.observedCount;
  }
  const runtime = (error as { flowerRuntimeDiagnostic?: Record<string, unknown> }).flowerRuntimeDiagnostic;
  if (runtime) {
    for (const key of ['baseVersion', 'viewVersion', 'observedVersion', 'observedCount', 'archivedCount']) {
      if (count(runtime[key])) detail[`runtime_${key}`] = runtime[key];
    }
    for (const key of ['present', 'archivedPresent', 'identityMatches']) {
      if (typeof runtime[key] === 'boolean') detail[`runtime_${key}`] = runtime[key];
    }
    if (['add', 'replace', 'remove', 'append', 'body', 'turns'].includes(String(runtime.operation))) detail.runtime_operation = String(runtime.operation);
  }
  return Object.freeze(detail);
}
