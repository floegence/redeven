import '../index.css';
import './flower-feature.css';
import { page, userEvent } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import type { FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView, FlowerThreadView } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { adapter, deferred, inputRequest, liveBootstrap, readStatus, renderSurfaceWithAdapterProps, runtimeCurrentView, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const select = (root: HTMLElement, id: string) => root.querySelector<HTMLButtonElement>(`[data-thread-id="${id}"] .flower-thread-card-select-button`)!.click();
const viewport = (root: HTMLElement) => root.querySelector<HTMLElement>('.flower-chat-transcript')!;
const preparing = (root: HTMLElement) => viewport(root).dataset.flowerTailPreparing === 'true';
const bottomDistance = (root: HTMLElement) => { const node = viewport(root); return node.scrollHeight - node.clientHeight - node.scrollTop; };
const afterPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
const pendingItems = Array.from({ length: 24 }, (_, index): FlowerRuntimeCurrentItem => ({
  id: `body-${index}`, kind: 'assistant', text: 'Preview', ordinal: index + 1, turn_id: `turn-${index}`, run_id: `run-${index}`,
  body: { field: 'content', source_id: `body-${index}`, bytes: 2000, preview_bytes: 7 },
}));
const fullBody = (id: string): FlowerRuntimeCurrentItem => {
  const { body: _body, ...item } = pendingItems.find(item => item.id === id)!;
  return { ...item, text: 'Preview\n\n' + 'Complete historical paragraph.\n\n'.repeat(40) };
};

async function fixture(options: { delayedDetail?: boolean; delayedBodies?: boolean; failBody?: boolean; empty?: boolean; failDetail?: boolean; settled?: boolean; fullText?: boolean; completeTail?: boolean; count?: number; activeTail?: boolean; startFromPeer?: boolean } = {}) {
  await page.viewport(1280, 900);
  const target = thread({ thread_id: 'target', title: 'Target', messages: [] });
  const peer = thread({ thread_id: 'peer', title: 'Peer', messages: [{ id: 'peer-message', turn_id: 'peer-turn', role: 'assistant', content: 'Peer content', status: 'complete', created_at_ms: 1 }] });
  const items = options.empty ? [] : options.fullText ? pendingItems.slice(-(options.count ?? 2)).map(item => fullBody(item.id)) : options.completeTail ? [...pendingItems.slice(0, -1), { ...pendingItems.at(-1)!, body: undefined, text: 'Verified latest reply' }] : pendingItems;
  const current: FlowerRuntimeCurrentView = { thread_id: 'target', view_version: 1, activity: 'idle', last_outcome: 'completed',
    ...(options.activeTail ? { activity: 'active' as const, turn_id: items.at(-1)!.turn_id, run_id: items.at(-1)!.run_id, run_progress: { phase: 'streaming' as const } } : {}),
    items, turns: options.settled ? items.map(item => ({
      turn_id: item.turn_id!, run_id: item.run_id!, outcome: 'completed' as const,
      started_at: '2026-10-23T12:00:00Z', ended_at: '2026-10-23T12:00:01Z', work_duration_ms: 1000, elapsed_ms: 1000, waiting_ms: 0,
      intermediate_item_ids: [], final_item_ids: [item.id], final_boundary_complete: true,
      ...(options.activeTail && item === items.at(-1) ? { outcome: undefined, ended_at: undefined, work_duration_ms: 0, elapsed_ms: 0, final_item_ids: [], final_boundary_complete: false } : {}),
    })) : [], interactions: [], queue: [],
    window: { first_item_id: items[0]?.id, last_item_id: items.at(-1)?.id, has_before: true, has_after: false } };
  const detail = deferred<FlowerThreadView>();
  const bodies = new Map<string, ReturnType<typeof deferred<FlowerRuntimeCurrentItem>>>();
  const events: string[] = [];
  let nextRead: ReturnType<typeof deferred<FlowerThreadView>> | undefined;
  const loadHistory = vi.fn(async (id: string) => {
    if (id === 'peer') return liveBootstrap(peer, 1);
    if (nextRead) { const pending = nextRead; nextRead = undefined; return pending.promise; }
    if (options.failDetail) throw new Error('Detail unavailable');
    return options.delayedDetail ? detail.promise : { thread: applyFlowerRuntimeCurrentView(target, current), current };
  });
  const loadHistoryItem = vi.fn(async (_thread: string, id: string, signal: AbortSignal) => {
    if (options.failBody) throw new Error('offline');
    if (!options.delayedBodies) return fullBody(id);
    const pending = deferred<FlowerRuntimeCurrentItem>();
    bodies.set(id, pending);
    const value = await pending.promise;
    signal.throwIfAborted();
    return value;
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreadLiveEvents: undefined,
    listThreads: async () => [target, peer], loadHistory, loadHistoryItem,
  }, { onThreadSelectionEvent: event => events.push(`${event.value}:${event.phase}`) });
  root.style.height = '780px';
  await waitFor(() => Boolean(root.querySelector('[data-thread-id="target"] button')), 5000);
  if (options.startFromPeer) {
    select(root, 'peer');
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="peer-message"]')));
  }
  select(root, 'target');
  await waitFor(() => loadHistory.mock.calls.some(call => call[0] === 'target'));
  return { root, loadHistory, loadHistoryItem, bodies, events,
    delayNextRead: () => { nextRead = deferred<FlowerThreadView>(); return nextRead; },
    view: { thread: applyFlowerRuntimeCurrentView(target, current), current },
    resolveDetail: () => detail.resolve({ thread: applyFlowerRuntimeCurrentView(target, current), current }) };
}

async function composerDestinations(questionInitiallyIdle = false) {
  await page.viewport(1280, 900);
  const plain = thread({ thread_id: 'plain', title: 'Plain', messages: [] });
  const question = thread({ thread_id: 'question', title: 'Question', messages: [], status: 'waiting_user', input_request: inputRequest() });
  const approval = thread({ thread_id: 'approval', title: 'Approval', messages: [], status: 'waiting_approval', active_run_id: 'approve-run',
    approval_actions: [{ action_id: 'approve', origin: 'main_tool', run_id: 'approve-run', tool_id: 'test-tool', tool_name: 'terminal_exec',
      state: 'requested', status: 'pending', requested_at_ms: 20000, can_approve: true,
      surface_role: 'primary_action', summary: { label: 'Run tests', command: 'pnpm test' } }] });
  const draft = thread({ thread_id: 'draft', title: 'Draft', messages: [] });
  const peers = [plain, questionInitiallyIdle ? thread({ thread_id: 'question', title: 'Earlier', messages: [] }) : question, approval, draft];
  const transcript = (peer: typeof plain, version = 1) => {
    const row = publishedItem({ id: 'tail-' + peer.thread_id, kind: 'assistant', turn_id: 'previous', run_id: 'previous-run',
      ordinal: 1, canonical_ordinal: 1, text: 'Previous paragraph.\n\n'.repeat(30) + 'Last line.' }, true);
    return publishedTranscript(peer, [row], 0, { current: { ...runtimeCurrentView(peer, version),
      attention: { input_count: Number(!!peer.input_request), approval_count: peer.approval_actions?.length ?? 0 } } });
  };
  const history = new Map(peers.map(peer => [peer.thread_id, transcript(peer)]));
  const stream = liveStream(runtimeCurrentView(plain));
  const announceQuestion = () => {
    const waiting = { ...question, title_generation: 2, updated_at_ms: 3, read_status: readStatus(false, 3) };
    history.set(question.thread_id, transcript(waiting, 3));
    stream.envelope({ schema_version: 3, kind: 'summary.batch', summaries: [waiting] });
  };
  let hold: ReturnType<typeof deferred<void>> | undefined;
  const root = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => peers,
    loadHistory: async (id, request, signal) => {
      if (hold && id === question.thread_id) await hold.promise;
      return history.get(id)!.loadHistory(id, request, signal);
    },
    reading: { ...history.get('plain')!.reading, page: (id, ...args) => history.get(id)!.reading.page(id, ...args) },
    async *connectLiveStream(input) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'switch', summaries: peers };
      yield* stream.connect(input);
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: plain.thread_id } });
  root.style.cssText = 'width:100%;height:780px;position:relative';
  const composer = () => root.querySelector<HTMLElement>('.flower-composer')!;
  const tail = (id: string) => root.querySelector<HTMLElement>('[data-flower-reading-item="tail-' + id + '"]');
  const ready = (id: string) => !preparing(root) && !!tail(id);
  await waitFor(() => ready('plain'), 4000);
  await document.fonts.ready;
  await afterPaint();
  const visit = async (id: string, mode: string, expectedGap = 0) => {
    const frames: { mode?: string; moving: boolean; top: number; bottom: number; opacity: string; gap: number }[] = [];
    let handle = 0;
    const sample = () => {
      if (ready(id)) {
        const surface = composer();
        frames.push({ mode: surface.checkVisibility({ visibilityProperty: true }) ? surface.dataset.flowerBottomMode : undefined,
          moving: surface.hasAttribute('data-flower-composer-motion'),
          top: surface.getBoundingClientRect().top, bottom: tail(id)!.getBoundingClientRect().bottom,
          opacity: getComputedStyle(surface).opacity, gap: bottomDistance(root) });
      }
      handle = requestAnimationFrame(sample);
    };
    sample();
    try {
      await userEvent.click(root.querySelector<HTMLButtonElement>('[data-thread-id="' + id + '"] .flower-thread-card-select-button')!);
      await waitFor(() => frames.length >= 24, 4000);
    } finally { cancelAnimationFrame(handle); }
    const final = frames.at(-1)!;
    expect(final.mode).toBe(mode);
    expect(frames.find(frame => frame.moving || frame.mode !== mode || frame.opacity !== '1' || Math.abs(frame.gap - expectedGap) > 1
      || Math.abs(frame.top - final.top) > 1 || Math.abs(frame.bottom - final.bottom) > 1), id).toBeUndefined();
  };
  return { root, visit, composer, ready, announceQuestion, delayQuestion: () => (hold = deferred<void>()) };
}

describe('Redi destination presentation', () => {
  it.each([['question', 'input_request'], ['approval', 'approval']])('presents a static %s composer in both directions on cold and cached switches', async (id, mode) => {
    const { visit } = await composerDestinations();
    for (const peer of [id, 'plain', id, 'plain']) await visit(peer, peer === id ? mode : 'chat');
  });

  it('restores a multiline composer without borrowing the previous thread height', async () => {
    const { root, visit, composer, ready } = await composerDestinations();
    select(root, 'draft');
    await waitFor(() => ready('draft'));
    const editor = composer().querySelector('textarea')!;
    const value = 'Keep my draft.\n'.repeat(6);
    editor.value = value;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor(() => editor.clientHeight > 90 && !composer().hasAttribute('data-flower-composer-motion'));
    await visit('plain', 'chat');
    await visit('draft', 'chat');
    expect(composer().querySelector('textarea')?.value).toBe(value);
    expect(composer().querySelector('textarea')!.clientHeight).toBeGreaterThan(90);
  });

  it('keeps the reading position when restoring a cached question after visiting an approval', async () => {
    const { root, visit } = await composerDestinations();
    await visit('question', 'input_request');
    const node = viewport(root);
    node.dispatchEvent(new WheelEvent('wheel', { deltaY: -180, bubbles: true }));
    node.scrollTop -= 180;
    node.dispatchEvent(new Event('scroll'));
    await afterPaint();
    const gap = bottomDistance(root);
    expect(gap).toBeGreaterThan(150);
    await visit('approval', 'approval');
    await visit('question', 'input_request', gap);
  });

  it('ignores the delayed question after switching to an approval', async () => {
    const { root, visit, composer, delayQuestion } = await composerDestinations();
    const pending = delayQuestion();
    select(root, 'question');
    try {
      await waitFor(() => !!root.querySelector('[data-flower-selected-thread-id="question"]') && preparing(root));
      await visit('approval', 'approval');
    } finally { pending.resolve(); }
    await afterPaint();
    expect(composer().dataset.flowerBottomMode).toBe('approval');
    expect(composer().hasAttribute('data-flower-composer-motion')).toBe(false);
    await visit('question', 'input_request');
  });

  it.each(['cold', 'outdated'])('does not expose a provisional chat composer for a delayed %s waiting destination', async state => {
    const { root, composer, ready, delayQuestion, visit, announceQuestion } = await composerDestinations(state === 'outdated');
    if (state === 'outdated') {
      await visit('question', 'chat');
      await visit('plain', 'chat');
      announceQuestion();
      await waitFor(() => !!root.querySelector('[data-thread-id="question"]')?.textContent?.includes('Question'));
    }
    const pending = delayQuestion();
    select(root, 'question');
    try {
      await waitFor(() => !!root.querySelector('[data-flower-selected-thread-id="question"]') && preparing(root));
      await afterPaint();
      expect(composer().dataset.flowerBottomMode !== 'chat' || !composer().checkVisibility({ visibilityProperty: true })).toBe(true);
    } finally { pending.resolve(); }
    await waitFor(() => ready('question'));
    expect(composer().dataset.flowerBottomMode).toBe('input_request');
    expect(composer().hasAttribute('data-flower-composer-motion')).toBe(false);
  });

  it('presents the verified latest reply while an earlier visible body is still in flight', async () => {
    const { root, loadHistoryItem, bodies } = await fixture({ completeTail: true, delayedBodies: true });
    try {
      await waitFor(() => loadHistoryItem.mock.calls.length > 0);
      await afterPaint();
      const latest = root.querySelector<HTMLElement>('[data-flower-message-id="body-23"]')!;
      expect(latest.textContent).toContain('Verified latest reply');
      expect(latest.checkVisibility({ visibilityProperty: true })).toBe(true);
      expect(bottomDistance(root)).toBeLessThanOrEqual(1);
      expect(preparing(root)).toBe(false);
      expect(viewport(root).getAttribute('aria-busy')).not.toBe('true');
      await waitFor(() => Boolean(root.querySelector('.flower-chat-notices .flower-history-loading-notice')));
      expect(latest.checkVisibility({ visibilityProperty: true })).toBe(true);
      expect(bottomDistance(root)).toBeLessThanOrEqual(1);
    } finally { for (const [id, body] of bodies) body.resolve(fullBody(id)); }
  });
  it('reveals hydrated navigation with final geometry and no remaining height animation', async () => {
    const { root, bodies, loadHistoryItem } = await fixture({ delayedBodies: true, startFromPeer: true });
    await waitFor(() => loadHistoryItem.mock.calls.length === 2);
    const samples: { bottom: number; tailBottom: number; animated: number }[] = [];
    for (const [id, body] of bodies) body.resolve(fullBody(id));
    for (let frame = 0; frame < 30; frame++) {
      await afterPaint();
      if (preparing(root)) continue;
      const tail = root.querySelector<HTMLElement>('[data-flower-message-id="body-23"]')!;
      const animated = tail.getAnimations({ subtree: true }).filter(animation =>
        animation.playState === 'running' && (animation.effect as KeyframeEffect).getKeyframes().some(keyframe => 'height' in keyframe)).length;
      samples.push({ bottom: bottomDistance(root), tailBottom: tail.getBoundingClientRect().bottom, animated });
    }
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.every(sample => sample.bottom <= 1 && sample.animated === 0), JSON.stringify(samples)).toBe(true);
    expect(samples.every(sample => Math.abs(sample.tailBottom - samples.at(-1)!.tailBottom) <= 1), JSON.stringify(samples)).toBe(true);
  });
  it('keeps a quick switch free of loading feedback while preserving first-paint positioning', async () => {
    const { root, resolveDetail } = await fixture({ delayedDetail: true, fullText: true, startFromPeer: true });
    const composer = root.querySelector('.flower-composer');
    await pause(70);
    expect(preparing(root)).toBe(true);
    expect(viewport(root).getAttribute('aria-busy')).toBe('true');
    expect(root.querySelector('.flower-thread-loading')).toBeNull();
    resolveDetail();
    await waitFor(() => !preparing(root));
    expect(root.querySelector('.flower-composer')).toBe(composer);
    expect(bottomDistance(root)).toBeLessThanOrEqual(1);
    await pause(220);
    expect(root.querySelector('.flower-thread-loading')).toBeNull();
  });

  it('cancels delayed feedback when another thread or New chat supersedes navigation', async () => {
    const { root, resolveDetail } = await fixture({ delayedDetail: true, startFromPeer: true });
    await pause(60);
    expect(root.querySelector('.flower-thread-loading')).toBeNull();
    select(root, 'peer');
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="peer-message"]')));
    await pause(220);
    expect(root.querySelector('.flower-thread-loading')).toBeNull();
    select(root, 'target');
    await waitFor(() => preparing(root));
    const newChat = [...root.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'New chat');
    expect(newChat).toBeDefined();
    newChat!.click();
    await waitFor(() => !preparing(root));
    resolveDetail();
    await pause(220);
    expect(root.querySelector('.flower-thread-loading')).toBeNull();
    expect(root.querySelector('[data-flower-message-id="body-23"]')).toBeNull();
  });

  it.each([2, 24])('positions an active tail below %i rows before paint when skipped history acquires real size', async (count) => {
    const { root, resolveDetail } = await fixture({ settled: true, fullText: true, count, activeTail: true, delayedDetail: true });
    const exposed: { top: number; height: number; bottom: number; tailTop: number; tailBottom: number }[] = [];
    const inspectPresentation = async () => {
      for (let frame = 0; frame < 24; frame++) {
        await afterPaint();
        if (preparing(root) || !root.querySelector('[data-flower-message-id="body-23"]')) continue;
        const tail = root.querySelector('.flower-turn-row:last-child')!.getBoundingClientRect();
        exposed.push({ top: viewport(root).scrollTop, height: viewport(root).scrollHeight, bottom: bottomDistance(root), tailTop: tail.top, tailBottom: tail.bottom });
      }
    };
    resolveDetail();
    await inspectPresentation();
    select(root, 'peer');
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="peer-message"]')));
    select(root, 'target');
    await inspectPresentation();
    expect(exposed.length).toBeGreaterThan(0);
    expect(exposed.every(sample => sample.bottom <= 1), JSON.stringify(exposed)).toBe(true);
    expect(exposed.every(sample => Math.abs(sample.tailTop - exposed.at(-1)!.tailTop) <= 1
      && Math.abs(sample.tailBottom - exposed.at(-1)!.tailBottom) <= 1), JSON.stringify(exposed)).toBe(true);
  });

  it.each([2, 24])('positions %i settled full-body rows before every exposed frame on cold and cached navigation', async (count) => {
    const { root, resolveDetail, loadHistoryItem } = await fixture({ settled: true, fullText: true, count, delayedDetail: true });
    const inspectPresentation = async () => {
      const exposed: { top: number; height: number; bottom: number }[] = [];
      for (let frame = 0; frame < 24; frame++) {
        await afterPaint();
        if (preparing(root) || !root.querySelector('[data-flower-message-id="body-23"]')) continue;
        exposed.push({ top: viewport(root).scrollTop, height: viewport(root).scrollHeight, bottom: bottomDistance(root) });
      }
      expect(exposed.length).toBeGreaterThan(0);
      expect(exposed.every(sample => sample.bottom <= 1), JSON.stringify(exposed)).toBe(true);
      expect(exposed[0].top).toBeGreaterThan(0);
    };
    resolveDetail();
    await inspectPresentation();
    expect(root.querySelector('[data-flower-turn-settled="true"]')).not.toBeNull();
    select(root, 'peer');
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="peer-message"]')));
    select(root, 'target');
    await inspectPresentation();
    expect(loadHistoryItem).not.toHaveBeenCalled();
    // Measured sections own layout skipping; preparation must not leave all
    // history laid out or restore independently estimated per-row geometry.
    const sections = [...root.querySelectorAll<HTMLElement>('[data-flower-history-section]')];
    expect(sections.length).toBeGreaterThan(0);
    expect(getComputedStyle(sections.at(-1)!).contentVisibility).toBe('visible');
    expect(sections.at(-1)!.style.containIntrinsicBlockSize).toBe('');
    if (count === 24) {
      await expect.poll(() => getComputedStyle(sections[0]).contentVisibility).toBe('auto');
      expect(sections[0].style.containIntrinsicBlockSize).not.toBe('');
    }
  });

  it('keeps delayed detail behind a stable loading surface until actual content can be positioned', async () => {
    const { root, resolveDetail, events } = await fixture({ delayedDetail: true });
    await waitFor(() => Boolean(root.querySelector('.flower-chat-notices .flower-thread-loading')));
    expect(preparing(root)).toBe(true);
    expect(events).not.toContain('target:content_presented');
    const loading = root.querySelector<HTMLElement>('.flower-chat-notices .flower-thread-loading');
    expect(loading).not.toBeNull();
    expect(root.querySelectorAll('.flower-thread-loading')).toHaveLength(1);
    expect(getComputedStyle(loading!).visibility).toBe('visible');
    const panel = root.querySelector('.flower-chat-notices')!.getBoundingClientRect();
    const bounds = viewport(root).getBoundingClientRect();
    expect(panel.top).toBeGreaterThanOrEqual(bounds.top);
    expect(panel.bottom).toBeLessThan(bounds.bottom);
    expect(getComputedStyle(root.querySelector('.flower-chat-notices')!).position).toBe('absolute');
    resolveDetail();
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="body-23"]')), 5000);
    expect(bottomDistance(root)).toBeLessThanOrEqual(1);
    expect(root.querySelector('.flower-thread-loading')).toBeNull();
  });

  it('shares one feedback deadline across detail and tail-body preparation', async () => {
    const timeout = vi.spyOn(window, 'setTimeout');
    try {
      const { root, resolveDetail, bodies, loadHistoryItem } = await fixture({ delayedDetail: true, delayedBodies: true });
      const feedbackTimers = () => timeout.mock.calls.filter(call => call[1] === 200);
      expect(feedbackTimers()).toHaveLength(1);
      expect(root.querySelector('.flower-thread-loading')).toBeNull();
      resolveDetail();
      await waitFor(() => loadHistoryItem.mock.calls.length === 2);
      expect(feedbackTimers()).toHaveLength(1);
      await waitFor(() => Boolean(root.querySelector('.flower-chat-notices .flower-thread-loading')));
      expect(preparing(root)).toBe(true);
      expect(root.querySelectorAll('.flower-thread-loading')).toHaveLength(1);
      for (const [id, body] of bodies) body.resolve(fullBody(id));
      await waitFor(() => !preparing(root));
      expect(root.querySelector('.flower-thread-loading')).toBeNull();
      expect(bottomDistance(root)).toBeLessThanOrEqual(1);
    } finally {
      timeout.mockRestore();
    }
  });

  it('prioritizes destination tail bodies and exposes complete text only after positioning', async () => {
    const { root, bodies, loadHistoryItem, events } = await fixture({ delayedBodies: true });
    await waitFor(() => loadHistoryItem.mock.calls.length >= 2);
    expect(loadHistoryItem.mock.calls.slice(0, 2).map(call => call[1])).toEqual(['body-23', 'body-22']);
    expect(preparing(root)).toBe(true);
    expect(events).not.toContain('target:content_presented');
    expect(getComputedStyle(root.querySelector('.flower-transcript-stack')!).visibility).toBe('hidden');
    for (const [id, body] of bodies) body.resolve(fullBody(id));
    await waitFor(() => !preparing(root), 5000);
    expect(bottomDistance(root)).toBeLessThanOrEqual(1);
    expect(root.querySelector('[data-flower-message-id="body-23"] .flower-history-text-loading')).toBeNull();
    expect(loadHistoryItem).toHaveBeenCalledTimes(2);
    await waitFor(() => events.includes('target:content_presented'));
    // Observe subsequent rendering opportunities, including the observer's
    // delayed notifications; no hidden overscan work may start after reveal.
    for (let frame = 0; frame < 6; frame++) {
      await afterPaint();
      expect(bottomDistance(root)).toBeLessThanOrEqual(1);
      expect(loadHistoryItem).toHaveBeenCalledTimes(2);
    }
  });

  it('does not expose an intermediate destination or reread cached bodies on warm navigation', async () => {
    const { root, loadHistoryItem } = await fixture();
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="body-23"]')));
    const count = loadHistoryItem.mock.calls.length;
    select(root, 'peer');
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="peer-message"]')));
    select(root, 'target');
    let sawTarget = false;
    for (let frame = 0; frame < 10; frame++) {
      await afterPaint();
      if (!root.querySelector('[data-flower-message-id="body-23"]')) continue;
      // A cached window still renews its observer interest. Only its first
      // exposed frame, not the hidden mounted DOM, is a presentation.
      if (preparing(root)) {
        expect(root.querySelector<HTMLElement>('[data-flower-message-id="body-23"]')!.checkVisibility({ visibilityProperty: true })).toBe(false);
        continue;
      }
      sawTarget = true;
      expect(root.querySelector('.flower-thread-preparing')).toBeNull();
      expect(bottomDistance(root)).toBeLessThanOrEqual(1);
    }
    expect(sawTarget).toBe(true);
    expect(loadHistoryItem).toHaveBeenCalledTimes(count);
  });

  it.each(['reselect', 'switch', 'read', 'wheel without movement', 'failure'] as const)('keeps delayed warm-entry ownership correct after %s', async action => {
    const { root, loadHistory, loadHistoryItem, delayNextRead, view } = await fixture({ fullText: true, count: 2 });
    await waitFor(() => !preparing(root));
    select(root, 'peer');
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="peer-message"]')));
    const pending = delayNextRead();
    const reads = loadHistory.mock.calls.length;
    select(root, 'target');
    await waitFor(() => loadHistory.mock.calls.length > reads && preparing(root));
    await pause(220);
    expect(root.querySelectorAll('.flower-chat-notices .flower-thread-loading')).toHaveLength(1);
    if (action === 'switch') {
      select(root, 'peer');
      await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="peer-message"]')));
      pending.resolve(view);
      await afterPaint();
      expect(root.querySelector('[data-flower-message-id="body-23"]')).toBeNull();
      select(root, 'target');
    } else if (action === 'reselect') {
      select(root, 'target');
      await afterPaint();
      expect(preparing(root)).toBe(true);
      pending.resolve(view);
    } else if (action === 'wheel without movement') {
      viewport(root).dispatchEvent(new WheelEvent('wheel', { deltaY: -0.05, bubbles: true }));
      await afterPaint();
      expect(preparing(root)).toBe(true);
      pending.resolve(view);
    } else if (action === 'read') {
      const node = viewport(root);
      expect(node.scrollTop).toBeGreaterThan(0);
      node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
      node.scrollTop = 0;
      node.dispatchEvent(new Event('scroll'));
      expect(preparing(root)).toBe(false);
      pending.resolve(view);
    } else {
      pending.reject(new Error('Synthetic warm refresh failure'));
      const retry = () => root.querySelector<HTMLButtonElement>('.flower-thread-sync-error .flower-failure-retry');
      await waitFor(() => Boolean(retry()));
      expect(preparing(root)).toBe(false);
      const details = root.querySelector<HTMLButtonElement>('.flower-thread-sync-error button[aria-expanded]')!;
      details.click();
      expect(details.getAttribute('aria-expanded')).toBe('true');
      expect(retry()!.textContent).toContain('Retry');
      retry()!.click();
    }
    await waitFor(() => !preparing(root) && !root.querySelector('.flower-thread-sync-error')
      && Boolean(root.querySelector('[data-flower-message-id="body-23"]')));
    for (let frame = 0; frame < 8; frame++) {
      await afterPaint();
      expect(root.querySelector('[data-flower-message-id="body-23"]')).not.toBeNull();
      if (action === 'read') expect(viewport(root).scrollTop).toBe(0);
      else expect(bottomDistance(root)).toBeLessThanOrEqual(1);
    }
    expect(root.querySelector('.flower-thread-loading')).toBeNull();
    expect(loadHistoryItem).not.toHaveBeenCalled();
  });

  it('cancels stale body preparation without moving or replacing the newly selected conversation', async () => {
    const { root, bodies, loadHistoryItem, events } = await fixture({ delayedBodies: true });
    await waitFor(() => loadHistoryItem.mock.calls.length === 2);
    select(root, 'peer');
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="peer-message"]')));
    expect(loadHistoryItem.mock.calls.every(call => call[2].aborted)).toBe(true);
    for (const [id, body] of bodies) body.resolve(fullBody(id));
    await afterPaint();
    expect(root.querySelector('[data-flower-message-id="body-23"]')).toBeNull();
    expect(events).not.toContain('target:content_presented');
    expect(viewport(root).scrollTop).toBe(0);
  });

  it('ignores a stale detail response after navigation supersedes its preparation', async () => {
    const { root, resolveDetail, events } = await fixture({ delayedDetail: true });
    select(root, 'peer');
    await waitFor(() => !preparing(root) && Boolean(root.querySelector('[data-flower-message-id="peer-message"]')));
    resolveDetail();
    await afterPaint();
    expect(preparing(root)).toBe(false);
    expect(root.querySelector('[data-flower-message-id="body-23"]')).toBeNull();
    expect(events).not.toContain('target:content_presented');
  });

  it('restarts canceled preparation when the same conversation is selected again', async () => {
    const { root, bodies, loadHistoryItem } = await fixture({ delayedBodies: true });
    await waitFor(() => loadHistoryItem.mock.calls.length === 2);
    const previous = [...bodies.values()];
    select(root, 'target');
    await waitFor(() => loadHistoryItem.mock.calls.slice(0, 2).every(call => call[2].aborted));
    // A transport which ignores abort keeps its physical slots until settled.
    expect(loadHistoryItem).toHaveBeenCalledTimes(2);
    previous.forEach((body, index) => body.resolve(fullBody(loadHistoryItem.mock.calls[index][1])));
    await waitFor(() => loadHistoryItem.mock.calls.length === 4);
    expect(loadHistoryItem.mock.calls.slice(0, 2).every(call => call[2].aborted)).toBe(true);
    for (const [id, body] of bodies) body.resolve(fullBody(id));
    await waitFor(() => !preparing(root));
    await afterPaint();
    expect(bottomDistance(root)).toBeLessThanOrEqual(1);
    expect(loadHistoryItem).toHaveBeenCalledTimes(4);
  });

  it('lets explicit reading input leave preparation and never forces the reader back to latest', async () => {
    const { root, loadHistoryItem } = await fixture({ delayedBodies: true });
    await waitFor(() => loadHistoryItem.mock.calls.length === 2);
    const node = viewport(root);
    node.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
    node.scrollTop = 0;
    node.dispatchEvent(new Event('scroll'));
    expect(preparing(root)).toBe(false);
    for (let frame = 0; frame < 4; frame++) await afterPaint();
    expect(node.scrollTop).toBe(0);
    expect(loadHistoryItem.mock.calls.filter(call => !call[2].aborted).length).toBeLessThanOrEqual(2);
  });

  it('settles empty and failed detail into usable presentation instead of indefinite preparation', async () => {
    const empty = await fixture({ empty: true });
    await waitFor(() => !preparing(empty.root));
    expect(empty.loadHistoryItem).not.toHaveBeenCalled();
    expect(empty.root.querySelector('.flower-thread-empty')).not.toBeNull();
    const failed = await fixture({ failDetail: true });
    await waitFor(() => !preparing(failed.root));
    expect(failed.root.textContent).toContain('Conversation could not load');
    expect(failed.root.querySelector('.flower-error-actions button')).not.toBeNull();
  });

  it('does not confuse native programmatic scrolling with user input during preparation', async () => {
    const { root, bodies, loadHistoryItem } = await fixture({ delayedBodies: true });
    await waitFor(() => loadHistoryItem.mock.calls.length >= 2);
    const node = viewport(root);
    const scrolled = new Promise<boolean>(resolve => node.addEventListener('scroll', event => resolve(event.isTrusted), { once: true }));
    node.scrollTop = 0;
    expect(await scrolled).toBe(true);
    expect(preparing(root)).toBe(true);
    for (const [id, body] of bodies) body.resolve(fullBody(id));
    await waitFor(() => !preparing(root), 5000);
    expect(bottomDistance(root)).toBeLessThanOrEqual(1);
  });

  it('reveals local body failures with explicit retry and lets another selection supersede preparation', async () => {
    const failed = await fixture({ failBody: true });
    await waitFor(() => !preparing(failed.root) && Boolean(failed.root.querySelector('.flower-chat-notices .flower-history-navigation[role=alert]')), 5000);
    const retry = failed.root.querySelector<HTMLButtonElement>('.flower-chat-notices .flower-history-navigation button')!;
    expect(retry.textContent).toContain('Retry');
    const reads = failed.loadHistoryItem.mock.calls.length;
    retry.click();
    await waitFor(() => failed.loadHistoryItem.mock.calls.length > reads);
    expect(bottomDistance(failed.root)).toBeLessThanOrEqual(1);
    select(failed.root, 'peer');
    await waitFor(() => !preparing(failed.root) && Boolean(failed.root.querySelector('[data-flower-message-id="peer-message"]')));
    expect(preparing(failed.root)).toBe(false);
    expect(failed.root.querySelector('.flower-history-navigation')).toBeNull();
  });
});
