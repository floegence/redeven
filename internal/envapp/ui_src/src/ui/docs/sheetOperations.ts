import { areas, areaName, overlap, parseArea, freezeRows } from './gridRules';
import { orderedRows, partialTable, type SortKey } from './sheetOrder';
import { sources, analysisError } from './sheetAnalysis';
import { calculatedCell } from './sheetValue';
import type { Model } from '@ironcalc/wasm';
import {
  validChart,
  address,
  columns,
  letter,
  maxBytes,
  position,
  rows,
  type Cell,
  type Workbook,
  type Worksheet,
} from './workbook';
export type Rectangle = { top: number; bottom: number; left: number; right: number };
export type GridOperation = { sheet: number } & (
  | { kind: 'axis'; axis: 'x' | 'y'; at: number; count: number; remove: boolean }
  | { kind: 'deleteTab' }
  | { kind: 'sort'; column: number; descending: boolean; area: Rectangle; then?: SortKey[] }
);
export function shifted(n: number, at: number, count: number, remove: boolean) {
  if (n < at) return n;
  if (!remove) return n + count;
  return n < at + count ? 0 : n - count;
}
// Do not silently remove a series or truncate the source of a chart.
function shiftCharts(s: Worksheet, op: Extract<GridOperation, { kind: 'axis' }>) {
  const charts = { ...s.charts };
  const { axis, at, count, remove } = op;
  for (const [id, c] of Object.entries(charts)) {
    const [a, b] = c.range.split(':').map((k) => position(k)!);
    if (remove && at <= b[axis] && at + count > a[axis]) return;
    a[axis] = shifted(a[axis], at, count, remove);
    b[axis] = shifted(b[axis], at, count, remove);
    const next = { ...c, range: address(a) + ':' + address(b) };
    if (!validChart(next)) return;
    charts[id] = next;
  }
  return charts;
}
// Deleting through a rule or merge would leave an ambiguous target. Moves
// before a range shift it, and inserting within it expands its coverage.
export function shiftedLayout(tab: Worksheet, op: Extract<GridOperation, { kind: 'axis' }>) {
  const { at, count, remove, axis } = op;
  function move<T>(map: Record<string, T> = {}) {
    const out: Record<string, T> = {};
    for (const { rect, value } of areas(map)) {
      const [lo, hi] = axis === 'x' ? (['left', 'right'] as const) : (['top', 'bottom'] as const);
      if (remove && at <= rect[hi] && at + count > rect[lo]) return;
      rect[lo] = shifted(rect[lo], at, count, remove);
      rect[hi] = shifted(rect[hi], at, count, remove);
      const key = areaName(rect);
      if (!parseArea(key)) return;
      out[key] = value;
    }
    return out;
  }
  const merges = move(tab.merges),
    validation = move(tab.validation),
    conditions = move(tab.conditions);
  if (!merges || !conditions || !validation) return;
  const tables = { ...tab.tables },
    pivots = { ...tab.pivots };
  for (const { id, spec, rect } of [...sources(tables), ...sources(pivots)]) {
    const mapped = move({ [spec.range]: true });
    if (!mapped) return;
    const range = Object.keys(mapped)[0];
    if ('aggregate' in spec) {
      const relocate = (field: number) =>
        axis === 'x' && at > rect.left && at <= rect.left + field - 1 ? field + count : field;
      pivots[id] = {
        ...spec,
        range,
        row: relocate(spec.row),
        column: relocate(spec.column),
        value: relocate(spec.value),
        levels: spec.levels?.map(relocate),
        slicer: spec.slicer ? relocate(spec.slicer) : undefined,
        measures: spec.measures?.map((m) => ({
          ...m,
          field: relocate(m.field),
          operand: m.operand ? relocate(m.operand) : undefined,
        })),
      };
    } else tables[id] = { ...spec, range };
  }
  if (analysisError({ ...tab, tables, pivots, merges })) return;
  const fx = tab.freeze_cols ?? 0,
    fy = freezeRows(tab);
  if (areas(merges).some(({ rect: r }) => (r.left <= fx && fx < r.right) || (r.top <= fy && fy < r.bottom))) return;
  return {
    ...(tab.tables ? { tables } : {}),
    ...(tab.pivots ? { pivots } : {}),
    ...(tab.merges ? { merges } : {}),
    ...(tab.conditions ? { conditions } : {}),
    ...(tab.validation ? { validation } : {}),
  };
}
export function canShift(s: Worksheet, op: Extract<GridOperation, { kind: 'axis' }>) {
  if (!shiftedLayout(s, op) || !shiftCharts(s, op)) return false;
  if (op.remove) return true;
  const { axis, at, count } = op;
  const limit = axis === 'x' ? columns : rows;
  const fits = (n: number) => n < at || n + count <= limit;
  return (
    [...Object.keys(s.cells), ...Object.keys(s.formats ?? {}), ...Object.keys(s.numbers ?? {})].every((key) =>
      fits(position(key)![axis]),
    ) &&
    (axis === 'y' || Object.keys(s.widths ?? {}).every((col) => fits(position(col + '1')!.x)))
  );
}
function shiftTab(s: Worksheet, op: Extract<GridOperation, { kind: 'axis' }>) {
  const { axis, at, count, remove } = op;
  function move<T>(map: Record<string, T>, widths = false) {
    const result: Record<string, T> = {};
    for (const [key, value] of Object.entries(map)) {
      const p = position(widths ? key + '1' : key)!;
      p[axis] = shifted(p[axis], at, count, remove);
      if (p[axis]) result[widths ? letter(p.x) : address(p)] = value;
    }
    return result;
  }
  Object.assign(s, shiftedLayout(s, op));
  if (s.charts) s.charts = shiftCharts(s, op)!;
  s.cells = move(s.cells);
  if (s.formats) s.formats = move(s.formats);
  if (s.numbers) s.numbers = move(s.numbers);
  if (s.widths && axis === 'x') s.widths = move(s.widths, true);
}
// Capture all formula sources before reordering. IronCalc relocates relative
// references just as it does for a copy, preserving mixed and absolute ones.
function sortRows(model: Model, book: Workbook, op: Extract<GridOperation, { kind: 'sort' }>) {
  const {
    sheet,
    column,
    descending,
    area: { left, right, top, bottom },
  } = op;
  const s = book.sheets[sheet];
  if (areas(s.merges).some((m) => overlap(m.rect, op.area))) throw new RangeError();
  const keys = [{ column, descending }, ...(op.then ?? [])];
  if (partialTable(s, op.area) || keys.some((k) => k.column < left || k.column > right)) throw new RangeError();
  const order = orderedRows(top, bottom, keys, (x, y) => calculatedCell(model, sheet, y, x));
  model.setSelectedSheet(sheet);
  const cells = { ...s.cells },
    formats = { ...s.formats },
    numbers = { ...s.numbers };
  const moves = order.map(({ y }, i) => {
    if (y === top + i) return;
    for (let x = left; x <= right; x++)
      if (s.cells[address({ x, y })]?.startsWith('=')) {
        model.setSelectedCell(y, left);
        model.setSelectedRange(y, left, y, right);
        return model.copyToClipboard();
      }
  });
  for (const [i, { y }] of order.entries()) {
    if (y === top + i) continue;
    const clip = moves[i];
    if (clip) {
      model.setSelectedCell(top + i, left);
      model.pasteFromClipboard(sheet, clip.range, clip.data, false);
    }
    for (let x = left; x <= right; x++) {
      const a = address({ x, y: top + i }),
        b = address({ x, y });
      if (cells[b]) s.cells[a] = cells[b].startsWith('=') ? model.getCellContent(sheet, top + i, x) : cells[b];
      else delete s.cells[a];
      if (s.numbers) {
        if (numbers[b]) s.numbers[a] = numbers[b];
        else delete s.numbers[a];
      }
      if (s.formats) {
        if (formats[b]) s.formats[a] = formats[b];
        else delete s.formats[a];
      }
    }
  }
}
export class SheetInUse extends Error {}
export function gridOperation(model: Model, book: Workbook, op: GridOperation) {
  const s = book.sheets[op.sheet];
  if (op.kind === 'sort') return sortRows(model, book, op);
  if (op.kind === 'deleteTab') {
    if (book.sheets.length <= 1) throw new RangeError();
    // The engine can leave a dangling name which later rebinds to an unrelated tab.
    // Ask its parser to rename the tab first and reject any dependent formula.
    let marker = '__removed';
    while (book.sheets.some((t) => t.name.toLowerCase() === marker)) marker += '_';
    model.renameSheet(op.sheet, marker);
    for (const [i, tab] of book.sheets.entries())
      if (i !== op.sheet)
        for (const [a, v] of Object.entries(tab.cells))
          if (v.startsWith('=') && v.includes('!')) {
            const p = position(a)!;
            if (model.getCellContent(i, p.y, p.x).toLowerCase().includes(marker)) throw new SheetInUse();
          }
    book.sheets.splice(op.sheet, 1);
    return;
  } else {
    if (!canShift(s, op)) throw new RangeError();
    const method =
      op.axis === 'x' ? (op.remove ? 'deleteColumns' : 'insertColumns') : op.remove ? 'deleteRows' : 'insertRows';
    model[method](op.sheet, op.at, op.count);
    shiftTab(s, op);
  }
  for (const [i, tab] of book.sheets.entries())
    for (const [a, v] of Object.entries(tab.cells)) {
      if (v.startsWith('=')) {
        const { x, y } = position(a)!;
        tab.cells[a] = model.getCellContent(i, y, x);
      }
    }
}
export function matches(s: Worksheet, query: string, display: (key: string) => string) {
  if (!query) return [];
  const text = query.toLowerCase();
  return Object.entries(s.cells)
    .filter(([key, v]) => v.toLowerCase().includes(text) || display(key).toLowerCase().includes(text))
    .map(([key]) => position(key)!)
    .sort((a, b) => a.y - b.y || a.x - b.x);
}
export function replaceInputs(s: Worksheet, targets: Cell[], query: string, replacement: string) {
  const cells = { ...s.cells };
  let size = 0;
  for (const p of targets) {
    const a = address(p);
    const raw = cells[a];
    if (!raw || !query) continue;
    const pieces = raw.split(query);
    const length = raw.length + (pieces.length - 1) * (replacement.length - query.length);
    size += length;
    if (length > 8192 || size > maxBytes) return;
    const v = pieces.join(replacement);
    if (v) cells[a] = v;
    else delete cells[a];
  }
  return cells;
}
