import '../index.css';
import './flower-feature.css';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import type { FlowerLiveStreamEnvelope } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import type { EnvAppTranslationKey } from './i18n';
import { adapter, deferred, liveBootstrap, readStatus, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const frames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
afterEach(() => document.documentElement.classList.remove('dark'));

it.each([320, 390, 1280, 1920])('opens status below the header without shifting short conversations at %i px', async width => {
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
    if (!expanded() || width === 1920) {
      expect(prompt.contains(document.elementFromPoint(bubble.right - 14, bubble.top + bubble.height / 2))).toBe(true);
    }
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
  expect(panel()!.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + 16))).toBe(true);
  expect(bounds.top).toBeGreaterThanOrEqual(header.getBoundingClientRect().bottom);
  expect(bounds.top - transcript.getBoundingClientRect().top).toBeCloseTo(8, 0);
  if (width === 1920) {
    expect(bounds.left).toBeGreaterThanOrEqual(lane.right + 7);
    expect(Math.abs(lane.left - transcript.getBoundingClientRect().left - (bounds.left - lane.right))).toBeLessThanOrEqual(1);
  }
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
  await userEvent.click(transcript, { position: { x: 8, y: transcript.clientHeight - 16 } });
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
    expect(panel(), 'a disappearing gutter card must not reopen as an overlay').toBeNull();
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

it('moves the reading column and composer together without moving the history anchor or drifting on thread switches', async () => {
  await page.viewport(1920, 900);
  const threads = ['first', 'second'].map(id => thread({ thread_id: id, title: id, messages: [] }));
  const histories = new Map(threads.map(seed => {
    const rows = Array.from({ length: 36 }, (_, index) => publishedItem({
      id: `${seed.thread_id}-${index}`, turn_id: `turn-${index}`, run_id: `run-${index}`, kind: 'assistant',
      ordinal: index + 1, canonical_ordinal: index + 1,
      text: `### Section ${index}\n\n${'An example paragraph with enough text to wrap. '.repeat(5)}`,
    }, true));
    return [seed.thread_id, publishedTranscript(seed, rows, 16)];
  }));
  const root = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => threads, loadTaskFiles: vi.fn(),
    loadHistory: (id, request, signal) => histories.get(id)!.loadHistory(id, request, signal),
    reading: { ...histories.get('first')!.reading, page: (id, request, signal) => histories.get(id)!.reading.page(id, request, signal) },
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'status-layout', summaries: threads };
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: 'first' } });
  root.style.height = '820px';
  const node = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const visible = (message: string) => !!node(`[data-flower-message-id="${message}"]`) && !node('[data-flower-tail-preparing="true"]');
  await waitFor(() => visible('first-35') && !!node('.flower-status-panel'));
  await document.fonts.ready;
  await frames();
  const viewport = node('.flower-chat-transcript');
  const stack = node('.flower-transcript-stack');
  const composer = node('.flower-composer');
  const toggle = () => node('.flower-thread-status-toggle');
  const cardGap = () => node('.flower-status-panel').getBoundingClientRect().left - stack.getBoundingClientRect().right;
  const setWidth = (width: number) => { root.style.width = `${root.offsetWidth - viewport.offsetWidth + width}px`; };
  setWidth(1240);
  await frames();
  expect(toggle().getAttribute('aria-expanded')).toBe('true');
  const lane = stack.getBoundingClientRect();
  const gap = lane.left - viewport.getBoundingClientRect().left;
  expect(lane.width).toBe(896);
  expect(gap).toBeGreaterThanOrEqual(32);
  expect(Math.abs(cardGap() - gap)).toBeLessThanOrEqual(1);
  viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, bubbles: true }));
  viewport.scrollTop = 0;
  viewport.dispatchEvent(new Event('scroll'));
  await waitFor(() => !!node('[data-flower-message-id="first-15"]') && !!node('[data-flower-scroll-to-latest]'));
  expect(histories.get('first')!.reading.page).toHaveBeenCalled();
  await frames();
  const anchor = node('[data-flower-message-id="first-17"]');
  expect(anchor.getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top);
  expect(anchor.getBoundingClientRect().top).toBeLessThan(viewport.getBoundingClientRect().bottom);
  const anchorTop = anchor.getBoundingClientRect().top;
  const scrollTop = viewport.scrollTop;
  let maxDrift = 0;
  let maxSwitchShift = 0;
  const sample = () => {
    const rect = stack.getBoundingClientRect();
    expect(rect.width).toBeCloseTo(lane.width, 2);
    expect(Math.abs(composer.getBoundingClientRect().left - rect.left)).toBeLessThanOrEqual(1);
    expect(viewport.scrollWidth).toBe(viewport.clientWidth);
    return rect.left;
  };
  // Slow frames can span the entire slide. Sample the same instant on every track.
  const pauseSlide = () => {
    const slides = root.getAnimations({ subtree: true }).filter(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === 'translate');
    for (const slide of slides) {
      slide.pause();
      slide.currentTime = 50;
    }
    return slides;
  };
  for (const opening of [false, true]) {
    const positions = [sample()];
    toggle().click();
    const slides = pauseSlide();
    positions.push(sample());
    for (const slide of slides) slide.play();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      positions.push(sample());
      maxDrift = Math.max(maxDrift, Math.abs(anchor.getBoundingClientRect().top - anchorTop), Math.abs(viewport.scrollTop - scrollTop));
      const panel = node('.flower-status-panel');
      if (panel) expect(panel.getBoundingClientRect().left - stack.getBoundingClientRect().right).toBeGreaterThanOrEqual(31);
      const latest = node('[data-flower-scroll-to-latest]').getBoundingClientRect();
      expect(Math.abs(latest.left + latest.width / 2 - positions.at(-1)! - lane.width / 2)).toBeLessThanOrEqual(1);
    } while (performance.now() - start < 300);
    const target = opening ? lane.left : viewport.getBoundingClientRect().left + (viewport.clientWidth - lane.width) / 2;
    expect(Math.abs(positions.at(-1)! - target)).toBeLessThanOrEqual(1);
    expect(positions.some(x => Math.abs(x - target) > 1 && Math.abs(x - positions[0]!) > 1)).toBe(true);
    expect(positions.slice(1).every((x, i) => (x - positions[i]!) * (opening ? -1 : 1) >= -1)).toBe(true);
    expect(maxDrift).toBeLessThanOrEqual(1);
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: root, path: `__screenshots__/flower-reading-${opening ? 'open' : 'closed'}.png` });
  }
  for (const id of ['second', 'first', 'second', 'first']) {
    node(`[data-thread-id="${id}"] .flower-thread-card-select-button`).click();
    let exposed = 0;
    const deadline = performance.now() + 2000;
    while (exposed < 5 && performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      maxSwitchShift = Math.max(maxSwitchShift, Math.abs(sample() - lane.left));
      if (!visible(id === 'first' ? 'first-17' : 'second-35')) continue;
      exposed++;
      const drift = id === 'first'
        ? node('[data-flower-message-id="first-17"]').getBoundingClientRect().top - anchorTop
        : viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
      maxDrift = Math.max(maxDrift, Math.abs(drift));
    }
    expect(exposed).toBe(5);
  }
  console.info('Status motion and navigation', { gap, maxDrift, maxSwitchShift });
  expect(maxSwitchShift).toBeLessThanOrEqual(1);
  expect(maxDrift).toBeLessThanOrEqual(1);

  // Switch back to the bookmarked passage while the card is still entering.
  // Freeze the horizontal transitions so even a slow frame catches a remount
  // that puts the incoming card at its destination ahead of the conversation.
  setWidth(1186);
  await frames();
  const clearance = cardGap();
  toggle().click();
  await waitFor(() => !node('.flower-status-panel') && !stack.getAnimations().length);
  node('[data-thread-id="second"] .flower-thread-card-select-button').click();
  await waitFor(() => visible('second-35') && !!toggle());
  const centered = sample();
  toggle().click();
  const slides = pauseSlide();
  const midway = sample();
  expect(midway).toBeLessThan(centered - 1);
  node('[data-thread-id="first"] .flower-thread-card-select-button').click();
  await waitFor(() => visible('first-17') && !!node('.flower-status-panel'));
  await frames();
  expect(Math.abs(sample() - midway)).toBeLessThanOrEqual(1);
  expect(Math.abs(cardGap() - clearance)).toBeLessThanOrEqual(1);
  expect(Math.abs(node('[data-flower-message-id="first-17"]').getBoundingClientRect().top - anchorTop)).toBeLessThanOrEqual(1);
  for (const slide of slides) slide.play();
  await waitFor(() => !stack.getAnimations().length);
  expect(Math.abs(viewport.scrollTop - scrollTop)).toBeLessThanOrEqual(1);
});

it('keeps the reading column fixed when returning to a running conversation', async () => {
  await page.viewport(1560, 1000);
  const threads = (['running', 'success'] as const).map(status => thread({
    thread_id: status, title: status, status, active_run_id: status === 'running' ? 'run' : undefined,
    messages: [
      { id: `${status}-prompt`, role: 'user', turn_id: 'turn', run_id: 'run', status: 'complete', content: 'Review the configuration', created_at_ms: 1 },
      { id: `${status}-reply`, role: 'assistant', turn_id: 'turn', run_id: 'run', status: status === 'running' ? 'streaming' : 'complete', content: 'Review in progress', created_at_ms: 2 },
    ],
  }));
  let measure: (() => void) | undefined;
  const root = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => threads, loadTaskFiles: vi.fn(),
    listRunningCommands: async () => {
      // Force layout while the incoming card starts its inventory read, before its button registers.
      measure?.();
      return [];
    },
    loadHistory: async id => liveBootstrap(threads.find(t => t.thread_id === id)!, 1),
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'switch', summaries: threads };
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: 'running' } });
  root.style.height = '960px';
  const node = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const ready = (id: string) => !!node(`[data-flower-message-id="${id}-reply"]`) && !node('[data-flower-tail-preparing="true"]');
  await waitFor(() => ready('running') && !!node('.flower-status-panel'));
  await document.fonts.ready;
  await frames();
  const stack = node('.flower-transcript-stack');
  const lane = stack.getBoundingClientRect();
  let maxShift = 0;
  const sample = () => {
    const rect = stack.getBoundingClientRect();
    const composer = node('.flower-composer').getBoundingClientRect();
    maxShift = Math.max(maxShift, Math.abs(rect.left - lane.left), Math.abs(rect.width - lane.width), Math.abs(composer.left - lane.left));
  };
  for (const reopen of [false, true]) {
    if (reopen) {
      node('.flower-thread-status-toggle').click();
      await waitFor(() => !node('.flower-status-panel') && !stack.getAnimations().length);
      node('.flower-thread-status-toggle').click();
      await waitFor(() => !!node('.flower-status-panel') && !stack.getAnimations().length);
    }
    measure = sample;
    for (const id of ['success', 'running']) {
      node(`[data-thread-id="${id}"] .flower-thread-card-select-button`).click();
      let exposed = 0;
      const deadline = performance.now() + 2000;
      while (exposed < 5 && performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
        sample();
        if (!ready(id)) continue;
        expect(getComputedStyle(node('.flower-status-panel')).opacity).toBe('1');
        expect(stack.getAnimations().some(animation => animation instanceof CSSTransition && animation.transitionProperty === 'translate')).toBe(false);
        exposed++;
      }
      expect(exposed).toBe(5);
    }
    measure = undefined;
  }
  console.info('Running conversation navigation', { maxShift });
  expect(maxShift).toBeLessThanOrEqual(1);
});

it('reverses a wide status transition, preserves editing and respects the resize buffer and reduced motion', async () => {
  await page.viewport(1820, 860);
  const seeds = [thread(), thread({ thread_id: 'thread-2', title: 'Review branch' })];
  const root = renderSurfaceWithAdapterProps({ ...adapter(), loadTaskFiles: vi.fn(), listThreads: async () => seeds,
    loadThread: async id => liveBootstrap(seeds.find(item => item.thread_id === id)!) },
    { focusThreadRequest: { request_id: 'open', thread_id: 'thread-1' } });
  root.style.height = '800px';
  const node = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  await waitFor(() => !!node('.flower-status-panel') && !!node('.flower-composer [data-flower-shortcut-hint]'));
  await frames();
  const viewport = node('.flower-chat-transcript');
  const stack = node('.flower-transcript-stack');
  const editor = node('.flower-composer [data-flower-shortcut-hint]');
  const toggle = node('.flower-thread-status-toggle');
  const start = stack.getBoundingClientRect().left;
  editor.focus({ preventScroll: true });
  await userEvent.click(toggle);
  expect(document.activeElement).toBe(editor);
  const slide = stack.getAnimations().find(animation => (animation as CSSTransition).transitionProperty === 'translate')!;
  slide.pause();
  slide.currentTime = 60;
  const midway = stack.getBoundingClientRect().left;
  expect(midway).toBeGreaterThan(start + 1);
  toggle.click();
  expect(Math.abs(stack.getBoundingClientRect().left - midway)).toBeLessThanOrEqual(1);
  await waitFor(() => Math.abs(stack.getBoundingClientRect().left - start) <= 1);
  const resize = async (width: number, open: boolean) => {
    root.style.width = `${root.offsetWidth - viewport.offsetWidth + width}px`;
    await frames();
    expect(viewport.offsetWidth).toBe(width);
    expect(toggle.getAttribute('aria-expanded')).toBe(String(open));
  };
  await resize(1180, true);
  node('.flower-status-shortcut').focus();
  await resize(1160, false);
  expect(document.activeElement).toBe(toggle);
  await resize(1180, false);
  await resize(1186, true);
  const media = commands as unknown as { emulateMediaPreferences: (input: { reducedMotion: 'no-preference' | 'reduce' }) => Promise<void> };
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: 'no-preference' }));
  toggle.click();
  const centered = stack.getBoundingClientRect().left;
  expect(stack.getAnimations()).toHaveLength(0);
  node('[data-thread-id="thread-2"] .flower-thread-card-select-button').click();
  await waitFor(() => !!node('[data-flower-selected-thread-id="thread-2"]') && !!node('.flower-thread-status-toggle'));
  expect(node('.flower-thread-status-toggle').getAttribute('aria-expanded')).toBe('false');
  expect(stack.getBoundingClientRect().left).toBe(centered);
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
  await userEvent.hover(user.querySelector('.flower-message-bubble-user')!);
  await expect.poll(() => getComputedStyle(edit).opacity).toBe('1');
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
