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
export type Measure = { field: number; aggregate: Aggregate; op?: '+' | '-' | '*' | '/'; operand?: number };
export const dateUnits = { year: 'sheetYear', quarter: 'sheetQuarter', month: 'sheetMonth' } as const;
export type Pivot = {
  levels?: number[];
  measures?: Measure[];
  date?: keyof typeof dateUnits;
  slicer?: number;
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
    a.date === b.date &&
    (a.slicer ?? 0) === (b.slicer ?? 0) &&
    (a.levels ?? []).join(',') === (b.levels ?? []).join(',') &&
    (a.measures?.length ?? 0) === (b.measures?.length ?? 0) &&
    (a.measures ?? []).every((m, i) => measureKey(m) === measureKey(b.measures![i])) &&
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
const measureKey = (m: Measure) => [m.field, m.aggregate, m.op, m.operand].join(':');
export const measuresOf = (p: Pivot): Measure[] => [{ field: p.value, aggregate: p.aggregate }, ...(p.measures ?? [])];
function validAnalysisFields(p: Pivot, n: number) {
  const index = (x: number) => Number.isInteger(x) && x > 0 && x <= n;
  const keys = [p.row, p.column, p.value, ...(p.levels ?? [])];
  const metrics = measuresOf(p);
  return (
    keys.length <= 5 &&
    new Set(keys).size === keys.length &&
    keys.every((k, i) => (i === 1 && k === 0) || index(k)) &&
    (!p.date || Object.hasOwn(dateUnits, p.date)) &&
    (!p.slicer || index(p.slicer)) &&
    metrics.length <= 4 &&
    new Set(metrics.map(measureKey)).size === metrics.length &&
    metrics.every(
      (m) =>
        index(m.field) &&
        Object.hasOwn(aggregates, m.aggregate) &&
        (m.op ? ['+', '-', '*', '/'].includes(m.op) && index(m.operand!) : !m.operand),
    )
  );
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
      !validAnalysisFields(p, n) ||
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
export function profile(r: Rectangle, values: Values, visible?: (row: number) => boolean, totalsOnly = false) {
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
      if (totalsOnly) {
        add(m, c);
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
  headers?: string[];
  rows: { label: string; path?: string[]; cells: (number | undefined)[]; source: string }[];
  totals: (number | undefined)[];
  metric: string;
  dimension: string;
  skipped: number;
  plot?: { chart: Chart; values: Values };
};

// Interpret calendar dates without Date.parse's timezone and rollover behavior.
export function dateBucket(s: string, unit: NonNullable<Pivot['date']>) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s)
    return;
  const year = s.slice(0, 4);
  return unit === 'year' ? year : unit === 'month' ? s.slice(0, 7) : year + ' Q' + Math.ceil(Number(s.slice(5, 7)) / 3);
}
type Bucket = { total: Metric[]; cells: Map<string, Metric[]> };
type Group = Bucket & { source: string; children: Map<string, Group> };
export const pivotLabels = (t: (k: Label) => string): Partial<Record<Label, string>> =>
  Object.fromEntries([...Object.values(aggregates), 'sheetTotal' as const].map((k) => [k, t(k)]));
type PivotOptions = { raw?: Worksheet['cells']; slice?: string; t?: (k: Label) => string };
export function pivotData(p: Pivot, values: Values, opts: PivotOptions = {}): PivotData | undefined {
  const r = parseArea(p.range);
  if (!r || areaSize(r) > maxCells || !validAnalysisFields(p, r.right - r.left + 1)) return;
  const fieldsByID = fields(r, values),
    names = fieldsByID.map((f) => f.name),
    cols = fieldsByID.map((f) => f.col);
  const dims = [p.row, ...(p.levels ?? [])],
    metrics = measuresOf(p);
  const labelOf = (m: Measure) => names[m.field - 1] + (m.op ? ' ' + m.op + ' ' + names[m.operand! - 1] : '');
  const titles = metrics.map((m) => (opts.t?.(aggregates[m.aggregate]) ?? m.aggregate) + ' · ' + labelOf(m));
  const vector = () => metrics.map(metric),
    bucket = (): Bucket => ({ total: vector(), cells: new Map() });
  const groups = new Map<string, Group>(),
    grand = bucket();
  const item = (x: number, y: number) => values[cols[x - 1] + y];
  const measure = (m: Measure, y: number) => {
    const v = item(m.field, y);
    if (!m.op) return v;
    const b = item(m.operand!, y),
      left = v?.number,
      right = b?.number;
    if (v?.error || b?.error || left === undefined || right === undefined || (m.op === '/' && right === 0)) return;
    const n = m.op === '+' ? left + right : m.op === '-' ? left - right : m.op === '*' ? left * right : left / right;
    return Number.isFinite(n) ? { value: String(n), number: n } : undefined;
  };
  let size = 0,
    skipped = 0;
  for (let y = r.top + 1; y <= r.bottom; y++) {
    if (p.slicer && opts.slice !== undefined && (item(p.slicer, y)?.value ?? '') !== opts.slice) continue;
    const keys = dims.map((x) => item(x, y)),
      group = p.column ? item(p.column, y) : undefined;
    if (!keys.some((k) => k?.value) && !group?.value && !metrics.some((m) => item(m.field, y)?.value)) continue;
    if (keys.some((k) => k?.error) || group?.error) {
      skipped++;
      continue;
    }
    const path = keys.map((k) => k?.value ?? '');
    if (p.date) {
      const raw = opts.raw?.[cols[p.row - 1] + y];
      const date = dateBucket(raw && !raw.startsWith('=') ? raw : path[0], p.date);
      if (!date) {
        skipped++;
        continue;
      }
      path[0] = date;
    }
    const column = group?.value ?? '';
    const cells = metrics.map((m) => measure(m, y));
    const collect = (b: Bucket) => {
      let segment = b.cells.get(column);
      if (!segment) {
        segment = vector();
        b.cells.set(column, segment);
      }
      for (let i = 0; i < metrics.length; i++) {
        add(b.total[i], cells[i]);
        add(segment[i], cells[i]);
      }
    };
    for (const [i, c] of cells.entries())
      if (!c?.value || ('error' in c && c.error) || (metrics[i].aggregate !== 'count' && c.number === undefined))
        skipped++;
    collect(grand);
    if (grand.cells.size > 12) return;
    let children = groups;
    for (const [i, label] of path.entries()) {
      let node = children.get(label);
      if (!node) {
        if (++size > 200) return;
        node = { ...bucket(), children: new Map(), source: cols[dims[i] - 1] + y };
        children.set(label, node);
      }
      collect(node);
      children = node.children;
    }
  }
  if (!size || !grand.total.some((m, i) => metrics[i].aggregate === 'count' || m.numeric)) return;
  const list = p.column ? [...grand.cells.keys()] : [];
  const cells = (b: Bucket) =>
    [...list.map((k) => b.cells.get(k)), b.total].flatMap((v) => metrics.map((m, i) => read(v?.[i], m.aggregate)));
  const rows: PivotData['rows'] = [];
  function flatten(nodes: Map<string, Group>, parents: string[]) {
    const entries = [...nodes];
    if (p.date && !parents.length) entries.sort(([a], [b]) => a.localeCompare(b));
    for (const [label, node] of entries) {
      const path = [...parents, label];
      rows.push({ label, source: node.source, cells: cells(node), ...(dims.length > 1 ? { path } : {}) });
      if (node.children.size) flatten(node.children, path);
    }
  }
  flatten(groups, []);
  const result: PivotData = {
    columns: list,
    headers:
      metrics.length === 1
        ? undefined
        : [
            ...list.flatMap((key) => titles.map((t) => (key || '—') + ' · ' + t)),
            ...titles.map((t) => (list.length && opts.t ? opts.t('sheetTotal') + ' · ' + t : t)),
          ],
    rows,
    totals: cells(grand),
    metric: metrics.length === 1 ? labelOf(metrics[0]) : titles.at(-1)!,
    dimension: dims.map((x) => names[x - 1]).join(' / '),
    skipped,
  };
  if ([...result.totals, ...rows.flatMap((row) => row.cells)].some((n) => n !== undefined && !Number.isFinite(n)))
    return;
  if (p.chart !== 'none') {
    const points: Values = { A1: { value: names[p.row - 1] } };
    const top = rows.filter((row) => !row.path || row.path.length === 1);
    metrics.forEach((m, j) => {
      const col = letter(j + 2);
      points[col + '1'] = { value: metrics.length > 1 ? titles[j] : labelOf(m) };
      top.forEach((row, i) => {
        points['A' + (i + 2)] = { value: row.label || '—' };
        const n = row.cells[row.cells.length - metrics.length + j];
        if (n !== undefined) points[col + (i + 2)] = { value: String(n), number: n };
      });
    });
    result.plot = {
      chart: {
        kind: p.chart,
        header: true,
        range: 'A1:' + letter(metrics.length + 1) + (top.length + 1),
        title: p.title,
      },
      values: points,
    };
  }
  return result;
}
