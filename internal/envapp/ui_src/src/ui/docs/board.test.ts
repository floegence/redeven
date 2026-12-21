import { describe, it, expect } from 'vitest';
import type { Workbook } from './workbook';
import { moved, place, fits, starter, sourceRange, sameDesign, validMetrics, type Board, type Source } from './board';
import { createDataset, summarize } from './boardEngine';
import type { Calculation } from './sheetEngine';

function sample() {
  const book: Workbook = {
    version: 1,
    sheets: [
      { id: 'o', name: 'Orders', cells: { A1: 'Month', B1: 'Key', C1: 'Amount', C2: '10' } },
      { id: 'r', name: 'Regions', cells: { A1: 'ID', B1: 'Region' } },
    ],
  };
  const source: Source = {
    book: 'workbook',
    from: sourceRange(book.sheets[0], 'A1:C7')!,
    lookup: sourceRange(book.sheets[1], 'A1:B4')!,
    left: 2,
    right: 1,
  };
  const calc: Calculation = {
    values: [
      {
        A2: { value: 'Jan' },
        B2: { value: 'a' },
        C2: { value: '10', number: 10 },
        A3: { value: 'Feb' },
        B3: { value: 'a' },
        C3: { value: '20', number: 20 },
        A4: { value: 'Jan' },
        B4: { value: 'b' },
        C4: { value: '0', number: 0 },
        A5: { value: 'Jan' },
        B5: { value: 'x' },
        C5: { value: '#REF!', error: true },
        A6: { value: 'Feb' },
        C6: { value: 'N/A' },
      },
      {
        A2: { value: 'a' },
        B2: { value: 'East' },
        A3: { value: 'b' },
        B3: { value: 'West' },
        B4: { value: 'Unknown' },
      },
    ],
  };
  const board: Board = starter(source, book.sheets[0]);
  return { book, source, calc, board };
}
describe('Dashboard', () => {
  it('preserves fact cardinality and skips empty keys, errors and missing values', () => {
    const { book, source, calc, board } = sample();
    const data = createDataset(source, book, calc);
    expect(data.rows.length).toBe(5);
    expect(data.unmatched).toBe(2);
    expect(data.rows[4][4]).toBeUndefined();
    const actions = ['sum', 'average', 'count', 'distinct', 'min', 'max'] as const;
    board.metrics = actions.map((aggregate) => ({ name: aggregate, aggregate, field: 3 }));
    board.cards = actions.map((_, i) => ({ ...board.cards[0], metric: i + 1 }));
    const result = summarize(data, board, { filters: {}, query: '' });
    expect(result.slices.map((s) => s.total)).toEqual([30, 10, 4, 4, 0, 20]);
    expect(summarize(data, board, { filters: { 5: '' }, query: '' }).slices[0].total).toBeUndefined();
  });
  it('filters across both sheets and keeps only the originating chart open for comparisons', () => {
    const { book, source, calc, board } = sample();
    const data = createDataset(source, book, calc);
    board.cards.push({ ...board.cards[2], kind: 'donut' });
    const result = summarize(data, board, { filters: { 5: 'East', 1: 'Jan' }, query: '', origin: 2 });
    expect(result.choices).toEqual({ 1: ['Jan', 'Feb'], 5: ['East', 'West', ''] });
    expect(result.count).toBe(1);
    expect(result.slices.map((s) => s.total)).toEqual([10, 10, 10, 10]);
    expect(result.slices[2].points).toEqual([
      { label: 'East', value: 10 },
      { label: 'West', value: 0 },
    ]);
    expect(result.slices[3].points).toEqual([{ label: 'East', value: 10 }]);
    expect(summarize(data, board, { filters: { 1: 'Feb' }, query: 'EAST' }).slices[0].total).toBe(20);
    expect(summarize(data, board, { filters: { 1: 'Feb' }, query: 'west' }).count).toBe(0);
  });
  it('rejects duplicate keys, stale headers and invalid ranges before aggregation', () => {
    const { book, source, calc } = sample();
    calc.values[1].A4 = { value: 'b' };
    expect(() => createDataset(source, book, calc)).toThrow('sheetDuplicateKeys');
    book.sheets[1].cells.B1 = 'New region';
    expect(() => createDataset(source, book, calc)).toThrow('sheetSourceChanged');
    for (const range of ['A1:B1', 'A1:D9', 'invalid']) expect(sourceRange(book.sheets[0], range)).toBeUndefined();
    book.sheets[0].cells.A1 = '=C1';
    expect(sourceRange(book.sheets[0], 'A1:A9')).toBeUndefined();
  });
  it('does not pass truncated groups off as a full chart', () => {
    const { board } = sample();
    const rows = Array.from({ length: 201 }, (_, i) => [
      { value: String(i) },
      { value: 'a' },
      { value: '1', number: 1 },
    ]);
    const result = summarize({ rows, unmatched: 0 }, board, { filters: {}, query: '' });
    expect(result.slices[0].total).toBe(201);
    expect(result.slices[1]).toEqual({ overflow: true, points: [] });
  });
  it('packs and swaps tiles without modifying the original and rejects overlap or spill', () => {
    const { board } = sample();
    const a = place([], 'kpi', 1, 0)!;
    const b = place([a], 'kpi', 1, 0)!;
    const cards = [a, b];
    expect(moved(cards, 0, 4, 0)?.map((c) => c.x)).toEqual([4, 0]);
    expect(a.x).toBe(0);
    expect(moved(cards, 0, 1, 0)).toBeUndefined();
    expect(moved(cards, 0, 1, 0, true)).toBeUndefined();
    expect(moved(cards, 0, 0, 3)?.[0].y).toBe(3);
    expect(moved(cards, 0, -1, 0)).toBeUndefined();
    expect(fits({ ...b, y: 127 }, [])).toBe(false);
    expect(sameDesign(board, structuredClone(board))).toBe(true);
    expect(sameDesign(board, { ...board, slicers: [] })).toBe(false);
  });
  it('distinguishes repeated numeric columns and rejects colliding metric names', () => {
    const { book, source } = sample();
    book.sheets[0].cells.B2 = '20';
    source.from.headers[1] = 'Amount';
    const plan = starter(source, book.sheets[0]);
    expect(validMetrics(plan.metrics)).toBe(true);
    expect(validMetrics([plan.metrics[0], { ...plan.metrics[0], name: plan.metrics[0].name.toUpperCase() }])).toBe(
      false,
    );
  });
});
