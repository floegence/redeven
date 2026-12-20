import { gridOperation, type GridOperation } from './sheetOperations';
import { Model } from '@ironcalc/wasm';
import { address, position, type Workbook } from './workbook';

export type SheetOperation =
  | GridOperation
  | { sheet: number; rename: string }
  | { sheet: number; top: number; left: number; right: number; bottom: number };
export type Calculated = { value: string; number?: number; error?: boolean };
export type Calculation = { values: Record<string, Calculated>[]; updated?: Workbook };

// Inputs remain canonical. IronCalc owns parsing, references and copy semantics.
// Never load macros, follow links or execute cell text as application code.
export function evaluate(book: Workbook, op?: SheetOperation): Calculation {
  const model = new Model('Workbook', 'en', 'UTC', 'en');
  try {
    const sheets = book.sheets;
    for (let i = 1; i < sheets.length; i++) model.newSheet();
    // Temporary names permit arbitrary permutations of the default SheetN names.
    const occupied = new Set(sheets.map((s) => s.name.toLowerCase()));
    let temp = '__redeven';
    while (sheets.some((_, i) => occupied.has(temp + i))) temp += '_';
    sheets.forEach((_, i) => model.renameSheet(i, temp + i));
    sheets.forEach((s, i) => model.renameSheet(i, s.name));
    model.pauseEvaluation();
    for (const [i, s] of sheets.entries())
      for (const [a, value] of Object.entries(s.cells)) {
        const p = position(a)!;
        model.setUserInput(i, p.y, p.x, /^(0\d|\d{16})/.test(value) ? "'" + value : value);
      }
    model.resumeEvaluation();
    model.evaluate();
    if (op) {
      const updated = structuredClone(book);
      if ('kind' in op) {
        model.pauseEvaluation();
        gridOperation(model, updated, op);
      } else if ('rename' in op) {
        model.renameSheet(op.sheet, op.rename);
        updated.sheets[op.sheet].name = op.rename;
        for (const [i, s] of updated.sheets.entries())
          for (const [key, value] of Object.entries(s.cells)) {
            if (value.startsWith('=') && value.includes('!')) {
              const p = position(key)!;
              s.cells[key] = model.getCellContent(i, p.y, p.x);
            }
          }
      } else {
        const { sheet, top, left, bottom, right } = op;
        model.autoFillRows({ sheet, row: top, column: left, width: right - left + 1, height: 1 }, bottom);
        const s = updated.sheets[sheet];
        for (let y = top + 1; y <= bottom; y++)
          for (let x = left; x <= right; x++) {
            const key = address({ x, y }),
              source = address({ x, y: top });
            const v = s.cells[source]?.startsWith('=') ? model.getCellContent(sheet, y, x) : s.cells[source];
            if (v) s.cells[key] = v;
            else delete s.cells[key];
            if (s.formats) {
              if (s.formats[source]) s.formats[key] = s.formats[source];
              else delete s.formats[key];
            }
          }
      }
      return { updated, values: [] };
    }
    return {
      values: sheets.map((s, i) => {
        const cells: Record<string, Calculated> = {};
        for (const a of Object.keys(s.cells)) {
          const { x, y } = position(a)!;
          const value = model.getFormattedCellValue(i, y, x),
            type = model.getCellType(i, y, x);
          const n =
            type === 1 ? Number(value.replaceAll(',', '').replace(/%$/, '')) / (value.endsWith('%') ? 100 : 1) : NaN;
          cells[a] = { value, ...(Number.isFinite(n) ? { number: n } : {}), ...(type === 16 ? { error: true } : {}) };
        }
        return cells;
      }),
    };
  } finally {
    model.free();
  }
}
