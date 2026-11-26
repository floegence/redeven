import { expect, it } from 'vitest';
import { frozenStopStillApplies, mapFlowerStopReceipt, mapFlowerStopScope } from './flowerStopScope';

const leaf = { thread_id: 'leaf', turn_id: 'turn', run_id: 'run' };
const root = { thread_id: 'root', turn_id: 'r-turn', run_id: 'r-run' };
const snapshot = { thread_id: 'root', request_key: 'key', targets: [root, leaf] };

it('never filters malformed or foreign snapshot targets into an executable subset', () => {
  expect(mapFlowerStopScope({}, 'root')).toEqual({});
  expect(mapFlowerStopScope({ snapshot }, 'root')).toEqual({ snapshot });
  for (const invalid of [{ ...snapshot, thread_id: 'other' }, { ...snapshot, targets: [root, {}] }, { ...snapshot, targets: [leaf, leaf] }]) {
    expect(() => mapFlowerStopScope({ snapshot: invalid }, 'root')).toThrow();
  }
  expect(frozenStopStillApplies(snapshot, { snapshot: { ...snapshot, targets: [leaf] } })).toBe(true);
  expect(frozenStopStillApplies(snapshot, { snapshot: { ...snapshot, targets: [leaf, { ...root, run_id: 'new' }] } })).toBe(false);
});

it('keeps only confirmed Stop outcomes and requires complete evidence for a successful acknowledgment', () => {
  const partial = { ok: false, status: 'partial', result: { admitted: [root], suppressed: null, already_ended: null } };
  expect(mapFlowerStopReceipt(partial, snapshot)).toEqual({ ...partial, result: { admitted: [root], suppressed: [], already_ended: [] } });
  for (const invalid of [{ ok: true }, { ...partial, ok: true, status: 'stopping' },
    { ...partial, result: { ...partial.result, suppressed: [root] } },
    { ...partial, result: { ...partial.result, admitted: [{ ...root, run_id: 'new' }] } }]) {
    expect(() => mapFlowerStopReceipt(invalid, snapshot)).toThrow();
  }
});
