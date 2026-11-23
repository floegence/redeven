import assert from 'node:assert/strict';
import test from 'node:test';
import { frameBudget } from './workbenchFrameBudget.mjs';

test('every complete rolling second meets 50 FPS, including the tail', () => {
  const stamps = Array.from({length: 201}, (_, index) => index * 20);
  assert.equal(frameBudget(stamps).passed, true);
  assert.equal(frameBudget(stamps.map(stamp => stamp * 1.03)).passed, false);
  assert.equal(frameBudget([...stamps, 4980]).minimumFps, 2);
  assert.equal(frameBudget(stamps.filter(stamp => stamp < 3700 || stamp > 3790)).passed, false);
  assert.throws(() => frameBudget([0, 100, 100, 1000]));
  assert.throws(() => frameBudget([0, 999]));
});
