import { address, position, bounds, columns, rows, type Cell, maxCells, maxBytes } from './gridGeometry';
export * from './gridGeometry';
import { type GridRule, sameRule, layoutError, freezeRows } from './gridRules';
import { analysisError, samePivot, sameTable, type Pivot, type DataTable } from './sheetAnalysis';
export type ChartSpec = { kind: 'column' | 'line' | 'donut'; header: boolean; title: string };
export type Chart = ChartSpec & { range: string };
export const maxCharts = 12;
export type Worksheet = {
  tables?: Record<string, DataTable>;
  pivots?: Record<string, Pivot>;
  numbers?: Record<string, string>;
  validation?: Record<string, GridRule>;
  conditions?: Record<string, GridRule>;
  merges?: Record<string, boolean>;
  freeze_cols?: number;
  freeze_rows?: number;
  charts?: Record<string, Chart>;
  id: string;
  name: string;
  cells: Record<string, string>;
  formats?: Record<string, number>;
  widths?: Record<string, number>;
  frozen?: boolean;
};
export type Workbook = { version: 1; sheets: Worksheet[] };
export function validSheet(name: string, others: Worksheet[]) {
  return (
    !!name &&
    name === name.trim() &&
    Array.from(name).length <= 31 &&
    !/[\p{Cc}\p{Bidi_Control}\\/:?*[\]]|^'|'$/u.test(name) &&
    !others.some((s) => s.name.toLowerCase() === name.toLowerCase())
  );
}
export function validSize(book: Workbook) {
  let count = 0,
    numbers = 0,
    formats = 0;
  for (const s of book.sheets) {
    if (
      layoutError(s) ||
      analysisError(s) ||
      Object.keys(s.charts ?? {}).length > maxCharts ||
      Object.values(s.charts ?? {}).some((c) => !validChart(c)) ||
      Object.values(s.cells).some(
        (v) =>
          !v || v.includes('\0') || v.length > 8192 || (v.length > 2730 && new TextEncoder().encode(v).length > 8192),
      )
    )
      return false;
    numbers += Object.keys(s.numbers ?? {}).length;
    count += Object.keys(s.cells).length;
    formats += Object.keys(s.formats ?? {}).length;
  }
  return (
    numbers <= maxCells &&
    count <= maxCells &&
    formats <= maxCells &&
    new TextEncoder().encode(JSON.stringify(book).replace(/[<>&\u2028\u2029]/g, '------')).length <= maxBytes
  );
}
export function validChart(chart: Chart) {
  const parts = chart.range.split(':');
  const [a, b] = parts.map(position);
  return (
    parts.length === 2 &&
    !!a &&
    !!b &&
    a.x < b.x &&
    b.x - a.x <= 6 &&
    a.y < b.y &&
    b.y - a.y <= 200 &&
    (chart.kind !== 'donut' || a.x + 1 === b.x) &&
    !!chart.title &&
    chart.title === chart.title.trim() &&
    Array.from(chart.title).length <= 80 &&
    !/[\p{Cc}\p{Bidi_Control}]/u.test(chart.title)
  );
}
export function sameChart(a?: Chart, b?: Chart) {
  return (
    a === b || (!!a && !!b && a.kind === b.kind && a.title === b.title && a.header === b.header && a.range === b.range)
  );
}
function identical<T>(a: Record<string, T> = {}, b: Record<string, T> = {}, same: (x: T, y: T) => boolean = Object.is) {
  return (
    a === b || (Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => same(b[k], v)))
  );
}
export function sameBook(a?: Workbook, b?: Workbook) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.sheets.length === b.sheets.length &&
      a.sheets.every((s, i) => {
        const t = b.sheets[i];
        return (
          s === t ||
          (s.id === t.id &&
            s.name === t.name &&
            freezeRows(s) === freezeRows(t) &&
            (s.freeze_cols ?? 0) === (t.freeze_cols ?? 0) &&
            identical(s.tables, t.tables, sameTable) &&
            identical(s.pivots, t.pivots, samePivot) &&
            identical(s.numbers, t.numbers) &&
            identical(s.merges, t.merges) &&
            identical(s.conditions, t.conditions, sameRule) &&
            identical(s.validation, t.validation, sameRule) &&
            identical(s.charts, t.charts, sameChart) &&
            identical(s.cells, t.cells) &&
            identical(s.formats, t.formats) &&
            identical(s.widths, t.widths))
        );
      }))
  );
}
function mergeMap<T>(
  base: Record<string, T> = {},
  mine: Record<string, T> = {},
  remote: Record<string, T> = {},
  same: (x: T, y: T) => boolean = Object.is,
) {
  const out = { ...remote };
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (same(mine[k], base[k])) continue;
    if (!same(remote[k], base[k]) && !same(mine[k], remote[k])) return;
    if (mine[k] === undefined) delete out[k];
    else out[k] = mine[k];
  }
  return out;
}
// Only rebase independent edits under an unchanged sheet structure. Undo history
// must stop at this boundary to avoid restoring another editor's older values.
export function mergeBooks(base: Workbook, mine: Workbook, remote: Workbook): Workbook | undefined {
  if (sameBook(mine, remote) || sameBook(base, mine)) return remote;
  if (sameBook(base, remote)) return mine;
  if (
    [mine, remote].some(
      (b) =>
        b.sheets.length !== base.sheets.length ||
        b.sheets.some((s, i) => s.id !== base.sheets[i].id || s.name !== base.sheets[i].name),
    )
  )
    return;
  const sheets: Worksheet[] = [];
  for (const [i, b] of base.sheets.entries()) {
    const l = mine.sheets[i],
      r = remote.sheets[i];
    const cells = mergeMap(b.cells, l.cells, r.cells),
      formats = mergeMap(b.formats, l.formats, r.formats),
      widths = mergeMap(b.widths, l.widths, r.widths);
    const tables = mergeMap(b.tables, l.tables, r.tables, sameTable),
      pivots = mergeMap(b.pivots, l.pivots, r.pivots, samePivot),
      numbers = mergeMap(b.numbers, l.numbers, r.numbers);
    const charts = mergeMap(b.charts, l.charts, r.charts, sameChart);
    const merges = mergeMap(b.merges, l.merges, r.merges),
      validation = mergeMap(b.validation, l.validation, r.validation, sameRule),
      conditions = mergeMap(b.conditions, l.conditions, r.conditions, sameRule);
    const combine = (before = 0, mine = 0, theirs = 0) =>
      mine === before ? theirs : theirs === before || mine === theirs ? mine : undefined;
    const fy = combine(freezeRows(b), freezeRows(l), freezeRows(r)),
      fx = combine(b.freeze_cols, l.freeze_cols, r.freeze_cols);
    if (
      !cells ||
      !formats ||
      !widths ||
      !tables ||
      !pivots ||
      !numbers ||
      !charts ||
      !merges ||
      !validation ||
      !conditions ||
      fy === undefined ||
      fx === undefined
    )
      return;
    sheets.push({
      ...r,
      tables,
      pivots,
      numbers,
      cells,
      formats,
      widths,
      ...(Object.keys(charts).length || r.charts ? { charts } : {}),
      frozen: undefined,
      freeze_rows: fy || undefined,
      freeze_cols: fx || undefined,
      merges,
      validation,
      conditions,
    });
  }
  const book: Workbook = { version: 1, sheets };
  if (validSize(book)) return book;
}
export function extent(s: Worksheet) {
  let x = 1,
    y = 1;
  for (const a of Object.keys(s.cells)) {
    const c = position(a)!;
    x = Math.max(c.x, x);
    y = Math.max(c.y, y);
  }
  return { x, y };
}
export function matrix(start: Cell, end: Cell, get: (ref: string) => string) {
  const { left, top, right, bottom } = bounds(start, end);
  if ((bottom - top + 1) * (right - left + 1) > maxCells) return;
  return Array.from({ length: bottom - top + 1 }, (_, y) =>
    Array.from({ length: right - left + 1 }, (_, x) => get(address({ x: left + x, y: top + y }))),
  );
}
// Recognize RFC 4180 quoted fields including embedded newlines. Reject an
// oversized or malformed paste as one unit, without truncating its last rows.
export function delimited(input: string, sep: string): string[][] | undefined {
  if (input.length > maxBytes) return;
  const data: string[][] = [];
  let row: string[] = [],
    v = '',
    quoted = false,
    closed = false,
    n = 0;
  input = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (input.endsWith('\n')) input = input.slice(0, -1);
  for (let i = 0; i <= input.length; i++) {
    const ch = i === input.length ? '\n' : input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          v += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else v += ch;
      continue;
    }
    if (ch === '\n' || ch === sep) {
      if (++n > maxCells || row.length >= columns || data.length >= rows) return;
      row.push(v);
      closed = false;
      v = '';
      if (ch === '\n') {
        data.push(row);
        row = [];
      }
    } else if (closed) return;
    else if (!v && ch === '"') quoted = true;
    else v += ch;
  }
  if (!quoted) return data;
}
export const safeText = (v: string) => (/^[\s]*[=+@']|^\s*-(?!\d+(\.\d+)?$)|^0\d|^\d{16}/.test(v) ? "'" + v : v);
export const encodeRows = (values: string[][], sep: string) =>
  values
    .map((row) =>
      row.map((v) => (v.includes(sep) || /[\n\r"]/u.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v)).join(sep),
    )
    .join('\r\n');
