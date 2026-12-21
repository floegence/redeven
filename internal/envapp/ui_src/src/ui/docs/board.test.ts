import { describe, it, expect } from 'vitest';
import type { Workbook } from './workbook';
import { moved, place, fits, starter, sourceRange, sameDesign, validMetrics, type Board, type Source } from './board';
import { createDataset, summarize, previous } from './boardEngine';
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
describe('Business analysis', () => {
  it('joins through another workbook, preserves column offsets on misses and rejects drift in any source', () => {
    const { book, source, calc, board } = sample();
    const geo: Workbook = { version: 1, sheets: [book.sheets[1]] };
    const model: Source = {
      book: source.book,
      from: source.from,
      links: [
        { book: 'regions', table: source.lookup!, left: 2, right: 1 },
        { book: 'markets', table: source.lookup!, left: 5, right: 1 },
        { book: 'months', table: source.lookup!, left: 1, right: 1 },
      ],
    };
    const m = { East: { value: 'East' }, West: { value: 'West' } };
    const markets = { A2: m.East, B2: { value: 'North' }, A3: m.West, B3: { value: 'South' } };
    const joined = () =>
      createDataset(
        model,
        book,
        calc,
        { regions: geo, markets: geo, months: geo },
        {
          regions: { values: [calc.values[1]] },
          markets: { values: [markets] },
          months: { values: [{ A2: { value: 'Jan' }, B2: { value: 'Q1' } }] },
        },
      );
    const data = joined();
    expect(data.rows[0][6]?.value).toBe('North');
    expect(data.rows[3].slice(3, 7)).toEqual([undefined, undefined, undefined, undefined]);
    expect(data.rows[3][8]?.value).toBe('Q1');
    expect(
      summarize(data, { ...board, source: model }, { filters: { 7: 'North' }, query: '', drill: { index: 2, by: 1 } })
        .slices[2].points,
    ).toEqual([
      { label: 'Jan', value: 10 },
      { label: 'Feb', value: 20 },
    ]);
    markets.A3 = m.East;
    expect(joined).toThrow('sheetDuplicateKeys');
    geo.sheets[0].cells.A1 = 'New ID';
    expect(joined).toThrow('sheetSourceChanged');
  });
  it('compares full calendar months across leap years and clips partial intervals', () => {
    expect(previous({ start: '2025-02-01', end: '2025-02-28' }, 12)).toEqual({
      start: '2024-02-01',
      end: '2024-02-29',
    });
    expect(previous({ start: '2024-03-01', end: '2024-03-31' }, 1)).toEqual({ start: '2024-02-01', end: '2024-02-29' });
    expect(previous({ start: '2025-01-23', end: '2025-01-31' }, 1)).toEqual({ start: '2024-12-23', end: '2024-12-31' });
    expect(previous({ start: '2024-02-12', end: '2024-02-29' }, 12)).toEqual({
      start: '2023-02-12',
      end: '2023-02-28',
    });
  });
  it('calculates a ratio of sums per period, keeps missing comparisons empty and sorts dates', () => {
    const { board } = sample();
    board.date = 1;
    board.metrics = [
      { field: 3, name: 'Sales', aggregate: 'sum' },
      { field: 2, name: 'Profit', aggregate: 'sum' },
      { field: 2, name: 'Margin', aggregate: 'calculated', operand: 1, op: '%' },
    ];
    board.cards = [board.cards[0], { ...board.cards[0], metric: 3 }, { ...board.cards[1], metric: 3 }];
    const cell = (n: number) => ({ value: String(n), number: n });
    const row = (value: string, p: number, r: number) => [{ value }, cell(p), cell(r)];
    const data = {
      unmatched: 0,
      rows: [
        row('2024-02-29', 6, 40),
        row('2025-01-12', 4, 0),
        row('2025-02-24', 5, 10),
        row('2025-02-01', 1, 30),
        row('2025-02-29', 7, 100),
      ],
    };
    const sel = { filters: {}, query: '' };
    const result = summarize(data, board, sel);
    expect(result.period).toEqual({ start: '2025-02-01', end: '2025-02-28' });
    expect(result.invalid).toBe(1);
    const sameDay = {
      rows: [row('2024-02-10', 4, 15), row('2024-02-11', 1, 4), row('2025-02-10', 5, 30), row('2025-01-10', 3, 20)],
      unmatched: 0,
    };
    const day = summarize(sameDay, board, { ...sel, filters: { 1: '2025-02-10' } });
    expect(day.slices[0]).toMatchObject({ total: 30, year: 15, month: 20 });
    const invalid = { rows: [row('2025-02-29', 1, 20)], unmatched: 0 };
    expect(summarize(invalid, board, sel).count).toBe(0);
    expect(summarize(invalid, board, { ...sel, period: null }).count).toBe(1);
    expect(result.slices[0]).toMatchObject({ total: 40, year: 40, month: 0 });
    expect(result.slices[1]).toMatchObject({ total: 15, year: 15, month: undefined });
    expect(result.slices[2].points.map((p) => p.label)).toEqual(['2025-02-01', '2025-02-24']);
    expect(summarize(data, board, { ...sel, period: null }).count).toBe(5);
    expect(
      summarize(data, board, { ...sel, period: { start: '2025-02-02', end: '2025-02-24' } }).slices[1],
    ).toMatchObject({ total: 50, year: undefined });
    expect(validMetrics(board.metrics)).toBe(true);
    const next = structuredClone(board);
    next.metrics[2].operand = 3;
    expect(validMetrics(next.metrics)).toBe(false);
    expect(sameDesign(board, next)).toBe(false);
  });
  it('pages only the matching rows while retaining absolute source addresses', () => {
    const { board } = sample();
    const rows = Array.from({ length: 43 }, (_, i) => [{ value: i % 2 ? 'West' : 'East' }]);
    const result = summarize({ rows, unmatched: 0, positions: rows.map((_, i) => i + 8) }, board, {
      filters: { 1: 'East' },
      query: '',
      page: 1,
    });
    expect(result.count).toBe(22);
    expect(result.detail?.map((r) => r.row)).toEqual([48, 50]);
  });
  it('packs all four templates and normalizes the legacy link while comparing revisions', () => {
    const { book, source, board } = sample();
    for (const mode of ['overview', 'ranking', 'scorecard', 'trend'] as const) {
      const out = starter(source, book.sheets[0], mode, 1);
      expect(out.cards.every((c, i) => fits(c, out.cards, i))).toBe(true);
      expect(out.slicers).not.toContain(1);
    }
    const next: Source = {
      from: source.from,
      book: source.book,
      links: [{ book: source.book, table: source.lookup!, left: 2, right: 1 }],
    };
    expect(sameDesign(board, { ...board, source: next })).toBe(true);
    expect(sameDesign(board, { ...board, date: 1 })).toBe(false);
    next.links![0].book = 'external';
    expect(sameDesign(board, { ...board, source: next })).toBe(false);
    delete book.sheets[0].cells.C2;
    expect(starter(next, book.sheets[0], 'trend', 4).metrics[0].field).toBe(1);
  });
});
