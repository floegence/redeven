import type { Worksheet, Chart } from './workbook';
import type { Calculated } from './sheetEngine';
import { areas, areaName, areaSize, parseArea, overlap, includesCell } from './gridRules';
import { address, letter, position, maxCells, type Rectangle, type Cell } from './gridGeometry';
import type { Label } from './workspace';
export const aggregates = {
  sum: 'sheetSum',
  average: 'sheetAverage',
  count: 'sheetCount',
  min: 'sheetMin',
  max: 'sheetMax',
} as const;
export type Aggregate = keyof typeof aggregates;
export type Pivot = {
  table_id?: string;
  title: string;
  range: string;
  row: number;
  column: number;
  value: number;
  aggregate: Aggregate;
  chart: 'none' | 'column' | 'line';
};
export type DataTable = { range: string; name: string; banded: boolean; totals: boolean; expand: boolean };
export type Values = Record<string, Calculated>;
export const samePivot = (a?: Pivot, b?: Pivot) =>
  a === b ||
  (!!a &&
    !!b &&
    a.table_id === b.table_id &&
    a.title === b.title &&
    a.range === b.range &&
    a.row === b.row &&
    a.column === b.column &&
    a.value === b.value &&
    a.aggregate === b.aggregate &&
    a.chart === b.chart);
export const sameTable = (a?: DataTable, b?: DataTable) =>
  a === b ||
  (!!a &&
    !!b &&
    a.name === b.name &&
    a.range === b.range &&
    a.banded === b.banded &&
    a.totals === b.totals &&
    a.expand === b.expand);
function title(v: string, limit: number) {
  return !!v && v.trim() === v && Array.from(v).length <= limit && !/[\p{Cc}\p{Bidi_Control}]/u.test(v);
}
export function sources<T extends { range: string }>(specs: Record<string, T> = {}) {
  return Object.entries(specs).map(([id, spec]) => ({ id, spec, rect: parseArea(spec.range)! }));
}
export function sourceAt(tab: Worksheet, p: Cell) {
  return sources(tab.tables).find((s) => includesCell(s.rect, p));
}
export function analysisError(tab: Worksheet): Label | undefined {
  const tables = sources(tab.tables),
    pivots = sources(tab.pivots),
    merges = areas(tab.merges);
  if (tables.length > 32 || pivots.length > 12) return 'sheetViewLimit';
  for (const { rect } of [...tables, ...pivots]) {
    if (!rect || rect.top === rect.bottom || areaSize(rect) > maxCells) return 'sheetSourceHint';
    if (merges.some((m) => overlap(m.rect, rect))) return 'sheetOverlap';
  }
  for (const [i, { rect, spec }] of tables.entries()) {
    if (
      !title(spec.name, 64) ||
      tables.slice(0, i).some((m) => m.spec.name.toLowerCase() === spec.name.toLowerCase() || overlap(m.rect, rect))
    )
      return 'sheetTableHint';
  }
  for (const { spec: p, rect } of pivots) {
    const n = rect.right - rect.left + 1;
    if (
      (p.table_id && tab.tables?.[p.table_id]?.range !== p.range) ||
      !title(p.title, 80) ||
      ![p.row, p.column, p.value].every(Number.isInteger) ||
      p.row < 1 ||
      p.value < 1 ||
      p.column < 0 ||
      Math.max(p.row, p.column, p.value) > n ||
      new Set([p.row, p.column, p.value]).size !== 3 ||
      !Object.hasOwn(aggregates, p.aggregate) ||
      !['none', 'line', 'column'].includes(p.chart)
    )
      return 'sheetPivotHint';
  }
  if (
    Object.entries(tab.numbers ?? {}).some(
      ([a, v]) => !position(a) || ((tab.formats?.[a] ?? 0) & 24) !== 0 || !parsePattern(v),
    )
  )
    return 'sheetPatternHint';
}
// Keep explicit table bindings and concrete source ranges consistent in the
// same revision. Converting a table to a range pins its last source.
export function tablePatch(tab: Worksheet, tables: Record<string, DataTable>) {
  if (!tab.pivots) return { tables };
  const pivots = { ...tab.pivots };
  for (const [id, p] of Object.entries(pivots)) {
    if (!p.table_id) continue;
    const source = tables[p.table_id];
    if (!source) pivots[id] = { ...p, table_id: undefined };
    else if (source.range !== p.range) pivots[id] = { ...p, range: source.range };
  }
  return { tables, pivots };
}
export function extendTables(
  tab: Worksheet,
  cells: Worksheet['cells'],
  written: Rectangle,
): Pick<Worksheet, 'cells' | 'tables' | 'pivots'> {
  if (!tab.tables) return { cells };
  const tables = { ...tab.tables };
  for (const { id, spec, rect: r } of sources(tables)) {
    if (
      !spec.expand ||
      written.top > r.bottom + 1 ||
      written.bottom <= r.bottom ||
      written.right < r.left ||
      written.left > r.right
    )
      continue;
    let bottom = r.bottom;
    for (let y = r.bottom + 1; y <= written.bottom; y++) {
      let added = false,
        occupied = false;
      for (let x = r.left; x <= r.right; x++) {
        const key = address({ x, y });
        if (tab.cells[key]) occupied = true;
        if (cells[key] && x >= written.left && x <= written.right) added = true;
      }
      if (occupied || !added) break;
      bottom = y;
    }
    if (bottom > r.bottom) tables[id] = { ...spec, range: areaName({ ...r, bottom }) };
  }
  return { cells, ...tablePatch(tab, tables) };
}
// Deliberately bounded Excel-style subset, with locale-aware punctuation.
export function parsePattern(code: string) {
  const m = /^([$€£¥₹]?)(#,##)?0(?:\.(0{0,6}#{0,6}))?(%?)$/u.exec(code);
  if (!m || (m[1] && m[4]) || m[3] === '' || (m[3]?.length ?? 0) > 6) return;
  const decimals = m[3] ?? '';
  return {
    prefix: m[1],
    options: {
      useGrouping: !!m[2],
      minimumFractionDigits: decimals.replaceAll('#', '').length,
      maximumFractionDigits: decimals.length,
      style: m[4] ? 'percent' : 'decimal',
    } satisfies Intl.NumberFormatOptions,
  };
}
export function numberRenderer(locale: string) {
  const cache = new Map<string, (v: number) => string>();
  return (code: string, n: number) => {
    let draw = cache.get(code);
    if (!draw) {
      const parsed = parsePattern(code);
      if (!parsed) return '';
      const nf = new Intl.NumberFormat(locale, parsed.options);
      draw = (v) => (parsed.prefix ? (v < 0 ? '-' : '') + parsed.prefix + nf.format(Math.abs(v)) : nf.format(v));
      cache.set(code, draw);
    }
    return draw(n);
  };
}
export function numberPatch(tab: Worksheet, r: Rectangle, code: string) {
  if (areaSize(r) > maxCells || (code && !parsePattern(code))) return;
  const numbers = { ...tab.numbers },
    formats = { ...tab.formats };
  for (let y = r.top; y <= r.bottom; y++)
    for (let x = r.left; x <= r.right; x++) {
      const key = address({ x, y });
      if (code) numbers[key] = code;
      else delete numbers[key];
      const flag = (formats[key] ?? 0) & ~24;
      if (flag) formats[key] = flag;
      else delete formats[key];
    }
  return { numbers, formats };
}
export function fields(rect: Rectangle, values: Values) {
  return Array.from({ length: rect.right - rect.left + 1 }, (_, i) => {
    const x = rect.left + i;
    return { id: i + 1, name: values[letter(x) + rect.top]?.value || letter(x), col: letter(x) };
  });
}
export type Metric = { count: number; sum: number; numeric: number; min: number; max: number };
const metric = (): Metric => ({ count: 0, sum: 0, numeric: 0, min: Infinity, max: -Infinity });
function add(m: Metric, c?: Calculated) {
  if (!c || !c.value || c.error) return;
  m.count++;
  const n = c.number;
  if (n === undefined || !Number.isFinite(n)) return;
  m.numeric++;
  m.min = Math.min(m.min, n);
  m.max = Math.max(m.max, n);
  m.sum += n;
}
function read(m: Metric | undefined, fn: Aggregate) {
  if (!m) return;
  if (fn === 'count') return m.count;
  if (!m.numeric) return;
  return fn === 'average' ? m.sum / m.numeric : m[fn];
}
export function profile(r: Rectangle, values: Values, visible?: (row: number) => boolean) {
  return fields(r, values).map((field) => {
    const m = metric(),
      distinct = new Set<string>();
    let missing = 0,
      errors = 0,
      low = '',
      high = '';
    for (let y = r.top + 1; y <= r.bottom; y++) {
      if (visible && !visible(y)) continue;
      const a = field.col + y,
        c = values[a];
      if (c?.error) {
        errors++;
        continue;
      }
      if (!c?.value) {
        missing++;
        continue;
      }
      distinct.add(c.value);
      if (c.number !== undefined) {
        if (c.number < m.min) low = a;
        if (c.number > m.max) high = a;
      }
      add(m, c);
    }
    return { ...field, ...m, missing, errors, low, high, distinct: distinct.size };
  });
}
export type PivotData = {
  columns: string[];
  rows: { label: string; cells: (number | undefined)[]; source: string }[];
  totals: (number | undefined)[];
  metric: string;
  dimension: string;
  skipped: number;
  plot?: { chart: Chart; values: Values };
};
export function pivotData(p: Pivot, values: Values): PivotData | undefined {
  const r = parseArea(p.range);
  if (
    !r ||
    areaSize(r) > maxCells ||
    p.row < 1 ||
    p.value < 1 ||
    p.column < 0 ||
    Math.max(p.row, p.column, p.value) > r.right - r.left + 1
  )
    return;
  const fieldsByID = fields(r, values),
    columns = new Map<string, Metric>(),
    rows = new Map<string, { cells: Map<string, Metric>; total: Metric; source: string }>();
  const item = (col: number, y: number) => values[letter(r.left + col - 1) + y];
  const total = metric();
  let skipped = 0;
  for (let y = r.top + 1; y <= r.bottom; y++) {
    const key = item(p.row, y),
      group = p.column ? item(p.column, y) : undefined,
      c = item(p.value, y);
    if (!key?.value && !group?.value && !c?.value) continue;
    if (key?.error || group?.error) {
      skipped++;
      continue;
    }
    const label = key?.value ?? '',
      column = group?.value ?? '';
    if (!rows.has(label))
      rows.set(label, { cells: new Map(), total: metric(), source: letter(r.left + p.row - 1) + y });
    if (!columns.has(column)) columns.set(column, metric());
    if (rows.size > 200 || columns.size > 12) return;
    const row = rows.get(label)!;
    if (!row.cells.has(column)) row.cells.set(column, metric());
    if (c?.error || !c?.value || (p.aggregate !== 'count' && c.number === undefined)) skipped++;
    for (const m of [total, row.total, columns.get(column)!, row.cells.get(column)!]) add(m, c);
  }
  if (!rows.size || (p.aggregate !== 'count' && !total.numeric)) return;
  const list = [...columns.keys()],
    group = (all: Metric, map: Map<string, Metric>) => [
      ...(p.column ? list.map((k) => read(map.get(k), p.aggregate)) : []),
      read(all, p.aggregate),
    ];
  const result: PivotData = {
    columns: p.column ? list : [],
    rows: Array.from(rows, ([label, row]) => ({ label, cells: group(row.total, row.cells), source: row.source })),
    totals: group(total, columns),
    metric: fieldsByID[p.value - 1].name,
    dimension: fieldsByID[p.row - 1].name,
    skipped,
  };
  if (
    [...result.totals, ...result.rows.flatMap((row) => row.cells)].some((n) => n !== undefined && !Number.isFinite(n))
  )
    return;
  if (p.chart !== 'none') {
    const points: Values = { A1: { value: result.dimension }, B1: { value: result.metric } };
    result.rows.forEach((row, i) => {
      points['A' + (i + 2)] = { value: row.label || '—' };
      const n = row.cells.at(-1);
      if (n !== undefined) points['B' + (i + 2)] = { value: String(n), number: n };
    });
    result.plot = {
      chart: { kind: p.chart, header: true, range: 'A1:B' + (rows.size + 1), title: p.title },
      values: points,
    };
  }
  return result;
}
