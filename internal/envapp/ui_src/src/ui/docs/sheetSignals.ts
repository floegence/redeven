import type { Values } from './sheetAnalysis';
import type { Rectangle } from './gridGeometry';

export type SeriesHints = Record<string, { next: number[]; r2: number; outliers: string[] }>;

type Point = { y: number; n: number };
function median(v: number[]) {
  v.sort((a, b) => a - b);
  const i = Math.floor(v.length / 2);
  return v.length % 2 ? v[i] : v[i - 1] / 2 + v[i] / 2;
}
// Row numbers preserve gaps. Never treat missing values or errors as zero.
// A zero MAD means at least half the observations are identical. In this
// case flag departures from that baseline only if >= 75% agree exactly.
export function seriesSignals(r: Rectangle, col: string, values: Values) {
  const points: Point[] = [];
  for (let y = r.top + 1; y <= r.bottom; y++) {
    const c = values[col + y];
    if (!c?.error && c?.number !== undefined && Number.isFinite(c.number)) points.push({ y, n: c.number });
  }
  if (points.length < 4) return;
  const mid = median(points.map((p) => p.n)),
    mad = median(points.map((p) => Math.abs(p.n - mid)));
  const stable = mad === 0 && points.filter((p) => p.n === mid).length >= 0.75 * points.length;
  const unusual = points.filter((p) =>
    stable ? p.n !== mid : mad > 0 && Math.abs(p.n - mid) * 0.67448975 > 3.5 * mad,
  );
  const outliers = unusual.map((p) => col + p.y);
  // Centred least squares keeps the fit independent of the starting row.
  let x = 0,
    y = 0;
  for (const p of points) {
    x += p.y / points.length;
    y += p.n / points.length;
  }
  let xx = 0,
    yy = 0,
    xy = 0;
  for (const p of points) {
    const a = p.y - x,
      b = p.n - y;
    xx += a * a;
    yy += b * b;
    xy += a * b;
  }
  const slope = xy / xx,
    r2 = yy ? Math.min(1, (xy / xx) * (xy / yy)) : 1;
  const next = [1, 2, 3].map((i) => y + slope * (r.bottom + i - x));
  return { outliers, forecast: [...next, r2].every(Number.isFinite) ? { next, r2 } : undefined };
}
