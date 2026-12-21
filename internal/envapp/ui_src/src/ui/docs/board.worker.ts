import init from '@ironcalc/wasm';
import { evaluate } from './sheetEngine';
import { createDataset, summarize, type BoardRequest } from './boardEngine';
const ready = init();
let dataset: ReturnType<typeof createDataset> | undefined;
self.onmessage = async ({ data }: { data: BoardRequest }) => {
  const { sequence, board, selection, books } = data;
  try {
    await ready;
    if (books) {
      dataset = undefined;
      const inputs = Object.fromEntries(Object.entries(books).map(([id, book]) => [id, evaluate(book)]));
      dataset = createDataset(board.source, books[board.source.book], inputs[board.source.book], books, inputs);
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
