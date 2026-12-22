import '../index.css';
import './flower-feature.css';
import { commands, page, userEvent } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import type { FlowerHistoryRequest, FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView, FlowerTurnLaunchReceipt } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { flowerTurnAdmissionError } from '../../../../flower_ui/src/flowerTurnAdmission';
import type { ReadingNode, ReadingRequest } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const motionPreferences = commands as unknown as {
  emulateMediaPreferences: (preferences: { forcedColors?: 'active' | 'none'; reducedMotion?: 'reduce' | 'no-preference' }) => Promise<void>;
};

async function mountSendHistory(toolsFirst: boolean | 'compaction' | 'delayed' = false) {
  await page.viewport(1280, 900);
  const seed = thread({ thread_id: 'send-history', title: 'Send from history', messages: [] });
  const peer = thread({ thread_id: 'other-thread', title: 'Another conversation' });
  let awaitingTools = toolsFirst === 'delayed';
  const items: FlowerRuntimeCurrentItem[] = awaitingTools ? [0, 1].flatMap(index => [
    { id: 'question-' + index, ordinal: 327 + index * 2, kind: 'user' as const, turn_id: 'old-' + index, run_id: 'run-' + index, text: 'Earlier question' },
    { id: 'old-' + (328 + index), ordinal: 328 + index * 2, kind: 'assistant' as const, turn_id: 'old-' + index, run_id: 'run-' + index,
      text: 'A previous answer with several paragraphs.\n\n'.repeat(10) },
  ]) : Array.from({ length: 330 }, (_, index) => ({
    id: `old-${index}`, ordinal: index + 1, kind: 'assistant', turn_id: 'old-turn', run_id: 'old-run',
    text: `Earlier answer ${index}\n\nA paragraph retained while reading conversation history.`,
  }));
  let version = 1;
  let active = false;
  type Phase = 'running' | 'compacted' | 'resumed';
  let checkpoint: 'tools' | Phase | undefined = toolsFirst === 'compaction' ? 'tools' : undefined;
  let prose = '';
  let interest: FlowerHistoryRequest = {};
  const events: Array<FlowerLiveStreamEnvelope | Error> = [];
  let connections = 0;
  let wake: (() => void) | undefined;
  const push = (event: FlowerLiveStreamEnvelope) => { events.push(event); wake?.(); };
  const receipt = deferred<FlowerTurnLaunchReceipt>();
  let pendingRead: { hold: ReturnType<typeof deferred<void>>; kind: 'tail' | 'older' } | undefined;
  let nextError: unknown;
  const launch = vi.fn(async (_input: Parameters<ReturnType<typeof adapter>['launchTurn']>[0]) => receipt.promise);
  const published = () => {
    const current: Partial<FlowerRuntimeCurrentView> = { view_version: version, activity: active ? 'active' : 'idle',
      ...(active ? { turn_id: 'new-turn', run_id: 'new-run', run_progress: { phase: 'streaming' as const } } : {}),
      queue: [], interactions: [], turns: [], items: [],
    };
    const rows = items.map(item => publishedItem({ ...item, canonical_ordinal: item.ordinal }, toolsFirst === 'delayed' && item.kind === 'assistant'));
    if (active && toolsFirst && !awaitingTools) {
      const execution = { turn_id: 'new-turn', run_id: 'new-run', revision: 1, created_at: '2026-12-06T09:00:00Z' };
      const process: ReadingNode = { ...execution, key: { kind: 'process', id: execution.turn_id } };
      const tool = (id: string, status = 'success'): ReadingNode => ({ ...execution, key: { kind: 'item', id },
        tool: { name: 'terminal_exec', renderer: 'terminal', description: id, status } });
      const children = new Map<string, ReadingNode[]>();
      if (checkpoint) {
        const last = tool('third');
        const members: ReadingNode[] = [{ ...execution, key: { kind: 'sequence', id: 'batch' }, tool_count: 3, failure_count: 1,
          sequence_previews: checkpoint === 'tools' ? [{ ...last.tool!, item_id: last.key.id }] : undefined }];
        if (checkpoint !== 'tools') members.push({ ...execution, key: { kind: 'compaction', id: 'auto' }, revision: checkpoint === 'running' ? 1 : 2,
          compaction: checkpoint === 'running' ? { phase: 'start', status: 'running' } : { phase: 'complete', status: 'compacted', tokens_before: 200300, tokens_after_estimate: 50800 } });
        if (checkpoint === 'resumed') members.push(tool('resumed'));
        children.set('new-turn', members);
        children.set('batch', [tool('first'), tool('second', 'error'), last]);
      } else {
        children.set('new-turn', [{ ...execution, key: { kind: 'sequence', id: 'batch' }, tool_count: 5 },
          { ...execution, key: { kind: 'item', id: 'note' }, item: { kind: 'assistant', text: 'Checking the next file.', canonical_ordinal: 337 } }, tool('last')]);
        children.set('batch', Array.from({ length: 5 }, (_, index) => tool('check-' + index)));
      }
      const drafts: FlowerRuntimeCurrentItem[] = prose ? [{ kind: 'assistant', live: true, turn_id: 'new-turn', run_id: 'new-run',
        id: 'newest', ordinal: 339, text: prose }] : [];
      return publishedTranscript(seed, [...rows, process], Math.max(0, rows.length - 23), { current: { ...current, items: drafts }, children,
        leaf: checkpoint ?? 'leaf-admitted', turns: { 'new-turn': { run_id: 'new-run', started_at: execution.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } } });
    }
    return publishedTranscript(seed, rows, Math.max(0, rows.length - 24), { current, leaf: `leaf-${version}` });
  };
  const pause = async (kind: 'tail' | 'older') => {
    if (pendingRead?.kind === kind) {
      const { hold } = pendingRead; pendingRead = undefined;
      await hold.promise;
    }
  };
  const history = vi.fn(async (id: string, input: FlowerHistoryRequest, signal: AbortSignal) => {
    expect(input.reading_tail).toBe(true);
    if (id === peer.thread_id) return publishedTranscript(peer, [], 0).loadHistory(id, input, signal);
    if (nextError) { const error = nextError; nextError = undefined; throw error; }
    if (input.observer_id) interest = input;
    const response = published().loadHistory(id, input, signal);
    await pause('tail');
    return response;
  });
  const readPage = vi.fn(async (id: string, input: ReadingRequest, signal: AbortSignal) => {
    expect(input.limit).toBeLessThanOrEqual(40);
    const response = published().reading.page(id, input, signal);
    await pause(input.cursor || input.start_at ? 'older' : 'tail');
    return response;
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed, peer],
    loadHistory: history, reading: { ...published().reading, page: readPage }, launchTurn: launch, resolveStorageGeneration: async () => 'a'.repeat(32),
    releaseHistory: async () => undefined,
    loadThread: async () => { throw new Error('Use bounded history'); },
    async *connectLiveStream({ signal }) {
      connections++;
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'send-observer', summaries: [seed, peer] };
      const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
      try { while (!signal.aborted) {
        const event = events.shift();
        if (event instanceof Error) throw event;
        if (event) yield event; else await new Promise<void>(resolve => { wake = resolve; });
      } }
      finally { signal.removeEventListener('abort', abort); }
    },
  }, { focusThreadRequest: { request_id: 'open-send-history', thread_id: seed.thread_id } });
  root.style.height = '780px';
  const viewport = () => root.querySelector<HTMLDivElement>('.flower-chat-transcript')!;
  await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="old-329"]')) && viewport()?.dataset.flowerTailPreparing !== 'true', 3000);
  const scroll = (top: number, direction: number) => {
    viewport().dispatchEvent(new WheelEvent('wheel', { deltaY: direction, bubbles: true }));
    viewport().scrollTop = top;
    viewport().dispatchEvent(new Event('scroll'));
  };
  const publish = async () => {
    const { current: view } = await published().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(3000));
    push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: interest.reading_revision, current: view, window: view.window });
  };
  const acknowledge = () => receipt.resolve({ client_request_id: launch.mock.calls[0][0].client_request_id, thread_id: seed.thread_id });
  return { root, viewport, history, readPage, launch, scroll, publish, acknowledge, interest: () => interest, connections: () => connections,
    advance: async (phase: Phase) => { version++; checkpoint = phase; await publish(); },
    disconnect: () => { events.push(Object.assign(new Error('Connection lost'), { code: 'transport' })); wake?.(); },
    startTools: async () => { version++; awaitingTools = false; await publish(); },
    streamParagraphs: async (count: number) => {
      version++;
      prose = Array.from({ length: count }, (_, i) => 'Output paragraph ' + i).join('\n\n');
      await publish();
      await waitFor(() => !!viewport().textContent?.includes('Output paragraph ' + (count - 1)), 3000);
    },
    publishTool: () => {
      version++;
      items.push({ id: 'new-tool', ordinal: items.length + 1, kind: 'tool', turn_id: 'new-turn', run_id: 'new-run',
        activity: { item_id: 'new-tool', tool_id: 'new-tool', kind: 'tool', tool_name: 'terminal_exec', status: 'running',
          severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: { label: 'Inspect the workspace', renderer: 'terminal', payload: { command: 'pwd' } } } });
      publish();
    },
    pauseNextRead: (kind: 'tail' | 'older') => {
      const hold = deferred<void>(); pendingRead = { hold, kind }; return hold;
    },
    failNextRead: () => { nextError = { code: 'transport' }; },
    reject: (kind: 'unknown' | 'rejected' = 'unknown') => receipt.reject(flowerTurnAdmissionError(kind, new Error('Send was not confirmed'))),
    shorten: () => {
      const style = document.createElement('style');
      style.textContent = '[data-flower-reading-node]:has([data-flower-message-id^="old-"]) { display: none !important; }'; root.append(style);
    },
    browse: async () => {
      scroll(0, -400);
      await waitFor(() => readPage.mock.calls.some(([, input]) => input.direction === 'before' && Boolean(input.cursor)), 3000);
      await waitFor(() => root.querySelector('[data-flower-message-id="old-305"]') !== null, 3000);
    },
    send: async () => {
      const editor = root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
      editor.value = 'continue'; editor.dispatchEvent(new Event('input', { bubbles: true }));
      root.querySelector<HTMLButtonElement>('[data-flower-primary-action="send"]')!.click();
      await waitFor(() => launch.mock.calls.length === 1, 3000);
    },
    admit: (liveFirst = false, completed = false, ack = true) => {
      const input = launch.mock.calls[0][0];
      active = !completed; version++;
      items.push({ id: `user:${input.client_request_id}`, ordinal: 331,
        kind: 'user', turn_id: 'new-turn', run_id: 'new-run', text: input.prompt });
      if (!toolsFirst) items.push({ id: 'new-answer', ordinal: 332, kind: 'assistant', turn_id: 'new-turn', run_id: 'new-run',
        text: 'New execution output.\n\n' + 'A new paragraph to follow automatically.\n\n'.repeat(24), live: !completed });
      if (liveFirst) publish();
      if (ack) acknowledge();
    },
    grow: () => { version++; items.push({ id: 'next-answer', ordinal: items.length + 1, kind: 'assistant', turn_id: 'new-turn', run_id: 'new-run', text: 'Subsequent output.\n\n'.repeat(16), live: true }); publish(); },
  };
}

it.each(['idle', 'lost release', 'resize', 'zoomed resize', 'touch', 'key consumed', 'old selection', 'read', 'swipe'] as const)(
  'follows delayed tools and the answer after a separately published user row (%s)', async mode => {
    const f = await mountSendHistory('delayed');
    const resize = mode === 'resize' || mode === 'zoomed resize';
    if (mode === 'zoomed resize') f.root.style.zoom = '0.8';
    const view = f.viewport();
    const gap = () => view.scrollHeight - view.clientHeight - view.scrollTop;
    const latest = () => !!f.root.querySelector('[data-flower-scroll-to-latest]');
    const follow = () => waitFor(() => Math.abs(gap()) <= 1 && !latest(), 3000);
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const editor = f.root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    await userEvent.click(editor); await userEvent.fill(editor, 'Next question');
    if (mode === 'old selection') {
      const button = f.root.querySelector<HTMLButtonElement>('[data-flower-primary-action="send"]')!;
      button.focus();
      document.getSelection()!.selectAllChildren(view.querySelector('[data-flower-message-id="old-329"] p')!);
      await frame(); await frame();
      expect(document.getSelection()!.isCollapsed).toBe(false);
    }
    await userEvent.keyboard('{Enter}');
    await waitFor(() => f.launch.mock.calls.length === 1, 3000);
    f.admit();
    await waitFor(() => !!view.querySelector('[data-flower-message-id^="user:"]'), 3000);
    await follow();
    const question = [...view.querySelectorAll('.flower-message-row-user')].at(-1)!;
    expect(question.getBoundingClientRect().bottom).toBeLessThanOrEqual(view.getBoundingClientRect().bottom + 1);
    expect(view.querySelector('.flower-turn-summary-button')).toBeNull();
    const sentTop = view.scrollTop;
    if (mode === 'lost release' || resize) {
      // Model a native release consumed before document capture, and an
      // animated multiline composer shrinking during a stationary press.
      let pressed = false;
      if (resize) {
        await userEvent.fill(editor, 'Next draft\nsecond line\nthird line');
        await waitFor(() => view.scrollTop > sentTop + 35, 3000);
        await follow();
      }
      view.addEventListener('pointerdown', event => {
        pressed = event.isTrusted && event.target === view;
        if (resize) {
          editor.value = '';
          editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
        }
      }, { once: true });
      const consume = (event: Event) => { if (mode === 'lost release') event.stopImmediatePropagation(); };
      window.addEventListener('pointerup', consume, true); window.addEventListener('click', consume, true);
      try { await userEvent.click(view, { position: { x: 8, y: 200 }, delay: 130 }); }
      finally { window.removeEventListener('pointerup', consume, true); window.removeEventListener('click', consume, true); }
      expect(pressed).toBe(true);
    } else if (mode === 'read' || mode === 'key consumed') {
      view.focus();
      const consume = (event: Event) => event.preventDefault();
      if (mode === 'key consumed') window.addEventListener('keydown', consume, { once: true });
      try { await userEvent.keyboard('{ArrowUp}'); }
      finally { window.removeEventListener('keydown', consume); }
    } else if (mode === 'touch' || mode === 'swipe') {
      const init = { pointerId: 3, button: 0, pointerType: 'touch', isPrimary: true, bubbles: true, clientY: 210 };
      view.dispatchEvent(new PointerEvent('pointerdown', init));
      view.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [new Touch({ identifier: 1, clientY: 211, target: view })] }));
      if (mode === 'swipe') { view.scrollTop -= 40; view.dispatchEvent(new Event('scroll')); }
      view.dispatchEvent(new PointerEvent('pointerup', init));
    }
    const reading = mode === 'read' || mode === 'swipe';
    if (reading) await waitFor(() => latest() && view.scrollTop < sentTop - 10, 3000);
    await frame(); await frame();
    await f.startTools();
    await waitFor(() => !!view.querySelector('.flower-turn-summary-button'), 3000);
    if (!reading) {
      await follow();
      expect(view.querySelector('.flower-turn-summary-button')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(view.getBoundingClientRect().bottom + 1);
    }
    await f.streamParagraphs(22);
    if (reading) {
      await waitFor(() => gap() > 200 && latest(), 3000);
      expect(view.scrollTop).toBeLessThan(sentTop);
      await userEvent.click(f.root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]')!);
    }
    await follow();
    const last = [...view.querySelectorAll('p')].find(row => row.textContent === 'Output paragraph 21')!;
    const bounds = last.getBoundingClientRect();
    expect(bounds.top).toBeGreaterThanOrEqual(view.getBoundingClientRect().top);
    expect(bounds.bottom).toBeLessThanOrEqual(view.getBoundingClientRect().bottom + 1);
  }, 15000,
);

it.each(['prefetch', 'switch', 'full'] as const)('keeps new output when sending with a full history window (%s)', async mode => {
  const f = await mountSendHistory();
  const viewport = f.viewport();
  const change = async (id: string) => {
    await userEvent.click(f.root.querySelector<HTMLButtonElement>('[data-thread-id="' + id + '"] button')!);
    await waitFor(() => f.root.querySelector('main')?.dataset.flowerSelectedThreadId === id, 3000);
  };
  const boundary = () => viewport.querySelector('[data-flower-reading-boundary="after"]');
  await f.browse();
  // Fill the bounded reader until it has evicted its original tail.
  for (let i = 0; i < 5 && !boundary(); i++) {
    await waitFor(() => viewport.scrollTop > 100, 3000);
    const reads = f.readPage.mock.calls.length;
    f.scroll(0, -100);
    await waitFor(() => f.readPage.mock.calls.length > reads && viewport.scrollTop > 100, 3000);
  }
  const marker = boundary()!;
  expect(marker).toBeTruthy();
  if (mode === 'full') {
    f.scroll(viewport.scrollHeight, 16000);
    await waitFor(() => !boundary() && !!viewport.querySelector('[data-flower-message-id="old-329"]'), 3000);
    f.scroll(viewport.scrollTop - 5200, -5200);
    await f.send(); f.admit(true);
  } else {
    const editor = f.root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    const full = viewport.clientHeight;
    await userEvent.click(editor); await userEvent.fill(editor, 'next line\n'.repeat(20));
    await waitFor(() => viewport.clientHeight < full - 70, 3000);
    const distance = () => marker.getBoundingClientRect().top - viewport.getBoundingClientRect().bottom;
    const offset = mode === 'switch' ? 610 : 350;
    f.scroll(viewport.scrollTop + distance() - offset, 300);
    await waitFor(() => Math.abs(distance() - offset) < 30, 3000);
    const hold = f.pauseNextRead('tail');
    const first = f.readPage.mock.calls.length;
    try {
      await userEvent.keyboard('{Enter}');
      await waitFor(() => f.launch.mock.calls.length === 1 && f.readPage.mock.calls.length > first, 3000);
      await waitFor(() => viewport.clientHeight >= full - 10, 3000);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const [, request, signal] = f.readPage.mock.calls[first];
      expect(request.direction).toBe('before');
      expect(request.cursor ?? request.start_at).toBeUndefined();
      expect(signal.aborted).toBe(false);
      if (mode === 'switch') await change('other-thread');
      f.admit(mode !== 'switch');
    } finally { hold.resolve(); }
    if (mode === 'switch') await change('send-history');
  }
  const active = f.viewport();
  await waitFor(() => !!active.querySelector('[data-flower-message-id="new-answer"]'), 3000);
  f.grow();
  await waitFor(() => !!active.querySelector('[data-flower-message-id="next-answer"]')
    && Math.abs(active.scrollHeight - active.clientHeight - active.scrollTop) <= 1, 3000);
  expect(f.root.querySelector('[data-flower-scroll-to-latest]')).toBeNull();
  expect(f.launch).toHaveBeenCalledTimes(1);
}, 15000);

it.each(['unattended', 'away', 'noise', 'press', 'expanded', 'read', 'return'])('keeps the reading destination across compaction and thread switches (%s)', async mode => {
  const f = await mountSendHistory('compaction');
  const view = f.viewport;
  const gap = () => view().scrollHeight - view().clientHeight - view().scrollTop;
  const latest = () => !!f.root.querySelector('[data-flower-scroll-to-latest]');
  const change = async (id: string) => {
    await userEvent.click(f.root.querySelector<HTMLButtonElement>('[data-thread-id="' + id + '"] button')!);
    await waitFor(() => f.root.querySelector('main')?.dataset.flowerSelectedThreadId === id, 3000);
  };
  const back = async () => { await change('other-thread'); await change('send-history'); };
  const follow = () => waitFor(() => Math.abs(gap()) <= 1 && !latest(), 3000);
  const expectVisible = (element: Element) => {
    const row = element.getBoundingClientRect(), bounds = view().getBoundingClientRect();
    expect(row.height).toBeGreaterThan(0);
    expect(row.top).toBeGreaterThanOrEqual(bounds.top - 1);
    expect(row.bottom).toBeLessThanOrEqual(bounds.bottom + 1);
  };
  const divider = (state: string) => waitFor(() => !!view().querySelector('[data-flower-compaction-status="' + state + '"]'), 3000);
  await f.send(); f.admit();
  const turn = () => view().querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
  await waitFor(() => !!turn() && gap() <= 1, 3000);
  if (mode === 'noise' || mode === 'press' || mode === 'expanded') {
    await userEvent.click(turn());
    await waitFor(() => !!view().querySelector('[data-flower-activity-item-id="third"]'), 3000);
    await waitFor(() => !view().querySelector('[data-motion="opening"]'), 3000);
    // Sample only after the last rounded pixel of the opening motion.
    await waitFor(() => gap() === 0 && !latest(), 3000);
  }
  const top = view().scrollTop;
  // Sample the position while the tool rows become a sequence and divider,
  // before the next layout and scroll callbacks.
  let during: number | undefined;
  const observe = new MutationObserver(() => {
    if (!view().querySelector('[data-flower-compaction-status="compacting"]')) return;
    observe.disconnect();
    during = view().scrollTop;
    view().dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaX: 40, deltaY: -0.05 }));
  });
  if (mode === 'noise') observe.observe(view(), { childList: true, subtree: true });
  if (mode === 'read' || mode === 'return') f.scroll(view().scrollTop - 180, -180);
  if (mode === 'return') f.scroll(view().scrollHeight, 500);
  try {
    if (mode === 'press') {
      let pressed = false;
      view().addEventListener('pointerdown', event => {
        pressed = event.isTrusted && event.target === view();
        void f.advance('running');
      }, { once: true });
      await userEvent.click(view(), { position: { x: 8, y: 25 }, delay: 100 });
      expect(pressed).toBe(true);
    } else await f.advance('running');
    await divider('compacting');
  }
  finally { observe.disconnect(); }
  if (mode === 'noise') expect(during).toBe(top);
  // Navigate without first requiring the outgoing reader to settle.
  await back();
  await divider('compacting');
  if (mode === 'away') {
    await change('other-thread');
    await f.advance('compacted');
    await change('send-history');
  } else {
    await f.advance('compacted');
    await divider('compacted');
    await back();
  }
  await divider('compacted');
  await f.advance('resumed');
  const resumed = () => view().querySelector('[data-flower-activity-item-id="resumed"]');
  await waitFor(() => !!resumed(), 3000);
  if (mode !== 'read') { await follow(); expectVisible(resumed()!); }
  await f.streamParagraphs(20);
  if (mode === 'read') {
    await waitFor(() => gap() > 180 && latest(), 3000);
    await userEvent.click(f.root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]')!);
  }
  await follow();
  const last = [...view().querySelectorAll('p')].find(row => row.textContent === 'Output paragraph 19')!;
  expectVisible(last);
  expect(f.launch).toHaveBeenCalledTimes(1);
}, 15000);

it('animates a newly submitted message without animating loaded history', async () => {
  const fixture = await mountSendHistory();
  expect(fixture.root.querySelectorAll('[data-flower-message-arrival]')).toHaveLength(0);
  await fixture.send();
  const messageID = `user:${fixture.launch.mock.calls[0][0].client_request_id}`;
  await waitFor(() => Boolean(fixture.root.querySelector(`[data-flower-message-id="${messageID}"][data-flower-message-arrival]`)), 3000);
  const arrivingMessage = fixture.root.querySelector<HTMLElement>(`[data-flower-message-id="${messageID}"]`)!;
  const bubble = arrivingMessage.querySelector<HTMLElement>('.flower-message-bubble-user')!;
  expect(getComputedStyle(arrivingMessage).animationName).toBe('none');
  const style = getComputedStyle(bubble);
  expect(style.animationName).toBe('flower-message-arrival');
  expect(style.animationDuration).toBe('0.16s');
  expect(style.transform).toBe('none');
  expect(Number(style.opacity)).toBeGreaterThanOrEqual(0.88);
  await waitFor(() => !arrivingMessage.hasAttribute('data-flower-message-arrival'));
  expect(arrivingMessage.isConnected).toBe(true);
  expect(getComputedStyle(bubble).opacity).toBe('1');
  expect(getComputedStyle(bubble).transform).toBe('none');
});

it('respects reduced motion for newly submitted messages', async () => {
  await motionPreferences.emulateMediaPreferences({ reducedMotion: 'reduce' });
  try {
    const fixture = await mountSendHistory();
    await fixture.send();
    const messageID = `user:${fixture.launch.mock.calls[0][0].client_request_id}`;
    await waitFor(() => Boolean(fixture.root.querySelector(`[data-flower-message-id="${messageID}"][data-flower-message-arrival]`)), 3000);
    const arrivingMessage = fixture.root.querySelector<HTMLElement>(`[data-flower-message-id="${messageID}"]`)!;
    expect(getComputedStyle(arrivingMessage.querySelector('.flower-message-bubble-user')!).animationName).toBe('none');
    expect(fixture.viewport().scrollHeight - fixture.viewport().clientHeight - fixture.viewport().scrollTop).toBeLessThanOrEqual(1);
  } finally {
    await motionPreferences.emulateMediaPreferences({ reducedMotion: 'no-preference' });
  }
});

it('keeps forced-color messages static when they arrive', async () => {
  await motionPreferences.emulateMediaPreferences({ forcedColors: 'active' });
  try {
    const fixture = await mountSendHistory();
    await fixture.send();
    const messageID = `user:${fixture.launch.mock.calls[0][0].client_request_id}`;
    await waitFor(() => Boolean(fixture.root.querySelector(`[data-flower-message-id="${messageID}"][data-flower-message-arrival]`)), 3000);
    const arrivingMessage = fixture.root.querySelector<HTMLElement>(`[data-flower-message-id="${messageID}"]`)!;
    expect(getComputedStyle(arrivingMessage.querySelector('.flower-message-bubble-user')!).animationName).toBe('none');
    expect(fixture.viewport().scrollHeight - fixture.viewport().clientHeight - fixture.viewport().scrollTop).toBeLessThanOrEqual(1);
  } finally {
    await motionPreferences.emulateMediaPreferences({ forcedColors: 'none' });
  }
});

it.each(['history', 'latest', 'short', 'completed', 'live-first'] as const)('follows new messages after sending from %s without any scroll input', async scenario => {
  const fixture = await mountSendHistory();
  if (scenario !== 'latest') await fixture.browse();
  if (scenario === 'short') {
    fixture.shorten();
    // Leave both boundaries visible across observer deliveries before send.
    await waitFor(() => fixture.readPage.mock.calls.length >= 3, 3000);
    const reads = fixture.readPage.mock.calls.length;
    for (let frame = 0; frame < 12; frame++) await new Promise(requestAnimationFrame);
    expect(fixture.readPage.mock.calls.length - reads).toBeLessThanOrEqual(1);
    expect(fixture.viewport().querySelector('[data-flower-reading-boundary="after"]')).toBeNull();
  }
  const reads = fixture.history.mock.calls.length;
  await fixture.send();
  if (scenario === 'live-first') await waitFor(() => !fixture.interest().item_ids && !fixture.interest().anchor_id, 3000);
  fixture.admit(scenario === 'live-first', scenario === 'completed', scenario !== 'live-first');
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="new-answer"]')), 3000);
  await waitFor(() => fixture.viewport().scrollHeight - fixture.viewport().scrollTop - fixture.viewport().clientHeight <= 2, 3000);
  expect(fixture.root.textContent).not.toContain('Received, syncing');
  expect(fixture.root.querySelectorAll('[data-flower-pending-message]')).toHaveLength(0);
  expect(fixture.interest().item_ids).toBeUndefined();
  expect(fixture.interest().anchor_id).toBeUndefined();
  if (scenario === 'completed') {
    expect(fixture.root.querySelector('[data-flower-progress-run-id="new-run"]')).toBeNull();
    expect(fixture.launch).toHaveBeenCalledTimes(1);
    return;
  }
  if (scenario === 'live-first') fixture.acknowledge();
  fixture.publishTool();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-activity-item-id="new-tool"]')), 3000);
  fixture.grow();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="next-answer"]')), 3000);
  await waitFor(() => fixture.viewport().scrollHeight - fixture.viewport().scrollTop - fixture.viewport().clientHeight <= 2, 3000);
  expect(fixture.launch).toHaveBeenCalledTimes(1);
  expect(fixture.history.mock.calls.length - reads).toBeLessThanOrEqual(2);
});

it('refreshes after admission when the pre-admission latest response arrives late', async () => {
  const fixture = await mountSendHistory();
  await fixture.browse();
  const hold = fixture.pauseNextRead('tail');
  await fixture.send();
  await waitFor(() => !fixture.interest().item_ids, 3000);
  fixture.admit();
  hold.resolve();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="new-answer"]')), 3000);
  await waitFor(() => fixture.viewport().scrollHeight - fixture.viewport().scrollTop - fixture.viewport().clientHeight <= 2, 3000);
  expect(fixture.root.textContent).not.toContain('Received, syncing');
  expect(fixture.launch).toHaveBeenCalledTimes(1);
});

it('supersedes a historical page still in flight when sending', async () => {
  const fixture = await mountSendHistory();
  const hold = fixture.pauseNextRead('older');
  fixture.scroll(0, -400);
  await waitFor(() => fixture.readPage.mock.calls.some(([, input]) => Boolean(input.cursor)), 3000);
  await fixture.send(); fixture.admit();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="new-answer"]')), 3000);
  hold.resolve();
  fixture.grow();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="next-answer"]')), 3000);
  await waitFor(() => fixture.viewport().scrollHeight - fixture.viewport().scrollTop - fixture.viewport().clientHeight <= 2, 3000);
  expect(fixture.interest().anchor_id).toBeUndefined();
});

it('keeps a later reading position through send confirmation and subsequent output', async () => {
  const fixture = await mountSendHistory();
  await fixture.browse(); await fixture.send();
  await waitFor(() => !fixture.interest().item_ids, 3000);
  await waitFor(() => fixture.viewport().scrollHeight - fixture.viewport().scrollTop - fixture.viewport().clientHeight <= 2, 3000);
  fixture.scroll(fixture.viewport().scrollTop - 450, -450);
  const editor = fixture.root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  editor.value = 'Keep my newer draft'; editor.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const bounds = fixture.viewport().getBoundingClientRect();
  const anchor = [...fixture.viewport().querySelectorAll<HTMLElement>('[data-flower-message-id]')]
    .find(element => element.getBoundingClientRect().top >= bounds.top && element.getBoundingClientRect().top < bounds.bottom)!;
  const top = anchor.getBoundingClientRect().top;
  fixture.admit();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="new-answer"]')), 3000);
  fixture.grow();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="next-answer"]')), 3000);
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(anchor.isConnected).toBe(true);
  expect(Math.abs(anchor.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  expect(editor.value).toBe('Keep my newer draft');
  expect(fixture.root.querySelector('[data-flower-scroll-to-latest]')).not.toBeNull();
});

it('preserves a selected historical paragraph when the latest read finishes after user input', async () => {
  const fixture = await mountSendHistory();
  await fixture.browse();
  const hold = fixture.pauseNextRead('tail');
  await fixture.send();
  fixture.scroll(1600, -100);
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const bounds = fixture.viewport().getBoundingClientRect();
  const anchor = [...fixture.viewport().querySelectorAll<HTMLElement>('[data-flower-message-id]')]
    .find(element => element.getBoundingClientRect().top >= bounds.top && element.getBoundingClientRect().top < bounds.bottom)!;
  const selection = document.getSelection()!;
  const range = document.createRange(); range.selectNodeContents(anchor); selection.removeAllRanges(); selection.addRange(range);
  const text = selection.toString();
  const top = anchor.getBoundingClientRect().top;
  fixture.admit(); hold.resolve();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-scroll-to-latest]')), 3000);
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(anchor.isConnected).toBe(true);
  expect(selection.toString()).toBe(text);
  expect(Math.abs(anchor.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  expect(fixture.root.querySelector('[data-flower-scroll-to-latest]')).not.toBeNull();
  selection.removeAllRanges();
  fixture.root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]')!.click();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="new-answer"]')), 3000);
  await waitFor(() => fixture.viewport().scrollHeight - fixture.viewport().scrollTop - fixture.viewport().clientHeight <= 2, 3000);
  expect(fixture.root.textContent).not.toContain('Received, syncing');
  expect(fixture.launch).toHaveBeenCalledTimes(1);
});

it('does not select the sending thread again when its receipt arrives after navigation', async () => {
  const fixture = await mountSendHistory();
  await fixture.browse(); await fixture.send();
  fixture.root.querySelector<HTMLButtonElement>('[data-thread-id="other-thread"] button')!.click();
  await waitFor(() => fixture.root.querySelector('main')?.dataset.flowerSelectedThreadId === 'other-thread', 3000);
  fixture.admit();
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(fixture.root.querySelector('main')?.dataset.flowerSelectedThreadId).toBe('other-thread');
  expect(fixture.root.querySelector('[data-flower-message-id="new-answer"]')).toBeNull();
  expect(fixture.launch).toHaveBeenCalledTimes(1);
});

it('recovers a latest-window transport failure without sending again', async () => {
  const fixture = await mountSendHistory();
  await fixture.browse(); fixture.failNextRead();
  await fixture.send(); fixture.admit();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="new-answer"]')), 3000);
  await waitFor(() => fixture.viewport().scrollHeight - fixture.viewport().scrollTop - fixture.viewport().clientHeight <= 2, 3000);
  expect(fixture.root.textContent).not.toContain('Received, syncing');
  expect(fixture.launch).toHaveBeenCalledTimes(1);
});

it('keeps an unknown send visible without replaying it during latest-window recovery', async () => {
  const fixture = await mountSendHistory();
  await fixture.browse(); await fixture.send(); fixture.reject();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-transport-delivery="unknown"]')), 3000);
  expect(fixture.root.querySelector('[data-flower-pending-message]')?.textContent).toContain('continue');
  expect(fixture.launch).toHaveBeenCalledTimes(1);
});

it('keeps canonical confirmation when its delayed HTTP request fails', async () => {
  const fixture = await mountSendHistory();
  await fixture.browse(); await fixture.send();
  await waitFor(() => !fixture.interest().item_ids && !fixture.interest().anchor_id, 3000);
  fixture.admit(true, false, false);
  await waitFor(() => fixture.root.querySelector('[data-flower-pending-message]') === null, 3000);
  fixture.reject();
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(fixture.root.querySelector('[data-flower-transport-delivery]')).toBeNull();
  expect(fixture.root.querySelector('[data-flower-message-id="new-answer"]')).not.toBeNull();
  expect(fixture.launch).toHaveBeenCalledTimes(1);
});

it('retains a rejected submitted message without pretending that the thread is running', async () => {
  const fixture = await mountSendHistory();
  await fixture.browse(); await fixture.send(); fixture.reject('rejected');
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-transport-delivery="failed"]')), 3000);
  expect(fixture.root.querySelector('[data-flower-pending-message]')?.textContent).toContain('continue');
  expect(fixture.root.querySelector('[data-flower-progress-run-id="new-run"]')).toBeNull();
  expect(fixture.launch).toHaveBeenCalledTimes(1);
});

it('restores the latest interest after a transport disconnect without replaying the send', async () => {
  const fixture = await mountSendHistory();
  await fixture.browse(); await fixture.send(); fixture.admit();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="new-answer"]')), 3000);
  const reads = fixture.history.mock.calls.length;
  fixture.disconnect();
  await waitFor(() => fixture.connections() === 2 && fixture.history.mock.calls.length > reads, 5000);
  expect(fixture.interest().item_ids).toBeUndefined();
  expect(fixture.interest().anchor_id).toBeUndefined();
  fixture.grow();
  await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="next-answer"]')), 3000);
  await waitFor(() => fixture.viewport().scrollHeight - fixture.viewport().scrollTop - fixture.viewport().clientHeight <= 2, 3000);
  expect(fixture.launch).toHaveBeenCalledTimes(1);
});

it.each(['switch with open group', 'nested tools', 'reopen turn', 'leave tools open', 'return while open', 'read then switch'])(
  'keeps the sending reader in control across %s and subsequent output', async action => {
    const f = await mountSendHistory(true);
    const view = f.viewport;
    let reading: { id: string; top: number } | undefined;
    const turn = () => view().querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    const tools = () => view().querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    const gap = () => view().scrollHeight - view().clientHeight - view().scrollTop;
    const follow = () => waitFor(() => Math.abs(gap()) <= 1 && !view().parentElement?.querySelector('[data-flower-scroll-to-latest]'), 3000);
    const switchTo = async (id: string) => {
      await userEvent.click(f.root.querySelector<HTMLButtonElement>('[data-thread-id="' + id + '"] button')!);
      await waitFor(() => f.root.querySelector('main')?.dataset.flowerSelectedThreadId === id, 3000);
    };
    const toggle = async (button: HTMLButtonElement) => {
      const opening = button.getAttribute('aria-expanded') !== 'true';
      await userEvent.click(button);
      await waitFor(() => button.getAttribute('aria-expanded') === String(opening), 3000);
      const body = document.getElementById(button.getAttribute('aria-controls') ?? '');
      if (body) await waitFor(() => !body.isConnected || !['opening', 'closing'].includes(body.dataset.motion ?? ''), 3000);
    };
    await f.send(); f.admit();
    await waitFor(() => Boolean(tools()), 3000);
    await follow();
    if (action === 'reopen turn') {
      await toggle(turn()); await toggle(turn());
    } else {
      await toggle(tools());
      if (action === 'nested tools') {
        const inner = view().querySelector<HTMLButtonElement>('.flower-tool-sequence-body [data-flower-disclosure-trigger], .flower-tool-sequence-node [data-flower-activity-item-id] button[data-flower-disclosure-trigger]')!;
        await toggle(inner); await toggle(inner);
      }
      if (action.includes('switch')) {
        if (action === 'read then switch') {
          f.scroll(view().scrollTop - 260, -260);
          const bounds = view().getBoundingClientRect();
          const message = [...view().querySelectorAll<HTMLElement>('[data-flower-message-id]')].find(row => {
            const rect = row.getBoundingClientRect();
            return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom;
          })!;
          reading = { id: message.dataset.flowerMessageId!, top: message.getBoundingClientRect().top - bounds.top };
        }
        await switchTo('other-thread'); await switchTo('send-history');
        await waitFor(() => tools()?.getAttribute('aria-expanded') === 'true', 3000);
      }
      if (action === 'return while open') f.scroll(view().scrollHeight, 1000);
      if (action === 'nested tools' || action === 'switch with open group') await toggle(tools());
    }
    for (const count of [18, 38]) {
      await f.streamParagraphs(count);
      if (action === 'read then switch' && count === 18) {
        await waitFor(() => !!view().parentElement?.querySelector('[data-flower-scroll-to-latest]'), 3000);
        expect(gap()).toBeGreaterThan(200);
        const same = view().querySelector<HTMLElement>('[data-flower-message-id="' + CSS.escape(reading!.id) + '"]')!;
        expect(Math.abs(same.getBoundingClientRect().top - view().getBoundingClientRect().top - reading!.top)).toBeLessThanOrEqual(1);
        f.scroll(view().scrollHeight, 5000);
      }
      await follow();
    }
    expect(f.launch).toHaveBeenCalledTimes(1);
  }, 15000,
);

it('remembers a send from history while the latest request is pending across navigation', async () => {
  const f = await mountSendHistory();
  await f.browse();
  const hold = f.pauseNextRead('tail');
  const change = async (id: string) => {
    await userEvent.click(f.root.querySelector<HTMLButtonElement>('[data-thread-id="' + id + '"] button')!);
    await waitFor(() => f.root.querySelector('main')?.dataset.flowerSelectedThreadId === id, 3000);
  };
  try {
    await f.send();
    await change('other-thread');
    f.admit();
    await change('send-history');
  } finally { hold.resolve(); }
  await waitFor(() => Boolean(f.root.querySelector('[data-flower-message-id="new-answer"]')), 3000);
  f.grow();
  await waitFor(() => Boolean(f.root.querySelector('[data-flower-message-id="next-answer"]')), 3000);
  await waitFor(() => f.viewport().scrollHeight - f.viewport().clientHeight - f.viewport().scrollTop <= 1, 3000);
  expect(f.launch).toHaveBeenCalledTimes(1);
}, 15000);
