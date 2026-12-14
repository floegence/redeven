import '../index.css';
import './flower-feature.css';

import { page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FlowerLiveStreamEnvelope, FlowerSubagentDetail } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, liveBootstrap, openThreadStatus, renderSurfaceWithAdapterProps, subagentDetail, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';

afterEach(() => {
  document.documentElement.classList.remove('dark', 'light');
});

describe('Subagent identity and reading surfaces', () => {
  for (const theme of ['dark', 'light'] as const) {
    it(`keeps avatars consistent and a clear transcript in ${theme} mode`, async () => {
      await page.viewport(1440, 1000);
      document.documentElement.classList.add(theme);
      const names = ['Source Quality Review', 'Agent Research Blogs', 'Agent Product Updates', 'Agent Projects', 'Agent Changelog'];
      const descriptions = ['Check the original sources, release dates, and scope of each claim.', 'Collect recent engineering posts about AI agents and developer tools.', 'Review product releases and highlight verified changes.', 'Research open source agent projects and compare their recent progress.', 'Summarize the verified changes.'];
      const summaries = names.map((name, index) => subagentSummary({
        parent_thread_id: 'thread-avatar-parent',
        thread_id: `thread-avatar-child-${index}`,
        task_name: name,
        title: name,
        task_description: descriptions[index],
        status: index === 0 ? 'running' : index === 1 ? 'waiting_input' : index === 3 ? 'failed' : 'completed',
        created_at_ms: Date.now() - 176_000,
        updated_at_ms: Date.now(),
      }));
      const snapshot = thread({ thread_id: 'thread-avatar-parent', title: 'Agent research', status: 'running', subagents: summaries, messages: [] });
      const base = subagentDetail({ summary: summaries[0]! });
      const detail: FlowerSubagentDetail = { ...base, current: { ...base.current, run_progress: { phase: 'streaming' }, items: [
        { id: 'mission', turn_id: 'child-turn-1', run_id: 'child-run-1', ordinal: 1, kind: 'user', created_at: new Date().toISOString(), text: '## Delegated mission\nCheck source quality and scope for the latest AI agent report.\n\n### Research approach\nRead original sources, distinguish release notes from plans, and link the evidence.' },
        { id: 'findings', turn_id: 'child-turn-1', run_id: 'child-run-1', ordinal: 2, kind: 'assistant', created_at: new Date().toISOString(), text: '## Source review\nThe release notes and original repositories agree on the current feature set.\n\n- Verified dates against the original changelogs.\n- Checked the documented API boundaries.\n- Kept uncertain rollout claims separate from confirmed releases.\n\n### Next step\nReview the remaining engineering posts and return a concise evidence summary.' },
      ] } };
      let presented = false;
      const runtime = renderSurfaceWithAdapterProps({
        ...adapter(true),
        listThreads: vi.fn(async () => [snapshot]),
        loadThread: vi.fn(async () => liveBootstrap(snapshot, 1)),
        loadSubagentDetail: vi.fn(async () => detail),
      }, { onThreadSelectionEvent: (event) => { if (event.phase === 'content_presented') presented = true; } });
      runtime.style.height = '900px';
      await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-avatar-parent"] button')));
      (runtime.querySelector('[data-thread-id="thread-avatar-parent"] button') as HTMLButtonElement).click();
      await openThreadStatus(runtime);
      await waitFor(() => presented && runtime.querySelector('[data-flower-subagent-count]')?.getAttribute('data-flower-subagent-count') === '5');
      const card = runtime.querySelector<HTMLElement>('.flower-status-card')!;
      await waitFor(() => card.querySelectorAll('[data-flower-subagent-row]').length === 4);
      await userEvent.click(page.getByRole('button', { name: 'Show 1 more', exact: true }));
      await waitFor(() => card.querySelectorAll('[data-flower-subagent-row]').length === 5);
      expect(card.querySelector('[data-flower-subagent-status="failed"] .flower-subagent-status-indicator-failed')).not.toBeNull();
      await page.viewport(320, 750);
      await waitFor(() => card.getBoundingClientRect().right <= 320);
      expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
      await page.viewport(1440, 1000);
      const rows = [...document.querySelectorAll<HTMLButtonElement>('[data-flower-subagent-row]')];
      expect(rows.every((row) => row.querySelector('svg') && !row.querySelector('canvas'))).toBe(true);
      expect(rows.every((row) => getComputedStyle(row.querySelector<HTMLElement>('[data-flower-subagent-avatar]')!).borderRadius === '50%')).toBe(true);
      const first = rows.find((row) => row.dataset.flowerSubagentStatus === 'running')!;
      const identity = first.querySelector<HTMLElement>('[data-flower-subagent-avatar]')!;
      expect(identity.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 100 100');
      await page.screenshot({ element: card, path: `__screenshots__/subagent-appearance/list-${theme}.png` });
      first.click();
      await waitFor(() => Boolean(document.querySelector('.flower-subagent-detail-transcript')));
      const windowSurface = document.querySelector<HTMLElement>('.flower-subagent-detail-window')!;
      const avatar = windowSurface.querySelector<HTMLElement>('[data-flower-subagent-avatar]')!;
      expect(avatar.dataset.flowerSubagentAvatar).toBe(identity.dataset.flowerSubagentAvatar);
      expect(avatar.querySelector('svg')?.innerHTML).toBe(identity.querySelector('svg')?.innerHTML);
      expect(getComputedStyle(avatar).borderRadius).toBe('28%');
      expect(windowSurface.querySelector('canvas[data-thinking-orb-state]')).toBeNull();
      const ledger = windowSurface.querySelector<HTMLElement>('.flower-subagent-detail-timeline')!;
      expect(getComputedStyle(ledger, '::before').content).toBe('none');
      expect(windowSurface.scrollWidth).toBeLessThanOrEqual(windowSurface.clientWidth + 1);
      await page.screenshot({ element: windowSurface, path: `__screenshots__/subagent-appearance/detail-${theme}.png` });

      await page.viewport(540, 800);
      await waitFor(() => windowSurface.getBoundingClientRect().width < 540);
      expect(windowSurface.scrollWidth).toBeLessThanOrEqual(windowSurface.clientWidth + 1);
      expect(avatar.getBoundingClientRect().width).toBe(24);
      await page.screenshot({ element: windowSurface, path: `__screenshots__/subagent-appearance/detail-narrow-${theme}.png` });
    });
  }
});

it('preserves the focused task across status changes and hides an empty inventory', async () => {
  await page.viewport(1100, 850);
  const children = [0, 1, 2, 3].map((index) => subagentSummary({
    parent_thread_id: 'disclosure-parent', thread_id: 'disclosure-child-' + index,
    task_name: 'Task ' + index, status: 'completed', updated_at_ms: 500 + index,
  }));
  const parent = thread({ thread_id: 'disclosure-parent', subagents: [children[0]!] });
  let emit: ((value: FlowerLiveStreamEnvelope | null) => void) | undefined;
  const runtime = renderSurfaceWithAdapterProps({
    ...adapter(true), listThreads: vi.fn(async () => [parent]), loadThread: vi.fn(async () => liveBootstrap(parent)),
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [parent] };
      while (!signal.aborted) {
        const event = await new Promise<FlowerLiveStreamEnvelope | null>((resolve) => {
          emit = resolve;
          signal.addEventListener('abort', () => resolve(null), { once: true });
        });
        if (!event) return;
        emit = undefined;
        yield event;
      }
    },
  }, { focusThreadRequest: { request_id: 'focus-disclosure', thread_id: parent.thread_id } });
  runtime.style.height = '800px';
  let previous = children.slice(0, 1);
  const push = async (subagents: typeof children) => {
    const changes = [...previous.filter(child => !subagents.some(next => next.thread_id === child.thread_id)).map(child => ({ thread_id: child.thread_id, summary: null })), ...subagents.map(summary => ({ thread_id: summary.thread_id, summary }))];
    for (const change of changes) {
      await waitFor(() => emit !== undefined);
      const send = emit!;
      emit = undefined;
      send({ schema_version: 3, kind: 'thread.batch', thread_id: parent.thread_id, child_change: { ...change, count: subagents.length } });
    }
    previous = subagents;
    await waitFor(() => Number(runtime.querySelector('[data-flower-subagent-count]')?.getAttribute('data-flower-subagent-count') ?? 0) === subagents.length);
  };
  await openThreadStatus(runtime);
  await waitFor(() => runtime.querySelector('[data-flower-subagent-count]')?.getAttribute('data-flower-subagent-count') === '1');
  const first = runtime.querySelector<HTMLButtonElement>('[data-flower-subagent-row]')!;
  first.focus();
  await push(children);
  expect(document.activeElement).toBe(first);
  const later = { ...children[3]!, thread_id: 'later', task_name: 'Late Runner', updated_at_ms: 1 };
  await push([...children, later]);
  expect(runtime.querySelector('.flower-status-subagents')!.textContent).not.toContain('Late Runner');
  await push([...children, { ...later, status: 'running' }]);
  await waitFor(() => runtime.querySelector('[data-flower-subagent-row="0"]')?.textContent === 'Late Runner');
  await push([{ ...children[0]!, status: 'running' }]);
  const current = runtime.querySelector<HTMLButtonElement>('[data-flower-subagent-row="0"]')!;
  expect(current.dataset.flowerSubagentStatus).toBe('running');
  current.focus();
  await push([children[0]!]);
  expect(current.dataset.flowerSubagentStatus).toBe('completed');
  expect(document.activeElement).toBe(current);
  await userEvent.keyboard('{Escape}');
  const toggle = runtime.querySelector<HTMLButtonElement>('.flower-thread-status-toggle')!;
  expect(document.activeElement).toBe(toggle);
  await userEvent.keyboard('{Enter}');
  await push([]);
  expect(runtime.querySelector('.flower-status-subagents')).toBeNull();
});
