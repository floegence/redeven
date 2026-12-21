import assert from 'node:assert/strict';

export function frameBudget(times, start = times[0], end = times.at(-1)) {
  assert(times.length > 1 && times.every((stamp, index) => Number.isFinite(stamp) && (!index || stamp > times[index - 1])), 'invalid frame timestamps');
  assert(start <= times[0] && end >= times.at(-1), 'timestamps outside the observation interval');
  assert(end - start >= 1000, 'need at least one second of frames');
  const starts = [start, ...times.filter(stamp => stamp > start && stamp < end - 1000), end - 1000];
  let left = 0;
  let right = 0;
  let minimumFps = Infinity;
  for (const start of starts) {
    while (times[left] <= start) left++;
    while (right < times.length && times[right] <= start + 1000) right++;
    minimumFps = Math.min(minimumFps, right - left);
  }
  const gaps = times.slice(1).map((stamp, index) => stamp - times[index]);
  if (times[0] > start) gaps.push(times[0] - start);
  if (end > times.at(-1)) gaps.push(end - times.at(-1));
  gaps.sort((first, second) => first - second);
  const p95Ms = gaps[Math.ceil(gaps.length * 0.95) - 1];
  const maxMs = gaps.at(-1);
  return { minimumFps, p95Ms, maxMs, passed: minimumFps >= 50 && p95Ms <= 20.1 && maxMs <= 50.1 };
}

function zoomBudget({ source, direction, times, inputs, changes, initialScale, initialWidth, finalWidth, label, labelAt }) {
  assert(source === 'wheel' || source === 'button', 'unknown zoom input');
  assert(direction === 'in' || direction === 'out', 'unknown zoom direction');
  const sign = direction === 'in' ? 1 : -1;
  assert(inputs.length && inputs.every(({ time, delta }, i) => Number.isFinite(time) &&
    (!i || time >= inputs[i - 1].time) && (source === 'button' || (Number.isFinite(delta) && sign * delta < 0))),
  'missing or invalid trusted zoom input');
  assert(initialScale > 0 && initialWidth > 0 && changes.length && changes.every(({ scale, frame, confirmedFrame, afterFrame }, i) =>
    times.includes(frame) && times.includes(confirmedFrame) && confirmedFrame > frame &&
    (!i || frame >= changes[i - 1].confirmedFrame) &&
    Number.isFinite(scale) && scale > 0 && Number.isFinite(afterFrame) &&
    afterFrame > (i ? changes[i - 1].afterFrame : inputs[0].time)), 'missing or incomplete zoom frames');
  const lastInput = inputs.at(-1).time;
  const firstMs = changes[0].afterFrame - inputs[0].time;
  const lastMs = changes.at(-1).afterFrame - lastInput;
  const labelMs = Number.isFinite(labelAt) ? labelAt - lastInput : null;
  const maxMotionGapMs = Math.max(0, ...changes.slice(1).map((change, i) => change.afterFrame - changes[i].afterFrame));
  const finalScale = changes.at(-1).scale;
  const followed = changes.every(({ scale }, i) => sign * (scale - (i ? changes[i - 1].scale : initialScale)) > 0);
  const scaleRatio = Math.max(initialScale, finalScale) / Math.min(initialScale, finalScale);
  const geometryMatches = Math.abs(finalWidth - initialWidth * finalScale / initialScale) <= 1;
  // Twelve wheel ticks allow some browser coalescing. A single delayed jump
  // cannot pass even when the browser kept scheduling idle animation frames.
  const coverage = source === 'button' ? inputs.length === 1 : inputs.length >= 8 && changes.length >= 8;
  const responsive = Math.max(firstMs, lastMs, maxMotionGapMs) <= 66.8 && lastMs >= 0;
  const labelMatches = labelMs !== null && labelMs >= 0 && labelMs <= 200 && label === `${Math.round(finalScale * 100)}%`;
  const passed = coverage && responsive && followed && scaleRatio >= 1.15 && geometryMatches && labelMatches;
  return { firstMs, lastMs, labelMs, maxMotionGapMs, scaleRatio, coverage, followed, geometryMatches, labelMatches, passed };
}

export function recordWorkbenchSample(report, {name, visit, actionMs, pressure}, trace) {
  const {times, ...details} = trace;
  try {
    const result = { name, visit, actionMs, ...frameBudget(times), times };
    if (name === 'pan') {
      const {motion, moves, pointerDown, pointerUp, traveled, interruptions} = details;
      assert(moves.length && pointerDown <= moves[0] && moves.at(-1) <= pointerUp, 'missing trusted held pointer input');
      // The capture listener is removed on pointerup. A prior loss is an
      // interrupted gesture even if a short stall would fit the frame budget.
      const interrupted = interruptions.find(event => event.kind !== 'gotpointercapture');
      assert(!interrupted, `interrupted held gesture: ${interrupted?.kind}`);
      assert.equal(interruptions.length, 1, 'expected continuous pointer capture');
      const moving = pressure ? motion.filter(stamp => stamp > pointerDown && stamp < pointerUp) : motion;
      result.trustedMoves = moves.length;
      result.heldTrace = { pointerDown, pointerUp, motion: moving, moves, interruptions };
      result.camera = frameBudget(motion);
      result.passed &&= result.camera.minimumFps >= 50;
      if (pressure) {
        assert(traveled, 'camera did not follow the held drag');
        result.heldMs = pointerUp - pointerDown;
        result.firstMoveMs = moves[0] - pointerDown;
        result.firstMotionMs = moving[0] - pointerDown;
        result.finalMotionToReleaseMs = pointerUp - moving.at(-1);
        result.heldCamera = frameBudget(moving, pointerDown, pointerUp);
        result.passed &&= result.heldMs >= 12_000 && result.heldCamera.passed;
      }
    } else if (name === 'zoom') {
      result.zoom = zoomBudget(trace);
      result.zoomTrace = details;
      result.passed &&= result.zoom.passed;
    } else if (name === 'Activity' || name === 'Workbench') {
      result.passed = actionMs <= (pressure ? 2500 : 500);
    } else {
      result.passed &&= actionMs <= 200;
    }
    report.samples.push(result);
    return result;
  } catch (error) {
    report.incompleteSample = {name, visit, actionMs, pressure, trace};
    throw error;
  }
}
