import '../index.css';
import './flower-feature.css';

import { commands, page, userEvent } from 'vitest/browser';
import { expect, it, onTestFinished, vi } from 'vitest';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, subagentDetail, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';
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
  await waitFor(() => runtime.querySelectorAll('.flower-status-card [data-flower-subagent-row]').length === 3);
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
  await waitFor(() => getComputedStyle(runtime.querySelector('.flower-status-panel')!).opacity === '1');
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
