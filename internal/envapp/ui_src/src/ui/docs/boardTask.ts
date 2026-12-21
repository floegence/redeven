import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type { Board } from './board';
import type { Workbook } from './workbook';
import type { BoardRequest, BoardError, Result, Selection } from './boardEngine';
// One immutable source per worker. Layout-only edits do not restart aggregation.
export function boardTask(
  books: () => Record<string, Workbook> | undefined,
  design: () => Board,
  selection: () => Selection,
) {
  const [result, show] = createSignal<Result>(),
    [failure, fail] = createSignal<BoardError>(),
    [attempt, retry] = createSignal(0),
    [pending, wait] = createSignal(true);
  const source = createMemo(() => design().source);
  const model = createMemo(() => design(), undefined, {
    equals: (a, b) =>
      !!a &&
      a.source === b.source &&
      a.metrics === b.metrics &&
      a.date === b.date &&
      a.slicers === b.slicers &&
      a.cards.length === b.cards.length &&
      a.cards.every((v, i) => v.by === b.cards[i].by && v.metric === b.cards[i].metric),
  });
  createEffect(() => {
    const input = books();
    source();
    attempt();
    show();
    fail();
    wait(true);
    if (!input) return;
    let last: Board | undefined;
    let worker: Worker,
      token = 0,
      closed = false,
      first = true;
    const stop = () => {
      closed = true;
      worker?.terminate();
    };
    const reject = (code: BoardError = 'sheetError') => {
      if (!closed) {
        stop();
        fail(code);
        show();
        wait(false);
      }
    };
    try {
      worker = new Worker(new URL('./board.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      reject();
      return;
    }
    onCleanup(stop);
    worker.onerror = () => reject();
    createEffect(() => {
      if (closed) return;
      const sequence = ++token;
      const message: BoardRequest = { sequence, board: model(), selection: selection() };
      if (last && last !== message.board) show();
      last = message.board;
      wait(true);
      const timer = window.setTimeout(() => reject(), 15000);
      worker.onmessage = ({ data }) => {
        if (closed || sequence !== data.sequence) return;
        clearTimeout(timer);
        if (data.error) return reject(data.error);
        show(data.result);
        wait(false);
      };
      const delay = window.setTimeout(
        () => {
          try {
            if (first) message.books = input;
            worker.postMessage(message);
            first = false;
          } catch {
            reject();
          }
        },
        first ? 0 : 35,
      );
      onCleanup(() => {
        clearTimeout(timer);
        clearTimeout(delay);
      });
    });
  });
  return { result, failure, pending, retry: () => retry((x) => x + 1) };
}
