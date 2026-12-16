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
  // WebKit and Chromium can group an insertion with the user's preceding typing.
  // Keep only the last accepted edit until another edit or a change of execution.
  let insertion: { source: Source; after: string; undone: boolean } | undefined;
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
    }, 35_000);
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
    if (insertion && (!next?.complete || !sameExecution(insertion.source, next)
      || next.text !== (insertion.undone ? insertion.source.text : insertion.after))) insertion = undefined;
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
  const insert = (editor: HTMLTextAreaElement, text: string) => {
    const current = source();
    if (!current || !matches(editor)) return;
    insertion = undefined;
    const { caret, text: before } = current;
    // Prefer a native edit so the browser owns undo/redo and selection.
    try { editor.ownerDocument.execCommand('insertText', false, text); } catch { /* Check the resulting value below. */ }
    if (editor.value === before) editor.setRangeText(text, caret, caret, 'end');
    if (before) insertion = { source: current, after: editor.value, undone: false };
  };
  const onInput = (event: InputEvent & { currentTarget: HTMLTextAreaElement }) => {
    const edit = insertion;
    if (!edit) return;
    if (event.inputType !== (edit.undone ? 'historyRedo' : 'historyUndo')) {
      insertion = undefined;
      return;
    }
    edit.undone = !edit.undone;
    const editor = event.currentTarget;
    const expected = edit.undone ? edit.source.text : edit.after;
    if (editor.value === expected) return;
    // A grouped undo also removed draft characters. Correct the native result
    // before it reaches the shared draft or any parsing of composer commands.
    editor.value = expected;
    const caret = edit.source.caret + (edit.undone ? 0 : edit.after.length - edit.source.text.length);
    editor.setSelectionRange(caret, caret);
  };
  const trigger = (editor: HTMLTextAreaElement) => {
    const next = source();
    if (!next || !matches(editor)) return;
    if (!request) void generate(next, true);
    else if (pending()) dismiss();
    // Adopt a matching automatic call instead of paying for it twice.
    else setPending(true);
  };
  return { preview, pending, notice, dismiss, matches, insert, onInput, trigger, available: () => !!source()?.complete };
}
