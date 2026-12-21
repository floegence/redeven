import { letter, type Workbook } from './workbook';
import { parseArea } from './gridRules';
import type { Calculated, Calculation } from './sheetEngine';
import { matchesSource, relations, type Board, type SeriesSource, type Indicator } from './board';
import { dateBucket } from './sheetAnalysis';
export type Filters = Record<number, string>;
export type Period = { start: string; end: string };
export type Selection = {
  filters: Filters;
  query: string;
  origin?: number;
  period?: Period | null;
  page?: number;
  drill?: { index: number; by: number };
};
export type Slice = {
  total?: number;
  points: { label: string; value: number }[];
  overflow?: boolean;
  year?: number;
  month?: number;
};
export type Result = {
  slices: Slice[];
  count: number;
  unmatched: number;
  choices: Record<number, string[]>;
  period?: Period;
  comparison?: Period;
  invalid?: number;
  detail?: { row: number; values: string[] }[];
};
export type BoardRequest = { sequence: number; board: Board; selection: Selection; books?: Record<string, Workbook> };
export type BoardError = 'sheetDuplicateKeys' | 'sheetSourceChanged' | 'sheetError';
export const detailSize = 20;
type Row = (Calculated | undefined)[];
type Dataset = { rows: Row[]; unmatched: number; positions?: number[] };
const text = (c?: Calculated) => (c?.error ? '' : (c?.value ?? ''));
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
function derive(left: number | undefined, right: number | undefined, op: Indicator['op']) {
  if (left === undefined || right === undefined) return;
  switch (op) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
    case '%':
      return right === 0 ? undefined : (left / right) * (op === '%' ? 100 : 1);
  }
}
// Evaluate the metric graph after aggregation. Both operands must precede the calculation.
function aggregate(rows: Row[], metrics: Indicator[]) {
  const buckets = metrics.map(accumulator);
  metrics.forEach((m, i) => {
    if (m.aggregate !== 'calculated') for (const row of rows) add(buckets[i], m, row[m.field - 1]);
  });
  const result: (number | undefined)[] = [];
  for (const [i, m] of metrics.entries()) {
    const a = buckets[i],
      op = m.aggregate;
    const n =
      op === 'calculated'
        ? derive(result[m.field - 1], result[m.operand! - 1], m.op)
        : op === 'distinct'
          ? (a.unique?.size ?? 0)
          : op === 'count'
            ? a.n
            : !a.n
              ? undefined
              : op === 'average'
                ? a.sum / a.n
                : a[op];
    result.push(Number.isFinite(n) ? n : undefined);
  }
  return result;
}
// Each edge is a left join with a unique lookup key. Always reserve the full field span on misses.
export function createDataset(
  s: Board['source'],
  book: Workbook,
  calc: Calculation,
  books: Record<string, Workbook> = {},
  results: Record<string, Calculation> = {},
): Dataset {
  if (!matchesSource(s, book, books)) throw new Error('sheetSourceChanged');
  function view(range: SeriesSource, id: string) {
    const r = parseArea(range.range)!,
      b = id === s.book ? book : books[id],
      index = b.sheets.findIndex((t) => t.id === range.tab);
    const values = (id === s.book ? calc : results[id]).values[index];
    const cols = range.headers.map((_, i) => letter(r.left + i));
    const get = (y: number, i: number) => {
      const a = cols[i] + y,
        cell = values[a],
        raw = b.sheets[index].cells[a];
      return raw?.length === 10 && raw[4] === '-' && dateBucket(raw, 'month') ? { value: raw } : cell;
    };
    return { r, cols, get, row: (y: number) => cols.map((_, i) => get(y, i)) };
  }
  const primary = view(s.from, s.book);
  const key = (v?: Calculated) => (!text(v) ? undefined : (v!.number ?? v!.value));
  const links = relations(s).map((link) => {
    const table = view(link.table, link.book),
      index = new Map<string | number, Row>();
    for (let y = table.r.top + 1; y <= table.r.bottom; y++) {
      const k = key(table.get(y, link.right - 1));
      if (k === undefined) continue;
      if (index.has(k)) throw new Error('sheetDuplicateKeys');
      index.set(k, table.row(y));
    }
    return { left: link.left, index, blank: table.cols.map(() => undefined) };
  });
  const rows: Row[] = [],
    positions: number[] = [];
  let unmatched = 0;
  for (let y = primary.r.top + 1; y <= primary.r.bottom; y++) {
    const row: Row = primary.row(y);
    if (!row.some((v) => v?.value)) continue;
    let missing = false;
    for (const link of links) {
      const k = key(row[link.left - 1]);
      const found = k === undefined ? undefined : link.index.get(k);
      if (!found) missing = true;
      row.push(...(found ?? link.blank));
    }
    if (missing) unmatched++;
    rows.push(row);
    positions.push(y);
  }
  return { rows, unmatched, positions };
}
// Calendar offsets are UTC, inclusive and end-of-month preserving for full months.
function shift(day: string, months: number, end = false) {
  const d = new Date(day),
    n = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months + 1, 0);
  if (!end) d.setUTCDate(Math.min(n, d.getUTCDate()));
  return d.toISOString().slice(0, 10);
}
export function previous(p: Period, months: number) {
  const full = p.start.endsWith('-01') && p.end === shift(p.end, 0, true);
  return { start: shift(p.start, months), end: shift(p.end, months, full) };
}
export function summarize(d: Dataset, board: Board, selection: Selection): Result {
  const term = selection.query.trim().toLowerCase();
  const filters = Object.entries(selection.filters).map(([field, v]) => ({ field: Number(field), v }));
  const choices: Result['choices'] = {};
  const matches = (row: Row, except = 0) =>
    filters.every(({ field, v }) => field === except || text(row[field - 1]) === v);
  const dates = new Map<Row, string>();
  let latest = '';
  if (board.date)
    for (const row of d.rows) {
      const date = text(row[board.date - 1]);
      if (dateBucket(date, 'month')) {
        dates.set(row, date);
        if (date > latest) latest = date;
      }
    }
  const period = board.date
    ? selection.period === null
      ? undefined
      : (selection.period ?? (latest ? { start: latest.slice(0, 7) + '-01', end: shift(latest, 0, true) } : undefined))
    : undefined;
  const searched = term ? d.rows.filter((row) => row.some((cell) => text(cell).toLowerCase().includes(term))) : d.rows;
  const within = (row: Row, p: Period) => {
    const day = dates.get(row);
    return !!day && day >= p.start && day <= p.end;
  };
  // A missing latest month must never be displayed as an all-time figure.
  const rows = period
    ? searched.filter((r) => within(r, period))
    : board.date && selection.period !== null
      ? []
      : searched;
  for (const field of board.slicers) {
    const set = new Set<string>();
    for (const row of rows) if (matches(row, field)) set.add(text(row[field - 1]));
    choices[field] = [...set];
  }
  const filtered = rows.filter((row) => matches(row));
  const totals = aggregate(filtered, board.metrics);
  // A date picked on the trend is a one-day interval. Shift it along with the comparison.
  const day = board.date ? selection.filters[board.date] : undefined;
  const comparison =
    day === undefined
      ? period
      : period && day >= period.start && day <= period.end && dateBucket(day, 'month')
        ? { start: day, end: day }
        : undefined;
  const prior = (months: number) => {
    if (!comparison) return;
    const p = previous(comparison, months),
      prev = searched.filter((r) => matches(r, board.date) && within(r, p));
    return prev.length ? aggregate(prev, board.metrics) : undefined;
  };
  const year = prior(12),
    month = prior(1);
  const cache = new Map<string, Map<string, (number | undefined)[]> | null>();
  const slices = board.cards.map((c, index): Slice => {
    const by = selection.drill?.index === index ? selection.drill.by : c.by;
    const pos = c.metric - 1;
    if (!by) return { total: totals[pos], year: year?.[pos], month: month?.[pos], points: [] };
    const keep = index === selection.origin && selection.filters[by] !== undefined;
    const hash = by + '/' + keep;
    if (!cache.has(hash)) {
      const groups = new Map<string, Row[]>();
      for (const row of keep ? rows : filtered) {
        if (keep && !matches(row, by)) continue;
        const k = text(row[by - 1]);
        let bucket = groups.get(k);
        if (!bucket) {
          if (groups.size === 200) {
            cache.set(hash, null);
            break;
          }
          bucket = [];
          groups.set(k, bucket);
        }
        bucket.push(row);
      }
      if (!cache.has(hash))
        cache.set(hash, new Map([...groups].map(([key, bucket]) => [key, aggregate(bucket, board.metrics)])));
    }
    const groups = cache.get(hash);
    if (!groups) return { overflow: true, points: [] };
    const points: Slice['points'] = [];
    for (const [label, values] of groups) {
      const value = values[pos];
      if (value !== undefined) points.push({ label, value });
    }
    if (by === board.date || (points.length && points.every((p) => dateBucket(p.label, 'month'))))
      points.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
    return {
      total: keep
        ? aggregate(
            rows.filter((row) => matches(row, by)),
            board.metrics,
          )[pos]
        : totals[pos],
      points,
    };
  });
  let detail: Result['detail'];
  if (selection.page !== undefined) {
    const start = selection.page * detailSize;
    detail = filtered.slice(start, start + detailSize).map((row) => {
      const i = d.rows.indexOf(row);
      return { row: d.positions?.[i] ?? i + 1, values: row.map((c) => c?.value ?? '') };
    });
  }
  return {
    slices,
    count: filtered.length,
    unmatched: d.unmatched,
    choices,
    period,
    comparison,
    invalid: board.date ? d.rows.length - dates.size : 0,
    detail,
  };
}
