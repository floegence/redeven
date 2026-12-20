import { createEffect, createSignal, onCleanup } from 'solid-js';
import type { Calculated, Calculation } from './sheetEngine';
import { validSize, type Workbook } from './workbook';

export type Pair = [string, string];
// Work on an immutable copy with exactly the checked inputs. Recalculating
// the whole dependency graph also covers formulas that reference each other.
export function previewBook(base: Workbook, tab: number, edits: Pair[], picked: number[]): Workbook {
  const sheets = base.sheets.slice();
  const cells = { ...sheets[tab].cells };
  for (const i of picked) {
    const [a, value] = edits[i];
    if (value) cells[a] = value;
    else delete cells[a];
  }
  sheets[tab] = { ...sheets[tab], cells };
  return { version: 1, sheets };
}
export function calculationWorker() {
  return new Worker(new URL('./sheet.worker.ts', import.meta.url), { type: 'module' });
}
export function createPreview(
  active: () => boolean,
  base: Workbook,
  tab: () => number,
  edits: () => Pair[],
  picked: () => number[],
) {
  const [result, show] = createSignal<Record<string, Calculated>>();
  const [error, fail] = createSignal<'sheetError' | 'sheetLimit'>();
  createEffect(() => {
    show(undefined);
    fail(undefined);
    if (!active() || !picked().length) return;
    const selected = picked(),
      changes = edits(),
      index = tab();
    if (!selected.every((i) => changes[i])) return;
    let worker: Worker | undefined,
      timeout: number,
      done = false;
    const stop = () => {
      done = true;
      worker?.terminate();
      clearTimeout(timeout);
    };
    const reject = () => {
      if (!done) {
        stop();
        fail('sheetError');
      }
    };
    const delay = window.setTimeout(() => {
      const book = previewBook(base, index, changes, selected);
      if (!validSize(book)) {
        fail('sheetLimit');
        return;
      }
      try {
        worker = calculationWorker();
        worker.onerror = reject;
        worker.onmessage = ({ data }: { data: { result?: Calculation } }) => {
          if (done) return;
          if (!data.result) {
            reject();
            return;
          }
          stop();
          show(data.result.values[index]);
        };
        timeout = window.setTimeout(reject, 8000);
        worker.postMessage({ sequence: 1, book });
      } catch {
        reject();
      }
    }, 100);
    onCleanup(() => {
      clearTimeout(delay);
      stop();
    });
  });
  return { result, error };
}
