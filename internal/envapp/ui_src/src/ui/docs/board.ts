import { areaSize, parseArea } from './gridRules';
import { letter, maxCells, type Worksheet, type Workbook } from './workbook';
import { aggregates, type Aggregate } from './sheetAnalysis';
export type SeriesSource = { tab: string; range: string; headers: string[] };
export type Source = { book: string; from: SeriesSource; lookup?: SeriesSource; left?: number; right?: number };
export const reductions = { ...aggregates, distinct: 'sheetDistinct' } as const;
export type Indicator = { name: string; field: number; aggregate: Aggregate | 'distinct' };
export const kinds = {
  kpi: 'sheetKpi',
  column: 'sheetColumn',
  line: 'sheetLine',
  bar: 'sheetBars',
  donut: 'sheetDonut',
} as const;
export type Tile = { kind: keyof typeof kinds; metric: number; by: number; x: number; y: number; w: number; h: number };
export type Board = { version: 1; source: Source; metrics: Indicator[]; cards: Tile[]; slicers: number[] };
export type Proposal = { title: string; board: Board };
export function sourceRange(tab: Worksheet | undefined, range: string): SeriesSource | undefined {
  const r = parseArea(range);
  if (!tab || !r || r.top === r.bottom || areaSize(r) > maxCells) return;
  const headers = Array.from({ length: r.right - r.left + 1 }, (_, i) => tab.cells[letter(r.left + i) + r.top]);
  if (
    headers.some(
      (h) => !h?.trim() || h.startsWith('=') || Array.from(h).length > 120 || /[\p{Cc}\p{Bidi_Control}]/u.test(h),
    )
  )
    return;
  return { tab: tab.id, range, headers };
}
export const labels = (s: Source) => [...s.from.headers, ...(s.lookup?.headers ?? [])];
export function matchesSource(s: Source, book: Workbook) {
  const matches = (v: SeriesSource) => {
    const now = sourceRange(
      book.sheets.find((t) => t.id === v.tab),
      v.range,
    );
    return now?.headers.length === v.headers.length && now.headers.every((h, i) => h === v.headers[i]);
  };
  return matches(s.from) && (!s.lookup || matches(s.lookup));
}
export function sameDesign(a?: Board, b?: Board) {
  if (a === b) return true;
  if (!a || !b) return false;
  const shape = (v: Board) => [
    v.source.book,
    v.source.from.tab,
    v.source.from.range,
    v.source.from.headers,
    v.source.lookup?.tab,
    v.source.lookup?.range,
    v.source.lookup?.headers,
    v.source.left,
    v.source.right,
    v.metrics.map((m) => [m.name, m.field, m.aggregate]),
    v.slicers,
    v.cards.map((c) => [c.kind, c.metric, c.by, c.x, c.y, c.w, c.h]),
  ];
  return JSON.stringify(shape(a)) === JSON.stringify(shape(b));
}
export const fits = (a: Tile, cards: Tile[], index = -1) =>
  a.w >= (a.kind === 'kpi' ? 3 : 4) &&
  a.h >= (a.kind === 'kpi' ? 2 : 4) &&
  a.h <= 8 &&
  a.x >= 0 &&
  a.y >= 0 &&
  a.x + a.w <= 12 &&
  a.y + a.h <= 128 &&
  cards.every((b, i) => i === index || a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h);
export function place(cards: Tile[], kind: Tile['kind'], metric: number, by: number, index = -1) {
  const current = cards[index];
  if (current) {
    const tile = { ...current, kind, metric, by };
    if (fits(tile, cards, index)) return tile;
  }
  const c = { kind, metric, by, x: 0, y: 0, w: kind === 'kpi' ? 4 : 6, h: kind === 'kpi' ? 2 : 5 };
  for (; c.y <= 128 - c.h; c.y++) for (c.x = 0; c.x <= 12 - c.w; c.x++) if (fits(c, cards, index)) return c;
}
export function starter(s: Source, tab: Worksheet): Board {
  const r = parseArea(s.from.range)!;
  const nums = s.from.headers
    .map((_, i) => i + 1)
    .filter((i) => {
      for (let y = r.top + 1; y <= Math.min(r.bottom, r.top + 32); y++) {
        const value = tab.cells[letter(r.left + i - 1) + y];
        if (value?.trim() && (Number.isFinite(Number(value)) || value.startsWith('='))) return true;
      }
      return false;
    });
  const dims = s.from.headers.map((_, i) => i + 1).filter((i) => !nums.includes(i));
  const first = dims[0] ?? 1,
    second = s.lookup ? s.from.headers.length + (s.right === 1 && s.lookup.headers.length > 1 ? 2 : 1) : dims[1];
  const fields = nums.length ? nums.slice(0, 3) : [first];
  const used = new Set<string>();
  const metrics: Indicator[] = fields.map((field) => {
    const base = Array.from(s.from.headers[field - 1].trim())
      .slice(0, 70)
      .join('')
      .trim();
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = base + ' · ' + n;
    used.add(name.toLowerCase());
    return { field, name, aggregate: nums.length ? 'sum' : 'count' };
  });
  const cards: Tile[] = metrics.map((_, i) => ({
    kind: 'kpi',
    by: 0,
    metric: i + 1,
    x: i * (12 / metrics.length),
    y: 0,
    w: 12 / metrics.length,
    h: 2,
  }));
  cards.push({ kind: 'column', by: first, metric: 1, x: 0, y: 2, w: second || fields.length > 1 ? 6 : 12, h: 5 });
  if (second || fields.length > 1)
    cards.push({ kind: 'bar', by: second ?? first, metric: second ? 1 : 2, x: 6, y: 2, w: 6, h: 5 });
  return { version: 1, source: s, metrics, cards, slicers: second ? [first, second] : [first] };
}

// Drag to a free slot, or swap locations when the two cards still fit.
export function moved(cards: Tile[], i: number, dx: number, dy: number, resize = false) {
  const start = cards[i],
    next = resize ? { ...start, w: start.w + dx, h: start.h + dy } : { ...start, x: start.x + dx, y: start.y + dy };
  const result = cards.slice();
  result[i] = next;
  if (fits(next, cards, i)) return result;
  if (resize) return;
  const j = cards.findIndex((c, n) => n !== i && next.x === c.x && next.y === c.y);
  if (j === -1) return;
  result[j] = { ...cards[j], x: start.x, y: start.y };
  if (fits(next, result, i) && fits(result[j], result, j)) return result;
}
export function validMetrics(list: Indicator[]) {
  return (
    list.length > 0 &&
    list.length <= 12 &&
    list.every(
      (m) =>
        m.name.trim() === m.name &&
        m.name &&
        Array.from(m.name).length <= 80 &&
        !/[\p{Cc}\p{Bidi_Control}]/u.test(m.name),
    ) &&
    new Set(list.map((m) => m.name.toLowerCase())).size === list.length
  );
}
