import '../index.css';
import './flower-feature.css';
import { expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import type { FlowerLiveStreamConnectInput, FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView, FlowerRuntimeTurn } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { createLocalizedFlowerSurfaceCopy, type FlowerSurfaceTranslator } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { formatActivityDuration } from '../../../../flower_ui/src/flowerToolHeadings';
import outputSources from '../../../../flower_ui/src/testdata/outputSourceCurrentViews.json';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import { adapter, deferred, openThreadStatus, renderSurfaceWithAdapterProps, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { renderThinkingComponent } from './flowerThinkingComponent.testHarness';

const localized = () => createLocalizedFlowerSurfaceCopy(createTestI18nHelpers('zh-CN') as unknown as FlowerSurfaceTranslator);
const painted = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const identity = { turn_id: 'turn', run_id: 'run' };
const turn = (outcome?: FlowerRuntimeTurn['outcome']): FlowerRuntimeTurn => ({
  ...identity, started_at: '2026-10-12T12:00:00Z', ...(outcome ? { outcome, ended_at: '2026-10-12T12:01:00Z' } : {}),
  elapsed_ms: outcome ? 60000 : 0, waiting_ms: 0, work_duration_ms: outcome ? 60000 : 0, final_item_ids: [], final_boundary_complete: false,
});
const question: FlowerRuntimeCurrentItem = { ...identity, id: 'user', ordinal: 1, kind: 'user', text: 'Inspect this request.' };
const thought: FlowerRuntimeCurrentItem = { ...identity, id: 'thinking', ordinal: 2, kind: 'thinking', text: 'Private reasoning first.', live: true };
const tool: FlowerRuntimeCurrentItem = { ...identity, id: 'inspect', ordinal: 3, kind: 'tool', activity: {
  item_id: 'inspect', tool_id: 'inspect', tool_name: 'terminal_exec', kind: 'tool', status: 'success', severity: 'info',
  needs_attention: false, requires_approval: false, presentation: { label: 'Inspect files', renderer: 'terminal',
    payload: { operation: 'exec', command: 'ls', output: 'Public result', exit_code: 0 } },
} };
const answer: FlowerRuntimeCurrentItem = { ...identity, id: 'answer', ordinal: 3, kind: 'assistant', text: 'Public answer.' };
const current = (items: readonly FlowerRuntimeCurrentItem[] = [question, thought], changes: Partial<FlowerRuntimeCurrentView> = {}): FlowerRuntimeCurrentView => ({
  ...identity, thread_id: 'thinking-thread', view_version: 1, activity: 'active', run_progress: { phase: 'streaming' }, turns: [turn()], items, ...changes,
});
const finished = (outcome: 'completed' | 'failed') => ({ activity: 'idle' as const, last_outcome: outcome, run_progress: undefined, turns: [turn(outcome)] });
const row = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-flower-message-id="${id}"]`);
const ids = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('[data-flower-message-id]')].map(node => node.dataset.flowerMessageId);
const toolButton = (root: ParentNode) => row(root, 'inspect')!.querySelector<HTMLButtonElement>('button.flower-activity-inline-button:not(.flower-thinking-toggle)')!;

function expectPrivate(root: HTMLElement, snapshot: FlowerRuntimeCurrentView) {
  if (!snapshot.items?.some(item => item.thinking_detail_bytes)) {
    expect(root.querySelector('.flower-thinking-disclosure, .flower-thinking-toggle, [data-flower-thinking-id]')).toBeNull();
  }
  for (const item of snapshot.items ?? []) {
    if (item.kind !== 'thinking') continue;
    expect(row(root, item.id)).toBeNull();
    if (item.text) {
      expect(root.textContent).not.toContain(item.text);
      expect(root.innerHTML).not.toContain(item.text);
    }
  }
}

function stream(summary: () => ReturnType<typeof thread>) {
  type Delivery = { value: FlowerLiveStreamEnvelope | Error; received: () => void };
  const queue: Delivery[] = [];
  const connections: AbortSignal[] = [];
  let wake: (() => void) | undefined;
  async function* connect({ signal }: FlowerLiveStreamConnectInput) {
    connections.push(signal);
    const abort = () => wake?.();
    signal.addEventListener('abort', abort, { once: true });
    try {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [summary()] } as const;
      while (!signal.aborted) {
        const delivery = queue.shift();
        if (!delivery) { await new Promise<void>(resolve => { wake = resolve; }); continue; }
        if (delivery.value instanceof Error) { delivery.received(); throw delivery.value; }
        yield delivery.value;
        delivery.received();
      }
    } finally { signal.removeEventListener('abort', abort); }
  }
  const deliver = async (value: Delivery['value']) => {
    const received = deferred<void>();
    queue.push({ value, received: received.resolve });
    wake?.();
    await received.promise;
    await painted();
  };
  return { connect, connections, deliver };
}

async function mount(initial = current(), presentation: 'full' | 'companion' = 'full', translated = false) {
  await page.viewport(1280, 900);
  const seed = thread({ thread_id: initial.thread_id, title: 'Output visibility', messages: [] });
  let latest = initial;
  const summary = () => applyFlowerRuntimeCurrentView(seed, latest);
  const live = stream(summary);
  const readBody = vi.fn();
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [summary()], loadHistoryBody: readBody,
    loadThread: async () => ({ thread: summary(), current: latest }), connectLiveStream: live.connect,
  }, { presentation, companionOpen: true, engaged: true, transcriptVisible: true, copy: translated ? localized() : undefined,
    focusThreadRequest: { request_id: 'selected', thread_id: initial.thread_id } });
  root.style.height = '780px';
  await waitFor(() => live.connections.length === 1 && !!row(root, initial.items![0].id)
    && root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
  await painted();
  expectPrivate(root, initial);
  const push = async (next: FlowerRuntimeCurrentView) => {
    latest = next;
    await live.deliver({ schema_version: 3, kind: 'thread.batch', thread_id: next.thread_id, current: next });
    expectPrivate(root, next);
  };
  const disconnect = async () => {
    await live.deliver(Object.assign(new Error('private diagnostic'), { code: 'flower_live_version_error' }));
    await waitFor(() => !!root.querySelector('[data-flower-sync-state="failed"]'));
    expectPrivate(root, latest);
  };
  const reconnect = async (next: FlowerRuntimeCurrentView) => {
    latest = next;
    root.querySelector<HTMLButtonElement>('.flower-workspace-sync button')!.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => live.connections.length === 2);
    expect(live.connections[0].aborted).toBe(true);
    await waitFor(() => root.querySelector('.flower-workspace-sync')?.getAttribute('data-restored') === 'true');
    expectPrivate(root, next);
  };
  return { root, push, disconnect, reconnect, readBody };
}

it.each(['full', 'companion'] as const)('retains source timing without exposing reasoning while later work continues in %s', async presentation => {
  const started = Date.parse('2026-10-23T12:00:00Z');
  const initial = current([question, { ...thought, created_at: new Date(started).toISOString() }]);
  const { root, push } = await mount(initial, presentation, true);
  expect(root.querySelector('.flower-model-status-text')?.textContent).toBe('正在思考...');
  const first = applyFlowerRuntimeCurrentView(thread({ thread_id: initial.thread_id }), initial);
  const standalone = renderThinkingComponent(thought.text!, localized());
  const duration = () => standalone.toggle.querySelector<HTMLElement>('.flower-activity-inline-duration')!;
  standalone.setTiming(first.messages[1].thinking_timing);
  standalone.setNow(started + 4000);
  expect(duration().textContent).toBe('4s');
  standalone.toggle.focus();
  await userEvent.keyboard('{Enter}');
  expect(standalone.toggle.getAttribute('aria-expanded')).toBe('true');
  const progress = root.querySelector('[data-flower-progress-run-id="run"]');
  expect(progress).not.toBeNull();
  expect(ids(root)).toEqual(['user']);
  const next = current([question, { ...thought, live: false, output_started_at: new Date(started).toISOString(), output_ended_at: new Date(started + 9000).toISOString() }, answer,
    { ...thought, id: 'second', ordinal: 4, text: 'Private reasoning second.', created_at: new Date(started + 9000).toISOString() }], { view_version: 2 });
  await push(next);
  const projected = applyFlowerRuntimeCurrentView(first, next);
  const timing = projected.messages[1].thinking_timing!;
  standalone.setTiming(timing);
  standalone.setLive(false);
  standalone.setNow(started + 69000);
  expect(duration().textContent).toBe('9s');
  expect(standalone.toggle.textContent).toContain('思考过程');
  expect(standalone.toggle.getAttribute('aria-expanded')).toBe('true');
  expect(formatActivityDuration(started + 69000 - projected.messages[3].thinking_timing!.started_at_ms)).toBe('1m');
  expect(projected.messages[1].blocks).toEqual([{ type: 'thinking', content: thought.text }]);
  const repeated = { ...next, view_version: 3 };
  await push(repeated);
  expect(applyFlowerRuntimeCurrentView(projected, repeated).messages[1].thinking_timing).toEqual(timing);
  expect(ids(root)).toEqual(['user', 'answer']);
  expect(root.querySelector('[data-flower-progress-run-id="run"]')).toBe(progress);
  await page.viewport(360, 760);
  expect(progress!.scrollWidth).toBeLessThanOrEqual(progress!.clientWidth + 1);
  expect(duration().textContent).toBe('9s');
  expect(duration().checkVisibility()).toBe(true);
  expect(standalone.toggle.scrollWidth).toBeLessThanOrEqual(standalone.toggle.clientWidth + 1);
  await userEvent.keyboard(' ');
  expect(standalone.toggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(standalone.toggle);
});

it('keeps standalone disclosure typography, icon motion and shimmer distinct from the ordinary transcript', async () => {
  await page.viewport(360, 760);
  const { row: disclosure, toggle, setLive } = renderThinkingComponent('Standalone component content.');
  expect(disclosure.dataset.flowerThinkingView).toBe('collapsed');
  expect(disclosure.classList.contains('flower-activity-inline')).toBe(true);
  expect(disclosure.querySelector('.flower-activity-inline-row')).not.toBeNull();
  expect(toggle.classList.contains('flower-activity-inline-button')).toBe(true);
  const icon = toggle.querySelector('.redi-thinking-symbol')!;
  expect(icon.getAttribute('aria-hidden')).toBe('true');
  expect(icon.querySelectorAll('.redi-glance rect')).toHaveLength(2);
  expect(icon.getAnimations({ subtree: true })).toHaveLength(1);
  expect(toggle.querySelector('[data-floe-progress-shimmer="text"]')?.textContent).toBe('Thinking...');
  for (const selector of ['.flower-activity-inline-title', '.flower-activity-inline-duration']) {
    const text = toggle.querySelector(selector)!;
    expect(getComputedStyle(text).fontSize).toBe('13px');
    expect(getComputedStyle(text).lineHeight).toBe('18px');
    expect(getComputedStyle(text).display).not.toBe('none');
  }
  expect(toggle.scrollWidth).toBeLessThanOrEqual(toggle.clientWidth + 1);
  setLive(false);
  expect(toggle.querySelector('.flower-activity-inline-title')?.textContent).toBe('Thought process');
  expect(icon.getAnimations({ subtree: true })).toHaveLength(0);
});

it.each(['full', 'companion'] as const)('keeps a single progress indicator and no disclosure for live reasoning in %s', async presentation => {
  const { root, push, readBody } = await mount(current(), presentation);
  const indicator = root.querySelector('[data-flower-progress-run-id="run"]')!;
  const status = indicator.querySelector('[role="status"]')!;
  expect(status.textContent).toBe('Thinking...');
  expect(indicator.querySelector('[data-redi-scene="think"]')).not.toBeNull();
  expect(status.getAttribute('data-floe-progress-shimmer')).toBe('text');
  const prompt = row(root, 'user')!;
  const top = prompt.getBoundingClientRect().top;
  const text = 'Private reasoning grows. '.repeat(100);
  for (const [index, live] of [true, false].entries()) {
    await push(current([question, { ...thought, live, text: text.slice(0, 1024), body: { source_id: thought.id, field: 'reasoning', bytes: text.length, preview_bytes: 1024 } }], { view_version: index + 2 }));
    expect(ids(root)).toEqual(['user']);
    expect(root.querySelectorAll('.flower-model-status-indicator')).toHaveLength(1);
    expect(root.querySelector('.flower-model-status-indicator')).toBe(indicator);
    expect(indicator.querySelector('[role="status"]')).toBe(status);
    expect(status.textContent).toBe(live ? 'Thinking...' : 'Generating...');
    expect(row(root, 'user')).toBe(prompt);
    expect(prompt.getBoundingClientRect().top).toBe(top);
    expect(root.textContent).not.toContain('Private reasoning');
  }
  expect(readBody).not.toHaveBeenCalled();
});

it.each([['assistant', 'collapsed'], ['assistant', 'expanded'], ['tool', 'collapsed'], ['tool', 'expanded']] as const)(
  'preserves %s-bound %s tool inspection across private reasoning updates', async (kind, view) => {
    const { root, push } = await mount(current([question, { ...thought, live: false }, tool]));
    const toggle = toolButton(root);
    if (view === 'expanded') await userEvent.click(toggle);
    const next = { ...thought, ordinal: 4, id: 'second', text: 'Private reasoning second.' };
    await push(current([question, { ...thought, live: false }, tool, next], { view_version: 2 }));
    expect(toolButton(root)).toBe(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe(String(view === 'expanded'));
    expect(root.querySelector('.flower-model-status-text')?.textContent).toBe('Thinking...');
    const follow = kind === 'assistant' ? { ...answer, live: true, ordinal: 5 } : { ...tool, ordinal: 5, id: 'next-tool',
      activity: { ...tool.activity, item_id: 'next-tool', tool_id: 'next-tool' } };
    await push(current([question, { ...thought, live: false }, tool, { ...next, live: false }, follow], {
      view_version: 3, run_progress: { phase: kind === 'tool' ? 'tool_execution' : 'streaming' },
    }));
    expect(root.querySelector('.flower-model-status-text')?.textContent).toBe(kind === 'tool' ? 'Using a tool...' : 'Generating...');
    await waitFor(() => !!row(root, follow.id));
    const group = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle');
    if (kind === 'tool') {
      expect(group).not.toBeNull();
      if (group!.getAttribute('aria-expanded') === 'false') await userEvent.click(group!);
    } else {
      expect(group).toBeNull();
      expect(row(root, 'answer')!.textContent).toContain(answer.text);
    }
    expect(toolButton(root)).toBe(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe(String(view === 'expanded'));
    toggle.focus();
    if (view === 'collapsed') await userEvent.keyboard('{Enter}');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(row(root, 'inspect')!.textContent).toContain('Public result');
  });

it.each(['full', 'companion'] as const)('shows receipt timing beside a tool without revealing its reasoning in %s', async presentation => {
  const first = { ...thought, live: false, output_started_at: '2026-10-12T12:00:00Z', output_ended_at: '2026-10-12T12:00:02.400Z' };
  const { root, push, readBody } = await mount(current([question, first, tool]), presentation);
  const notes = () => [...root.querySelectorAll<HTMLElement>('.flower-thinking-record')];
  expect(notes()).toHaveLength(1);
  const note = notes()[0];
  expect(note.textContent).toContain('2.4 seconds');
  const duration = note.querySelector('time')!;
  expect(duration.dateTime).toBe('PT2.4S');
  expect(duration.getAttribute('aria-description')).toBe(duration.title);
  expect(note.closest('button')).toBeNull();
  expect(note.querySelector('button, [tabindex]')).toBeNull();
  const toggle = toolButton(root);
  expect(note.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await userEvent.click(toggle);
  const next = { ...thought, ordinal: 4, id: 'later', text: 'Private following segment' };
  await push(current([question, first, tool, next], { view_version: 2 }));
  expect(notes()).toEqual([note]);
  expect(root.querySelectorAll('.flower-model-status-indicator')).toHaveLength(1);
  await push(current([question, first, tool, { ...next, live: false }, { ...answer, ordinal: 5 }], { view_version: 3 }));
  await painted();
  expect(notes()).toHaveLength(2);
  expect(notes()[0]).toBe(note);
  expect(notes()[1].querySelector('time')).toBeNull();
  expect(toolButton(root)).toBe(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(readBody).not.toHaveBeenCalled();
});

it.each(['full', 'companion'] as const)('opens only requested thinking details in source order in %s', async presentation => {
  if (presentation === 'companion') {
    const media = commands as unknown as { emulateMediaPreferences: (input: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
    const html = document.documentElement, previous = html.className;
    html.classList.remove('light'); html.classList.add('dark');
    onTestFinished(async () => { html.className = previous; await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); });
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  }
  const texts = ['Check the configuration.\n<em>plain text</em>', 'Compare the two options.'];
  const records = texts.map((text, index) => ({ ...thought, id: 'source-' + index, ordinal: 2 + index, canonical_ordinal: 2 + index,
    live: false, thinking_detail_bytes: text.length }));
  const items = [{ ...question, canonical_ordinal: 1 }, ...records, { ...tool, ordinal: 4, canonical_ordinal: 4 }];
  const { root, readBody, push } = await mount(current(items), presentation);
  if (presentation === 'companion') await page.viewport(390, 850);
  readBody.mockImplementation(async (thread_id, request) => ({ ...request, thread_id, bytes: request.through_bytes,
    text: texts[request.item_id === 'source-0' ? 0 : 1] }));
  const button = root.querySelector<HTMLButtonElement>('.flower-thinking-record button')!;
  expect(button).not.toBeNull();
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(readBody).not.toHaveBeenCalled();
  const inspect = toolButton(root);
  await userEvent.click(inspect);
  button.focus();
  await userEvent.keyboard('{Enter}');
  const detail = () => document.getElementById(button.getAttribute('aria-controls')!);
  await expect.poll(() => detail()?.textContent).toBe(texts.join('\n\n'));
  expect(detail()?.querySelector('em')).toBeNull();
  await push(current([...items, { ...thought, id: 'later', live: true, ordinal: 5 }], { view_version: 2 }));
  expect(root.querySelector('.flower-thinking-record button')).toBe(button);
  expect(detail()?.textContent).toBe(texts.join('\n\n'));
  expect(root.querySelectorAll('.flower-model-status-indicator')).toHaveLength(1);
  if (presentation === 'companion') {
    const note = root.querySelector<HTMLElement>('.flower-thinking-record')!;
    expect(note.getAnimations({ subtree: true })).toHaveLength(0);
    expect(note.scrollWidth).toBeLessThanOrEqual(note.clientWidth + 1);
    await page.screenshot({ element: root.querySelector<HTMLElement>('.flower-chat-transcript')!, path: '__screenshots__/thinking-detail-dark.png' });
  }
  expect(root.innerHTML).not.toContain(thought.text);
  expect(readBody.mock.calls.map(([id, request]) => [id, request.item_id, request.field, request.offset_bytes])).toEqual(
    records.map(record => ['thinking-thread', record.id, 'reasoning', 0]));
  expect(inspect.getAttribute('aria-expanded')).toBe('true');
  await userEvent.keyboard(' ');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(button);
  await expect.poll(() => root.textContent).not.toContain(texts[1]);
  expect(toolButton(root)).toBe(inspect);
});

it('restores the reading offset only for the same thinking detail after a fresh read', async () => {
  const text = 'An example of a long stored record.\n'.repeat(100);
  const items = (id: string) => [{ ...question, canonical_ordinal: 1 },
    { ...thought, id, text: undefined, live: false, canonical_ordinal: 2, thinking_detail_bytes: text.length },
    { ...tool, canonical_ordinal: 3 }];
  const { root, readBody, push } = await mount(current(items('original')));
  const pending = deferred<void>();
  readBody.mockImplementation(async (thread_id, request) => {
    if (readBody.mock.calls.length === 2) await pending.promise;
    return { ...request, thread_id, bytes: text.length, text };
  });
  const button = () => root.querySelector<HTMLButtonElement>('.flower-thinking-toggle')!;
  const content = () => root.querySelector<HTMLElement>('.flower-thinking-record .flower-thinking-content');
  const ready = async () => {
    await waitFor(() => content()?.textContent === text && !!root.querySelector('.flower-thinking-viewport[data-state="open"]'));
    await painted();
  };
  await userEvent.click(toolButton(root));
  await userEvent.click(button()); await ready();
  content()!.scrollTop = 387;
  await userEvent.click(button());
  await waitFor(() => !content());
  expect(root.textContent).not.toContain(text);
  await userEvent.click(button());
  await waitFor(() => content()?.getAttribute('aria-busy') === 'true');
  pending.resolve(); await ready();
  expect(content()!.scrollTop).toBe(387);
  expect(toolButton(root).getAttribute('aria-expanded')).toBe('true');
  await push(current(items('replacement'), { view_version: 2 }));
  await waitFor(() => !!button() && button().getAttribute('aria-expanded') === 'false');
  await userEvent.click(button()); await ready();
  expect(content()!.scrollTop).toBe(0);
  expect(readBody).toHaveBeenCalledTimes(3);
});

it('offers a sealed detail after live handoff and retires it when the source changes', async () => {
  const { root, push, readBody } = await mount();
  const items = (id: string) => [{ ...question, canonical_ordinal: 1 },
    { ...thought, id, text: undefined, live: false, canonical_ordinal: 2, thinking_detail_bytes: 6 },
    { ...tool, canonical_ordinal: 3 }];
  const button = () => root.querySelector<HTMLButtonElement>('.flower-thinking-toggle');
  expect(button()).toBeNull();
  await push(current(items(thought.id), { view_version: 2 }));
  await waitFor(() => !!button());
  const response = deferred<void>();
  readBody.mockImplementation(async (thread_id, request) => {
    await response.promise;
    return { ...request, thread_id, bytes: 6, text: 'STALE!' };
  });
  const original = button()!;
  await userEvent.click(original);
  await waitFor(() => readBody.mock.calls.length === 1);
  await push(current(items('replacement'), { view_version: 3 }));
  await waitFor(() => !!button() && button() !== original);
  expect(readBody.mock.calls[0][2].aborted).toBe(true);
  response.resolve(); await painted();
  expect(button()?.getAttribute('aria-expanded')).toBe('false');
  expect(root.innerHTML).not.toContain('STALE!');
  expect(readBody).toHaveBeenCalledTimes(1);
});

it('coalesces consecutive private segments without inventing a public group', async () => {
  const { root, push } = await mount();
  const first = { ...thought, live: false };
  const next = { ...thought, id: 'second', ordinal: 3, text: 'A new independent thought.' };
  await push(current([question, first, next], { view_version: 2 }));
  expect(ids(root)).toEqual(['user']);
  await push(current([question, first, { ...next, live: false }, { ...tool, ordinal: 4 }], { view_version: 3 }));
  expect(ids(root)).toEqual(['user', 'inspect']);
  expect(root.querySelectorAll('.flower-thinking-record')).toHaveLength(1);
  expect(root.querySelector('.flower-tool-sequence-toggle')).toBeNull();
  expect(toolButton(root).getAttribute('aria-expanded')).toBe('false');
});

it('preserves the standalone disclosure node, angle and reading offset through folding and live completion', async () => {
  const { root, toggle, setLive, setContent } = renderThinkingComponent('Long reasoning line.\n'.repeat(120));
  const angle = () => {
    const path = toggle.querySelector<SVGPathElement>('.flower-thinking-toggle-icon path')!;
    const length = path.getTotalLength(), transform = path.getScreenCTM()!;
    const start = path.getPointAtLength(0).matrixTransform(transform), tip = path.getPointAtLength(length / 2).matrixTransform(transform), end = path.getPointAtLength(length).matrixTransform(transform);
    return Math.round(Math.atan2(tip.y - (start.y + end.y) / 2, tip.x - (start.x + end.x) / 2) * 180 / Math.PI);
  };
  const state = () => root.querySelector('.flower-thinking-viewport')?.getAttribute('data-state');
  await expect.poll(angle).toBe(0);
  toggle.focus(); await userEvent.keyboard('{Enter}');
  await waitFor(() => state() === 'open');
  await expect.poll(angle).toBe(90);
  const content = root.querySelector<HTMLElement>('.flower-thinking-content')!;
  expect(toggle.getAttribute('aria-controls')).toBe(content.id);
  content.scrollTop = 80; content.dispatchEvent(new Event('scroll'));
  await userEvent.keyboard(' ');
  await waitFor(() => state() === 'closed');
  await expect.poll(angle).toBe(0);
  setLive(false);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(toggle);
  toggle.click(); await waitFor(() => state() === 'open');
  setContent(value => value + 'Final line.'); await painted();
  expect(root.querySelector('.flower-thinking-content')).toBe(content);
  expect(content.scrollTop).toBe(80);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
});

it.each(['collapsed', 'expanded'] as const)('retains %s public inspection through disconnect and confirmed recovery', async view => {
  const initial = current([question, tool, { ...thought, ordinal: 4 }]);
  const { root, disconnect, reconnect, push } = await mount(initial);
  const toggle = toolButton(root);
  if (view === 'expanded') toggle.click();
  const next = current([question, tool, { ...thought, ordinal: 4, live: false }], { view_version: 2 });
  const check = () => {
    expect(toolButton(root)).toBe(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe(String(view === 'expanded'));
    expect(root.querySelector('.redi-thinking-symbol')).toBeNull();
  };
  await disconnect(); check();
  await reconnect(next); check();
  await push({ ...next, view_version: 3, items: [...next.items!, { ...answer, ordinal: 5 }] });
  expect(row(root, 'answer')!.textContent).toContain(answer.text);
  check();
});

it('keeps all reasoning hidden while reporting failure after a later segment', async () => {
  const { root, push } = await mount();
  const first = { ...thought, live: false };
  await push(current([question, first], { view_version: 2 }));
  const later = { ...thought, ordinal: 3, id: 'later', text: 'Private later segment.' };
  await push(current([question, first, later], { view_version: 3 }));
  await push(current([question, first, { ...later, live: false }], { view_version: 4, ...finished('failed') }));
  await waitFor(() => !!root.querySelector('.flower-run-error'));
  expect(root.querySelectorAll('.flower-run-error')).toHaveLength(1);
  expect(ids(root)).toEqual(['user']);
});

it('does not attribute a later failed run to earlier reasoning in the same turn', async () => {
  const { root, disconnect, reconnect } = await mount();
  await disconnect();
  await reconnect(current([question, { ...thought, live: false }], { ...finished('failed'), run_id: 'resumed-run', view_version: 2,
    turns: [{ ...turn('failed'), run_id: 'resumed-run' }] }));
  await waitFor(() => !!root.querySelector('.flower-run-error'));
  expect(root.querySelectorAll('.flower-run-error')).toHaveLength(1);
  expect(root.querySelector('.flower-run-error')?.textContent).toContain('Reply incomplete');
  expect(root.querySelector('.flower-turn-ended')).toBeNull();
});

it('keeps exact cancellation distinct from a terminal outcome without exposing reasoning', async () => {
  const { root, push } = await mount();
  await push(current([question, { ...thought, live: false }], { view_version: 2, cancellation: {
    ...identity, thread_id: 'thinking-thread', source: 'user', mode: 'immediate', requested_at: '2026-10-12T12:00:30Z' } }));
  expect(ids(root)).toEqual(['user']);
  expect(root.querySelector('.flower-run-error, .flower-turn-ended')).toBeNull();
  expect(root.querySelector('.flower-turn-stopping')?.textContent).toBe('Stopping...');
  expect(root.querySelector<HTMLButtonElement>('[data-flower-primary-action="stop"]')?.disabled).toBe(true);
});

it.each(['full', 'companion'] as const)('supports localized keyboard inspection of public activity in narrow %s', async presentation => {
  const { root } = await mount(current([question, { ...thought, live: false }, tool]), presentation, true);
  await page.viewport(360, 760);
  Object.assign(root.style, { width: '360px', height: '760px' });
  const button = toolButton(root);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
  expect(button.textContent).toMatch(/[\u4e00-\u9fff]/);
  button.focus(); await userEvent.keyboard('{Enter}');
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(document.getElementById(button.getAttribute('aria-controls')!)).not.toBeNull();
  await userEvent.keyboard(' ');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(button);
  expect(root.textContent).not.toContain('Private reasoning');
});

it.each(['normal-child', 'failed-child'] as const)('uses the child outcome for %s independently of the parent and hides both reasoning streams', async scenario => {
  await page.viewport(1280, 900);
  const initial = current();
  const child = subagentSummary({ parent_thread_id: 'parent', thread_id: initial.thread_id, status: 'running' });
  const failed = scenario === 'failed-child';
  const parentCurrent = current([question, { ...thought, live: false, text: 'Private parent content.' }], { thread_id: 'parent', ...finished(failed ? 'completed' : 'failed') });
  const parent = applyFlowerRuntimeCurrentView(thread({ thread_id: 'parent', subagents: [child] }), parentCurrent);
  const live = stream(() => parent);
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [parent],
    loadThread: async () => ({ thread: parent, current: parentCurrent }), connectLiveStream: live.connect,
    loadSubagentDetail: async () => ({ summary: child, current: initial }),
  }, { focusThreadRequest: { request_id: 'parent', thread_id: 'parent' } });
  root.style.height = '780px';
  await waitFor(() => !!row(root, 'user'));
  await live.deliver({ schema_version: 3, kind: 'thread.batch', thread_id: 'parent', child_change: { thread_id: child.thread_id, summary: child, count: 1 } });
  await openThreadStatus(root);
  await waitFor(() => !!root.querySelector('[data-flower-subagent-row="0"]'));
  root.querySelector<HTMLButtonElement>('[data-flower-subagent-row="0"]')!.click();
  await waitFor(() => !!document.querySelector('.flower-subagent-detail-transcript [data-flower-message-id="user"]'));
  const transcript = document.querySelector<HTMLElement>('.flower-subagent-detail-transcript')!;
  expectPrivate(transcript, initial);
  const next = current([question, { ...thought, live: false }, answer], { view_version: 2, ...finished(failed ? 'failed' : 'completed') });
  await live.deliver({ schema_version: 3, kind: 'thread.batch', thread_id: 'parent', subagent_current: next });
  await waitFor(() => !!row(transcript, 'answer'));
  expect(row(transcript, 'answer')!.textContent).toContain(answer.text);
  expect(transcript.querySelectorAll('.flower-run-error')).toHaveLength(failed ? 1 : 0);
  expectPrivate(transcript, next);
  const parentTranscript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  expect(parentTranscript.querySelectorAll('.flower-run-error')).toHaveLength(failed ? 0 : 1);
  expectPrivate(parentTranscript, parentCurrent);
});

it('retains selection, focus and public output order through provider corrections and reconnect', async () => {
  const checkpoints = outputSources as unknown as FlowerRuntimeCurrentView[];
  const { root, push, disconnect, reconnect } = await mount(checkpoints[0]);
  const prompt = row(root, 'source-1')!;
  const content = prompt.querySelector<HTMLElement>('.flower-message-plain-text')!;
  const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  transcript.focus({ preventScroll: true });
  const range = document.createRange(); range.selectNodeContents(content);
  const selection = document.getSelection()!;
  selection.removeAllRanges(); selection.addRange(range);
  expect(selection.toString()).toBe('Inspect the fixture.');
  await painted();
  const top = range.getBoundingClientRect().top;
  const shifts: number[] = [];
  let frame = 0;
  const sample = () => {
    shifts.push(Math.abs(range.getBoundingClientRect().top - top));
    frame = requestAnimationFrame(sample);
  };
  sample();
  onTestFinished(() => { cancelAnimationFrame(frame); selection.removeAllRanges(); });
  const check = (snapshot: FlowerRuntimeCurrentView) => {
    expect(ids(root)).toEqual(snapshot.items!.filter(item => item.kind !== 'thinking').map(item => item.id));
    expect(row(root, 'source-1')).toBe(prompt);
    expect(selection.toString()).toBe('Inspect the fixture.');
    expect(Math.max(...shifts)).toBeLessThanOrEqual(1);
  };
  for (const snapshot of checkpoints.slice(1, 4)) {
    await push(snapshot);
    check(snapshot);
    expect(document.activeElement).toBe(transcript);
  }
  expect(shifts.length).toBeGreaterThan(3);
  cancelAnimationFrame(frame);
  await disconnect();
  await reconnect(checkpoints[4]);
  await waitFor(() => !!row(root, 'source-8'));
  check(checkpoints[4]);
  expect(row(root, 'source-8')!.textContent).toContain('Inspection complete.');
  const group = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
  group.focus(); await userEvent.keyboard(' ');
  expect(group.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(group);
  expectPrivate(root, checkpoints[4]);
});

it.each(['full', 'companion'] as const)('preserves cold historical, single-chunk and unrecorded timing outside the %s transcript', async presentation => {
  const start = '2026-10-23T12:00:00Z';
  const initial = current([question, { ...thought, live: false, output_started_at: start, output_ended_at: '2026-10-23T12:00:03Z' },
    { ...thought, id: 'single', ordinal: 3, live: false, text: 'A short thought.', output_started_at: start, output_ended_at: start },
    { ...thought, id: 'historical', ordinal: 4, live: false, text: 'An older thought.' }, { ...answer, ordinal: 5 }], finished('completed'));
  const { root } = await mount(initial, presentation, true);
  const source = applyFlowerRuntimeCurrentView(thread({ thread_id: initial.thread_id }), initial);
  expect(source.messages[1].thinking_timing).toEqual({ source: 'runtime', started_at_ms: Date.parse(start), ended_at_ms: Date.parse(start) + 3000 });
  expect(source.messages[2].thinking_timing).toEqual({ source: 'runtime', started_at_ms: Date.parse(start), ended_at_ms: Date.parse(start) });
  expect(source.messages[3].thinking_timing).toBeUndefined();
  const standalone = renderThinkingComponent(thought.text!, localized());
  standalone.setLive(false);
  const duration = () => standalone.toggle.querySelector<HTMLElement>('.flower-activity-inline-duration')!;
  standalone.setTiming(source.messages[1].thinking_timing);
  expect(duration().textContent).toBe('3s');
  standalone.setTiming(source.messages[2].thinking_timing);
  expect(duration().textContent).toBe('<1ms');
  standalone.setTiming(source.messages[3].thinking_timing);
  expect(duration().textContent).toBe('未记录');
  expect(duration().title).toContain('没有记录起止时间');
  expect(ids(root)).toEqual(['user', 'answer']);
  expect(row(root, 'answer')!.checkVisibility()).toBe(true);
  expect(root.querySelector('.flower-activity-inline-duration')).toBeNull();
});

it('uses the 250ms source interval even when completion arrives two minutes later', async () => {
  const start = Date.parse('2026-10-23T12:00:00Z');
  const live = { ...thought, output_started_at: new Date(start).toISOString() };
  const initial = current([question, live]);
  const { root, push } = await mount(initial);
  const next = current([question, { ...live, live: false, output_ended_at: new Date(start + 250).toISOString() }, answer],
    { view_version: 2, sampled_at_ms: start + 120000 });
  await push(next);
  const first = applyFlowerRuntimeCurrentView(thread({ thread_id: initial.thread_id }), initial);
  const timing = applyFlowerRuntimeCurrentView(first, next).messages[1].thinking_timing!;
  expect(formatActivityDuration(timing.ended_at_ms! - timing.started_at_ms)).toBe('250ms');
  expect(ids(root)).toEqual(['user', 'answer']);
});
