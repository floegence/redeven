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

function zoomTrace() {
  return {
    source: 'wheel', direction: 'in', initialScale: 0.4, initialWidth: 400, finalWidth: 520,
    times: Array.from({ length: 111 }, (_, i) => i * 16),
    inputs: Array.from({ length: 12 }, (_, i) => ({ time: 16 + i * 32, delta: -11 })),
    changes: Array.from({ length: 12 }, (_, i) => ({ scale: 0.41 + i * 0.01, frame: 48 + i * 32,
      confirmedFrame: 64 + i * 32, afterFrame: 64 + i * 32 })),
    label: '52%', labelAt: 496,
  };
}

test('zoom scores wheel bursts and a trusted reverse button click against widget size and the HUD', () => {
  const report = { samples: [] };
  const wheel = recordWorkbenchSample(report, { name: 'zoom', visit: 'first' }, zoomTrace());
  assert(wheel.passed);
  assert.equal(wheel.zoom.firstMs, 48);
  assert.equal(wheel.zoom.lastMs, 48);
  assert.equal(wheel.zoom.labelMs, 128);
  assert.equal(wheel.zoomTrace.inputs.length, 12);
  const button = { ...zoomTrace(), source: 'button', direction: 'out', inputs: [{ time: 16 }],
    changes: [{ scale: 0.34, frame: 48, confirmedFrame: 64, afterFrame: 64 }], finalWidth: 340, label: '34%', labelAt: 48 };
  assert(recordWorkbenchSample(report, { name: 'zoom', visit: 'repeat' }, button).passed);
  assert.equal(report.samples.length, 2);
});

test('smooth animation callbacks cannot hide delayed, stalled, reversed or incomplete zoom', () => {
  const trace = zoomTrace();
  const score = overrides => recordWorkbenchSample({ samples: [] }, { name: 'zoom' }, { ...trace, ...overrides }).passed;
  assert(!score({ changes: trace.changes.slice(1) }));
  assert(!score({ changes: trace.changes.slice(0, -1).concat({ ...trace.changes.at(-1), afterFrame: 440 }) }));
  assert(!score({ changes: trace.changes.filter((_, i) => i < 3 || i > 5) }));
  assert(!score({ changes: [trace.changes.at(-1)] }));
  assert(!score({ changes: trace.changes.with(4, { ...trace.changes[4], scale: 0.4 }) }));
  assert(!score({ finalWidth: 400 }));
  assert(!score({ label: '40%' }));
  assert(!score({ labelAt: 569 }));
  assert(!score({ times: trace.times.filter(t => t < 560 || t > 656) }));
});

test('zoom counts distinct frames and requires presentation in a later callback', () => {
  const trace = zoomTrace();
  for (const invalid of [{ confirmedFrame: 48 }, { frame: 47 }, { confirmedFrame: 96 }]) {
    const changes = trace.changes.with(0, { ...trace.changes[0], ...invalid });
    assert.throws(() => recordWorkbenchSample({ samples: [] }, { name: 'zoom' }, { ...trace, changes }), /incomplete zoom frames/);
  }
});

test('missing zoom evidence fails closed with the original trace', () => {
  for (const overrides of [{ inputs: [] }, { inputs: [{ time: 16, delta: 1 }] }, { changes: [] },
    { changes: [{ scale: 0.5 }] }]) {
    const report = { samples: [] };
    const trace = { ...zoomTrace(), ...overrides };
    assert.throws(() => recordWorkbenchSample(report, { name: 'zoom' }, trace), /trusted zoom input|incomplete zoom frames/);
    assert.deepEqual(report.samples, []);
    assert.equal(report.incompleteSample.trace, trace);
  }
});
