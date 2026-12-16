import '../index.css';
import './flower-feature.css';
import { createSignal } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import type { FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, deferred, renderSurfaceWithAdapterProps, settingsSnapshot, thread } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const reply = { source_turn_id: 'turn', source_run_id: 'run', suggestion: 'Translate this into Spanish.' };
const preview = '.flower-composer-prediction';
const settle = () => new Promise(resolve => setTimeout(resolve, 450));

async function conversation(options: { enabled?: boolean; history?: boolean; cancelled?: boolean; compact?: boolean; predict?: FlowerSurfaceAdapter['predictComposer'] } = {}) {
  const seed = thread({ thread_id: 'prediction', updated_at_ms: Date.parse('2026-10-01T00:00:00Z'), messages: [] });
  const question = publishedItem({ id: 'question', kind: 'user', ordinal: 1, canonical_ordinal: 1, turn_id: 'turn', run_id: 'run', text: 'Draft a notice.' });
  const answer = publishedItem({ id: 'answer', kind: 'assistant', ordinal: 2, canonical_ordinal: 2, turn_id: 'turn', run_id: 'run', text: 'We reopen on Monday.' }, true);
  let finished = options.history === true;
  let subscription: number | undefined;
  const history = () => publishedTranscript(seed, finished ? [question, answer] : [question], 0, {
    leaf: finished ? 'done' : 'working', current: { view_version: finished ? 2 : 1, turn_id: 'turn', run_id: 'run', items: [],
      ...(options.compact ? { turn_kind: 'context_compaction' as const } : {}),
      ...(finished ? { activity: 'idle', last_outcome: options.cancelled ? 'cancelled' : 'completed' } : { activity: 'active', run_progress: { phase: 'streaming' } }) },
  });
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(await snapshot());
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const predict = vi.fn<NonNullable<FlowerSurfaceAdapter['predictComposer']>>(options.predict ?? (async () => reply));
  const base = adapter();
  const [focus, setFocus] = createSignal({ request_id: 'open', thread_id: seed.thread_id });
  const host = renderSurfaceWithAdapterProps({ ...base, listThreads: async () => [seed], connectLiveStream: live.connect,
    loadSettings: async () => ({ ...settingsSnapshot(), conversation_preferences: { composer_predictions: options.enabled ?? true, revision: 1, reasoning_by_model: {} } }),
    predictComposer: predict,
    loadHistory: (id, request, signal) => {
      if (request.observer_id) subscription = request.reading_revision;
      return id === seed.thread_id ? history().loadHistory(id, request, signal) : base.loadThread(id, signal);
    },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) },
  }, { get focusThreadRequest() { return focus(); } });
  host.style.height = '680px';
  await expect.poll(() => host.querySelector('[data-flower-reading-item="question"]')).toBeTruthy();
  await expect.poll(() => subscription).toBeGreaterThan(0);
  await expect.poll(() => host.querySelector('[data-flower-tail-preparing]')).toBeNull();
  const editor = host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  const finish = async () => {
    finished = true;
    const current = await snapshot();
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: subscription, current, window: current.window });
    await expect.poll(() => host.querySelector('[data-flower-reading-item="answer"]')).toBeTruthy();
  };
  return { host, editor, finish, predict, launch: base.launchTurn, switchThread: () => setFocus({ request_id: 'switch', thread_id: 'other' }) };
}

it.each([1280, 390])('previews without sending or resizing and inserts an editable draft at %i px', async width => {
  await page.viewport(width, 900);
  const { host, editor, finish, predict, launch } = await conversation();
  await userEvent.click(editor);
  await finish();
  const height = editor.getBoundingClientRect().height;
  await expect.poll(() => host.querySelector(preview)).toBeTruthy();
  const button = host.querySelector<HTMLButtonElement>(preview)!;
  expect(predict).toHaveBeenCalledExactlyOnceWith('prediction', { expected_turn_id: 'turn', expected_run_id: 'run', expected_settings_revision: 1 }, expect.any(AbortSignal));
  expect(editor.value).toBe('');
  expect(editor.placeholder).toBe('');
  expect(editor.getAttribute('aria-describedby')).toBe(button.id);
  expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(editor.getBoundingClientRect().right + 1);
  expect(editor.getBoundingClientRect().height).toBe(height);
  for (const init of [{ shiftKey: true }, { metaKey: true }, { isComposing: true }, { keyCode: 229 }]) {
    expect(editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, ...init }))).toBe(true);
    expect(editor.value).toBe('');
  }
  if (width === 390) await userEvent.click(button);
  else await userEvent.keyboard('{Tab}');
  await expect.poll(() => editor.value).toBe(reply.suggestion);
  await expect.poll(() => editor.selectionStart).toBe(reply.suggestion.length);
  expect(document.activeElement).toBe(editor);
  expect(launch).not.toHaveBeenCalled();
  await userEvent.keyboard(' Please.');
  expect(editor.value).toBe(reply.suggestion + ' Please.');
  expect(host.querySelector(preview)).toBeNull();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => vi.mocked(launch).mock.calls.length).toBe(1);
  expect(vi.mocked(launch).mock.calls[0]?.[0]).toMatchObject({ thread_id: 'prediction', prompt: reply.suggestion + ' Please.' });
});

it('dismisses a suggestion for this turn with Escape and restores the placeholder', async () => {
  const { host, editor, finish, predict } = await conversation();
  await userEvent.click(editor);
  await finish();
  await expect.poll(() => host.querySelector(preview)).toBeTruthy();
  await userEvent.keyboard('{Escape}');
  expect(editor.value).toBe('');
  expect(editor.placeholder).toBeTruthy();
  await settle();
  expect(host.querySelector(preview)).toBeNull();
  expect(predict).toHaveBeenCalledOnce();
});

it.each(['typing', 'switch', 'composition'])('discards a late result after %s', async mode => {
  const pending = deferred<typeof reply>();
  const { host, editor, finish, predict, switchThread } = await conversation({ predict: () => pending.promise });
  await finish();
  await expect.poll(() => predict.mock.calls.length).toBe(1);
  if (mode === 'switch') switchThread();
  else if (mode === 'composition') editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  else { await userEvent.fill(editor, 'My draft'); await userEvent.clear(editor); }
  await expect.poll(() => predict.mock.calls[0]?.[2].aborted).toBe(true);
  pending.resolve(reply);
  await settle();
  expect(predict).toHaveBeenCalledOnce();
  expect(host.querySelector(preview)).toBeNull();
});

it.each(['disabled', 'history', 'draft', 'cancelled', 'compaction'])('avoids a request for %s', async mode => {
  const { editor, finish, predict } = await conversation({ enabled: mode !== 'disabled', history: mode === 'history', cancelled: mode === 'cancelled', compact: mode === 'compaction' });
  if (mode === 'draft') await userEvent.fill(editor, 'My own next step');
  if (mode !== 'history') await finish();
  await settle();
  expect(predict).not.toHaveBeenCalled();
  if (mode === 'draft') expect(editor.value).toBe('My own next step');
});

it.each(['empty', 'stale', 'failure'])('keeps the normal editor usable after an %s result', async mode => {
  const { host, editor, finish, predict } = await conversation({ predict: async () => {
    if (mode === 'failure') throw new Error('Unavailable');
    return mode === 'empty' ? { ...reply, suggestion: null } : { ...reply, source_run_id: 'old' };
  } });
  await finish();
  await expect.poll(() => predict.mock.calls.length).toBe(1);
  await settle();
  expect(predict).toHaveBeenCalledOnce();
  expect(host.querySelector(preview)).toBeNull();
  expect(editor.placeholder).toBeTruthy();
  expect(editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))).toBe(true);
  await userEvent.fill(editor, 'Keep writing');
  expect(editor.value).toBe('Keep writing');
});

it('resumes predicting after closing the retained settings dialog', async () => {
  await page.viewport(1280, 900);
  const { host, finish } = await conversation();
  await page.elementLocator(host.querySelector<HTMLElement>('.flower-chat-header')!).getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Flower settings', exact: true }).click();
  await expect.element(page.getByRole('dialog', { name: 'Flower Settings', exact: true })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => document.querySelector('.flower-settings-dialog')).toBeNull();
  await finish();
  await expect.poll(() => host.querySelector(preview)).toBeTruthy();
});

const generateButton = '.flower-composer-generate';
const manualReply: NonNullable<FlowerSurfaceAdapter['predictComposer']> = async (_, input) => ({
  ...reply, request_id: input.request_id, suggestion: input.draft ? ' into Spanish' : reply.suggestion,
});

it('manually completes a saved draft in history with automatic suggestions disabled', async () => {
  const { editor, host, predict, launch } = await conversation({ history: true, enabled: false, predict: manualReply });
  await userEvent.fill(editor, 'Translate');
  await expect.poll(() => host.querySelector(generateButton)).toBeTruthy();
  await userEvent.click(host.querySelector<HTMLButtonElement>(generateButton)!);
  await expect.poll(() => host.querySelector(preview)).toBeTruthy();
  expect(predict.mock.calls[0]?.[1]).toMatchObject({ trigger: 'manual', request_id: expect.any(String), draft: { before_cursor: 'Translate', after_cursor: '' } });
  expect(editor.value).toBe('Translate');
  await userEvent.keyboard('{Tab}');
  await expect.poll(() => editor.value).toBe('Translate into Spanish');
  expect(editor.selectionStart).toBe(editor.value.length);
  expect(launch).not.toHaveBeenCalled();
});

const shortcut = (editor: HTMLTextAreaElement, init: KeyboardEventInit = {}) =>
  editor.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '/', ctrlKey: true, ...init }));
const setCaret = (editor: HTMLTextAreaElement, start: number, end = start) => {
  editor.setSelectionRange(start, end);
  editor.dispatchEvent(new Event('select', { bubbles: true }));
};

it.each([1280, 390])('shows a ghost completion without changing the draft and supports undo at %i px', async width => {
  await page.viewport(width, 850);
  const { editor, host, predict, launch } = await conversation({ history: true, predict: manualReply });
  await userEvent.fill(editor, 'Translate');
  expect(shortcut(editor, { ctrlKey: false, metaKey: true })).toBe(false);
  await expect.poll(() => host.querySelector(preview)).toBeTruthy();
  const button = host.querySelector<HTMLButtonElement>(preview)!;
  expect(button.getBoundingClientRect().left).toBeGreaterThan(editor.getBoundingClientRect().left + 35);
  expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(editor.getBoundingClientRect().right + 1);
  expect(editor.value).toBe('Translate');
  expect(predict.mock.calls).toHaveLength(1);
  await userEvent.click(button);
  await expect.poll(() => editor.value).toBe('Translate into Spanish');
  expect(document.execCommand('undo')).toBe(true);
  await expect.poll(() => editor.value).toBe('Translate');
  expect(document.execCommand('redo')).toBe(true);
  await expect.poll(() => editor.value).toBe('Translate into Spanish');
  expect(launch).not.toHaveBeenCalled();
});

it('keeps continuous typing separate from an accepted suggestion through undo and redo', async () => {
  const { editor, host, launch } = await conversation({ history: true, predict: manualReply });
  await userEvent.click(editor);
  await userEvent.keyboard('Translate');
  shortcut(editor);
  await expect.poll(() => host.querySelector(preview)).toBeTruthy();
  await userEvent.keyboard('{Tab}');
  expect(editor.value).toBe('Translate into Spanish');
  expect(document.execCommand('undo')).toBe(true);
  expect(editor.value).toBe('Translate');
  expect(document.execCommand('redo')).toBe(true);
  expect(editor.value).toBe('Translate into Spanish');
  expect(document.execCommand('undo')).toBe(true);
  await userEvent.keyboard('!');
  expect(editor.value).toBe('Translate!');
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => vi.mocked(launch).mock.calls[0]?.[0].prompt).toBe('Translate!');
});

it('inserts at a multiline caret without rewriting either side of an emoji', async () => {
  const { editor, host, predict } = await conversation({ history: true, predict: manualReply });
  const left = '中文 🍃\nTranslate';
  const right = ' please.';
  await userEvent.fill(editor, left + right);
  setCaret(editor, left.length);
  expect(shortcut(editor)).toBe(false);
  await expect.poll(() => host.querySelector('.flower-prediction-row')).toBeTruthy();
  expect(predict.mock.calls[0]?.[1].draft).toEqual({ before_cursor: left, after_cursor: right });
  expect(editor.value).toBe(left + right);
  await userEvent.keyboard('{Tab}');
  expect(editor.value).toBe(left + ' into Spanish' + right);
  expect(editor.selectionStart).toBe(left.length + ' into Spanish'.length);
});

it('leaves selections, IME, shortcuts with extra modifiers and slash commands alone', async () => {
  const { editor, predict } = await conversation({ history: true, predict: manualReply });
  await userEvent.fill(editor, 'Draft');
  for (const init of [{ isComposing: true }, { keyCode: 229 }, { altKey: true }, { shiftKey: true }]) {
    expect(shortcut(editor, init)).toBe(true);
  }
  setCaret(editor, 0, 3);
  expect(shortcut(editor)).toBe(true);
  await userEvent.fill(editor, '/goal');
  expect(shortcut(editor)).toBe(true);
  expect(predict).not.toHaveBeenCalled();
});

it.each(['escape', 'move', 'type', 'switch', 'composition', 'cancel'])('protects the draft from a late manual completion after %s', async mode => {
  const deferredResult = deferred<string>();
  const { editor, host, predict, switchThread } = await conversation({ history: true, predict: async (_, input) => ({
    ...reply, request_id: input.request_id, suggestion: await deferredResult.promise,
  }) });
  await userEvent.fill(editor, 'Draft');
  shortcut(editor);
  shortcut(editor, { repeat: true });
  shortcut(editor);
  expect(predict.mock.calls).toHaveLength(1);
  if (mode === 'move') setCaret(editor, 2);
  if (mode === 'type') await userEvent.keyboard('!');
  if (mode === 'switch') switchThread();
  if (mode === 'composition') editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  if (mode === 'escape') await userEvent.keyboard('{Escape}');
  if (mode === 'cancel') await userEvent.click(host.querySelector<HTMLButtonElement>(generateButton)!);
  await expect.poll(() => predict.mock.calls[0]?.[2].aborted).toBe(true);
  deferredResult.resolve('unexpected');
  await settle();
  expect(host.querySelector(preview)).toBeNull();
  if (mode !== 'switch') expect(editor.value).toBe(mode === 'type' ? 'Draft!' : 'Draft');
});

it('adopts automatic work and regenerates manually with fresh request IDs', async () => {
  const wait = deferred<string>();
  const { host, editor, finish, predict } = await conversation({ predict: async (_, input) => ({
    ...reply, request_id: input.request_id, suggestion: await wait.promise,
  }) });
  await userEvent.click(editor);
  await finish();
  await expect.poll(() => predict.mock.calls.length).toBe(1);
  shortcut(editor);
  expect(predict.mock.calls).toHaveLength(1);
  wait.resolve('First');
  await expect.poll(() => host.querySelector(preview)).toBeTruthy();
  for (const index of [1, 2]) {
    shortcut(editor);
    await expect.poll(() => host.querySelector(preview)).toBeTruthy();
    expect(predict.mock.calls[index]?.[1]).toMatchObject({ trigger: 'manual', request_id: expect.any(String) });
    expect(predict.mock.calls[index]?.[1].draft).toBeUndefined();
  }
  expect(predict.mock.calls[1]?.[1].request_id).not.toBe(predict.mock.calls[2]?.[1].request_id);
  await userEvent.keyboard('{Escape}');
  expect(editor.value).toBe('');
});

it.each(['error', 'empty', 'wrong-id'])('reports a manual %s without inserting text', async mode => {
  const { editor, host } = await conversation({ history: true, predict: async (_, input) => {
    if (mode === 'error') throw new Error('unavailable');
    return { ...reply, request_id: mode === 'wrong-id' ? 'other' : input.request_id, suggestion: mode === 'empty' ? null : 'Ignore this' };
  } });
  await userEvent.fill(editor, 'Draft');
  const entry = host.querySelector<HTMLElement>('.flower-composer-entry')!;
  const height = entry.getBoundingClientRect().height;
  shortcut(editor);
  await expect.poll(() => host.querySelector('.flower-prediction-notice')).toBeTruthy();
  expect(entry.getBoundingClientRect().height).toBe(height);
  expect(host.querySelector(preview)).toBeNull();
  expect(editor.value).toBe('Draft');
  await userEvent.keyboard('{Escape}');
  expect(host.querySelector('.flower-prediction-notice')).toBeNull();
});

it.each([390, 1280])('keeps the empty composer and controls fixed on failure at %i px', async width => {
  await page.viewport(width, 850);
  const { editor, host } = await conversation({ history: true, predict: async () => { throw new Error('unavailable'); } });
  await userEvent.click(editor);
  const frame = host.querySelector<HTMLElement>('.flower-composer')!;
  const button = host.querySelector<HTMLButtonElement>(generateButton)!;
  const bounds = () => [frame, editor, button].map(node => node.getBoundingClientRect().toJSON());
  const initial = bounds();
  await userEvent.click(button);
  const notice = host.querySelector<HTMLElement>('.flower-prediction-notice')!;
  expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(frame.getBoundingClientRect().top);
  expect(bounds()).toEqual(initial);
  expect(editor.value).toBe('');
  await userEvent.keyboard('{Escape}');
  expect(bounds()).toEqual(initial);
});

it.each(['success', 'timeout'])('handles a slow suggestion without dropping the draft on %s', async outcome => {
  const wait = deferred<string>();
  const { editor, host, predict } = await conversation({ history: true, predict: async (_, input) => ({
    ...reply, request_id: input.request_id, suggestion: await wait.promise,
  }) });
  await userEvent.fill(editor, 'Draft');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    shortcut(editor);
    const signal = predict.mock.calls[0]![2];
    await vi.advanceTimersByTimeAsync(10_000);
    expect(signal.aborted).toBe(false);
    if (outcome === 'timeout') {
      await vi.advanceTimersByTimeAsync(25_000);
      expect(signal.aborted).toBe(true);
    }
    wait.resolve('still available');
    await vi.advanceTimersByTimeAsync(0);
    expect(!!host.querySelector(preview)).toBe(outcome === 'success');
    expect(!!host.querySelector('.flower-prediction-notice')).toBe(outcome === 'timeout');
    expect(editor.value).toBe('Draft');
  } finally {
    vi.useRealTimers();
  }
});

it('sends only the original text when Enter is pressed with a continuation visible', async () => {
  const { editor, host, launch } = await conversation({ history: true, predict: manualReply });
  await userEvent.fill(editor, 'Translate');
  shortcut(editor);
  await expect.poll(() => host.querySelector(preview)).toBeTruthy();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => vi.mocked(launch).mock.calls[0]?.[0].prompt).toBe('Translate');
});

it('replaces the automatic delay with one immediate manual request', async () => {
  const { editor, host, finish, predict } = await conversation({ predict: manualReply });
  await userEvent.click(editor);
  await finish();
  shortcut(editor);
  await expect.poll(() => host.querySelector(preview)).toBeTruthy();
  await settle();
  expect(predict.mock.calls).toHaveLength(1);
  expect(predict.mock.calls[0]?.[1].trigger).toBe('manual');
});

it('floats a long continuation above the composer without resizing it on narrow screens', async () => {
  await page.viewport(390, 820);
  const { editor, host } = await conversation({ history: true, predict: manualReply });
  const draft = '请翻译这句话，保留日期和名称。请继续';
  await userEvent.fill(editor, draft);
  const frame = host.querySelector<HTMLElement>('.flower-composer')!;
  const before = frame.getBoundingClientRect().toJSON();
  shortcut(editor);
  await expect.poll(() => host.querySelector('.flower-prediction-row')).toBeTruthy();
  const insert = host.querySelector<HTMLButtonElement>(preview)!;
  expect(insert.getBoundingClientRect().bottom).toBeLessThanOrEqual(frame.getBoundingClientRect().top);
  expect(frame.getBoundingClientRect().toJSON()).toEqual(before);
  expect(insert.getBoundingClientRect().right).toBeLessThanOrEqual(editor.getBoundingClientRect().right + 1);
  expect(editor.value).toBe(draft);
});
