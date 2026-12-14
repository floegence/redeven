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
