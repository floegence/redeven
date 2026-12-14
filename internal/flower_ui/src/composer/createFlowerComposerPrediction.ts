import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type { FlowerSurfaceAdapter } from '../contracts/flowerSurfaceContracts';

type Source = Readonly<{
  adapter: FlowerSurfaceAdapter;
  epoch: number;
  thread: string;
  turn: string;
  run: string;
  model: string;
  settings: number;
  complete: boolean;
  draft: number;
}>;

function sameExecution(a: Source, b: Source) {
  return a.adapter === b.adapter && a.epoch === b.epoch && a.thread === b.thread
    && a.turn === b.turn && a.run === b.run && a.model === b.model && a.settings === b.settings;
}

/** Observe a live transition. Reading a completed thread never starts a request. */
export function createFlowerComposerPrediction(read: () => Source | undefined) {
  const source = createMemo(read, undefined, {
    equals: (a, b) => a === b || !!a && !!b && sameExecution(a, b) && a.complete === b.complete && a.draft === b.draft,
  });
  const [preview, setPreview] = createSignal('');
  let running: Source | undefined;
  let attempted: Source | undefined;
  let request: AbortController | undefined;
  const dismiss = () => {
    request?.abort();
    request = undefined;
    setPreview('');
  };
  createEffect(() => {
    const next = source();
    const previous = running;
    running = next?.complete ? undefined : next;
    if (!next?.complete || !previous || !sameExecution(previous, next) || !next.adapter.predictComposer) return;
    if (attempted && sameExecution(attempted, next)) return;
    attempted = next;
    const predict = next.adapter.predictComposer;
    const controller = new AbortController();
    request = controller;
    const timer = setTimeout(async () => {
      if (controller.signal.aborted) return;
      const deadline = setTimeout(() => controller.abort(), 9000);
      try {
        const result = await predict(next.thread, {
          expected_turn_id: next.turn, expected_run_id: next.run, expected_settings_revision: next.settings,
        }, controller.signal);
        if (controller.signal.aborted || source() !== next || result.source_turn_id !== next.turn || result.source_run_id !== next.run) return;
        if (typeof result.suggestion === 'string' && result.suggestion.trim()) setPreview(result.suggestion);
      } catch {
        // A prediction is optional. Leave the ordinary composer available.
      } finally {
        clearTimeout(deadline);
      }
    }, 300);
    onCleanup(() => {
      clearTimeout(timer);
      dismiss();
    });
  });
  return { preview, dismiss };
}
