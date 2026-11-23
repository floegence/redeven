import assert from 'node:assert/strict';

export function frameBudget(times) {
  assert(times.length > 1 && times.every((stamp, index) => Number.isFinite(stamp) && (!index || stamp > times[index - 1])), 'invalid frame timestamps');
  const end = times.at(-1);
  assert(end - times[0] >= 1000, 'need at least one second of frames');
  const starts = [...times.filter(stamp => stamp < end - 1000), end - 1000];
  let left = 0;
  let right = 0;
  let minimumFps = Infinity;
  for (const start of starts) {
    while (times[left] <= start) left++;
    while (right < times.length && times[right] <= start + 1000) right++;
    minimumFps = Math.min(minimumFps, right - left);
  }
  const gaps = times.slice(1).map((stamp, index) => stamp - times[index]).sort((first, second) => first - second);
  const p95Ms = gaps[Math.ceil(gaps.length * 0.95) - 1];
  const maxMs = gaps.at(-1);
  return { minimumFps, p95Ms, maxMs, passed: minimumFps >= 50 && p95Ms <= 20.1 && maxMs <= 50.1 };
}
