import { letter, type Workbook } from './workbook';
import { parseArea } from './gridRules';
import type { Calculated, Calculation } from './sheetEngine';
import { matchesSource, type Board, type SeriesSource, type Indicator } from './board';
export type Filters = Record<number, string>;
export type Selection = { filters: Filters; query: string; origin?: number };
export type Slice = { total?: number; points: { label: string; value: number }[]; overflow?: boolean };
export type Result = { slices: Slice[]; count: number; unmatched: number; choices: Record<number, string[]> };
export type BoardRequest = { sequence: number; board: Board; selection: Selection; book?: Workbook };
export type BoardError = 'sheetDuplicateKeys' | 'sheetSourceChanged' | 'sheetError';
function accumulator() {
  return { min: Infinity, max: -Infinity, sum: 0, n: 0, unique: undefined as Set<string> | undefined };
}
function add(a: ReturnType<typeof accumulator>, m: Indicator, cell?: Calculated) {
  if (!cell?.value || cell.error) return;
  if (m.aggregate === 'distinct') {
    (a.unique ??= new Set()).add(cell.value);
    return;
  }
  if (m.aggregate === 'count') {
    a.n++;
    return;
  }
  const n = cell.number;
  if (n === undefined || !Number.isFinite(n)) return;
  a.n++;
  a.sum += n;
  a.min = Math.min(a.min, n);
  a.max = Math.max(a.max, n);
}
function value(a: ReturnType<typeof accumulator>, m: Indicator) {
  const op = m.aggregate;
  if (op === 'distinct') return a.unique?.size ?? 0;
  if (op === 'count') return a.n;
  if (!a.n) return;
  const n = op === 'average' ? a.sum / a.n : a[op];
  return Number.isFinite(n) ? n : undefined;
}
// The fact sheet owns row cardinality. Match typed values exactly, ignoring
// blank keys. Never inflate totals by expanding ambiguous lookup records.
export function createDataset(s: Board['source'], book: Workbook, calc: Calculation) {
  if (!matchesSource(s, book)) throw new Error('sheetSourceChanged');
  function view(range: SeriesSource) {
    const r = parseArea(range.range)!;
    const values = calc.values[book.sheets.findIndex((t) => t.id === range.tab)];
    const cols = range.headers.map((_, i) => letter(r.left + i));
    return { r, cols, get: (y: number, i: number) => values[cols[i - 1] + y] };
  }
  const primary = view(s.from),
    lookup = s.lookup && view(s.lookup);
  const key = (v?: Calculated) => (!v?.value || v.error ? undefined : (v.number ?? v.value));
  const index = new Map<string | number, number>();
  if (lookup)
    for (let y = lookup.r.top + 1; y <= lookup.r.bottom; y++) {
      const k = key(lookup.get(y, s.right!));
      if (k === undefined) continue;
      if (index.has(k)) throw new Error('sheetDuplicateKeys');
      index.set(k, y);
    }
  const rows: (Calculated | undefined)[][] = [];
  let unmatched = 0;
  for (let y = primary.r.top + 1; y <= primary.r.bottom; y++) {
    const row = primary.cols.map((_, i) => primary.get(y, i + 1));
    if (!row.some((v) => v?.value)) continue;
    if (lookup) {
      const k = key(row[s.left! - 1]),
        match = k !== undefined ? index.get(k) : undefined;
      if (match === undefined) unmatched++;
      else row.push(...lookup.cols.map((_, i) => lookup.get(match, i + 1)));
    }
    rows.push(row);
  }
  return { rows, unmatched };
}
export function summarize(d: ReturnType<typeof createDataset>, board: Board, selection: Selection): Result {
  const term = selection.query.trim().toLowerCase();
  const filters = Object.entries(selection.filters).map(([field, v]) => ({ field: Number(field), v }));
  const choices: Result['choices'] = {};
  const text = (c?: Calculated) => (c?.error ? '' : (c?.value ?? ''));
  const rows = term ? d.rows.filter((row) => row.some((cell) => text(cell).toLowerCase().includes(term))) : d.rows;
  const matches = (row: (typeof rows)[number], except = 0) =>
    filters.every(({ field, v }) => field === except || text(row[field - 1]) === v);
  for (const field of board.slicers) {
    const set = new Set<string>();
    for (const row of rows) if (matches(row, field)) set.add(text(row[field - 1]));
    choices[field] = [...set];
  }
  const filtered = rows.filter((row) => matches(row));
  const cache = new Map<string, Slice>();
  const slices = board.cards.map((c, index) => {
    const keep = index === selection.origin && selection.filters[c.by] !== undefined;
    const hash = c.metric + '/' + c.by + '/' + keep;
    if (cache.has(hash)) return cache.get(hash)!;
    const m = board.metrics[c.metric - 1];
    const groups = new Map<string, ReturnType<typeof accumulator>>();
    const total = accumulator();
    const source = keep ? rows.filter((row) => matches(row, c.by)) : filtered;
    for (const row of source) {
      const cell = row[m.field - 1];
      add(total, m, cell);
      if (c.by) {
        const k = text(row[c.by - 1]);
        let bucket = groups.get(k);
        if (!bucket) {
          if (groups.size === 200) return { overflow: true, points: [] };
          bucket = accumulator();
          groups.set(k, bucket);
        }
        add(bucket, m, cell);
      }
    }
    const points: Slice['points'] = [];
    for (const [label, bucket] of groups) {
      const n = value(bucket, m);
      if (n !== undefined) points.push({ label, value: n });
    }
    const result = { total: value(total, m), points };
    cache.set(hash, result);
    return result;
  });
  return { slices, count: filtered.length, unmatched: d.unmatched, choices };
}
