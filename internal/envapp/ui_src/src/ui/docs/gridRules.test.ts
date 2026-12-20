import { describe, expect, it } from 'vitest';
import { type Workbook, type Worksheet, sameBook, mergeBooks, validSize } from './workbook';
import {
  accepts,
  validRule,
  layoutError,
  parseArea,
  expandedRange,
  matchesRule,
  mergePatch,
  areas,
  type GridRule,
} from './gridRules';
import { canShift, shiftedLayout } from './sheetOperations';
import { cleanRange, paintRange } from './gridActions';
const tab = (patch: Partial<Worksheet> = {}): Worksheet => ({ id: 'test', name: 'Test', cells: {}, ...patch });
const book = (patch: Partial<Worksheet> = {}): Workbook => ({ version: 1, sheets: [tab(patch)] });
const r = (key: string) => parseArea(key)!;
const numeric: GridRule = { kind: 'between', args: ['-1.5', '20'] };
describe('Sheet range contracts', () => {
  it('validates literal inputs, blanks and numeric bounds', () => {
    for (const v of ['-1.5', '-.2', '2e1', '']) expect(accepts(numeric, v)).toBe(true);
    for (const v of ['20.1', 'NaN', 'Infinity', ' ', '0x2', '=1']) expect(accepts(numeric, v)).toBe(false);
    expect(accepts({ kind: 'check' }, 'TRUE')).toBe(true);
    expect(accepts({ kind: 'check' }, 'true')).toBe(false);
    for (const args of [[''], ['A', 'A'], [' trailing'], ['=B2'], ["'x"], ['a\n']])
      expect(validRule({ kind: 'list', args }, false)).toBe(false);
    expect(validRule({ kind: 'above', args: ['0'], color: 8 }, true)).toBe(false);
    expect(layoutError(tab({ cells: { A1: 'no' }, validation: { 'A1:A1': numeric } }))).toBe('sheetRejected');
  });
  it('uses calculated numbers and text and never paints an error as a match', () => {
    const test: GridRule = { kind: 'below', args: ['0'], color: 6 };
    expect(matchesRule(test, { value: '−2%', number: -0.02 })).toBe(true);
    expect(matchesRule(test, { value: '-1' })).toBe(false);
    expect(matchesRule(test, { value: '#REF!', error: true, number: -1 })).toBe(false);
    expect(matchesRule({ kind: 'contains', args: ['Ready'], color: 1 }, { value: 'ready now' })).toBe(true);
  });
  it('prevents hidden content and partial merges, including frozen and validated cells', () => {
    const merges = { 'A1:B2': true, 'B3:D4': true };
    const s = tab({ merges });
    expect(expandedRange(r('C2:C3'), areas(merges))).toEqual(r('A1:D4'));
    expect(mergePatch(s, r('A1:B2'))).toEqual({ merges: { 'B3:D4': true } });
    expect(layoutError({ ...s, cells: { B2: '=1' } })).toBe('sheetMergeContent');
    expect(layoutError({ ...s, validation: { 'B4:B7': numeric } })).toBe('sheetOverlap');
    expect(layoutError({ ...s, frozen: true })).toBe('sheetMergeFreeze');
    expect(layoutError({ ...s, freeze_cols: 2 })).toBe('sheetMergeFreeze');
    expect(layoutError({ ...s, freeze_rows: 2 })).toBeUndefined();
    expect(layoutError({ ...s, freeze_rows: 21 })).toBe('sheetFreezeLimits');
    expect(validSize(book({ merges: { 'B2:A1': true } }))).toBe(false);
  });
  it('shifts every affected rule, blocks destructive deletions and protects grid bounds', () => {
    const op = { kind: 'axis', axis: 'y', at: 3, count: 1, sheet: 0, remove: false } as const;
    const s = tab({
      merges: { 'A4:B5': true },
      conditions: { 'C2:C4': { kind: 'above', args: ['2'], color: 4 } },
      validation: { 'C3:C5': numeric },
    });
    expect(shiftedLayout(s, op)).toEqual({
      merges: { 'A5:B6': true },
      conditions: { 'C2:C5': s.conditions!['C2:C4'] },
      validation: { 'C4:C6': numeric },
    });
    expect(canShift(s, { ...op, remove: true })).toBe(false);
    expect(canShift(tab({ validation: { 'A1:A10000': numeric } }), op)).toBe(false);
  });
  it('rebases independent layouts and stops a peer edit that breaks the combined rules', () => {
    const base = book(),
      local = book({ validation: { 'C1:C2': numeric }, freeze_rows: 2 }),
      remote = book({ cells: { C2: '3' }, freeze_cols: 2 });
    expect(sameBook(book({ frozen: true }), book({ freeze_rows: 1 }))).toBe(true);
    expect(sameBook(local, base)).toBe(false);
    expect(mergeBooks(base, local, remote)?.sheets[0]).toMatchObject({
      freeze_cols: 2,
      freeze_rows: 2,
      cells: { C2: '3' },
      validation: local.sheets[0].validation,
    });
    expect(mergeBooks(base, local, book({ cells: { C2: '50' } }))).toBeUndefined();
    expect(mergeBooks(base, local, book({ validation: { 'C2:C3': numeric } }))).toBeUndefined();
    expect(mergeBooks(base, local, book({ freeze_rows: 3 }))).toBeUndefined();
    expect(mergeBooks(base, book({ merges: { 'A1:C1': true } }), remote)).toBeUndefined();
  });
  it('copies only static formatting and keeps other cells intact', () => {
    const s = tab({ cells: { A1: 'keep' }, formats: { A1: 1, B2: 2 } });
    expect(paintRange(s, r('B1:B2'), 17)).toEqual({ A1: 1, B1: 17, B2: 17 });
    expect(paintRange(s, r('B1:B2'), 0)).toEqual({ A1: 1 });
    expect(s.formats?.B2).toBe(2);
  });
  it('compacts duplicate rows with their styles and preserves header and adjacent data', () => {
    const s = tab({ cells: { A1: 'x', A2: 'x', A3: 'x', A4: 'z', B4: 'y', C3: 'outside' }, formats: { B4: 32 } });
    const result = cleanRange(s, r('A1:B4'), 'sheetUnique', true, ',');
    expect(result.patch).toEqual({ cells: { A1: 'x', A2: 'x', A3: 'z', B3: 'y', C3: 'outside' }, formats: { B3: 32 } });
    expect(result.count).toBe(4);
    expect(s.cells.A3).toBe('x');
  });
  it('protects formulas, escaped text, neighbors and validation in bulk edits', () => {
    const s = tab({ cells: { A1: ' =A2', A2: '  a  b ', A3: '=A1', A4: '01|=1|abc' } });
    expect(cleanRange(s, r('A1:A3'), 'sheetTrim', false, ',').patch?.cells).toMatchObject({
      A1: "'=A2",
      A2: 'a b',
      A3: '=A1',
    });
    expect(cleanRange(s, r('A1:A3'), 'sheetUnique', false, ',').error).toBe('sheetKeepFormula');
    expect(cleanRange(s, r('A4:A4'), 'sheetSplit', false, '|').patch?.cells).toMatchObject({
      A4: "'01",
      B4: "'=1",
      C4: 'abc',
    });
    expect(cleanRange({ ...s, cells: { ...s.cells, C4: 'keep' } }, r('A4:A4'), 'sheetSplit', false, '|').error).toBe(
      'sheetOccupied',
    );
    expect(cleanRange({ ...s, validation: { 'C4:C4': numeric } }, r('A4:A4'), 'sheetSplit', false, '|').error).toBe(
      'sheetRejected',
    );
  });
});
