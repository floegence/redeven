import assert from 'node:assert/strict';
import test from 'node:test';
import { qualificationCounter, qualificationResources } from './qualification_protocol.mjs';
import { clockBounds, displayClock, sampleFixtureClock } from './qualification_clock.mjs';

test('output latency includes calibration uncertainty and ignores wall-clock rollback', async () => {
  const original = Date.now;
  let wall = 999999;
  Date.now = () => (wall -= 40);
  try {
    const bounds = await sampleFixtureClock({ evaluate: async () => ({ before: 50, after: 51, micros: 100_000 }) });
    const clock = displayClock(bounds, bounds);
    assert.ok(clock.earliest(120_000) < 70 && clock.latest(120_000) > 71);
    assert.ok(clock.delay(85, 120_000) > 15 && clock.delay(85, 120_000) < 16);
    assert.throws(() => clock.delay(60, 120_000));
    assert.throws(() => clock.delay(85, undefined));
  } finally { Date.now = original; }
});
test('calibration fails closed on invalid, slow or incompatible clock samples', () => {
  const good = { before: 10, after: 11, micros: 2000 };
  for (const values of [[], [{ ...good, before: 12 }], [{ ...good, micros: -1 }], [{ ...good, after: 40 }], [good, { ...good, micros: 90_000 }]]) assert.throws(() => clockBounds(values));
  assert.throws(() => displayClock(clockBounds([good]), clockBounds([{ ...good, micros: 50_000 }])));
});
test('qualification control counters reject untrusted payloads without echoing them', () => {
  for (const value of ['secret-value', '1', null, {}, [], -1, .5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => qualificationCounter(value), { message: 'Invalid qualification counter' });
  }
  for (const value of [0, 1, 500, Number.MAX_SAFE_INTEGER]) assert.equal(qualificationCounter(value), value);
});
test('resource evidence preserves counts and rejects failed or arbitrary process payloads', () => {
  const metrics = { heap_alloc: 1, heap_inuse: 2, sys: 3, goroutines: 4, fixture_pid: 5, fixture_rss_bytes: 6 };
  assert.deepEqual(qualificationResources({ ...metrics, secret: 'must not persist' }), metrics);
  assert.throws(() => qualificationResources({ ...metrics, fixture_rss_error: 'secret error detail' }), { message: 'Qualification process memory unavailable' });
  assert.throws(() => qualificationResources({ ...metrics, heap_alloc: '1' }));
});
