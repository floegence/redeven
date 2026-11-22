import { expect, it } from 'vitest';
import { formatSpeed, resolveNetworkAxis } from './monitorNetworkSpeed';

it.each([
  [0, 'B/s'], [1, 'B/s'], [1023, 'B/s'], [1024, 'kB/s'],
  [1024 ** 2 - 1, 'kB/s'], [1024 ** 2, 'MB/s'], [1024 ** 3, 'GB/s'],
] as const)('uses one readable unit across the scale for %s bytes/s', (max, unit) => {
  const axis = resolveNetworkAxis({ max });
  expect(axis.unit).toBe(unit);
  expect(axis.max).toBeGreaterThanOrEqual(max);
  const ticks = Array.from({ length: 5 }, (_, index) => axis.formatTick(axis.max * index / 4));
  expect(new Set(ticks).size).toBe(5);
  expect(ticks[0]).toBe('0');
});

it('keeps exact sample readouts independent from rounded ticks', () => {
  const axis = resolveNetworkAxis({ max: 1.86 * 1024 ** 2 });
  expect(axis.max).toBe(2 * 1024 ** 2);
  expect(axis.formatTick(axis.max / 4)).toBe('0.5');
  expect(formatSpeed(224.78 * 1024)).toBe('224.78 kB/s');
  expect(formatSpeed(2 * 1024 ** 3)).toBe('2 GB/s');
  expect(formatSpeed(NaN)).toBe('0 B/s');
});
