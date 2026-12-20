import { describe, expect, it } from 'vitest';
import { dateBucket, pivotData, analysisError, samePivot, type Values, type Pivot } from './sheetAnalysis';
import { projectReport } from './sheetProjection';
import { seriesSignals } from './sheetSignals';
import { parseArea } from './gridRules';
import { parseSheetLink, refID, reportMarkdown } from './sheetLinks';
import { shiftedLayout } from './sheetOperations';
import { mergeBooks, type Workbook } from './workbook';

const p: Pivot = {
  range: 'A1:F6',
  title: 'Orders',
  row: 1,
  column: 2,
  value: 3,
  aggregate: 'sum',
  date: 'quarter',
  levels: [4, 5],
  slicer: 2,
  measures: [
    { field: 3, op: '/', operand: 6, aggregate: 'average' },
    { field: 3, op: '-', operand: 6, aggregate: 'sum' },
    { field: 6, aggregate: 'min' },
  ],
  chart: 'column',
};
function cells(rows: (string | number)[][]) {
  const values: Values = {};
  rows.forEach((row, i) =>
    row.forEach(
      (v, j) => (values['ABCDEF'[j] + (i + 1)] = { value: String(v), number: typeof v === 'number' ? v : undefined }),
    ),
  );
  return values;
}
const values = cells([
  ['Date', 'Source', 'Revenue', 'Region', 'Team', 'Costs'],
  ['2026-04-01', 'Web', 40, 'West', 'B', 10],
  ['2026-02-01', 'Web', 6, 'West', 'A', 2],
  ['2026-03-01', 'Store', 8, 'East', 'A', 0],
  ['2026-01-03', 'Store', 10, 'East', 'B', 2],
  ['2026-02-29', 'Store', 20, 'East', 'B', 2],
]);
const book = (pivot: Pivot): Workbook => ({
  version: 1,
  sheets: [{ name: 'Q', id: 's', cells: {}, pivots: { p: pivot } }],
});

describe('hierarchical aggregation', () => {
  it('groups ISO dates without rolling over malformed dates or applying a time zone', () => {
    expect(dateBucket('2024-02-29', 'month')).toBe('2024-02');
    expect(dateBucket('2024-12-31', 'quarter')).toBe('2024 Q4');
    expect(dateBucket('2025-01-01', 'year')).toBe('2025');
    for (const v of ['2026-02-29', '2024-02-30', '2/3/2024', '2024-05-01T01:00Z'])
      expect(dateBucket(v, 'month')).toBeUndefined();
  });
  it('calculates each record once per margin, and skips bad dates and individual undefined divisions', () => {
    const d = pivotData(p, values)!;
    expect(d.columns).toEqual(['Web', 'Store']);
    expect(d.headers).toHaveLength(12);
    expect(d.headers?.[9]).toBe('average · Revenue / Costs');
    expect(d.skipped).toBe(2);
    expect(d.totals).toEqual([46, 3.5, 34, 2, 18, 5, 16, 0, 64, 4, 50, 0]);
    expect(d.rows[0].cells.slice(-4)).toEqual([24, 4, 20, 0]);
    expect(d.rows[4].path).toEqual(['2026 Q1', 'East', 'A']);
    expect(d.rows[4].cells.slice(-4)).toEqual([8, undefined, 8, 0]);
    expect(d.plot?.chart.range).toBe('A1:E3');
    expect(d.plot?.values.B2.number).toBe(24);
    expect(d.plot?.values.C3.number).toBe(4);
    const sliced = pivotData(p, values, { slice: 'Store' })!;
    expect(sliced.totals.slice(-4)).toEqual([18, 5, 16, 0]);
    expect(pivotData(p, values, { slice: 'Other' })).toBeUndefined();
  });
  it('preserves independent metrics when a referenced value fails, and does not include errors in counts', () => {
    const d = pivotData(
      {
        ...p,
        measures: [
          { field: 6, aggregate: 'count' },
          { field: 3, op: '*', operand: 6, aggregate: 'sum' },
        ],
      },
      { ...values, F2: { value: '#REF!', error: true } },
    )!;
    expect(d.totals.slice(-3)).toEqual([64, 3, 32]);
  });
  it('rejects duplicate metrics, invalid relative columns and excessive axes', () => {
    for (const bad of [
      { levels: [4, 4] },
      { levels: [4, 5, 6] },
      { slicer: 7 },
      { measures: [...p.measures!, p.measures![0]] },
      { measures: [{ field: 3, aggregate: 'sum' }] },
      { measures: [{ field: 3, op: '/', aggregate: 'sum' }] },
    ] as Partial<Pivot>[]) {
      expect(analysisError(book({ ...p, ...bad }).sheets[0])).toBe('sheetPivotHint');
    }
  });
  it('relocates nested fields and treats competing edits to one view as a conflict', () => {
    const tab = book(p).sheets[0];
    const op = { sheet: 0, kind: 'axis', axis: 'x', at: 2, count: 2, remove: false } as const;
    const result = shiftedLayout(tab, op)?.pivots?.p;
    expect(result).toMatchObject({ range: 'A1:H6', row: 1, column: 4, value: 5, slicer: 4, levels: [6, 7] });
    expect(result?.measures?.[0]).toMatchObject({ field: 5, operand: 8 });
    expect(samePivot(p, structuredClone(p))).toBe(true);
    expect(samePivot(p, { ...p, levels: [5, 4] })).toBe(false);
    expect(mergeBooks(book(p), book({ ...p, date: 'month' }), book({ ...p, slicer: 4 }))).toBeUndefined();
  });
});
describe('row signals', () => {
  const fit = (...numbers: (string | number)[]) =>
    seriesSignals(parseArea('A1:A' + (numbers.length + 1))!, 'A', cells([['Count'], ...numbers.map((n) => [n])]));
  it('fits by row number, skipping gaps and refusing to extrapolate tiny samples', () => {
    expect(fit(1, 2, 3, '')).toBeUndefined();
    expect(fit(1, 3, '', 7, 9)).toEqual({ outliers: [], forecast: { next: [11, 13, 15], r2: 1 } });
    expect(fit(6, 6, 6, 6)?.forecast?.next).toEqual([6, 6, 6]);
  });
  it('reports unusual cells using MAD and handles flat baselines conservatively', () => {
    expect(fit(100, 110, 120, 130, 140, 150, 160, 950)?.outliers).toEqual(['A9']);
    expect(fit(4, 4, 4, 5)?.outliers).toEqual(['A5']);
    expect(fit(4, 4, 4, 5, 6)?.outliers).toEqual([]);
  });
});
describe('document references', () => {
  const id = '00000000-0000-4000-8000-000000000001',
    tab = '00000000-0000-4000-8000-000000000002',
    base = '#docs/' + id + '/sheet/' + tab + '/';
  it('evaluates repeated links once per source without returning cell maps for summaries', () => {
    const source = book(p);
    source.sheets[0].id = tab;
    const summary = parseSheetLink(base + 'insights/A1:F6')!;
    const pivot = { ...summary, kind: 'pivot' as const, key: 'p' };
    const projected = projectReport(
      source,
      { values: [values] },
      { links: [summary, pivot, summary, { ...summary, tab: 'deleted' }], labels: { sheetSum: 'SUM' } },
    );
    expect(Object.keys(projected)).toHaveLength(2);
    expect(projected[refID(summary)].values).toBeUndefined();
    expect(projected[refID(summary)].metrics?.[0].signals?.forecast?.next).toHaveLength(3);
    expect(projected[refID(pivot)].pivot?.headers?.[0]).toContain('SUM');
  });
  it('binds exact sheets, keys and bounded rectangles', () => {
    for (const suffix of ['range/A1:C4', 'insights/A1:A1', 'table/' + id, 'pivot/' + id, 'chart/' + id])
      expect('#docs/' + refID(parseSheetLink(base + suffix)!)).toBe(base + suffix);
    for (const suffix of [
      'range/A1:CZ10000',
      'range/A0:A2',
      'range/A1:A1?x',
      'pivot/A1:B2',
      'table/' + id + '/other',
      'document/' + id,
    ])
      expect(parseSheetLink(base + suffix)).toBeUndefined();
    expect(parseSheetLink('https://example.test/' + base + 'chart/' + id)).toBeUndefined();
  });
  it('exports only chosen live targets and neutralizes model-authored links and HTML', () => {
    const raw = reportMarkdown(
      [{ id, tab, kind: 'range', key: 'A1:A3' }],
      (k) => k,
      '[bad](' + base + 'chart/' + id + ')\n<img src=x> https://example.test',
      21,
    );
    expect(raw).toContain('21');
    expect(raw.match(/\]\(#docs\//g)).toHaveLength(1);
    expect(raw).toContain('\\<img src\\=x\\>');
    expect(raw).toContain('`https://example.test`');
    expect(raw).toContain(base + 'range/A1:A3');
  });
});
