import '../index.css';
import './flower-feature.css';
import { beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src';
import { streamingFixture } from '../../../../flower_ui/testing/streamingFixture';
import type { FlowerHistoryRequest, FlowerLiveStreamConnectInput, FlowerLiveStreamEnvelope, FlowerThreadSnapshot } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import {
  adapter,
  deferred,
  disposeRenderedSurface,
  liveBootstrap,
  renderSurfaceWithAdapterProps,
  renderSurfaceWithDraftCoordinator,
  thread,
  waitFor,
} from './FlowerSurface.navigation.testHarness';

beforeEach(() => page.viewport(1280, 800));

it('never replaces the selected transcript with loading across repeated 24-thread reconnect baselines', async () => {
  const fixture = streamingFixture();
  const drafts = createFlowerComposerDraftCoordinator();
  const runtime = renderSurfaceWithDraftCoordinator(fixture.adapter, drafts);
  await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${fixture.thread.thread_id}"] button`)));
  (runtime.querySelector(`[data-thread-id="${fixture.thread.thread_id}"] button`) as HTMLButtonElement).click();
  await waitFor(() => Boolean(runtime.querySelector('[data-flower-message-id="message-0"]')));
  drafts.open(fixture.thread.thread_id).mutate(value => ({ ...value, text: 'Keep this unfinished draft' }));
  const message = runtime.querySelector('[data-flower-message-id="message-0"]')!;
  await waitFor(() => {
    const text = message.querySelector('.flower-message-plain-text');
    return Boolean(text?.textContent && text.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  });
  const range = document.createRange(); range.selectNodeContents(message.querySelector('.flower-message-plain-text')!);
  const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  const selectedText = selection.toString();
  expect(selectedText).not.toBe('');
  let flashes = 0;
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node instanceof Element && (node.matches('.flower-thread-loading') || node.querySelector('.flower-thread-loading'))) flashes++;
    }
  });
  observer.observe(runtime, { childList: true, subtree: true });
  try {
    for (let cycle = 0; cycle < 3; cycle++) {
      fixture.reconnect();
      await waitFor(() => fixture.calls.connections === cycle + 2 && fixture.calls.baselines === (cycle + 1) * 24, 15_000);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      expect(runtime.querySelector('[data-flower-message-id="message-0"]')).toBe(message);
      expect(runtime.querySelector('.flower-thread-loading')).toBeNull();
      expect(runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')?.value).toBe('Keep this unfinished draft');
      expect(selection.toString()).toBe(selectedText);
    }
    expect(flashes).toBe(0);
    expect(fixture.calls.loads).toBe(4);
  } finally { observer.disconnect(); }
});

function terminalStream(summaries: readonly FlowerThreadSnapshot[], recoveredSummaries = summaries, code = 'flower_live_version_error', status?: number) {
  const failure = deferred<void>();
  const attempts: FlowerLiveStreamConnectInput[] = [];
  const connectLiveStream = vi.fn(async function* (input: FlowerLiveStreamConnectInput): AsyncIterable<FlowerLiveStreamEnvelope> {
    attempts.push(input);
    yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: `observer-${attempts.length}`, summaries: attempts.length > 1 ? recoveredSummaries : summaries };
    if (attempts.length === 1) {
      await failure.promise;
      throw Object.assign(new Error('private encoding diagnostic'), { code, ...(status === undefined ? {} : { status }) });
    }
    if (!input.signal.aborted) {
      await new Promise<void>(resolve => input.signal.addEventListener('abort', () => resolve(), { once: true }));
    }
  });
  return { attempts, connectLiveStream, fail: () => failure.resolve() };
}

it('loads one authorized remote snapshot after a terminal stream failure without replaying the turn', async () => {
  const selected = thread({ thread_id: 'terminal-snapshot', messages: [
    { id: 'snapshot-user', turn_id: 'turn-1', role: 'user', content: 'Review the release', status: 'complete', created_at_ms: 1 },
    { id: 'snapshot-old', turn_id: 'turn-1', role: 'assistant', content: 'Old local snapshot', status: 'complete', created_at_ms: 2 },
  ] });
  const remote = thread({ ...selected, messages: [...selected.messages, {
    id: 'snapshot-remote', turn_id: 'turn-1', role: 'assistant', content: 'Fresh remote snapshot', status: 'complete', created_at_ms: 12_000,
  }] });
  const stream = terminalStream([selected], [selected], 'unexpected_status', 400);
  const loadHistory = vi.fn(async (_threadID: string, input: { observer_id?: string }, signal: AbortSignal) => {
    signal.throwIfAborted();
    return liveBootstrap(input.observer_id ? selected : remote, input.observer_id ? 9 : 10);
  });
  const launchTurn = vi.fn();
  const runtime = renderSurfaceWithAdapterProps({
    ...adapter(true),
    listThreads: async () => [selected],
    loadHistory,
    connectLiveStream: stream.connectLiveStream,
    launchTurn,
  }, { focusThreadRequest: { request_id: 'open-terminal-snapshot', thread_id: selected.thread_id } });

  await waitFor(() => runtime.textContent?.includes('Old local snapshot') === true);
  expect(runtime.textContent).not.toContain('Fresh remote snapshot');
  stream.fail();
  await waitFor(() => runtime.querySelector('[data-flower-sync-state="failed"]') !== null);
  await waitFor(() => runtime.textContent?.includes('Fresh remote snapshot') === true);

  expect(loadHistory.mock.calls.filter(([, input]) => !input.observer_id)).toHaveLength(1);
  expect(runtime.textContent).toContain('Read-only snapshot');
  expect(runtime.querySelector('.flower-workspace-sync')?.hasAttribute('data-restored')).toBe(false);
  expect(stream.connectLiveStream).toHaveBeenCalledOnce();
  expect(launchTurn).not.toHaveBeenCalled();
  expect(runtime.textContent).not.toContain('private encoding diagnostic');
});

it.each(['unavailable', 'wrong thread', 'older settings', 'older activity'])('retains the transcript on a rejected snapshot (%s) and retries only the selected read', async fault => {
  const selected = thread({ thread_id: 'retained', settings_revision: 3, updated_at_ms: 4 });
  const stream = terminalStream([selected], [selected], 'unexpected_status', 400);
  let recover = false;
  const history = vi.fn(async (_id: string, input: FlowerHistoryRequest) => {
    if (input.observer_id) return liveBootstrap(selected, 7);
    if (!recover && fault === 'unavailable') throw Object.assign(new Error('outage'), { status: 503 });
    return liveBootstrap(thread({ ...selected, thread_id: !recover && fault === 'wrong thread' ? 'another' : selected.thread_id,
      settings_revision: !recover && fault === 'older settings' ? 1 : 3,
      updated_at_ms: !recover && fault === 'older activity' ? 2 : 4,
      messages: [...selected.messages, { id: 'recovered', turn_id: 'turn-1', role: 'assistant', status: 'complete', created_at_ms: 3, content: 'Verified remote reply' }],
    }), 8);
  });
  const base = adapter();
  const runtime = renderSurfaceWithAdapterProps({ ...base, listThreads: async () => [selected], loadHistory: history, connectLiveStream: stream.connectLiveStream },
    { focusThreadRequest: { request_id: 'retain', thread_id: selected.thread_id } });
  await waitFor(() => !!runtime.querySelector('[data-flower-message-id="m1"]'));
  const row = runtime.querySelector('[data-flower-message-id="m1"]');
  stream.fail();
  const retry = () => runtime.querySelector<HTMLButtonElement>('.flower-thread-sync-error .flower-failure-retry');
  await waitFor(() => Boolean(retry()));
  expect(runtime.querySelector('[data-flower-message-id="m1"]')).toBe(row);
  expect(runtime.textContent).not.toContain('Verified remote reply');
  expect(history.mock.calls.filter(([, input]) => !input.observer_id)).toHaveLength(1);
  recover = true;
  retry()!.click(); retry()?.click();
  await waitFor(() => runtime.textContent?.includes('Verified remote reply') === true);
  expect(history.mock.calls.filter(([, input]) => !input.observer_id)).toHaveLength(2);
  expect(stream.connectLiveStream).toHaveBeenCalledOnce();
  expect(base.launchTurn).not.toHaveBeenCalled();
});

it('keeps each retained conversation read-only until its own observation is confirmed', async () => {
  const first = thread({ thread_id: 'first-history' }), second = thread({ thread_id: 'second-history' });
  const stream = terminalStream([first, second], [first, second], 'unexpected_status', 404);
  let firstSnapshots = 0;
  const held = deferred<void>();
  const history = vi.fn(async (id: string, input: FlowerHistoryRequest) => {
    if (!input.observer_id && id === first.thread_id && ++firstSnapshots > 1) await held.promise;
    return liveBootstrap(id === first.thread_id ? first : second, 1);
  });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [first, second], loadHistory: history, connectLiveStream: stream.connectLiveStream },
    { focusThreadRequest: { request_id: 'first', thread_id: first.thread_id } });
  const select = (id: string) => surface.querySelector<HTMLButtonElement>(`[data-thread-id="${id}"] button`)!.click();
  try {
    await waitFor(() => !!surface.querySelector('[data-flower-message-id="m1"]'));
    stream.fail();
    await waitFor(() => surface.textContent!.includes('Read-only snapshot'));
    select(second.thread_id);
    await waitFor(() => history.mock.calls.some(([id, input]) => id === second.thread_id && !input.observer_id) && surface.textContent!.includes('Read-only snapshot'));
    select(first.thread_id);
    await waitFor(() => firstSnapshots === 2);
    expect(surface.querySelector('[data-flower-composer-control="read_only"]')?.textContent).toContain('Read-only snapshot');
    expect(stream.connectLiveStream).toHaveBeenCalledOnce();
  } finally { held.resolve(); disposeRenderedSurface(surface); }
});

it('ignores a late snapshot after leaving the conversation', async () => {
  const selected = thread();
  const stream = terminalStream([selected], [selected], 'unexpected_status', 404);
  const pending = deferred<void>();
  const history = vi.fn(async (_id: string, input: FlowerHistoryRequest, _signal: AbortSignal) => {
    if (input.observer_id) return liveBootstrap(selected, 1);
    await pending.promise;
    return liveBootstrap(thread({ ...selected, messages: [{ ...selected.messages[0], content: 'Late selected conversation' }] }), 2);
  });
  const base = adapter();
  const surface = renderSurfaceWithAdapterProps({ ...base, listThreads: async () => [selected], loadHistory: history, connectLiveStream: stream.connectLiveStream },
    { focusThreadRequest: { request_id: 'late', thread_id: selected.thread_id } });
  try {
    await waitFor(() => !!surface.querySelector('[data-flower-message-id="m1"]'));
    stream.fail();
    await waitFor(() => history.mock.calls.some(([, input]) => !input.observer_id));
    surface.querySelector<HTMLButtonElement>('.flower-new-chat-button')!.click();
    await waitFor(() => surface.querySelector('[data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-id') === '');
    expect(history.mock.calls.find(([, input]) => !input.observer_id)![2].aborted).toBe(true);
    pending.resolve();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(surface.textContent).not.toContain('Late selected conversation');
    expect(surface.textContent).not.toContain('Read-only snapshot');
    expect(base.launchTurn).not.toHaveBeenCalled();
  } finally { pending.resolve(); disposeRenderedSurface(surface); }
});

it.each(['committed first', 'live first'])('recovers a cold reading independently of its one committed snapshot (%s)', async order => {
  const selected = thread({ thread_id: 'rebuilding' });
  const resume = deferred<void>();
  const base = adapter();
  let observed = 0;
  let previewSignal: AbortSignal | undefined;
  const history = vi.fn(async (_id: string, request: FlowerHistoryRequest, signal: AbortSignal) => {
    if (request.observer_id && ++observed <= 2) throw { status: 503, code: 'flower_history_rebuilding' };
    if (request.committed_only) previewSignal = signal;
    if (order === 'live first' ? request.committed_only : request.observer_id) await resume.promise;
    const text = request.committed_only ? 'Committed reply' : 'Live reply';
    const view = liveBootstrap(thread({ ...selected, updated_at_ms: 4, messages: [...selected.messages,
      { id: 'reply', turn_id: 'turn-1', role: 'assistant', content: text, status: 'complete', created_at_ms: 2 }],
    }), request.committed_only ? 0 : 7);
    const window = { leaf_id: text, has_before: false, has_after: false, first_item_id: 'm1', last_item_id: 'reply' };
    return { thread: { ...view.thread, history_window: window }, current: { ...view.current, window } };
  });
  const connect = vi.fn(async function* ({ signal }: FlowerLiveStreamConnectInput): AsyncGenerator<FlowerLiveStreamEnvelope> {
    yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'same', summaries: [selected] };
    if (!signal.aborted) await new Promise<void>(done => signal.addEventListener('abort', () => done(), { once: true }));
  });
  const surface = renderSurfaceWithAdapterProps({ ...base, listThreads: async () => [selected], loadHistory: history, connectLiveStream: connect },
    { focusThreadRequest: { request_id: 'open-rebuilding', thread_id: selected.thread_id } });
  try {
    if (order === 'committed first') {
      await waitFor(() => surface.textContent?.includes('Committed reply') === true);
      expect(surface.textContent).toContain('Read-only snapshot');
    } else {
      await waitFor(() => surface.textContent?.includes('Live reply') === true, 5000);
      expect(previewSignal?.aborted).toBe(true);
    }
    resume.resolve();
    await waitFor(() => surface.textContent?.includes('Live reply') === true, 5000);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(surface.querySelector('.flower-thread-sync-error, [data-flower-sync-state="reconnecting"]')).toBeNull();
    expect(surface.textContent).not.toContain('Committed reply');
    expect(surface.textContent).not.toContain('Read-only snapshot');
    expect(history.mock.calls.filter(([, request]) => !request.observer_id).map(([, request]) => request)).toEqual([{ reading_tail: true, committed_only: true }]);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(base.launchTurn).not.toHaveBeenCalled();
  } finally { resume.resolve(); disposeRenderedSurface(surface); }
});

it.each(['snapshot first', 'ready first'])('recovers a lost selected observer, fencing the independent snapshot (%s)', async order => {
  const selected = thread({ thread_id: 'lost-observer' });
  const refresh = deferred<void>(), snapshot = deferred<void>(), ready = deferred<void>(), baseline = deferred<void>();
  let connections = 0, observed = 0;
  const history = vi.fn(async (_id: string, request: FlowerHistoryRequest, _signal: AbortSignal) => {
    if (request.observer_id === 'old' && observed++ > 0) throw { status: 409, code: 'flower_history_observer_unavailable' };
    if (!request.observer_id) await snapshot.promise;
    if (request.observer_id === 'new') await baseline.promise;
    const text = request.observer_id === 'old' ? 'Original view' : request.observer_id === 'new' ? 'Observed again' : 'Snapshot while reconnecting';
    const view = liveBootstrap(thread({ ...selected, updated_at_ms: request.observer_id === 'old' ? 2 : 4,
      messages: [...selected.messages, { id: 'reply', turn_id: 'turn-1', role: 'assistant', content: text, status: 'complete', created_at_ms: 2 }],
    }), request.observer_id === 'old' ? 1 : 2);
    const window = { leaf_id: text, has_before: false, has_after: false, first_item_id: 'm1', last_item_id: 'reply' };
    return { thread: { ...view.thread, history_window: window }, current: { ...view.current, window } };
  });
  const base = adapter();
  const runtime = renderSurfaceWithAdapterProps({ ...base, listThreads: async () => [selected], loadHistory: history,
    async *connectLiveStream({ signal }) {
      const first = ++connections === 1;
      if (!first) await ready.promise;
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: first ? 'old' : 'new', summaries: [selected] };
      if (first) {
        await refresh.promise;
        yield { schema_version: 3, kind: 'summary.batch', summaries: [{ ...selected, updated_at_ms: 3 }] };
      }
      if (!signal.aborted) await new Promise<void>(done => signal.addEventListener('abort', () => done(), { once: true }));
    },
  }, { focusThreadRequest: { request_id: 'observer', thread_id: selected.thread_id } });
  try {
    await waitFor(() => runtime.textContent?.includes('Original view') === true);
    refresh.resolve();
    await waitFor(() => history.mock.calls.some(([, input]) => !input.observer_id));
    if (order === 'snapshot first') {
      snapshot.resolve();
      await waitFor(() => runtime.textContent?.includes('Snapshot while reconnecting') === true);
      expect(runtime.textContent).toContain('Read-only snapshot');
    }
    ready.resolve();
    await waitFor(() => history.mock.calls.some(([, input]) => input.observer_id === 'new'), 3000);
    if (order === 'snapshot first') expect(runtime.textContent).toContain('Read-only snapshot');
    baseline.resolve();
    await waitFor(() => runtime.textContent?.includes('Observed again') === true, 3000);
    expect(history.mock.calls.find(([, input]) => !input.observer_id)![2].aborted).toBe(order === 'ready first');
    snapshot.resolve();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(runtime.textContent).not.toContain('Snapshot while reconnecting');
    expect(runtime.textContent).not.toContain('Read-only snapshot');
    expect(history.mock.calls.filter(([, input]) => !input.observer_id)).toHaveLength(1);
    expect(connections).toBe(2);
    expect(base.launchTurn).not.toHaveBeenCalled();
  } finally { refresh.resolve(); snapshot.resolve(); ready.resolve(); baseline.resolve(); disposeRenderedSurface(runtime); }
});

it.each([
  [401, 'unexpected_status'],
  [403, 'unexpected_status'],
  [423, 'unexpected_status'],
  [426, 'flower_live_version_error'],
  [400, 'flower_live_version_error'],
  [409, 'another_conflict'],
] as const)('does not read history around terminal access or version gate %i', async (status, code) => {
  const selected = thread({ thread_id: `terminal-gate-${status}` });
  const stream = terminalStream([selected], [selected], code, status);
  const loadHistory = vi.fn(async (_threadID: string, _input: { observer_id?: string }, signal: AbortSignal) => {
    signal.throwIfAborted();
    return liveBootstrap(selected, 9);
  });
  const runtime = renderSurfaceWithAdapterProps({
    ...adapter(true),
    listThreads: async () => [selected],
    loadHistory,
    connectLiveStream: stream.connectLiveStream,
  }, { focusThreadRequest: { request_id: `open-terminal-gate-${status}`, thread_id: selected.thread_id } });

  await waitFor(() => Boolean(runtime.querySelector('[data-flower-message-id]')));
  stream.fail();
  await waitFor(() => runtime.querySelector('[data-flower-sync-state="failed"]') !== null);

  expect(loadHistory.mock.calls.filter(([, input]) => !input.observer_id)).toHaveLength(0);
  expect(loadHistory.mock.calls.filter(([, input]) => input.observer_id)).toHaveLength(1);
});

function expectNoticeFits(runtime: HTMLElement): HTMLButtonElement {
  const notice = runtime.querySelector<HTMLElement>('.flower-workspace-sync')!;
  const resync = notice.querySelector<HTMLButtonElement>('button')!;
  expect(notice.getAttribute('role')).toBe('alert');
  expect(notice.closest('.flower-chat-notices')).not.toBeNull();
  expect(notice.getAttribute('aria-live')).toBe('polite');
  expect(notice.textContent).toContain('Live updates interrupted');
  expect(notice.scrollWidth - notice.clientWidth).toBeLessThanOrEqual(1);
  const bounds = notice.getBoundingClientRect();
  const button = resync.getBoundingClientRect();
  expect(bounds.width).toBeGreaterThan(0);
  expect(button.left).toBeGreaterThanOrEqual(bounds.left);
  expect(button.right).toBeLessThanOrEqual(bounds.right);
  expect(button.top).toBeGreaterThanOrEqual(bounds.top);
  expect(button.bottom).toBeLessThanOrEqual(bounds.bottom);
  expect(resync.disabled).toBe(false);
  return resync;
}

it('supports keyboard resynchronization at narrow widths and preserves draft references while loading the final answer', async () => {
  const selected = thread({ thread_id: 'thread-keyboard-sync', status: 'running' });
  const completed = thread({
    ...selected, status: 'success', active_run_id: undefined,
    messages: [...selected.messages, { id: 'final-sync', turn_id: 'turn-1', role: 'assistant', content: 'Recovered final answer', status: 'complete', created_at_ms: 11_000 }],
  });
  const stream = terminalStream([selected], [completed]);
  const drafts = createFlowerComposerDraftCoordinator();
  const reference = { local_id: 'sync-reference', kind: 'file' as const, path: '/workspace/result.png', label: 'result.png' };
  const loadThread = vi.fn(async () => liveBootstrap(stream.attempts.length > 1 ? completed : selected, stream.attempts.length > 1 ? 10 : 9));
  const runtime = renderSurfaceWithDraftCoordinator({
    ...adapter(true), listThreads: vi.fn(async () => [selected]), loadThread, connectLiveStream: stream.connectLiveStream,
  }, drafts);
  await waitFor(() => runtime.querySelector(`[data-thread-id="${selected.thread_id}"] button`) !== null);
  (runtime.querySelector(`[data-thread-id="${selected.thread_id}"] button`) as HTMLButtonElement).click();
  await waitFor(() => runtime.querySelector('.flower-composer textarea') !== null);
  drafts.open(selected.thread_id).mutate(value => ({ ...value, text: 'Keep my unfinished input', references: [reference] }));
  await waitFor(() => runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')?.value === 'Keep my unfinished input');
  await page.viewport(360, 760);
  Object.assign(runtime.style, { width: '360px', height: '760px' });
  stream.fail();
  await waitFor(() => runtime.querySelector('[data-flower-sync-state="failed"]') !== null);
  const resync = expectNoticeFits(runtime);
  expect(runtime.textContent).toContain('Plan deploy');
  expect(runtime.textContent).not.toContain('private encoding diagnostic');
  resync.focus();
  expect(document.activeElement).toBe(resync);
  await userEvent.keyboard('{Enter}');
  await waitFor(() => stream.connectLiveStream.mock.calls.length === 2 && runtime.querySelector('[data-restored="true"]') !== null);
  await waitFor(() => runtime.textContent?.includes('Recovered final answer') ?? false);
  expect(stream.attempts[0].signal.aborted).toBe(true);
  expect(stream.attempts.filter(attempt => !attempt.signal.aborted)).toHaveLength(1);
  expect(drafts.read(selected.thread_id).value.text).toBe('Keep my unfinished input');
  expect(drafts.read(selected.thread_id).value.references).toEqual([reference]);
  expect(runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')?.value).toBe('Keep my unfinished input');
});

it('keeps Companion approval recovery visible and allows keyboard Stop while live synchronization is failed', async () => {
  const approvalThread = thread({ thread_id: 'thread-companion-sync', status: 'waiting_approval', approval_actions: [{
    action_id: 'approval-companion-sync', origin: 'main_tool', run_id: 'run-companion-sync', tool_id: 'tool-companion-sync', tool_name: 'terminal_exec',
    state: 'requested', status: 'pending', requested_at_ms: 20_000, can_approve: true,
    surface_role: 'primary_action', summary: { label: 'Review deployment', command: 'printf approval' },
  }] });
  const stopped = thread({ ...approvalThread, status: 'canceled', active_run_id: undefined, approval_actions: [] });
  const stream = terminalStream([approvalThread]);
  let stopAccepted = false;
  const stopThread = vi.fn(async () => { stopAccepted = true; });
  const submitApproval = vi.fn();
  const runtime = renderSurfaceWithAdapterProps({
    ...adapter(true), listThreads: vi.fn(async () => [approvalThread]), stopThread, submitApproval,
    loadThread: vi.fn(async () => liveBootstrap(stopAccepted ? stopped : approvalThread, stopAccepted ? 10 : 9)),
    connectLiveStream: stream.connectLiveStream,
  }, { presentation: 'companion', companionOpen: true, engaged: true, transcriptVisible: true });
  await waitFor(() => runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`) !== null);
  (runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`) as HTMLButtonElement).click();
  await waitFor(() => runtime.querySelector('[data-flower-bottom-mode="approval"]') !== null);
  await page.viewport(360, 760);
  Object.assign(runtime.style, { width: '360px', height: '760px' });
  stream.fail();
  await waitFor(() => runtime.querySelector('[data-flower-sync-state="failed"]') !== null);
  expectNoticeFits(runtime);
  const stop = runtime.querySelector<HTMLButtonElement>('.flower-composer-stop-thread')!;
  expect(stop.disabled).toBe(false);
  stop.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => runtime.querySelector('[data-flower-bottom-mode="chat"]') !== null);
  expect(stopThread).toHaveBeenCalledTimes(1);
  expect(submitApproval).not.toHaveBeenCalled();
  expect(runtime.querySelector('[data-flower-sync-state="failed"]')).not.toBeNull();
  expectNoticeFits(runtime);
  const editor = runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  expect(editor.disabled).toBe(false);
  editor.focus();
  await userEvent.keyboard('Draft after stopping');
  expect(editor.value).toBe('Draft after stopping');
});

it('retries a failed reading interest locally and preserves the draft', async () => {
  const selected = thread({ thread_id: 'history-recovery', title: 'History recovery' });
  const drafts = createFlowerComposerDraftCoordinator();
  const attempts: FlowerLiveStreamConnectInput[] = [];
  const loadHistory = vi.fn(async () => liveBootstrap(selected, 9));
  loadHistory.mockRejectedValueOnce(new Error('Baseline unavailable'));
  const runtime = renderSurfaceWithDraftCoordinator({
    ...adapter(true), loadHistory,
    async *connectLiveStream(input) {
      attempts.push(input);
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'observer-' + attempts.length, summaries: [selected] };
      if (!input.signal.aborted) await new Promise<void>(resolve => input.signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, drafts);
  await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="history-recovery"] button')));
  drafts.open(selected.thread_id).mutate(value => ({ ...value, text: 'Keep my recovery draft' }));
  runtime.querySelector<HTMLButtonElement>('[data-thread-id="history-recovery"] button')!.click();
  await waitFor(() => Boolean(runtime.querySelector('.flower-thread-load-retry')));
  await new Promise(resolve => setTimeout(resolve, 250));
  expect(loadHistory).toHaveBeenCalledTimes(1);
  runtime.querySelector<HTMLButtonElement>('.flower-thread-load-retry')!.click();
  await waitFor(() => runtime.textContent?.includes('Plan deploy') === true);
  expect(attempts).toHaveLength(1);
  expect(loadHistory).toHaveBeenCalledTimes(2);
  expect(attempts[0].signal.aborted).toBe(false);
  expect(attempts.filter(attempt => !attempt.signal.aborted)).toHaveLength(1);
  expect(runtime.querySelector('.flower-workspace-sync')).toBeNull();
  expect(drafts.read(selected.thread_id).value.text).toBe('Keep my recovery draft');
});


it('explains interrupted synchronization in the same notice when the transcript is empty', async () => {
  const selected = thread({ thread_id: 'empty-sync-failure', messages: [] });
  const stream = terminalStream([selected]);
  const loadThread = vi.fn(async () => liveBootstrap(selected, 9));
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(), loadThread, connectLiveStream: stream.connectLiveStream },
    { focusThreadRequest: { request_id: 'empty-sync', thread_id: selected.thread_id } });
  await waitFor(() => loadThread.mock.calls.length > 0 && Boolean(runtime.querySelector('.flower-thread-empty')));
  stream.fail();
  await waitFor(() => Boolean(runtime.querySelector('[data-flower-sync-state="failed"]')));
  const notice = runtime.querySelector<HTMLElement>('.flower-workspace-sync')!;
  expect(notice.querySelector('.flower-sync-details-toggle')?.getAttribute('aria-expanded')).toBe('true');
  expect(notice.querySelector('.flower-sync-disclosure')?.getAttribute('aria-hidden')).toBe('false');
  expect(runtime.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(notice.textContent).toContain('without running the task again');
  const compact = notice.querySelector<HTMLButtonElement>('.flower-sync-minimize')!;
  compact.click();
  expect(notice.getAttribute('data-collapsed')).toBe('true');
});


it('automatically rebuilds an interrupted application stream while retaining content and draft references', async () => {
  const selected = thread({ thread_id: 'auto-recovery', status: 'running' });
  const completed = thread({ ...selected, status: 'success', active_run_id: undefined,
    messages: [...selected.messages, { id: 'final-recovery', turn_id: 'turn-1', role: 'assistant', content: 'Automatically recovered result', status: 'complete', created_at_ms: 11_000 }] });
  const stream = terminalStream([selected], [completed], 'envelope_encoding_failed');
  const drafts = createFlowerComposerDraftCoordinator();
  const command = vi.fn();
  const runtime = renderSurfaceWithDraftCoordinator({ ...adapter(true), launchTurn: command,
    listThreads: async () => [selected], connectLiveStream: stream.connectLiveStream,
    loadThread: async () => liveBootstrap(stream.attempts.length > 1 ? completed : selected, stream.attempts.length > 1 ? 10 : 9),
  }, drafts, { focusThreadRequest: { request_id: 'auto', thread_id: selected.thread_id } });
  await waitFor(() => Boolean(runtime.querySelector('[data-flower-message-id]')));
  const row = runtime.querySelector('[data-flower-message-id]');
  const reference = { local_id: 'auto-reference', kind: 'file' as const, path: '/workspace/result.png', label: 'result.png' };
  drafts.open(selected.thread_id).mutate(value => ({ ...value, text: 'Unsent input', references: [reference] }));
  stream.fail();
  await waitFor(() => runtime.textContent?.includes('Automatically recovered result') === true, 5000);
  expect(stream.connectLiveStream).toHaveBeenCalledTimes(2);
  expect(runtime.querySelector('[data-flower-message-id]')).toBe(row);
  expect(drafts.read(selected.thread_id).value).toMatchObject({ text: 'Unsent input', references: [reference] });
  expect(command).not.toHaveBeenCalled();
  expect(runtime.querySelector('[data-flower-sync-state="failed"]')).toBeNull();
});
