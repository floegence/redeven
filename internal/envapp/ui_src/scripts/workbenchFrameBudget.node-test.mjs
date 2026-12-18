import assert from 'node:assert/strict';
import test from 'node:test';
import { frameBudget, recordWorkbenchSample } from './workbenchFrameBudget.mjs';

test('every complete rolling second meets 50 FPS, including the tail', () => {
  const stamps = Array.from({length: 201}, (_, index) => index * 20);
  assert.equal(frameBudget(stamps).passed, true);
  assert.equal(frameBudget(stamps.map(stamp => stamp * 1.03)).passed, false);
  assert.equal(frameBudget([...stamps, 4980]).minimumFps, 2);
  assert.equal(frameBudget(stamps.filter(stamp => stamp < 3700 || stamp > 3790)).passed, false);
  assert.throws(() => frameBudget([0, 100, 100, 1000]));
  assert.throws(() => frameBudget([0, 999]));
});

test('held input includes leading and trailing stalls without counting either boundary as motion', () => {
  const motion = Array.from({length: 59}, (_, index) => 1100 + index * 16);
  assert.equal(frameBudget(motion, 0, 3100).minimumFps, 0);
  assert.equal(frameBudget(motion, 0, 3100).maxMs, 1100);
  assert.equal(frameBudget(motion, 1000, 2100).minimumFps, 57);
});

test('a standard pan requires trusted held input and retains its motion evidence', () => {
  const times = Array.from({length: 151}, (_, index) => index * 20);
  const trace = { times, pointerDown: 10, pointerUp: 2450, moves: times.slice(1, 122), motion: times.slice(2, 123), interruptions: [{kind: 'gotpointercapture', time: 20}] };
  const report = { samples: [] };
  const sample = { name: 'pan', actionMs: 2440, pressure: false };
  const result = recordWorkbenchSample(report, sample, trace);
  assert.equal(result.passed, true);
  assert.equal(result.trustedMoves, trace.moves.length);
  assert.deepEqual(result.heldTrace.motion, trace.motion);
  assert.throws(() => recordWorkbenchSample(report, sample, {...trace, moves: []}), /missing trusted held pointer input/);
  assert.equal(report.samples.length, 1);
  assert.deepEqual(report.incompleteSample.trace.moves, []);
});

test('an interrupted drag fails even with a complete stream of smooth camera frames', () => {
  const times = Array.from({length: 670}, (_, index) => index * 20);
  const held = {times, pointerDown: 10, pointerUp: 12010, traveled: true, moves: times.slice(1, 601), motion: times.slice(1, 601)};
  const capture = {kind: 'gotpointercapture', time: 20, pointerId: 1};
  for (const pressure of [false, true]) {
    const sample = {name: 'pan', actionMs: 12000, pressure};
    const report = {samples: []};
    assert(recordWorkbenchSample(report, sample, {...held, interruptions: [capture]}).passed);
    assert.throws(() => recordWorkbenchSample(report, sample, {...held, interruptions: []}), /continuous pointer capture/);
    for (const kind of ['lostpointercapture', 'unexpected-buttons', 'pointercancel', 'blur', 'visibilitychange']) {
      const trace = {...held, interruptions: [capture, {kind, time: 710, buttons: 0, pointerId: 1}]};
      assert.throws(() => recordWorkbenchSample(report, sample, trace), /interrupted held gesture/);
      assert.deepEqual(report.incompleteSample.trace, trace);
    }
    assert.equal(report.samples.length, 1);
  }
});

test('short camera coverage preserves the original failure and its input trace', () => {
  const times = Array.from({length: 630}, (_, index) => index * 20);
  const trace = {times, pointerDown: 10, pointerUp: 12010, traveled: true, moves: [20, 100, 700, 12000], motion: [40, 720], interruptions: [{kind: 'gotpointercapture', time: 20}]};
  const report = {samples: []};
  assert.throws(() => recordWorkbenchSample(report, {name: 'pan', actionMs: 12000, pressure: true}, trace), /need at least one second of frames/);
  assert.deepEqual(report.samples, []);
  assert.deepEqual(JSON.parse(JSON.stringify(report.incompleteSample)), {name: 'pan', actionMs: 12000, pressure: true, trace});
});

test('a scored frame-budget failure remains a completed sample', () => {
  const times = [0, 100, 1000, 1200];
  const report = {samples: []};
  const result = recordWorkbenchSample(report, {name: 'FlowerList', visit: 'first', actionMs: 30, pressure: true}, {times});
  assert.deepEqual(result, {name: 'FlowerList', visit: 'first', actionMs: 30, ...frameBudget(times), times});
  assert.equal(result.passed, false);
  assert.deepEqual(report, {samples: [result]});
});
