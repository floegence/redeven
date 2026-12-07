import { openReplyDetails, closeReplyDetails } from './flowerReplyOutcome.testHarness';
import '../index.css';
import './flower-feature.css';

import { expect, it, vi } from 'vitest';
import { createSignal } from 'solid-js';
import { page } from 'vitest/browser';
import type { FlowerLiveStreamEnvelope, FlowerThreadSnapshot } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, runtimeCurrentView, subagentDetail, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it.each([[1100, 'stop'], [420, 'stop'], [1100, 'success'], [1100, 'failure'], [420, 'failure'], [420, 'eof']] as const)('keeps provider recovery in one turn at width %s through %s', async (width, outcome) => {
  await page.viewport(width, 850);
  const threadID = `retry-${width}`;
  const runID = 'run-retry';
  const turnID = 'turn-retry';
  let selected = thread({ thread_id: threadID, status: 'running', active_run_id: runID,
    run_progress: { run_id: runID, turn_id: turnID, phase: 'streaming' },
    messages: [{ id: 'draft-old', role: 'assistant', turn_id: turnID, run_id: runID, status: 'streaming', live: true, content: 'Failed draft fragment', created_at_ms: 1 }],
  });
  let emit: ((value: FlowerLiveStreamEnvelope | null) => void) | undefined;
  let version = 1;
  const other = thread({ thread_id: 'other-thread', title: 'Other chat during recovery' });
  const [focus, setFocus] = createSignal({ request_id: 'focus-retry', thread_id: threadID });
  const retryThread = vi.fn(async () => undefined);
  const base = { ...adapter(true), retryThread, listThreads: vi.fn(async () => [selected, other]), loadThread: vi.fn(async (id: string) => liveBootstrap(id === other.thread_id ? other : selected, version)),
    async *connectLiveStream({ signal }: { signal: AbortSignal }) {
      yield { schema_version: 3 as const, kind: 'ready' as const, baseline_complete: true, summaries: [selected] };
      while (!signal.aborted) {
        const event = await new Promise<FlowerLiveStreamEnvelope | null>(resolve => { emit = resolve; signal.addEventListener('abort', () => resolve(null), { once: true }); });
        if (!event) return;
        emit = undefined;
        yield event;
      }
    },
  };
  const push = async (next: FlowerThreadSnapshot) => {
    selected = next; version += 1;
    await waitFor(() => emit != null);
    emit!({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: runtimeCurrentView(next, version) });
  };
  const stopThread = vi.fn(async () => { await push({ ...selected, status: 'canceled', active_run_id: undefined, run_progress: null }); });
  const surface = renderSurfaceWithAdapterProps({ ...base, stopThread }, { get focusThreadRequest() { return focus(); } });
  surface.style.cssText = `width:${width}px;height:820px;position:relative`;
  await waitFor(() => surface.textContent?.includes('Failed draft fragment') ?? false);
  const nextAttemptAt = new Date(Date.now() + 3500).toISOString();
  const transport = { logical_request_id: 'request', attempt_id: 'attempt-old', attempt_epoch: 1, transport: 'websocket' as const, phase: 'failed' as const, next_transport: 'http_sse' as const, reason: 'connection_lost' };
  const retry = { retry: 1, max_retries: 4, next_attempt_at: nextAttemptAt, reason: 'stream_interrupted', replaced_attempt_id: 'attempt-old', replaced_attempt_epoch: 1 };
  await push({ ...selected, messages: [], run_progress: { run_id: runID, turn_id: turnID, phase: 'retrying', retry, transport } });
  const indicator = () => surface.querySelector<HTMLElement>('[data-flower-progress-kind="retrying"]');
  await waitFor(() => indicator()?.textContent?.includes('Regenerating') ?? false);
  expect(surface.textContent).not.toContain('Failed draft fragment');
  expect(indicator()?.textContent).toContain('1/4');
  expect(indicator()?.textContent).not.toMatch(/HTTPS|WebSocket|SSE/);
  expect(indicator()?.querySelector('[data-flower-transport]')).toBeNull();
  const firstLabel = indicator()!.textContent;
  await vi.waitFor(() => expect(indicator()!.textContent).not.toBe(firstLabel), { timeout: 2500 });
  expect(surface.querySelectorAll('.flower-error-card')).toHaveLength(0);
  setFocus({ request_id: 'leave-retry', thread_id: other.thread_id });
  await waitFor(() => surface.querySelector('[data-flower-progress-kind="retrying"]') === null && surface.textContent?.includes(other.title) === true);
  setFocus({ request_id: 'return-retry', thread_id: threadID });
  await waitFor(() => indicator()?.textContent?.includes('1/4') ?? false);
  expect(retryThread).not.toHaveBeenCalled();
  // Reopening reads the same deadline and attempt, rather than starting another recovery.
  const reopened = renderSurfaceWithAdapterProps({ ...base, stopThread }, { focusThreadRequest: { request_id: 'reopen-retry', thread_id: threadID } });
  reopened.style.cssText = `width:${width}px;height:820px;position:relative`;
  await waitFor(() => reopened.querySelector('[data-flower-progress-kind="retrying"]')?.textContent?.includes('1/4') ?? false);
  expect(reopened.textContent).not.toContain('Failed draft fragment');
  const stop = surface.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
  expect(stop.getAttribute('aria-label')).toBe('Stop');
  expect(stop.disabled).toBe(false);
  const progressRect = indicator()!.getBoundingClientRect();
  expect(progressRect.right).toBeLessThanOrEqual(surface.getBoundingClientRect().right + 1);
  await page.screenshot({ element: surface, path: `__screenshots__/provider-retry-${width}.png` });
  expect(retryThread).not.toHaveBeenCalled();
  if (outcome === 'stop') {
    reopened.querySelector<HTMLButtonElement>('.flower-composer-submit')!.click();
    await waitFor(() => stopThread.mock.calls.length === 1);
  } else if (outcome === 'success') {
    await push({ ...selected, run_progress: { run_id: runID, turn_id: turnID, phase: 'waiting_response', transport: { ...transport, attempt_id: 'attempt-new', attempt_epoch: 2, transport: 'http_sse', phase: 'sending' } } });
    await waitFor(() => reopened.querySelector('[data-flower-progress-kind="waiting_response"]') != null);
    expect(reopened.querySelector('.flower-model-status-indicator')?.textContent).not.toMatch(/HTTPS|WebSocket|SSE/);
    expect(reopened.querySelector('[data-flower-transport]')).toBeNull();
    expect(reopened.querySelector<HTMLButtonElement>('.flower-composer-submit')?.disabled).toBe(false);
    await push({ ...selected, status: 'success', active_run_id: undefined, run_progress: null, messages: [{ id: 'recovered', role: 'assistant', turn_id: turnID, run_id: runID, status: 'complete', content: 'Recovered answer', created_at_ms: 2 }] });
    await waitFor(() => reopened.textContent?.includes('Recovered answer') ?? false);
    expect(reopened.querySelector('[data-flower-progress-kind="retrying"]')).toBeNull();
    expect(reopened.querySelectorAll('.flower-error-card')).toHaveLength(0);
    expect(retryThread).not.toHaveBeenCalled();
  } else {
    const reason = outcome==='eof' ? 'The selected AI provider ended the response stream unexpectedly. Try again, or check the provider endpoint if this keeps happening.' : 'Tool arguments stopped making progress: consecutive whitespace outside JSON strings (output_index=24, whitespace_bytes=8192, limit_bytes=8192)';
    const detail = JSON.stringify({ provider: 'openai', http_status: 200, code: outcome==='eof' ? 'provider_stream_interrupted' : 'basispoints_tool_arguments_stalled', ...(outcome==='eof' ? {} : {message:reason}), request_id: 'req-final', response_shape: outcome==='eof' ? 'transport_error' : 'stream_error' });
    await push({ ...selected, status: 'failed', active_run_id: undefined, run_progress: null,
      messages: [{ id: 'final-partial', role: 'assistant', turn_id: turnID, run_id: runID, status: 'error', content: 'Last unfinished fragment', created_at_ms: 2 }],
      error: { code: 'provider_stream_interrupted', message: 'controlled fallback', detail },
    });
    await waitFor(() => reopened.querySelector('.flower-error-card') != null);
    expect(reopened.querySelectorAll('.flower-error-card')).toHaveLength(1);
    const card = reopened.querySelector<HTMLElement>('.flower-error-card')!;
    const status = card.querySelector<HTMLButtonElement>('.flower-turn-error-trigger')!;
    expect(status.getAttribute('aria-expanded')).toBe('false');
    const panel = await openReplyDetails(card);
    expect(panel.querySelector('.flower-error-message')?.textContent).toBe(reason);
    expect(panel.querySelector('pre')?.textContent).toBe(detail);
    expect(panel.innerText).toContain('Configure current provider');
    await closeReplyDetails();
    expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
    for (const button of card.querySelectorAll('button')) {
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(card.getBoundingClientRect().right + 1);
    }
    await page.screenshot({ element: reopened, path: `__screenshots__/provider-stall-exhausted-${width}.png` });
    expect(reopened.querySelector('[data-flower-progress-kind="retrying"]')).toBeNull();
    expect(reopened.textContent).toContain('Last unfinished fragment');
    expect(reopened.querySelector('.flower-message-bubble-error')).toBeNull();
    expect(reopened.querySelector('[data-flower-message-status="complete"]')?.textContent).toContain('Last unfinished fragment');
    const retryButton = [...reopened.querySelectorAll<HTMLButtonElement>('.flower-error-card button')].find(button => button.textContent?.includes('Retry'));
    expect(retryButton).toBeDefined();
    retryButton!.click();
    await waitFor(() => retryThread.mock.calls.length === 1);
  }
});

it('shows the same retry deadline in a narrow SubAgent window', async () => {
  await page.viewport(1100, 900);
  const child = subagentSummary();
  const parent = thread({ thread_id: child.parent_thread_id, status: 'running', active_run_id: 'parent-run',
    run_progress: { run_id: 'parent-run', turn_id: 'parent-turn', phase: 'streaming' }, subagents: [child], messages: [],
  });
  const base = subagentDetail({ summary: child });
  const detail = { ...base, current: { ...base.current, items: [], run_progress: { phase: 'retrying' as const,
    transport: { logical_request_id: "child-request", attempt_id: "child-attempt", attempt_epoch: 1, transport: "websocket" as const, phase: "failed" as const, next_transport: "http_sse" as const, reason: "connection_lost" },
    retry: { retry: 2, max_retries: 4, next_attempt_at: new Date(Date.now() + 3500).toISOString(), reason: 'stream_interrupted' },
  } } };
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [parent]),
    loadThread: vi.fn(async () => liveBootstrap(parent)), loadSubagentDetail: vi.fn(async () => detail),
  }, { focusThreadRequest: { request_id: 'child-retry', thread_id: parent.thread_id } });
  runtime.style.height = '850px';
  await waitFor(() => runtime.querySelector('button[aria-controls="flower-subagents-dropdown"]') != null);
  runtime.querySelector<HTMLButtonElement>('button[aria-controls="flower-subagents-dropdown"]')!.click();
  await waitFor(() => document.querySelector('[data-flower-subagent-row]') != null);
  document.querySelector<HTMLButtonElement>('[data-flower-subagent-row]')!.click();
  const progress = () => document.querySelector<HTMLElement>('.flower-subagent-detail-progress [data-flower-progress-kind="retrying"]');
  await waitFor(() => progress()?.textContent?.includes('2/4') ?? false);
  expect(progress()?.textContent).not.toMatch(/HTTPS|WebSocket|SSE/);
  expect(progress()?.querySelector('[data-flower-transport]')).toBeNull();
  const label = progress()!.textContent;
  await vi.waitFor(() => expect(progress()!.textContent).not.toBe(label), { timeout: 2500 });
  await page.viewport(540, 850);
  const window = document.querySelector<HTMLElement>('.flower-subagent-detail-window')!;
  await waitFor(() => window.getBoundingClientRect().width < 540);
  expect(window.scrollWidth).toBeLessThanOrEqual(window.clientWidth + 1);
  expect(progress()!.getBoundingClientRect().right).toBeLessThanOrEqual(window.getBoundingClientRect().right + 1);
  expect(window.querySelectorAll('.flower-error-card')).toHaveLength(0);
  expect(runtime.querySelector<HTMLButtonElement>('.flower-composer-submit')?.disabled).toBe(false);
  await page.screenshot({ element: window, path: '__screenshots__/provider-retry-subagent.png' });
});
