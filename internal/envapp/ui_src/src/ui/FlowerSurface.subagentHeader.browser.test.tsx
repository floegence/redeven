import '../index.css';
import './flower-feature.css';

import { commands, page, userEvent } from 'vitest/browser';
import { expect, it, onTestFinished, vi } from 'vitest';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, subagentDetail, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';
import type { ReadingChildCursor } from '../../../../flower_ui/src/flowerReadingDocument';

it('shows settled tasks by name and opens the failed child in one action', async () => {
  const parentID = 'survey';
  const children = ['Source check', 'Release notes', 'Benchmarks'].map((name, index) => subagentSummary({
    parent_thread_id: parentID, thread_id: `task-${index}`, task_name: name, status: index === 1 ? 'failed' : 'completed',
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

it('reads the first directory page on display and loads the next only on demand', async () => {
  const parent = thread({ thread_id: 'inventory-parent' });
  const child = (id: string) => subagentSummary({ parent_thread_id: parent.thread_id, thread_id: id, task_name: id });
  const cursor = { parent: parent.thread_id, after: 'first', scope: 'scope' };
  const children = vi.fn(async (_thread: string, next: ReadingChildCursor | undefined) => next
    ? { children: [child('second')] } : { children: [child('first')], next: cursor });
  const published = publishedTranscript(parent, [], 0);
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(), ...published,
    listThreads: async () => [parent], reading: { ...published.reading, children },
    loadHistory: async (...args) => {
      const view = await published.loadHistory(...args);
      const window = { ...view.current.window!, child_count: 2 };
      return { thread: { ...view.thread, history_window: window }, current: { ...view.current, window } };
    },
  }, { focusThreadRequest: { request_id: 'inventory-pages', thread_id: parent.thread_id } });
  const section = () => runtime.querySelector<HTMLElement>('.flower-status-subagents');
  await waitFor(() => section()?.querySelectorAll('[data-flower-subagent-row]').length === 1);
  expect(children.mock.calls).toEqual([[parent.thread_id, undefined, expect.any(AbortSignal)]]);
  await userEvent.click(page.getByRole('button', { name: 'Load more subagents', exact: true }));
  await waitFor(() => section()?.querySelectorAll('[data-flower-subagent-row]').length === 2);
  expect(children.mock.calls[1]).toEqual([parent.thread_id, cursor, expect.any(AbortSignal)]);
});
