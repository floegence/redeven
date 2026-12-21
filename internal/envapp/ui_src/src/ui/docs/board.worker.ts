import init from '@ironcalc/wasm';
import { evaluate } from './sheetEngine';
import { createDataset, summarize, type BoardRequest } from './boardEngine';
const ready = init();
let dataset: ReturnType<typeof createDataset> | undefined;
self.onmessage = async ({ data }: { data: BoardRequest }) => {
  const { sequence, board, selection, book } = data;
  try {
    await ready;
    if (book) {
      dataset = undefined;
      dataset = createDataset(board.source, book, evaluate(book));
    }
    if (!dataset) throw new Error('sheetError');
    self.postMessage({ sequence, result: summarize(dataset, board, selection) });
  } catch (e) {
    const message = (e as Error).message;
    self.postMessage({
      sequence,
      error: ['sheetSourceChanged', 'sheetDuplicateKeys'].includes(message) ? message : 'sheetError',
    });
  }
};
