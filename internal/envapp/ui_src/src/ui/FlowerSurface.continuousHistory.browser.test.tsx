import '../index.css';
import './flower-feature.css';
import { commands, page, userEvent } from 'vitest/browser';
import { createRoot, createSignal } from 'solid-js';
import { createFlowerScrollTailController } from '../../../../flower_ui/src/flowerScrollTail';
import { createHistoryLoadingScope } from '../../../../flower_ui/src/FlowerHistoryLoading';
import { beforeEach, afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { FlowerHistoryRequest, FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { activityItem, activityTimeline, adapter, deferred, liveBootstrap, renderSurfaceWithAdapterProps, subagentDetail, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';

let warningSpy: ReturnType<typeof vi.spyOn>;
let layoutErrors: string[];
const recordLayoutError = (event: ErrorEvent) => { if (event.message.includes('ResizeObserver')) layoutErrors.push(event.message); };
const loadingNotice = (viewport: HTMLElement) => viewport.closest('.flower-chat-main, .flower-subagent-detail-transcript-region')?.querySelector<HTMLElement>('.flower-chat-notices .flower-history-loading-notice');
beforeEach(() => { warningSpy = vi.spyOn(console, 'warn'); layoutErrors = []; window.addEventListener('error', recordLayoutError); });
afterEach(() => {
  const ownerWarnings = warningSpy.mock.calls.filter((args: unknown[]) => String(args[0]).includes('computations created outside'));
  warningSpy.mockRestore();
  window.removeEventListener('error', recordLayoutError);
  expect(ownerWarnings).toEqual([]);
  expect(layoutErrors).toEqual([]);
});

function selectPage(items: FlowerRuntimeCurrentItem[], request: FlowerHistoryRequest = {}): FlowerRuntimeCurrentItem[] {
  if (request.item_ids) return items.filter(item => request.item_ids!.includes(item.id)).map(item => ({ ...item }));
  if (request.skip_folded) {
    const anchor = items.findIndex(item => item.id === request.anchor_id);
    const owner = items[anchor];
    const matches = (item: FlowerRuntimeCurrentItem | undefined) => item && item.turn_id === owner.turn_id && item.run_id === owner.run_id
      && (item.kind === 'tool' || item.kind === 'thinking');
    if (owner && matches(owner)) {
      let first = anchor, last = anchor;
      while (matches(items[first - 1])) first--;
      while (matches(items[last + 1])) last++;
      const adjacent = selectPage(items, { ...request, skip_folded: undefined, retain_item_ids: undefined,
        anchor_id: items[request.direction === 'before' ? first : last].id });
      const ids = new Set([...(request.retain_item_ids ?? []), items[first].id, items[last].id, ...adjacent.map(item => item.id)]);
      return items.filter(item => ids.has(item.id)).map(item => ({ ...item }));
    }
  }
  const limit = request.limit ?? 150;
  const anchor = request.anchor_id ? items.findIndex(item => item.id === request.anchor_id) + (request.anchor_offset ?? 0) : items.length;
  const first = request.direction === 'after' ? request.anchor_id ? anchor + 1 : 0
    : request.direction === 'around' ? Math.max(0, Math.min(items.length - limit, anchor - Math.floor(limit / 2)))
      : Math.max(0, anchor - limit);
  const end = request.direction === 'after' || request.direction === 'around' ? Math.min(items.length, first + limit) : anchor;
  return items.slice(first, end).map(item => ({ ...item }));
}
function pageBounds(items: FlowerRuntimeCurrentItem[], selected: FlowerRuntimeCurrentItem[], request?: FlowerHistoryRequest) {
  const anchor = items.findIndex(item => item.id === request?.anchor_id);
  const owner = items[anchor];
  let first = anchor, last = anchor;
  const match = (item: FlowerRuntimeCurrentItem | undefined) => item && owner && item.turn_id === owner.turn_id && item.run_id === owner.run_id && (item.kind === 'tool' || item.kind === 'thinking');
  if (request?.skip_folded && match(owner)) { while (match(items[first - 1])) first--; while (match(items[last + 1])) last++; }
  const skipped = request?.skip_folded && match(owner) ? { leaf_id: 'folded-leaf', turn_id: owner.turn_id!, run_id: owner.run_id!, first_item_id: items[first].id, last_item_id: items[last].id, first_ordinal: items[first].ordinal, last_ordinal: items[last].ordinal } : undefined;
  const sequence_gaps = skipped ? selected.flatMap((after, index) => {
    const before = selected[index - 1];
    return before && after.ordinal > before.ordinal + 1 && before.ordinal >= skipped.first_ordinal && after.ordinal <= skipped.last_ordinal
      ? [{ before_id: before.id, after_id: after.id, first: before.ordinal + 1, last: after.ordinal, turn_id: skipped.turn_id, run_id: skipped.run_id }] : [];
  }) : [];
  return { skipped_range: skipped, sequence_gaps, first_item_id: selected[0]?.id, last_item_id: selected.at(-1)?.id,
    has_before: selected.length > 0 && selected[0].id !== items[0].id,
    has_after: selected.length > 0 && selected.at(-1)!.id !== items.at(-1)!.id };
}
async function mountContinuous(count = 330, _varied = false, collapsed = false, sealed = false, precedingParagraph?: number) {
  await page.viewport(1280, 900);
  const seed = thread({ thread_id: 'continuous-history', title: 'Continuous reading', messages: [] });
  const items: FlowerRuntimeCurrentItem[] = Array.from({ length: count }, (_, index) => ({
    id: 'entry-' + index, kind: 'assistant', turn_id: 'turn', run_id: 'run', ordinal: index + 1,
    text: collapsed ? 'Message ' + index : 'Message ' + index + '\n\nA readable paragraph for the continuous history viewport.', live: !sealed || index === count - 1,
  }));
  let version = 7;
  const events: FlowerLiveStreamEnvelope[] = [];
  let wake: (() => void) | undefined;
  const push = (value: FlowerLiveStreamEnvelope) => { events.push(value); wake?.(); };
  let afterSnapshot: ((revision: number) => void) | undefined;
  let pause: ReturnType<typeof deferred<void>> | undefined;
  let failure: unknown;
  let failureCount = 0;
  let responseHold: ReturnType<typeof deferred<void>> | undefined;
  let loseResponse = true;
  const releaseHistory = vi.fn(async () => undefined);
  const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
    if (failureCount > 0) { failureCount--; throw failure; }
    if (request.anchor_id && pause) { const pending = pause; pause = undefined; await pending.promise; }
    const selected = selectPage(items, request);
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, view_version: version, activity: 'active', run_progress: { phase: 'streaming' },
      turn_id: 'turn', run_id: 'run', turns: [], interactions: [], queue: [], items: selected,
      window: { ...pageBounds(items, selected), leaf_id: sealed ? 'verified-leaf' : undefined } };
    const callback = request.observer_id ? afterSnapshot : undefined; if (callback) afterSnapshot = undefined;
    if (responseHold && request.observer_id) {
      const hold = responseHold; responseHold = undefined;
      push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: request.reading_revision,
        current, window: current.window });
      await hold.promise;
      if (loseResponse) throw { code: 'transport' };
    }
    callback?.(request.reading_revision!);
    if (callback) await new Promise(resolve => setTimeout(resolve, 50));
    return { thread: applyFlowerRuntimeCurrentView(seed, current), current };
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history, releaseHistory,
    loadThread: async () => { throw new Error('Full thread reads are forbidden'); },
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'continuous-observer', summaries: [seed] };
      const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
      try { while (!signal.aborted) { const next = events.shift(); if (next) yield next; else await new Promise<void>(resolve => { wake = resolve; }); } }
      finally { signal.removeEventListener('abort', abort); }
    },
  }, { focusThreadRequest: { request_id: 'open-continuous', thread_id: seed.thread_id } });
  root.style.height = '780px';
  if (collapsed) {
    const style = document.createElement('style');
    const readable = [count - 1, ...(precedingParagraph === undefined ? [] : [precedingParagraph])];
    style.textContent = '[data-flower-row-message-id]' + readable.map(index => `:not([data-flower-row-message-id="entry-${index}"])`).join('') + ' { display: none !important; }';
    root.append(style);
  }
  await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="entry-' + (count - 1) + '"]')));
  await new Promise(resolve => setTimeout(resolve, 300));
  const viewport = root.querySelector<HTMLDivElement>('.flower-chat-transcript')!;
  const scroll = (top: number, direction: number) => {
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: direction, bubbles: true }));
    viewport.scrollTop = top;
    viewport.dispatchEvent(new Event('scroll'));
  };
  const append = (index: number, suffix: string, revision: number) => {
    const before = items[index];
    const offset = new TextEncoder().encode(before.text!).length;
    items[index] = { ...before, text: before.text + suffix };
    const baseVersion = version++;
    push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: revision,
      update: { thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', base_version: baseVersion, view_version: version,
        facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } },
        items: [{ kind: 'append', item_id: before.id, append: { offset_bytes: offset, text: suffix } }] } });
  };
  return { root, history, releaseHistory, viewport, scroll, append, failNext(error: unknown, count = 1) { failure = error; failureCount = count; }, delayNextResponse() { loseResponse = false; const hold = deferred<void>(); responseHold = hold; return hold; }, loseNextResponse() { loseResponse = true; const hold = deferred<void>(); responseHold = hold; return hold; }, afterNextSnapshot(callback: (revision: number) => void) { afterSnapshot = callback; }, pauseNext() { const pending = deferred<void>(); pause = pending; return pending; } };
}

async function mountChild(count = 330, _varied = false, sealed = false) {
    await page.viewport(1280, 900);
    const summary = subagentSummary({ parent_thread_id: 'history-parent', thread_id: 'history-child', task_name: 'Reader' });
    const parent = thread({ thread_id: summary.parent_thread_id, subagents: [summary], messages: [{
      id: 'spawn-message', role: 'assistant', content: '', status: 'complete', created_at_ms: 100, turn_id: 'parent-turn',
      blocks: [activityTimeline({ thread_id: summary.parent_thread_id, turn_id: 'parent-turn', run_id: 'parent-run', items: [activityItem({
        item_id: 'spawn', tool_id: 'spawn', tool_name: 'subagents', renderer: 'subagent_operation', status: 'success',
        payload: { action: 'spawn', targets: [{ thread_id: summary.thread_id, task_name: summary.task_name, status: 'running' }], requested_count: 1 },
      })] })],
    }] });
    const base = subagentDetail({ summary });
    const items: FlowerRuntimeCurrentItem[] = Array.from({ length: count }, (_, index) => ({
      id: 'child-entry-' + index, kind: 'assistant', turn_id: base.current.turn_id!, run_id: base.current.run_id!, ordinal: index + 1,
      text: 'Child message ' + index + '\n\nA readable paragraph.', live: !sealed || index === count - 1,
    }));
    let version = 10;
    let failNext = false;
    let paused: ReturnType<typeof deferred<void>> | undefined;
    let onSnapshot: (() => void) | undefined;
    const events: FlowerLiveStreamEnvelope[] = [];
    let wake: (() => void) | undefined;
    const releaseHistory = vi.fn(async () => undefined);
    const loadChild = vi.fn(async (_parent: string, _child: string, request?: FlowerHistoryRequest) => {
      if (request?.anchor_id && paused) { const pending = paused; paused = undefined; await pending.promise; }
      if (failNext) { failNext = false; throw { code: 'transport' }; }
      const selected = selectPage(items, request);
      if (request?.observer_id && onSnapshot) { const callback = onSnapshot; onSnapshot = undefined; callback(); await new Promise(resolve => setTimeout(resolve, 50)); }
      return { ...base, current: { ...base.current, run_progress: { phase: 'streaming' as const }, view_version: version, items: selected },
        window: { ...pageBounds(items, selected), leaf_id: sealed ? 'verified-leaf' : undefined } };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [parent],
      loadHistory: async () => liveBootstrap(parent), loadSubagentDetail: loadChild, releaseHistory,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'child-reader', summaries: [parent] };
        const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
        try { while (!signal.aborted) { const value = events.shift(); if (value) yield value; else await new Promise<void>(resolve => { wake = resolve; }); } }
        finally { signal.removeEventListener('abort', abort); }
      },
    }, { focusThreadRequest: { request_id: 'open-parent', thread_id: parent.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('[data-flower-subagent-capsule]')));
    root.querySelector<HTMLButtonElement>('[data-flower-subagent-capsule]')!.click();
    await waitFor(() => Boolean(document.querySelector('[data-flower-message-id="child-entry-' + (count - 1) + '"]')));
    await waitFor(() => document.querySelector('.flower-subagent-detail-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
    await new Promise(resolve => setTimeout(resolve, 300));
    const viewport = document.querySelector<HTMLDivElement>('.flower-subagent-detail-transcript')!;
    return { root, summary, parent, items, events, loadChild, releaseHistory, viewport,
      nextVersion: () => version++, wake: () => wake?.(), failNext: () => { failNext = true; },
      pauseNext: () => { paused = deferred<void>(); return paused; }, afterNextSnapshot: (callback: () => void) => { onSnapshot = callback; },
      scroll: (top: number, delta: number) => { viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: delta, bubbles: true })); viewport.scrollTop = top; viewport.dispatchEvent(new Event('scroll')); },
    };
}

describe('continuous history navigation', () => {
  it('keeps gap prefetch quiet until missing content blocks the viewport', async () => {
    const viewport = document.createElement('div');
    viewport.style.cssText = 'position:fixed;top:0;height:300px;width:400px;overflow:auto';
    const spacer = document.createElement('div');
    spacer.style.height = '450px';
    const gap = document.createElement('div');
    gap.dataset.flowerHistoryGap = '';
    gap.style.height = '300px';
    viewport.append(spacer, gap);
    document.body.append(viewport);
    const { scope, dispose } = createRoot(dispose => ({ scope: createHistoryLoadingScope(() => true), dispose }));
    try {
      scope.read(viewport, 'gap');
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(scope.visible()).toBe(false);
      viewport.scrollTop = 450;
      await waitFor(() => scope.visible());
      viewport.scrollTop = 0;
      await waitFor(() => !scope.visible());
    } finally { dispose(); viewport.remove(); }
  });
  it.each(['before', 'after'] as const)('keeps sparse history boundaries reachable without inserting empty reading space (%s)', async direction => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'sparse-reader', messages: [] });
    const items: FlowerRuntimeCurrentItem[] = Array.from({ length: 35 }, (_, index) => ({ id: `sparse-${index}`, ordinal: index + 1,
      kind: 'assistant', text: `Paragraph ${index}`, turn_id: 'work', run_id: 'run', canonical_ordinal: index + 1 }));
    const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
      const selected = request.anchor_id || request.item_ids ? selectPage(items, request) : items.filter((_, index) => !(index % 2));
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: selected,
        window: { ...pageBounds(items, selected), leaf_id: 'sparse-leaf' } };
      return { thread: applyFlowerRuntimeCurrentView(seed, current), current };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'sparse-reader', summaries: [seed] };
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      } }, { focusThreadRequest: { request_id: 'sparse', thread_id: seed.thread_id } });
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="sparse-34"]')));
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const gaps = [...viewport.querySelectorAll<HTMLElement>('[data-flower-history-gap]')];
    expect(gaps).toHaveLength(17);
    expect(gaps.reduce((height, gap) => height + gap.getBoundingClientRect().height, 0)).toBe(0);
    const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
    if (direction === 'after') viewport.scrollTop = 0;
    const expected = direction === 'before' ? 1 : 33;
    for (let attempt = 0; attempt < 40 && !viewport.querySelector(`[data-flower-message-id="sparse-${expected}"]`); attempt++) {
      await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: direction === 'before' ? -180 : 180, preserveScroll: true });
      await new Promise(resolve => setTimeout(resolve, 35));
    }
    expect(viewport.querySelector(`[data-flower-message-id="sparse-${expected}"]`)?.textContent).toContain(`Paragraph ${expected}`);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });
  it('stops a nonadvancing page at the reading edge and retries in place', async () => {
    const { root, viewport, scroll, history } = await mountContinuous(330, false, false, true);
    history.mockResolvedValueOnce(await history.mock.results.at(-1)!.value);
    scroll(0, -150);
    await waitFor(() => Boolean(root.querySelector('.flower-history-navigation[role="alert"] button')));
    const calls = history.mock.calls.length;
    for (let count = 0; count < 4; count++) scroll(0, -150);
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(history.mock.calls.length).toBe(calls);
    const paragraph = viewport.querySelector('[data-flower-message-id="entry-180"]')!;
    const top = paragraph.getBoundingClientRect().top;
    root.querySelector<HTMLButtonElement>('.flower-history-navigation[role="alert"] button')!.click();
    await waitFor(() => Boolean(viewport.querySelector('[data-flower-message-id="entry-150"]')));
    expect(Math.abs(paragraph.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    expect(root.querySelector('.flower-history-navigation[role="alert"]')).toBeNull();
  });
  it('announces one blocked wheel gesture across successive slow window installations', async () => {
    const { viewport, history, root, scroll } = await mountContinuous(400, false, true, false, 150);
    const backend = history.getMockImplementation()!;
    history.mockImplementation(async (id, request) => {
      if (request.item_ids) await new Promise(resolve => setTimeout(resolve, 450));
      return backend(id, request);
    });
    const notices = new Set<Element>();
    const observer = new MutationObserver(() => { const current = loadingNotice(viewport); if (current) notices.add(current); });
    observer.observe(root, { childList: true, subtree: true });
    scroll(0, -80);
    const wheel = setInterval(() => viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -80, bubbles: true })), 80);
    try {
      await waitFor(() => (viewport.querySelector('[data-flower-message-id="entry-150"]')?.getBoundingClientRect().height ?? 0) > 0, 4000).catch(() => {
        throw new Error(JSON.stringify({ top: viewport.scrollTop, height: viewport.scrollHeight, alert: root.querySelector('[role="alert"]')?.textContent,
          pages: history.mock.calls.map(([, input]) => input.anchor_id ?? input.item_ids?.[0]), notices: notices.size }));
      });
      expect(history.mock.calls.filter(([, input]) => input.item_ids).length).toBeGreaterThanOrEqual(3);
      expect(notices.size).toBe(1);
    } finally { clearInterval(wheel); observer.disconnect(); }
  });
  it.each(['fill', 'reported', 'phone', 'switch', 'full', 'complete', 'unavailable', 'mixed'])('opens with stable readable context in the first response (%s)', async mode => {
    await page.viewport(mode === 'phone' ? 390 : 1536, mode === 'phone' ? 844 : 1000);
    const seed = thread({ thread_id: 'opening-context', messages: [] });
    const peer = thread({ thread_id: 'other-context', messages: [{ id: 'peer-reply', role: 'assistant', turn_id: 'peer-turn', content: 'Other conversation.', created_at_ms: 1, status: 'complete' }] });
    const items: FlowerRuntimeCurrentItem[] = [{ id: 'question', kind: 'user', text: 'What changed?', ordinal: 1 },
      ...Array.from({ length: mode === 'complete' ? 3 : 300 }, (_, index): FlowerRuntimeCurrentItem => ({ id: `action-${index}`, kind: 'tool', ordinal: index + 2,
        activity: { item_id: `action-${index}`, kind: 'tool', tool_name: 'terminal_exec', status: 'success', needs_attention: false, requires_approval: false, severity: 'quiet' } })),
    ];
    if (mode === 'mixed') items[1] = { ...items[1], activity: { ...items[1].activity!, status: 'error', tool_name: 'failed_action' } };
    const answer = mode === 'full' ? 'A long paragraph.\n\n'.repeat(80) : mode === 'reported'
      ? 'The change is ready.\n\n- Published the upstream fix.\n- Integrated the change locally.\n- Verified the large output.\n- Confirmed the history survived restart.\n- Removed the merged worktree.\n\nNo remote changes were made.' : 'The change is ready.';
    items.push({ id: 'conclusion', kind: 'assistant', text: answer, ordinal: items.length + 1 });
    const latestRun = mode === 'mixed' ? 'retried' : 'work';
    for (const item of items) Object.assign(item, { turn_id: 'work', run_id: item.id === 'conclusion' ? latestRun : 'work', canonical_ordinal: item.ordinal });
    const history = vi.fn(async (id: string, request: FlowerHistoryRequest) => {
      if (id === peer.thread_id) return liveBootstrap(peer);
      const selected = request.anchor_id ? selectPage(items, request) : items.slice(-50);
      const prefix = items.slice(0, 2);
      const skip = pageBounds(items, [...prefix, ...selected], { anchor_id: selected[0].id, skip_folded: 'turn' });
      const opening = mode !== 'unavailable' && mode !== 'complete' && mode !== 'mixed' && !request.anchor_id ? {
        skipped_range: skip.skipped_range, sequence_gaps: skip.sequence_gaps,
        opening_page: { thread_id: id, leaf_id: 'folded-leaf', ...pageBounds(items, prefix), items: prefix },
      } : {};
      const current: FlowerRuntimeCurrentView = { thread_id: id, view_version: 1, activity: 'idle', items: selected,
        window: { ...pageBounds(items, selected, request), leaf_id: 'folded-leaf', ...opening }, turns: [{ turn_id: 'work', run_id: latestRun, started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T01:21:00Z', outcome: 'completed', elapsed_ms: 4860000, waiting_ms: 0, work_duration_ms: 4860000, final_item_ids: selected.filter(item => item.id === 'conclusion').map(item => item.id), final_boundary_complete: true }] };
      return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
    });
    const turnRequest = vi.fn(async () => ({ thread_id: seed.thread_id, leaf_id: 'folded-leaf', ...pageBounds(items, items.slice(0, 1)), items: items.slice(0, 1) }));
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), loadHistory: history, loadTurnRequest: mode === 'mixed' ? turnRequest : undefined, listThreads: async () => [seed, peer],
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'opening-reader', summaries: [seed, peer] };
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { focusThreadRequest: { request_id: 'opening', thread_id: seed.thread_id } });
    root.style.height = mode === 'phone' ? '780px' : '920px';
    const row = (id: string) => root.querySelector<HTMLElement>(`[data-flower-message-id="${id}"]`);
    const previews = () => history.mock.calls.filter(([, input]) => input.anchor_id);
    let frame = 0, openingFrame = 0;
    const insets: number[] = [];
    const sampleOpening = () => {
      const view = root.querySelector<HTMLElement>('.flower-chat-transcript'), reply = row('conclusion');
      if (view && reply && view.dataset.flowerTailPreparing !== 'true' && getComputedStyle(reply).visibility === 'visible') {
        const first = mode === 'unavailable' || mode === 'mixed' ? view.querySelector('.flower-turn-summary-button') : row('question');
        insets.push(first && first.getBoundingClientRect().height > 0 ? first.getBoundingClientRect().top - view.getBoundingClientRect().top - parseFloat(getComputedStyle(view).paddingTop) : Infinity);
      }
      openingFrame = requestAnimationFrame(sampleOpening);
    };
    openingFrame = requestAnimationFrame(sampleOpening);
    try {
      await waitFor(() => Boolean(row('conclusion')) && root.querySelector<HTMLElement>('.flower-chat-transcript')?.dataset.flowerTailPreparing !== 'true');
      const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
      const editor = root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
      expect(editor.disabled).toBe(false);
      const reply = row('conclusion')!, top = reply.getBoundingClientRect().top;
      const process = viewport.querySelector<HTMLElement>('.flower-turn-summary-button')!;
      if (mode === 'full') {
        expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
        expect(viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight).toBeLessThanOrEqual(1);
      } else {
        const first = mode === 'unavailable' || mode === 'mixed' ? process : row('question')!;
        const box = first.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
        expect(box.height).toBeGreaterThan(0);
        expect(box.top).toBeGreaterThanOrEqual(bounds.top);
        expect(box.top - bounds.top).toBeLessThanOrEqual(parseFloat(getComputedStyle(viewport).paddingTop) + 2);
        expect(process.getBoundingClientRect().bottom).toBeLessThanOrEqual(top);
        expect(reply.getBoundingClientRect().bottom).toBeLessThanOrEqual(bounds.bottom);
        expect(process.getAttribute('aria-expanded')).toBe('false');
      }
      const offsets: number[] = [];
      const sample = () => { offsets.push(Math.abs(reply.getBoundingClientRect().top - top)); frame = requestAnimationFrame(sample); }; sample();
      if (mode === 'fill') await userEvent.fill(editor, 'Keep this draft');
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(loadingNotice(viewport)).toBeNull();
      expect(history).toHaveBeenCalledOnce();
      expect(root.querySelector('.flower-history-navigation[role="alert"]')).toBeNull();
      expect(Math.max(...offsets)).toBeLessThanOrEqual(1);
      cancelAnimationFrame(openingFrame);
      expect(insets.length).toBeGreaterThan(1);
      if (mode !== 'full') expect(Math.max(...insets)).toBeLessThanOrEqual(2);
      if (mode === 'reported' || mode === 'phone') await page.screenshot({ element: root, path: `__screenshots__/flower-readable-opening-${mode}.png` });
      if (mode === 'unavailable') {
        viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -40 }));
        await waitFor(() => Boolean(row('question')));
        expect(previews()).toHaveLength(1);
        expect(Math.max(...offsets)).toBeLessThanOrEqual(1);
      }
      if (mode === 'fill') expect(editor.value).toBe('Keep this draft');
      if (mode === 'mixed') {
        expect(row('question')).toBeNull();
        const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
        await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -640, preserveScroll: true });
        await waitFor(() => {
          const body = row('question')?.querySelector('.flower-message-block-stack-user')?.getBoundingClientRect();
          const bounds = viewport.getBoundingClientRect();
          return Boolean(body && body.height > 0 && Math.min(body.bottom, bounds.bottom) - Math.max(body.top, bounds.top) >= Math.min(24, body.height));
        });
        expect(turnRequest).toHaveBeenCalledOnce();
        expect(history).toHaveBeenCalledOnce();
        expect(row('question')!.textContent).toContain('What changed?');
        viewport.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!.click();
        await waitFor(() => previews().some(([, input]) => input.anchor_id === 'question' && input.direction === 'after' && !input.skip_folded));
        await waitFor(() => Boolean(viewport.querySelector('[data-flower-row-message-id="action-0"]')));
        expect(viewport.querySelector('.flower-turn-summary-button')?.getAttribute('aria-expanded')).toBe('true');
        expect(previews().length).toBeLessThanOrEqual(2);
      }
      if (mode === 'switch') {
        root.querySelector<HTMLButtonElement>('[data-thread-id="other-context"] .flower-thread-card-select-button')!.click();
        await waitFor(() => Boolean(row('peer-reply')));
        root.querySelector<HTMLButtonElement>('[data-thread-id="opening-context"] .flower-thread-card-select-button')!.click();
        await waitFor(() => Boolean(row('question')));
        expect(previews()).toHaveLength(0);
      }
    } finally { cancelAnimationFrame(frame); cancelAnimationFrame(openingFrame); }
  });

  it.each(['main', 'child'])('cancels a slow %s preview on Latest without reloading or installing it', async kind => {
    const mounted = kind === 'main' ? await mountContinuous(330, false, false, true) : await mountChild(330, false, true);
    const calls = () => 'history' in mounted ? mounted.history.mock.calls.length : mounted.loadChild.mock.calls.length;
    const { viewport, scroll } = mounted;
    const initial = calls();
    const hold = mounted.pauseNext();
    try {
      scroll(400, -100);
      await waitFor(() => calls() === initial + 1);
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(loadingNotice(viewport)).toBeNull();
      scroll(0, -400);
      await waitFor(() => Boolean(loadingNotice(viewport)));
      const notice = loadingNotice(viewport)!;
      const bounds = viewport.getBoundingClientRect();
      const column = kind === 'main' ? viewport.querySelector('.flower-transcript-stack')!.getBoundingClientRect() : bounds;
      const box = notice.getBoundingClientRect();
      expect(Math.abs((box.left + box.right - column.left - column.right) / 2)).toBeLessThanOrEqual(1);
      expect(box.top - bounds.top).toBeGreaterThanOrEqual(0);
      expect(box.top - bounds.top).toBeLessThan(20);
      expect(notice.querySelector('.flower-thread-wave')!.getBoundingClientRect().width).toBeGreaterThan(0);
      expect(document.querySelectorAll('.flower-history-loading-notice')).toHaveLength(1);
      expect(viewport.textContent).not.toContain(notice.textContent);
      const latest = document.querySelector<HTMLButtonElement>(kind === 'main' ? '.flower-chat-transcript + .flower-scroll-to-latest-float [data-flower-scroll-to-latest]' : '.flower-subagent-detail-window [data-flower-scroll-to-latest]')!;
      latest.click();
      await waitFor(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1);
    } finally { hold.resolve(); }
    await waitFor(() => !loadingNotice(viewport));
    expect(calls()).toBe(initial + 1);
    expect(viewport.querySelector('[data-flower-message-id$="entry-150"]')).toBeNull();
    expect(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
  });
  it.each(['main', 'child'])('reads a sealed %s page once without displacing the live tail', async kind => {
    const mounted = kind === 'main' ? await mountContinuous(330, false, false, true) : await mountChild(330, false, true);
    const calls = () => 'history' in mounted ? mounted.history.mock.calls.map(call => call[1]) : mounted.loadChild.mock.calls.map(call => call[2]!);
    const prefix = kind === 'main' ? 'entry-' : 'child-entry-';
    const { viewport, scroll } = mounted;
    const initial = calls().length;
    const tail = viewport.querySelector(`[data-flower-message-id="${prefix}329"]`);
    scroll(400, -100);
    await waitFor(() => Boolean(viewport.querySelector(`[data-flower-message-id="${prefix}150"]`)));
    expect(calls().slice(initial).map(input => [input.limit, Boolean(input.observer_id)])).toEqual([[40, false]]);
    if ('append' in mounted) {
      mounted.append(329, ' still streaming', calls()[0].reading_revision!);
      await waitFor(() => tail?.textContent?.includes('still streaming') === true);
    }
    const latest = document.querySelector<HTMLButtonElement>(kind === 'main' ? '.flower-chat-transcript + .flower-scroll-to-latest-float [data-flower-scroll-to-latest]' : '.flower-subagent-detail-window [data-flower-scroll-to-latest]')!;
    latest.click();
    await waitFor(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1);
    expect(viewport.querySelector(`[data-flower-message-id="${prefix}329"]`)).toBe(tail);
    expect(calls()).toHaveLength(initial + 1);
  });
  it('returns from paged history to the canonical latest window with one action', async () => {
    const { root, history, viewport, scroll, append } = await mountContinuous();
    expect(root.querySelector('[data-flower-scroll-to-latest]')).toBeNull();
    scroll(400, -100);
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="entry-150"]')));
    const latest = root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]');
    expect(latest).not.toBeNull();
    const count = history.mock.calls.length;
    expect(getComputedStyle(latest!.parentElement!).position).toBe('absolute');
    latest!.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => history.mock.calls.length > count && Boolean(root.querySelector('[data-flower-message-id="entry-329"]')));
    await waitFor(() => viewport.dataset.flowerTailPreparing !== 'true' && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1);
    const request = history.mock.calls.at(-1)![1];
    expect(request.anchor_id).toBeUndefined();
    expect(request.item_ids).toBeUndefined();
    expect(history.mock.calls.length).toBe(count + 1);
    expect(root.querySelector('[data-flower-scroll-to-latest]')).toBeNull();
    append(329, ' latest-button-live-growth', request.reading_revision!);
    await waitFor(() => root.querySelector('[data-flower-message-id="entry-329"]')?.textContent?.includes('latest-button-live-growth') === true);
    await new Promise(resolve => setTimeout(resolve, 250));
    expect(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
  });
  it('returns child history to its canonical latest window with one action', async () => {
    const { viewport, loadChild, scroll } = await mountChild();
    scroll(350, -100);
    await waitFor(() => Boolean(viewport.querySelector('[data-flower-message-id="child-entry-150"]')));
    const latest = document.querySelector<HTMLButtonElement>('.flower-subagent-detail-window [data-flower-scroll-to-latest]');
    expect(latest).not.toBeNull();
    const count = loadChild.mock.calls.length;
    latest!.click();
    await waitFor(() => loadChild.mock.calls.length > count && Boolean(viewport.querySelector('[data-flower-message-id="child-entry-329"]')));
    await waitFor(() => viewport.dataset.flowerTailPreparing !== 'true' && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1);
    const request = loadChild.mock.calls.at(-1)![2]!;
    expect(request.anchor_id).toBeUndefined();
    expect(request.item_ids).toBeUndefined();
    expect(loadChild.mock.calls.length).toBe(count + 1);
    expect(document.querySelector('.flower-subagent-detail-window [data-flower-scroll-to-latest]')).toBeNull();
  });

  it.each(['main', 'child'])('supersedes an in-flight %s history read when returning to latest', async kind => {
    const mounted = kind === 'main' ? await mountContinuous() : await mountChild();
    const { viewport, scroll, pauseNext } = mounted;
    const calls = () => 'history' in mounted ? mounted.history.mock.calls.length : mounted.loadChild.mock.calls.length;
    const id = kind === 'main' ? 'entry-329' : 'child-entry-329';
    const pending = pauseNext();
    try {
      scroll(350, -100);
      await waitFor(() => calls() === 2);
      const latest = document.querySelector<HTMLButtonElement>(kind === 'main'
        ? '.flower-chat-transcript + .flower-scroll-to-latest-float [data-flower-scroll-to-latest]'
        : '.flower-subagent-detail-window [data-flower-scroll-to-latest]');
      expect(latest).not.toBeNull();
      latest!.click();
      await waitFor(() => calls() === 3 && viewport.dataset.flowerTailPreparing !== 'true');
      await waitFor(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1);
      pending.resolve();
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(viewport.querySelector('[data-flower-message-id="' + id + '"]')).not.toBeNull();
      expect(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
      expect(calls()).toBe(3);
    } finally { pending.resolve(); }
  });

  it.each(['flower-chat-transcript', 'flower-subagent-detail-transcript'])('corrects late-mounted %s growth before paint without a viewport resize', async className => {
    await page.viewport(1280, 900);
    const viewport = document.createElement('div');
    viewport.className = className;
    viewport.style.cssText = 'position:fixed;inset:0 auto auto 0;width:600px;height:500px;display:block;';
    document.body.append(viewport);
    const root = createRoot(dispose => ({ dispose, scroll: createFlowerScrollTailController({
      reducedMotionPreferred: () => false, requestAnimationFrame: callback => requestAnimationFrame(callback), cancelAnimationFrame: id => cancelAnimationFrame(id),
    }) }));
    root.scroll.bind(viewport);
    const stack = document.createElement('div');
    const preceding = document.createElement('div');
    const anchor = document.createElement('div');
    anchor.dataset.flowerMessageId = 'late-mounted-anchor';
    anchor.style.height = '80px';
    stack.append(preceding, anchor); viewport.append(stack);
    try {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      root.scroll.stopFollowing(); root.scroll.preserveLayoutAnchor(anchor);
      const top = anchor.getBoundingClientRect().top;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      preceding.style.height = '700px';
      // No manual flush or notification: the bound content observer must own
      // this before-paint correction even though binding preceded insertion.
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
      expect(Math.abs(anchor.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
      expect(viewport.scrollTop).toBeGreaterThan(600);
      const from = viewport.scrollTop;
      const room = viewport.style.getPropertyValue('--flower-reading-tail-space');
      expect(parseFloat(room)).toBeGreaterThan(200);
      // Synthetic reading room is not the real tail and must leave a return action.
      expect(root.scroll.nearBottom()).toBe(false);
      expect(root.scroll.showLatest()).toBe(true);
      root.scroll.scrollToBottom({ smooth: true });
      expect(viewport.scrollTop).toBe(from);
      expect(viewport.style.getPropertyValue('--flower-reading-tail-space')).toBe(room);
      await new Promise(resolve => setTimeout(resolve, 80));
      expect(viewport.scrollTop).toBeLessThan(from);
      expect(viewport.style.getPropertyValue('--flower-reading-tail-space')).toBe(room);
      await waitFor(() => viewport.style.getPropertyValue('--flower-reading-tail-space') === '');
      expect(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
    } finally { root.scroll.dispose(); root.dispose(); viewport.remove(); }
  });
  it.each(['flower-chat-transcript', 'flower-subagent-detail-transcript'])('keeps real content visible through large automatic folds in %s', async className => {
    await page.viewport(1280, 900);
    const viewport = document.createElement('div');
    viewport.className = className;
    viewport.style.cssText = 'position:fixed;inset:0 auto auto 0;width:600px;height:500px;display:block;padding:0;';
    const stack = document.createElement('div');
    stack.style.height = '1400px';
    viewport.append(stack); document.body.append(viewport);
    let moving = true;
    const root = createRoot(dispose => ({ dispose, scroll: createFlowerScrollTailController({
      smoothContentGrowth: true, reducedMotionPreferred: () => false,
      requestAnimationFrame: callback => requestAnimationFrame(callback), cancelAnimationFrame: id => cancelAnimationFrame(id),
    }) }));
    const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const expectTail = () => {
      expect(viewport.style.getPropertyValue('--flower-reading-tail-space')).toBe('');
      expect(viewport.scrollTop).toBe(Math.max(0, stack.offsetHeight - viewport.clientHeight));
      expect(stack.getBoundingClientRect().bottom).toBeGreaterThan(viewport.getBoundingClientRect().top);
      expect(root.scroll.followingLatest()).toBe(true);
      expect(root.scroll.showLatest()).toBe(false);
    };
    try {
      root.scroll.bind(viewport); root.scroll.scrollToBottom();
      expect(viewport.scrollTop).toBe(900);
      root.scroll.beginAutomaticFold(() => moving);
      for (const height of [1300, 1100, 800, 600, 300]) {
        stack.style.height = height + 'px'; await frame(); expectTail();
      }
      moving = false; root.scroll.measureAfterLayout(); await frame(); expectTail();
      // A second fold and new output cannot revive an obsolete destination.
      stack.style.height = '1500px'; root.scroll.scrollToBottom();
      moving = true; root.scroll.beginAutomaticFold(() => moving);
      stack.style.height = '700px'; await frame(); expectTail();
      moving = false; root.scroll.measureAfterLayout(); await frame(); expectTail();
      root.scroll.onWheel({ target: viewport, deltaY: -100 } as unknown as WheelEvent);
      viewport.scrollTop -= 100; root.scroll.onScroll();
      expect(root.scroll.followingLatest()).toBe(false);
      expect(root.scroll.showLatest()).toBe(true);
      stack.style.height = '900px'; root.scroll.measureAfterLayout(); await frame();
      expect(viewport.scrollTop).toBe(100);
      root.scroll.scrollToBottom({ smooth: true });
      await waitFor(() => viewport.scrollTop === 400); expectTail();
    } finally { root.scroll.dispose(); root.dispose(); viewport.remove(); }
  });
  it.each([1, 12])('keeps settled text still when a delayed page adds %i older turns', async count => {
    const [engaged, resume] = createSignal(false);
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'short-collapsed-tail', messages: [] });
    const peer = thread({ thread_id: 'short-peer', messages: [{ id: 'peer-answer', turn_id: 'peer-turn', role: 'assistant', content: 'Peer answer.', status: 'complete', created_at_ms: 1 }] });
    const held = deferred<void>();
    const items: FlowerRuntimeCurrentItem[] = [
      ...Array.from({ length: count }, (_, index): FlowerRuntimeCurrentItem => ({
        id: `older-${index}`, kind: 'assistant', turn_id: `older-turn-${index}`, run_id: `older-run-${index}`,
        text: `Earlier answer ${index}.\n\nA paragraph that is only loaded when the reader requests previous history.`, ordinal: index + 1,
      })),
      { id: 'short-user', kind: 'user', text: 'Please fix the documentation.', turn_id: 'tail', run_id: 'tail-run', ordinal: count + 1 },
      { id: 'short-tool', kind: 'tool', turn_id: 'tail', run_id: 'tail-run', ordinal: count + 2,
        activity: { item_id: 'short-tool', tool_id: 'short-tool', kind: 'tool', tool_name: 'terminal_exec', status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: { label: 'Check documentation', renderer: 'terminal', payload: { command: 'check-docs', output: 'Done' } } } },
    ] satisfies FlowerRuntimeCurrentItem[];
    for (const item of items) Object.assign(item, { canonical_ordinal: item.ordinal });
    let first = true;
    const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
      if (_id === peer.thread_id) return liveBootstrap(peer);
      if (request.anchor_id) await held.promise;
      const selected = first ? items.slice(-2) : selectPage(items, request); first = false;
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: selected,
        window: { ...pageBounds(items, selected), leaf_id: 'short-tail-leaf' },
        turns: [...new Set(selected.map(item => item.turn_id!))].map(id => ({
          turn_id: id, run_id: items.find(item => item.turn_id === id)!.run_id!, started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T00:01:00Z',
          outcome: id === 'tail' ? 'failed' : 'completed', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000, final_boundary_complete: id !== 'tail',
          final_item_ids: selected.filter(item => item.turn_id === id && item.kind === 'assistant').map(item => item.id),
        })) };
      return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed, peer], loadHistory: history,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'short-reader', summaries: [seed, peer] };
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { get engaged() { return engaged(); }, focusThreadRequest: { request_id: 'short-tail', thread_id: seed.thread_id } });
    root.style.height = '780px';
    const viewport = () => root.querySelector<HTMLDivElement>('.flower-chat-transcript')!;
    await waitFor(() => Boolean(root.querySelector('.flower-turn-summary-button')) && viewport()?.dataset.flowerTailPreparing !== 'true');
    await new Promise(resolve => setTimeout(resolve, 200));
    const user = root.querySelector<HTMLElement>('[data-flower-message-id="short-user"]')!;
    const summary = root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    expect(summary.getAttribute('aria-expanded')).toBe('false');
    expect(viewport().scrollHeight).toBe(viewport().clientHeight);
    let top = user.getBoundingClientRect().top;
    const samples: number[] = [];
    let sampling = true;
    const sample = () => { if (sampling) { samples.push(user.getBoundingClientRect().top); requestAnimationFrame(sample); } };
    requestAnimationFrame(sample);
    try {
      resume(true);
      viewport().dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
      await waitFor(() => Boolean(loadingNotice(viewport())));
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(Math.max(...samples.map(value => Math.abs(value - top)))).toBeLessThanOrEqual(1);
      held.resolve();
      await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="older-0"]')));
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(Math.max(...samples.map(value => Math.abs(value - top)))).toBeLessThanOrEqual(1);
      expect(Math.abs(user.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
      top = user.getBoundingClientRect().top;
      sampling = false;
      expect(root.querySelector('.flower-turn-summary-button')).toBe(summary);
      expect(summary.getAttribute('aria-expanded')).toBe('false');
      const reserved = parseFloat(viewport().style.getPropertyValue('--flower-reading-tail-space'));
      expect(reserved).toBeGreaterThan(200);
      // Resizing the composer/viewport must preserve the same screen anchor.
      root.style.height = '860px';
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(Math.abs(user.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
      root.style.height = '780px';
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(Math.abs(user.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
      // Reclaim trailing room only as it leaves the reading viewport. Its
      // removal never moves existing content, including during return visits.
      for (const next of [0, 80, 0, 120, 0]) {
        const before = viewport().scrollTop;
        const previousTop = user.getBoundingClientRect().top;
        viewport().dispatchEvent(new WheelEvent('wheel', { deltaY: next - before, bubbles: true }));
        viewport().scrollTop = next;
        const accepted = viewport().scrollTop;
        viewport().dispatchEvent(new Event('scroll'));
        await new Promise(resolve => setTimeout(resolve, 80));
        expect(Math.abs(user.getBoundingClientRect().top - (previousTop + before - accepted))).toBeLessThanOrEqual(1);
        expect(summary.getAttribute('aria-expanded')).toBe('false');
      }
      if (count === 12) expect(viewport().style.getPropertyValue('--flower-reading-tail-space')).toBe('');
      const disclosureTop = summary.getBoundingClientRect().top;
      summary.click();
      await waitFor(() => summary.getAttribute('aria-expanded') === 'true');
      await new Promise(resolve => setTimeout(resolve, 250));
      expect(Math.abs(summary.getBoundingClientRect().top - disclosureTop)).toBeLessThanOrEqual(1);
      summary.click();
      await waitFor(() => summary.getAttribute('aria-expanded') === 'false');
      await new Promise(resolve => setTimeout(resolve, 250));
      expect(Math.abs(summary.getBoundingClientRect().top - disclosureTop)).toBeLessThanOrEqual(1);
      const calls = history.mock.calls.length;
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(history.mock.calls.length).toBe(calls);
      root.querySelector<HTMLButtonElement>('[data-thread-id="short-peer"] .flower-thread-card-select-button')!.click();
      await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="peer-answer"]')) && viewport().dataset.flowerTailPreparing !== 'true');
      expect(viewport().style.getPropertyValue('--flower-reading-tail-space')).toBe('');
      expect(viewport().scrollHeight - viewport().clientHeight - viewport().scrollTop).toBeLessThanOrEqual(1);
    } finally { sampling = false; held.resolve(); }
  });
  it.each(['main', 'child', 'compaction'] as const)('keeps a certified folded %s sequence together across retained history islands', async target => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'folded-islands', messages: [] });
    const items: FlowerRuntimeCurrentItem[] = [
      { id: 'request', kind: 'user' as const, text: 'Inspect files', turn_id: 'work', run_id: 'run', ordinal: 1 },
      ...Array.from({ length: 100 }, (_, i): FlowerRuntimeCurrentItem => ({ id: `island-${i}`, kind: 'tool', turn_id: 'work', run_id: 'run', ordinal: i + 2,
        activity: { item_id: `island-${i}`, tool_id: `island-${i}`, kind: 'tool', tool_name: 'terminal_exec', status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: { label: `Inspect ${i}`, renderer: 'terminal', payload: { command: 'pwd', output: 'Done' } } } })),
      { id: 'answer', kind: 'assistant' as const, text: 'Complete', turn_id: 'work', run_id: 'run', ordinal: 102 },
    ].map(item => ({ ...item, canonical_ordinal: item.ordinal * 2 }));
    if (target === 'compaction') {
      const answer = items.pop()!;
      items.push(...[102, 103].map(ordinal => ({ ...items[1], id: `after-${ordinal}`, ordinal, canonical_ordinal: ordinal * 2,
        activity: { ...items[1].activity!, item_id: `after-${ordinal}`, tool_id: `after-${ordinal}` } })),
        { ...answer, ordinal: 104, canonical_ordinal: 208 });
    }
    const selected = items.filter(item => [1, 2, 3, 50, 51, 100, 101, 102, 103, 104].includes(item.ordinal));
    const turns = [{ turn_id: 'work', run_id: 'run', started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T00:01:00Z',
      outcome: 'completed' as const, elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000, final_boundary_complete: true, final_item_ids: ['answer'] }];
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: selected, turns,
      window: { ...pageBounds(items, selected, { anchor_id: 'island-50', skip_folded: 'tools' }), leaf_id: 'folded-leaf' } };
    const compaction = { operation_id: 'island-compaction', turn_id: 'work', run_id: 'run', canonical_ordinal: 203,
      phase: 'complete' as const, status: 'compacted' as const, updated_at_ms: 1 };
    const context = target === 'compaction' ? { context_compactions: [compaction], timeline_decorations: [{
      decoration_id: compaction.operation_id, kind: 'context_compaction' as const, ordinal: 203,
      anchor: { target_kind: 'message' as const, message_id: 'island-99', edge: 'after' as const }, compaction,
    }] } : {};
    const history = vi.fn(async () => ({ current, thread: { ...applyFlowerRuntimeCurrentView(seed, current), ...context }, ...context }));
    const held = deferred<void>();
    const pages = vi.fn(async (_id: string, request: import('../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerHistoryPageRequest, signal: AbortSignal) => {
      await held.promise; signal.throwIfAborted();
      const selected = selectPage(items, request);
      return { thread_id: seed.thread_id, leaf_id: 'folded-leaf', ...pageBounds(items, selected), items: selected, turns };
    });
    const summary = subagentSummary({ parent_thread_id: 'island-parent', thread_id: seed.thread_id, status: 'completed' });
    const parent = thread({ thread_id: summary.parent_thread_id, subagents: [summary], messages: [{ id: 'spawn-message', role: 'assistant', content: '', status: 'complete', created_at_ms: 100, turn_id: 'parent-turn',
      blocks: [activityTimeline({ thread_id: summary.parent_thread_id, turn_id: 'parent-turn', run_id: 'parent-run', items: [activityItem({ item_id: 'spawn', tool_id: 'spawn', tool_name: 'subagents', renderer: 'subagent_operation', status: 'success',
        payload: { action: 'spawn', targets: [{ thread_id: summary.thread_id, task_name: summary.task_name, status: 'completed' }], requested_count: 1 } })] })] }] });
    const child = target === 'child', selectedThread = child ? parent : seed;
    const bodies = vi.fn();
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [selectedThread], loadHistory: child ? async () => liveBootstrap(parent) : history, loadHistoryPage: pages, loadHistoryBody: bodies,
      loadSubagentDetail: async () => ({ summary, current, window: current.window }),
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'island-reader', summaries: [selectedThread] };
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { focusThreadRequest: { request_id: 'open-islands', thread_id: selectedThread.thread_id } });
    root.style.height = '780px';
    if (child) {
      await waitFor(() => Boolean(root.querySelector('[data-flower-subagent-capsule]')));
      root.querySelector<HTMLButtonElement>('[data-flower-subagent-capsule]')!.click();
      await waitFor(() => Boolean(document.querySelector('.flower-subagent-detail-transcript')));
    }
    const surface = child ? document.querySelector<HTMLElement>('.flower-subagent-detail-transcript')! : root;
    await waitFor(() => Boolean(surface.querySelector('.flower-turn-summary-button')));
    await waitFor(() => (child ? surface : root.querySelector('.flower-chat-transcript'))?.getAttribute('data-flower-tail-preparing') !== 'true');
    await new Promise(resolve => setTimeout(resolve, 300));
    surface.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!.click();
    await waitFor(() => Boolean(surface.querySelector('.flower-tool-sequence-toggle')));
    const expectedGroups = target === 'compaction' ? 2 : 1;
    expect(surface.querySelectorAll('.flower-tool-sequence-toggle')).toHaveLength(expectedGroups);
    expect(pages).not.toHaveBeenCalled();
    const toggle = surface.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toBe('Consecutive tool calls');
    toggle.click();
    await waitFor(() => pages.mock.calls.length === 1);
    toggle.click();
    await waitFor(() => pages.mock.calls[0][2].aborted);
    toggle.click();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(pages).toHaveBeenCalledTimes(1);
    held.resolve();
    await waitFor(() => surface.querySelectorAll('[data-flower-row-message-id]').length === items.length, 5000);
    await new Promise(resolve => setTimeout(resolve, 300));
    if (child) {
      // Once the only sequence is complete the child turn owns the disclosure.
      const turn = surface.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
      expect(toggle.isConnected).toBe(false);
      expect(surface.querySelector('.flower-tool-sequence-toggle')).toBeNull();
      expect(turn.getAttribute('aria-expanded')).toBe('true');
      expect(turn.querySelector('[data-flower-stat="calls"]')?.textContent).toBe('100 tool calls');
      turn.click();
      expect(surface.querySelector('.flower-turn-summary-button')).toBe(turn);
      expect(turn.getAttribute('aria-expanded')).toBe('false');
      expect(turn.querySelector('[data-flower-stat="calls"]')?.textContent).toBe('100 tool calls');
    } else {
      expect(toggle.textContent).toContain('100');
      toggle.click();
      expect(surface.querySelectorAll('.flower-tool-sequence-toggle')).toHaveLength(expectedGroups);
      expect(surface.querySelector('.flower-tool-sequence-toggle')).toBe(toggle);
      expect(toggle.textContent).toBe('100 tool calls');
    }
    expect(pages).toHaveBeenCalledTimes(5);
    expect(bodies).not.toHaveBeenCalled();
  });

  it('publishes a partial ordered baseline without fetching the rest of its tool group', async () => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'atomic-history', messages: [] });
    const held = deferred<void>();
    const items: FlowerRuntimeCurrentItem[] = [
      { id: 'start', kind: 'user', text: 'Inspect files', turn_id: 'large', run_id: 'large-run', ordinal: 1 },
      ...Array.from({ length: 180 }, (_, i): FlowerRuntimeCurrentItem => ({ id: `call-${i}`, kind: 'tool', turn_id: 'large', run_id: 'large-run', ordinal: i + 2,
        activity: { item_id: `call-${i}`, tool_id: `call-${i}`, kind: 'tool', tool_name: 'terminal_exec', status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: { label: `Inspect file ${i}`, renderer: 'terminal', payload: { command: `echo ${i}`, output: 'Done' } } } })),
      { id: 'done', kind: 'assistant', text: 'Complete', turn_id: 'large', run_id: 'large-run', ordinal: 182 },
      { id: 'tail-user', kind: 'user', text: 'Another request', turn_id: 'tail', run_id: 'tail-run', ordinal: 183 },
      { id: 'tail-final', kind: 'assistant', text: 'Latest answer.\n\n'.repeat(80), turn_id: 'tail', run_id: 'tail-run', ordinal: 184 },
    ].map(value => ({ ...value, kind: value.kind as FlowerRuntimeCurrentItem['kind'], canonical_ordinal: value.ordinal }));
    const events: FlowerLiveStreamEnvelope[] = [];
    let wake: (() => void) | undefined;
    let first = true;
    let preparing = false;
    const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
      if (request.anchor_id && request.direction === 'before') { preparing = true; await held.promise; }
      const selected = first ? items.slice(-2) : selectPage(items, request); first = false;
      const ids = new Set(selected.map(item => item.id));
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: selected,
        window: { ...pageBounds(items, selected), leaf_id: 'leaf' },
        turns: ['large', 'tail'].filter(id => selected.some(item => item.turn_id === id)).map(id => ({
          turn_id: id, run_id: `${id}-run`, started_at: id === 'large' ? '2026-10-01T00:00:00Z' : '2026-10-02T00:00:00Z',
          ended_at: id === 'large' ? '2026-10-01T00:01:00Z' : '2026-10-02T00:01:00Z', outcome: 'completed', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000,
          final_boundary_complete: true, final_item_ids: [id === 'large' ? 'done' : 'tail-final'].filter(id => ids.has(id)),
        })) };
      if (request.item_ids && request.observer_id) {
        events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: request.reading_revision, current, window: current.window });
        wake?.();
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'atomic-reader', summaries: [seed] };
        const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
        try { while (!signal.aborted) { const next = events.shift(); if (next) yield next; else await new Promise<void>(resolve => { wake = resolve; }); } }
        finally { signal.removeEventListener('abort', abort); }
      },
    }, { focusThreadRequest: { request_id: 'atomic', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="tail-final"]')));
    await new Promise(resolve => setTimeout(resolve, 300));
    const retained = root.querySelector('[data-flower-message-id="tail-final"]');
    const viewport = root.querySelector<HTMLDivElement>('.flower-chat-transcript')!;
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -900, bubbles: true }));
    viewport.scrollTop = 0; viewport.dispatchEvent(new Event('scroll'));
    await waitFor(() => preparing);
    await waitFor(() => Boolean(loadingNotice(viewport)));
    const loading = loadingNotice(viewport)!;
    expect(loading.querySelectorAll('.flower-thread-wave-bar')).toHaveLength(4);
    expect(getComputedStyle(loading.querySelector('.flower-thread-wave-bar')!).animationName).toBe('flower-thread-wave');
    expect(root.querySelector('[data-flower-turn-id="large"]')).toBeNull();
    held.resolve();
    await waitFor(() => Boolean(root.querySelector('[data-flower-turn-id="large"] .flower-turn-summary-button')));
    const summary = root.querySelector<HTMLButtonElement>('[data-flower-turn-id="large"] .flower-turn-summary-button')!;
    summary.click();
    await waitFor(() => root.querySelector('.flower-tool-sequence-toggle')?.textContent?.includes('Consecutive tool calls') === true);
    expect(root.querySelector('[data-flower-message-id="tail-final"]')).toBe(retained);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });
  it('automatically completes an expanded 680-call group without replacing inspected rows', async () => {
    const [engaged, resume] = createSignal(false);
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'complete-turn-history', messages: [] });
    const held = deferred<void>();
    const items: FlowerRuntimeCurrentItem[] = [
      { id: 'large-user', kind: 'user', text: 'Inspect the complete sequence.', turn_id: 'large', run_id: 'large-run', ordinal: 1 },
      ...Array.from({ length: 680 }, (_, i): FlowerRuntimeCurrentItem => ({ id: `tool-${i}`, kind: 'tool', turn_id: 'large', run_id: 'large-run', ordinal: i + 2,
        activity: { item_id: `tool-${i}`, tool_id: `tool-${i}`, kind: 'tool', tool_name: 'terminal_exec', status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: { label: `Inspect file ${i}`, renderer: 'terminal', payload: { command: `echo ${i}`, output: 'Complete result' } } } })),
      { id: 'pending-thought', kind: 'thinking', turn_id: 'large', run_id: 'large-run', ordinal: 682, text: 'Preview',
        body: { field: 'content', source_id: 'pending-thought', bytes: 8000, preview_bytes: 7 } },
      { id: 'large-final', kind: 'assistant', turn_id: 'large', run_id: 'large-run', ordinal: 683, text: 'Complete answer.' },
      { id: 'tail-user', kind: 'user', turn_id: 'tail', run_id: 'tail-run', ordinal: 684, text: 'Another request.' },
      { id: 'tail-answer', kind: 'assistant', turn_id: 'tail', run_id: 'tail-run', ordinal: 685, text: 'Latest answer.' },
    ].map(value => ({ ...value, kind: value.kind as FlowerRuntimeCurrentItem['kind'], canonical_ordinal: value.ordinal * 2 }));
    const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
      if (request.anchor_id) await held.promise;
      const selected = selectPage(items, request), ids = new Set(selected.map(item => item.id));
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: selected,
        window: { ...pageBounds(items, selected), leaf_id: 'complete-leaf' },
        turns: ['large', 'tail'].filter(id => selected.some(item => item.turn_id === id)).map(id => ({
          turn_id: id, run_id: `${id}-run`, started_at: id === 'large' ? '2026-10-01T00:00:00Z' : '2026-10-02T00:00:00Z',
          ended_at: id === 'large' ? '2026-10-01T00:01:00Z' : '2026-10-02T00:01:00Z', outcome: 'completed',
          elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000, final_boundary_complete: true,
          final_item_ids: [id === 'large' ? 'large-final' : 'tail-answer'].filter(id => ids.has(id)),
        })) };
      return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
    });
    const pageHeld = deferred<void>();
    const pages = vi.fn(async (_id: string, request: import('../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerHistoryPageRequest) => {
      await pageHeld.promise;
      const view = await history(_id, request);
      history.mock.calls.pop();
      return { thread_id: seed.thread_id, leaf_id: 'complete-leaf', ...pageBounds(items, [...view.current.items ?? []]), items: view.current.items ?? [], turns: view.current.turns ?? [] };
    });
    const body = vi.fn(async () => { throw new Error('Unopened thinking must not read its body'); });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history, loadHistoryPage: pages, loadHistoryItem: body,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'complete-reader', summaries: [seed] };
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { get engaged() { return engaged(); }, focusThreadRequest: { request_id: 'complete-history', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="tail-answer"]')));
    expect(history).toHaveBeenCalledOnce();
    held.resolve();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="tail-answer"]')));
    await waitFor(() => Boolean(root.querySelector('[data-flower-turn-id="large"] .flower-turn-summary-button')));
    const summary = root.querySelector<HTMLButtonElement>('[data-flower-turn-id="large"] .flower-turn-summary-button')!;
    resume(true);
    summary.click();
    await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-toggle')));
    let group = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    expect(group.textContent).toBe('Consecutive tool calls');
    expect(history).toHaveBeenCalledOnce();
    if (group.getAttribute('aria-expanded') === 'false') group.click();
    await waitFor(() => group.closest('.flower-tool-sequence-node')?.getAttribute('data-state') === 'open');
    const inspected = root.querySelector('[data-flower-activity-item-id="tool-679"]');
    expect(inspected).not.toBeNull();
    const viewport = root.querySelector<HTMLDivElement>('.flower-chat-transcript')!;
    const identity = group.closest<HTMLElement>('.flower-tool-sequence-node')!.dataset.flowerSequence;
    const focused = inspected!.querySelector<HTMLButtonElement>('button')!;
    focused.focus({ preventScroll: true });
    const selected = inspected!.querySelector('.flower-activity-inline-title')!;
    const range = document.createRange(); range.selectNodeContents(selected);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    const selectedText = document.getSelection()!.toString();
    inspected!.scrollIntoView({ block: "center" });
    viewport.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const inspectedTop = inspected!.getBoundingClientRect().top;
    expect(root.querySelector('.flower-history-gap-button')).toBeNull();
    await waitFor(() => Boolean(root.querySelector('.flower-history-loading-notice')));
    expect(root.querySelectorAll('.flower-history-loading-notice')).toHaveLength(1);
    const visualOffsets: number[] = [];
    let sampleFrame = 0;
    const samplePosition = () => {
      visualOffsets.push(Math.abs(inspected!.getBoundingClientRect().top - inspectedTop));
      sampleFrame = requestAnimationFrame(samplePosition);
    };
    sampleFrame = requestAnimationFrame(samplePosition);
    pageHeld.resolve();
    // Expansion itself owns finite, progressive completion; no further wheel
    // event or full-content button is needed to acquire the missing records.
    await waitFor(() => root.querySelector('.flower-tool-sequence-toggle')?.textContent?.includes('680 tool calls') === true, 8000);
    group = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    expect(group.closest<HTMLElement>('.flower-tool-sequence-node')!.dataset.flowerSequence).toBe(identity);
    expect(group.getAttribute('aria-expanded')).toBe('true');
    expect(group.textContent).not.toMatch(/thinking segment/i);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    cancelAnimationFrame(sampleFrame);
    expect(Math.max(...visualOffsets)).toBeLessThanOrEqual(1);
    await waitFor(() => !root.querySelector('.flower-history-loading-notice'));
    expect(Math.abs(inspected!.getBoundingClientRect().top - inspectedTop)).toBeLessThanOrEqual(1);
    expect(pages.mock.calls.length).toBeLessThanOrEqual(18);
    expect(new Set(pages.mock.calls.map(([, input]) => input.direction + ':' + input.anchor_id)).size).toBe(pages.mock.calls.length);
    expect(document.activeElement).toBe(focused);
    expect(document.getSelection()!.toString()).toBe(selectedText);
    document.getSelection()!.removeAllRanges();
    const calls = history.mock.calls.length;
    for (let pass = 0; pass < 3; pass++) {
      viewport.scrollTop = 0; viewport.dispatchEvent(new Event('scroll'));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      viewport.scrollTop = viewport.scrollHeight; viewport.dispatchEvent(new Event('scroll'));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      expect(root.querySelector('.flower-tool-sequence-toggle')).toBe(group);
      expect(group.textContent).toContain('680 tool calls');
      expect(group.getAttribute('aria-expanded')).toBe('true');
      expect(root.querySelector('[data-flower-activity-item-id="tool-679"]')).toBe(inspected);
    }
    group.click();
    await waitFor(() => group.closest('.flower-tool-sequence-node')?.getAttribute('data-state') === 'closed');
    viewport.scrollTop = 0; viewport.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(group.getAttribute('aria-expanded')).toBe('false');
    expect(history.mock.calls.length).toBe(calls);
    expect(body).not.toHaveBeenCalled();
    expect(history.mock.calls.every(([, request]) => (request.limit ?? request.item_ids?.length ?? 150) <= 150)).toBe(true);
  });

  it('observes a previously missing running tool and cancels completion on collapse', async () => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'active-group-history', messages: [] });
    let version = 1;
    const events: FlowerLiveStreamEnvelope[] = [];
    let wake: (() => void) | undefined;
    const items: FlowerRuntimeCurrentItem[] = [
      { id: 'request', kind: 'user' as const, ordinal: 1, text: 'Inspect files', turn_id: 'work', run_id: 'run' },
      ...Array.from({ length: 200 }, (_, i): FlowerRuntimeCurrentItem => ({ id: 'call-' + i, kind: 'tool', turn_id: 'work', run_id: 'run', ordinal: i + 2,
        activity: { item_id: 'call-' + i, tool_id: 'call-' + i, kind: 'tool', tool_name: 'terminal_exec', status: i === 45 ? 'running' : 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: { label: 'Inspect file ' + i, renderer: 'terminal', payload: { command: 'echo ' + i } } } })),
    ].map(item => ({ ...item, canonical_ordinal: item.ordinal * 2 }));
    const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
      const ids = new Set([...selectPage(items, request).map(item => item.id), ...request.retain_item_ids ?? []]);
      const selected = items.filter(item => ids.has(item.id));
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'active', turn_id: 'work', run_id: 'run', view_version: version,
        run_progress: { phase: 'streaming' }, items: selected, turns: [{ turn_id: 'work', run_id: 'run', started_at: '2026-10-01T00:00:00Z', elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, final_boundary_complete: false, final_item_ids: [] }],
        window: { leaf_id: 'active-leaf', ...pageBounds(items, selected) } };
      return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
    });
    let resolvePage!: () => void;
    const pages = vi.fn(async (_id: string, request: import('../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerHistoryPageRequest, _signal: AbortSignal) => {
      await new Promise<void>(resolve => { resolvePage = resolve; });
      const selected = selectPage(items, request);
      return { thread_id: seed.thread_id, leaf_id: 'active-leaf', ...pageBounds(items, selected), items: selected };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history, loadHistoryPage: pages,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'active-reader', summaries: [seed] };
        const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
        try { while (!signal.aborted) { const value = events.shift(); if (value) yield value; else await new Promise<void>(resolve => { wake = resolve; }); } }
        finally { signal.removeEventListener('abort', abort); }
      },
    }, { focusThreadRequest: { request_id: 'active-history', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-toggle')));
    let toggle = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    // The live group's automatic opening cannot walk history by itself.
    await new Promise(resolve => setTimeout(resolve, 180)); expect(pages).not.toHaveBeenCalled();
    if (toggle.getAttribute('aria-expanded') === 'true') { toggle.click(); await waitFor(() => toggle.closest('.flower-tool-sequence-node')?.getAttribute('data-state') === 'closed'); }
    toggle.click(); await waitFor(() => pages.mock.calls.length === 1);
    await waitFor(() => Boolean(root.querySelector('.flower-history-loading-notice')));
    toggle.click(); await waitFor(() => !root.querySelector('.flower-history-loading-notice'));
    expect(pages.mock.calls[0][2].aborted).toBe(true);
    toggle.click(); await new Promise(resolve => setTimeout(resolve, 50)); expect(pages).toHaveBeenCalledOnce();
    resolvePage(); await waitFor(() => pages.mock.calls.length === 2);
    resolvePage();
    await waitFor(() => history.mock.calls.some(([, request]) => request.retain_item_ids?.includes('call-45')));
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="call-45"]')));
    const observed = history.mock.calls.at(-1)![1];
    expect(observed.retain_item_ids!.length + (observed.limit ?? 50) + 2).toBeLessThanOrEqual(150);
    const active = items.find(item => item.id === 'call-45')!;
    const replacement = { ...active, activity: { ...active.activity, status: 'success' } };
    items[items.indexOf(active)] = replacement;
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: observed.reading_revision,
      update: { thread_id: seed.thread_id, turn_id: 'work', run_id: 'run', base_version: version++, view_version: version,
        facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } }, items: [{ kind: 'replace', item_id: active.id, item: replacement }] } }); wake?.();
    await waitFor(() => !root.querySelector('.flower-tool-sequence-running'));
    const output: FlowerRuntimeCurrentItem = { id: 'continued-output', kind: 'assistant', ordinal: 202, canonical_ordinal: 404, turn_id: 'work', run_id: 'run', text: 'Continued live output', live: true };
    items.push(output);
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: observed.reading_revision,
      update: { thread_id: seed.thread_id, turn_id: 'work', run_id: 'run', base_version: version++, view_version: version,
        facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } }, items: [{ kind: 'add', item_id: output.id, item: output }] } }); wake?.();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="continued-output"]')));

    toggle = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    toggle.click();
    await waitFor(() => !root.querySelector('.flower-history-loading-notice'));
    if (pages.mock.calls.length > 2) resolvePage();
    expect(root.querySelector('.flower-history-gap-button')).toBeNull();
  });

  it.each(['main-wheel', 'main-keyboard', 'child-wheel', 'child-keyboard', 'main-toggle', 'child-toggle', 'main-tools', 'child-tools', 'main-stream', 'child-stream', 'main-opening', 'child-opening'])('reaches preceding dialogue with one %s read through a folded turn', async mode => {
    const opening = mode.endsWith('opening');
    const [engaged, resume] = createSignal(opening);
    const child = mode.startsWith('child');
    const race = mode.endsWith('toggle'), toolsOnly = mode.endsWith('tools'), streaming = mode.endsWith('stream');
    const events: FlowerLiveStreamEnvelope[] = [];
    let wake: (() => void) | undefined;
    let version = 1;
    const hold = deferred<void>();
    let skippedSignal: AbortSignal | undefined;
    let installedRevision: number | undefined;
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'folded-history', messages: [] });
    const items: FlowerRuntimeCurrentItem[] = [
      { id: 'earliest-user', kind: 'user' as const, text: 'The original request', turn_id: 'work', run_id: 'work', ordinal: 1 },
      ...Array.from({ length: 100 }, (_, i): FlowerRuntimeCurrentItem => ({
        id: `folded-${i}`, kind: 'tool', turn_id: 'work', run_id: 'work', ordinal: i + 2,
        activity: { item_id: `folded-${i}`, tool_id: `folded-${i}`, kind: 'tool', tool_name: 'terminal_exec',
          status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: { label: `Inspect ${i}`, renderer: 'terminal', payload: { command: 'pwd', output: 'Done' } } },
      })),
    ].map(item => ({ ...item, canonical_ordinal: item.ordinal }));
    if (streaming) items.push({ id: 'live-tail', kind: 'assistant', turn_id: 'active', run_id: 'active', ordinal: 102, canonical_ordinal: 102, text: 'Live output', live: true });
    const history = vi.fn(async (_id: string, request: FlowerHistoryRequest, signal?: AbortSignal) => {
      if (request.observer_id) installedRevision = request.reading_revision;
      if (race && request.skip_folded) { skippedSignal = signal; await hold.promise; }
      const selected = request.anchor_id || request.item_ids ? selectPage(items, request) : items.slice(-50);
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: streaming ? 'active' : 'idle', view_version: version,
        ...(streaming ? { turn_id: 'active', run_id: 'active', run_progress: { phase: 'streaming' as const } } : {}),
        items: selected, window: { ...pageBounds(items, selected, request), leaf_id: 'folded-leaf' },
        turns: [{ turn_id: 'work', run_id: 'work', started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T00:14:02Z',
          outcome: 'interrupted', elapsed_ms: 842000, waiting_ms: 0, work_duration_ms: 842000,
          final_item_ids: [], final_boundary_complete: false }] };
      if (streaming && request.skip_folded) {
        const update = { thread_id: seed.thread_id, turn_id: 'active', run_id: 'active', base_version: version, view_version: version + 1,
          facts: { activity: 'active' as const, queue_count: 0, run_progress: { phase: 'streaming' as const } },
          items: [{ kind: 'append' as const, item_id: 'live-tail', append: { offset_bytes: 11, text: ' continues through navigation' } }] };
        version++;
        items[items.length - 1] = { ...items.at(-1)!, text: 'Live output continues through navigation' };
        events.push({ schema_version: 3, kind: 'thread.batch', thread_id: child ? 'folded-parent' : seed.thread_id,
          reading_revision: installedRevision, ...(child ? { subagent_update: update } : { update }) });
        wake?.();
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
    });
    const childSummary = subagentSummary({ parent_thread_id: 'folded-parent', thread_id: seed.thread_id, status: 'interrupted' });
    const parent = thread({ thread_id: childSummary.parent_thread_id, subagents: [childSummary], messages: [{
      id: 'spawn-message', role: 'assistant', content: '', status: 'complete', created_at_ms: 100, turn_id: 'parent-turn',
      blocks: [activityTimeline({ thread_id: childSummary.parent_thread_id, turn_id: 'parent-turn', run_id: 'parent-run', items: [activityItem({
        item_id: 'spawn', tool_id: 'spawn', tool_name: 'subagents', renderer: 'subagent_operation', status: 'success',
        payload: { action: 'spawn', targets: [{ thread_id: childSummary.thread_id, task_name: childSummary.task_name, status: 'interrupted' }], requested_count: 1 },
      })] })],
    }] });
    const pageGate = deferred<void>();
    if (!race) pageGate.resolve();
    const pageReads = vi.fn(async (_id: string, request: import('../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerHistoryPageRequest) => {
      await pageGate.promise;
      const canonical = items.filter(item => !item.live);
      const selected = selectPage(canonical, request);
      return { thread_id: seed.thread_id, leaf_id: 'folded-leaf', ...pageBounds(canonical, selected), items: selected };
    });
    const selected = child ? parent : seed;
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [selected], loadHistoryPage: pageReads, loadHistory: child ? async () => liveBootstrap(parent) : history,
      loadSubagentDetail: async (_parent, id, input, signal) => { const result = await history(id, input ?? {}, signal); return { summary: childSummary, current: result.current, window: result.current.window }; },
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'folded-reader', summaries: [selected] };
        const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
        try { while (!signal.aborted) { const value = events.shift(); if (value) yield value; else await new Promise<void>(resolve => { wake = resolve; }); } }
        finally { signal.removeEventListener('abort', abort); }
      },
    }, { get engaged() { return engaged(); }, focusThreadRequest: { request_id: 'folded-history', thread_id: selected.thread_id } });
    root.style.height = '780px';
    if (child) {
      await waitFor(() => Boolean(root.querySelector('[data-flower-subagent-capsule]')));
      root.querySelector<HTMLButtonElement>('[data-flower-subagent-capsule]')!.click();
      await waitFor(() => Boolean(document.querySelector('.flower-subagent-detail-window')));
    }
    const surface = child ? document.querySelector<HTMLElement>('.flower-subagent-detail-window')! : root;
    await waitFor(() => Boolean(surface?.querySelector('.flower-turn-summary-button')) && surface.querySelector<HTMLElement>('.flower-chat-transcript, .flower-subagent-detail-transcript')?.dataset.flowerTailPreparing !== 'true');
    const viewport = surface.querySelector<HTMLDivElement>('.flower-chat-transcript, .flower-subagent-detail-transcript')!;
    await waitFor(() => surface.querySelector('.flower-turn-summary-button')?.getAttribute('aria-expanded') === 'false');
    if (opening) {
      const inset = () => surface.querySelector('.flower-turn-summary-button')!.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      const top = inset();
      expect(top).toBeLessThan(48);
      await new Promise(resolve => setTimeout(resolve, 350));
      expect(Math.abs(inset() - top)).toBeLessThanOrEqual(1);
      expect(history.mock.calls).toHaveLength(1);
      expect(pageReads).not.toHaveBeenCalled();
      return;
    }
    resume(true);
    if (!streaming) expect([...surface.querySelectorAll<HTMLElement>('[data-flower-message-id]')].some(node => node.getBoundingClientRect().height > 0)).toBe(false);
    expect(viewport.scrollHeight).toBe(viewport.clientHeight);
    const viewportWidth = viewport.clientWidth;
    expect(history).toHaveBeenCalledOnce();
    let summaryButton = surface.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    summaryButton.focus({ preventScroll: true });
    if (toolsOnly) {
      summaryButton.click();
      await waitFor(() => Boolean(surface.querySelector('.flower-tool-sequence-toggle')));
      const sequence = surface.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
      if (sequence.getAttribute('aria-expanded') === 'true') sequence.click();
    }
    if (race) {
      viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
      await waitFor(() => Boolean(skippedSignal));
      summaryButton.click(); summaryButton.click(); summaryButton.click();
      expect(summaryButton.getAttribute('aria-expanded')).toBe('true');
      expect(skippedSignal!.aborted).toBe(true);
      await waitFor(() => Boolean(surface.querySelector('.flower-tool-sequence-toggle')));
      const sequence = surface.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
      if (sequence.getAttribute('aria-expanded') === 'false') sequence.click();
      hold.resolve();
      await new Promise(resolve => setTimeout(resolve, 250));
      expect(history.mock.calls).toHaveLength(2);
      expect(surface.querySelector('.flower-turn-summary-button')).toBe(summaryButton);
      expect(summaryButton.getAttribute('aria-expanded')).toBe('true');
      expect(sequence.getAttribute('aria-expanded')).toBe('true');
      expect(history.mock.calls.filter(([, input]) => input.skip_folded)).toHaveLength(1);
      expect([...surface.querySelectorAll('[role="alert"]')].some(node => Boolean(node.textContent?.trim()))).toBe(false);
      pageGate.resolve();
      await waitFor(() => Boolean(surface.querySelector('[data-flower-row-message-id="folded-1"]')), 5000);
      expect(surface.querySelector('.flower-turn-summary-button')?.getAttribute('aria-expanded')).toBe('true');
      return;
    }
    for (let pass = 0; pass < 1; pass++) {
      const before = history.mock.calls.length;
      if (mode.endsWith('keyboard')) {
        viewport.tabIndex = 0; viewport.focus({ preventScroll: true });
        await userEvent.keyboard('{PageUp}');
      } else viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
      await waitFor(() => history.mock.calls.length > before);
      await new Promise(resolve => setTimeout(resolve, 150));
      expect(history.mock.calls.length - before).toBe(1);
    }
    const request = surface.querySelector<HTMLElement>('[data-flower-message-id="earliest-user"]')!;
    if (child) {
      const original = request.querySelector<HTMLButtonElement>('.flower-subagent-original')!;
      expect(original.getAttribute('aria-expanded')).toBe('false');
      original.click();
      await waitFor(() => original.getAttribute('aria-expanded') === 'true' && request.querySelector('.flower-subagent-original-viewport')?.getAttribute('data-state') === 'open');
    }
    expect(request.textContent).toContain('The original request');
    expect(viewport.clientWidth).toBe(viewportWidth);
    if (streaming) await waitFor(() => Boolean(surface.querySelector('[data-flower-message-id="live-tail"]')?.textContent?.includes('continues through navigation')));
    const calls = history.mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 250));
    expect(history.mock.calls.length).toBe(calls);
    summaryButton = surface.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    expect(summaryButton.getAttribute('aria-expanded')).toBe(toolsOnly ? 'true' : 'false');
    expect(history.mock.calls.at(-1)![1].skip_folded).toBe(toolsOnly ? 'tools' : 'turn');
    const folded = history.mock.calls.at(-1)![1];
    expect(folded.observer_id).toBeUndefined();
    expect(folded.retain_item_ids).toEqual([folded.anchor_id]);
    expect([...surface.querySelectorAll<HTMLElement>('[data-flower-history-gap]')].every(node => node.getBoundingClientRect().height === 0)).toBe(true);
    if (!toolsOnly) summaryButton.click();
    await waitFor(() => Boolean(surface.querySelector('.flower-tool-sequence-toggle')));
    expect(surface.querySelectorAll('.flower-tool-sequence-toggle')).toHaveLength(1);
    const sequence = surface.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    if (sequence.getAttribute('aria-expanded') === 'false') sequence.click();
    await waitFor(() => Boolean(surface.querySelector('[data-flower-row-message-id="folded-1"]')), 5000);
    expect(pageReads.mock.calls.length).toBeGreaterThan(0);
    expect(history.mock.calls.length).toBe(calls);
    expect(surface.querySelector('.flower-history-gap-button')).toBeNull();
    expect(summaryButton.getAttribute('aria-expanded')).toBe('true');
  });

  it.each([2, 5])('prepares readable history with one gesture through %i folded failed retry turns', async count => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'failed-retries', messages: [] });
    const items: FlowerRuntimeCurrentItem[] = [{ id: 'original-request', kind: 'user', text: 'Read the original conversation',
      turn_id: 'work-0', run_id: 'run-0', ordinal: 1, canonical_ordinal: 1 }];
    const turns = Array.from({ length: count }, (_, index) => {
      for (let i = 0; i < 120; i++) {
        const id = 'work-' + index + '-tool-' + i;
        items.push({ id, kind: 'tool', turn_id: 'work-' + index, run_id: 'run-' + index, ordinal: items.length + 1, canonical_ordinal: items.length + 1,
          activity: { item_id: id, tool_id: id, kind: 'tool', tool_name: 'terminal_exec', status: 'success',
            severity: 'quiet', needs_attention: false, requires_approval: false } });
      }
      return { turn_id: 'work-' + index, run_id: 'run-' + index, started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T00:01:00Z',
        outcome: 'failed' as const, elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000, final_item_ids: [], final_boundary_complete: false };
    });
    const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
      if (count === 5 && request.anchor_id) await new Promise(resolve => setTimeout(resolve, 450));
      const selected = request.anchor_id || request.item_ids ? selectPage(items, request) : items.slice(-50);
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', last_outcome: 'failed', view_version: 1,
        items: selected, turns, window: { ...pageBounds(items, selected, request), leaf_id: 'folded-leaf' } };
      return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'failed-reader', summaries: [seed] };
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { focusThreadRequest: { request_id: 'failed-retries', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('.flower-turn-summary-button')) && root.querySelector<HTMLElement>('.flower-chat-transcript')?.dataset.flowerTailPreparing !== 'true');
    const viewport = root.querySelector<HTMLDivElement>('.flower-chat-transcript')!;
    expect(viewport.scrollHeight).toBe(viewport.clientHeight);
    expect(history).toHaveBeenCalledOnce();
    const notices = new Set<Element>();
    const observer = new MutationObserver(() => {
      const visible = loadingNotice(viewport);
      if (visible) notices.add(visible);
    });
    observer.observe(root, { subtree: true, childList: true });
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
    try { await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="original-request"]')), 4500); }
    finally { observer.disconnect(); }
    if (count === 5) expect(notices.size).toBe(1);
    expect(root.querySelector('[data-flower-message-id="original-request"]')?.getBoundingClientRect().height).toBeGreaterThan(0);
    expect([...root.querySelectorAll('.flower-turn-summary-button')].every(button => button.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(root.querySelector('.flower-history-navigation[role="alert"]')).toBeNull();
    const calls = history.mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(history.mock.calls.length).toBe(calls);
    expect(calls).toBeLessThanOrEqual(count + 1);
  });

  it.each([{ count: 2, reduced: false, child: false, interrupt: false, repeated: false }, { count: 5, reduced: false, child: false, interrupt: false, repeated: false }, { count: 2, reduced: true, child: false, interrupt: false, repeated: false }, { count: 2, reduced: false, child: true, interrupt: false, repeated: false }, { count: 2, reduced: false, child: false, interrupt: true, repeated: false }, { count: 2, reduced: false, child: false, interrupt: false, repeated: true }, { count: 2, reduced: false, child: true, interrupt: false, repeated: false, ended: true }])('keeps one native wheel continuous across folded retries and a cold table (%j)', async ({ count, reduced, child, interrupt, repeated, ended }) => {
    const matchMedia = window.matchMedia.bind(window);
    const [engaged, resume] = createSignal(false);
    const media = vi.spyOn(window, 'matchMedia').mockImplementation(query => {
      const result = matchMedia(query);
      if (query.includes('prefers-reduced-motion')) Object.defineProperty(result, 'matches', { value: reduced });
      return result;
    });
    onTestFinished(() => { media.mockRestore(); });
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'folded-cold-reader', messages: [] });
    const summary = subagentSummary({ parent_thread_id: 'folded-cold-parent', thread_id: seed.thread_id, task_name: 'Reader', status: 'failed' });
    const parent = thread({ thread_id: summary.parent_thread_id, subagents: [summary], messages: [{
      id: 'spawn-message', role: 'assistant', content: '', status: 'complete', created_at_ms: 100, turn_id: 'parent-turn',
      blocks: [activityTimeline({ thread_id: summary.parent_thread_id, turn_id: 'parent-turn', run_id: 'parent-run', items: [activityItem({
        item_id: 'spawn', tool_id: 'spawn', tool_name: 'subagents', renderer: 'subagent_operation', status: 'success',
        payload: { action: 'spawn', targets: [{ thread_id: summary.thread_id, task_name: summary.task_name, status: 'failed' }], requested_count: 1 },
      })] })],
    }] });
    const selectedThread = child ? parent : seed;
    const selector = child ? '.flower-subagent-detail-transcript' : '.flower-chat-transcript';
    const pageHeld = deferred<void>();
    const items: FlowerRuntimeCurrentItem[] = [{ id: 'original-request', kind: 'user', text: 'Read the original conversation',
      turn_id: 'old-turn', run_id: 'old-run', ordinal: 1, canonical_ordinal: 1 }];
    const text = '## Earlier report\n\n| City | Weather | Observation |\n| --- | --- | --- |\n'
      + Array.from({ length: 36 }, (_, i) => '| ' + (i === 35 ? 'A much longer historical city name' : 'City ' + i) + ' | Clear | Recorded observation ' + i + ' |').join('\n')
      + '\n\nThe complete report ends here.';
    const preview = text.slice(0, 320);
    const old: FlowerRuntimeCurrentItem = { id: 'old-table', kind: 'assistant', turn_id: 'old-turn', run_id: 'old-run',
      ordinal: 2, canonical_ordinal: 2, text: preview, body: { field: 'content', source_id: 'old-table', bytes: text.length, preview_bytes: preview.length } };
    items.push(old, { id: 'retry-user', kind: 'user', turn_id: 'work-0', run_id: 'run-0', ordinal: 3, canonical_ordinal: 3, text: 'Continue.\n\nUse the next observation.' });
    const held = deferred<void>();
    const body = vi.fn(async () => { await held.promise; return { ...old, body: undefined, text }; });
    const turns = Array.from({ length: count }, (_, index) => {
      for (let i = 0; i < 120; i++) {
        const id = 'work-' + index + '-tool-' + i;
        items.push({ id, kind: 'tool', turn_id: 'work-' + index, run_id: 'run-' + index, ordinal: items.length + 1, canonical_ordinal: items.length + 1,
          activity: { item_id: id, tool_id: id, kind: 'tool', tool_name: 'terminal_exec', status: 'success',
            severity: 'quiet', needs_attention: false, requires_approval: false } });
      }
      return { turn_id: 'work-' + index, run_id: 'run-' + index, started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T00:01:00Z',
        outcome: 'failed' as 'failed' | 'completed', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000, final_item_ids: [] as string[], final_boundary_complete: false };
    });
    turns.unshift({ ...turns[0], turn_id: 'old-turn', run_id: 'old-run', outcome: 'completed', final_item_ids: ['old-table'], final_boundary_complete: true });
    const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
      if ((interrupt || repeated || ended) && (request.anchor_id || request.item_ids)) await pageHeld.promise;
      await new Promise(resolve => setTimeout(resolve, 35));
      const selected = request.anchor_id || request.item_ids ? selectPage(items, request) : items.slice(-150);
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', last_outcome: 'failed', view_version: 1,
        items: selected, turns: turns.filter(turn => turn.outcome !== 'completed' || selected.some(item => item.id === 'old-table')), window: { ...pageBounds(items, selected, request), leaf_id: 'folded-leaf' } };
      return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [selectedThread], loadHistory: child ? async () => liveBootstrap(parent) : history, loadHistoryItem: body,
      loadSubagentDetail: async (_parent, _child, request = {}) => { const result = await history(seed.thread_id, request); return { ...subagentDetail({ summary }), current: result.current, window: result.current.window }; },
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'failed-reader', summaries: [selectedThread] };
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { get engaged() { return engaged(); }, focusThreadRequest: { request_id: 'failed-retries', thread_id: selectedThread.thread_id } });
    root.style.height = '780px';
    if (child) {
      await waitFor(() => Boolean(root.querySelector('[data-flower-subagent-capsule]')));
      root.querySelector<HTMLButtonElement>('[data-flower-subagent-capsule]')!.click();
    }
    await waitFor(() => Boolean(document.querySelector(selector + ' .flower-turn-summary-button')) && document.querySelector<HTMLElement>(selector)?.dataset.flowerTailPreparing !== 'true');
    const viewport = document.querySelector<HTMLDivElement>(selector)!;
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(viewport.scrollHeight).toBe(viewport.clientHeight);
    const editor = root.querySelector<HTMLTextAreaElement>('textarea')!;
    resume(true);
    editor.focus(); editor.value = 'Preserve the next request'; editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const header = () => viewport.querySelector<HTMLElement>('[data-flower-turn-header="work-' + (count - 1) + '"]')!;
    const initialTop = header().getBoundingClientRect().top;
    const samples: { displacement: number; skeleton: boolean; missing: boolean }[] = [];
    const wheelInputs: { delta: number; at: number; trusted: boolean }[] = [];
    const recordWheel = (event: WheelEvent) => wheelInputs.push({ delta: event.deltaY, at: event.timeStamp, trusted: event.isTrusted });
    if (repeated) viewport.addEventListener('wheel', recordWheel, { passive: true });
    let sampling = true;
    const sample = () => {
      samples.push({ displacement: header() ? header().getBoundingClientRect().top - initialTop : NaN, missing: !header(), skeleton: Boolean(viewport.querySelector('.flower-history-text-loading')) });
      if (sampling) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    try {
      const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number | number[]; preserveScroll: boolean }) => Promise<unknown> };
      if (ended) {
        viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -80, bubbles: true }));
        await waitFor(() => history.mock.calls.length > 1);
        viewport.dispatchEvent(new Event('scrollend'));
        pageHeld.resolve();
      } else await wheel.wheelScrollRegion({ regionSelector: selector, deltaY: repeated ? [-80, -40] : -80, preserveScroll: true });
      if (repeated) {
        await waitFor(() => history.mock.calls.length > 1);
        await waitFor(() => wheelInputs.length >= 2);
        expect(wheelInputs.filter(input => input.trusted).map(input => input.delta), JSON.stringify(wheelInputs)).toEqual([-80, -40]);
        pageHeld.resolve();
      }
      if (interrupt) {
        await waitFor(() => history.mock.calls.length > 1);
        await wheel.wheelScrollRegion({ regionSelector: selector, deltaY: 40, preserveScroll: true });
        pageHeld.resolve();
        await waitFor(() => !loadingNotice(viewport));
        expect(viewport.querySelector('[data-flower-message-id="old-table"]')).toBeNull();
        expect(Math.abs(header().getBoundingClientRect().top - initialTop)).toBeLessThanOrEqual(1);
        await wheel.wheelScrollRegion({ regionSelector: selector, deltaY: -80, preserveScroll: true });
      }
      await waitFor(() => Boolean(viewport.querySelector('[data-flower-prose-boundary="before"]')));
      expect(viewport.querySelector('[data-flower-message-id="old-table"]')).toBeNull();
      await new Promise(resolve => setTimeout(resolve, 400));
      const expectedWheel = ended ? 0 : repeated ? 120 : 80;
      if (ended) expect(Math.max(...samples.map(frame => Math.abs(frame.displacement)))).toBeLessThanOrEqual(1);
      expect(Math.max(...samples.map(frame => Math.abs(frame.displacement)))).toBeLessThanOrEqual(expectedWheel + 2);
      expect(Math.abs(header().getBoundingClientRect().top - initialTop - expectedWheel)).toBeLessThanOrEqual(1);
      const steps = samples.slice(1).map((frame, i) => frame.displacement - samples[i].displacement);
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(-2);
      if (!reduced) expect(Math.max(...steps)).toBeLessThanOrEqual(expectedWheel * 0.53 + 1);
      // Five summary cards legitimately span more than one wheel distance.
      // Subsequent native input approaches the cold body without crossing pages.
      let expectedDisplacement = expectedWheel;
      while (!body.mock.calls.length && expectedDisplacement < 400) {
        await wheel.wheelScrollRegion({ regionSelector: selector, deltaY: -80, preserveScroll: true });
        expectedDisplacement += 80;
        await new Promise(resolve => setTimeout(resolve, 150));
      }
      await waitFor(() => body.mock.calls.length > 0);
      samples.length = 0;
      const hydrationTop = header().getBoundingClientRect().top;
      await new Promise(resolve => setTimeout(resolve, 150));
      const beforeHydration = header().getBoundingClientRect().top;
      held.resolve();
      await waitFor(() => viewport.textContent?.includes('The complete report ends here.') === true);
      await new Promise(resolve => setTimeout(resolve, 200));
      expect(samples.length).toBeGreaterThan(10);
      expect(samples.every(frame => !frame.missing && !frame.skeleton)).toBe(true);
      expect(Math.max(...samples.map(frame => Math.abs(frame.displacement - (hydrationTop - initialTop))))).toBeLessThanOrEqual(2);
      expect(Math.abs(header().getBoundingClientRect().top - beforeHydration)).toBeLessThanOrEqual(2);
      expect([...viewport.querySelectorAll('.flower-turn-summary-button')].every(button => button.getAttribute('aria-expanded') === 'false')).toBe(true);
      expect(editor.value).toBe('Preserve the next request');
      expect(document.activeElement).toBe(editor);
    } finally { viewport.removeEventListener('wheel', recordWheel); sampling = false; held.resolve(); pageHeld.resolve(); }
  });

  it('bounds collapsed history reads to scroll demand, including input at an immovable edge', async () => {
    const { root, history, viewport, scroll } = await mountContinuous(600, false, true);
    scroll(0, -100);
    await waitFor(() => history.mock.calls.length >= 3);
    await new Promise(resolve => setTimeout(resolve, 350));
    const firstCalls = history.mock.calls.length;
    expect(firstCalls).toBeLessThanOrEqual(5);
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(history.mock.calls.length).toBe(firstCalls);
    const first = history.mock.calls.at(-1)![1].item_ids![0];
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
    await waitFor(() => history.mock.calls.length > firstCalls);
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(history.mock.calls.at(-1)![1].item_ids![0]).not.toBe(first);
    const settled = history.mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(history.mock.calls.length).toBe(settled);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });
  it('retains the currently visible tail when the reader moves during interest installation', async () => {
    const { root, history, viewport, scroll, afterNextSnapshot } = await mountContinuous();
    const tail = root.querySelector<HTMLElement>('[data-flower-message-id="entry-329"]')!;
    let top = 0;
    afterNextSnapshot(() => {
      scroll(viewport.scrollHeight, 100);
      top = tail.getBoundingClientRect().top;
    });
    scroll(400, -100);
    await waitFor(() => history.mock.calls.length >= 3);
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(tail.isConnected).toBe(true);
    expect(Math.abs(tail.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(root.querySelector('.flower-history-error')).toBeNull();
  });
  it('continues scrolling with a selected opposite edge and refills the retained gap', async () => {
    const { root, history, viewport, scroll } = await mountContinuous();
    const tail = root.querySelector<HTMLElement>('[data-flower-message-id="entry-329"]')!;
    const range = document.createRange(); range.selectNodeContents(tail);
    const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    const selectedText = selection.toString();
    scroll(400, -100);
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="entry-150"]')));
    expect(tail.isConnected).toBe(true);
    expect(selection.toString()).toBe(selectedText);
    const gap = root.querySelector<HTMLElement>('[data-flower-history-gap]')!;
    expect(gap).not.toBeNull();
    expect(gap.getBoundingClientRect().height).toBeGreaterThan(0);
    const count = history.mock.calls.length;
    scroll(viewport.scrollTop + gap.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 100, 100);
    await waitFor(() => history.mock.calls.length > count && Boolean(root.querySelector('[data-flower-message-id="entry-315"]')));
    expect(tail.isConnected).toBe(true);
    expect(selection.toString()).toBe(selectedText);
    expect(root.querySelectorAll('[data-flower-message-id]').length).toBeLessThanOrEqual(150);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    selection.removeAllRanges();
  });
  it('preserves child selections while crossing and refilling a history gap', async () => {
    const { root, viewport, scroll, loadChild } = await mountChild();
    const tail = viewport.querySelector<HTMLElement>('[data-flower-message-id="child-entry-329"]')!;
    const range = document.createRange(); range.selectNodeContents(tail);
    const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    const selectedText = selection.toString();
    scroll(400, -100);
    await waitFor(() => Boolean(viewport.querySelector('[data-flower-message-id="child-entry-150"]')));
    expect(tail.isConnected).toBe(true);
    expect(selection.toString()).toBe(selectedText);
    const gap = viewport.querySelector<HTMLElement>('[data-flower-history-gap]')!;
    expect(gap).not.toBeNull();
    const calls = loadChild.mock.calls.length;
    scroll(viewport.scrollTop + gap.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 100, 100);
    await waitFor(() => loadChild.mock.calls.length > calls && Boolean(viewport.querySelector('[data-flower-message-id="child-entry-315"]')));
    expect(tail.isConnected).toBe(true);
    expect(selection.toString()).toBe(selectedText);
    expect(viewport.querySelectorAll('[data-flower-message-id]').length).toBeLessThanOrEqual(150);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    selection.removeAllRanges();
  });
  it.each(['main', 'child'] as const)('seeks directly into a distant %s gap and stays at the reading position', async surface => {
    const main = surface === 'main' ? await mountContinuous(1000, true) : undefined;
    const child = surface === 'child' ? await mountChild(1000, true) : undefined;
    const { viewport, scroll } = (main ?? child)!;
    const history = main?.history ?? child!.loadChild;
    const request = (call: readonly unknown[]) => call[main ? 1 : 2] as FlowerHistoryRequest;
    const prefix = main ? 'entry-' : 'child-entry-';
    const tail = viewport.querySelector<HTMLElement>('[data-flower-message-id="' + prefix + '999"]')!;
    const range = document.createRange(); range.selectNodeContents(tail);
    const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    const selectedText = selection.toString();
    for (let i = 0; i < 12; i++) {
      const calls = history.mock.calls.length;
      scroll(400, -100);
      await waitFor(() => history.mock.calls.length >= calls + 2);
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    const gap = viewport.querySelector<HTMLElement>('[data-flower-history-gap]')!;
    const first = Number(gap.dataset.flowerHistoryGapFirst), last = Number(gap.dataset.flowerHistoryGapLast);
    expect(last - first).toBeGreaterThan(200);
    const midpoint = Math.floor((first + last) / 2);
    const calls = history.mock.calls.length;
    scroll(viewport.scrollTop + gap.getBoundingClientRect().top - viewport.getBoundingClientRect().top + gap.getBoundingClientRect().height / 2, 100);
    const expectedTop = gap.getBoundingClientRect().top + (midpoint - first) / (last - first) * gap.getBoundingClientRect().height;
    const target = () => viewport.querySelector<HTMLElement>('[data-flower-row-message-id="' + prefix + (midpoint - 1) + '"]');
    await waitFor(() => Boolean(target()));
    await new Promise(resolve => setTimeout(resolve, 250));
    const requests = history.mock.calls.slice(calls).map(request);
    expect(requests.some(value => value.anchor_offset)).toBe(true);
    expect(requests.length).toBeLessThanOrEqual(4);
    expect(Math.abs(target()!.getBoundingClientRect().top - expectedTop)).toBeLessThanOrEqual(1);
    const settledCalls = history.mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 250));
    expect(history.mock.calls.length).toBe(settledCalls);
    expect(tail.isConnected).toBe(true);
    expect(selection.toString()).toBe(selectedText);
    expect(viewport.querySelectorAll('[data-flower-message-id]').length).toBeLessThanOrEqual(150);
    selection.removeAllRanges();
  });
  it('returns to a tail interest by scrolling and keeps receiving new items', async () => {
    const { root, history, viewport, scroll, append } = await mountContinuous();
    scroll(400, -100);
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="entry-150"]')));
    for (let i = 0; i < 8 && (history.mock.calls.at(-1)![1].anchor_id || history.mock.calls.at(-1)![1].item_ids); i++) {
      const count = history.mock.calls.length;
      scroll(viewport.scrollHeight, 100);
      await waitFor(() => history.mock.calls.length > count);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const request = history.mock.calls.at(-1)![1];
    expect(request.anchor_id).toBeUndefined();
    expect(request.direction).toBe('before');
    append(329, ' newest-live-output', request.reading_revision!);
    await waitFor(() => root.querySelector('[data-flower-message-id="entry-329"]')?.textContent?.includes('newest-live-output') === true);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(root.querySelector('.flower-history-navigation')).toBeNull();
  });
  it('retains an edge read through prolonged failures and recovers without a paging click', async () => {
    const { root, history, scroll, failNext } = await mountContinuous();
    failNext({ code: 'transport' }, 1000);
    scroll(400, -100);
    await waitFor(() => history.mock.calls.length >= 6, 12000);
    expect(history.mock.calls.length).toBeLessThanOrEqual(10);
    const anchor = root.querySelector('[data-flower-message-id="entry-184"]');
    failNext(undefined, 0);
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="entry-150"]')), 12000);
    expect(anchor?.isConnected).toBe(true);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  }, 30000);
  it('retains a child tail when scrolling changes during interest installation', async () => {
    const { viewport, loadChild, scroll, afterNextSnapshot } = await mountChild();
    const tail = viewport.querySelector<HTMLElement>('[data-flower-message-id="child-entry-329"]')!;
    let top = 0;
    afterNextSnapshot(() => { scroll(viewport.scrollHeight, 100); top = tail.getBoundingClientRect().top; });
    scroll(350, -100);
    await waitFor(() => loadChild.mock.calls.length >= 3);
    expect(tail.isConnected).toBe(true);
    expect(Math.abs(tail.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    expect(document.querySelector('.flower-subagent-detail-loading')).toBeNull();
  });
  it('rejects a page from an earlier visit after closing and reopening the same child', async () => {
    const { root, viewport, loadChild, scroll, pauseNext } = await mountChild();
    const pending = pauseNext();
    scroll(350, -100);
    await waitFor(() => loadChild.mock.calls.length === 2);
    const overlay = document.querySelector<HTMLElement>('.flower-subagent-detail-window')!;
    const close = [...overlay.querySelectorAll<HTMLButtonElement>('button')].find(button => /close/i.test(button.getAttribute('aria-label') ?? ''));
    expect(close).toBeDefined(); close!.click();
    root.querySelector<HTMLButtonElement>('[data-flower-subagent-capsule]')!.click();
    await waitFor(() => loadChild.mock.calls.length === 3);
    await waitFor(() => Boolean(document.querySelector('[data-flower-message-id="child-entry-329"]')));
    const tail = document.querySelector('[data-flower-message-id="child-entry-329"]');
    pending.resolve();
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(loadChild).toHaveBeenCalledTimes(3);
    expect(tail?.isConnected).toBe(true);
    expect(document.querySelector('[data-flower-message-id="child-entry-150"]')).toBeNull();
    expect(viewport.isConnected).toBe(false);
  });
  it('scrolls child history without controls while retaining live updates through a transient read failure', async () => {
    const { summary, parent, items, events, loadChild, releaseHistory, viewport, nextVersion, wake, failNext } = await mountChild();
    const firstRevision = loadChild.mock.calls[0][2]!.reading_revision!;
    const releases = releaseHistory.mock.calls.length;
    failNext();
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
    viewport.scrollTop = 350; viewport.dispatchEvent(new Event('scroll'));
    await waitFor(() => loadChild.mock.calls.length >= 2);
    expect(releaseHistory.mock.calls.length).toBe(releases);
    const item = items[184];
    const offset = new TextEncoder().encode(item.text!).length;
    items[184] = { ...item, text: item.text + ' child-live-growth' };
    const baseVersion = nextVersion();
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: parent.thread_id, reading_revision: firstRevision, subagent_update: {
      thread_id: summary.thread_id, turn_id: item.turn_id, run_id: item.run_id, base_version: baseVersion, view_version: baseVersion + 1,
      facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } },
      items: [{ kind: 'append', item_id: item.id, append: { offset_bytes: offset, text: ' child-live-growth' } }],
    } }); wake();
    await waitFor(() => viewport.querySelector('[data-flower-message-id="child-entry-184"]')?.textContent?.includes('child-live-growth') === true);
    const retained = viewport.querySelector('[data-flower-message-id="child-entry-184"]');
    await waitFor(() => loadChild.mock.calls.length >= 3 && Boolean(viewport.querySelector('[data-flower-message-id="child-entry-150"]')));
    expect(retained?.isConnected).toBe(true);
    expect(document.querySelector('.flower-history-navigation button')).toBeNull();
    expect(document.querySelector('[data-flower-scroll-to-latest]')).not.toBeNull();
  });
  it('accepts the ordered live baseline and growth even when its HTTP response is lost', async () => {
    const { root, history, scroll, append, loseNextResponse } = await mountContinuous();
    const hold = loseNextResponse();
    scroll(400, -100);
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="entry-150"]')));
    append(184, ' response-independent-growth', history.mock.calls.at(-1)![1].reading_revision!);
    await waitFor(() => root.querySelector('[data-flower-message-id="entry-184"]')?.textContent?.includes('response-independent-growth') === true);
    hold.resolve();
    await waitFor(() => history.mock.calls.length >= 3);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });
  it('keeps accepted live growth when its older HTTP baseline arrives later', async () => {
    const { root, history, scroll, append, delayNextResponse } = await mountContinuous();
    const hold = delayNextResponse();
    scroll(400, -100);
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="entry-150"]')));
    append(184, ' retained-after-http', history.mock.calls.at(-1)![1].reading_revision!);
    await waitFor(() => root.querySelector('[data-flower-message-id="entry-184"]')?.textContent?.includes('retained-after-http') === true);
    const retained = root.querySelector('[data-flower-message-id="entry-184"]');
    hold.resolve();
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(retained?.isConnected).toBe(true);
    expect(retained?.textContent).toContain('retained-after-http');
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(root.querySelector('.flower-history-error')).toBeNull();
    expect(history.mock.calls.length).toBe(3);
  });
  it('retains the installed interest while a transient page failure recovers', async () => {
    const { root, history, releaseHistory, scroll, append, failNext } = await mountContinuous();
    const firstRevision = history.mock.calls[0][1].reading_revision!;
    const releases = releaseHistory.mock.calls.length;
    failNext({ code: 'transport' });
    scroll(400, -100);
    await waitFor(() => history.mock.calls.length >= 2);
    expect(releaseHistory.mock.calls.length).toBe(releases);
    append(184, ' live-through-recovery', firstRevision);
    await waitFor(() => root.querySelector('[data-flower-message-id="entry-184"]')?.textContent?.includes('live-through-recovery') === true);
    await waitFor(() => history.mock.calls.length >= 3 && Boolean(root.querySelector('[data-flower-message-id="entry-150"]')));
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });
  it('keeps the old interest live and accepts new-interest growth arriving before its baseline response', async () => {
    const { root, history, scroll, pauseNext, append, afterNextSnapshot } = await mountContinuous();
    const firstRevision = history.mock.calls[0][1].reading_revision!;
    const paused = pauseNext();
    scroll(400, -100);
    await waitFor(() => history.mock.calls.length === 2);
    append(184, ' old-interest-growth', firstRevision);
    await waitFor(() => root.querySelector('[data-flower-message-id="entry-184"]')?.textContent?.includes('old-interest-growth') === true);
    const row = root.querySelector('[data-flower-message-id="entry-184"]');
    afterNextSnapshot(revision => append(184, ' new-interest-growth', revision));
    paused.resolve();
    await waitFor(() => row?.textContent?.includes('new-interest-growth') === true);
    expect(row?.isConnected).toBe(true);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(root.querySelector('.flower-thread-loading')).toBeNull();
  });

  it('reads earlier and later windows through scrolling while preserving overlapping DOM and position', async () => {
    const { root, history, viewport, scroll } = await mountContinuous();
    const anchor = root.querySelector<HTMLElement>('[data-flower-message-id="entry-183"]')!;
    scroll(viewport.scrollTop + anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top, -100);
    const top = anchor.getBoundingClientRect().top;
    await waitFor(() => history.mock.calls.length >= 2 && Boolean(root.querySelector('[data-flower-message-id="entry-150"]')));
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(anchor.isConnected).toBe(true);
    expect(Math.abs(anchor.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    expect(root.querySelector('.flower-history-navigation button')).toBeNull();
    expect(root.querySelector('[data-flower-scroll-to-latest]')).not.toBeNull();
    scroll(viewport.scrollHeight - viewport.clientHeight - 100, 100);
    await waitFor(() => history.mock.calls.length >= 3);
    expect(history.mock.calls.at(-1)![1].item_ids?.length).toBeLessThanOrEqual(150);
    expect(root.querySelectorAll('[data-flower-message-id]').length).toBeLessThanOrEqual(150);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });

  it('services scrolling that continues while a page request is in flight', async () => {
    const { root, history, viewport, scroll, pauseNext } = await mountContinuous();
    const paused = pauseNext();
    scroll(400, -100);
    await waitFor(() => history.mock.calls.length === 2);
    scroll(0, -100);
    paused.resolve();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="entry-150"]')));
    expect(root.querySelector('.flower-thread-loading')).toBeNull();
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(viewport.scrollTop).toBeGreaterThan(0);
  });
});
