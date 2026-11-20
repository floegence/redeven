import { qualificationCounter } from './qualification_protocol.mjs';

function bounded(lower, upper) {
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || upper < lower || upper - lower > 5) {
    throw new Error('Qualification clocks do not agree within 5 ms');
  }
  return { lower, upper };
}

export function clockBounds(samples) {
  let lower = -Infinity, upper = Infinity;
  for (const { before, after, micros } of samples) {
    if (!Number.isFinite(before) || !Number.isFinite(after) || before < 0 || after < before) throw new Error('Invalid renderer clock');
    const fixture = qualificationCounter(micros) / 1000;
    lower = Math.max(lower, before - fixture - 0.101);
    upper = Math.min(upper, after - fixture + 0.1);
  }
  return bounded(lower, upper);
}

export async function sampleFixtureClock(page) {
  const samples = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    samples.push(await page.evaluate(async () => {
      const before = performance.now();
      const response = await fetch('/fixture?op=clock', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      if (!response.ok) throw new Error('Fixture clock unavailable');
      const micros = await response.json();
      if (!Number.isSafeInteger(micros) || micros < 0) throw new Error('Invalid fixture clock');
      return { before, after: performance.now(), micros };
    }));
  }
  return clockBounds(samples);
}

export function displayClock(start, end) {
  bounded(Math.max(start.lower, end.lower), Math.min(start.upper, end.upper));
  const bounds = bounded(Math.min(start.lower, end.lower), Math.max(start.upper, end.upper));
  const earliest = micros => qualificationCounter(micros) / 1000 + bounds.lower;
  const latest = micros => qualificationCounter(micros) / 1000 + bounds.upper + 0.001;
  return { earliest, latest, delay(at, micros) {
    const delay = at + 0.1 - earliest(micros);
    if (!Number.isFinite(delay) || delay < 0) throw new Error('Display preceded production on calibrated clocks');
    return delay;
  } };
}
