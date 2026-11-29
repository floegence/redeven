import type { FlowerStopReceipt, FlowerStopScope, FlowerStopSnapshot, FlowerStopTarget } from './contracts/flowerSurfaceContracts';

function invalid(): never { throw new Error('Flower contract error: invalid subtree Stop evidence.'); }

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}

function id(value: unknown): string {
  return typeof value === 'string' && value.trim() && value === value.trim() ? value : invalid();
}

function targets(value: unknown): FlowerStopTarget[] {
  if (!Array.isArray(value)) return invalid();
  return value.map(raw => {
    const t = record(raw);
    return { thread_id: id(t.thread_id), turn_id: id(t.turn_id), run_id: id(t.run_id) };
  });
}

const key = (t: FlowerStopTarget) => JSON.stringify([t.thread_id, t.turn_id, t.run_id]);

// Completion can shrink a frozen set. A newly present execution requires a
// new user decision, even if some of the original targets are still active.
export function frozenStopStillApplies(frozen: FlowerStopSnapshot, scope: FlowerStopScope): boolean {
  const current = scope.snapshot;
  if (!current || current.thread_id !== frozen.thread_id) return false;
  const original = new Set(frozen.targets.map(key));
  return current.targets.length > 0 && current.targets.every(t => original.has(key(t)));
}

export function mapFlowerStopScope(value: unknown, root: string): FlowerStopScope {
  const scope = record(value);
  if (scope.review !== undefined) {
    if (scope.review !== true || scope.snapshot !== undefined) return invalid();
    return { review: true };
  }
  if (scope.snapshot === undefined) return {};
  const raw = record(scope.snapshot);
  const list = targets(raw.targets);
  if (id(raw.thread_id) !== root || !list.length || new Set(list.map(key)).size !== list.length) return invalid();
  return { snapshot: { thread_id: root, request_key: id(raw.request_key), targets: list } };
}

export function mapFlowerStopReceipt(value: unknown, snapshot: FlowerStopSnapshot): FlowerStopReceipt {
  const raw = record(value), result = record(raw.result);
  const read = (field: string) => result[field] === null ? [] : targets(result[field]);
  const admitted = read('admitted'), suppressed = read('suppressed'), already_ended = read('already_ended');
  const remaining = new Set(snapshot.targets.map(key));
  for (const t of [...admitted, ...suppressed, ...already_ended]) if (!remaining.delete(key(t))) return invalid();
  const status = raw.ok === false ? 'partial' : admitted.length ? 'stopping' : suppressed.length ? 'suppressed' : 'ended';
  if (raw.status !== status || (status === 'partial' ? remaining.size === snapshot.targets.length : raw.ok !== true || remaining.size !== 0)) return invalid();
  return { ok: raw.ok === true, status, result: { admitted, suppressed, already_ended } };
}
