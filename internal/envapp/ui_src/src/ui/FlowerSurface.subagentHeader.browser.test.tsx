import '../index.css';
import './flower-feature.css';

import { commands, page, userEvent } from 'vitest/browser';
import { expect, it, onTestFinished, vi } from 'vitest';
import { countIslandRows, type FlowerIslandRow } from '../../../../flower_ui/src/flowerIslandOverview';
import { adapter, deferred, flush, liveBootstrap, openThreadStatus, renderSurfaceWithAdapterProps, subagentDetail, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';
import type { ReadingChildCursor } from '../../../../flower_ui/src/flowerReadingDocument';

it('shows settled tasks by name and opens the failed child in one action', async () => {
  const parentID = 'survey';
  const children = ['Source check', 'Release notes', 'Benchmarks'].map((name, index) => subagentSummary({
    parent_thread_id: parentID, thread_id: `task-${index}`, task_name: name, status: index === 1 ? 'failed' : 'completed', updated_at_ms: [1, 3, 2][index],
  }));
  const parent = thread({ thread_id: parentID, subagents: children });
  const loadSubagentDetail = vi.fn(async () => subagentDetail({ summary: children[1]! }));
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [parent],
    loadThread: async () => liveBootstrap(parent), loadSubagentDetail, loadTaskFiles: vi.fn(),
  }, { focusThreadRequest: { request_id: 'inventory', thread_id: parentID } });
  runtime.style.height = '800px';
  await openThreadStatus(runtime);
  await waitFor(() => runtime.querySelectorAll('.flower-status-card [data-flower-subagent-row]').length === 3);
  const panel = runtime.querySelector<HTMLElement>('.flower-status-panel')!;
  await waitFor(() => getComputedStyle(panel).opacity === '1' && getComputedStyle(panel).transform === 'none');
  const rows = [...runtime.querySelectorAll<HTMLButtonElement>('.flower-status-card [data-flower-subagent-row]')];
  expect(rows.map(row => row.textContent)).toEqual(['Release Notes', 'Benchmarks', 'Source Check']);
  for (const row of rows) {
    const avatar = row.querySelector<HTMLElement>('[data-flower-subagent-avatar]')!;
    const name = row.querySelector<HTMLElement>('.flower-subagent-dropdown-name')!;
    const icon = row.querySelector<HTMLElement>('.flower-subagent-status-indicator')!;
    const portrait = avatar.getBoundingClientRect(), label = name.getBoundingClientRect(), status = icon.getBoundingClientRect();
    expect(getComputedStyle(avatar).borderRadius).toBe('50%');
    expect(portrait.width).toBe(portrait.height);
    expect(portrait.right).toBeLessThan(label.left);
    expect(label.right).toBeLessThan(status.left);
    expect(Math.abs((portrait.top + portrait.height / 2) - (status.top + status.height / 2))).toBeLessThan(1);
  }
  expect(rows[0]!.getAttribute('aria-label')).toContain('Failed');
  expect(document.querySelector('.flower-subagents-dropdown')).toBeNull();
  expect(loadSubagentDetail).not.toHaveBeenCalled();
  await page.screenshot({ element: runtime.querySelector('.flower-status-float')!, path: '__screenshots__/subagent-header/inline-tasks.png' });
  const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  await touch.emulateTouchInput(true);
  onTestFinished(() => touch.emulateTouchInput(false));
  expect(rows[0]!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  rows[0]!.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-detail="open"]')));
  expect(loadSubagentDetail.mock.calls).toHaveLength(1);
  expect(loadSubagentDetail.mock.calls[0]?.slice(0, 2)).toEqual([parentID, children[1]!.thread_id]);
  expect(document.querySelector('.flower-subagents-dropdown')).toBeNull();
  await userEvent.click(page.elementLocator(document.querySelector('.flower-subagent-detail-window')!).getByRole('button', { name: 'Close', exact: true }));
  expect(document.activeElement).toBe(rows[0]);
});

it('keeps loaded SubAgent details out of root-thread island counts', async () => {
  const parentID = 'running-parent';
  const child = subagentSummary({ parent_thread_id: parentID, thread_id: 'running-child', status: 'running' });
  const parent = thread({ thread_id: parentID, title: 'Parent task', subagents: [child] });
  const peer = thread({ thread_id: 'running-peer', title: 'Other task', status: 'running' });
  let islandRows: readonly FlowerIslandRow[] | undefined;
  const onIslandRows = vi.fn((rows: readonly FlowerIslandRow[] | undefined) => { islandRows = rows; });
  const childDetail = subagentDetail({ summary: child, current: {
    thread_id: child.thread_id, view_version: 3, activity: 'active', turn_id: 'child-turn', run_id: 'child-run',
    run_progress: { phase: 'streaming' },
    items: [{ kind: 'assistant', id: 'child-work', turn_id: 'child-turn', run_id: 'child-run', ordinal: 1, text: 'Child work', live: true }],
  } });
  const loadSubagentDetail = vi.fn(async () => childDetail);
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), disableLiveStream: true, listThreads: async () => [parent, peer],
    loadThread: async () => liveBootstrap(parent), loadSubagentDetail, loadTaskFiles: vi.fn(),
  }, { focusThreadRequest: { request_id: 'island-roots', thread_id: parentID }, onIslandRows });
  runtime.style.height = '800px';

  await openThreadStatus(runtime);
  await waitFor(() => Boolean(islandRows?.some(row => row.id === parentID)) && Boolean(runtime.querySelector('.flower-status-subagents [data-flower-subagent-row]')));
  const childRow = runtime.querySelector<HTMLButtonElement>('.flower-status-subagents [data-flower-subagent-row]')!;
  await userEvent.click(page.elementLocator(childRow));
  await waitFor(() => loadSubagentDetail.mock.calls.length === 1
    && document.querySelector('.flower-subagent-detail-transcript')?.textContent?.includes('Child work') === true);
  await flush();

  expect(islandRows?.map(row => row.id)).toEqual(expect.arrayContaining([parentID, peer.thread_id]));
  expect(islandRows?.map(row => row.id)).not.toContain(child.thread_id);
  expect(countIslandRows(islandRows)).toMatchObject({ running: 1, waiting: 0, unread: 0 });
});

it('shows cross-page highlights before expanding a large directory and deduplicates the next page', async () => {
  const parent = thread({ thread_id: 'inventory-parent' });
  const child = (id: string, status = 'completed', updated_at_ms = 1) => subagentSummary({ parent_thread_id: parent.thread_id, thread_id: id, task_name: id, status, updated_at_ms });
  const firstPage = Array.from({ length: 24 }, (_, index) => child(`older-${index}`));
  const tail = [child('runner', 'running'), child('canceled', 'canceled', 4), child('failed', 'failed', 3), child('finished', 'completed', 2), child('last', 'completed', 2)];
  const cursor = { parent: parent.thread_id, after: 'first', scope: 'scope' };
  const children = vi.fn(async (_thread: string, next: ReadingChildCursor | undefined) => next
    ? { children: tail } : { children: firstPage, highlights: tail.slice(0, 4), next: cursor });
  const published = publishedTranscript(parent, [], 0);
  const stream = liveStream({ thread_id: parent.thread_id, view_version: 1, activity: 'idle' });
  stream.envelope({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [parent] });
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), ...published, connectLiveStream: stream.connect,
    listThreads: async () => [parent], reading: { ...published.reading, children },
    loadHistory: async (...args) => {
      const view = await published.loadHistory(...args);
      const window = { ...view.current.window!, child_count: 29 };
      return { thread: { ...view.thread, history_window: window }, current: { ...view.current, window } };
    },
  }, { focusThreadRequest: { request_id: 'inventory-pages', thread_id: parent.thread_id } });
  const section = () => runtime.querySelector<HTMLElement>('.flower-status-subagents');
  runtime.style.height = '800px';
  await openThreadStatus(runtime);
  const rows = () => [...(section()?.querySelectorAll('[data-flower-subagent-row]') ?? [])];
  await waitFor(() => rows().length === 4);
  expect(rows().map(row => row.textContent)).toEqual(['Runner', 'Canceled', 'Failed', 'Finished']);
  expect(children.mock.calls).toEqual([[parent.thread_id, undefined, expect.any(AbortSignal)]]);
  await waitFor(() => getComputedStyle(runtime.querySelector('.flower-status-panel')!).opacity === '1');
  await page.screenshot({ element: runtime.querySelector('.flower-status-float')!, path: '__screenshots__/subagent-header/many-tasks.png' });
  expect(section()?.textContent).toContain('Show 25 more');
  tail.shift();
  stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: parent.thread_id, child_change: { thread_id: 'runner', summary: null, count: 28 } });
  await waitFor(() => rows().at(-1)?.textContent === 'Last');
  expect(children.mock.calls[1]).toEqual([parent.thread_id, undefined, expect.any(AbortSignal)]);
  await userEvent.click(page.getByRole('button', { name: 'Show 24 more', exact: true }));
  await waitFor(() => rows().length === 28);
  expect(children.mock.calls[2]).toEqual([parent.thread_id, cursor, expect.any(AbortSignal)]);
  await userEvent.click(page.getByRole('button', { name: 'Show less', exact: true }));
  await waitFor(() => rows().length === 4);
});

it('keeps available tasks visible and actionable while opening, refreshing and retrying the directory', async () => {
  const child = subagentSummary({ parent_thread_id: 'stable-parent', task_name: 'Check Output' });
  const parent = thread({ thread_id: child.parent_thread_id, subagents: [child] });
  const published = publishedTranscript(parent, [], 0);
  const pageWith = (name: string) => ({ children: [{ ...child, task_name: name }] });
  const first = deferred<ReturnType<typeof pageWith>>();
  const refresh = deferred<ReturnType<typeof pageWith>>();
  const retry = deferred<ReturnType<typeof pageWith>>();
  const children = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(refresh.promise).mockReturnValueOnce(retry.promise);
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(), ...published, listThreads: async () => [parent],
    reading: { ...published.reading, children }, loadHistory: async (...args) => {
      const view = await published.loadHistory(...args);
      const window = { ...view.current.window!, child_count: 1 };
      return { thread: { ...view.thread, subagents: [child], history_window: window }, current: { ...view.current, window } };
    },
  }, { focusThreadRequest: { request_id: 'stable-preview', thread_id: parent.thread_id } });
  const row = () => runtime.querySelector<HTMLButtonElement>('.flower-status-subagents [data-flower-subagent-row]');
  const status = () => runtime.querySelector('.flower-status-subagents [role="status"]');
  await openThreadStatus(runtime);
  await waitFor(() => children.mock.calls.length === 1);
  expect(row()?.textContent).toBe('Check Output');
  expect(status()).toBeNull();
  first.resolve(pageWith('Review Output'));
  await waitFor(() => row()?.textContent === 'Review Output');
  const toggle = runtime.querySelector<HTMLButtonElement>('.flower-thread-status-toggle')!;
  await userEvent.click(page.elementLocator(toggle));
  await waitFor(() => !runtime.querySelector('.flower-status-panel'));
  await userEvent.click(page.elementLocator(toggle));
  await waitFor(() => children.mock.calls.length === 2);
  const retained = row();
  expect(retained?.textContent).toBe('Review Output');
  expect(retained?.disabled).toBe(false);
  expect(status()).toBeNull();
  refresh.reject(new Error('Temporary connection failure'));
  await userEvent.click(page.elementLocator(runtime).getByRole('button', { name: 'Retry', exact: true }));
  expect(row()).toBe(retained);
  expect(status()).toBeNull();
  retry.resolve(pageWith('Publish Output'));
  await waitFor(() => row()?.textContent === 'Publish Output');
  expect(row()).toBe(retained);
});
