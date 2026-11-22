const rateUnits = ['B/s', 'kB/s', 'MB/s', 'GB/s'] as const;

function rateScale(bytesPerSecond: number) {
  const index = rateUnits.reduce<number>((selected, _, index) => bytesPerSecond >= 1024 ** index ? index : selected, 0);
  return { divisor: 1024 ** index, unit: rateUnits[index] };
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '0 B/s';
  const { divisor, unit } = rateScale(bytesPerSecond);
  const value = bytesPerSecond / divisor;
  return `${divisor === 1 ? Math.round(value) : Math.round(value * 100) / 100} ${unit}`;
}

export function resolveNetworkAxis({ max }: { max: number }) {
  const { divisor, unit } = rateScale(max);
  const minimumStep = Math.max(max / 4, 1) / divisor;
  const magnitude = 10 ** Math.floor(Math.log10(minimumStep));
  const step = ([1, 2, 2.5, 5, 10].find(candidate => candidate * magnitude >= minimumStep) ?? 10) * magnitude;
  return { max: step * 4 * divisor, unit, formatTick: (value: number) => String(Number((value / divisor).toPrecision(6))) };
}
