import { address, letter, position, validChart, type Chart } from './workbook';
import type { Calculated } from './sheetEngine';

// Derive charts exclusively from the same computed cells as the grid. Missing
// points break a line. A blank or error must never become a numeric zero.
export function chartData(chart: Chart, values: Record<string, Calculated>) {
  if (!validChart(chart)) return;
  const [a, b] = chart.range.split(':').map((k) => position(k)!);
  const cell = (x: number, y: number) => values[address({ x, y })];
  const series = Array.from({ length: b.x - a.x }, (_, i) => {
    const x = a.x + 1 + i;
    return (chart.header && cell(x, a.y)?.value) || letter(x);
  });
  const points = [];
  for (let y = a.y + Number(chart.header); y <= b.y; y++) {
    const numbers = series.map((_, i) => {
      const c = cell(a.x + i + 1, y);
      return !c?.error && Number.isFinite(c?.number) ? c.number : undefined;
    });
    points.push({ label: cell(a.x, y)?.value || String(y), numbers });
  }
  const all = points.flatMap((p) => p.numbers).filter((v): v is number => v !== undefined);
  if (!all.length) return;
  const min = Math.min(0, ...all),
    max = Math.max(0, ...all),
    total = all.reduce((sum, v) => sum + v, 0);
  if (!Number.isFinite(max - min) || (chart.kind === 'donut' && (min < 0 || total <= 0 || !Number.isFinite(total))))
    return;
  return { series, points, min, max: max === min ? 1 : max, total };
}
// Prefer round, evenly spaced ticks with an explicit zero line. Keep the
// original domain if rounding would overflow IEEE-754 at the extremes.
export function chartAxis(min: number, max: number) {
  const rough = (max - min) / 5,
    power = 10 ** Math.floor(Math.log10(rough));
  const gap = ([1, 2, 2.5, 5, 10].find((n) => n * power >= rough) ?? 10) * power;
  const start = Math.floor(min / gap),
    end = Math.ceil(max / gap);
  if (!Number.isFinite((end - start) * gap) || !gap || end - start > 10)
    return { low: min, high: max, ticks: [min, max] };
  return {
    low: start * gap,
    high: end * gap,
    ticks: Array.from({ length: end - start + 1 }, (_, i) => (i + start) * gap),
  };
}
export type ChartData = NonNullable<ReturnType<typeof chartData>>;
