import { describe, it, expect } from 'vitest';
import { chartAxis, chartData } from './chartData';
import { canShift } from './sheetOperations';
import { mergeBooks, sameBook, validChart, validSize, type Chart, type Workbook } from './workbook';
const chart: Chart = { title: 'Income', kind: 'line', header: true, range: 'A1:C4' };
const values = {
  A2: { value: 'June' },
  B1: { value: 'Gross' },
  B2: { number: 0, value: '0' },
  C2: { number: -2, value: '-2' },
  B3: { value: '#REF!', error: true },
  B4: { number: 7, value: '7' },
};
const sample = (): Workbook => ({
  version: 1,
  sheets: [{ name: 'Sales', id: 's', cells: {}, charts: { a: { ...chart } } }],
});

describe('live charts', () => {
  it('keeps negative values, zero, gaps and formula errors distinct', () => {
    const result = chartData(chart, values)!;
    expect(result.series).toEqual(['Gross', 'C']);
    expect(result.points[0]).toEqual({ label: 'June', numbers: [0, -2] });
    expect(result.points[1].numbers).toEqual([undefined, undefined]);
    expect(result.min).toBe(-2);
    expect(result.max).toBe(7);
    expect(chartData(chart, {})).toBeUndefined();
    expect(chartAxis(-2, 7).ticks).toEqual([-2, 0, 2, 4, 6, 8]);
    expect(chartAxis(0, 43600).high).toBe(50000);
  });
  it('requires a single positive-total nonnegative series for donuts', () => {
    const donut = { ...chart, kind: 'donut' as const };
    expect(chartData(donut, values)).toBeUndefined();
    expect(chartData({ ...donut, range: 'A1:B4' }, values)?.total).toBe(7);
    expect(chartData({ ...donut, range: 'A1:B2' }, values)).toBeUndefined();
    expect(chartData({ ...donut, range: 'B1:C2' }, values)).toBeUndefined();
  });
  it('bounds ranges and blocks structural changes that destroy source data', () => {
    const tab = sample().sheets[0];
    for (const range of ['A1:DA2', 'A1:A4', 'B1:A3', 'A1:C202', 'A1:C4:D4', 'A1:H2'])
      expect(validChart({ ...chart, range })).toBe(false);
    expect(validChart({ ...chart, range: 'A1:G201' })).toBe(true);
    expect(canShift(tab, { kind: 'axis', sheet: 0, axis: 'y', at: 3, count: 1, remove: true })).toBe(false);
    expect(canShift(tab, { kind: 'axis', sheet: 0, axis: 'x', at: 2, count: 1, remove: false })).toBe(true);
    const book = sample();
    book.sheets[0].charts = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i, chart]));
    expect(validSize(book)).toBe(false);
  });
  it('merges charts by identity without dropping concurrent values or competing designs', () => {
    const base = sample(),
      local = sample(),
      remote = sample();
    expect(sameBook(base, local)).toBe(true);
    local.sheets[0].charts!.a.title = 'Profit';
    remote.sheets[0].charts!.b = { ...chart, kind: 'column' };
    remote.sheets[0].cells.B3 = '99';
    remote.sheets[0].formats = { B3: 65535 };
    expect(mergeBooks(base, local, remote)?.sheets[0]).toMatchObject({
      cells: { B3: '99' },
      charts: { a: { title: 'Profit' }, b: { kind: 'column' } },
      formats: { B3: 65535 },
    });
    remote.sheets[0].charts!.a.kind = 'column';
    expect(mergeBooks(base, local, remote)).toBeUndefined();
    delete remote.sheets[0].charts!.a;
    expect(mergeBooks(base, local, remote)).toBeUndefined();
  });
});
