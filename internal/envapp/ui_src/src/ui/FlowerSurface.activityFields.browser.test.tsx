import '../index.css';
import './flower-feature.css';
import { page } from 'vitest/browser';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { FlowerLiveStreamEnvelope, FlowerRuntimeCurrentView, FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { adapter, deferred, disposeRenderedSurface, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { readingRoot, type ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
let warningSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warningSpy = vi.spyOn(console, 'warn');
});
afterEach(() => {
  const warnings = warningSpy.mock.calls.filter((args: unknown[]) => String(args[0]).includes('computations created outside'));
  warningSpy.mockRestore();
  expect(warnings).toEqual([]);
});

describe('field-backed activity in the product surface', () => {
  it.each([['published', true], ['published', false], ['current', true], ['current', false]] as const)(
    'keeps %s computer details stable until the read settles (result saved: %s)', async (source, saved) => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'computer-details', messages: [] });
    const callID = 'tool:turn:computer';
    const identity = { thread_id: seed.thread_id, item_id: callID, turn_id: 'turn', run_id: 'run' };
    const structure = deferred<void>();
    const payload = deferred<void>();
    const result = deferred<void>();
    const fields = [{ path: '/payload/rows_provided', kind: 'scalar' as const, value: saved },
      { path: '/payload/rows', kind: 'array' as const, count: Number(saved) }];
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: [{ id: callID,
      turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool',
      activity: { item_id: 'computer', tool_id: 'computer-call', tool_name: 'computer_exec', kind: 'tool', status: 'success', severity: 'normal' },
      activity_summary: { version: 'v1', label: 'Inspect animation', renderer: 'computer', fields },
    }] };
    const history = source === 'current' ? { loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }) }
      : publishedTranscript(seed, [{ key: { kind: 'item', id: callID }, revision: 1, created_at: '2026-11-29T00:00:00Z',
        turn_id: 'turn', run_id: 'run', tool: { name: 'computer_exec', status: 'success', renderer: 'computer', description: 'Inspect animation' } }], 0);
    const loadActivityStructure: NonNullable<FlowerSurfaceAdapter['loadActivityStructure']> = async () => {
      await structure.promise;
      return { ...identity, version: 'v1', field: { path: '/payload', kind: 'object', count: fields.length }, children: fields, next: fields.length, has_more: false };
    };
    const loadActivityValue = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (_thread, request) => {
      if (request.path === '/payload') {
        await payload.promise;
        return { ...identity, path: request.path, value: { rows_provided: saved } };
      }
      expect(request.path).toBe('/payload/rows/0');
      await result.promise;
      const title = 'completed_reads';
      return { ...identity, path: request.path, value: { format: 'text' }, text_fields: [
        { path: `${request.path}/title`, kind: 'string', bytes: title.length, inline_text: title },
      ] };
    });
    const surface = renderSurfaceWithAdapterProps({ ...adapter(true), ...history, listThreads: async () => [seed], loadActivityStructure, loadActivityValue },
      { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id }, layout: true });
    const row = () => surface.querySelector<HTMLElement>(`[data-flower-activity-item-id="${callID}"]`)!;
    await vi.waitFor(() => expect(row()).toBeTruthy());
    const toggle = row().querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!;
    toggle.click();
    const details = () => row().querySelector<HTMLElement>('.flower-activity-inline-details-content')!;
    const unavailable = DEFAULT_FLOWER_SURFACE_COPY.chat.toolActivity.detailsUnavailable;
    const frames: { placeholder: boolean; unavailable: boolean; result: boolean; height: number }[] = [];
    let frame = 0;
    const sample = () => {
      const panel = details();
      frames.push({ placeholder: !!panel.querySelector('.flower-activity-detail-placeholder')?.checkVisibility(),
        unavailable: panel.innerText.includes(unavailable), result: panel.innerText.includes('completed_reads'), height: panel.getBoundingClientRect().height });
      frame = requestAnimationFrame(sample);
    };
    const pendingHeight = () => {
      expect(details().innerText).not.toContain(unavailable);
      const placeholder = details().querySelector<HTMLElement>('.flower-activity-detail-placeholder');
      expect(placeholder?.checkVisibility()).toBe(true);
      return placeholder!.getBoundingClientRect().height;
    };
    try {
      await vi.waitFor(() => expect(row().dataset.state).toBe('open'));
      const initialHeight = pendingHeight();
      expect(initialHeight).toBeGreaterThan(0);
      sample();
      await new Promise(requestAnimationFrame);
      structure.resolve();
      await vi.waitFor(() => expect(loadActivityValue.mock.calls.map(([, request]) => request.path)).toContain('/payload'));
      expect(pendingHeight()).toBe(initialHeight);
      payload.resolve();
      if (saved) {
        await vi.waitFor(() => expect(loadActivityValue.mock.calls.map(([, request]) => request.path)).toContain('/payload/rows/0'));
        expect(pendingHeight()).toBe(initialHeight);
        result.resolve();
        await vi.waitFor(() => expect(details().innerText).toContain('completed_reads'));
        expect(details().innerText).not.toContain(unavailable);
      } else {
        await vi.waitFor(() => expect(details().innerText).toContain(unavailable));
        expect(loadActivityValue).toHaveBeenCalledTimes(1);
      }
      expect(details().querySelector('.flower-activity-detail-placeholder')).toBeNull();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(frames.length).toBeGreaterThan(1);
      expect(frames.filter(view => !view.placeholder && !view.result && !view.unavailable)).toEqual([]);
      if (saved) {
        expect(frames.some(view => view.unavailable)).toBe(false);
        expect(frames.filter(view => view.height < frames[0].height)).toEqual([]);
      }
    } finally {
      cancelAnimationFrame(frame);
      structure.resolve(); payload.resolve(); result.resolve();
      disposeRenderedSurface(surface);
    }
  });

  it.each([320, 1280])('shows the weather invocation headings after opening the tool group at %ipx', async width => {
    await page.viewport(width, 850);
    const seed = thread({ thread_id: 'weather', messages: [] });
    const common = { turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-11-30T06:09:00Z' };
    const turn: ReadingNode = { ...common, key: { kind: 'process', id: 'turn' }, tool_count: 2 };
    const group: ReadingNode = { ...common, key: { kind: 'sequence', id: 'calls' }, tool_count: 2 };
    const command = '确认长沙当地日期和时间';
    const url = 'https://api.open-meteo.com/v1/forecast';
    const rows: ReadingNode[] = [
      { ...common, key: { kind: 'item', id: 'clock' }, tool: { name: 'terminal_exec', status: 'success', renderer: 'terminal', label: command, operation: 'exec' } },
      { ...common, key: { kind: 'item', id: 'forecast' }, tool: { name: 'web_fetch', status: 'success', renderer: 'web_fetch', label: `Web fetch · ${url}`, target_url: url } },
    ];
    const history = publishedTranscript(seed, [turn], 0, { children: new Map([['turn', [group]], ['calls', rows]]) });
    const details = vi.fn(async (): Promise<never> => { throw new Error('Unexpected tool detail request'); });
    const root = renderSurfaceWithAdapterProps({ ...adapter(), ...history, listThreads: async () => [seed], loadActivityStructure: details,
      loadActivityValue: details, loadActivityField: details }, { focusThreadRequest: { request_id: 'open', thread_id: 'weather' } });
    const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector);
    await waitFor(() => !!button('.flower-turn-summary-button'));
    expect(root.querySelector('[data-flower-activity-item-id]')).toBeNull();
    for (let cycle = 0; cycle < 2; cycle++) {
      button('.flower-turn-summary-button')!.click();
      for (const [id, title] of [['clock', command], ['forecast', url]]) {
        const row = () => root.querySelector<HTMLElement>(`[data-flower-activity-item-id="${id}"] .flower-activity-inline-title`);
        await waitFor(() => row()?.checkVisibility() === true && row()!.innerText.includes(title));
        expect(row()!.getBoundingClientRect().width).toBeGreaterThan(0);
      }
      expect(button('.flower-tool-sequence-toggle')).toBeNull();
      button('.flower-turn-summary-button')!.click();
      await waitFor(() => !root.querySelector('[data-flower-activity-item-id]'));
    }
    expect(details).not.toHaveBeenCalled();
  });

  it.each(['', 'old output'])('keeps terminal bytes atomic across live summaries and a failed detail read: %j', async initial => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'atomic-terminal', messages: [] });
    let value = { operation: 'read', command: 'inspect', output: initial, first_seq: initial ? 1 : 0, last_seq: initial ? 2 : 0, latest_seq: initial ? 2 : 0 };
    const item = (version: number) => ({ id: 'tool:turn:atomic', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool' as const,
      activity: { item_id: 'atomic', tool_id: 'atomic', tool_name: 'terminal_read', kind: 'tool', status: 'success', severity: 'normal' },
      activity_summary: { version: 'v' + version, label: 'Inspect output', renderer: 'terminal' as const,
        fields: Object.entries(value).map(([key, val]) => typeof val === 'string'
          ? { path: '/payload/' + key, kind: 'string' as const, bytes: val.length }
          : { path: '/payload/' + key, kind: 'scalar' as const, value: val }) } });
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: [item(1)] };
    let release: (() => void) | undefined;
    let fail = false, hold = false;
    const loadActivityValue = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (_thread, request) => {
      const snapshot = { ...value };
      if (hold) await new Promise<void>(resolve => { release = resolve; });
      if (fail) throw new Error('Private optional detail error');
      return { thread_id: seed.thread_id, item_id: request.item_id, turn_id: 'turn', run_id: 'run', path: request.path, value: snapshot };
    });
    const events: FlowerLiveStreamEnvelope[] = [];
    let wake: (() => void) | undefined;
    const loadHistory = vi.fn(async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }));
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadActivityValue, loadHistory,
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'atomic-observer', summaries: [seed] };
        const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
        try { while (!signal.aborted) { const frame = events.shift(); if (frame) yield frame; else await new Promise<void>(resolve => { wake = resolve; }); } }
        finally { signal.removeEventListener('abort', abort); }
      },
    }, { focusThreadRequest: { request_id: 'atomic', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="tool:turn:atomic"] button')));
    const row = root.querySelector('[data-flower-activity-item-id="tool:turn:atomic"]')!;
    const toggle = row.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!;
    toggle.click();
    await waitFor(() => loadActivityValue.mock.calls.length === 1);
    await new Promise(resolve => setTimeout(resolve, 100));
    value = { ...value, output: 'complete output', first_seq: 1, last_seq: 30, latest_seq: 30 };
    hold = true; fail = true;
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id,
      update: { thread_id: seed.thread_id, base_version: 1, view_version: 2, facts: { activity: 'idle', queue_count: 0 },
        items: [{ kind: 'replace', item_id: 'tool:turn:atomic', item: item(2) }] } }); wake?.();
    await waitFor(() => loadActivityValue.mock.calls.length === 2);
    expect(root.querySelector('[data-flower-sync-state="failed"]')).toBeNull();
    expect(row.querySelector('.flower-activity-terminal-output')?.textContent ?? '').toBe(initial);
    release!();
    await waitFor(() => Boolean(root.querySelector('.flower-chat-notices .flower-history-navigation button')));
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(loadActivityValue).toHaveBeenCalledTimes(2);
    expect(root.textContent).not.toContain('Private optional detail error');
    fail = false; hold = false;
    root.querySelector<HTMLButtonElement>('.flower-chat-notices .flower-history-navigation button')!.click();
    await waitFor(() => row.querySelector('.flower-activity-terminal-output')?.textContent === 'complete output');
    expect(loadActivityValue).toHaveBeenCalledTimes(3);
    expect(loadHistory).toHaveBeenCalledTimes(1);
    expect(root.querySelector('[data-flower-sync-state="failed"]')).toBeNull();
    expect(row.querySelector('[data-flower-disclosure-trigger]')).toBe(toggle);
    toggle.click();
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(loadActivityValue).toHaveBeenCalledTimes(3);
  });
  it.each([['update', 1, 'Edited panda-bicycle.html'], ['delete', 1, 'Delete panda-bicycle.html'], ['noop', 1, 'Edit panda-bicycle.html'], ['update', 2, 'Edited 2 files']] as const)('shows %s patch titles for %d files without collapsed detail requests', async (changeType, count, label) => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'patch-fields', title: 'Patch summary', messages: [] });
    const patchItem = (version: string) => ({ id: 'tool:turn:patch', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool' as const,
      activity: { item_id: 'patch', tool_id: 'patch', tool_name: 'file_apply_patch', kind: 'tool', status: 'success', severity: 'normal' },
      activity_summary: { version, label: 'file_apply_patch', renderer: 'patch' as const,
        values: count === 1 ? { '/payload/mutations/0/display_name': 'panda-bicycle.html', '/payload/mutations/0/change_type': changeType } : {},
        fields: [{ path: '/payload/mutations', kind: 'array' as const, count },
          { path: '/payload/files_changed', kind: 'scalar' as const, value: count },
          { path: '/payload/additions', kind: 'scalar' as const, value: 13 }, { path: '/payload/deletions', kind: 'scalar' as const, value: 11 }] },
    });
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: [patchItem('v1')] };
    const events: FlowerLiveStreamEnvelope[] = [];
    let wake: (() => void) | undefined;
    const forbidden = vi.fn(async () => { throw new Error('Collapsed patch must not load details.'); });
    const loadActivityValue = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (_thread, request) => ({
      thread_id: seed.thread_id, item_id: request.item_id, turn_id: 'turn', run_id: 'run', path: request.path,
      value: request.path === '/payload' ? { files_changed: count, additions: 13, deletions: 11 }
        : { display_name: 'panda-bicycle.html', change_type: changeType, additions: 111, deletions: 109, unified_diff: '--- a/panda-bicycle.html\n+++ b/panda-bicycle.html\n@@ -1 +1 @@\n-before\n+after' },
    }));
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadActivityValue,
      loadActivityField: forbidden, loadActivityStructure: forbidden, loadHistoryItem: forbidden, loadHistoryBody: forbidden,
      loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }),
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'patch-observer', summaries: [seed] };
        const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
        try { while (!signal.aborted) { const value = events.shift(); if (value) yield value; else await new Promise<void>(resolve => { wake = resolve; }); } }
        finally { signal.removeEventListener('abort', abort); }
      },
    }, { focusThreadRequest: { request_id: 'open-patch', thread_id: seed.thread_id } });
    root.style.height = '780px';
    const row = () => root.querySelector('[data-flower-activity-item-id="tool:turn:patch"]');
    await waitFor(() => row()?.textContent?.replaceAll(/\s/gu, '').includes(label.replaceAll(/\s/gu, '')) === true);
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(loadActivityValue).not.toHaveBeenCalled();
    expect(forbidden).not.toHaveBeenCalled();
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id,
      update: { thread_id: seed.thread_id, base_version: 1, view_version: 2, facts: { activity: 'idle', queue_count: 0 },
        items: [{ kind: 'replace', item_id: 'tool:turn:patch', item: patchItem('v2') }] } }); wake?.();
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(loadActivityValue).not.toHaveBeenCalled();
    const toggle = row()!.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!;
    toggle.click();
    await waitFor(() => loadActivityValue.mock.calls.some(([, request]) => request.path.startsWith('/payload/mutations/')));
    await waitFor(() => row()?.textContent?.includes('after') === true);
    expect(row()?.querySelector('.flower-activity-inline-line')?.textContent?.replaceAll(/\s/gu, '')).toContain(label.replaceAll(/\s/gu, ''));
    expect(row()?.querySelector('.flower-activity-inline-change-stats')?.textContent?.replaceAll(/\s/gu, '')).toContain('+13/−11');
    toggle.click();
    await new Promise(resolve => setTimeout(resolve, 150));
    const calls = loadActivityValue.mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(loadActivityValue).toHaveBeenCalledTimes(calls);
    toggle.click();
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(row()?.querySelector('.flower-activity-inline-line')?.textContent?.replaceAll(/\s/gu, '')).toContain(label.replaceAll(/\s/gu, ''));
    expect(forbidden).not.toHaveBeenCalled();
    disposeRenderedSurface(root);
  });

  it('observes activity visibility only after DOM adoption and releases it on disposal', async () => {
    const NativeObserver = globalThis.IntersectionObserver;
    const early: string[] = [];
    const observed = new Set<Element>();
    class TrackedObserver extends NativeObserver {
      private nodes = new Set<Element>();
      observe(node: Element) { if (!node.isConnected) early.push(node.className); this.nodes.add(node); observed.add(node); super.observe(node); }
      unobserve(node: Element) { this.nodes.delete(node); observed.delete(node); super.unobserve(node); }
      disconnect() { for (const node of this.nodes) observed.delete(node); this.nodes.clear(); super.disconnect(); }
    }
    vi.stubGlobal('IntersectionObserver', TrackedObserver);
    try {
      const seed = thread({ thread_id: 'observer-thread', messages: [] });
      const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: [{
        id: 'tool:turn:inspect', kind: 'tool', turn_id: 'turn', run_id: 'run', ordinal: 1,
        activity: { item_id: 'inspect', tool_id: 'inspect', tool_name: 'inspect', kind: 'tool', status: 'success' },
        activity_summary: { version: 'v1', label: 'Inspect', renderer: 'structured', fields: [] },
      }] };
      const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed],
        loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }),
      }, { focusThreadRequest: { request_id: 'open-observer', thread_id: seed.thread_id } });
      await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="tool:turn:inspect"]')));
      const row = root.querySelector<HTMLElement>('[data-flower-activity-item-id="tool:turn:inspect"]')!;
      const toggle = row.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!;
      expect(observed.has(row)).toBe(false);
      toggle.click();
      await waitFor(() => observed.has(row));
      toggle.click();
      await waitFor(() => !observed.has(row));
      toggle.click();
      await waitFor(() => observed.has(row));
      disposeRenderedSurface(root);
      expect(root.querySelector('.flower-composer')).toBeNull();
      expect([...observed]).toEqual([]);
      expect(early).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps the public description visible on each collapsed published tool', async () => {
    const seed = thread({ thread_id: 'tool-headings', messages: [] });
    const tools = [
      { name: 'terminal_exec', renderer: 'terminal', label: 'Run command', description: 'Check the database format' },
      { name: 'terminal_exec', renderer: 'terminal', label: 'Run command', description: 'Verify the restored thread' },
      { name: 'read_file', renderer: 'structured', label: 'settings.json', description: 'Read the selected profile' },
      { name: 'apply_patch', renderer: 'patch', label: 'Edit settings', description: 'Adjust the default profile' },
      { name: 'inspect', renderer: 'structured', label: 'Inspect', description: 'Inspect the saved reading position' },
    ];
    const history = publishedTranscript(seed, tools.map((tool, index) => ({ key: { kind: 'item', id: `tool:turn:${index}` },
      turn_id: 'turn', run_id: 'run', created_at: '2026-11-29T00:00:00Z', revision: 1, tool: { ...tool, status: 'success' } })), 0);
    const loadActivityStructure = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityStructure']>>(async () => { throw new Error('Unexpected detail read'); });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), ...history, listThreads: async () => [seed], loadActivityStructure },
      { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
    await waitFor(() => root.querySelectorAll('[data-flower-activity-item-id]').length === tools.length);
    for (const [index, tool] of tools.entries()) {
      const row = root.querySelector<HTMLElement>(`[data-flower-activity-item-id="tool:turn:${index}"]`)!;
      row.scrollIntoView({ block: 'nearest' });
      await waitFor(() => row.innerText.includes(tool.description));
      expect(row.innerText.split(tool.description), tool.name).toHaveLength(2);
      expect(row.querySelector('[aria-expanded="true"]')).toBeNull();
    }
    expect(loadActivityStructure).not.toHaveBeenCalled();
  });

  it.each([
    ['paged', 'continue', 'Goal not yet complete'], ['paged', 'blocked', 'Goal blocked'], ['paged', 'completed', 'Goal checked'],
    ['live', 'continue', 'Goal not yet complete'], ['live', 'blocked', 'Goal blocked'], ['live', 'completed', 'Goal checked'],
  ] as const)('shows the %s %s Goal disposition and reads text only when expanded', async (source, outcome, heading) => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'goal-fields', title: 'Goal review', messages: [] });
    const goal = { operation: 'review' as const, applied: outcome !== 'continue', version: 3, outcome };
    const live: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: [{
      id: 'tool:turn:goal', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool',
      activity: { item_id: 'goal', tool_id: 'goal', tool_name: 'goal', kind: 'tool', status: 'success', severity: 'normal' },
      activity_summary: { version: 'v1', label: 'Goal', renderer: 'structured', values: { '/payload/goal': goal }, fields: [{ path: '/payload/goal', kind: 'object', count: 6 }] },
    }] };
    const history = source === 'live' ? { loadHistory: async () => ({ current: live, thread: applyFlowerRuntimeCurrentView(seed, live) }) } : publishedTranscript(seed, [{ key: { kind: 'item', id: 'tool:turn:goal' }, turn_id: 'turn', run_id: 'run', revision: 7,
      created_at: '2026-11-29T19:00:00Z', tool: { name: 'goal', builtin: 'goal', status: 'success', renderer: 'structured', goal } }], 0);
    const reading = source === 'paged' ? { generation: 1, revision: 7, parent: readingRoot } : undefined;
    const loadActivityStructure = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityStructure']>>(async (_thread, input) => ({
      thread_id: seed.thread_id, item_id: input.item_id, turn_id: 'turn', run_id: 'run', tool_call_id: 'goal', version: 'v1',
      field: { path: '/payload', kind: 'object', count: 1 }, children: [{ path: '/payload/goal', kind: 'object', count: 6 }], next: 1, has_more: false,
    }));
    const values = { text: 'Complete the bounded reading implementation.', evidence: 'The final qualification remains open.' };
    const loadActivityValue = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (_thread, input) => ({
      thread_id: seed.thread_id, item_id: input.item_id, turn_id: 'turn', run_id: 'run', path: input.path, value: goal,
      text_fields: Object.entries(values).map(([key, value]) => ({ path: '/payload/goal/' + key, kind: 'string',
        source_id: key, run_id: 'run', bytes: new TextEncoder().encode(value).length })),
    }));
    const loadActivityField = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityField']>>(async (_thread, input) => {
      const raw = new TextEncoder().encode(values[input.source_id as keyof typeof values]);
      return { thread_id: seed.thread_id, path: input.path, source_id: input.source_id, run_id: 'run', bytes: raw.length,
        offset_bytes: input.offset_bytes, text: new TextDecoder().decode(raw.slice(input.offset_bytes, input.offset_bytes + input.limit_bytes!)) };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), ...history, listThreads: async () => [seed], loadActivityStructure, loadActivityValue, loadActivityField,
    }, { focusThreadRequest: { request_id: 'open-goal', thread_id: seed.thread_id } });
    root.style.height = '780px';
    const row = () => root.querySelector('[data-flower-activity-item-id="tool:turn:goal"]');
    await waitFor(() => row()?.textContent?.includes(heading) === true);
    expect(loadActivityStructure).not.toHaveBeenCalled();
    expect(loadActivityValue).not.toHaveBeenCalled();
    expect(loadActivityField).not.toHaveBeenCalled();
    const toggle = row()!.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!;
    expect(toggle).not.toBeNull();
    toggle.click();
    await waitFor(() => root.querySelector('.flower-goal-review-body')?.textContent?.includes(values.evidence) === true);
    expect(root.querySelector('.flower-goal-review-body')?.textContent).toContain(values.text);
    expect(loadActivityValue).toHaveBeenCalledTimes(1);
    expect(loadActivityStructure.mock.calls.map(([, request]) => request.reading)).toEqual(source === 'paged' ? [reading] : []);
    expect(loadActivityValue.mock.calls[0][1].reading).toEqual(reading);
    expect(loadActivityField.mock.calls.map(([, request]) => request.reading)).toEqual([reading, reading]);
    expect(loadActivityField.mock.calls.every(([, request]) => request.path.startsWith('/payload/goal/'))).toBe(true);
    toggle.click();
    const count = loadActivityField.mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(loadActivityField).toHaveBeenCalledTimes(count);
  });

  it('reads only disclosed rows and updates equal-shape content without resetting disclosure', async () => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'field-thread', title: 'Field-backed reading', messages: [] });
    const activity = { item_id: 'call', tool_id: 'call', tool_name: 'inspect', kind: 'tool', status: 'success', severity: 'normal' };
    const item = (version: string) => ({ id: 'tool:turn:call', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool' as const, activity,
      activity_summary: { version, label: 'Inspect results', renderer: 'structured' as const, fields: [{ path: '/payload/rows', kind: 'array' as const, count: 180 }] } });
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: [item('v1')] };
    const events: FlowerLiveStreamEnvelope[] = [];
    let wake: (() => void) | undefined;
    let content = 'Before';
    const sources = new Map<string, string>();
    const loadActivityValue = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (_thread, request) => {
      const row = { title: 'Visible row', content: content + '\n' + 'const visible = true;\n'.repeat(200) };
      return { thread_id: seed.thread_id, item_id: request.item_id, turn_id: 'turn', run_id: 'run', path: request.path,
        value: { format: 'code', language: 'ts' }, text_fields: Object.entries(row).map(([key, text]) => {
          const id = content + ':' + request.path + '/' + key; sources.set(id, text);
          return { path: request.path + '/' + key, kind: 'string' as const, bytes: new TextEncoder().encode(text).length, source_id: id, run_id: 'run' };
        }) };
    });
    const loadActivityField = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityField']>>(async (_thread, request) => {
      const bytes = new TextEncoder().encode(sources.get(request.source_id!)!);
      return { thread_id: seed.thread_id, path: request.path, source_id: request.source_id, run_id: 'run', bytes: bytes.length,
        offset_bytes: request.offset_bytes, text: new TextDecoder().decode(bytes.slice(request.offset_bytes, request.offset_bytes + request.limit_bytes!)) };
    });
    const full = vi.fn(async () => { throw new Error('Complete activity reads are forbidden.'); });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistoryItem: full, loadActivityValue, loadActivityField,
      loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }),
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'fields-observer', summaries: [seed] };
        const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
        try { while (!signal.aborted) { const value = events.shift(); if (value) yield value; else await new Promise<void>(resolve => { wake = resolve; }); } }
        finally { signal.removeEventListener('abort', abort); }
      },
    }, { focusThreadRequest: { request_id: 'open-fields', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="tool:turn:call"] button')));
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(loadActivityValue).not.toHaveBeenCalled();
    const toggle = root.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="tool:turn:call"] [data-flower-disclosure-trigger]')!;
    toggle.click();
    await waitFor(() => Boolean(root.querySelector('.flower-activity-field-rows pre code')));
    expect(root.querySelector('.flower-activity-field-rows pre code')?.textContent).toContain('Before');
    expect(loadActivityValue.mock.calls.every(call => call[1].path.startsWith('/payload/rows/'))).toBe(true);
    expect(loadActivityValue.mock.calls.length).toBeLessThan(5);
    content = 'Change';
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id,
      update: { thread_id: seed.thread_id, base_version: 1, view_version: 2, facts: { activity: 'idle', queue_count: 0 },
        items: [{ kind: 'replace', item_id: 'tool:turn:call', item: item('v2') }] } }); wake?.();
    await waitFor(() => root.querySelector('.flower-activity-field-rows pre code')?.textContent?.includes('Change') === true);
    expect(toggle.isConnected).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await new Promise(resolve => setTimeout(resolve, 100));
    const beforeCollapse = loadActivityValue.mock.calls.length;
    toggle.click();
    content = 'Hidden';
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id,
      update: { thread_id: seed.thread_id, base_version: 2, view_version: 3, facts: { activity: 'idle', queue_count: 0 },
        items: [{ kind: 'replace', item_id: 'tool:turn:call', item: item('v3') }] } }); wake?.();
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(loadActivityValue.mock.calls.length).toBe(beforeCollapse);
    const calls = loadActivityValue.mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(loadActivityValue.mock.calls.length).toBe(calls);
    expect(full).not.toHaveBeenCalled();
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });
  it('keeps terminal details responsive while same-size output changes faster than requests', async () => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'terminal-fields', title: 'Streaming fields', messages: [] });
    const fields = [{ path: '/payload/command', kind: 'string' as const, bytes: 11 },
      { path: '/payload/output', kind: 'string' as const, bytes: 6 }];
    const item = (version: string) => ({ id: 'tool:turn:call', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool' as const,
      activity: { item_id: 'call', tool_id: 'call', tool_name: 'terminal_exec', kind: 'tool', status: 'running', severity: 'normal' },
      activity_summary: { version, label: 'Inspect output', renderer: 'terminal' as const, fields } });
    const current = withInspectionGroup({ thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', activity: 'active', run_progress: { phase: 'tool_execution' }, view_version: 1, items: [item('v1')] }, 'tool:turn:call');
    const events: FlowerLiveStreamEnvelope[] = [];
    let wake: (() => void) | undefined;
    let version = 1;
    const loadActivityValue = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (_thread, request, signal) => {
      const value = { command: 'printf done', output: 'tick-' + version };
      await new Promise(resolve => setTimeout(resolve, 60));
      signal?.throwIfAborted();
      return { thread_id: seed.thread_id, item_id: request.item_id, turn_id: 'turn', run_id: 'run', path: request.path, value };
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadActivityValue,
      loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }),
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'terminal-observer', summaries: [seed] };
        const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
        try { while (!signal.aborted) { const value = events.shift(); if (value) yield value; else await new Promise<void>(resolve => { wake = resolve; }); } }
        finally { signal.removeEventListener('abort', abort); }
      },
    }, { focusThreadRequest: { request_id: 'terminal-fields', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await openInspectionGroup(root, 'tool:turn:call');
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="tool:turn:call"] [data-flower-disclosure-trigger]')));
    expect(loadActivityValue).not.toHaveBeenCalled();
    const toggle = root.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="tool:turn:call"] [data-flower-disclosure-trigger]')!;
    toggle.click();
    let ticks = 0;
    const timer = setInterval(() => {
      ticks++;
      const before = version++;
      events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id,
        update: { thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', base_version: before, view_version: version,
          facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'tool_execution' } },
          items: [{ kind: 'replace', item_id: 'tool:turn:call', item: item('v' + version) }] } }); wake?.();
    }, 8);
    try {
      await waitFor(() => Boolean(root.querySelector('.flower-activity-terminal-output')?.textContent?.includes('tick-')));
      await new Promise(resolve => setTimeout(resolve, 850));
    } finally { clearInterval(timer); }
    await waitFor(() => root.querySelector('.flower-activity-terminal-output')?.textContent?.includes('tick-' + version) === true);
    expect(ticks).toBeGreaterThan(100);
    expect(loadActivityValue.mock.calls.length).toBeLessThan(ticks / 2);
    expect(toggle.isConnected).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const activityRow = toggle.closest<HTMLElement>('.flower-activity-inline-row')!;
    activityRow.style.marginTop = '10000px';
    await new Promise(resolve => setTimeout(resolve, 180));
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    transcript.scrollTop = 0;
    transcript.dispatchEvent(new Event('scroll'));
    await waitFor(() => activityRow.getBoundingClientRect().top > transcript.getBoundingClientRect().bottom);
    await new Promise(resolve => setTimeout(resolve, 180));
    const callsWhileHidden = loadActivityValue.mock.calls.length;
    const beforeHidden = version++;
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id,
      update: { thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', base_version: beforeHidden, view_version: version,
        facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'tool_execution' } },
        items: [{ kind: 'replace', item_id: 'tool:turn:call', item: item('v' + version) }] } }); wake?.();
    await new Promise(resolve => setTimeout(resolve, 180));
    expect(loadActivityValue.mock.calls.length).toBe(callsWhileHidden);
    activityRow.style.marginTop = '';
    await waitFor(() => root.querySelector('.flower-activity-terminal-output')?.textContent?.includes('tick-' + version) === true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });

  it('waits for a small terminal body before applying its sequence or polling', async () => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'pending-terminal', title: 'Pending terminal body', messages: [] });
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: [{
      id: 'tool:turn:small', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool',
      activity: { item_id: 'small', tool_id: 'small', tool_name: 'terminal_exec', kind: 'tool', status: 'success', severity: 'normal' },
      activity_summary: { version: 'v1', label: 'Read small output', renderer: 'terminal', fields: [
        { path: '/payload/output', kind: 'string', bytes: 6 },
        { path: '/payload/command', kind: 'string', bytes: 7 },
        { path: '/payload/process_id', kind: 'string', bytes: 7 },
        { path: '/payload/operation', kind: 'string', bytes: 4 },
        { path: '/payload/first_seq', kind: 'scalar', value: 1 },
        { path: '/payload/last_seq', kind: 'scalar', value: 1 },
        { path: '/payload/latest_seq', kind: 'scalar', value: 2 },
      ] },
    }] };
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const loadActivityValue = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (_thread, request) => {
      await pending;
      return { thread_id: seed.thread_id, item_id: request.item_id, turn_id: 'turn', run_id: 'run', path: request.path,
        value: { output: 'first\n', command: 'inspect', process_id: 'process', operation: 'exec', first_seq: 1, last_seq: 1, latest_seq: 2 } };
    });
    const readTerminalProcess = vi.fn<NonNullable<FlowerSurfaceAdapter['readTerminalProcess']>>(async () => ({
      process_id: 'process', status: 'success', output: 'second\n', first_seq: 2, last_seq: 2, latest_seq: 2, has_more: false,
    }));
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadActivityValue, readTerminalProcess,
      loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }),
    }, { focusThreadRequest: { request_id: 'open-pending-terminal', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="tool:turn:small"] [data-flower-disclosure-trigger]')));
    root.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="tool:turn:small"] [data-flower-disclosure-trigger]')!.click();
    await waitFor(() => loadActivityValue.mock.calls.length === 1);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(readTerminalProcess).not.toHaveBeenCalled();
    release();
    await waitFor(() => root.querySelector('.flower-activity-terminal-output')?.textContent === 'first\nsecond\n');
    expect(readTerminalProcess.mock.calls.map(([request]) => request.after_seq)).toEqual([1]);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });

  it('opens a long terminal output through bounded visible ranges and stops at collapse', async () => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'long-terminal-fields', title: 'Long output', messages: [] });
    const bytes = new TextEncoder().encode('retained output line\n'.repeat(300) + ' '.repeat(10 << 20));
    const field = { path: '/payload/output', kind: 'string' as const, bytes: bytes.length, source_id: 'output-v1', run_id: 'run' };
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: [{
      id: 'tool:turn:long', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool',
      activity: { item_id: 'long', tool_id: 'long', tool_name: 'terminal_exec', kind: 'tool', status: 'success', severity: 'normal' },
      activity_summary: { version: 'v1', label: 'Read long output', renderer: 'terminal', fields: [{ path: field.path, kind: field.kind, bytes: field.bytes },
        { path: '/payload/command', kind: 'string', bytes: 7 }, { path: '/payload/exit_code', kind: 'scalar', value: 0 },
        { path: '/payload/first_seq', kind: 'scalar', value: 1 }, { path: '/payload/last_seq', kind: 'scalar', value: 300 }] },
    }] };
    const loadActivityValue = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (_thread, request) => ({
      thread_id: seed.thread_id, item_id: request.item_id, turn_id: 'turn', run_id: 'run', path: request.path,
      value: { command: 'inspect', exit_code: 0, first_seq: 1, last_seq: 300 }, text_fields: request.text_fields?.includes('output') ? [field] : [],
    }));
    let delivered = 0;
    const loadActivityField = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityField']>>(async (_thread, request, signal) => {
      signal?.throwIfAborted();
      const part = bytes.slice(request.offset_bytes, request.offset_bytes + request.limit_bytes!);
      delivered += part.length;
      return { thread_id: seed.thread_id, path: request.path, source_id: 'output-v1', run_id: 'run', bytes: bytes.length,
        offset_bytes: request.offset_bytes, text: new TextDecoder().decode(part) };
    });
    const full = vi.fn(async () => { throw new Error('Complete activity reads are forbidden.'); });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistoryItem: full, loadActivityValue, loadActivityField,
      loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }),
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'long-output-observer', summaries: [seed] };
        await new Promise<void>(resolve => { if (signal.aborted) resolve(); else signal.addEventListener('abort', () => resolve(), { once: true }); });
      },
    }, { focusThreadRequest: { request_id: 'open-long-output', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="tool:turn:long"] [data-flower-disclosure-trigger]')));
    expect(loadActivityValue).not.toHaveBeenCalled();
    expect(loadActivityField).not.toHaveBeenCalled();
    const toggle = root.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="tool:turn:long"] [data-flower-disclosure-trigger]')!;
    toggle.click();
    await waitFor(() => Boolean(root.querySelector('.flower-activity-field-viewport')?.textContent?.includes('retained output')));
    expect(delivered).toBeLessThanOrEqual(32768);
    expect(root.querySelector('.flower-activity-terminal-command')?.textContent).toContain('inspect');
    expect(root.querySelectorAll('.flower-activity-terminal-action-button')).toHaveLength(2);
    expect(loadActivityValue.mock.calls[0][1].fields).not.toContain('output');
    expect(loadActivityValue.mock.calls[0][1].text_fields).toEqual(['output']);
    const output = root.querySelector<HTMLElement>('.flower-activity-field-viewport')!;
    output.scrollTop = output.scrollHeight; output.dispatchEvent(new Event('scroll'));
    await waitFor(() => loadActivityField.mock.calls.length >= 2);
    toggle.click();
    await new Promise(resolve => setTimeout(resolve, 100));
    const stopped = loadActivityField.mock.calls.length;
    output.scrollTop = output.scrollHeight; output.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(loadActivityField.mock.calls.length).toBe(stopped);
    expect(full).not.toHaveBeenCalled();
  });

  it('reads live process output only at a disclosed field tail and cancels on collapse', async () => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'live-deferred', title: 'Live deferred output', messages: [] });
    const bytes = new TextEncoder().encode('initial output\n' + ' '.repeat(70000));
    const field = { path: '/payload/output', kind: 'string' as const, bytes: bytes.length, source_id: 'process-output', run_id: 'run' };
    const current = withInspectionGroup({ thread_id: seed.thread_id, activity: 'active', turn_id: 'turn', run_id: 'run',
      run_progress: { phase: 'tool_execution' }, view_version: 1, items: [{ id: 'tool:turn:live', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool',
        activity: { item_id: 'live', tool_id: 'live', tool_name: 'terminal_exec', kind: 'tool', status: 'running', severity: 'normal' },
        activity_summary: { version: 'v1', label: 'Read live output', renderer: 'terminal', fields: [
          { path: field.path, kind: field.kind, bytes: field.bytes }, { path: '/payload/command', kind: 'string', bytes: 7 },
          { path: '/payload/process_id', kind: 'string', bytes: 7 }, { path: '/payload/operation', kind: 'string', bytes: 4 }, { path: '/payload/first_seq', kind: 'scalar', value: 1 },
          { path: '/payload/last_seq', kind: 'scalar', value: 3 }] } }] }, 'tool:turn:live');
    const loadActivityValue: NonNullable<FlowerSurfaceAdapter['loadActivityValue']> = async (_thread, request) => ({
      thread_id: seed.thread_id, item_id: request.item_id, turn_id: 'turn', run_id: 'run', path: request.path,
      value: { command: 'inspect', process_id: 'process', operation: 'exec', first_seq: 1, last_seq: 3 }, text_fields: [field] });
    const loadActivityField = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityField']>>(async (_thread, request) => ({
      thread_id: seed.thread_id, path: request.path, source_id: field.source_id, run_id: 'run', bytes: bytes.length,
      offset_bytes: request.offset_bytes, text: new TextDecoder().decode(bytes.slice(request.offset_bytes, request.offset_bytes + request.limit_bytes!)) }));
    let pendingSignal: AbortSignal | undefined;
    const readTerminalProcess = vi.fn<NonNullable<FlowerSurfaceAdapter['readTerminalProcess']>>(async (request, signal) => {
      if (request.after_seq === 3) return { process_id: 'process', status: 'running', output: 'fresh output\n', first_seq: 4, last_seq: 4, latest_seq: 4, has_more: false };
      pendingSignal = signal;
      await new Promise<void>((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }));
      throw new Error('A cancelled process read cannot complete.');
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadActivityValue, loadActivityField, readTerminalProcess,
      loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }),
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'live-field-observer', summaries: [seed] };
        await new Promise<void>(resolve => { if (signal.aborted) resolve(); else signal.addEventListener('abort', () => resolve(), { once: true }); });
      },
    }, { focusThreadRequest: { request_id: 'live-fields', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await openInspectionGroup(root, 'tool:turn:live');
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="tool:turn:live"] [data-flower-disclosure-trigger]')));
    const toggle = root.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="tool:turn:live"] [data-flower-disclosure-trigger]')!;
    expect(readTerminalProcess).not.toHaveBeenCalled();
    toggle.click();
    await waitFor(() => Boolean(root.querySelector('.flower-activity-field-viewport')?.textContent?.includes('initial output')));
    expect(readTerminalProcess).not.toHaveBeenCalled();
    const viewport = root.querySelector<HTMLElement>('.flower-activity-field-viewport')!;
    for (let step = 0; step < 20 && !viewport.textContent?.includes('fresh output'); step++) {
      viewport.scrollTop = viewport.scrollHeight; viewport.dispatchEvent(new Event('scroll'));
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    await waitFor(() => viewport.textContent?.includes('fresh output') === true);
    expect(readTerminalProcess.mock.calls[0][0].after_seq).toBe(3);
    await waitFor(() => pendingSignal !== undefined);
    toggle.click();
    await waitFor(() => pendingSignal?.aborted === true);
    const stopped = readTerminalProcess.mock.calls.length;
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(readTerminalProcess.mock.calls.length).toBe(stopped);
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });

  it.each(['completion', 'overlapping handoff'])('retires process deltas exactly once during %s', async (mode) => {
    await page.viewport(1280, 900);
    const seed = thread({ thread_id: 'live-deferred', title: 'Live deferred output', messages: [] });
    const initialBytes = new TextEncoder().encode('initial output\n' + ' '.repeat(70000));
    const finalBytes = new TextEncoder().encode(new TextDecoder().decode(initialBytes) + 'fresh output\n');
    let bytes = initialBytes;
    let completed = false;
    const events: FlowerLiveStreamEnvelope[] = [];
    let wake: (() => void) | undefined;
    const field = { path: '/payload/output', kind: 'string' as const, bytes: bytes.length, source_id: 'process-output', run_id: 'run' };
    const current = withInspectionGroup({ thread_id: seed.thread_id, activity: 'active', turn_id: 'turn', run_id: 'run',
      run_progress: { phase: 'tool_execution' }, view_version: 1, items: [{ id: 'tool:turn:live', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool',
        activity: { item_id: 'live', tool_id: 'live', tool_name: 'terminal_exec', kind: 'tool', status: 'running', severity: 'normal' },
        activity_summary: { version: 'v1', label: 'Read live output', renderer: 'terminal', fields: [
          { path: field.path, kind: field.kind, bytes: field.bytes }, { path: '/payload/command', kind: 'string', bytes: 7 },
          { path: '/payload/process_id', kind: 'string', bytes: 7 }, { path: '/payload/operation', kind: 'string', bytes: 4 }, { path: '/payload/first_seq', kind: 'scalar', value: 1 },
          { path: '/payload/last_seq', kind: 'scalar', value: 3 }] } }] }, 'tool:turn:live');
    const loadActivityValue: NonNullable<FlowerSurfaceAdapter['loadActivityValue']> = async (_thread, request) => ({
      thread_id: seed.thread_id, item_id: request.item_id, turn_id: 'turn', run_id: 'run', path: request.path,
      value: { command: 'inspect', process_id: 'process', operation: 'exec', first_seq: 1, last_seq: completed ? 4 : 3 }, text_fields: [{ ...field, source_id: completed ? 'final-output' : field.source_id, bytes: bytes.length }] });
    const loadActivityField = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityField']>>(async (_thread, request) => ({
      thread_id: seed.thread_id, path: request.path, source_id: request.source_id, run_id: 'run', bytes: bytes.length,
      offset_bytes: request.offset_bytes, text: new TextDecoder().decode(bytes.slice(request.offset_bytes, request.offset_bytes + request.limit_bytes!)) }));
    let pendingSignal: AbortSignal | undefined;
    const pendingHandoffs: Array<() => void> = [];
    const readTerminalProcess = vi.fn<NonNullable<FlowerSurfaceAdapter['readTerminalProcess']>>(async (request, signal) => {
      if (request.after_seq === 3) return { process_id: 'process', status: 'running', output: mode === 'completion' ? 'fresh output\n' : 'fresh output\nlater output\n', first_seq: 4, last_seq: mode === 'completion' ? 4 : 5, latest_seq: mode === 'completion' ? 4 : 5, has_more: false };
      if (mode === 'overlapping handoff' && request.after_seq === 4) {
        // The transport may settle after cancellation. The owner must reject it.
        await new Promise<void>(resolve => pendingHandoffs.push(resolve));
        return { process_id: 'process', status: 'running', output: 'later output\n', first_seq: 5, last_seq: 5, latest_seq: 5, has_more: false };
      }
      pendingSignal = signal;
      await new Promise<void>((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }));
      throw new Error('A cancelled process read cannot complete.');
    });
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadActivityValue, loadActivityField, readTerminalProcess,
      loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }),
      async *connectLiveStream({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'live-field-observer', summaries: [seed] };
        const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
        try { while (!signal.aborted) { const value = events.shift(); if (value) yield value; else await new Promise<void>(resolve => { wake = resolve; }); } }
        finally { signal.removeEventListener('abort', abort); }
      },
    }, { focusThreadRequest: { request_id: 'live-fields', thread_id: seed.thread_id } });
    root.style.height = '780px';
    await openInspectionGroup(root, 'tool:turn:live');
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="tool:turn:live"] [data-flower-disclosure-trigger]')));
    const toggle = root.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="tool:turn:live"] [data-flower-disclosure-trigger]')!;
    expect(readTerminalProcess).not.toHaveBeenCalled();
    toggle.click();
    await waitFor(() => Boolean(root.querySelector('.flower-activity-field-viewport')?.textContent?.includes('initial output')));
    expect(readTerminalProcess).not.toHaveBeenCalled();
    const viewport = root.querySelector<HTMLElement>('.flower-activity-field-viewport')!;
    for (let step = 0; step < 20 && !viewport.textContent?.includes('fresh output'); step++) {
      viewport.scrollTop = viewport.scrollHeight; viewport.dispatchEvent(new Event('scroll'));
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    await waitFor(() => viewport.textContent?.includes('fresh output') === true);
    expect(readTerminalProcess.mock.calls[0][0].after_seq).toBe(3);
    await waitFor(() => pendingSignal !== undefined);
    completed = true; bytes = finalBytes;
    const live = current.items!.find(item => item.id === 'tool:turn:live')!;
    const finished = { ...live, activity: { ...live.activity!, status: mode === 'completion' ? 'success' : 'running' },
      activity_summary: { ...live.activity_summary!, version: 'v2', fields: [
        ...live.activity_summary!.fields.filter(field => field.path !== '/payload/output' && field.path !== '/payload/last_seq'),
        { path: '/payload/output', kind: 'string' as const, bytes: finalBytes.length },
        { path: '/payload/last_seq', kind: 'scalar' as const, value: 4 },
      ] } };
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id,
      update: { thread_id: seed.thread_id, base_version: 1, view_version: 2, facts: { activity: 'idle', queue_count: 0 },
        items: [{ kind: 'replace', item_id: finished.id, item: finished }] } }); wake?.();
    if (mode === 'overlapping handoff') {
      await waitFor(() => pendingHandoffs.length === 1);
      const fieldRoot = viewport.parentElement!;
      fieldRoot.style.transform = 'translateY(10000px)';
      await new Promise(resolve => setTimeout(resolve, 100));
      fieldRoot.style.transform = '';
      await waitFor(() => pendingHandoffs.length === 2);
      const reads = readTerminalProcess.mock.calls.length;
      pendingHandoffs[0]();
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(readTerminalProcess.mock.calls.length).toBe(reads);
      pendingHandoffs[1]();
    }
    await waitFor(() => loadActivityField.mock.calls.some(([, request]) => request.source_id === 'final-output'));
    await new Promise(resolve => setTimeout(resolve, 400));
    for (let step = 0; step < 10; step++) {
      viewport.scrollTop = viewport.scrollHeight; viewport.dispatchEvent(new Event('scroll'));
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    expect(viewport.textContent?.split('fresh output').length).toBe(2);
    if (mode === 'completion') expect(viewport.querySelector('[data-field-live-output]')).toBeNull();
    else expect(viewport.querySelector('[data-field-live-output]')?.textContent).toBe('later output\n');
    expect(toggle.isConnected).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('.flower-thread-sync-error')).toBeNull();
  });

});
import { openInspectionGroup, withInspectionGroup } from './flowerToolInspection.testHarness';
