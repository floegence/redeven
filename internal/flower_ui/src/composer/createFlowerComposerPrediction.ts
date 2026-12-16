import { secureRandomUUID } from '@floegence/floe-webapp-core';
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
  automatic: boolean;
  revision: number;
  text: string;
  caret: number;
}>;

function sameExecution(a: Source, b: Source) {
  return a.adapter === b.adapter && a.epoch === b.epoch && a.thread === b.thread
    && a.turn === b.turn && a.run === b.run && a.model === b.model && a.settings === b.settings;
}

/** Only a live transition may start an automatic request. Both triggers share one editor lifetime. */
export function createFlowerComposerPrediction(read: () => Source | undefined) {
  const source = createMemo(read, undefined, {
    equals: (a, b) => a === b || !!a && !!b && sameExecution(a, b) && a.complete === b.complete
      && a.automatic === b.automatic && a.revision === b.revision && a.text === b.text && a.caret === b.caret,
  });
  const [preview, setPreview] = createSignal('');
  const [pending, setPending] = createSignal(false);
  const [notice, setNotice] = createSignal<'empty' | 'failed'>();
  let running: Source | undefined;
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const dismiss = () => {
    clearTimeout(timer);
    request?.abort();
    request = undefined;
    setPreview('');
    setPending(false);
    setNotice(undefined);
  };
  const finish = (text?: string | null) => {
    const visible = pending();
    clearTimeout(timer);
    request = undefined;
    setPending(false);
    if (text?.trim()) setPreview(text);
    else if (visible) {
      setNotice(text === null ? 'empty' : 'failed');
      timer = setTimeout(() => setNotice(undefined), 3500);
    }
  };
  const generate = async (next: Source, manual: boolean) => {
    const predict = next.adapter.predictComposer;
    if (!predict || source() !== next) return;
    dismiss();
    const controller = new AbortController();
    request = controller;
    setPending(manual);
    timer = setTimeout(() => {
      controller.abort();
      finish();
    }, 9000);
    try {
      const expected = { expected_turn_id: next.turn, expected_run_id: next.run, expected_settings_revision: next.settings };
      const id = manual ? secureRandomUUID() : undefined;
      const result = await predict(next.thread, id ? {
        ...expected, trigger: 'manual', request_id: id,
        ...(next.text ? { draft: { before_cursor: next.text.slice(0, next.caret), after_cursor: next.text.slice(next.caret) } } : {}),
      } : expected, controller.signal);
      if (controller.signal.aborted || source() !== next) return;
      if (result.source_turn_id !== next.turn || result.source_run_id !== next.run || result.request_id !== id) {
        finish();
        return;
      }
      finish(result.suggestion);
    } catch {
      if (!controller.signal.aborted) finish();
    }
  };
  createEffect(() => {
    const next = source();
    const previous = running;
    running = next?.complete ? undefined : next;
    onCleanup(dismiss);
    if (next?.complete && next.automatic && !next.text && previous?.automatic && sameExecution(previous, next)) {
      timer = setTimeout(() => void generate(next, false), 300);
    }
  });
  const matches = (editor: HTMLTextAreaElement) => {
    const next = source();
    return !!next?.complete && next.text === editor.value && next.caret === editor.selectionStart && next.caret === editor.selectionEnd;
  };
  const trigger = (editor: HTMLTextAreaElement) => {
    const next = source();
    if (!next || !matches(editor)) return;
    if (!request) void generate(next, true);
    else if (pending()) dismiss();
    // Adopt a matching automatic call instead of paying for it twice.
    else setPending(true);
  };
  return { preview, pending, notice, dismiss, matches, trigger, available: () => !!source()?.complete };
}
