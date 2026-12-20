import type { Model } from '@ironcalc/wasm';
// The calculation model always uses the en locale. Presentation patterns
// are applied after extracting the value used for comparison and aggregation.
export function calculatedCell(model: Model, sheet: number, row: number, column: number) {
  const value = model.getFormattedCellValue(sheet, row, column),
    type = model.getCellType(sheet, row, column);
  const n = type === 1 ? Number(value.replaceAll(',', '').replace(/%$/, '')) / (value.endsWith('%') ? 100 : 1) : NaN;
  return { value, ...(Number.isFinite(n) ? { number: n } : {}), ...(type === 16 ? { error: true } : {}) };
}
