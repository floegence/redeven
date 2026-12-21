import { openReplyDetails, closeReplyDetails } from './flowerReplyOutcome.testHarness';
import '../index.css';
import './flower-feature.css';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSignal } from 'solid-js';
import { page, userEvent } from 'vitest/browser';

import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import type {
  FlowerLiveStreamEnvelope,
  FlowerRuntimeCurrentView,
  FlowerSubagentDetail,
  FlowerTurnLaunchInput,
  FlowerTurnLaunchReceipt,
} from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import {
  activityItem,
  activityTimeline,
  adapter,
  deferred,
  inputRequest,
  launchReceipt,
  liveBootstrap,
  openThreadStatus,
  readStatus,
  renderSurfaceWithAdapter,
  renderSurfaceWithAdapterProps,
  runtimeCurrentView,
  settingsSnapshot,
  subagentDetail,
  subagentSummary,
  thread,
  wait,
  waitFor,
} from './FlowerSurface.navigation.testHarness';

function controlledWorkspaceStream(initial: readonly FlowerLiveStreamEnvelope[]) {
  const queued = [...initial];
  let wake: (() => void) | undefined;
  let drain: (() => void) | undefined;
  return {
    drained: () => queued.length ? new Promise<void>(resolve => { drain = resolve; }) : Promise.resolve(),
    push(value: FlowerLiveStreamEnvelope) {
      queued.push(value);
      wake?.();
      wake = undefined;
    },
    async *connect({ signal }: Readonly<{ signal: AbortSignal }>): AsyncIterable<FlowerLiveStreamEnvelope> {
      while (!signal.aborted) {
        const value = queued.shift();
        if (value) {
          yield value;
          if (!queued.length) { drain?.(); drain = undefined; }
          continue;
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
          signal.addEventListener('abort', () => resolve(), { once: true });
        });
      }
    },
  };
}

function completedTerminalThread() {
  const threadID = 'thread-ca1c0220d0484c81cf2a5644d83439b5';
  const runID = 'turn-terminal';
  return thread({
    thread_id: threadID,
    title: 'Terminal convergence',
    status: 'success',
    active_run_id: undefined,
    updated_at_ms: 796,
    read_status: readStatus(false, 796, 'success'),
    messages: [
      { id: 'terminal-user', turn_id: runID, role: 'user', content: '你知道redeven吗', status: 'complete', created_at_ms: 790 },
      { id: 'terminal-thinking-1', turn_id: runID, role: 'assistant', content: '', status: 'complete', created_at_ms: 791, blocks: [{ type: 'thinking', content: '先检查项目信息。' }] },
      {
        id: 'terminal-tool-1', turn_id: runID, role: 'assistant', content: '', status: 'complete', created_at_ms: 792,
        blocks: [activityTimeline({
          thread_id: threadID, run_id: runID, turn_id: runID,
          items: [activityItem({ item_id: 'terminal-call-1', label: 'Inspect project' })],
        })],
      },
      { id: 'terminal-thinking-2', turn_id: runID, role: 'assistant', content: '', status: 'complete', created_at_ms: 793, blocks: [{ type: 'thinking', content: '整理检查结果。' }] },
      {
        id: 'terminal-tool-2', turn_id: runID, role: 'assistant', content: '', status: 'complete', created_at_ms: 794,
        blocks: [activityTimeline({
          thread_id: threadID, run_id: runID, turn_id: runID,
          items: [activityItem({ item_id: 'terminal-call-2', label: 'Read documentation' })],
        })],
      },
      { id: 'terminal-answer', turn_id: runID, role: 'assistant', content: 'Redeven 是一个本地开发环境产品。', status: 'complete', created_at_ms: 796 },
    ],
  });
}

async function expectTerminalTranscript(runtime: HTMLElement, timeout?: number) {
  await waitFor(() => !!runtime.querySelector('[data-flower-message-id="terminal-answer"]'), timeout);
  const transcript = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
  expect([...transcript.querySelectorAll<HTMLElement>('[data-flower-message-id]')].map(row => row.dataset.flowerMessageId))
    .toEqual(['terminal-user', 'terminal-tool-1', 'terminal-tool-2', 'terminal-answer']);
  expect([...transcript.querySelectorAll<HTMLElement>('[data-flower-activity-item-id]')].map(row => row.dataset.flowerActivityItemId))
    .toEqual(['terminal-call-1', 'terminal-call-2']);
  expect(transcript.textContent).toContain('你知道redeven吗');
  expect(transcript.textContent).toContain('Redeven 是一个本地开发环境产品。');
  expect(transcript.textContent).not.toMatch(/先检查项目信息|整理检查结果/);
  expect(transcript.querySelector('.flower-thinking-disclosure')).toBeNull();
}

beforeEach(async () => { await page.viewport(1280, 900); });

describe('Redi final thread cache and workspace transport', () => {
  it('keeps an open child body through a full root cache, pin refresh, root baselines and native updates', async () => {
    const parentID = 'retained-root-11';
    const child = subagentSummary({ parent_thread_id: parentID, thread_id: 'retained-child', task_name: 'Inspect retained work', status: 'running' });
    const roots = Array.from({ length: 12 }, (_, index) => thread({ thread_id: 'retained-root-' + index, title: 'Visited root ' + index,
      ...(index === 11 ? { subagents: [child] } : {}) }));
    const parent = roots[11]!;
    const firstDetail = deferred<FlowerSubagentDetail>();
    const detail = subagentDetail({ summary: child, current: { thread_id: child.thread_id, view_version: 3, activity: 'active',
      turn_id: 'retained-turn', run_id: 'retained-run', run_progress: { phase: 'streaming' },
      items: [{ kind: 'assistant', id: 'retained-output', turn_id: 'retained-turn', run_id: 'retained-run', ordinal: 1, text: 'Canonical retained work', live: true }] } });
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: roots }]);
    const loadSubagentDetail = vi.fn().mockImplementationOnce(() => firstDetail.promise).mockResolvedValue(detail);
    const setThreadPinned = vi.fn(async () => [{ thread_id: parentID, pinned_at_ms: 10, pin_rank: 1, settings_revision: 2 }]);
    const listThreads = vi.fn(async () => roots);
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads, setThreadPinned, connectLiveStream: stream.connect,
      loadThread: vi.fn(async id => liveBootstrap(roots.find(value => value.thread_id === id)!)), loadSubagentDetail });
    for (const root of roots) {
      await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="' + root.thread_id + '"] button')));
      runtime.querySelector<HTMLButtonElement>('[data-thread-id="' + root.thread_id + '"] button')!.click();
      await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === root.thread_id
        && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false');
    }
    await openThreadStatus(runtime);
    await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-row="0"]')));
    document.querySelector<HTMLButtonElement>('[data-flower-subagent-row="0"]')!.click();
    await waitFor(() => Boolean(document.querySelector('.flower-subagent-detail-loading')));
    firstDetail.resolve(detail);
    await waitFor(() => document.querySelector('.flower-subagent-detail-transcript')?.textContent?.includes('Canonical retained work') === true);
    const window = document.querySelector('.flower-subagent-detail-window');
    const row = document.querySelector('[data-flower-row-message-id="retained-output"]');
    expect(runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id')).toBe(parent.thread_id);
    const listReads = listThreads.mock.calls.length;
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="' + parentID + '"] .flower-thread-card-pin-button')!.click();
    await waitFor(() => listThreads.mock.calls.length > listReads);
    expect(setThreadPinned).toHaveBeenCalledExactlyOnceWith(parentID, true);
    expect(document.querySelector('.flower-subagent-detail-transcript')?.textContent).toContain('Canonical retained work');
    stream.push({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: roots });
    await waitFor(() => loadSubagentDetail.mock.calls.length === 2);
    expect(document.querySelector('.flower-subagent-detail-transcript')?.textContent).toContain('Canonical retained work');
    stream.push({ schema_version: 3, kind: 'thread.batch', thread_id: parent.thread_id, subagent_update: {
      thread_id: child.thread_id, turn_id: 'retained-turn', run_id: 'retained-run', base_version: 3, view_version: 4,
      facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } },
      items: [{ kind: 'append', item_id: 'retained-output', append: { offset_bytes: new TextEncoder().encode('Canonical retained work').length, text: ' plus streamed work' } }],
    } });
    await waitFor(() => document.querySelector('.flower-subagent-detail-transcript')?.textContent?.includes('plus streamed work') === true);
    expect(document.querySelector('.flower-subagent-detail-window')).toBe(window);
    expect(document.querySelector('[data-flower-row-message-id="retained-output"]')).toBe(row);
    expect(document.querySelector('.flower-subagent-detail-loading, .flower-subagent-detail-state-error')).toBeNull();
  });

  it('keeps authoritative Stop visible after acknowledgement, navigation, and detail reload', async () => {
    const running = thread({ thread_id: 'thread-graceful-stop', status: 'running', active_run_id: 'run-stop', run_progress: { phase: 'tool_execution', run_id: 'run-stop', turn_id: 'turn-stop' }, messages: [{ id: 'user-stop', turn_id: 'turn-stop', role: 'user', content: 'Inspect device', status: 'complete', created_at_ms: 1 }] });
    const other = thread({ thread_id: 'thread-other-stop', title: 'Other conversation' });
    const cancellation = { thread_id: running.thread_id, turn_id: 'turn-stop', run_id: 'run-stop', source: 'user_stop', mode: 'graceful' as const, requested_at: '2026-09-10T03:00:00Z' };
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [running, other] }]);
    const stopping = { ...runtimeCurrentView(running, 2), cancellation, turn_id: 'turn-stop', run_id: 'run-stop' };
    let stopAccepted = false;
    const stopThread = vi.fn(async () => { stopAccepted = true; });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [running, other]),
      loadThread: vi.fn(async (id) => id === running.thread_id && stopAccepted
        ? { thread: applyFlowerRuntimeCurrentView(running, stopping), current: stopping }
        : liveBootstrap(id === running.thread_id ? running : other)), stopThread, connectLiveStream: vi.fn(stream.connect) });
    const select = async (id: string) => {
      await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${id}"] button`)));
      (runtime.querySelector(`[data-thread-id="${id}"] button`) as HTMLButtonElement).click();
      await waitFor(() => runtime.querySelector(`[data-thread-id="${id}"]`)?.getAttribute('data-flower-thread-active') === 'true');
    };
    await select(running.thread_id);
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-primary-action="stop"]')));
    (runtime.querySelector('[data-flower-primary-action="stop"]') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-turn-stopping')?.textContent === 'Stopping...');
    await wait(50);
    stream.push({ schema_version: 3, kind: 'thread.batch', thread_id: running.thread_id, current: stopping });
    expect((runtime.querySelector('[data-flower-primary-action="stop"]') as HTMLButtonElement).disabled).toBe(true);
    expect(runtime.querySelector('.flower-error-card')).toBeNull();
    const draft = runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement;
    expect(draft.disabled).toBe(false);
    draft.value = 'Keep this draft'; draft.dispatchEvent(new Event('input', { bubbles: true }));
    expect((runtime.querySelector('.flower-composer input[type="file"]') as HTMLInputElement | null)?.disabled).not.toBe(true);
    await select(other.thread_id);
    await select(running.thread_id);
    await waitFor(() => Boolean(runtime.querySelector('.flower-turn-stopping')));
    expect((runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement).value).toBe('Keep this draft');
    stream.push({ schema_version: 3, kind: 'thread.batch', thread_id: running.thread_id, current: { ...stopping, view_version: 3, activity: 'idle', run_progress: undefined, last_outcome: 'cancelled' } });
    await waitFor(() => runtime.querySelector('.flower-turn-stopping') === null);
    expect(runtime.querySelector('.flower-turn-stop-notice')).toBeNull();
    expect(runtime.querySelector('.flower-error-card')).toBeNull();
    expect(stopThread).toHaveBeenCalledTimes(1);
  });

  it('explains a user Stop with unconfirmed effects without offering replay', async () => {
    const failed = thread({ thread_id: 'thread-stop-unknown', status: 'failed', cancellation: { thread_id: 'thread-stop-unknown', turn_id: 'turn-stop', run_id: 'run-stop', source: 'user_stop', mode: 'graceful', requested_at: '2026-09-10T03:00:00Z' }, error: { code: 'floret_effect_outcome_unknown', message: 'private effect details' } });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${failed.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${failed.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-error-card')));
    expect(runtime.querySelector('.flower-error-card')?.textContent).toContain('Stopped with unconfirmed results');
    const details = await openReplyDetails(runtime);
    expect(details.textContent).toContain('This turn will not be replayed automatically.');
    expect(runtime.querySelector('.flower-error-actions')?.textContent).toContain('Inspect and continue');
    expect(details.textContent).not.toContain('private effect details');
    expect((runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement).disabled).toBe(false);
  });

  it('presents an unknown effect as terminal failure without replay controls', async () => {
    const failed = thread({
      thread_id: 'thread-unknown-effect-browser',
      title: 'Unknown effect',
      status: 'failed',
      error: {
        code: 'floret_effect_outcome_unknown',
        message: 'private effect dispatch state',
      },
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [failed]),
      loadThread: vi.fn(async () => liveBootstrap(failed)),
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${failed.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${failed.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-error-card')));

    const errorText = (await openReplyDetails(runtime)).textContent ?? '';
    expect(errorText).toContain('This turn cannot be retried.');
    expect(errorText).not.toContain('private effect dispatch state');
    expect(runtime.querySelector('.flower-error-actions')?.textContent).toContain('Inspect and continue');
    expect(runtime.querySelector('[data-flower-effect-retry]')).toBeNull();
    expect(runtime.querySelector('.flower-model-status-indicator')).toBeNull();
    expect((runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement).disabled).toBe(false);
  });

  it.each(['reselect', 'cached', 'cold'] as const)('confirms visible content after foreground reentry and %s navigation', async destination => {
    const first = thread({ thread_id: 'foreground-browser-first', updated_at_ms: 7, status: 'success', read_status: readStatus(true, 7) });
    const second = thread({ thread_id: 'foreground-browser-second', updated_at_ms: 9, status: 'success', read_status: readStatus(true, 9) });
    const [engaged, setEngaged] = createSignal(false);
    const loadThread = vi.fn(async (id: string) => liveBootstrap(id === first.thread_id ? first : second, id === first.thread_id ? 7 : 9));
    const markThreadRead = vi.fn(async (_id: string, snapshot: { activity_revision: number }) => readStatus(false, snapshot.activity_revision));
    const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [first, second]), loadThread, markThreadRead }, { get engaged() { return engaged(); } });
    const select = (id: string) => (runtime.querySelector('[data-thread-id="' + id + '"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="foreground-browser-first"] button')));
    if (destination === 'cached') {
      select(second.thread_id);
      await waitFor(() => loadThread.mock.calls.some(call => call[0] === second.thread_id));
      await wait(80);
    }
    select(first.thread_id);
    await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === first.thread_id);
    await wait(80);
    expect(markThreadRead).not.toHaveBeenCalled();
    const before = loadThread.mock.calls.length;
    setEngaged(true);
    const selected = destination === 'reselect' ? first : second;
    select(selected.thread_id);
    await waitFor(() => markThreadRead.mock.calls.some(call => call[0] === selected.thread_id));
    expect(runtime.querySelector('[data-thread-id="' + selected.thread_id + '"]')?.getAttribute('data-flower-thread-unread-dot')).toBe('false');
    expect(runtime.querySelector('.flower-chat-transcript')?.clientHeight).toBeGreaterThan(0);
    expect(markThreadRead.mock.calls.map(call => call[0])).toEqual([selected.thread_id]);
    expect(loadThread.mock.calls.length - before).toBeLessThanOrEqual(1);
    const after = loadThread.mock.calls.length;
    select(selected.thread_id);
    await wait(80);
    expect(markThreadRead).toHaveBeenCalledTimes(1);
    expect(loadThread).toHaveBeenCalledTimes(after);
  });

  it('coalesces live read revisions while one acknowledgement is in flight', async () => {
    const initial = thread({
      thread_id: 'thread-read-ack-coalescing',
      title: 'Read acknowledgement coalescing',
      status: 'success',
      read_status: readStatus(true, 7, 'success'),
    });
    const stream = controlledWorkspaceStream([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
      summaries: [initial],
    }]);
    const firstAcknowledgement = deferred<ReturnType<typeof readStatus>>();
    const markThreadRead = vi.fn(async (_threadID: string, snapshot: { activity_revision: number }) => {
      if (snapshot.activity_revision === 7) return firstAcknowledgement.promise;
      return {
        is_unread: false,
        snapshot,
        read_state: { last_seen_activity_revision: snapshot.activity_revision },
      };
    });
    let latestThread = initial;
    const loadThread = vi.fn(async () => liveBootstrap(latestThread, latestThread.updated_at_ms));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [initial]),
      loadThread,
      connectLiveStream: stream.connect,
      markThreadRead,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${initial.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${initial.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => markThreadRead.mock.calls.length === 1);

    latestThread = thread({
      ...initial,
      updated_at_ms: 8,
      read_status: readStatus(true, 8, 'success'),
    });
    stream.push({
      schema_version: 3,
      kind: 'summary.batch',
      summaries: [latestThread],
    });
    await waitFor(() => loadThread.mock.calls.length >= 2);
    latestThread = thread({
      ...initial,
      updated_at_ms: 9,
      read_status: readStatus(true, 9, 'success'),
    });
    stream.push({
      schema_version: 3,
      kind: 'summary.batch',
      summaries: [latestThread],
    });
    await waitFor(() => loadThread.mock.calls.length >= 3);
    await wait(25);
    expect(markThreadRead).toHaveBeenCalledTimes(1);

    firstAcknowledgement.resolve(readStatus(true, 9, 'success'));
    await waitFor(() => markThreadRead.mock.calls.length === 2);

    expect(markThreadRead.mock.calls.map((call) => call[1].activity_revision)).toEqual([7, 9]);
  });

  it.each(['following', 'reading'])('keeps a running Subagent window open and orders HTTP, live, and reconnect current views while %s', async mode => {
    const parent = thread({
      thread_id: 'thread-parent-live-subagent',
      title: 'Parent research task',
      status: 'running',
      active_run_id: 'parent-run',
      subagents: [],
    });
    const peer = thread({
      thread_id: 'thread-peer-live-subagent',
      title: 'Another parent task',
      subagents: [],
    });
    const child = subagentSummary({
      parent_thread_id: parent.thread_id,
      thread_id: 'thread-child-live-subagent',
      task_name: 'Research model releases',
      task_description: 'Review the latest model releases.',
      status: 'running',
    });
    const stream = controlledWorkspaceStream([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
      summaries: [parent, peer],
    }]);
    const surfaceAdapter = adapter(true);
    const firstDetail = deferred<FlowerSubagentDetail>();
    let parentDetailVersion = 1;
    const runningChildCurrent = (viewVersion: number, output: string): FlowerRuntimeCurrentView => withInspectionGroup({
      thread_id: child.thread_id,
      view_version: viewVersion,
      activity: 'active',
      turn_id: 'child-turn',
      run_id: 'child-run',
      run_progress: { phase: 'streaming' },
      items: [
        {
          id: 'child-live', turn_id: 'child-turn', run_id: 'child-run', ordinal: 1,
          kind: 'assistant', text: 'Live child content.',
        },
        {
          id: 'child-tool-live', turn_id: 'child-turn', run_id: 'child-run', ordinal: 2,
          kind: 'tool', activity: {
            item_id: 'child-tool-live', tool_id: 'child-tool-live', tool_name: 'terminal_exec', kind: 'tool',
            status: 'running', severity: 'normal', needs_attention: false, requires_approval: false,
            presentation: {
              label: 'Run command',
              description: 'Inspect live output',
              renderer: 'terminal',
              payload: { command: 'inspect --stream', output },
            },
          },
        },
        ...(viewVersion >= 12 ? [{
          id: 'child-tool-peer', turn_id: 'child-turn', run_id: 'child-run', ordinal: 3,
          kind: 'tool' as const, activity: {
            item_id: 'child-tool-peer', tool_id: 'child-tool-peer', tool_name: 'terminal_exec', kind: 'tool',
            status: 'running', severity: 'normal', needs_attention: false, requires_approval: false,
            presentation: {
              label: 'Run command',
              description: 'Inspect peer output',
              renderer: 'terminal',
              payload: { command: 'inspect --peer', output: 'peer stream' },
            },
          },
        }] : []),
      ],
    }, 'child-tool-live');
    const loadSubagentDetail = vi.fn()
      .mockImplementationOnce(async () => firstDetail.promise)
      .mockResolvedValue(subagentDetail({
        summary: { ...child, status: 'completed' },
        current: {
          thread_id: child.thread_id, view_version: 420, activity: 'idle', turn_id: 'child-turn',
          last_outcome: 'completed',
          items: [{
            id: 'child-final', turn_id: 'child-turn', run_id: 'child-run', ordinal: 1,
            kind: 'assistant', text: 'Reconnected final child result.',
          }],
        },
      }));
    const runtime = renderSurfaceWithAdapter({
      ...surfaceAdapter,
      listThreads: vi.fn(async () => [parent, peer]),
      loadThread: vi.fn(async (threadID: string) => liveBootstrap(
        threadID === parent.thread_id ? parent : peer,
        threadID === parent.thread_id ? parentDetailVersion : 1,
      )),
      connectLiveStream: stream.connect,
      loadSubagentDetail,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${parent.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${parent.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === parent.thread_id && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false');
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: parent.thread_id,
      child_change: { thread_id: child.thread_id, summary: child, count: 1 },
    });

    await openThreadStatus(runtime);
    await waitFor(() => runtime.querySelector('[data-flower-subagent-count]')?.getAttribute('data-flower-subagent-count') === '1');
    expect(runtime.querySelector(`[data-thread-id="${child.thread_id}"]`)).toBeNull();
    await waitFor(() => Boolean(document.querySelector(`[data-flower-subagent-row="0"]`)));
    const subagentRow = document.querySelector(`[data-flower-subagent-row="0"]`) as HTMLButtonElement;
    const rowAvatar = subagentRow.querySelector<HTMLElement>('[data-flower-subagent-avatar]');
    const rowTitle = subagentRow.querySelector('.flower-subagent-dropdown-name') as HTMLElement;
    expect(rowAvatar).not.toBeNull();
    expect(rowAvatar?.querySelector('svg')).not.toBeNull();
    expect(subagentRow.querySelector('canvas')).toBeNull();
    expect(getComputedStyle(rowTitle).animationName).toBe('none');
    expect(getComputedStyle(rowTitle).backgroundImage).toBe('none');
    expect(getComputedStyle(rowTitle).webkitTextFillColor).not.toBe('rgba(0, 0, 0, 0)');
    subagentRow.click();
    await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-detail="open"]')));

    const detail = document.querySelector('[data-flower-subagent-detail="open"]') as HTMLElement;
    const panel = detail.closest<HTMLElement>('.flower-subagent-detail-window')!;
    const detailAvatar = panel.querySelector<HTMLElement>('[data-flower-subagent-avatar]')!;
    const statusText = panel.querySelector<HTMLElement>('.flower-subagent-detail-overview .flower-subagent-status-text')!;
    const detailWindow = detail.closest<HTMLElement>('[data-floe-geometry-surface="floating-window"]');
    expect(detailWindow).not.toBeNull();
    await waitFor(() => detailWindow?.dataset.floatingPresence === 'open');
    await waitFor(() => getComputedStyle(detailWindow!).opacity === '1');
    expect(detailAvatar.querySelector('svg')).not.toBeNull();
    expect(detailAvatar.dataset.flowerSubagentAvatar).toBe(rowAvatar?.dataset.flowerSubagentAvatar);
    expect(detailAvatar.querySelector('svg')?.innerHTML).toBe(rowAvatar?.querySelector('svg')?.innerHTML);
    expect(detail.querySelector('canvas[data-thinking-orb-state]')).toBeNull();
    expect(statusText.textContent).toBe('Running');
    expect(getComputedStyle(statusText).animationName).toBe('none');
    expect(getComputedStyle(statusText).backgroundImage).toBe('none');
    expect(getComputedStyle(statusText).webkitTextFillColor).not.toBe('rgba(0, 0, 0, 0)');

    const presenceStates: string[] = [];
    const presenceObserver = new MutationObserver(() => {
      presenceStates.push(detailWindow?.dataset.floatingPresence ?? '');
    });
    presenceObserver.observe(detailWindow!, { attributes: true, attributeFilter: ['data-floating-presence'] });

    expect(loadSubagentDetail).toHaveBeenCalledTimes(1);
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: parent.thread_id,
      child_change: { thread_id: child.thread_id, summary: null, count: 0 },
    });
    await waitFor(() => runtime.querySelector('[data-flower-subagent-count]') === null);
    expect(document.querySelector('[data-flower-subagent-detail="open"]')).not.toBeNull();

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: parent.thread_id,
      subagent_current: {
        thread_id: child.thread_id, view_version: 8, activity: 'active', turn_id: 'child-turn', run_id: 'child-run',
        run_progress: { phase: 'streaming' },
        items: [{
          id: 'child-live', turn_id: 'child-turn', run_id: 'child-run', ordinal: 1,
          kind: 'assistant', text: 'Live child content.', live: true,
        }],
      },
    });
    await waitFor(() => document.body.textContent?.includes('Live child content.') === true);
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: parent.thread_id,
      subagent_current: runningChildCurrent(9, 'stream chunk 1'),
    });
    await waitFor(() => Boolean(detail.querySelector('[data-flower-activity-item-id="child-tool-live"]')));
    const runningToolRow = detail.querySelector('[data-flower-activity-item-id="child-tool-live"]') as HTMLElement;
    await openInspectionGroup(detail, 'child-tool-live');
    const runningToolButton = runningToolRow.querySelector('.flower-activity-inline-button') as HTMLElement;
    const runningToolTitle = runningToolRow.querySelector('.flower-activity-inline-title') as HTMLElement;
    expect(getComputedStyle(runningToolButton).boxShadow).toBe('none');
    expect(getComputedStyle(runningToolTitle, '::after').animationName).toBe('none');

    const parentViewport = runtime.querySelector('.flower-chat-transcript') as HTMLDivElement;
    const childViewport = detail.querySelector('.flower-subagent-detail-transcript') as HTMLDivElement;
    let parentScrollTop = 800;
    let childScrollTop = 800;
    Object.defineProperties(parentViewport, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1_200 },
      scrollTop: {
        configurable: true,
        get: () => parentScrollTop,
        set: (value: number) => { parentScrollTop = value; },
      },
    });
    Object.defineProperties(childViewport, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1_200 },
      scrollTop: {
        configurable: true,
        get: () => childScrollTop,
        set: (value: number) => { childScrollTop = value; },
      },
    });
    // Only simulate the scroll range. A fabricated viewport origin mixes
    // real pointer hits in the floating window with unrelated screen offsets.
    const childOffset = () => runningToolButton.getBoundingClientRect().top - childViewport.getBoundingClientRect().top;
    parentViewport.dispatchEvent(new Event('scroll'));
    childViewport.dispatchEvent(new Event('scroll'));

    runningToolButton.click();
    childViewport.dispatchEvent(new Event('scroll'));
    await waitFor(() => runningToolButton.getAttribute('aria-expanded') === 'true');
    await waitFor(() => Boolean(detail.querySelector('.flower-activity-terminal-output')));
    const terminalViewport = detail.querySelector('.flower-activity-terminal-output');
    if (mode === 'reading') {
      // Opening details alone keeps following. Only actual travel should
      // keep the child at this position through all 300 incoming updates.
      childViewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -60, bubbles: true }));
      childScrollTop = 740;
      childViewport.dispatchEvent(new Event('scroll'));
    }

    const readingOffset = childOffset();
    Object.defineProperty(childViewport, 'scrollHeight', { configurable: true, value: 1_600 });
    for (let viewVersion = 10; viewVersion <= 309; viewVersion += 1) {
      stream.push({
        schema_version: 3,
        kind: 'thread.batch',
        thread_id: parent.thread_id,
        subagent_current: runningChildCurrent(viewVersion, `stream chunk ${viewVersion - 8}`),
      });
      await Promise.resolve();
      expect(detail.querySelector('[data-flower-activity-item-id="child-tool-live"]')).toBe(runningToolRow);
      expect(detail.querySelector('.flower-activity-terminal-output')).toBe(terminalViewport);
      expect(runningToolButton.getAttribute('aria-expanded')).toBe('true');
    }
    await stream.drained();
    await waitFor(() => terminalViewport?.textContent?.includes('stream chunk 301') === true);
    await waitFor(() => runningToolRow.dataset.state === 'open');
    expect(detail.querySelector('[data-flower-activity-item-id="child-tool-live"]')).toBe(runningToolRow);
    expect([...detail.querySelectorAll<HTMLElement>('[data-flower-activity-item-id]')].map(row => row.dataset.flowerActivityItemId))
      .toEqual(['inspection-child-tool-live', 'child-tool-live', 'child-tool-peer']);
    if (mode === 'reading') {
      expect(Math.abs(childViewport.scrollTop - 740)).toBeLessThanOrEqual(1);
      expect(Math.abs(childOffset() - readingOffset)).toBeLessThanOrEqual(1);
    } else await waitFor(() => childViewport.scrollTop === 1_200);
    expect(parentViewport.scrollTop).toBe(800);
    expect(terminalViewport?.textContent).toContain('stream chunk 301');

    // A mocked scrollHeight alone does not notify the viewport's ResizeObserver.
    Object.defineProperty(parentViewport, 'scrollHeight', { configurable: true, value: 1_600 });
    parentViewport.querySelector<HTMLElement>('.flower-transcript-stack')!.style.minHeight = '1600px';
    parentDetailVersion = 2;
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: parent.thread_id,
      current: {
        thread_id: parent.thread_id,
        view_version: 2,
        activity: 'active',
        turn_id: 'parent-turn',
        run_id: 'parent-run',
        run_progress: { phase: 'streaming' },
        items: [{
          id: 'parent-live', turn_id: 'parent-turn', run_id: 'parent-run', ordinal: 1,
          kind: 'assistant', text: 'Parent live growth.', live: true,
        }],
      },
    });
    await stream.drained();
    // Wait for the paced follow animation after processing the child burst.
    await waitFor(() => parentViewport.scrollTop === 1_200, 3000);

    if (mode === 'reading') {
      expect(Math.abs(childViewport.scrollTop - 740)).toBeLessThanOrEqual(1);
      await waitFor(() => Boolean(detail.querySelector('[data-flower-scroll-to-latest]')));
      const childScrollToLatest = detail.querySelector('[data-flower-scroll-to-latest]') as HTMLButtonElement;
      childScrollToLatest.click();
    } else expect(detail.querySelector('[data-flower-scroll-to-latest]')).toBeNull();
    await waitFor(() => childViewport.scrollTop === 1_200);
    expect(parentViewport.scrollTop).toBe(1_200);

    childViewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -24, bubbles: true }));
    childScrollTop = 900;
    childViewport.dispatchEvent(new Event('scroll'));
    Object.defineProperty(childViewport, 'scrollHeight', { configurable: true, value: 1_800 });
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: parent.thread_id,
      subagent_current: runningChildCurrent(310, 'stream chunk 302'),
    });
    await wait(55);
    expect(childViewport.scrollTop).toBe(900);
    expect(parentViewport.scrollTop).toBe(1_200);
    await waitFor(() => Boolean(detail.querySelector('[data-flower-scroll-to-latest]')));
    (detail.querySelector('[data-flower-scroll-to-latest]') as HTMLButtonElement).click();
    await waitFor(() => childViewport.scrollTop === 1_400);
    expect(parentViewport.scrollTop).toBe(1_200);

    await wait(25);
    presenceObserver.disconnect();
    expect(document.querySelector('[data-floe-geometry-surface="floating-window"]')).toBe(detailWindow);
    expect(detailWindow?.dataset.floatingPresence).toBe('open');
    expect(getComputedStyle(detailWindow!).opacity).toBe('1');
    expect(presenceStates).not.toContain('entering');

    firstDetail.resolve(subagentDetail({
      summary: child,
      current: {
        thread_id: child.thread_id, view_version: 7, activity: 'active', turn_id: 'child-turn', run_id: 'child-run',
        run_progress: { phase: 'streaming' },
        items: [{
          id: 'child-stale', turn_id: 'child-turn', run_id: 'child-run', ordinal: 1,
          kind: 'assistant', text: 'Stale HTTP content.', live: true,
        }],
      },
    }));
    await wait(25);
    expect(document.body.textContent).toContain('Live child content.');
    expect(document.body.textContent).not.toContain('Stale HTTP content.');
    expect(document.querySelector('[data-flower-subagent-dock]')).toBeNull();

    vi.useFakeTimers();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(loadSubagentDetail).toHaveBeenCalledTimes(1);
    vi.useRealTimers();

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: 'other-parent',
      subagent_current: { thread_id: child.thread_id, view_version: 399, items: [] },
    });
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: parent.thread_id,
      subagent_current: { thread_id: 'other-child', view_version: 399, items: [] },
    });
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: parent.thread_id,
      subagent_current: {
        thread_id: child.thread_id,
        view_version: 400,
        items: [{ id: 'incomplete-child-item', ordinal: 1, kind: 'assistant', text: 'Invalid child content.' }],
      } as unknown as FlowerRuntimeCurrentView,
    });
    await wait(25);
    expect(document.body.textContent).toContain('Live child content.');
    expect(document.body.textContent).not.toContain('Invalid child content.');

    await waitFor(() => runtime.querySelector('[data-flower-sync-state="reconnecting"]') !== null);
    stream.push({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [parent, peer] });
    await waitFor(() => loadSubagentDetail.mock.calls.length === 2);
    await waitFor(() => document.body.textContent?.includes('Reconnected final child result.') === true);

    expect(document.querySelector('[data-floe-geometry-surface="floating-window"]')).not.toBeNull();
    expect(runtime.querySelector(`[data-thread-id="${parent.thread_id}"]`)?.getAttribute('data-flower-thread-active')).toBe('true');
    expect(runtime.querySelector(`[data-thread-id="${child.thread_id}"]`)).toBeNull();

    (runtime.querySelector(`[data-thread-id="${peer.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector(`[data-thread-id="${peer.thread_id}"]`)?.getAttribute('data-flower-thread-active') === 'true');
    await waitFor(() => document.querySelector('[data-flower-subagent-detail="open"]') === null);
  });

  it('keeps the Subagent window mounted after initial failure and retries in place', async () => {
    const parent = thread({
      thread_id: 'thread-parent-subagent-retry',
      title: 'Parent retry task',
      subagents: [],
    });
    const child = subagentSummary({
      parent_thread_id: parent.thread_id,
      thread_id: 'thread-child-subagent-retry',
      task_name: 'Retry child detail',
      status: 'running',
    });
    const stream = controlledWorkspaceStream([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
      summaries: [parent],
    }]);
    const firstDetail = deferred<FlowerSubagentDetail>();
    const loadSubagentDetail = vi.fn()
      .mockImplementationOnce(async () => firstDetail.promise)
      .mockResolvedValue(subagentDetail({
        summary: child,
        current: {
          thread_id: child.thread_id,
          view_version: 2,
          activity: 'active',
          turn_id: 'child-turn-retry',
          run_id: 'child-run-retry',
          run_progress: { phase: 'streaming' },
          items: [{
            id: 'child-retry-result',
            turn_id: 'child-turn-retry',
            run_id: 'child-run-retry',
            ordinal: 1,
            kind: 'assistant',
            text: 'Child detail recovered.',
            live: true,
          }],
        },
      }));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [parent]),
      loadThread: vi.fn(async () => liveBootstrap(parent, 1)),
      connectLiveStream: stream.connect,
      loadSubagentDetail,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${parent.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${parent.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === parent.thread_id && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false');
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: parent.thread_id,
      child_change: { thread_id: child.thread_id, summary: child, count: 1 },
    });
    await openThreadStatus(runtime);
    await waitFor(() => runtime.querySelector('[data-flower-subagent-count]')?.getAttribute('data-flower-subagent-count') === '1');
    await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-row="0"]')));
    (document.querySelector('[data-flower-subagent-row="0"]') as HTMLButtonElement).click();
    await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-detail="open"]')));

    const windowBeforeFailure = document.querySelector('[data-floe-geometry-surface="floating-window"]');
    expect(windowBeforeFailure).not.toBeNull();
    firstDetail.reject(new Error('Temporary child detail failure.'));
    await waitFor(() => Boolean(document.querySelector('.flower-subagent-detail-retry')));
    expect(document.querySelector('[data-floe-geometry-surface="floating-window"]')).toBe(windowBeforeFailure);
    const failure = document.querySelector('.flower-subagent-detail-state-error .flower-inline-failure')!;
    failure.querySelector<HTMLButtonElement>('.flower-failure-label')!.click();
    expect(failure.querySelector<HTMLElement>('.flower-error-message')?.checkVisibility()).toBe(true);
    expect(loadSubagentDetail).toHaveBeenCalledTimes(1);

    (document.querySelector('.flower-subagent-detail-retry') as HTMLButtonElement).click();
    await waitFor(() => document.body.textContent?.includes('Child detail recovered.') === true);
    expect(loadSubagentDetail).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[data-floe-geometry-surface="floating-window"]')).toBe(windowBeforeFailure);
    expect(document.querySelector('[data-flower-subagent-dock]')).toBeNull();
  });

  it('omits long reasoning and wraps equally long public output without horizontal scrolling', async () => {
    const threadID = 'thread-thinking-wrap';
    const turnID = 'turn-thinking-wrap';
    const runID = 'run-thinking-wrap';
    const longURL = `https://example.invalid/${'path-segment-'.repeat(320)}`;
    const longToken = 'unbroken'.repeat(512);
    const thinkingText = `Inspecting the workspace.\n${longURL}\n${longToken}`;
    const runningThread = thread({
      thread_id: threadID,
      title: 'Thinking wrap',
      status: 'running',
      active_run_id: runID,
      messages: [{
        id: 'user:thinking-wrap', turn_id: turnID, role: 'user', content: 'Inspect the workspace',
        status: 'complete', created_at_ms: 1,
      }],
    });
    const stream = controlledWorkspaceStream([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
      summaries: [runningThread],
    }]);
    const runtime = renderSurfaceWithAdapterProps({
      ...adapter(true),
      listThreads: vi.fn(async () => [runningThread]),
      loadThread: vi.fn(async () => liveBootstrap(runningThread, 1)),
      connectLiveStream: stream.connect,
    }, { focusThreadRequest: { request_id: 'thinking-wrap', thread_id: threadID } });
    runtime.style.width = '640px';
    runtime.style.height = '720px';

    await waitFor(() => runtime.querySelector('[data-flower-message-id="user:thinking-wrap"]') !== null);
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID,
        view_version: 2,
        activity: 'active',
        run_id: runID,
        turn_id: turnID,
        run_progress: { phase: 'streaming' },
        items: [
          { id: 'user:thinking-wrap', turn_id: turnID, run_id: 'run-fixture', ordinal: 1, kind: 'user', text: 'Inspect the workspace' },
          { id: 'thinking:thinking-wrap', turn_id: turnID, run_id: 'run-fixture', ordinal: 2, kind: 'thinking', text: thinkingText, live: true },
          { id: 'answer:thinking-wrap', turn_id: turnID, run_id: 'run-fixture', ordinal: 3, kind: 'assistant', text: `Public result\n${longURL}\n${longToken}`, live: true },
        ],
      },
    });

    await waitFor(() => runtime.querySelector('[data-flower-message-id="answer:thinking-wrap"]')?.textContent?.includes(longToken) === true);
    const transcript = runtime.querySelector<HTMLElement>('.flower-chat-transcript');
    const blockStack = runtime.querySelector<HTMLElement>('.flower-message-block-stack-assistant');
    expect(transcript).not.toBeNull();
    expect(blockStack).not.toBeNull();
    expect(transcript!.querySelector('.flower-thinking-disclosure, [data-flower-message-id="thinking:thinking-wrap"]')).toBeNull();
    expect(transcript!.textContent).not.toContain('Inspecting the workspace.');
    expect(blockStack!.textContent).toContain(longURL);
    expect(getComputedStyle(blockStack!).wordBreak).toBe('break-word');
    expect(getComputedStyle(blockStack!).overflowWrap).toBe('anywhere');
    expect(transcript!.scrollWidth).toBeLessThanOrEqual(transcript!.clientWidth + 1);
  });

  it('keeps cumulative reasoning private while showing live progress and the public result', async () => {
    const threadID = 'thread-progressive-thinking';
    const turnID = 'turn-progressive-thinking';
    const runID = 'run-progressive-thinking';
    const runningThread = thread({
      thread_id: threadID,
      title: 'Progressive thinking',
      status: 'running',
      active_run_id: runID,
      messages: [{
        id: 'user:progressive-thinking', turn_id: turnID, role: 'user', content: 'Explain the workspace',
        status: 'complete', created_at_ms: 1,
      }],
    });
    const stream = controlledWorkspaceStream([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
      summaries: [runningThread],
    }]);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [runningThread]),
      loadThread: vi.fn(async () => liveBootstrap(runningThread, 1)),
      connectLiveStream: stream.connect,
    });

    await waitFor(() => runtime.querySelector(`[data-thread-id="${threadID}"] button`) !== null);
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('[data-flower-message-id="user:progressive-thinking"]') !== null);
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID,
        view_version: 2,
        activity: 'active',
        run_id: runID,
        turn_id: turnID,
        run_progress: { phase: 'streaming' },
        items: [
          { id: 'user:progressive-thinking', turn_id: turnID, run_id: runID, ordinal: 1, kind: 'user', text: 'Explain the workspace' },
          { id: 'thinking:progressive-thinking', turn_id: turnID, run_id: runID, ordinal: 2, kind: 'thinking', text: 'Inspecting files', live: true },
        ],
      },
    });
    await stream.drained();
    const progress = () => runtime.querySelector(`[data-flower-progress-run-id="${runID}"]`);
    await waitFor(() => !!progress());
    const indicator = progress()!;
    const checkPrivate = () => {
      expect(runtime.querySelector('.flower-thinking-disclosure, [data-flower-message-id="thinking:progressive-thinking"]')).toBeNull();
      expect(runtime.textContent).not.toContain('Inspecting files');
    };
    checkPrivate();
    expect(runtime.textContent).not.toContain('Final workspace explanation');

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID,
        view_version: 3,
        activity: 'active',
        run_id: runID,
        turn_id: turnID,
        run_progress: { phase: 'streaming' },
        items: [
          { id: 'user:progressive-thinking', turn_id: turnID, run_id: runID, ordinal: 1, kind: 'user', text: 'Explain the workspace' },
          { id: 'thinking:progressive-thinking', turn_id: turnID, run_id: runID, ordinal: 2, kind: 'thinking', text: 'Inspecting files and configuration', live: true },
        ],
      },
    });
    await stream.drained();
    expect(progress()).toBe(indicator);
    checkPrivate();
    expect(runtime.textContent).not.toContain('Final workspace explanation');

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID,
        view_version: 4,
        activity: 'idle',
        turn_id: turnID,
        last_outcome: 'completed',
        items: [
          { id: 'user:progressive-thinking', turn_id: turnID, run_id: runID, ordinal: 1, kind: 'user', text: 'Explain the workspace' },
          { id: 'thinking:progressive-thinking', turn_id: turnID, run_id: runID, ordinal: 2, kind: 'thinking', text: 'Inspecting files and configuration' },
          { id: 'assistant:progressive-thinking', turn_id: turnID, run_id: runID, ordinal: 3, kind: 'assistant', text: 'Final workspace explanation' },
        ],
      },
    });
    await waitFor(() => runtime.textContent?.includes('Final workspace explanation') === true);
    checkPrivate();
    expect(progress()).toBeNull();
    expect(runtime.querySelectorAll('[data-flower-message-id]')).toHaveLength(2);
  });

  it('keeps stop then continue on one stream and presents each truthful live stage', async () => {
    const threadID = 'thread-stop-continue-progress';
    const oldTurnID = 'turn-stopped';
    const newTurnID = 'turn-continued';
    const oldRunID = 'run-stopped';
    const newRunID = 'run-continued';
    const runningThread = thread({
      thread_id: threadID,
      title: 'Stop then continue',
      status: 'running',
      active_run_id: oldRunID,
      run_progress: { phase: 'preparing', run_id: oldRunID, turn_id: oldTurnID },
      messages: [{
        id: 'user:stopped', turn_id: oldTurnID, role: 'user', content: 'Start the task',
        status: 'complete', created_at_ms: 1,
      }],
    });
    const stream = controlledWorkspaceStream([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
      summaries: [runningThread],
    }]);
    const connectLiveStream = vi.fn(stream.connect);
    const stopThread = vi.fn(async () => undefined);
    const loadThread = vi.fn(async () => liveBootstrap(runningThread, 1));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [runningThread]),
      loadThread,
      stopThread,
      connectLiveStream,
    });
    runtime.style.height = '100dvh';

    await waitFor(() => runtime.querySelector(`[data-thread-id="${threadID}"] button`) !== null);
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('[data-flower-primary-action="stop"]') !== null);
    (runtime.querySelector('[data-flower-primary-action="stop"]') as HTMLButtonElement).click();
    await waitFor(() => stopThread.mock.calls.length === 1);

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID, view_version: 2, activity: 'idle', turn_id: oldTurnID, last_outcome: 'cancelled',
        items: [{ id: 'user:stopped', turn_id: oldTurnID, run_id: 'run-fixture', ordinal: 1, kind: 'user', text: 'Start the task' }],
      },
    });
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID, view_version: 3, activity: 'active', run_id: newRunID, turn_id: newTurnID,
        run_progress: { phase: 'waiting_response' },
        items: [
          { id: 'user:stopped', turn_id: oldTurnID, run_id: 'run-fixture', ordinal: 1, kind: 'user', text: 'Start the task' },
          { id: 'user:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 2, kind: 'user', text: '请继续' },
          { id: 'assistant:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 3, kind: 'assistant', text: '', live: true },
        ],
      },
    });
    await waitFor(() => runtime.querySelector('[data-flower-progress-run-id="run-continued"]') !== null);
    const progressIndicator = runtime.querySelector('.flower-model-status-indicator');
    const progressFlower = progressIndicator?.querySelector('.flower-model-status-redi');
    const progressEyes = progressIndicator?.querySelector('.redi-glance');
    expect(progressIndicator?.querySelector('[data-redi-scene="wait"]')).toBeTruthy();
    expect(runtime.querySelector('.flower-live-progress-placeholder')).toBeNull();
    expect(progressIndicator?.closest('.flower-model-status-lane')).not.toBeNull();
    expect(runtime.textContent).toContain('Waiting for model response');

    // A late terminal view from the stopped turn cannot replace the newer turn.
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID, view_version: 2, activity: 'idle', turn_id: oldTurnID, last_outcome: 'cancelled',
        items: [{ id: 'user:stopped', turn_id: oldTurnID, run_id: 'run-fixture', ordinal: 1, kind: 'user', text: 'Start the task' }],
      },
    });
    await waitFor(() => runtime.textContent?.includes('请继续') === true);
    expect(runtime.querySelector('[data-flower-progress-run-id="run-continued"]')).toBe(progressIndicator);

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID, view_version: 4, activity: 'active', run_id: newRunID, turn_id: newTurnID,
        run_progress: { phase: 'streaming' },
        items: [
          { id: 'user:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 1, kind: 'user', text: '请继续' },
          { id: 'thinking:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 2, kind: 'thinking', text: 'Inspecting the next step', live: true },
        ],
      },
    });
    await stream.drained();
    await waitFor(() => progressIndicator?.textContent?.includes('Generating') === true);
    expect(progressIndicator?.querySelector('[data-redi-scene="write"]')).toBeNull();
    expect(runtime.querySelector('.flower-thinking-disclosure')).toBeNull();
    expect(runtime.textContent).not.toContain('Inspecting the next step');
    expect(runtime.querySelector('.flower-model-status-indicator')).toBe(progressIndicator);
    expect(progressIndicator?.querySelector('.flower-model-status-redi')).toBe(progressFlower);
    expect(progressIndicator?.querySelector('.redi-glance')).toBe(progressEyes);
    expect(runtime.textContent).toContain('Generating');

    const toolActivity = {
      item_id: 'tool:continued', tool_id: 'tool:continued', tool_name: 'file_write', kind: 'tool',
      status: 'running', severity: 'normal', needs_attention: false, requires_approval: false,
      presentation: {
        label: 'weather_gd.py', renderer: 'file',
        chips: [
          { kind: 'operation', label: 'operation', value: 'write' },
          { kind: 'display_name', label: 'display name', value: 'weather_gd.py' },
          { kind: 'change_type', label: 'create' },
        ],
        payload: { operation: 'write', display_name: 'weather_gd.py', change_type: 'create' },
      },
    };
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID, view_version: 5, activity: 'active', run_id: newRunID, turn_id: newTurnID,
        run_progress: { phase: 'tool_execution' },
        items: [
          { id: 'user:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 1, kind: 'user', text: '请继续' },
          { id: 'thinking:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 2, kind: 'thinking', text: 'Inspecting the next step' },
          { id: 'tool:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 3, kind: 'tool', activity: toolActivity },
        ],
      },
    });
    await waitFor(() => runtime.querySelector('[data-flower-activity-item-id="tool:continued"]') !== null);
    const toolRow = runtime.querySelector('[data-flower-activity-item-id="tool:continued"]') as HTMLElement;
    expect(toolRow.textContent).toContain('Edit');
    expect(toolRow.textContent).toContain('weather_gd.py');
    expect(toolRow.textContent).not.toContain('operation write');
    expect(toolRow.textContent).not.toContain('display name');
    expect(toolRow.querySelector('.flower-activity-inline-button-static')).not.toBeNull();
    expect(toolRow.querySelector('button.flower-activity-inline-button')).toBeNull();
    expect(runtime.textContent).toContain('Using a tool');
    expect(runtime.querySelector('.flower-model-status-indicator')).toBe(progressIndicator);

    const completedToolActivity = {
      ...toolActivity,
      status: 'success',
      presentation: {
        ...toolActivity.presentation,
        chips: [],
        payload: {
          operation: 'write',
          display_name: 'weather_gd.py',
          change_type: 'create',
          additions: 49,
          deletions: 0,
          unified_diff: '--- /dev/null\n+++ b/weather_gd.py\n@@ -0,0 +1,49 @@\n+def main():\n+    return "sunny"',
        },
      },
    };
    const assistantCurrent = (version: number, text: string): FlowerLiveStreamEnvelope & { current: FlowerRuntimeCurrentView } => ({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        thread_id: threadID, view_version: version, activity: 'active', run_id: newRunID, turn_id: newTurnID,
        run_progress: { phase: 'streaming' },
        items: [
          { id: 'user:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 1, kind: 'user', text: '请继续' },
          { id: 'thinking:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 2, kind: 'thinking', text: 'Inspecting the next step' },
          { id: 'tool:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 3, kind: 'tool', activity: completedToolActivity },
          { id: 'assistant:continued', turn_id: newTurnID, run_id: 'run-fixture', ordinal: 4, kind: 'assistant', text, live: true },
        ],
      },
    });
    stream.push(assistantCurrent(6, 'Weather data'));
    await waitFor(() => runtime.textContent?.includes('Weather data') === true);
    await waitFor(() => toolRow.querySelector('.flower-activity-inline-change-stats')?.textContent?.includes('+49') === true);
    expect(toolRow.querySelector('button.flower-activity-inline-button')?.getAttribute('aria-expanded')).toBe('false');
    expect(toolRow.querySelector('.flower-activity-inline-change-stats')?.textContent).toContain('−0');
    expect(toolRow.textContent).not.toContain('display name');
    (toolRow.querySelector('button.flower-activity-inline-button') as HTMLButtonElement).click();
    await waitFor(() => toolRow.querySelector('.flower-activity-file-diff-unified') !== null);
    expect(toolRow.querySelector('.flower-activity-file-toolbar')).toBeNull();
    expect(toolRow.querySelector('.flower-activity-file-diff-unified')?.textContent).toContain('def main():');
    expect(toolRow.textContent).not.toContain('No textual diff');
    expect(toolRow.textContent).not.toContain('create');
    await page.screenshot({ element: runtime, path: '__screenshots__/flower-single-file-edit.png' });
    expect(runtime.textContent).toContain('Generating');
    stream.push(assistantCurrent(7, 'Weather data is ready'));
    await waitFor(() => runtime.textContent?.includes('Weather data is ready') === true);
    expect(runtime.querySelector('.flower-model-status-indicator')).toBe(progressIndicator);

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        ...assistantCurrent(8, 'Weather data is ready').current,
        view_version: 8,
        run_progress: { phase: 'retrying' },
      },
    });
    await waitFor(() => runtime.textContent?.includes('Retrying') === true);
    expect(runtime.querySelector('.flower-model-status-indicator')).toBe(progressIndicator);

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        ...assistantCurrent(9, 'Weather data is ready').current,
        view_version: 9,
        run_progress: { phase: 'finalizing' },
      },
    });
    await waitFor(() => runtime.textContent?.includes('Finalizing') === true);
    expect(runtime.querySelector('.flower-model-status-indicator')).toBe(progressIndicator);
    expect(progressIndicator?.querySelector('.flower-model-status-redi')).toBe(progressFlower);
    expect(progressIndicator?.querySelector('.redi-glance')).toBe(progressEyes);

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: {
        ...assistantCurrent(10, 'Weather data is ready').current,
        view_version: 10,
        activity: 'idle',
        run_progress: null,
        last_outcome: 'completed',
      },
    });
    await waitFor(() => runtime.querySelector('.flower-model-status-indicator') === null);

    await waitFor(() => runtime.querySelector('.flower-chat-header [data-redi-scene="done"]') !== null);
    expect(stopThread).toHaveBeenCalledTimes(1);
    expect(connectLiveStream).toHaveBeenCalledTimes(1);
    expect(loadThread).toHaveBeenCalledTimes(2); // Initial detail and canonical Stop confirmation.
  });

  it('shows list loading state until an authoritative empty response arrives', async () => {
    const listResponse = deferred<ReturnType<typeof thread>[]>();
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(() => listResponse.promise),
    });

    await waitFor(() => runtime.querySelector('.flower-warmup') !== null);
    expect(runtime.querySelector('.flower-chat-shell')).toBeNull();
    expect(runtime.querySelector('.flower-thread-empty')).toBeNull();

    listResponse.resolve([]);
    await waitFor(() => runtime.querySelector('.flower-thread-empty') !== null);
    expect(runtime.querySelector('.flower-warmup')).toBeNull();
  });

  it('retains submitted input in delivery feedback until canonical admission wins the launch race', async () => {
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [] }]);
    const launchResponse = deferred<FlowerTurnLaunchReceipt>();
    const launchTurn = vi.fn((_input: FlowerTurnLaunchInput) => launchResponse.promise);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      loadSettings: vi.fn(async () => ({
        ...settingsSnapshot(true),
        defaults: { permission_type: 'full_access' as const },
      })),
      listThreads: vi.fn(async () => []),
      launchTurn,
      connectLiveStream: stream.connect,
    });

    await waitFor(() => runtime.querySelector('.flower-permission-trigger')
      ?.getAttribute('data-permission-type') === 'full_access');
    (runtime.querySelector('.flower-permission-trigger') as HTMLButtonElement).click();
    await waitFor(() => document.querySelector(
      '[data-permission-type="approval_required"].flower-permission-menu-item',
    ) !== null);
    (document.querySelector(
      '[data-permission-type="approval_required"].flower-permission-menu-item',
    ) as HTMLButtonElement).click();
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'hi';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitFor(() => {
      const submit = runtime.querySelector('.flower-composer-submit') as HTMLButtonElement | null;
      return Boolean(submit && !submit.disabled);
    });
    (runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).click();

    await waitFor(() => launchTurn.mock.calls.length === 1);
    const requestID = launchTurn.mock.calls[0]![0].client_request_id;
    expect((runtime.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    expect(launchTurn.mock.calls[0]![0].prompt).toBe('hi');
    expect(runtime.querySelector('.flower-composer-submit')?.getAttribute('aria-label')).toBe('Sending');
    const receipt = launchReceipt('thread-new-race', 'turn-new-race', 'start', requestID);
    const current = {
      ...receipt.current,
      items: [{
        id: `user:${requestID}`,
        turn_id: 'turn-new-race',
        run_id: 'run-fixture',
        ordinal: 1,
        kind: 'user' as const,
        text: 'hi',
      }],
    };
    let maxVisibleUserRows = 0;
    const observeVisibleRows = () => {
      const visibleUserRows = runtime.querySelectorAll(
        '[data-flower-message-role="user"]',
      ).length;
      maxVisibleUserRows = Math.max(maxVisibleUserRows, visibleUserRows);
    };
    const observer = new MutationObserver(observeVisibleRows);
    observer.observe(runtime, { childList: true, subtree: true });
    observeVisibleRows();

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: receipt.thread_id,
      current,
    });
    await waitFor(() => runtime.querySelector(`[data-flower-message-id="user:${requestID}"]`) !== null);
    observeVisibleRows();
    expect(runtime.querySelector(`[data-flower-message-id="user:${requestID}"]`)).not.toBeNull();
    expect(runtime.querySelector('.flower-permission-trigger')?.getAttribute('data-permission-type'))
      .toBe('approval_required');
    expect(runtime.querySelector('.flower-empty-state')).toBeNull();
    launchResponse.resolve({ ...receipt, current });

    await waitFor(() => runtime.querySelector(`[data-flower-message-id="user:${requestID}"]`) !== null);
    await Promise.resolve();
    observeVisibleRows();
    observer.disconnect();
    expect(launchTurn).toHaveBeenCalledTimes(1);
    expect(runtime.querySelectorAll(`[data-flower-message-id="user:${requestID}"]`)).toHaveLength(1);
    expect(runtime.querySelector(`[data-flower-transport-outbox-id="${requestID}"]`)).toBeNull();
    expect(maxVisibleUserRows).toBe(1);
  });

  it('keeps a newer New Chat draft selected when an earlier admission arrives late', async () => {
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [] }]);
    const launchResponse = deferred<FlowerTurnLaunchReceipt>();
    const launchTurn = vi.fn((_input: FlowerTurnLaunchInput) => launchResponse.promise);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => []),
      launchTurn,
      connectLiveStream: stream.connect,
    });

    await waitFor(() => Boolean(runtime.querySelector('textarea')));
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'first request';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitFor(() => {
      const submit = runtime.querySelector('.flower-composer-submit') as HTMLButtonElement | null;
      return Boolean(submit && !submit.disabled);
    });
    (runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).click();

    await waitFor(() => launchTurn.mock.calls.length === 1);
    const requestID = launchTurn.mock.calls[0]![0].client_request_id;
    expect((runtime.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    expect(launchTurn.mock.calls[0]![0].prompt).toBe('first request');
    (runtime.querySelector('.flower-new-chat-button') as HTMLButtonElement).click();
    textarea.value = 'second draft';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));

    const receipt = launchReceipt('thread-late-admission', 'turn-late-admission', 'start', requestID);
    const current = {
      ...receipt.current,
      items: [{
        id: `user:${requestID}`,
        turn_id: 'turn-late-admission',
        run_id: 'run-fixture',
        ordinal: 1,
        kind: 'user' as const,
        text: 'first request',
      }],
    };
    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: receipt.thread_id,
      current,
    });
    await waitFor(() => runtime.querySelector(`[data-flower-transport-outbox-id="${requestID}"]`) === null);
    launchResponse.resolve({ ...receipt, current });
    await waitFor(() => (runtime.querySelector('textarea') as HTMLTextAreaElement | null)?.value === 'second draft');

    expect(runtime.querySelector('[data-flower-thread-active="true"]')).toBeNull();
    expect(runtime.querySelector(`[data-flower-message-id="user:${requestID}"]`)).toBeNull();
    expect(runtime.querySelector('.flower-empty-state')).not.toBeNull();
    expect((runtime.querySelector('textarea') as HTMLTextAreaElement).value).toBe('second draft');
  });

  it('renders the complete six-item terminal fixture on first detail load', async () => {
    const completed = completedTerminalThread();
    const surfaceAdapter = {
      ...adapter(true),
      listThreads: vi.fn(async () => [completed]),
      loadThread: vi.fn(async () => liveBootstrap(completed, 796)),
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`) as HTMLButtonElement).click();

    await expectTerminalTranscript(runtime);
    expect(runtime.querySelector('.flower-model-status-indicator')).toBeNull();
  });

  it('expands typed OKF rows and safe empty Skill details', async () => {
    const threadID = 'thread-structured-activity-rows';
    const activityThread = thread({
      thread_id: threadID,
      title: 'Structured activity rows',
      status: 'success',
      messages: [{
        id: 'structured-activity-message',
        turn_id: 'structured-activity-turn',
        role: 'assistant',
        content: '',
        status: 'complete',
        created_at_ms: 10,
        blocks: [activityTimeline({
          thread_id: threadID,
          run_id: 'structured-activity-turn',
          turn_id: 'structured-activity-turn',
          items: [
            activityItem({
              item_id: 'okf-search',
              tool_id: 'okf-search',
              tool_name: 'okf_search',
              renderer: 'structured',
              label: 'OKF search results',
              payload: {
                operation: 'okf_search',
                rows: [{
                  title: 'Redi runtime',
                  meta: 'Architecture · Summary',
                  content: 'The current-view boundary.',
                  format: 'text',
                }],
              },
            }),
            activityItem({
              item_id: 'skill-success',
              tool_id: 'skill-success',
              tool_name: 'skill_use',
              renderer: 'structured',
              label: 'redeven-environment',
              payload: { operation: 'skill_use', status: 'success' },
            }),
          ],
        })],
      }],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [activityThread]),
      loadThread: vi.fn(async () => liveBootstrap(activityThread, 10)),
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelectorAll('[data-flower-activity-item-id]').length === 2);

    const okfRow = runtime.querySelector('[data-flower-activity-item-id="okf-search"]') as HTMLElement;
    const skillRow = runtime.querySelector('[data-flower-activity-item-id="skill-success"]') as HTMLElement;
    const okfToggle = okfRow.querySelector('.flower-activity-inline-button') as HTMLElement;
    const skillToggle = skillRow.querySelector('.flower-activity-inline-button') as HTMLElement;
    expect(okfToggle.tagName).toBe('BUTTON');
    expect(okfToggle.getAttribute('aria-expanded')).toBe('false');
    expect(skillToggle.tagName).toBe('BUTTON');
    expect(skillToggle.getAttribute('aria-expanded')).toBe('false');
    expect(skillRow.querySelector('.flower-activity-inline-chevron')).not.toBeNull();
    skillToggle.click();
    await waitFor(() => skillRow.textContent?.includes('This record did not save result details.') === true);

    (okfToggle as HTMLButtonElement).click();
    await waitFor(() => okfRow.textContent?.includes('The current-view boundary.') === true);
    expect(okfRow.textContent).toContain('Redi runtime');
    expect(okfToggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('expands Todo activity into the full list and current progress', async () => {
    const threadID = 'thread-todo-activity-disclosure';
    const activityThread = thread({
      thread_id: threadID,
      title: 'Todo activity disclosure',
      status: 'success',
      messages: [{
        id: 'todo-activity-message',
        turn_id: 'todo-activity-turn',
        role: 'assistant',
        content: '',
        status: 'complete',
        created_at_ms: 10,
        blocks: [activityTimeline({
          thread_id: threadID,
          run_id: 'todo-activity-turn',
          turn_id: 'todo-activity-turn',
          items: [activityItem({
            item_id: 'todo-update',
            tool_id: 'todo-update',
            tool_name: 'write_todos',
            renderer: 'todos',
            label: 'Update todos',
            payload: {
              operation: 'write',
              items: [
                { text: 'Locate the payload loss', status: 'completed' },
                { text: 'Verify current work', status: 'in_progress' },
              ],
            },
          })],
        })],
      }],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [activityThread]),
      loadThread: vi.fn(async () => liveBootstrap(activityThread, 10)),
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-activity-item-id="todo-update"]')));

    const todoRow = runtime.querySelector('[data-flower-activity-item-id="todo-update"]') as HTMLElement;
    const toggle = todoRow.querySelector('button.flower-activity-inline-button') as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(todoRow.textContent).toContain('1/2 completed');
    expect(todoRow.querySelector('.flower-activity-inline-chevron')).toBeTruthy();

    toggle.click();
    await waitFor(() => todoRow.querySelectorAll('.flower-activity-todo-item').length === 2);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(todoRow.querySelector('[data-status="completed"]')?.textContent).toContain('Locate the payload loss');
    expect(todoRow.querySelector('[data-status="in_progress"]')?.textContent).toContain('Verify current work');
  });

  it('uses one semantic Web Fetch icon and animates only the running glyph', async () => {
    const threadID = 'thread-web-fetch-searching-orb';
    const turnID = 'turn-web-fetch-searching-orb';
    const webFetchThread = thread({
      thread_id: threadID,
      title: 'Web Fetch indicator',
      status: 'running',
      active_run_id: turnID,
      messages: [{
        id: 'web-fetch-activity-message',
        turn_id: turnID,
        role: 'assistant',
        content: '',
        status: 'complete',
        created_at_ms: 10,
        blocks: [activityTimeline({
          thread_id: threadID,
          run_id: turnID,
          turn_id: turnID,
          status: 'running',
          items: [
            activityItem({
              item_id: 'web-fetch-running',
              tool_id: 'web-fetch-running',
              tool_name: 'web_fetch',
              renderer: 'web_fetch',
              status: 'running',
              label: 'Web fetch · https://example.test/a/very/long/path/that/must/remain/truncated/while-the-title-sweep-is-running',
              payload: { url: 'https://example.test/a/very/long/path/that/must/remain/truncated/while-the-title-sweep-is-running' },
            }),
            activityItem({
              item_id: 'web-fetch-complete',
              tool_id: 'web-fetch-complete',
              tool_name: 'web_fetch',
              renderer: 'web_fetch',
              status: 'success',
              label: 'Web fetch · https://example.test/complete',
              payload: { url: 'https://example.test/complete' },
            }),
            activityItem({
              item_id: 'web-fetch-error',
              tool_id: 'web-fetch-error',
              tool_name: 'web_fetch',
              renderer: 'web_fetch',
              status: 'error',
              label: 'Web fetch · https://example.test/error',
              payload: { url: 'https://example.test/error' },
            }),
          ],
        })],
      }],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [webFetchThread]),
      loadThread: vi.fn(async () => liveBootstrap(webFetchThread, 10)),
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelectorAll('.flower-tool-icon').length === 3);

    const runningRow = runtime.querySelector('[data-flower-activity-item-id="web-fetch-running"]') as HTMLElement;
    const completeRow = runtime.querySelector('[data-flower-activity-item-id="web-fetch-complete"]') as HTMLElement;
    const errorRow = runtime.querySelector('[data-flower-activity-item-id="web-fetch-error"]') as HTMLElement;
    const runningIcon = runningRow.querySelector('.flower-tool-icon') as HTMLElement;
    const completeIcon = completeRow.querySelector('.flower-tool-icon') as HTMLElement;
    const errorIcon = errorRow.querySelector('.flower-tool-icon') as HTMLElement;
    const runningTitle = runningRow.querySelector('.flower-activity-inline-title') as HTMLElement;
    const runningTarget = runningTitle.querySelector('.flower-activity-inline-title-target') as HTMLElement;
    const completeTitle = completeRow.querySelector('.flower-activity-inline-title') as HTMLElement;
    const errorTitle = errorRow.querySelector('.flower-activity-inline-title') as HTMLElement;

    expect(runningRow.querySelectorAll('.flower-activity-inline-icon > *')).toHaveLength(1);
    expect(completeRow.querySelectorAll('.flower-activity-inline-icon > *')).toHaveLength(1);
    expect(errorRow.querySelectorAll('.flower-activity-inline-icon > *')).toHaveLength(1);
    expect(runningRow.querySelector('.flower-activity-inline-title svg')).toBeNull();
    expect(completeRow.querySelector('.flower-activity-inline-title svg')).toBeNull();
    expect(errorRow.querySelector('.flower-activity-web-fetch-searching-orb')).toBeNull();
    expect(errorRow.dataset.flowerActivityStatus).toBe('error');
    expect(runningIcon.querySelectorAll('svg')).toHaveLength(1);
    expect(completeIcon.querySelectorAll('svg')).toHaveLength(1);
    expect(errorIcon.querySelectorAll('svg')).toHaveLength(1);
    await expect.poll(() => runningIcon.getAnimations({ subtree: true }).length).toBeGreaterThan(0);
    expect(completeIcon.getAnimations({ subtree: true })).toHaveLength(0);
    expect(errorIcon.getAnimations({ subtree: true })).toHaveLength(0);
    expect(window.getComputedStyle(runningTitle, '::after').animationName).toBe('none');
    expect(window.getComputedStyle(runningTitle, '::after').content).toBe('none');
    expect(window.getComputedStyle(completeTitle, '::after').animationName).toBe('none');
    expect(window.getComputedStyle(errorTitle, '::after').animationName).toBe('none');
    expect(window.getComputedStyle(runningTarget).textOverflow).toBe('ellipsis');
    expect(runningTarget.title).toBe('https://example.test/a/very/long/path/that/must/remain/truncated/while-the-title-sweep-is-running');
  });

  it('keeps failed tool details collapsed until explicitly opened', async () => {
    const threadID = 'thread-failed-tool-collapsed';
    const failedThread = thread({
      thread_id: threadID,
      messages: [{
        id: 'failed-tool-message', turn_id: 'turn-failed-tool', role: 'assistant', content: '', status: 'complete', created_at_ms: 10,
        blocks: [activityTimeline({ thread_id: threadID, turn_id: 'turn-failed-tool', run_id: 'run-failed-tool', items: [activityItem({
          item_id: 'failed-command', tool_id: 'failed-command', tool_name: 'terminal_exec', renderer: 'terminal',
          label: 'Inspect environment status', status: 'error', needs_attention: true,
          payload: { operation: 'exec', command: 'redeven env status --json', output: 'command not found', exit_code: 127, error: { message: 'Terminal process exited with code 127' } },
        })] })],
      }],
    });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [failedThread]), loadThread: vi.fn(async () => liveBootstrap(failedThread, 1)) });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-activity-item-id="failed-command"]')));
    const row = runtime.querySelector<HTMLElement>('[data-flower-activity-item-id="failed-command"]')!;
    const toggle = row.querySelector<HTMLButtonElement>('button.flower-activity-inline-button')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(row.textContent).toContain('Inspect environment status');
    expect(row.textContent).not.toContain('Terminal process exited with code 127');
    expect(row.querySelector('[data-flower-activity-terminal-panel]')).toBeNull();
    toggle.click();
    await waitFor(() => toggle.getAttribute('aria-expanded') === 'true');
    expect(row.querySelector('.flower-activity-terminal-command')?.textContent).toContain('redeven env status --json');
    expect(row.querySelector('.flower-activity-terminal-output')?.textContent).toContain('command not found');
  });

  it('shows the running command before output and preserves manual disclosure when it fails', async () => {
    const threadID = 'thread-live-command-presentation';
    const activeThread = thread({ thread_id: threadID, status: 'running', active_run_id: 'run-live-command' });
    const current = (version: number, status: 'running' | 'error', output = ''): FlowerRuntimeCurrentView => withInspectionGroup({
      ...runtimeCurrentView(activeThread, version),
      turn_id: 'turn-live-command',
      items: [{
        id: 'tool-live-command', ordinal: 1, turn_id: 'turn-live-command', run_id: 'run-live-command', kind: 'tool', live: status === 'running',
        activity: {
          item_id: 'tool-live-command', tool_id: 'command-call', tool_name: 'terminal_exec', kind: 'tool', status, severity: 'normal', requires_approval: false,
          needs_attention: status === 'error',
          presentation: { label: 'Inspect environment status', renderer: 'terminal', payload: { operation: 'exec', command: 'printf READY', output, ...(status === 'error' ? { exit_code: 1, error: { message: 'Diagnostic failed' } } : {}) } },
        },
      }],
    }, 'tool-live-command');
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [activeThread] }]);
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [activeThread]), loadThread: vi.fn(async () => ({ thread: applyFlowerRuntimeCurrentView(activeThread, current(1, 'running')), current: current(1, 'running') })), connectLiveStream: stream.connect });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-activity-item-id="tool-live-command"]')));
    const row = runtime.querySelector<HTMLElement>('[data-flower-activity-item-id="tool-live-command"]')!;
    await openInspectionGroup(runtime, 'tool-live-command');
    const toggle = row.querySelector<HTMLButtonElement>('button.flower-activity-inline-button')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(row.textContent).toContain('Inspect environment status');
    toggle.click();
    await waitFor(() => toggle.getAttribute('aria-expanded') === 'true');
    const command = row.querySelector<HTMLElement>('.flower-activity-terminal-command')!;
    expect(command.textContent).toBe('printf READY');
    expect(row.textContent).toContain('Waiting for output');
    // Enter the reading surface before selecting text; the composer otherwise
    // retains its native text-control selection after a programmatic toggle.
    await userEvent.click(command);
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(command);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(selection.toString()).toBe('printf READY');

    stream.push({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: current(2, 'error', 'Diagnostic output') });
    await waitFor(() => row.textContent?.includes('Diagnostic output') === true);
    expect(row.querySelector('.flower-activity-terminal-command')).toBe(command);
    expect(selection.toString()).toBe('printf READY');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(row.textContent).not.toContain('Waiting for output');
    selection.removeAllRanges();
    toggle.click();
    await waitFor(() => toggle.getAttribute('aria-expanded') === 'false');
    stream.push({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: current(3, 'error', 'Diagnostic output updated') });
    await wait(40);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('uses semantic terminal titles and keeps safe empty terminal disclosures', async () => {
    const threadID = 'thread-terminal-semantic-presentation';
    const terminalThread = thread({
      thread_id: threadID,
      title: 'Terminal presentation',
      status: 'success',
      messages: [{
        id: 'terminal-activity-message',
        turn_id: 'terminal-activity-turn',
        role: 'assistant',
        content: '',
        status: 'complete',
        created_at_ms: 10,
        blocks: [activityTimeline({
          thread_id: threadID,
          run_id: 'terminal-activity-turn',
          turn_id: 'terminal-activity-turn',
          items: [
            activityItem({
              item_id: 'terminal-exec-semantic',
              tool_id: 'terminal-exec-semantic',
              tool_name: 'terminal_exec',
              renderer: 'structured',
              label: 'terminal_exec',
              description: 'Fetch official specifications',
              payload: { command: 'curl -s https://example.test/specifications' },
            }),
            activityItem({
              item_id: 'terminal-terminate-semantic',
              tool_id: 'terminal-terminate-semantic',
              tool_name: 'terminal_terminate',
              renderer: 'structured',
              label: 'terminal_terminate',
              description: 'Stop the stalled request',
              payload: {},
            }),
          ],
        })],
      }],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [terminalThread]),
      loadThread: vi.fn(async () => liveBootstrap(terminalThread, 10)),
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelectorAll('[data-flower-activity-item-id]').length === 2);

    const execRow = runtime.querySelector('[data-flower-activity-item-id="terminal-exec-semantic"]') as HTMLElement;
    const terminateRow = runtime.querySelector('[data-flower-activity-item-id="terminal-terminate-semantic"]') as HTMLElement;
    expect(execRow.textContent).toContain('Fetch official specifications');
    expect(terminateRow.textContent).toContain('Stop the stalled request');
    expect(runtime.textContent).not.toContain('terminal_exec');
    expect(runtime.textContent).not.toContain('terminal_terminate');
    expect(execRow.querySelector('button.flower-activity-inline-button')).not.toBeNull();
    const terminateToggle = terminateRow.querySelector<HTMLButtonElement>('button.flower-activity-inline-button')!;
    expect(terminateToggle).not.toBeNull();
    expect(terminateRow.querySelector('.flower-activity-inline-chevron')).not.toBeNull();
    terminateToggle.click();
    await waitFor(() => terminateToggle.getAttribute('aria-expanded') === 'true');
    expect(terminateRow.querySelector('[data-flower-activity-terminal-panel]')?.textContent).toBe('No output returned.');
  });

  it('keeps waiting-user navigation interactive and applies background state without pointer activity', async () => {
    const waiting = thread({
      thread_id: 'thread-a', title: 'Waiting A', status: 'waiting_user', active_run_id: 'turn-a',
      input_request: inputRequest({ prompt_id: 'prompt-a' }),
    });
    const idle = thread({ thread_id: 'thread-b', title: 'Thread B', status: 'idle' });
    const stream = controlledWorkspaceStream([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
      summaries: [waiting, idle],
    }]);
    const surfaceAdapter = {
      ...adapter(true),
      listThreads: vi.fn(async () => [waiting, idle]),
      loadThread: vi.fn(async (threadID: string) => liveBootstrap(threadID === 'thread-a' ? waiting : idle, 1)),
      connectLiveStream: stream.connect,
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-a"]')));
    const cardA = runtime.querySelector('[data-thread-id="thread-a"]') as HTMLElement;
    const cardB = runtime.querySelector('[data-thread-id="thread-b"]') as HTMLElement;
    expect(cardA.closest('[inert]')).toBeNull();
    expect(getComputedStyle(cardB).pointerEvents).not.toBe('none');

    const selectB = cardB.querySelector('button') as HTMLButtonElement;
    selectB.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = selectB.getBoundingClientRect();
    const target = document.elementFromPoint(rect.left + Math.max(1, rect.width / 2), rect.top + Math.max(1, rect.height / 2));
    expect(target?.closest('[data-thread-id]')).toBe(cardB);
    (target as HTMLElement).click();
    await waitFor(() => cardB.getAttribute('data-flower-thread-active') === 'true');

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: 'thread-a',
      current: {
        ...runtimeCurrentView(thread({ ...waiting, status: 'running', input_request: undefined }), 2),
        interactions: [{
          id: 'approval-a',
          turn_id: 'turn-fixture',
          run_id: 'run-fixture',
          kind: 'approval',
          tool_call_id: 'tool-a',
          resolved: false,
          approval: {
            label: 'Run deployment',
            tool_name: 'terminal_exec',
            tool_call_id: 'tool-a',
          },
        }],
      },
    });
    await waitFor(() => cardA.getAttribute('data-flower-thread-status') === 'waiting_approval');
    expect(cardB.getAttribute('data-flower-thread-active')).toBe('true');
    expect(runtime.querySelector('.flower-composer-mark-row')).toBeNull();
  });

  it('recovers a waiting approval when only the selected summary arrives', async () => {
    const running = thread({
      thread_id: 'thread-summary-approval',
      title: 'Summary approval',
      status: 'running',
      active_run_id: 'turn-a',
    });
    const approvalAction = {
      action_id: 'approval-summary',
      origin: 'main_tool' as const,
      run_id: 'turn-a',
      tool_id: 'tool-a',
      tool_name: 'terminal_exec',
      state: 'requested' as const,
      status: 'pending' as const,
      requested_at_ms: 4,
      can_approve: true,
      queue_order: 1,
      summary: { label: 'Run command' },
    };
    const waiting = thread({
      ...running,
      status: 'waiting_approval',
      approval_pending: true,
      approval_pending_count: 1,
      approval_actions: [approvalAction],
      updated_at_ms: 4,
    });
    const stream = controlledWorkspaceStream([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
      summaries: [running],
    }]);
    let latest = running;
    const surfaceAdapter = {
      ...adapter(true),
      listThreads: vi.fn(async () => [latest]),
      loadThread: vi.fn(async () => liveBootstrap(latest, latest === waiting ? 4 : 1)),
      connectLiveStream: stream.connect,
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-summary-approval"]')));
    (runtime.querySelector('[data-thread-id="thread-summary-approval"] button') as HTMLButtonElement).click();
    await waitFor(() => surfaceAdapter.loadThread.mock.calls.length === 1 && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false' && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === running.thread_id);

    latest = waiting;
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [waiting] });

    await waitFor(() => runtime.querySelector('[data-flower-bottom-mode="approval"]') !== null);
    expect(runtime.querySelector('.flower-model-status-indicator')).toBeNull();
    expect(surfaceAdapter.loadThread.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('refreshes detail for a newer settings revision without inventing activity', async () => {
    const initial = thread({
      thread_id: 'thread-settings-revision',
      title: 'Settings revision',
      status: 'success',
      permission_type: 'approval_required',
      settings_revision: 1,
      updated_at_ms: 10,
      read_status: readStatus(false, 10, 'success'),
    });
    const updated = thread({
      ...initial,
      permission_type: 'full_access',
      settings_revision: 2,
      // Settings changes must not advance the activity revision.
      updated_at_ms: initial.updated_at_ms,
      read_status: readStatus(false, initial.updated_at_ms, 'success'),
    });
    const stream = controlledWorkspaceStream([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
      summaries: [initial],
    }]);
    let latest = initial;
    const loadThread = vi.fn(async () => liveBootstrap(latest, 1));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [latest]),
      loadThread,
      connectLiveStream: stream.connect,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${initial.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${initial.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => loadThread.mock.calls.length === 1 && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false' && runtime.querySelector('.flower-permission-trigger')?.getAttribute('data-permission-type') === 'approval_required');

    latest = updated;
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [updated] });
    await waitFor(() => loadThread.mock.calls.length === 2);
    await waitFor(() => runtime.querySelector('.flower-permission-trigger')?.getAttribute('data-permission-type') === 'full_access');

    expect(runtime.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(runtime.querySelector('.flower-model-status-indicator')).toBeNull();
  });

  it.each(['resolve', 'reject'] as const)('coalesces settings-only updates while a detail request must %s', async (settlement) => {
    const initial = thread({
      thread_id: 'thread-concurrent-settings', title: 'Concurrent settings', status: 'success',
      settings_revision: 1, permission_type: 'approval_required', updated_at_ms: 10,
      read_status: readStatus(false, 10, 'success'),
    });
    const intermediate = thread({ ...initial, settings_revision: 2, permission_type: 'readonly' });
    const latest = thread({ ...initial, settings_revision: 3, permission_type: 'full_access' });
    const pending = deferred<ReturnType<typeof liveBootstrap>>();
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [initial] }]);
    const loadThread = vi.fn()
      .mockResolvedValueOnce(liveBootstrap(initial, 5))
      .mockImplementationOnce(() => pending.promise)
      .mockResolvedValue(liveBootstrap(latest, 5));
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [initial]), loadThread, connectLiveStream: stream.connect });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${initial.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${initial.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => loadThread.mock.calls.length === 1 && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false' && runtime.querySelector('.flower-permission-trigger')?.getAttribute('data-permission-type') === 'approval_required');
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [intermediate] });
    await waitFor(() => loadThread.mock.calls.length === 2);
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [latest] });
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [intermediate] });
    await wait(80);
    expect(loadThread).toHaveBeenCalledTimes(2);
    expect(runtime.querySelector('.flower-permission-trigger')?.getAttribute('data-permission-type')).toBe('approval_required');
    if (settlement === 'resolve') pending.resolve(liveBootstrap(intermediate, 5));
    else pending.reject(new Error('Request failed'));
    await waitFor(() => runtime.querySelector('.flower-permission-trigger')?.getAttribute('data-permission-type') === 'full_access');
    expect(loadThread).toHaveBeenCalledTimes(3);
    expect(runtime.querySelector('.flower-thread-sync-error')).toBeNull();
    // A duplicate summary, stale reconnect inventory, and old current cannot undo accepted settings.
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [latest] });
    stream.push({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [intermediate] });
    stream.push({ schema_version: 3, kind: 'thread.batch', thread_id: initial.thread_id, current: runtimeCurrentView(initial, 4) });
    await wait(80);
    expect(runtime.querySelector('.flower-permission-trigger')?.getAttribute('data-permission-type')).toBe('full_access');
    expect(runtime.querySelector('.flower-thread-sync-error')).toBeNull();
    // Reconnection rereads current because Floret view versions are process-local.
    expect(loadThread).toHaveBeenCalledTimes(4);
  });

  it('retries after a settings revision advances beyond a failed request', async () => {
    const initial = thread({ thread_id: 'thread-failed-settings', title: 'Failed settings', settings_revision: 1, updated_at_ms: 10, read_status: readStatus(false, 10, 'idle') });
    const intermediate = thread({ ...initial, settings_revision: 2, permission_type: 'readonly' });
    const latest = thread({ ...initial, settings_revision: 3, permission_type: 'full_access' });
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [initial] }]);
    const loadThread = vi.fn()
      .mockResolvedValueOnce(liveBootstrap(initial, 5))
      .mockRejectedValueOnce(new Error('Request failed'))
      .mockResolvedValue(liveBootstrap(latest, 5));
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [initial]), loadThread, connectLiveStream: stream.connect });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${initial.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${initial.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => loadThread.mock.calls.length === 1 && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false' && Boolean(runtime.querySelector('.flower-permission-trigger')));
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [intermediate] });
    await waitFor(() => Boolean(runtime.querySelector('.flower-thread-sync-error')));
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [intermediate] });
    await wait(80);
    expect(loadThread).toHaveBeenCalledTimes(2);
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [latest] });
    await waitFor(() => runtime.querySelector('.flower-permission-trigger')?.getAttribute('data-permission-type') === 'full_access');
    expect(runtime.querySelector('.flower-thread-sync-error')).toBeNull();
    expect(loadThread).toHaveBeenCalledTimes(3);
  });

  it.each([true, false])('requires an unresolved interaction when active progress is absent (complete=%s)', async (complete) => {
    const threadID = 'thread-approval-progress-gap';
    const turnID = 'turn-approval-progress-gap';
    const runID = 'run-approval-progress-gap';
    const running = thread({
      thread_id: threadID,
      title: 'Approval progress gap',
      status: 'running',
      active_run_id: runID,
      run_progress: { phase: 'preparing', run_id: runID, turn_id: turnID },
      messages: [{
        id: 'approval-gap-user',
        turn_id: turnID,
        run_id: runID,
        role: 'user',
        content: 'Run the deployment',
        status: 'complete',
        created_at_ms: 1,
      }],
    });
    const waiting = thread({
      ...running,
      status: 'waiting_approval',
      run_progress: null,
      updated_at_ms: 4,
      approval_pending: true,
      approval_pending_count: 1,
      approval_actions: [{
        action_id: 'approval-gap-action',
        origin: 'main_tool',
        run_id: runID,
        tool_id: 'approval-gap-tool',
        tool_name: 'terminal_exec',
        state: 'requested',
        status: 'pending',
        requested_at_ms: 4,
        can_approve: true,
        queue_order: 1,
        summary: { label: 'Run deployment' },
      }],
    });
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [running] }]);
    const loadThread = vi.fn(async () => liveBootstrap(running, 1));
    const surfaceAdapter = {
      ...adapter(true),
      listThreads: vi.fn(async () => [running]),
      loadThread,
      connectLiveStream: stream.connect,
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => loadThread.mock.calls.length === 1 && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false' && runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === threadID);

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: threadID,
      current: complete ? {
        ...runtimeCurrentView(waiting, 2),
        interactions: [{
          id: 'approval-gap-action', kind: 'approval', turn_id: turnID, run_id: runID,
          tool_call_id: 'approval-gap-tool', resolved: false,
          approval: { label: 'Run deployment', tool_name: 'terminal_exec', tool_call_id: 'approval-gap-tool' },
        }],
      } : {
        thread_id: threadID,
        view_version: 2,
        activity: 'active',
        run_id: runID,
        turn_id: turnID,
        items: [],
      },
    });

    if (complete) {
      await waitFor(() => runtime.querySelector('[data-flower-bottom-mode="approval"]') !== null);
      expect(runtime.querySelector('.flower-thread-sync-error')).toBeNull();
      expect(runtime.querySelector('.flower-model-status-indicator')).toBeNull();

      stream.push({
        schema_version: 3, kind: 'thread.batch', thread_id: threadID,
        current: runtimeCurrentView(running, 3),
      });
      await waitFor(() => runtime.querySelector('.flower-model-status-indicator') !== null);
      expect(runtime.querySelector('[data-flower-bottom-mode="approval"]')).toBeNull();
      expect(runtime.querySelector('.flower-thread-sync-error')).toBeNull();
    } else {
      await waitFor(() => runtime.querySelector('[data-flower-sync-state="reconnecting"]') !== null);
      expect(runtime.querySelector('[data-flower-bottom-mode="approval"]')).toBeNull();
      expect(runtime.textContent).toContain('Run the deployment');
      expect(loadThread).toHaveBeenCalledTimes(1);
      stream.push({
        schema_version: 3, kind: 'thread.batch', thread_id: threadID,
        current: runtimeCurrentView(running, 3),
      });
      expect(runtime.querySelector('[data-flower-sync-state="reconnecting"]')).not.toBeNull();
      expect(runtime.querySelector('.flower-model-status-indicator')).toBeNull();
      stream.push({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [running] });
      await waitFor(() => runtime.querySelector('.flower-workspace-sync[data-restored="true"]') !== null);
      await waitFor(() => loadThread.mock.calls.length === 2);
      expect(runtime.querySelector('.flower-model-status-indicator')).not.toBeNull();
    }
    expect(loadThread).toHaveBeenCalledTimes(complete ? 1 : 2);
  });

  it('waits for a higher revision after a terminal detail request fails', async () => {
    const completed = completedTerminalThread();
    const advanced = thread({
      ...completed,
      updated_at_ms: 797,
      read_status: readStatus(false, 797, 'success'),
    });
    const running = thread({
      ...completed,
      status: 'running',
      active_run_id: 'turn-terminal',
      updated_at_ms: 795,
      read_status: readStatus(false, 795, 'running'),
      run_progress: { phase: 'streaming', run_id: 'turn-terminal', turn_id: 'turn-terminal' },
      messages: completed.messages.slice(0, 1),
    });
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [running] }]);
    const recoveredRequest = deferred<ReturnType<typeof liveBootstrap>>();
    let loadCount = 0;
    const surfaceAdapter = {
      ...adapter(true),
      listThreads: vi.fn(async () => [running]),
      loadThread: vi.fn(async () => {
        loadCount += 1;
        if (loadCount === 1) return liveBootstrap(running, 795);
        if (loadCount === 2) throw new TypeError("Cannot read properties of null (reading 'length')");
        return recoveredRequest.promise;
      }),
      connectLiveStream: stream.connect,
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-model-status-indicator') !== null);

    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [completed] });

    await waitFor(() => runtime.textContent?.includes('Redi could not sync the latest reply. Try again.') ?? false);
    expect(surfaceAdapter.loadThread).toHaveBeenCalledTimes(2);

    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [completed] });
    await wait(120);
    expect(surfaceAdapter.loadThread).toHaveBeenCalledTimes(2);

    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [advanced] });
    await waitFor(() => surfaceAdapter.loadThread.mock.calls.length === 3);
    recoveredRequest.resolve(liveBootstrap(advanced, 797));
    await expectTerminalTranscript(runtime, 2_000);
    expect(runtime.textContent).not.toContain("Cannot read properties of null");
    expect(surfaceAdapter.loadThread).toHaveBeenCalledTimes(3);
  });

  it('converges newer activity metadata when terminal runtime content is unchanged', async () => {
    const completed = thread({
      thread_id: 'thread-activity-metadata-convergence',
      title: 'Activity metadata convergence',
      status: 'success',
      active_run_id: undefined,
      updated_at_ms: 796,
      read_status: readStatus(false, 796, 'success'),
      messages: [
        { id: 'metadata-user', turn_id: 'turn-metadata', role: 'user', content: 'hi', status: 'complete', created_at_ms: 790 },
        { id: 'metadata-answer', turn_id: 'turn-metadata', role: 'assistant', content: 'Hello from Redi.', status: 'complete', created_at_ms: 796 },
      ],
    });
    const running = thread({
      ...completed,
      status: 'running',
      active_run_id: 'turn-terminal',
      updated_at_ms: 795,
      read_status: readStatus(false, 795, 'running'),
      run_progress: { phase: 'streaming', run_id: 'turn-terminal', turn_id: 'turn-terminal' },
      messages: completed.messages.slice(0, 1),
    });
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [running] }]);
    let loadCount = 0;
    const surfaceAdapter = {
      ...adapter(true),
      listThreads: vi.fn(async () => [running]),
      loadThread: vi.fn(async () => {
        loadCount += 1;
        return loadCount === 1
          ? liveBootstrap(running, 80)
          : liveBootstrap(completed, 81);
      }),
      connectLiveStream: stream.connect,
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-model-status-indicator') !== null);

    stream.push({
      schema_version: 3,
      kind: 'thread.batch',
      thread_id: completed.thread_id,
      current: runtimeCurrentView(completed, 81),
    });
    await waitFor(() => runtime.textContent?.includes('Hello from Redi.') ?? false);
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [completed] });

    await waitFor(() => surfaceAdapter.loadThread.mock.calls.length === 2);
    await waitFor(() => runtime.querySelector(`[data-thread-id="${completed.thread_id}"]`)?.getAttribute('data-flower-thread-status') === 'success');
    expect(runtime.querySelector('.flower-error-card')).toBeNull();
    expect(runtime.querySelector('.flower-composer-stop')).toBeNull();
    expect(runtime.textContent).toContain('Hello from Redi.');
    expect(surfaceAdapter.loadThread).toHaveBeenCalledTimes(2);
  });

  it('does not let a pre-completion detail request replace terminal recovery', async () => {
    const completed = completedTerminalThread();
    const running = thread({
      ...completed,
      status: 'running',
      active_run_id: 'turn-terminal',
      updated_at_ms: 795,
      read_status: readStatus(false, 795, 'running'),
      run_progress: { phase: 'streaming', run_id: 'turn-terminal', turn_id: 'turn-terminal' },
      messages: completed.messages.slice(0, 1),
    });
    const staleRequest = deferred<ReturnType<typeof liveBootstrap>>();
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [running] }]);
    let loadCount = 0;
    const surfaceAdapter = {
      ...adapter(true),
      listThreads: vi.fn(async () => [running]),
      loadThread: vi.fn(() => {
        loadCount += 1;
        return loadCount === 1 ? staleRequest.promise : Promise.resolve(liveBootstrap(completed, 796));
      }),
      connectLiveStream: stream.connect,
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => surfaceAdapter.loadThread.mock.calls.length === 1);
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [completed] });

    await wait(120);
    expect(surfaceAdapter.loadThread).toHaveBeenCalledTimes(1);
    staleRequest.resolve(liveBootstrap(running, 795));
    await waitFor(() => surfaceAdapter.loadThread.mock.calls.length === 2);
    await expectTerminalTranscript(runtime);
    expect(runtime.querySelector('.flower-model-status-indicator')).toBeNull();
  });

  it('keeps a detail sync error actionable above the composer until retry succeeds', async () => {
    const completed = completedTerminalThread();
    const running = thread({
      ...completed,
      status: 'running',
      active_run_id: 'turn-terminal',
      updated_at_ms: 795,
      read_status: readStatus(false, 795, 'running'),
      run_progress: { phase: 'streaming', run_id: 'turn-terminal', turn_id: 'turn-terminal' },
      messages: completed.messages.slice(0, 1),
    });
    const stream = controlledWorkspaceStream([{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [running] }]);
    const recoveryRequest = deferred<ReturnType<typeof liveBootstrap>>();
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => launchReceipt(
      input.thread_id ?? running.thread_id,
      'turn-unexpected',
    ));
    let loadCount = 0;
    let failedRecoveryCount = 0;
    const surfaceAdapter = {
      ...adapter(true),
      listThreads: vi.fn(async () => [running]),
      loadThread: vi.fn(async () => {
        loadCount += 1;
        if (loadCount === 1) return liveBootstrap(running, 795);
        if (loadCount >= 3) return recoveryRequest.promise;
        failedRecoveryCount += 1;
        throw new TypeError("Cannot read properties of null (reading 'length')");
      }),
      launchTurn,
      connectLiveStream: stream.connect,
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${completed.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-model-status-indicator') !== null);
    stream.push({ schema_version: 3, kind: 'summary.batch', summaries: [completed] });

    await waitFor(() => runtime.textContent?.includes('Redi could not sync the latest reply. Try again.') ?? false, 2_500);
    expect(runtime.querySelectorAll('[data-flower-message-id]')).toHaveLength(1);
    expect(runtime.textContent).not.toContain("Cannot read properties of null");
    expect(failedRecoveryCount).toBe(1);
    const transcript = runtime.querySelector('.flower-chat-transcript') as HTMLDivElement;
    Object.defineProperties(transcript, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1_600 },
      scrollTop: { configurable: true, writable: true, value: 1_200 },
    });
    transcript.dispatchEvent(new Event('scroll'));
    expect(runtime.querySelector('.flower-chat-notices .flower-thread-sync-error .flower-error-card')).not.toBeNull();
    expect(runtime.querySelector('.flower-chat-transcript .flower-error-card')).toBeNull();

    const textarea = runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement;
    textarea.value = 'Keep this draft while Redi resyncs';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitFor(() => runtime.querySelector('[data-flower-primary-action="send"]') !== null);
    expect(textarea.disabled).toBe(false);
    expect((runtime.querySelector('[data-flower-primary-action="send"]') as HTMLButtonElement).disabled).toBe(true);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    textarea.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(launchTurn).not.toHaveBeenCalled();
    const stop = runtime.querySelector('.flower-composer-stop-inline') as HTMLButtonElement;
    expect(stop).not.toBeNull();
    expect(stop.disabled).toBe(false);
    expect((runtime.querySelector(`[data-thread-id="${running.thread_id}"] button`) as HTMLButtonElement).disabled).toBe(false);

    const notice = runtime.querySelector('.flower-thread-sync-error .flower-inline-failure')!;
    notice.querySelector<HTMLButtonElement>('.flower-failure-label')!.click();
    expect(notice.querySelector<HTMLElement>('.flower-error-message')?.checkVisibility()).toBe(true);
    expect(surfaceAdapter.loadThread.mock.calls.length).toBe(2);
    notice.querySelector<HTMLButtonElement>('.flower-error-actions button:not([aria-expanded])')!.click();
    await waitFor(() => surfaceAdapter.loadThread.mock.calls.length === 3);
    expect(runtime.querySelector('.flower-chat-notices .flower-thread-sync-error .flower-error-card')).not.toBeNull();
    expect((runtime.querySelector('[data-flower-primary-action="send"]') as HTMLButtonElement).disabled).toBe(true);

    recoveryRequest.resolve(liveBootstrap(completed, 796));
    await expectTerminalTranscript(runtime);
    expect(runtime.querySelector('.flower-chat-notices .flower-thread-sync-error .flower-error-card')).toBeNull();
    expect((runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement).value).toBe('Keep this draft while Redi resyncs');
  });

  it.each([
    ['floret_authority_consistency_failed', 'Check completed actions', false],
    ['floret_storage_failed', 'disk space', true],
  ] as const)('presents the appropriate recovery for %s', async (code, expected, retryable) => {
    const detail = '{"reason":"final_response_ownership"}';
    const failed = thread({ thread_id: 'thread-recovery', status: 'failed',
      error: { code, message: 'private failure', detail: retryable ? undefined : detail } });
    const retryThread = vi.fn(async () => {});
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [failed]),
      loadThread: vi.fn(async () => liveBootstrap(failed)), retryThread });
    const select = () => runtime.querySelector<HTMLButtonElement>(`[data-thread-id="${failed.thread_id}"] button`);
    await waitFor(() => Boolean(select()));
    select()!.click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-error-card')));
    const card = runtime.querySelector('.flower-error-card')!;
    const details = await openReplyDetails(card);
    expect(details.textContent).toContain(expected);
    expect(details.textContent).not.toContain('private failure');
    expect(card.textContent?.includes('Retry reply')).toBe(retryable);
    if (!retryable) {
      expect(details.textContent).not.toContain('disk space');
      expect(details.querySelector('pre')?.textContent).toBe(detail);
      expect(details.textContent).toContain('Copy details');
    }
    expect(retryThread).not.toHaveBeenCalled();
  });

  it('presents a failed Floret control contract with retry reply', async () => {
    const failed = thread({
      thread_id: 'thread-control-contract-failed',
      title: 'Control contract failed',
      status: 'failed',
      error: {
        code: 'floret_control_contract_failed',
        message: 'private invalid control payload',
      },
    });
    const retryThread = vi.fn(async () => {});
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [failed]),
      loadThread: vi.fn(async () => liveBootstrap(failed)),
      retryThread,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${failed.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${failed.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-error-card')));

    const details = await openReplyDetails(runtime);
    expect(details.textContent).toContain('could not generate a valid question');
    expect(details.textContent).toContain('reply so far has been preserved');
    expect(details.textContent).not.toContain('private invalid control payload');
    await closeReplyDetails();
    const retry = runtime.querySelector('.flower-error-actions button:not([aria-expanded])') as HTMLButtonElement;
    expect(retry.textContent).toContain('Retry reply');
    retry.click();
    await waitFor(() => retryThread.mock.calls.length === 1);
  });
});
import { openInspectionGroup, withInspectionGroup } from './flowerToolInspection.testHarness';
