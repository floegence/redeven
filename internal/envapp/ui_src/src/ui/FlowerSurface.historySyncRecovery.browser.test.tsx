import '../index.css';
import './flower-feature.css';
import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import type { FlowerHistoryRequest, FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { adapter, deferred, disposeRenderedSurface, liveBootstrap, readStatus, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

vi.mock('../../../../flower_ui/src/runtimeCurrentView', async importOriginal => {
  const original = await importOriginal<typeof import('../../../../flower_ui/src/runtimeCurrentView')>();
  return { ...original, applyFlowerRuntimeCurrentView: vi.fn(original.applyFlowerRuntimeCurrentView) };
});

async function mount(initialFailures = 0, memberCount = 3) {
  await page.viewport(1280, 900);
  const seed = thread({ thread_id: 'sync-history', title: 'History recovery', status: 'success', messages: [] });
  let refresh = initialFailures > 0;
  let failures = initialFailures;
  let attempt = 0;
  const items: FlowerRuntimeCurrentItem[] = [
    { id: 'user', ordinal: 1, kind: 'user', text: 'Inspect the result', turn_id: 'turn', run_id: 'run' },
    { id: 'earlier', ordinal: 2, kind: 'assistant', text: 'Earlier response', turn_id: 'turn', run_id: 'run' },
    { id: 'latest', ordinal: 3, kind: 'assistant', text: 'Accepted response', turn_id: 'turn', run_id: 'run' },
  ];
  for (let index = 3; index < memberCount; index++) items.splice(items.length - 1, 0,
    { id: 'member-' + index, ordinal: index, kind: 'assistant', text: 'Observed member ' + index, turn_id: 'turn', run_id: 'run' });
  items.forEach((item, index) => { items[index] = { ...item, ordinal: index + 1, canonical_ordinal: index + 1 }; });
  const values: FlowerLiveStreamEnvelope[] = [];
  let wake: (() => void) | undefined;
  const push = (event: FlowerLiveStreamEnvelope) => { values.push(event); wake?.(); };
  const history = vi.fn(async (_id: string, request: FlowerHistoryRequest, signal: AbortSignal) => {
    signal.throwIfAborted();
    const boundary = Boolean(request.anchor_id);
    if (!boundary) attempt++;
    const selected = !refresh ? request.observer_id ? items : items.slice(-50) : boundary ? items.slice(0, 2) : items.slice(2);
    if (refresh && !boundary && failures-- > 0) throw { code: 'transport' };
    const leaf = !refresh ? 'initial' : 'stable-' + attempt;
    const current: FlowerRuntimeCurrentView = {
      thread_id: seed.thread_id, view_version: refresh ? 8 : 7, activity: 'idle', last_outcome: 'completed',
      turn_id: 'turn', run_id: 'run', items: selected, interactions: [], queue: [],
      goal: { version: 1, text: 'Keep live observation', status: 'active', actor: 'user' },
      turns: [{ turn_id: 'turn', run_id: 'run', started_at: '2026-10-26T00:00:00Z', ended_at: '2026-10-26T00:01:00Z',
        outcome: 'completed', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000, final_item_ids: selected.filter(item => item.id === 'latest').map(item => item.id), final_boundary_complete: true }],
      window: { leaf_id: leaf, first_item_id: selected[0].id, last_item_id: selected.at(-1)!.id, has_before: refresh && !boundary, has_after: boundary },
    };
    return { current, thread: applyFlowerRuntimeCurrentView({ ...seed, read_status: readStatus(false, refresh ? 3 : 2) }, current) };
  });
  const full = vi.fn(async () => { throw new Error('Unbounded history is forbidden'); });
  const connect = vi.fn(async function* ({ signal }: { signal: AbortSignal }): AsyncGenerator<FlowerLiveStreamEnvelope> {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'sync-observer', summaries: [seed] };
      const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
      try { while (!signal.aborted) { const next = values.shift(); if (next) yield next; else await new Promise<void>(resolve => { wake = resolve; }); } }
      finally { signal.removeEventListener('abort', abort); }
    });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history, loadThread: full, connectLiveStream: connect,
  }, { focusThreadRequest: { request_id: 'open-sync', thread_id: seed.thread_id } });
  root.style.height = '780px';
  return { root, history, full, push, connect, items, refresh(count = 1) {
    refresh = true; failures = count;
    push({ schema_version: 3, kind: 'summary.batch', summaries: [{ ...seed, read_status: readStatus(false, 3) }] });
  }, recover() { failures = 0; } };
}

describe('Flower detail history recovery', () => {
  it('keeps an observed running tail through private receipt summaries but reads shared changes', async () => {
    const seed = thread({ thread_id: 'receipt-tail', updated_at_ms: 2, status: 'running', active_run_id: 'run', messages: [], read_status: readStatus(false, 2) });
    const receipt = deferred<void>(), delivered = deferred<void>(), shared = deferred<void>();
    const history = vi.fn(async () => {
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'active', turn_id: 'turn', run_id: 'run', view_version: 7,
        run_progress: { phase: 'streaming' }, items: [{ id: 'answer', ordinal: 1, kind: 'assistant', text: 'Observed reply', turn_id: 'turn', run_id: 'run' }],
        window: { leaf_id: 'leaf', first_item_id: 'answer', last_item_id: 'answer', has_before: false, has_after: false } };
      return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'owner', summaries: [seed] };
        await receipt.promise;
        yield { schema_version: 3, kind: 'summary.batch', summaries: [{ ...seed, read_status: readStatus(false, 5) }] };
        delivered.resolve();
        await shared.promise;
        yield { schema_version: 3, kind: 'summary.batch', summaries: [{ ...seed, title: 'Shared change', updated_at_ms: 6, read_status: readStatus(false, 6) }] };
        if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
    try {
      await waitFor(() => root.textContent?.includes('Observed reply') === true);
      const installed = history.mock.calls.length;
      receipt.resolve();
      await delivered.promise;
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(history.mock.calls.length).toBe(installed);
      shared.resolve();
      await waitFor(() => history.mock.calls.length > installed);
    } finally { receipt.resolve(); shared.resolve(); disposeRenderedSurface(root); }
  });

  it.each(['ordered-first', 'http-first'])('projects the correlated window only once (%s) and accepts its next delta', async order => {
    const fixture = await mount();
    try {
      await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="latest"]')));
      const read = fixture.history.getMockImplementation()!;
      const prepared = deferred<void>(), release = deferred<void>();
      let baseline!: FlowerLiveStreamEnvelope;
      fixture.history.mockImplementationOnce(async (...args) => {
        const view = await read(...args);
        baseline = { schema_version: 3, kind: 'thread.batch', thread_id: view.current.thread_id, reading_revision: args[1].reading_revision,
          current: structuredClone(view.current), window: view.current.window };
        prepared.resolve();
        await release.promise;
        return view;
      });
      vi.mocked(applyFlowerRuntimeCurrentView).mockClear();
      fixture.refresh(0);
      await prepared.promise;
      if (order === 'ordered-first') {
        fixture.push(baseline);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
      release.resolve();
      await waitFor(() => fixture.root.querySelector<HTMLElement>('main')?.dataset.flowerSelectedThreadLoading === 'false');
      if (order === 'http-first') fixture.push(baseline);
      fixture.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'sync-history', reading_revision: baseline.reading_revision,
        update: { thread_id: 'sync-history', turn_id: 'turn', run_id: 'run', base_version: 8, view_version: 9,
          facts: { activity: 'idle', last_outcome: 'completed', queue_count: 0 },
          items: [{ kind: 'replace', item_id: 'latest', item: { ...fixture.items.at(-1)!, text: 'Delta after the same baseline' } }] } });
      await waitFor(() => fixture.root.textContent?.includes('Delta after the same baseline') === true);
      expect(vi.mocked(applyFlowerRuntimeCurrentView).mock.calls.filter(([, current]) => current.view_version === 8)).toHaveLength(1);
      expect(fixture.connect).toHaveBeenCalledTimes(1);
    } finally { disposeRenderedSurface(fixture.root); }
  });
  it('starts the connected window on selection and cancels a rapid reversal without duplicate reads', async () => {
    await page.viewport(1280, 900);
    const first = thread({ thread_id: 'first-entry', title: 'First entry' });
    const second = thread({ thread_id: 'second-entry', title: 'Second entry' });
    const delayed = deferred<void>();
    const history = vi.fn(async (id: string, input: FlowerHistoryRequest, signal: AbortSignal) => {
      if (id === second.thread_id && input.observer_id) await delayed.promise;
      signal.throwIfAborted();
      return liveBootstrap(id === first.thread_id ? first : second, 1);
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [first, second], loadHistory: history,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'selection-observer', summaries: [first, second] };
        if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { focusThreadRequest: { request_id: 'open-first', thread_id: first.thread_id } });
    const selected = () => root.querySelector<HTMLElement>('main')?.dataset.flowerSelectedThreadId;
    const settled = () => root.querySelector<HTMLElement>('main')?.dataset.flowerSelectedThreadLoading === 'false' && !root.querySelector('[data-flower-tail-preparing=true]');
    const click = (id: string) => root.querySelector<HTMLButtonElement>(`[data-thread-id="${id}"] .flower-thread-card-select-button`)!.click();
    await waitFor(() => selected() === first.thread_id && settled() && history.mock.calls.some(call => call[1].observer_id === 'selection-observer'));
    history.mockClear();
    click(second.thread_id);
    expect(selected()).toBe(first.thread_id);
    expect(history.mock.calls.map(call => call[0])).toEqual([second.thread_id]);
    click(first.thread_id);
    expect(history.mock.calls[0][2].aborted).toBe(true);
    delayed.resolve();
    await waitFor(() => selected() === first.thread_id && settled() && !root.querySelector('main[data-flower-pending-thread-id]'));
    click(second.thread_id);
    await waitFor(() => selected() === second.thread_id && settled());
    expect(history.mock.calls.map(call => call[0])).toEqual([second.thread_id, first.thread_id, second.thread_id]);
    expect(root.querySelector('.flower-thread-load-error,.flower-thread-sync-error')).toBeNull();
  });

  it('opens and settles a partial active turn without fetching its missing prefix', async () => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'active-history', status: 'running', active_run_id: 'run', messages: [] });
    const items: FlowerRuntimeCurrentItem[] = [
      { id: 'user', ordinal: 1, kind: 'user', text: 'Inspect eighty tools', turn_id: 'turn', run_id: 'run' },
      ...Array.from({ length: 80 }, (_, index): FlowerRuntimeCurrentItem => ({
        id: 'tool-' + index, ordinal: index + 2, kind: 'tool', turn_id: 'turn', run_id: 'run',
        activity: { item_id: 'tool-' + index, tool_id: 'tool-' + index, kind: 'tool', tool_name: 'terminal_exec',
          status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: { label: 'Inspect file ' + index, renderer: 'terminal', payload: { command: 'inspect', output: 'Done' } } },
      })),
    ];
    for (const item of items) Object.assign(item, { canonical_ordinal: item.ordinal });
    let terminal = false;
    const terminalSummary = deferred<void>();
    let complete!: () => void;
    const finish = new Promise<void>(resolve => { complete = resolve; });
    const history = vi.fn(async (_id: string, input: FlowerHistoryRequest) => {
      const end = input.anchor_id ? items.findIndex(item => item.id === input.anchor_id) : items.length;
      const selected = items.slice(Math.max(0, end - (input.limit ?? 24)), end);
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, view_version: terminal ? 2 : 1,
        activity: terminal ? 'idle' : 'active', turn_id: 'turn', run_id: 'run', items: selected, interactions: [], queue: [],
        ...(terminal ? { last_outcome: 'completed' as const } : { run_progress: { phase: 'streaming' as const } }),
        window: { leaf_id: terminal ? 'terminal' : 'active', first_item_id: selected[0].id, last_item_id: selected.at(-1)!.id,
          has_before: selected[0].ordinal > 1, has_after: end < items.length },
        turns: [{ turn_id: 'turn', run_id: 'run', started_at: '2026-10-26T00:00:00Z', elapsed_ms: terminal ? 60000 : 0, waiting_ms: 0,
          work_duration_ms: terminal ? 60000 : 0, final_boundary_complete: terminal,
          final_item_ids: selected.filter(item => item.id === 'final').map(item => item.id),
          ...(terminal ? { outcome: 'completed' as const, ended_at: '2026-10-26T00:01:00Z' } : {}),
        }],
      };
      return { current, thread: applyFlowerRuntimeCurrentView({ ...seed, read_status: readStatus(false, terminal ? 3 : 2) }, current) };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'active-reader', summaries: [seed] };
        await finish;
        if (signal.aborted) return;
        yield { schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: history.mock.calls[0][1].reading_revision,
          update: { thread_id: seed.thread_id, base_version: 1, view_version: 2, turn_id: 'turn', run_id: 'run',
            facts: { activity: 'idle', queue_count: 0, last_outcome: 'completed' },
            items: [{ kind: 'add', item_id: 'final', item: items.at(-1)! }],
            turns: { value: [{ turn_id: 'turn', run_id: 'run', started_at: '2026-10-26T00:00:00Z', ended_at: '2026-10-26T00:01:00Z',
              outcome: 'completed', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000, final_item_ids: ['final'], final_boundary_complete: true }] },
          },
        };
        await terminalSummary.promise;
        if (signal.aborted) return;
        yield { schema_version: 3, kind: 'summary.batch', summaries: [{ ...seed, status: 'success', active_run_id: undefined, run_progress: undefined, read_status: readStatus(false, 3) }] };
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { focusThreadRequest: { request_id: 'open-active', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-toggle[aria-expanded="false"]')));
    await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-summary[data-preview="recent"]')));
    expect(root.querySelectorAll('[data-flower-activity-item-id]')).toHaveLength(1);
    expect(history).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.flower-tool-sequence-toggle')?.textContent).toContain('Inspect file 79');
    expect(root.querySelector('.flower-turn-summary-button')).toBeNull();
    terminal = true;
    items.push({ id: 'final', ordinal: 82, canonical_ordinal: 82, kind: 'assistant', text: 'All eighty tools are complete', turn_id: 'turn', run_id: 'run' });
    complete();
    await waitFor(() => root.textContent?.includes('All eighty tools are complete') === true);
    await waitFor(() => Boolean(root.querySelector('.flower-turn-summary-button')));
    root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!.click();
    await waitFor(() => root.querySelector('.flower-tool-sequence-toggle')?.textContent?.includes('Consecutive tool calls') === true);
    terminalSummary.resolve();
    await waitFor(() => history.mock.calls.filter(call => call[1].observer_id).length === 2);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(root.querySelector('.flower-tool-sequence-toggle')?.textContent).toBe('Consecutive tool calls');
    expect(root.textContent).toContain('All eighty tools are complete');
    expect(root.querySelector('.flower-tool-sequence-summary[data-preview]')).toBeNull();
    expect(history.mock.calls.filter(call => call[1].observer_id)).toHaveLength(2);
    expect(history.mock.calls.filter(call => call[1].anchor_id).map(call => call[1].limit)).toEqual([]);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });

  it('recovers an initial transport failure by retrying the bounded read', async () => {
    const { root, history, full } = await mount(1);
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id=latest]')));
    expect(history.mock.calls.filter(call => call[1].observer_id)).toHaveLength(2);
    expect(history).toHaveBeenCalledTimes(2);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(full).not.toHaveBeenCalled();
  });

  it('recovers summary refresh without flashing an error or replacing accepted content and draft', async () => {
    const { root, history, full, refresh } = await mount();
    await waitFor(() => root.querySelector<HTMLElement>('[data-flower-message-id=latest]')?.checkVisibility({ visibilityProperty: true }) === true
      && root.querySelector<HTMLElement>('main')?.dataset.flowerSelectedThreadLoading === 'false'
      && !root.querySelector('[data-flower-tail-preparing=true], .flower-thread-loading'));
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    const row = root.querySelector('[data-flower-message-id=latest]')!;
    const editor = root.querySelector<HTMLTextAreaElement>('textarea')!;
    editor.value = 'Keep the unsent draft'; editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const top = viewport.scrollTop;
    let flashes = 0;
    const notice = '.flower-thread-sync-error, .flower-thread-loading';
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches(notice) || node.querySelector(notice))) flashes++;
      }
    });
    observer.observe(root, { childList: true, subtree: true });
    try {
      refresh();
      await waitFor(() => history.mock.calls.filter(call => call[1].observer_id).length === 3);
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(flashes).toBe(0);
      expect(root.querySelector(notice)).toBeNull();
      expect(history).toHaveBeenCalledTimes(3);
      expect(root.querySelector('[data-flower-message-id=latest]')).toBe(row);
      expect(root.querySelector('textarea')).toBe(editor);
      expect(editor.value).toBe('Keep the unsent draft');
      expect(Math.abs(viewport.scrollTop - top)).toBeLessThanOrEqual(1);
      expect(full).not.toHaveBeenCalled();
      const revisions = history.mock.calls.filter(call => call[1].observer_id).map(call => call[1].reading_revision!);
      expect(new Set(revisions).size).toBe(3);
      expect(revisions).toEqual([...revisions].sort((a, b) => a - b));
    } finally { observer.disconnect(); }
  });

  it('keeps recovering beyond the former retry budget without user intervention', async () => {
    const { root, history, recover } = await mount(100);
    await waitFor(() => history.mock.calls.length >= 5, 7000);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    expect([...root.querySelectorAll('button')].some(button => button.textContent?.trim() === 'Retry')).toBe(false);
    recover();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id=latest]')), 7000);
    expect(history.mock.calls.length).toBeGreaterThan(5);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  }, 16000);

  it('retains content, draft and scroll during a prolonged refresh outage', async () => {
    const { root, history, refresh, recover } = await mount();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id=latest]')));
    const row = root.querySelector('[data-flower-message-id=latest]');
    const editor = root.querySelector<HTMLTextAreaElement>('textarea')!;
    editor.value = 'Draft during outage'; editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const top = viewport.scrollTop;
    refresh(100);
    await waitFor(() => history.mock.calls.length >= 6, 7000);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(root.querySelector('[data-flower-message-id=latest]')).toBe(row);
    expect(editor.value).toBe('Draft during outage');
    expect(Math.abs(viewport.scrollTop - top)).toBeLessThanOrEqual(1);
    recover();
    await waitFor(() => history.mock.calls.length >= 7, 7000);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(root.querySelector('[data-flower-message-id=latest]')).toBe(row);
  }, 16000);

  it('fences obsolete retry revisions while accepting fresh live updates', async () => {
    const { root, history, push } = await mount(1);
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id=latest]')));
    const revisions = history.mock.calls.filter(call => call[1].observer_id).map(call => call[1].reading_revision!);
    const update = (reading_revision: number, text: string): FlowerLiveStreamEnvelope => ({
      schema_version: 3, kind: 'thread.batch', thread_id: 'sync-history', reading_revision,
      update: { thread_id: 'sync-history', base_version: 8, view_version: 9, turn_id: 'turn', run_id: 'run',
        facts: { activity: 'idle', queue_count: 0, last_outcome: 'completed' },
        items: [{ kind: 'replace', item_id: 'latest', item: { id: 'latest', ordinal: 3, kind: 'assistant', text, turn_id: 'turn', run_id: 'run' } }],
      },
    });
    push(update(revisions[0], 'Obsolete retry output'));
    push(update(revisions[1], 'Fresh live output'));
    await waitFor(() => root.textContent?.includes('Fresh live output') === true);
    expect(root.textContent).not.toContain('Obsolete retry output');
    expect(history).toHaveBeenCalledTimes(2);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });

  it('cancels a pending backoff on disposal without another history request', async () => {
    const { root, history } = await mount(100);
    await waitFor(() => history.mock.calls.length === 2);
    disposeRenderedSurface(root);
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(history).toHaveBeenCalledTimes(2);
    expect(root.querySelector('main')).toBeNull();
  });
});

it('repairs a rejected turn reference in place and continues on the same workspace stream', async () => {
  const fixture = await mount(0, 66);
  const report = vi.spyOn(console, 'warn').mockImplementation(() => {});
  let frame = 0;
  try {
    await waitFor(() => Boolean(fixture.root.querySelector('[data-flower-message-id="latest"]')));
    const message = fixture.root.querySelector('[data-flower-message-id="latest"]');
    const composer = fixture.root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    composer.value = 'Keep my draft during a view failure';
    composer.dispatchEvent(new Event('input', { bubbles: true }));
    composer.focus(); composer.setSelectionRange(5, 13);
    const viewport = fixture.root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -600, bubbles: true }));
    viewport.scrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight - 600);
    viewport.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const bounds = viewport.getBoundingClientRect();
    const anchor = [...viewport.querySelectorAll<HTMLElement>('[data-flower-message-id]')].find(node => {
      const rect = node.getBoundingClientRect(); return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
    })!;
    expect(anchor).toBeTruthy();
    const offset = anchor.getBoundingClientRect().top;
    const positions: number[] = [];
    const sample = () => { positions.push(anchor.getBoundingClientRect().top); frame = requestAnimationFrame(sample); };
    frame = requestAnimationFrame(sample);
    const request = fixture.history.mock.calls[0][1];
    fixture.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'sync-history', reading_revision: request.reading_revision,
      update: { thread_id: 'sync-history', turn_id: 'turn', run_id: 'run', base_version: 7, view_version: 8,
        facts: { activity: 'idle', last_outcome: 'completed', queue_count: 0 }, items: [{ kind: 'remove', item_id: 'earlier' }],
        turns: { value: [{ turn_id: 'turn', run_id: 'run', started_at: '2026-10-26T00:00:00Z', ended_at: '2026-10-26T00:01:00Z',
          outcome: 'completed', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000, final_item_ids: ['latest'],
          intermediate_item_ids: ['earlier'], final_boundary_complete: true }] },
      },
    });
    await waitFor(() => fixture.history.mock.calls.length === 2);
    expect(fixture.connect).toHaveBeenCalledTimes(1);
    expect(fixture.root.querySelector('[data-flower-sync-state="failed"]')).toBeNull();
    expect(fixture.root.querySelector('[data-flower-message-id="latest"]')).toBe(message);
    expect(fixture.root.querySelector('[data-flower-message-id="earlier"]')).not.toBeNull();
    expect(composer.value).toBe('Keep my draft during a view failure');
    expect(document.activeElement).toBe(composer);
    expect([composer.selectionStart, composer.selectionEnd]).toEqual([5, 13]);
    const diagnostic = report.mock.calls.find(call => call[0] === 'Flower reading observation is recovering.')?.[1];
    expect(diagnostic).toMatchObject({ contract_field: 'intermediate_item_ids', contract_reason: 'missing_item', reference_item_id: 'earlier',
      thread_id: 'sync-history', base_version: 7, view_version: 8, reading_revision: request.reading_revision, changes_remove: 1,
      runtime_observedVersion: 7, candidate_items: 65 });
    const repairedRevision = fixture.history.mock.calls.at(-1)![1].reading_revision;
    fixture.push({ schema_version: 3, kind: 'thread.batch', reading_revision: repairedRevision,
      update: { thread_id: 'sync-history', turn_id: 'turn', run_id: 'run', base_version: 7, view_version: 8,
        facts: { activity: 'idle', queue_count: 0, last_outcome: 'completed' },
        items: [{ kind: 'replace', item_id: 'latest', item: { ...fixture.items.at(-1)!, text: 'Still streaming after repair' } }] } });
    await waitFor(() => fixture.root.textContent?.includes('Still streaming after repair') === true);
    expect(fixture.root.querySelector('[data-flower-message-id="latest"]')).toBe(message);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    cancelAnimationFrame(frame);
    expect(positions.length).toBeGreaterThan(2);
    expect(Math.max(...positions.map(top => Math.abs(top - offset)))).toBeLessThanOrEqual(1);
    expect(fixture.full).not.toHaveBeenCalled();
  } finally { cancelAnimationFrame(frame); report.mockRestore(); disposeRenderedSurface(fixture.root); }
});


it('opens a confirmed Goal without a history read and accepts the next 66-member delta', async () => {
  const f = await mount(0, 66);
  await waitFor(() => Boolean(f.root.querySelector('[data-flower-message-id="latest"]')));
  const message = f.root.querySelector('[data-flower-message-id="latest"]');
  const reads = f.history.mock.calls.length;
  f.root.querySelector<HTMLButtonElement>('.flower-goal-tag')!.click();
  await waitFor(() => document.querySelector<HTMLTextAreaElement>('.flower-goal-input')?.value === 'Keep live observation');
  expect(f.history).toHaveBeenCalledTimes(reads);
  const request = f.history.mock.calls.at(-1)![1];
  f.push({ schema_version: 3, kind: 'thread.batch', reading_revision: request.reading_revision,
    update: { thread_id: 'sync-history', turn_id: 'turn', run_id: 'run', base_version: 7, view_version: 8,
      facts: { activity: 'idle', queue_count: 0, last_outcome: 'completed' },
      items: f.items.map(item => ({ kind: 'replace', item_id: item.id, item: { ...item, text: item.text + ' updated' } })) } });
  await waitFor(() => f.root.textContent?.includes('Accepted response updated') === true);
  expect(f.root.querySelector('[data-flower-message-id="latest"]')).toBe(message);
  expect(f.root.querySelector('[data-flower-sync-state="failed"]')).toBeNull();
  expect(f.history).toHaveBeenCalledTimes(reads);
  expect(f.connect).toHaveBeenCalledTimes(1);
});

it('repairs repeated invalidations without a retry ceiling or duplicate reads', async () => {
  const f = await mount();
  await waitFor(() => Boolean(f.root.querySelector('[data-flower-message-id="latest"]')));
  const row = f.root.querySelector('[data-flower-message-id="latest"]');
  for (let round = 0; round < 3; round++) {
    const before = f.history.mock.calls.length;
    const revision = f.history.mock.calls.at(-1)![1].reading_revision;
    const invalidated: FlowerLiveStreamEnvelope = { schema_version: 3, kind: 'thread.batch', reading_revision: revision,
      history_invalidated: { thread_id: 'sync-history' } };
    f.push(invalidated); f.push(invalidated);
    await waitFor(() => f.history.mock.calls.length === before + 1, 4000);
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(f.root.querySelector('[data-flower-message-id="latest"]')).toBe(row);
    expect(f.root.querySelector('.flower-thread-sync-error')).toBeNull();
  }
  expect(f.connect).toHaveBeenCalledTimes(1);
  expect(f.full).not.toHaveBeenCalled();
});


it('keeps a rejected thread repair local without reconnecting the healthy workspace', async () => {
  const f = await mount();
  await waitFor(() => Boolean(f.root.querySelector('[data-flower-message-id="latest"]')));
  const message = f.root.querySelector('[data-flower-message-id="latest"]');
  const revision = f.history.mock.calls.at(-1)![1].reading_revision;
  f.history.mockRejectedValueOnce(Object.assign(new Error('Thread access changed'), { status: 403 }));
  f.push({ schema_version: 3, kind: 'thread.batch', reading_revision: revision, history_invalidated: { thread_id: 'sync-history' } });
  await waitFor(() => Boolean(f.root.querySelector('.flower-thread-sync-error')));
  await new Promise(resolve => setTimeout(resolve, 600));
  expect(f.connect).toHaveBeenCalledTimes(1);
  expect(f.history).toHaveBeenCalledTimes(2);
  expect(f.root.querySelector('[data-flower-message-id="latest"]')).toBe(message);
  expect(f.root.querySelector('[data-flower-sync-state="failed"]')).toBeNull();
});

it('repairs a rejected delta queued before HTTP baseline confirmation even without a later live frame', async () => {
  const f = await mount();
  await waitFor(() => Boolean(f.root.querySelector('[data-flower-message-id="latest"]')));
  const row = f.root.querySelector('[data-flower-message-id="latest"]');
  const read = f.history.getMockImplementation()!;
  f.history.mockImplementationOnce(async (...args) => {
    const view = await read(...args);
    f.push({ schema_version: 3, kind: 'thread.batch', reading_revision: args[1].reading_revision,
      update: { thread_id: 'sync-history', turn_id: 'turn', run_id: 'run', base_version: 7, view_version: 8,
        facts: { activity: 'idle', last_outcome: 'completed', queue_count: 0 }, items: [{ kind: 'remove', item_id: 'earlier' }],
        turns: { value: [{ ...view.current.turns![0], intermediate_item_ids: ['earlier'] }] } } });
    await new Promise(resolve => setTimeout(resolve, 100));
    return view;
  });
  const revision = f.history.mock.calls.at(-1)![1].reading_revision;
  f.push({ schema_version: 3, kind: 'thread.batch', reading_revision: revision, history_invalidated: { thread_id: 'sync-history' } });
  await waitFor(() => f.history.mock.calls.length === 3, 4000);
  expect(f.connect).toHaveBeenCalledTimes(1);
  expect(f.root.querySelector('[data-flower-message-id="latest"]')).toBe(row);
  expect(f.root.querySelector('.flower-thread-sync-error')).toBeNull();
});
