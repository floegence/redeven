import { inspectFormula, type FormulaRequest } from './formulaHelp';
import { SheetInUse } from './sheetOperations';
import init from '@ironcalc/wasm';
import { evaluate, type SheetOperation } from './sheetEngine';
import type { Workbook } from './workbook';

const ready = init();
self.onmessage = async ({
  data,
}: {
  data: { sequence: number; helper?: FormulaRequest; book: Workbook; op?: SheetOperation };
}) => {
  const { sequence, book, op } = data;
  try {
    await ready;
    if (data.helper) {
      self.postMessage({ sequence, help: inspectFormula(data.helper) });
      return;
    }
    self.postMessage({ sequence, result: evaluate(book, op) });
  } catch (e) {
    self.postMessage({ sequence, blocked: e instanceof SheetInUse });
  }
};
