import { SheetInUse } from './sheetOperations';
import init from '@ironcalc/wasm';
import { evaluate, type SheetOperation } from './sheetEngine';
import type { Workbook } from './workbook';

const ready = init();
self.onmessage = async ({ data }: { data: { sequence: number; book: Workbook; op?: SheetOperation } }) => {
  const { sequence, book, op } = data;
  try {
    await ready;
    self.postMessage({ sequence, result: evaluate(book, op) });
  } catch (e) {
    self.postMessage({ sequence, blocked: e instanceof SheetInUse });
  }
};
