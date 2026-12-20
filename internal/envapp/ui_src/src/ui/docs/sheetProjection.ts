import type { Calculation } from './sheetEngine';
import type { Workbook } from './workbook';
import { parseArea } from './gridRules';
import { refID, type SheetLink } from './sheetLinks';
import { pivotData, profile, type PivotData, type Values, type pivotLabels } from './sheetAnalysis';
import { seriesSignals } from './sheetSignals';

export type ReportRequest = { links: SheetLink[]; labels: ReturnType<typeof pivotLabels> };
function insights(area: string, values: Values) {
  const r = parseArea(area)!;
  return profile(r, values, undefined, true)
    .filter((f) => f.numeric)
    .map(({ col, name, sum, numeric }) => ({ name, sum, numeric, signals: seriesSignals(r, col, values) }));
}
export type Projection = { pivot?: PivotData; metrics?: ReturnType<typeof insights>; values?: Values };
// Compute every referenced view from the same IronCalc evaluation. Repeated links
// share one result. Summary-only tabs do not transfer the underlying cell map.
export function projectReport(book: Workbook, calc: Calculation, request: ReportRequest) {
  const result: Record<string, Projection> = {};
  for (const link of request.links) {
    const key = refID(link);
    if (result[key]) continue;
    const index = book.sheets.findIndex((s) => s.id === link.tab);
    const tab = book.sheets[index];
    if (!tab) continue;
    const values = calc.values[index];
    if (link.kind === 'insights') result[key] = { metrics: insights(link.key, values) };
    else if (link.kind === 'pivot') {
      const p = tab.pivots?.[link.key];
      result[key] = { pivot: p && pivotData(p, values, { raw: tab.cells, t: (k) => request.labels[k]! }) };
    } else result[key] = { values };
  }
  return result;
}
