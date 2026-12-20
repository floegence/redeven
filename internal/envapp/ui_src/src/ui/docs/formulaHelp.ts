import { getTokens, Model } from '@ironcalc/wasm';
import { bounds, type Rectangle } from './gridGeometry';
// Function names are formula syntax. Restrict the menu to supported common
// functions. IronCalc remains authoritative for tokens and argument position.
const names =
  'SUM SUMIF SUMIFS SUMPRODUCT SUBTOTAL AVERAGE AVERAGEIF AVERAGEIFS COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS MAX MIN MEDIAN ROUND ROUNDUP ROUNDDOWN ABS INT MOD SQRT POWER IF IFERROR IFS AND OR NOT ISBLANK ISNUMBER ISTEXT INDEX MATCH VLOOKUP HLOOKUP XLOOKUP CHOOSE LEFT RIGHT MID LEN CONCAT CONCATENATE LOWER UPPER TRIM SUBSTITUTE TEXT VALUE DATE YEAR MONTH DAY TODAY NOW WEEKDAY EOMONTH ROW COLUMN RAND'.split(
    ' ',
  );
export type FormulaRequest = { formula: string; cursor: number; sheet: string };
export type FormulaResult = {
  prefix: string;
  choices: string[];
  argument?: [string, number];
  ranges: { rect: Rectangle; name: string }[];
};
export function inspectFormula({ formula, cursor, sheet }: FormulaRequest): FormulaResult {
  const model = new Model('Completion', 'en', 'UTC', 'en');
  const info: FormulaResult = { prefix: '', choices: [], ranges: [] };
  try {
    const context = model.getFormulaCompletion(0, 1, 1, formula, Array.from(formula.slice(0, cursor)).length);
    for (const token of context.expecting) {
      if (typeof token === 'string') continue;
      if ('FunctionName' in token && token.FunctionName) {
        const prefix = token.FunctionName.toUpperCase();
        if (formula.slice(cursor - prefix.length, cursor).toUpperCase() === prefix) {
          info.prefix = prefix;
          info.choices = names.filter((name) => name.startsWith(prefix)).slice(0, 7);
        }
      }
      if ('Argument' in token) info.argument = token.Argument;
    }
    const chars = Array.from(formula);
    for (const { token, start, end } of getTokens(formula)) {
      if (typeof token === 'string' || !('Range' in token || 'Reference' in token)) continue;
      const ref = 'Range' in token ? token.Range : token.Reference;
      if (ref.sheet && ref.sheet.toLowerCase() !== sheet.toLowerCase()) continue;
      const l = 'Range' in token ? token.Range.left : token.Reference,
        r = 'Range' in token ? token.Range.right : l;
      info.ranges.push({
        name: chars.slice(start, end).join(''),
        rect: bounds({ x: l.column, y: l.row }, { x: r.column, y: r.row }),
      });
      if (info.ranges.length === 32) break;
    }
    return info;
  } finally {
    model.free();
  }
}
