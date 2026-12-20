import { createSignal, createEffect, onCleanup } from 'solid-js';
import type { Label } from './workspace';
import { areaSize, parseArea } from './gridRules';
import { pivotLabels, pivotData, type Pivot, type Values, type PivotData } from './sheetAnalysis';
import type { PivotRequest } from './pivot.worker';
// Transfer the source only when its immutable calculation changes. Switching
// slices or measures reuses the worker and posts just a small specification.
export function pivotTask(
  input: () => { p: Pivot; values: Values; raw: Record<string, string>; slice?: string } | undefined,
  t: (k: Label) => string,
) {
  const [data, setData] = createSignal<PivotData>(),
    [pending, busy] = createSignal(false),
    [error, fail] = createSignal(false);
  let worker: Worker | undefined,
    previous: Values | undefined,
    token = 0;
  function release() {
    worker?.terminate();
    worker = undefined;
    previous = undefined;
  }
  onCleanup(release);
  createEffect(() => {
    const args = input();
    const ticket = ++token;
    fail(false);
    busy(false);
    setData();
    if (!args) {
      release();
      return;
    }
    const { p, values, raw, slice } = args;
    if (areaSize(parseArea(p.range)!) <= 4096) {
      release();
      setData(pivotData(p, values, { t, raw, slice }));
      return;
    }
    busy(true);
    const labels = pivotLabels(t);
    let watchdog: number;
    function reject() {
      if (ticket !== token) return;
      release();
      busy(false);
      fail(true);
      clearTimeout(watchdog);
    }
    const delay = window.setTimeout(() => {
      try {
        worker ??= new Worker(new URL('./pivot.worker.ts', import.meta.url), { type: 'module' });
        worker.onerror = reject;
        worker.onmessage = ({ data: reply }) => {
          if (ticket !== token || reply.token !== ticket) return;
          clearTimeout(watchdog);
          setData(reply.result);
          busy(false);
        };
        watchdog = window.setTimeout(reject, 8000);
        const message: PivotRequest = {
          p,
          slice,
          labels,
          token: ticket,
          source: previous === values ? undefined : { values, raw },
        };
        worker.postMessage(message);
        previous = values;
      } catch {
        reject();
      }
    }, 55);
    onCleanup(() => {
      token++;
      clearTimeout(delay);
      clearTimeout(watchdog);
    });
  });
  return { data, pending, error };
}
