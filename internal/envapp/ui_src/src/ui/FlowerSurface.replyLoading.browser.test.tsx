import '../index.css';
import './flower-feature.css';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import type { FlowerLiveStreamEnvelope } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import type { EnvAppTranslationKey } from './i18n';
import { adapter, deferred, liveBootstrap, readStatus, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

const frames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
afterEach(() => document.documentElement.classList.remove('dark'));

it.each([320, 390, 1280, 1920])('keeps status clear of short conversations without reserving room at %i px', async width => {
  await page.viewport(width, 860);
  const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  if (width <= 390) {
    await touch.emulateTouchInput(true);
    onTestFinished(() => touch.emulateTouchInput(false));
  }
  if (width === 390) document.documentElement.classList.add('dark');
  const seed = thread({ title: 'Review the design before the next release', messages: [
    { id: 'prompt', role: 'user', turn_id: 'turn', status: 'complete', content: 'How is the release going?', created_at_ms: 1 },
    { id: 'answer', role: 'assistant', turn_id: 'turn', status: 'complete', content: 'The build is running.', created_at_ms: 2 },
  ] });
  const inventory = deferred<void>();
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed),
    loadTaskFiles: vi.fn(), listRunningCommands: async () => {
      await inventory.promise;
      return [{ process_id: 'watch', run_id: 'build', command: 'npm run build', started_at_ms: Date.now() - 4000, latest_seq: 0 }];
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '820px';
  await waitFor(() => !!root.querySelector('.flower-message-bubble-user') && !!root.querySelector('.flower-thread-status-toggle'));
  await document.fonts.ready;
  await frames();
  const header = root.querySelector<HTMLElement>('.flower-chat-header')!;
  const toggle = header.querySelector<HTMLButtonElement>('.flower-thread-status-toggle')!;
  const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const prompt = transcript.querySelector<HTMLElement>('.flower-message-bubble-user')!;
  const answer = transcript.querySelector<HTMLElement>('[data-flower-message-id="answer"]')!;
  const stack = transcript.querySelector<HTMLElement>('.flower-transcript-stack')!;
  const panel = () => root.querySelector<HTMLElement>('.flower-status-panel');
  const expanded = () => toggle.getAttribute('aria-expanded') === 'true';
  const read = () => [prompt.getBoundingClientRect().top, answer.getBoundingClientRect().top, toggle.getBoundingClientRect().left,
    transcript.getBoundingClientRect().top, transcript.clientHeight, transcript.scrollTop];
  const baseline = read();
  let maxShift = 0, frame = 0;
  const sample = () => {
    maxShift = Math.max(maxShift, ...read().map((value, index) => Math.abs(value - baseline[index])));
    frame = requestAnimationFrame(sample);
  };
  sample();
  onTestFinished(() => cancelAnimationFrame(frame));
  const check = () => {
    const bubble = prompt.getBoundingClientRect();
    expect(bubble.top - transcript.getBoundingClientRect().top).toBeLessThanOrEqual(26);
    expect(bubble.top).toBeGreaterThanOrEqual(header.getBoundingClientRect().bottom);
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth + 1);
    expect(prompt.contains(document.elementFromPoint(bubble.right - 14, bubble.top + bubble.height / 2))).toBe(true);
    expect(maxShift).toBeLessThanOrEqual(1);
  };
  const capture = async (state: string) => {
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: root, path: `__screenshots__/flower-status-${width}-${state}.png` });
  };
  check();
  expect(expanded()).toBe(width === 1920);
  if (width <= 390) expect(toggle.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  inventory.resolve();
  await waitFor(() => toggle.getAttribute('aria-label')?.includes('Background commands 1') === true);
  if (!expanded()) {
    expect(panel()).toBeNull();
    await waitFor(() => !!toggle.querySelector('small'));
    await capture('compact');
    toggle.focus();
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => !!panel()?.contains(document.activeElement));
  }
  await waitFor(() => !!panel() && getComputedStyle(panel()!).opacity === '1' && !!panel()!.querySelector('.flower-status-row'));
  await frames();
  const bounds = panel()!.getBoundingClientRect();
  const lane = stack.getBoundingClientRect();
  expect(bounds.left >= lane.right + 7 || bounds.top >= lane.bottom + 7, 'status clear of transcript').toBe(true);
  expect(bounds.right).toBeLessThanOrEqual(transcript.getBoundingClientRect().right);
  expect(bounds.bottom).toBeLessThanOrEqual(transcript.getBoundingClientRect().bottom);
  check();
  await capture('open');
  panel()!.querySelector<HTMLButtonElement>('.flower-status-row')!.focus();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => !panel());
  expect(document.activeElement).toBe(toggle);
  check();
  await userEvent.click(toggle);
  await waitFor(expanded);
  await userEvent.click(prompt);
  expect(expanded()).toBe(width === 1920);
  check();
  if (width === 390) {
    toggle.focus();
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => !!panel()?.contains(document.activeElement));
    transcript.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 24 }));
    await waitFor(() => !panel());
    expect(document.activeElement).toBe(toggle);
    check();
  }
  cancelAnimationFrame(frame);
  console.info('Status placement', { width, maxShift, firstInset: baseline[0] - baseline[3], scrollTop: transcript.scrollTop });
  if (width === 1920) {
    await waitFor(() => !!panel() && getComputedStyle(panel()!).opacity === '1');
    root.style.width = '680px';
    await waitFor(() => !expanded());
    expect(panel(), 'a disappearing gutter card must not flash above the composer').toBeNull();
    expect(expanded()).toBe(false);
    expect(header.querySelector('.flower-thread-status-toggle')).toBe(toggle);
    check();
    root.style.width = '';
    await waitFor(expanded);
    toggle.click();
    await waitFor(() => !panel());
    root.style.width = '680px'; await frames();
    root.style.width = ''; await frames();
    expect(expanded()).toBe(false);
  }
});

it.each([{ width: 1280, slow: true }, { width: 390, slow: true }, { width: 1280, slow: false }])('keeps a short reply stationary during catch-up: $width pixels, slow=$slow', async ({ width, slow }) => {
  await page.viewport(width, 900);
  document.documentElement.classList.add('dark');
  const i18n = createTestI18nHelpers('zh-CN');
  const copy = createLocalizedFlowerSurfaceCopy({ locale: 'zh-CN',
    t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
  const userID = width === 390 ? 'user:edit-message:revision' : 'hi';
  const initial = thread({ thread_id: 'reply-loading', status: 'running', active_run_id: 'run',
    read_status: readStatus(false, 2), messages: [
      { id: userID, turn_id: 'turn', run_id: 'run', role: 'user', content: 'hi', status: 'complete', created_at_ms: 1 },
      { id: 'reply', turn_id: 'turn', run_id: 'run', role: 'assistant', content: 'Hi! What can I help you with today?', status: 'streaming', created_at_ms: 2 },
    ] });
  const completed = thread({ ...initial, status: 'success', active_run_id: undefined, run_progress: undefined,
    read_status: readStatus(false, 3), messages: initial.messages.map(message => ({ ...message, status: 'complete' as const })) });
  const summary = deferred<void>();
  const detail = deferred<ReturnType<typeof liveBootstrap>>();
  let finishing = false;
  const loadHistory = vi.fn(async () => finishing ? detail.promise : liveBootstrap(initial, 1));
  const prepareMessageEdit = vi.fn(), loadMessageEditHistory = vi.fn();
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [initial], loadTaskFiles: vi.fn(), loadHistory, prepareMessageEdit, loadMessageEditHistory, editLastMessage: vi.fn(),
    async *connectLiveStream({ signal }): AsyncIterable<FlowerLiveStreamEnvelope> {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'reply-observer', summaries: [initial] };
      await summary.promise;
      if (signal.aborted) return;
      yield { schema_version: 3, kind: 'summary.batch', summaries: [completed] };
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, { copy, focusThreadRequest: { request_id: 'open-reply', thread_id: initial.thread_id } });
  root.style.cssText = 'height:780px;width:' + width + 'px';
  await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="reply"]'))
    && root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
  await frames();
  const reply = root.querySelector<HTMLElement>('[data-flower-message-id="reply"]')!;
  const user = root.querySelector<HTMLElement>(`[data-flower-message-id="${userID}"]`)!;
  const checkFirstMessage = () => {
    const bubble = user.querySelector<HTMLElement>('.flower-message-bubble-user')!;
    const bounds = bubble.getBoundingClientRect();
    expect(bubble.contains(document.elementFromPoint(bounds.right - 12, bounds.top + bounds.height / 2)), 'first message unobstructed').toBe(true);
    expect(root.querySelector('.flower-chat-header .flower-thread-status-toggle')?.getAttribute('aria-expanded')).toBe('false');
  };
  checkFirstMessage();
  const edit = user.querySelector<HTMLButtonElement>('[data-flower-message-edit]')!;
  const version = user.querySelector<HTMLButtonElement>(`[aria-label="${copy.chat.messageEditPrevious}"]`);
  expect(Boolean(version)).toBe(width === 390);
  const time = user.querySelector('time')!;
  const timeLeft = time.getBoundingClientRect().left;
  const priorRequests = prepareMessageEdit.mock.calls.length;
  expect(edit).toBeTruthy();
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const before = { reply: reply.getBoundingClientRect().top, user: user.getBoundingClientRect().top, scroll: viewport.scrollTop };
  const initialHeight = viewport.scrollHeight;
  const initialViewport = viewport.getBoundingClientRect();
  const paintedFrames: number[][] = [];
  let sampleFrame = 0;
  const sample = () => {
    const bounds = viewport.getBoundingClientRect();
    paintedFrames.push([reply.getBoundingClientRect().top - before.reply, user.getBoundingClientRect().top - before.user,
      viewport.scrollHeight - initialHeight, bounds.top - initialViewport.top, bounds.height - initialViewport.height,
      time.getBoundingClientRect().left - timeLeft]);
    sampleFrame = requestAnimationFrame(sample);
  };
  sampleFrame = requestAnimationFrame(sample);
  onTestFinished(() => cancelAnimationFrame(sampleFrame));
  const verifyPaintedFrames = () => {
    cancelAnimationFrame(sampleFrame);
    checkFirstMessage();
    expect(paintedFrames.length).toBeGreaterThan(0);
    expect(user.querySelector('[data-flower-message-edit]')).toBe(edit);
    expect(document.activeElement).toBe(edit);
    if (version) expect(version.isConnected).toBe(true);
    expect(edit.getAttribute('aria-disabled')).not.toBe('true');
    expect(prepareMessageEdit).toHaveBeenCalledTimes(priorRequests);
    expect(loadMessageEditHistory).not.toHaveBeenCalled();
    expect(Math.max(...paintedFrames.flat().map(Math.abs))).toBeLessThanOrEqual(1);
    expect(viewport.querySelector('.flower-chat-notice')).toBeNull();
  };
  let notices = 0;
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node instanceof Element && (node.matches('.flower-history-loading-notice') || node.querySelector('.flower-history-loading-notice'))) notices++;
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  finishing = true;
  summary.resolve();
  await waitFor(() => loadHistory.mock.calls.length === 2);
  expect(edit.isConnected).toBe(true);
  expect(edit.getAttribute('aria-disabled')).toBe('true');
  expect(getComputedStyle(edit).opacity).toBe('1');
  edit.focus();
  edit.click();
  if (version) {
    expect(version.getAttribute('aria-disabled')).toBe('true');
    version.click();
  }
  expect(prepareMessageEdit).toHaveBeenCalledTimes(priorRequests);
  if (!slow) {
    detail.resolve(liveBootstrap(completed, 2));
    await new Promise(resolve => setTimeout(resolve, 250));
    observer.disconnect();
    expect(notices).toBe(0);
    expect(root.querySelector('[data-flower-message-id="reply"]')).toBe(reply);
    expect(Math.abs(reply.getBoundingClientRect().top - before.reply)).toBeLessThanOrEqual(1);
    expect(Math.abs(user.getBoundingClientRect().top - before.user)).toBeLessThanOrEqual(1);
    verifyPaintedFrames();
    return;
  }
  await waitFor(() => Boolean(root.querySelector('.flower-history-loading-notice')));
  await frames();
  checkFirstMessage();
  expect(Math.abs(reply.getBoundingClientRect().top - before.reply)).toBeLessThanOrEqual(1);
  expect(Math.abs(user.getBoundingClientRect().top - before.user)).toBeLessThanOrEqual(1);
  expect(viewport.scrollTop).toBe(before.scroll);
  const notice = root.querySelector<HTMLElement>('.flower-history-loading-notice')!;
  expect(notice).not.toBeNull();
  expect(notice.closest('.flower-chat-transcript')).toBeNull();
  expect(notice.parentElement?.classList.contains('flower-chat-notices')).toBe(true);
  expect(getComputedStyle(notice.parentElement!).position).toBe('absolute');
  expect(root.querySelectorAll('.flower-history-loading-notice')).toHaveLength(1);
  expect(notice.getAttribute('role')).toBe('status');
  expect(notice.textContent).toBe('正在加载...');
  expect(notice.querySelectorAll('.flower-thread-wave-bar')).toHaveLength(4);
  expect(getComputedStyle(notice.querySelector('.flower-thread-wave-bar')!).animationName).toBe('flower-thread-wave');
  const media = commands as unknown as { emulateMediaPreferences: (input: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
  try {
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    expect(getComputedStyle(notice.querySelector('.flower-thread-wave-bar')!).animationName).toBe('none');
  } finally { await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); }
  await page.screenshot({ element: root, path: '__screenshots__/flower-reply-loading-' + width + '.png' });
  detail.resolve(liveBootstrap(completed, 2));
  await waitFor(() => !root.querySelector('.flower-history-loading-notice'));
  await frames();
  observer.disconnect();
  expect(notices).toBe(1);
  expect(root.querySelector('[data-flower-message-id="reply"]')).toBe(reply);
  expect(Math.abs(reply.getBoundingClientRect().top - before.reply)).toBeLessThanOrEqual(1);
  expect(Math.abs(user.getBoundingClientRect().top - before.user)).toBeLessThanOrEqual(1);
  expect(loadHistory).toHaveBeenCalledTimes(2);
  verifyPaintedFrames();
});
