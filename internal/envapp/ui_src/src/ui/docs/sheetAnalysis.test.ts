import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import init from '@ironcalc/wasm';
import { inspectFormula } from './formulaHelp';
import { parseArea } from './gridRules';
import {
  analysisError,
  extendTables,
  tablePatch,
  numberPatch,
  numberRenderer,
  parsePattern,
  pivotData,
  profile,
  type Pivot,
  type Values,
} from './sheetAnalysis';
import { evaluate } from './sheetEngine';
import { canShift, shiftedLayout } from './sheetOperations';
import { matchRow, orderedRows, validCriterion, type Filter } from './sheetOrder';
import { mergeBooks, type Workbook, type Worksheet } from './workbook';

const view: Pivot = {
  title: 'Sales',
  range: 'B3:D9',
  row: 1,
  column: 2,
  value: 3,
  aggregate: 'average',
  chart: 'column',
};
const table = { name: 'Orders', range: view.range, banded: true, totals: true, expand: true };
function sheet(): Worksheet {
  return {
    id: 'sales',
    name: 'Sales',
    cells: {
      B3: 'Region',
      C3: 'Channel',
      D3: 'Units',
      B4: 'West',
      C4: 'Web',
      D4: '0',
      B5: 'West',
      C5: 'Web',
      D5: '4',
      B6: 'East',
      C6: 'Store',
      D6: '14',
      B7: 'East',
      C7: 'Web',
      D7: '=1/0',
      B8: 'East',
      D8: 'TBD',
      B9: 'West',
    },
    tables: { a: table },
    pivots: { p: view },
  };
}
const book = (s = sheet()): Workbook => ({ version: 1, sheets: [s] });
beforeAll(async () => {
  const path = createRequire(import.meta.url).resolve('@ironcalc/wasm');
  await init({ module_or_path: Uint8Array.from(await readFile(join(dirname(path), 'wasm_bg.wasm'))) });
});

describe('live analysis views', () => {
  it('calculates marginal means from records, distinguishes zero from empty and plots the row totals', () => {
    const values = evaluate(book()).values[0];
    const d = pivotData(view, values)!;
    expect(d.columns).toEqual(['Web', 'Store', '']);
    expect(d.totals).toEqual([2, 14, undefined, 6]);
    expect(d.rows[0]).toEqual({ source: 'B4', label: 'West', cells: [2, undefined, undefined, 2] });
    expect(d.skipped).toBe(3);
    expect(d.plot?.values.B2.number).toBe(2);
    expect(pivotData({ ...view, aggregate: 'count', column: 0 }, values)?.totals).toEqual([4]);
    expect(pivotData({ ...view, aggregate: 'min' }, values)?.totals.at(-1)).toBe(0);
    expect(pivotData({ ...view, aggregate: 'max' }, values)?.totals.at(-1)).toBe(14);
    expect(pivotData({ ...view, aggregate: 'sum' }, values)?.totals.at(-1)).toBe(18);
    expect(profile(parseArea(view.range)!, values)[2]).toMatchObject({
      errors: 1,
      missing: 1,
      numeric: 3,
      distinct: 4,
      low: 'D4',
      high: 'D6',
    });
    expect(profile(parseArea(view.range)!, values, (y) => y !== 6)[2].sum).toBe(4);
  });
  it('bounds axes and rejects invalid data instead of publishing a partial result', () => {
    const values: Values = {};
    for (let i = 4; i <= 204; i++) {
      values['B' + i] = { value: String(i) };
      values['C' + i] = { value: String(i) };
      values['D' + i] = { value: '1', number: 1 };
    }
    expect(pivotData({ ...view, range: 'B3:D16' }, values)).toBeUndefined();
    expect(pivotData({ ...view, range: 'B3:D204', column: 0 }, values)).toBeUndefined();
    expect(pivotData({ ...view, range: 'B3:D203', column: 0 }, values)?.rows.length).toBe(200);
    expect(pivotData(view, {})).toBeUndefined();
    expect(analysisError({ ...sheet(), pivots: { p: { ...view, value: 2 } } })).toBe('sheetPivotHint');
    expect(analysisError({ ...sheet(), merges: { 'A4:C4': true } })).toBe('sheetOverlap');
    expect(analysisError({ ...sheet(), tables: { a: table, b: { ...table, name: 'ORDERS', range: 'F1:H5' } } })).toBe(
      'sheetTableHint',
    );
  });
  it('expands only into contiguous empty rows and keeps the approved pivot range pinned', () => {
    const s = sheet();
    s.cells.B12 = 'Existing';
    const cells = { ...s.cells, C10: 'New', D11: '6', B12: 'Existing' };
    const result = extendTables(s, cells, parseArea('B10:D12')!);
    expect(result.tables?.a.range).toBe('B3:D11');
    expect(extendTables(s, cells, parseArea('D11:D11')!).tables?.a.range).toBe('B3:D9');
    expect(s.pivots!.p.range).toBe(view.range);
  });
  it('grows a named pivot with its table, keeping unbound views fixed on the approved selection', () => {
    const tab = sheet();
    tab.pivots!.linked = { ...view, table_id: 'a' };
    const next = { ...tab, ...extendTables(tab, { ...tab.cells, D10: '5' }, parseArea('D10:D10')!) };
    expect(next.pivots!.linked.range).toBe('B3:D10');
    expect(next.pivots!.p.range).toBe('B3:D9');
    expect(analysisError(next)).toBeUndefined();
    expect(analysisError({ ...next, tables: {} })).toBe('sheetPivotHint');
    const detached = tablePatch(next, {});
    expect(detached.pivots!.linked.table_id).toBeUndefined();
    expect(detached.pivots!.linked.range).toBe('B3:D10');
  });
  it('relocates relative field indexes on insertion and blocks destructive removal', () => {
    const op = { sheet: 0, kind: 'axis', axis: 'x', at: 3, count: 2, remove: false } as const;
    const layout = shiftedLayout(sheet(), op)!;
    expect(layout.tables?.a.range).toBe('B3:F9');
    expect(layout.pivots?.p).toMatchObject({ row: 1, column: 4, value: 5, range: 'B3:F9' });
    expect(canShift(sheet(), { ...op, remove: true })).toBe(false);
    expect(shiftedLayout(sheet(), { ...op, at: 1 })?.pivots?.p).toMatchObject({ column: 2, value: 3, range: 'D3:F9' });
  });
  it('merges independent view edits and detects same-view and overlapping table conflicts', () => {
    const base = book(),
      mine = book(),
      remote = book();
    mine.sheets[0].pivots = { p: { ...view, chart: 'line' } };
    remote.sheets[0].numbers = { D6: '0.00' };
    expect(mergeBooks(base, mine, remote)?.sheets[0]).toMatchObject({
      pivots: mine.sheets[0].pivots,
      numbers: remote.sheets[0].numbers,
    });
    const percent = book();
    percent.sheets[0].formats = { D6: 8 };
    expect(mergeBooks(base, percent, remote)).toBeUndefined();
    remote.sheets[0].pivots = {};
    expect(mergeBooks(base, mine, remote)).toBeUndefined();
    const a = book(),
      b = book();
    a.sheets[0].tables!.b = { ...table, name: 'Other', range: 'F1:H6' };
    b.sheets[0].tables!.c = { ...table, name: 'Another', range: 'H5:J8' };
    expect(mergeBooks(base, a, b)).toBeUndefined();
  });
});

describe('ordering and local filters', () => {
  it('sorts numerically within groups, preserving blank order and stable ties', () => {
    const rows = [
      ['A', ''],
      ['B', '9'],
      ['A', '2'],
      ['A', '10'],
      ['A', '2'],
    ];
    const keys = [
      { column: 1, descending: false },
      { column: 2, descending: true },
    ];
    expect(
      orderedRows(1, 5, keys, (x, y) => {
        const value = rows[y - 1][x - 1];
        return { value, number: x === 2 && value ? Number(value) : undefined };
      }).map((r) => r.y),
    ).toEqual([4, 3, 5, 1, 2]);
  });
  it('moves formulas and number patterns with the record and prevents partial table sorting', () => {
    const s = sheet();
    s.cells.D5 = '=D4+4';
    s.numbers = { D5: '0.00' };
    const op = {
      kind: 'sort',
      sheet: 0,
      area: parseArea('B4:D9')!,
      column: 2,
      descending: true,
      then: [{ column: 4, descending: true }],
    } as const;
    const sorted = evaluate(book(s), { ...op, then: [...op.then] }).updated!.sheets[0];
    expect(sorted.cells.D4).toBe('=D3+4');
    expect(sorted.numbers).toEqual({ D4: '0.00' });
    expect(() => evaluate(book(s), { ...op, then: [], area: parseArea('B4:C9')! })).toThrow(RangeError);
  });
  it('compares numbers before custom formatting and preserves headers and outside rows', () => {
    const filter: Filter = {
      area: parseArea('B3:D9')!,
      header: true,
      any: false,
      conditions: [
        { column: 2, op: 'equals', text: 'North' },
        { column: 4, op: 'above', text: '13' },
      ],
    };
    const read = (x: number) => (x === 2 ? { shown: 'East' } : { shown: '$14', raw: { value: '14', number: 14 } });
    expect([2, 3, 4, 10].map((y) => matchRow(filter, y, read))).toEqual([true, true, false, true]);
    expect(matchRow({ ...filter, any: true }, 4, read)).toBe(true);
    expect(validCriterion({ column: 1, op: 'below', text: 'Infinity' })).toBe(false);
  });
});

describe('number display and formula assistance', () => {
  it('respects locale, significant decimals and currency without changing inputs', () => {
    const render = numberRenderer('en-US');
    expect(render('$#,##0.0##', -1234.5)).toBe('-$1,234.5');
    expect(render('0.00%', 0.234)).toBe('23.40%');
    expect(numberRenderer('de-DE')('#,##0.00', 1234)).toBe('1.234,00');
    for (const code of ['0.', '0.#0', '0.0000000', '$0%', '0;0', '0.0E0']) expect(parsePattern(code)).toBeUndefined();
    const s = sheet();
    s.formats = { D4: 9 };
    expect(numberPatch(s, parseArea('D4:D4')!, '0.0')).toEqual({ numbers: { D4: '0.0' }, formats: { D4: 1 } });
    expect(s.formats.D4).toBe(9);
  });
  it('completes at the insertion point, including inside nested calls and after Unicode', () => {
    const inspect = (formula: string, cursor = formula.length) => inspectFormula({ formula, cursor, sheet: 'Sales' });
    expect(inspect('=su', 3).choices[0]).toBe('SUM');
    expect(inspect('=IF(A1,SU', 9).choices).toContain('SUMIFS');
    expect(inspect('=IF("🌿",SU').choices).toContain('SUM');
    expect(inspect('=SUM(A1,MAX(B1,').argument).toEqual(['MAX', 2]);
    expect(inspect('="SU').choices).toEqual([]);
  });
  it('highlights only parsed references on this sheet and bounds decoration work', () => {
    const inspect = (formula: string) => inspectFormula({ formula, cursor: formula.length, sheet: 'Sales' });
    const refs = inspect('=SUM($B$2:C3,"D4",Other!F6,Sales!$E7)').ranges;
    expect(refs.map((r) => r.name)).toEqual(['$B$2:C3', 'Sales!$E7']);
    expect(refs[0].rect).toEqual(parseArea('B2:C3'));
    expect(inspect('=SUM(' + Array(40).fill('A1').join(',') + ')').ranges.length).toBe(32);
  });
});
