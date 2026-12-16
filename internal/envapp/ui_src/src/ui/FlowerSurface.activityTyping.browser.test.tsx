import '../index.css';
import './flower-feature.css';
import { afterEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { startHotInteraction } from '@floegence/floe-webapp-core';
import { renderThinkingComponent } from './flowerThinkingComponent.testHarness';
import type { FlowerHistoryRequest, FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView, FlowerToolCallPreview, FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { adapter, liveBootstrap, openThreadStatus, renderSurfaceWithAdapter, renderSurfaceWithAdapterProps, subagentDetail, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';

const media = commands as unknown as { emulateMediaPreferences: (input: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
const titleText = '搜索 BrowserBench bilingual long-horizon browser agent 👩🏽‍💻 é 浏览器任务';
const tool = (id: string, status: 'success' | 'running' | 'error' = 'running'): FlowerRuntimeCurrentItem => ({
  id, kind: 'tool', turn_id: 'turn', run_id: 'run', ordinal: 0, activity: {
    item_id: id, tool_id: id, kind: 'tool', tool_name: 'web_search', status,
    severity: status === 'error' ? 'error' : status === 'running' ? 'normal' : 'quiet',
    needs_attention: status !== 'success', requires_approval: false,
    attention_reasons: status === 'error' ? ['error'] : status === 'running' ? ['running'] : [],
    presentation: { label: titleText, renderer: 'web_search', payload: { operation: 'search', query: titleText,
      results: status === 'success' ? [{ title: 'Result', url: 'https://example.com' }] : [] } },
  },
});
function current(items: FlowerRuntimeCurrentItem[], version = 1): FlowerRuntimeCurrentView {
  return { thread_id: 'typing', turn_id: 'turn', run_id: 'run', view_version: version, activity: 'active', run_progress: { phase: 'streaming' },
    turns: [{ turn_id: 'turn', run_id: 'run', started_at: '2026-10-22T12:00:00Z', elapsed_ms: 0, waiting_ms: 0,
      work_duration_ms: 0, final_item_ids: [], final_boundary_complete: false }],
    items: items.map((item, ordinal) => ({ ...item, ordinal: ordinal + 1 })),
  };
}
async function mount(initial = [tool('history', 'success')], child = false, bodyReads: Pick<FlowerSurfaceAdapter, 'loadHistoryItem' | 'loadHistoryBody'> = {}) {
  await page.viewport(1280, 900);
  let latest = current(initial);
  const seed = applyFlowerRuntimeCurrentView(thread({ thread_id: 'typing', title: 'Activity typing', messages: [] }), latest);
  const summary = subagentSummary({ thread_id: 'typing', parent_thread_id: 'typing-parent', status: 'running' });
  const parent = thread({ thread_id: 'typing-parent', title: 'Parent conversation', subagents: [summary] });
  const selected = child ? parent : seed;
  const peer = thread({ thread_id: 'peer', title: 'Another conversation' });
  const values: (FlowerLiveStreamEnvelope | Error)[] = [];
  let connections = 0;
  let wake: (() => void) | undefined;
  let delayedChildRead: Promise<void> | undefined;
  const loadChild = vi.fn(async () => {
    const captured = latest;
    if (delayedChildRead) await delayedChildRead;
    return subagentDetail({ summary, current: captured });
  });
  const root = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [child ? parent : applyFlowerRuntimeCurrentView(seed, latest), peer]),
    loadThread: vi.fn(async id => id === peer.thread_id ? liveBootstrap(peer) : child ? liveBootstrap(parent) : { thread: applyFlowerRuntimeCurrentView(seed, latest), current: latest }),
    loadSubagentDetail: loadChild, ...bodyReads,
    async *connectLiveStream({ signal }) {
      connections++;
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [selected, peer] };
      const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
      try { while (!signal.aborted) { const value = values.shift(); if (value instanceof Error) throw value; if (value) yield value; else await new Promise<void>(resolve => { wake = resolve; }); } }
      finally { signal.removeEventListener('abort', abort); }
    },
  });
  root.style.height = '780px';
  await waitFor(() => Boolean(root.querySelector(`[data-thread-id="${selected.thread_id}"] button`)));
  root.querySelector<HTMLButtonElement>(`[data-thread-id="${selected.thread_id}"] button`)!.click();
  let surface: HTMLElement = root;
  if (child) {
    await waitFor(() => root.textContent?.includes('Plan deploy') === true);
    values.push({ schema_version: 3, kind: 'thread.batch', thread_id: parent.thread_id, child_change: { thread_id: summary.thread_id, summary, count: 1 } }); wake?.();
    await openThreadStatus(root);
    await waitFor(() => Boolean(root.querySelector('[data-flower-subagent-row]')));
    await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-row="0"]')));
    document.querySelector<HTMLButtonElement>('[data-flower-subagent-row="0"]')!.click();
    await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-detail="open"] :is([data-flower-activity-item-id], .flower-tool-sequence-toggle)')));
    surface = document.querySelector<HTMLElement>('[data-flower-subagent-detail="open"]')!;
    const window = surface.closest<HTMLElement>('[data-floe-geometry-surface="floating-window"]')!;
    await waitFor(() => window.dataset.floatingPresence === 'open');
    await Promise.all(window.getAnimations().map(animation => animation.finished));
  }
  await waitFor(() => initial.length ? Boolean(surface.querySelector('[data-flower-activity-item-id], .flower-tool-sequence-toggle'))
    : root.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === selected.thread_id && root.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false');
  await waitFor(() => root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
  return { root: surface, parentRoot: root, loadChild, delayChildRead(items: FlowerRuntimeCurrentItem[]) {
    latest = current(items, latest.view_version + 1);
    let release!: () => void;
    delayedChildRead = new Promise<void>(resolve => { release = resolve; });
    return release;
  }, review(toolID: string, active: boolean) {
    values.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'typing', workspace_review: { tool_id: toolID, run_id: 'run', active } });
    wake?.();
  }, connections: () => connections, reconnect(items: FlowerRuntimeCurrentItem[]) {
    latest = current(items, latest.view_version + 1);
    values.push(new Error('Synthetic reconnect')); wake?.();
  }, push(items: FlowerRuntimeCurrentItem[], previews: readonly FlowerToolCallPreview[] = [], completed = false) {
    latest = { ...current(items, latest.view_version + 1), tool_call_previews: previews,
      ...(completed ? { activity: 'idle', last_outcome: 'completed', run_progress: null } as const : {}),
    };
    if (completed) latest = { ...latest, turns: latest.turns!.map(turn => ({ ...turn, outcome: 'completed',
      ended_at: '2026-10-22T12:00:01Z', elapsed_ms: 1000, work_duration_ms: 1000,
      final_item_ids: items.filter(item => item.kind === 'assistant').map(item => item.id), final_boundary_complete: true,
    })) };
    values.push(child ? { schema_version: 3, kind: 'thread.batch', thread_id: parent.thread_id, subagent_current: latest }
      : { schema_version: 3, kind: 'thread.batch', thread_id: 'typing', current: latest }); wake?.();
  } };
}
const row = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-flower-activity-item-id="${id}"]`)!;
const heading = (root: HTMLElement, source?: HTMLElement | null) => {
  const key = source?.closest<HTMLElement>('[data-flower-tool-row-identity]')?.dataset.flowerToolRowIdentity;
  return key ? root.querySelector<HTMLElement>(`[data-flower-sequence-preview="${CSS.escape(key)}"]`) ?? source : source;
};
const title = (root: HTMLElement, id: string) => heading(root, row(root, id))?.querySelector<HTMLElement>('.flower-activity-inline-title');
const reveals = (node: HTMLElement) => node.getAnimations().filter(animation => animation.id === 'flower-heading-focus');
afterEach(async () => { await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); });

it.each([false, true])('settles title and icon motion during shared manipulation without replaying old arrivals (child=%s)', async child => {
  const initial = tool('history', 'success');
  const { root, push } = await mount([initial], child);
  push([initial, tool('first')]);
  await waitFor(() => Boolean(title(root, 'first')));
  const first = title(root, 'first')!;
  const animation = reveals(first)[0];
  expect(animation).toBeDefined();
  animation.pause();
  const releaseDrag = startHotInteraction({ kind: 'drag', cursor: 'grabbing', lockDocumentStyles: false });
  const releaseResize = startHotInteraction({ kind: 'resize', cursor: 'ew-resize', lockDocumentStyles: false });
  try {
    await waitFor(() => animation.playState === 'idle');
    push([initial, tool('first'), tool('during')]);
    await waitFor(() => Boolean(title(root, 'during')));
    expect(reveals(title(root, 'during')!)).toHaveLength(0);
    expect(heading(root, row(root, 'first'))!.querySelector('.flower-tool-icon')!.getAnimations({ subtree: true })).toHaveLength(0);
    expect(title(root, 'during')!.textContent).toContain(titleText);
    releaseDrag();
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(reveals(first)).toHaveLength(0);
    expect(heading(root, row(root, 'first'))!.querySelector('.flower-tool-icon')!.getAnimations({ subtree: true })).toHaveLength(0);
  } finally { releaseDrag(); releaseResize(); }
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(reveals(first)).toHaveLength(0);
  expect(reveals(title(root, 'during')!)).toHaveLength(0);
  push([initial, tool('first'), tool('during'), tool('after')]);
  await waitFor(() => Boolean(title(root, 'after')));
  expect(reveals(title(root, 'after')!)).toHaveLength(1);
});

it('settles the standalone reasoning component on drag while preserving manual reading through live growth', async () => {
  const { root, setContent, toggle } = renderThinkingComponent('Reasoning line.\n'.repeat(100));
  toggle.click();
  const viewport = root.querySelector<HTMLElement>('.flower-thinking-viewport')!;
  await waitFor(() => viewport.getAnimations().some(animation => animation.playState === 'running'));
  const opening = viewport.getAnimations()[0];
  opening.pause();
  const release = startHotInteraction({ kind: 'drag', cursor: 'grabbing', lockDocumentStyles: false });
  try {
    await waitFor(() => viewport.dataset.state === 'open');
    expect(opening.playState).toBe('idle');
    const content = root.querySelector<HTMLElement>('.flower-thinking-content')!;
    content.scrollTop = 40;
    content.dispatchEvent(new Event('scroll'));
    const top = content.scrollTop;
    setContent(text => text + 'More reasoning.\n'.repeat(20));
    await waitFor(() => content.textContent?.includes('More reasoning.') === true);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(content.scrollTop).toBe(top);
    expect(viewport.getAnimations()).toHaveLength(0);
  } finally { release(); }
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(viewport.getAnimations()).toHaveLength(0);
  toggle.click();
  await waitFor(() => viewport.getAnimations().some(animation => animation.playState === 'running'));
  await waitFor(() => viewport.dataset.state === 'closed');
});

it.each([false, true])('keeps fresh title motion through admitted live-body chunks (child=%s)', async child => {
  let release!: () => void;
  const text = 'Preview prose with its complete admitted content.';
  const partial: FlowerRuntimeCurrentItem = { id: 'live-prose', kind: 'assistant', turn_id: 'turn', run_id: 'run', ordinal: 0, live: true,
    text: text.slice(0, 7), body: { run_id: 'run', source_id: 'live-prose', field: 'content', bytes: text.length, preview_bytes: 7 } };
  const read = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (thread_id, input) => {
    await new Promise<void>(resolve => { release = resolve; });
    return { ...input, thread_id, bytes: text.length, text: text.slice(input.offset_bytes) };
  });
  const items = [partial, tool('previous')];
  const { root, push } = await mount(items, child, { loadHistoryBody: read, loadHistoryItem: vi.fn(async () => { throw new Error('Expected incremental body read'); }) });
  await waitFor(() => read.mock.calls.length === 1);
  push([...items, tool('arrival')]);
  await waitFor(() => Boolean(title(root, 'arrival')));
  const animation = reveals(title(root, 'arrival')!)[0];
  expect(animation).toBeDefined();
  animation.pause();
  release();
  await waitFor(() => root.querySelector('[data-flower-message-id="live-prose"]')?.textContent?.includes(text) === true);
  expect(animation.playState).toBe('paused');
  expect(reveals(title(root, 'arrival')!)).toContain(animation);
  expect(reveals(title(root, 'previous')!)).toHaveLength(0);
  animation.finish();
});

it.each([[2, false], [24, false], [2, true], [24, true]] as const)('positions consecutive tool arrivals before revealing their titles (%i initial tools, child=%s)', async (count, child) => {
  const items = [
    { id: 'intro', kind: 'assistant', text: 'Earlier conversation paragraph.\n\n'.repeat(50), turn_id: 'turn', run_id: 'run', ordinal: 0 } as FlowerRuntimeCurrentItem,
    ...Array.from({ length: count }, (_, index) => tool(`history-${index}`, 'success')),
  ];
  const { root, parentRoot, push } = await mount(items, child);
  const viewport = root.querySelector<HTMLElement>(child ? '.flower-subagent-detail-transcript' : '.flower-chat-transcript')!;
  const parentViewport = parentRoot.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const parentTop = parentViewport.scrollTop;
  await expect.poll(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
  const initialTop = viewport.scrollTop;
  const samples: { outerGap: number; bottom: number; visibleBottom: number }[] = [];
  const positions: number[] = [];
  const prematurePaint: number[] = [];
  let frame = 0;
  const sample = () => {
    const label = title(root, 'arrival');
    if (label) {
      positions.push(viewport.scrollTop);
      if (viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop > 1) {
        prematurePaint.push(Number(getComputedStyle(label.closest('.flower-tool-sequence-preview, .flower-activity-inline-line')!).opacity));
      }
    }
    if (label?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
      samples.push({ outerGap: viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop,
        bottom: label.getBoundingClientRect().bottom,
        visibleBottom: viewport.getBoundingClientRect().bottom });
    }
    frame = requestAnimationFrame(sample);
  };
  frame = requestAnimationFrame(sample);
  try {
    push([...items, tool('arrival')]);
    await waitFor(() => Boolean(title(root, 'arrival')));
    await waitFor(() => samples.length >= 3);
    expect(positions.every(position => Math.abs(position - initialTop) <= 1), 'a sole active row replaces its summary without scrolling').toBe(true);
    expect(prematurePaint.every(opacity => opacity === 0)).toBe(true);
    expect(samples.every(sample => sample.outerGap <= 1 && sample.bottom <= sample.visibleBottom + 1), JSON.stringify(samples)).toBe(true);
    if (child) expect(parentViewport.scrollTop).toBe(parentTop);
  } finally { cancelAnimationFrame(frame); }
});

it('keeps parallel arrivals on one line and respects manual reading in the transcript', async () => {
  const items = [{ id: 'intro', kind: 'assistant' as const, text: 'Earlier paragraph.\n\n'.repeat(60), turn_id: 'turn', run_id: 'run', ordinal: 0 }, ...Array.from({ length: 24 }, (_, index) => tool(`history-${index}`, 'success'))];
  const { root, push } = await mount(items);
  const sequence = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const initialTop = sequence.scrollTop;
  push([...items, tool('first')]);
  await waitFor(() => Boolean(title(root, 'first')));
  expect(sequence.scrollTop).toBeCloseTo(initialTop, 0);
  push([...items, tool('first'), tool('second')]);
  await waitFor(() => Boolean(title(root, 'second')));
  await expect.poll(() => sequence.scrollHeight - sequence.clientHeight - sequence.scrollTop).toBeLessThanOrEqual(1);
  await Promise.all([title(root, 'first')!, title(root, 'second')!].flatMap(reveals).map(animation => animation.finished));
  const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number }) => Promise<unknown> };
  push([...items, tool('first'), tool('second'), tool('third')]);
  await waitFor(() => Boolean(title(root, 'third')));
  await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -120 });
  await waitFor(() => sequence.scrollHeight - sequence.clientHeight - sequence.scrollTop > 20);
  const readingTop = sequence.scrollTop;
  push([...items, tool('first'), tool('second'), tool('third'), tool('fourth')]);
  await waitFor(() => Boolean(title(root, 'fourth')));
  await Promise.all(reveals(title(root, 'fourth')!).map(animation => animation.finished));
  expect(sequence.scrollTop).toBe(readingTop);
});

it('retains only the heading of a quickly completed tool during its arrival', async () => {
  const items = Array.from({ length: 24 }, (_, index) => tool(`history-${index}`, 'success'));
  const { root, push } = await mount(items);
  push([...items, tool('fast')]);
  await waitFor(() => Boolean(title(root, 'fast')));
  push([...items, tool('fast', 'success')]);
  await waitFor(() => row(root, 'fast').dataset.flowerActivityStatus === 'success');
  expect(row(root, 'fast').getBoundingClientRect().height).toBe(0);
  expect(root.querySelector('.flower-tool-sequence-toggle .flower-activity-inline-title')).toBe(title(root, 'fast'));
});

it.each([false, true])('keeps web fetch titles revealing through routine current-view updates (child=%s)', async child => {
  const items = Array.from({ length: 24 }, (_, index) => tool(`history-${index}`, 'success'));
  const fetchTool = (id: string, elapsed: number): FlowerRuntimeCurrentItem => ({
    ...tool(id), activity: { ...tool(id).activity!, tool_name: 'web_search',
      started_at_unix_ms: Date.now() - elapsed,
      presentation: { label: 'Fetch webpage', renderer: 'web_search',
        payload: { operation: 'fetch', url: `https://example.com/research/${id}` } },
    },
  });
  const { root, push } = await mount(items, child);
  const arrivals = Array.from({ length: 6 }, (_, index) => fetchTool(`fetch-${index}`, 0));
  push([...items, ...arrivals]);
  await waitFor(() => Boolean(title(root, 'fetch-5')));
  const animations = arrivals.map(item => reveals(title(root, item.id)!)[0]);
  expect(animations.every(Boolean)).toBe(true);
  animations.forEach(animation => animation.pause());
  push([...items, ...arrivals.map((item, index) => fetchTool(item.id, 50 + index))]);
  await waitFor(() => Boolean(heading(root, row(root, 'fetch-5'))?.querySelector('.flower-activity-inline-duration')));
  expect(animations.map(animation => animation.playState)).toEqual(arrivals.map(() => 'paused'));
  animations.forEach(animation => animation.finish());
});

it('continues a fast tool title on its replacement result button', async () => {
  const items = Array.from({ length: 24 }, (_, index) => tool(`history-${index}`, 'success'));
  const { root, push } = await mount(items);
  push([...items, tool('fast')]);
  await waitFor(() => Boolean(title(root, 'fast')));
  const originalTitle = title(root, 'fast')!;
  const animation = reveals(originalTitle)[0];
  expect(animation).toBeDefined();
  animation.pause();
  push([...items, tool('fast', 'success')]);
  await waitFor(() => row(root, 'fast').dataset.flowerActivityStatus === 'success');
  const resultTitle = title(root, 'fast')!;
  expect(resultTitle.closest('button')).not.toBeNull();
  expect(reveals(resultTitle)).toEqual([animation]);
  expect(animation.playState).toBe('paused');
  expect(resultTitle.hasAttribute('data-floe-progress-shimmer')).toBe(false);
  animation.finish();
  await expect.poll(() => reveals(resultTitle).length).toBe(0);
  expect(resultTitle.hasAttribute('data-floe-progress-shimmer')).toBe(false);
});

it('focuses a changed filename on the same call from its first changed grapheme', async () => {
  const { root, push } = await mount([]);
  const update = (name: string) => {
    const preview: FlowerToolCallPreview = { thread_id: 'typing', turn_id: 'turn', run_id: 'run', logical_request_id: 'request',
      attempt_id: 'attempt', attempt_epoch: 0, call_id: 'edit', name: 'file_apply_patch', arguments_complete: false,
      preview: { display_name: name, additions: 2 } };
    push([], [preview]);
  };
  update('video/👩🏽‍💻.ts');
  const selector = '[data-flower-tool-call-id="edit"] .flower-activity-inline-title';
  await waitFor(() => Boolean(root.querySelector(selector)));
  const label = root.querySelector<HTMLElement>(selector)!;
  await Promise.all(reveals(label).map(animation => animation.finished));
  update('video/👩🏽‍🔬.ts');
  await waitFor(() => label.textContent!.includes('👩🏽‍🔬'));
  const motion = reveals(label)[0];
  expect(motion).toBeDefined();
  motion.pause();
  const filename = label.querySelector('.flower-activity-inline-title-target')!;
  const prefix = document.createRange();
  prefix.setStart(filename.firstChild!, 0);
  prefix.setEnd(filename.firstChild!, 'video/'.length);
  expect(parseFloat(getComputedStyle(label).getPropertyValue('--flower-focus-start')))
    .toBeCloseTo(prefix.getBoundingClientRect().right - label.getBoundingClientRect().left, 0);
  expect(root.querySelector(selector)).toBe(label);
  motion.finish();
});

it('starts tool shimmer only after the complete title reveal', async () => {
  const { root, push } = await mount();
  push([tool('history', 'success'), tool('running')]);
  await waitFor(() => Boolean(title(root, 'running')));
  const label = title(root, 'running')!;
  const animation = reveals(label)[0];
  expect(animation).toBeDefined();
  animation.pause();
  animation.currentTime = Number(animation.effect!.getTiming().delay) + 100;
  expect(label.hasAttribute('data-floe-progress-shimmer')).toBe(false);
  animation.finish();
  await expect.poll(() => label.getAttribute('data-floe-progress-shimmer')).toBe('text');
  push([tool('history', 'success'), tool('running', 'success')]);
  await waitFor(() => row(root, 'running').dataset.flowerActivityStatus === 'success');
  expect(title(root, 'running')!.hasAttribute('data-floe-progress-shimmer')).toBe(false);
});

it('does not replay tools first received in the completed runtime snapshot', async () => {
  const { root, push } = await mount();
  push([tool('history', 'success'), tool('instant', 'success')], [], true);
  await waitFor(() => root.querySelector('.flower-tool-sequence-toggle')?.textContent === '2 tool calls');
  expect(title(root, 'instant')).toBeUndefined();
});

it.each([false, true])('presents the final answer without replaying completed titles (child=%s)', async child => {
  const { root, push } = await mount(undefined, child);
  push([tool('history', 'success'), tool('last', 'success'), { id: 'final', kind: 'assistant',
    turn_id: 'turn', run_id: 'run', ordinal: 3, text: 'Completed the search.' }], [], true);
  await waitFor(() => root.textContent!.includes('Completed the search.'));
  expect(title(root, 'last')).toBeUndefined();
  await waitFor(() => Boolean(root.querySelector('.flower-turn-summary-button')));
  const turn = root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
  await expect.poll(() => turn.getAttribute('aria-expanded')).toBe('false');
  await userEvent.click(turn);
  await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-toggle')));
  const group = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
  await expect.poll(() => group.closest('[inert]')).toBeNull();
  expect(group.getAttribute('aria-expanded')).toBe('false');
  expect(title(root, 'last')).toBeUndefined();
  await userEvent.click(group);
  await waitFor(() => Boolean(title(root, 'last')));
  const last = title(root, 'last')!;
  await expect.poll(() => last.closest('[inert]')).toBeNull();
  expect(reveals(last)).toHaveLength(0);
});

it('finishes the first tool title even when an empty conversation completes in one snapshot', async () => {
  const { root, push } = await mount([]);
  push([tool('only', 'success')], [], true);
  await waitFor(() => Boolean(title(root, 'only')));
  const label = title(root, 'only')!;
  expect(reveals(label)).toHaveLength(1);
  expect(reveals(label)[0].effect!.getTiming().easing).toMatch(/^cubic-bezier\(/);
  expect(getComputedStyle(label, '::after').backdropFilter).toContain('blur');
  expect(getComputedStyle(label.closest('button')!.querySelector('.flower-activity-inline-chevron')!).opacity).toBe('0');
  expect(label.closest('[inert]')).toBeNull();
  await Promise.all(reveals(label).map(animation => animation.finished));
  await expect.poll(() => root.querySelector('.flower-turn-summary-button')?.getAttribute('aria-expanded')).toBe('false');
});

it('allows manual folding during focus motion while deferring automatic completion folding', async () => {
  const { root, push } = await mount();
  push([tool('history'), tool('last')]);
  await waitFor(() => Boolean(title(root, 'last')));
  const label = title(root, 'last')!;
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!);
  const animation = reveals(label)[0];
  expect(animation).toBeDefined();
  animation.pause();
  push([tool('history', 'success'), tool('last', 'success')], [], true);
  await waitFor(() => row(root, 'last').dataset.flowerActivityStatus === 'success');
  expect(reveals(label)).toEqual([animation]);
  expect(label.closest('[inert]')).toBeNull();
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!);
  expect(label.closest('[inert]')).not.toBeNull();
  animation.finish();
  await expect.poll(() => reveals(label).length).toBe(0);
  expect(root.querySelector('.flower-tool-sequence-toggle')?.getAttribute('aria-expanded')).toBe('false');
  // The native click keeps focus on the trigger through the delayed parent fold.
  expect(document.activeElement).toBe(root.querySelector('.flower-tool-sequence-toggle'));
  await expect.poll(() => root.querySelector('.flower-turn-summary-button')?.getAttribute('aria-expanded')).toBe('true');
});

it('shows a failure immediately even when it replaces a tool during its arrival', async () => {
  const items = Array.from({ length: 24 }, (_, index) => tool(`history-${index}`, 'success'));
  const { root, push } = await mount(items);
  push([...items, tool('fast')]);
  await waitFor(() => Boolean(title(root, 'fast')));
  push([...items, tool('fast', 'error')]);
  await waitFor(() => row(root, 'fast').dataset.flowerActivityStatus === 'error');
  const failedTitle = title(root, 'fast')!;
  expect(failedTitle.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).toBe(true);
  expect(getComputedStyle(heading(root, row(root, 'fast'))!).opacity).toBe('1');
});

it('shows new rows immediately at the tail when reduced motion is already enabled', async () => {
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  const items = Array.from({ length: 24 }, (_, index) => tool(`history-${index}`, 'success'));
  const { root, push } = await mount(items);
  const sequence = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  push([...items, tool('static')]);
  await waitFor(() => Boolean(title(root, 'static')));
  await expect.poll(() => sequence.scrollHeight - sequence.clientHeight - sequence.scrollTop).toBeLessThanOrEqual(1);
  expect(reveals(title(root, 'static')!)).toHaveLength(0);
  expect(getComputedStyle(title(root, 'static')!.closest('.flower-tool-sequence-preview')!).opacity).toBe('1');
});

it('introduces parallel folded titles at readable contrast without clipping, resizing or queueing them', async () => {
  const { root, push } = await mount();
  expect(reveals(title(root, 'history')!)).toHaveLength(0);
  const items = [tool('history', 'success'), ...Array.from({ length: 8 }, (_, i) => tool(`new-${i}`))];
  push(items);
  await waitFor(() => Boolean(title(root, 'new-7')));
  const labels = items.slice(1).map(item => title(root, item.id)!);
  const animations = labels.map(label => reveals(label)[0]);
  expect(animations.every(Boolean)).toBe(true);
  const starts = animations.map(animation => Number(animation.startTime));
  expect(Math.max(...starts) - Math.min(...starts)).toBeLessThan(50);
  const geometry = labels.map(label => label.getBoundingClientRect().toJSON());
  animations.forEach((animation, index) => {
    animation.pause();
    const timing = animation.effect!.getTiming();
    expect(Number(timing.duration)).toBeLessThanOrEqual(360);
    expect(timing.easing?.startsWith('cubic-bezier(')).toBe(true);
    animation.currentTime = Number(timing.duration) / 2;
    expect(labels[index].textContent).toContain(titleText);
    expect(getComputedStyle(labels[index]).clipPath).toBe('none');
    expect(Number(getComputedStyle(labels[index]).opacity)).toBeGreaterThan(0.8);
  });
  await page.screenshot({ element: root, path: '__screenshots__/flower-activity-typing-midpoint.png' });
  animations.forEach(animation => animation.finish());
  await Promise.all(animations.map(animation => animation.finished));
  labels.forEach((label, index) => {
    const bounds = label.getBoundingClientRect();
    expect(bounds.width).toBe(geometry[index].width);
    expect(bounds.height).toBe(geometry[index].height);
    expect(label.textContent).toContain(titleText);
    expect(reveals(label)).toHaveLength(0);
  });
  push(items.map(item => tool(item.id, 'success')));
  await waitFor(() => row(root, 'new-7').dataset.flowerActivityStatus === 'success');
  root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!.click();
  const button = row(root, 'new-7').querySelector<HTMLButtonElement>('button')!;
  button.click();
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(reveals(title(root, 'new-7')!)).toHaveLength(0);
  await page.viewport(390, 850);
  const triggerBounds = button.getBoundingClientRect();
  expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
  expect(triggerBounds.right).toBeLessThanOrEqual(window.innerWidth);
});

it('does not replay history, disclosure remounts or a conversation switch', async () => {
  const { root, push } = await mount();
  push([tool('history'), tool('fresh')]);
  await waitFor(() => Boolean(title(root, 'fresh')));
  const animation = reveals(title(root, 'fresh')!)[0];
  expect(animation).toBeDefined();
  animation.finish();
  const group = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
  group.click();
  group.click();
  expect(reveals(title(root, 'fresh')!)).toHaveLength(0);
  root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
  await waitFor(() => !title(root, 'fresh'));
  root.querySelector<HTMLButtonElement>('[data-thread-id="typing"] button')!.click();
  await waitFor(() => Boolean(title(root, 'fresh')));
  expect(reveals(title(root, 'fresh')!)).toHaveLength(0);
});

it('finishes motion immediately when reduced motion is enabled and keeps later rows static', async () => {
  const { root, push } = await mount();
  push([tool('history', 'success'), tool('fresh')]);
  await waitFor(() => Boolean(title(root, 'fresh')));
  expect(reveals(title(root, 'fresh')!)).toHaveLength(1);
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  await waitFor(() => reveals(title(root, 'fresh')!).length === 0);
  push([tool('history', 'success'), tool('fresh'), tool('static')]);
  await waitFor(() => Boolean(title(root, 'static')));
  expect(reveals(title(root, 'static')!)).toHaveLength(0);
});

it('previews the failed tool rather than hidden reasoning and counts failures on expansion', async () => {
  const { root, push } = await mount();
  push([tool('history', 'success'), { id: 'thinking', kind: 'thinking', text: 'Consider the results.',
    live: true, turn_id: 'turn', run_id: 'run', ordinal: 2 }, tool('failed', 'error')]);
  await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-toggle')));
  const group = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
  const preview = group.querySelector<HTMLElement>('[data-flower-sequence-preview]')!;
  expect(preview.dataset.flowerSequencePreview).toContain('failed');
  expect(preview.innerText).toContain(titleText);
  expect(preview.querySelector('[data-floe-progress-shimmer]')).toBeNull();
  expect(group.getAttribute('aria-expanded')).toBe('false');
  expect(root.textContent).not.toContain('Consider the results.');
  expect(root.querySelector('.flower-thinking-toggle')).toBeNull();
  group.click();
  await waitFor(() => !!row(root, 'failed'));
  expect(row(root, 'failed').getAttribute('data-flower-activity-status')).toBe('error');
  expect(group.innerText.split('\n')).toEqual(['2 tool calls', '1 failed']);
  expect(group.getAttribute('aria-expanded')).toBe('true');
  await expect.poll(() => title(root, 'failed')!.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).toBe(true);
});

it('focuses the first public tool after hidden reasoning in an empty conversation before shimmering', async () => {
  const { root, push } = await mount([]);
  push([{ id: 'first-thinking', kind: 'thinking', text: 'Reason through the first step.',
    live: true, turn_id: 'turn', run_id: 'run', ordinal: 1 }, tool('first-public')]);
  await waitFor(() => Boolean(title(root, 'first-public')));
  expect(root.querySelector('.flower-thinking-toggle, .flower-tool-sequence-toggle')).toBeNull();
  expect(root.textContent).not.toContain('Reason through the first step.');
  const label = title(root, 'first-public')!;
  expect(reveals(label)).toHaveLength(1);
  expect(label.hasAttribute('data-floe-progress-shimmer')).toBe(false);
  await Promise.all(reveals(label).map(animation => animation.finished));
  await expect.poll(() => label.getAttribute('data-floe-progress-shimmer')).toBe('text');
});

it('reveals every fast result in a burst without eviction or queued delays', async () => {
  const initial = [tool('history', 'success'), tool('previous', 'success')];
  const { root, push } = await mount(initial);
  root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!.click();
  push([...initial, ...Array.from({ length: 40 }, (_, i) => tool(`burst-${i}`, 'success'))]);
  await waitFor(() => Boolean(title(root, 'burst-39')));
  const labels = Array.from({ length: 40 }, (_, i) => title(root, `burst-${i}`)!);
  expect(labels.every(label => label.textContent!.includes(titleText))).toBe(true);
  expect(labels.flatMap(reveals)).toHaveLength(40);
  const animations = labels.flatMap(reveals);
  const start = performance.now();
  await Promise.all(animations.map(animation => animation.finished));
  expect(performance.now() - start).toBeLessThan(650);
  expect(labels.flatMap(reveals)).toHaveLength(0);
});

it('keeps title motion through failure updates and cleans animations on navigation', async () => {
  const { root, push } = await mount();
  push([tool('history', 'success'), tool('fresh')]);
  await waitFor(() => Boolean(title(root, 'fresh')));
  const first = reveals(title(root, 'fresh')!)[0];
  expect(first).toBeDefined();
  first.pause();
  push([tool('history', 'success'), tool('fresh', 'error'), tool('next')]);
  await waitFor(() => Boolean(title(root, 'next')));
  expect(first.playState).toBe('paused');
  const second = reveals(title(root, 'next')!)[0];
  expect(second).toBeDefined();
  second.pause();
  root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
  await waitFor(() => !title(root, 'next'));
  expect(second.playState).toBe('idle');
  expect(first.playState).toBe('idle');
});

it('claims argument previews once when the same call becomes canonical', async () => {
  const { root, push } = await mount();
  const preview: FlowerToolCallPreview = { thread_id: 'typing', turn_id: 'turn', run_id: 'run', logical_request_id: 'request',
    attempt_id: 'attempt', attempt_epoch: 0, call_id: 'preview', name: 'file_apply_patch', arguments_complete: false,
    preview: { display_name: 'src/browser.ts', additions: 2 } };
  push([tool('history', 'success')], [preview]);
  await waitFor(() => Boolean(root.querySelector('[data-flower-tool-call-id="preview"]')));
  const label = heading(root, root.querySelector<HTMLElement>('[data-flower-tool-call-id="preview"]'))!.querySelector<HTMLElement>('.flower-activity-inline-title')!;
  expect(reveals(label)).toHaveLength(1);
  const animation = reveals(label)[0];
  animation.pause();
  const occurrenceID = 'tool:turn:preview';
  push([tool('history', 'success'), { ...tool('preview'), id: occurrenceID, activity: { ...tool('preview').activity!, tool_name: 'file_apply_patch',
    presentation: { label: 'Edit src/browser.ts', renderer: 'patch', payload: {} } } }]);
  await waitFor(() => Boolean(title(root, occurrenceID)));
  expect(reveals(title(root, occurrenceID)!)).toEqual([animation]);
  expect(animation.playState).toBe('paused');
  animation.finish();
  await expect.poll(() => reveals(title(root, occurrenceID)!).length).toBe(0);
});

it('finishes the public title when reasoning and the previewed tool settle during its reveal', async () => {
  const { root, push } = await mount();
  const thinking: FlowerRuntimeCurrentItem = { id: 'brief-thinking', kind: 'thinking', text: 'Consider the results.',
    live: true, turn_id: 'turn', run_id: 'run', ordinal: 2 };
  push([tool('history', 'success'), thinking, tool('after-thinking')]);
  await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-preview .flower-activity-inline-title')));
  const label = root.querySelector<HTMLElement>('.flower-tool-sequence-preview .flower-activity-inline-title')!;
  const animation = reveals(label)[0];
  expect(animation).toBeDefined();
  animation.pause();
  push([tool('history', 'success'), { ...thinking, live: false }, tool('after-thinking', 'success')]);
  await waitFor(() => row(root, 'after-thinking')?.dataset.flowerActivityStatus === 'success');
  expect(root.textContent).not.toContain('Consider the results.');
  expect(animation.playState).toBe('paused');
  expect(reveals(label)).toEqual([animation]);
  expect(label.hasAttribute('data-floe-progress-shimmer')).toBe(false);
  animation.finish();
  await expect.poll(() => reveals(label).length).toBe(0);
  expect(label.hasAttribute('data-floe-progress-shimmer')).toBe(false);
});

it('keeps newly received hidden rows static when their sequence is reopened', async () => {
  const { root, push } = await mount();
  push([tool('history'), tool('fresh')]);
  await waitFor(() => Boolean(title(root, 'fresh')));
  const group = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
  expect(group.getAttribute('aria-expanded')).toBe('false');
  push([tool('history'), tool('fresh'), tool('hidden', 'success')]);
  await waitFor(() => group.dataset.flowerLoadedMembers === '3');
  expect(title(root, 'hidden')).toBeUndefined();
  group.click();
  await waitFor(() => Boolean(title(root, 'hidden')));
  expect(reveals(title(root, 'hidden')!)).toHaveLength(0);
});

it.each([
  [false, false, false, false], [true, false, false, false], [true, true, false, false], [true, false, true, false], [true, false, false, true],
] as const)('settles warm-entry work before exposure (observer=%s, manual=%s, completed=%s, narrow=%s)', async (observer, manual, completed, narrow) => {
  await page.viewport(1280, 900);
  let latest = current([tool('before', manual ? 'running' : 'success'), tool('was-running')]);
  if (observer) latest = { ...latest, window: { leaf_id: 'baseline-one', first_item_id: 'before', last_item_id: 'was-running', has_before: false, has_after: false } };
  const seed = applyFlowerRuntimeCurrentView(thread({ thread_id: 'typing', title: 'Long-running thread', messages: [] }), latest);
  const peer = thread({ thread_id: 'peer', title: 'Another conversation' });
  let reads = 0;
  let releaseRefresh: (() => void) | undefined;
  let readingRevision: number | undefined;
  const events: FlowerLiveStreamEnvelope[] = [];
  let wake: (() => void) | undefined;
  const push = (view: FlowerRuntimeCurrentView) => {
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'typing', current: view, reading_revision: readingRevision });
    wake?.();
  };
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [seed, peer]),
    loadHistory: vi.fn(async (id, input: FlowerHistoryRequest) => {
      if (id === peer.thread_id) return liveBootstrap(peer);
      const captured = latest;
      readingRevision = input.reading_revision;
      if (++reads > 1) await new Promise<void>(resolve => { releaseRefresh = resolve; });
      return { thread: applyFlowerRuntimeCurrentView(seed, captured), current: captured };
    }),
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [seed, peer], ...(observer ? { observer_id: 'entry-observer' } : {}) };
      const abort = () => wake?.();
      signal.addEventListener('abort', abort, { once: true });
      try { while (!signal.aborted) {
        const event = events.shift();
        if (event) yield event; else await new Promise<void>(resolve => { wake = resolve; });
      } } finally { signal.removeEventListener('abort', abort); }
    },
  }, narrow ? { presentation: 'companion', companionOpen: true } : {});
  root.style.height = '780px';
  if (narrow) {
    root.style.width = '420px';
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  }
  await waitFor(() => Boolean(root.querySelector('[data-thread-id="typing"] button')));
  root.querySelector<HTMLButtonElement>('[data-thread-id="typing"] button')!.click();
  await waitFor(() => Boolean(title(root, 'was-running')) && root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
  if (manual) {
    const toggle = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    toggle.click();
    await waitFor(() => root.querySelector('.flower-tool-sequence-node')?.getAttribute('data-state') === 'open');
  }
  root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
  await waitFor(() => !title(root, 'was-running'));
  latest = current([tool('before', 'success'), tool('was-running', 'success'),
    { id: 'older-prose', ordinal: 3, kind: 'assistant', text: 'This work already finished while the user was away.', turn_id: 'turn', run_id: 'run' },
    tool('unseen-a', 'success'), tool('unseen-b')], 2);
  if (observer) latest = { ...latest, window: { leaf_id: 'baseline-two', first_item_id: 'before', last_item_id: 'unseen-b', has_before: false, has_after: false } };
  if (completed) latest = { ...latest, activity: 'idle', last_outcome: 'completed', run_progress: null,
    turns: latest.turns!.map(turn => ({ ...turn, outcome: 'completed', ended_at: '2026-10-22T12:01:00Z',
      elapsed_ms: 60000, work_duration_ms: 60000, final_item_ids: ['older-prose'], final_boundary_complete: true })) };
  root.querySelector<HTMLButtonElement>('[data-thread-id="typing"] button')!.click();
  await waitFor(() => Boolean(releaseRefresh) && Boolean(title(root, 'was-running')));
  expect(root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing')).toBe('true');
  expect(title(root, 'was-running')!.checkVisibility({ visibilityProperty: true })).toBe(false);
  const before = root.querySelector<HTMLElement>('.flower-tool-sequence-node[data-flower-sequence-start="true"]')!;
  // The selected observer can advance before its HTTP baseline returns. It
  // belongs to the same finite handoff and must never replay as a fresh arrival.
  if (observer && !completed) {
    latest = { ...latest, view_version: 3, items: [...latest.items!, { ...tool('handoff'), ordinal: 6 }] };
    push(latest);
  }
  for (let frame = 0; frame < 3; frame++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    expect(root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing')).toBe('true');
  }
  const samples: { oldGroup: string | undefined; titleReveals: number; proseVisible: boolean; preparing: boolean; height: number }[] = [];
  releaseRefresh!();
  for (let frame = 0; frame < 40; frame++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const prose = root.querySelector<HTMLElement>('[data-flower-message-id="older-prose"] .flower-message-bubble');
    samples.push({ oldGroup: before.dataset.state,
      titleReveals: [title(root, 'unseen-a'), title(root, 'unseen-b'), title(root, 'handoff')].filter(Boolean).reduce((sum, node) => sum + reveals(node!).length, 0),
      proseVisible: prose?.checkVisibility({ visibilityProperty: true }) ?? false,
      preparing: root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') === 'true',
      height: before.getBoundingClientRect().height });
    if (frame === 4 && !narrow) await page.screenshot({ element: root, path: '__screenshots__/fixed-warm-entry-' + [observer, manual, completed].join('-') + '.png' });
  }
  expect(reads).toBe(2);
  expect(samples.some(sample => !sample.preparing && sample.proseVisible)).toBe(true);
  expect(new Set(samples.filter(sample => !sample.preparing).map(sample => sample.height)).size).toBe(1);
  expect(samples.some(sample => sample.titleReveals > 0), 'Already-existing tools must not replay arrival motion').toBe(false);
  expect(samples.some(sample => sample.oldGroup === 'closing' && !sample.preparing), 'History catch-up must settle before first reveal').toBe(false);
  expect(root.querySelector('.flower-turn-row-viewport[data-state="closing"]')).toBeNull();
  if (!completed) {
    expect(before.dataset.state).toBe(manual ? 'open' : 'closed');
    latest = { ...latest, view_version: latest.view_version + 1, items: [...latest.items!, { ...tool('after-ready'), ordinal: 7 }] };
    push(latest);
    await waitFor(() => Boolean(title(root, 'after-ready')));
    expect(reveals(title(root, 'after-ready')!)).toHaveLength(narrow ? 0 : 1);
    expect(reveals(title(root, 'unseen-b')!)).toHaveLength(0);
  }
});


it.each([false, true])('does not replay titles or fold transitions after reconnect (child=%s)', async child => {
  const { root, parentRoot, reconnect, connections, push } = await mount([tool('previous'), tool('previous-two')], child);
  const restored = [tool('previous', 'success'), tool('previous-two', 'success'),
    { id: 'recovered-prose', kind: 'assistant' as const, ordinal: 3, text: 'Already produced before reconnection.', turn_id: 'turn', run_id: 'run' },
    tool('recovered-a', 'success'), tool('recovered-b')];
  reconnect(restored);
  await waitFor(() => connections() === 2 && Boolean(title(root, 'recovered-b')), 5000);
  for (let frame = 0; frame < 25; frame++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    expect(reveals(title(root, 'recovered-b')!)).toHaveLength(0);
    expect(root.querySelector('.flower-tool-sequence-node[data-state="closing"]')).toBeNull();
  }
  expect(parentRoot.querySelector('[data-flower-sync-state="failed"]')).toBeNull();
  push([...restored, tool('after-reconnect')]);
  await waitFor(() => Boolean(title(root, 'after-reconnect')));
  expect(reveals(title(root, 'after-reconnect')!)).toHaveLength(1);
});


it('prepares a reopened child against its new baseline without exposing the cached layout', async () => {
  const { root, parentRoot, delayChildRead, loadChild } = await mount([tool('child-old'), tool('child-running')], true);
  const window = root.closest<HTMLElement>('[data-floe-geometry-surface="floating-window"]')!;
  const close = [...window.querySelectorAll<HTMLButtonElement>('button')].find(button => /close/i.test(button.getAttribute('aria-label') ?? ''))!;
  expect(close).toBeDefined();
  close.click();
  await waitFor(() => !document.querySelector('[data-flower-subagent-detail="open"]'));
  const release = delayChildRead([tool('child-old', 'success'), tool('child-running', 'success'),
    { id: 'child-prose', kind: 'assistant', ordinal: 3, text: 'Finished while the child was closed.', turn_id: 'turn', run_id: 'run' },
    tool('child-catchup')]);
  await openThreadStatus(parentRoot);
  await waitFor(() => Boolean(parentRoot.querySelector('[data-flower-subagent-row="0"]')));
  parentRoot.querySelector<HTMLButtonElement>('[data-flower-subagent-row="0"]')!.click();
  await waitFor(() => loadChild.mock.calls.length === 2);
  const child = document.querySelector<HTMLElement>('[data-flower-subagent-detail="open"]')!;
  for (let frame = 0; frame < 5; frame++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    expect(child.querySelector('.flower-subagent-detail-transcript')?.getAttribute('data-flower-tail-preparing')).toBe('true');
    expect(title(child, 'child-running')!.checkVisibility({ visibilityProperty: true })).toBe(false);
  }
  release();
  await waitFor(() => Boolean(title(child, 'child-catchup')) && child.querySelector('.flower-subagent-detail-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
  for (let frame = 0; frame < 20; frame++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    expect(reveals(title(child, 'child-catchup')!)).toHaveLength(0);
    expect(child.querySelector('.flower-tool-sequence-node[data-state="closing"]')).toBeNull();
  }
  expect(loadChild).toHaveBeenCalledTimes(2);
});

function reviewedCommand(done: boolean): FlowerRuntimeCurrentItem {
  const source = tool('reviewed', done ? 'success' : 'running');
  return { ...source, activity: { ...source.activity!, tool_name: 'terminal_exec', presentation: {
    renderer: 'terminal', label: 'Check report', payload: { operation: 'exec', command: 'cat report.txt', output: done ? 'ready' : '' },
    chips: done ? [{ kind: 'workspace_review', label: 'Workspace review', value: 'allow' }] : [],
  } } };
}

it('clears a workspace review that finishes while another conversation is open', async () => {
  const { root, review } = await mount([reviewedCommand(false)]);
  review('reviewed', true);
  await waitFor(() => Boolean(root.querySelector('.flower-workspace-reviewing')));
  root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
  await expect.element(page.getByText('Plan deploy', { exact: true })).toBeVisible();
  expect(root.querySelector('main')?.dataset.flowerSelectedThreadId).toBe('peer');
  review('reviewed', false);
  await new Promise(resolve => requestAnimationFrame(resolve));
  root.querySelector<HTMLButtonElement>('[data-thread-id="typing"] button')!.click();
  await waitFor(() => Boolean(title(root, 'reviewed')));
  expect(row(root, 'reviewed').querySelector('.flower-workspace-reviewing')).toBeNull();
});

it('keeps workspace review in its command row and reveals the result only on expansion', async () => {
  const fixture = await mount([reviewedCommand(false)]);
  const item = row(fixture.root, 'reviewed');
  fixture.review('reviewed', true);
  await waitFor(() => Boolean(item.querySelector('.flower-workspace-reviewing')));
  expect(fixture.root.querySelector('[data-flower-composer-approval]')).toBeNull();
  fixture.review('reviewed', false);
  fixture.push([reviewedCommand(true)]);
  await waitFor(() => !item.querySelector('.flower-workspace-reviewing'));
  expect(row(fixture.root, 'reviewed')).toBe(item);
  expect(item.querySelector('.flower-workspace-approved')).toBeNull();
  item.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
  await waitFor(() => Boolean(item.querySelector('.flower-workspace-approved')));
  expect(item.textContent).toContain('cat report.txt');
  const copy = item.querySelector<HTMLButtonElement>('.flower-activity-terminal-actions [data-copied]')!;
  expect(getComputedStyle(copy).opacity).toBe('0');
  copy.focus();
  expect(getComputedStyle(copy).opacity).toBe('1');
});
