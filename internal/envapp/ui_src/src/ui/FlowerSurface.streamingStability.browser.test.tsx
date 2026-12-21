import '../index.css';
import './flower-feature.css';
import { closeReplyDetails, openReplyDetails } from './flowerReplyOutcome.testHarness';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import type { FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView, FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { streamingFixture } from '../../../../flower_ui/testing/streamingFixture';
import { adapter, deferred, inputRequest, liveBootstrap, openThreadStatus, renderSurfaceWithAdapter, renderSurfaceWithAdapterProps, runtimeCurrentView, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';

function liveStream(summary: ReturnType<typeof thread>) {
  const values: FlowerLiveStreamEnvelope[] = [{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [summary] }];
  let wake: (() => void) | undefined;
  let drained: (() => void) | undefined;
  return {
    drained: () => values.length ? new Promise<void>(resolve => { drained = resolve; }) : Promise.resolve(),
    push(current: FlowerRuntimeCurrentView) { values.push({ schema_version: 3, kind: 'thread.batch', thread_id: current.thread_id, current }); wake?.(); },
    async *connect({ signal }: { signal: AbortSignal }) {
      const abort = () => wake?.();
      signal.addEventListener('abort', abort, { once: true });
      try {
        while (!signal.aborted) {
          const value = values.shift();
          if (value) {
            yield value;
            if (!values.length) { drained?.(); drained = undefined; }
          }
          else await new Promise<void>((resolve) => { wake = resolve; });
        }
      } finally { signal.removeEventListener('abort', abort); }
    },
  };
}

describe('Redi streaming presentation stability', () => {
  it('bounds offscreen layout inside one long active turn and retains reading identity', async () => {
    const fixture = streamingFixture(160, 0);
    const root = await mountFixture(fixture);
    const sections = [...root.querySelectorAll<HTMLElement>('[data-flower-history-section]')];
    expect(sections.length).toBeGreaterThan(4);
    expect(sections.every(section => section.querySelectorAll('.flower-turn-row').length <= 24)).toBe(true);
    await expect.poll(() => sections[0].dataset.flowerHistoryMounted).toBe('false');
    expect(sections.at(-1)!.dataset.flowerHistoryMounted).toBe('true');
    const row = root.querySelector<HTMLElement>('[data-flower-message-id="message-0"]')!;
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    viewport.focus(); await userEvent.keyboard('{PageUp}');
    sections[0].scrollIntoView({ block: 'start' });
    // A scrollbar jump can expose a skipped section before its asynchronous
    // intersection callback. Its retained prose must already be paintable.
    const prose = row.querySelector<HTMLElement>('.flower-message-bubble-user .flower-message-plain-text')!;
    expect(prose.checkVisibility({ contentVisibilityAuto: true })).toBe(true);
    expect(prose.innerText).toContain('Message 1');
    await expect.poll(() => sections[0].dataset.flowerHistoryMounted).toBe('true');
    viewport.scrollTo({ top: 0, behavior: 'instant' });
    await expect.poll(() => viewport.scrollTop).toBe(0);
    const text = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT).nextNode()!;
    const selection = document.getSelection()!;
    const range = document.createRange(); range.setStart(text, 0); range.setEnd(text, 7);
    selection.removeAllRanges(); selection.addRange(range);
    const before = row.getBoundingClientRect().top;
    for (let i = 0; i < 30; i++) { fixture.append(' More live output.'); await new Promise(resolve => setTimeout(resolve, 17)); }
    expect(root.querySelector('[data-flower-message-id="message-0"]')).toBe(row);
    expect(selection.toString()).toBe('Message');
    expect(Math.abs(row.getBoundingClientRect().top - before)).toBeLessThanOrEqual(1);
    expect(sections[0].dataset.flowerHistoryMounted).toBe('true');
    selection.removeAllRanges();
  });

  it.each(['no-preference', 'reduce'] as const)('follows long prose continuously and respects reading ownership (%s)', async reducedMotion => {
    const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
    onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: 'no-preference' }));
    await media.emulateMediaPreferences({ reducedMotion });
    const fixture = streamingFixture(8, 0);
    const base = fixture.current();
    fixture.replace({ ...base, view_version: 2, queue: [], tool_call_previews: [],
      items: base.items!.map(item => item.id === 'streaming-tail' ? { ...item, text: 'Long text should remain comfortable to read while the answer grows. '.repeat(60) } : item),
    });
    const root = await mountFixture(fixture);
    const viewport = root.querySelector<HTMLDivElement>('.flower-chat-transcript')!;
    await waitFor(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1);
    const paragraph = root.querySelector('[data-flower-message-id="streaming-tail"] p')!;
    const textNode = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT).nextNode()!;
    const samples: { top: number; time: number }[] = [];
    let frame = 0;
    const sample = (time: number) => { samples.push({ time, top: viewport.scrollTop }); frame = requestAnimationFrame(sample); };
    frame = requestAnimationFrame(sample);
    onTestFinished(() => cancelAnimationFrame(frame));
    for (let i = 0; i < 24; i++) {
      fixture.append(' Continue reading the answer.');
      await new Promise(resolve => setTimeout(resolve, 33));
    }
    await waitFor(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1);
    await new Promise(resolve => setTimeout(resolve, 100));
    cancelAnimationFrame(frame);
    const steps = samples.slice(1).map((value, i) => ({ delta: value.top - samples[i].top, dt: value.time - samples[i].time }));
    expect(steps.every(step => step.delta >= 0)).toBe(true);
    expect(samples.at(-1)!.top - samples[0].top).toBeGreaterThan(100);
    if (reducedMotion === 'no-preference') {
      // Evaluate normal display intervals independently of test-host stalls.
      expect(Math.max(...steps.filter(step => step.dt <= 20).map(step => step.delta))).toBeLessThan(14);
      expect(steps.filter(step => step.delta > 0 && step.delta < 12).length).toBeGreaterThan(20);
    } else {
      expect(steps.some(step => step.delta >= 20)).toBe(true);
    }
    expect(root.querySelector('[data-flower-message-id="streaming-tail"] p')).toBe(paragraph);
    expect(document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT).nextNode()).toBe(textNode);
    const selection = document.getSelection()!;
    const range = document.createRange(); range.setStart(textNode!, 0); range.setEnd(textNode!, 20);
    selection.removeAllRanges(); selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    const top = viewport.scrollTop;
    const screenTop = paragraph.getBoundingClientRect().top;
    fixture.append(' Reading stays in place.'.repeat(40));
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(viewport.scrollTop).toBe(top);
    expect(paragraph.getBoundingClientRect().top).toBe(screenTop);
    expect(selection.toString()).toBe('Long text should rem');
    selection.removeAllRanges();
    document.dispatchEvent(new Event('selectionchange'));
    fixture.append(' Still paused.'.repeat(40));
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(viewport.scrollTop).toBe(top);
    root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]')!.click();
    await waitFor(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1);
  });

  it.each([false, true])('retains streamed billing bullets after approved tools and completion (snapshot correction: %s)', async correctSnapshot => {
    const answer = 'Added `api/internal/billing/limits_test.go`:\n\n'
      + '- **Under the limit** — 80 units are recorded normally.\n'
      + '- **Over the limit** — the next 30 units return `ErrLimitExceeded`.\n'
      + '- **No partial writes** — the bucket stays at 80 after a rejection.\n\n'
      + 'One follow-up: `NewMeter` never initializes `limits`, so limits only apply when set explicitly. Want me to load them from config next?';
    const fixture = streamingFixture(8, 2);
    const base = fixture.current();
    const tools = base.items!.filter(item => item.kind === 'tool').map((item, index): FlowerRuntimeCurrentItem => ({ ...item, activity: {
      ...item.activity!, tool_name: index === 0 ? 'terminal_exec' : 'file_apply_patch',
      presentation: index === 0 ? item.activity!.presentation : { renderer: 'patch', label: 'Add billing tests', payload: { operation: 'file_apply_patch', mutations: [{ display_name: 'limits_test.go', change_type: 'add', additions: 12, deletions: 0 }] } },
    } }));
    const items = [base.items![0], ...tools, { ...base.items!.at(-1)!, text: '' }];
    const turn = { turn_id: base.turn_id!, run_id: base.run_id!, started_at: '2026-10-22T10:00:00Z', elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false };
    fixture.replace({ ...base, view_version: 2, items, turns: [turn], queue: [], interactions: tools.map(item => ({ id: `approval-${item.id}`, turn_id: base.turn_id!, run_id: base.run_id!, kind: 'approval' as const, tool_call_id: item.id, resolved: true, approved: true })) });
    await page.viewport(1280, 900);
    const root = renderSurfaceWithAdapter({ ...adapter(true), ...fixture.adapter });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector(`[data-thread-id="${base.thread_id}"] button`)));
    root.querySelector<HTMLButtonElement>(`[data-thread-id="${base.thread_id}"] button`)!.click();
    await waitFor(() => root.querySelectorAll('[data-flower-activity-item-id]').length === 2);
    // Removing one blank line changes offsets without changing list tokens.
    const streamed = correctSnapshot ? answer.replace(':\n\n', ':\n\n\n') : answer;
    for (let at = 0; at < streamed.length; at += 11) {
      fixture.append(streamed.slice(at, at + 11));
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const finalMessage = () => root.querySelector('[data-flower-message-id="streaming-tail"]');
    expect(finalMessage()?.querySelectorAll('ul > li')).toHaveLength(3);
    const current = fixture.current();
    fixture.replace({ ...current, view_version: current.view_version + 1, activity: 'idle', last_outcome: 'completed', run_progress: undefined,
      items: current.items!.map(item => item.id === 'streaming-tail' ? { ...item, live: false, text: answer } : item),
      turns: [{ ...turn, elapsed_ms: 8000, waiting_ms: 2000, work_duration_ms: 6000, final_item_ids: ['streaming-tail'], final_boundary_complete: true, outcome: 'completed', ended_at: '2026-10-22T10:00:08Z' }],
    });
    await waitFor(() => Boolean(root.querySelector('.flower-answer-actions')));
    await waitFor(() => Boolean(root.querySelector('.flower-turn-summary')));
    expect(root.querySelector('.flower-turn-summary')!.textContent).toContain(DEFAULT_FLOWER_SURFACE_COPY.chat.turnProcess.completed);
    expect([...finalMessage()!.querySelectorAll('ul > li strong')].map(node => node.textContent)).toEqual(['Under the limit', 'Over the limit', 'No partial writes']);
    expect(finalMessage()!.querySelector('ul')?.textContent).toContain('ErrLimitExceeded');
    expect(finalMessage()!.textContent).toContain('One follow-up:');
  });
  it('retains queued controls and history through 300 text updates', async () => {
    await page.viewport(1280, 900);
    const seed = thread({
      thread_id: 'stream-stability', status: 'running',
      messages: [
        { id: 'history', role: 'user', content: 'Stable history', status: 'complete', created_at_ms: 1, turn_id: 'turn-1', run_id: 'run-1' },
        { id: 'reply', role: 'assistant', content: 'Streaming', status: 'streaming', created_at_ms: 2, turn_id: 'turn-1', run_id: 'run-1', live: true, active_cursor: true },
      ],
      queued_turn_count: 2,
      queued_turns: [{ queue_id: 'q1', prompt: 'Next task', created_at_ms: 10 }, { queue_id: 'q2', prompt: 'Another task', created_at_ms: 11 }],
    });
    const live = liveStream(seed);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true), listThreads: vi.fn(async () => [seed]), loadThread: vi.fn(async () => liveBootstrap(seed, 1)), connectLiveStream: live.connect,
      deleteQueuedTurn: vi.fn(async () => undefined),
    });
    runtime.style.height = '780px';
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="stream-stability"] button')));
    runtime.querySelector<HTMLButtonElement>('[data-thread-id="stream-stability"] button')!.click();
    await waitFor(() => runtime.querySelectorAll('[data-flower-queued-turn-dock-id]').length === 2);
    live.push({ ...runtimeCurrentView(seed, 2), items: runtimeCurrentView(seed, 2).items?.map((item) => item.id === 'reply' ? { ...item, live: true, text: 'Streaming 2' } : item) });
    await waitFor(() => runtime.textContent?.includes('Streaming 2') === true);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const queued = runtime.querySelector<HTMLElement>('[data-flower-queued-turn-dock-id="q1"]')!;
    const button = queued.querySelector<HTMLButtonElement>('[data-flower-queued-turn-delete]')!;
    const history = runtime.querySelector<HTMLElement>('[data-flower-message-id="history"]')!;
    const rail = runtime.querySelector<HTMLElement>('[data-thread-id="stream-stability"]')!;
    const composer = runtime.querySelector<HTMLTextAreaElement>('textarea')!;
    await userEvent.hover(button);
    button.focus();
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    observer.observe(queued.parentElement!, { childList: true, subtree: true });
    observer.observe(history, { childList: true, subtree: true });
    observer.observe(rail, { childList: true, subtree: true });
    for (let version = 3; version <= 302; version += 1) {
      const current = runtimeCurrentView(seed, version);
      live.push({ ...current, items: current.items?.map((item) => item.id === 'reply' ? { ...item, live: true, text: `Streaming ${version}` } : item) });
      await Promise.resolve();
    }
    await live.drained();
    await waitFor(() => runtime.textContent?.includes('Streaming 302') === true);
    changes.push(...observer.takeRecords());
    observer.disconnect();
    expect(runtime.querySelector('[data-flower-queued-turn-dock-id="q1"]')).toBe(queued);
    expect(button.isConnected).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(button.matches(':hover')).toBe(true);
    expect(runtime.querySelector('textarea')).toBe(composer);
    expect(runtime.querySelector('[data-thread-id="stream-stability"]')).toBe(rail);
    expect(runtime.querySelector('[data-flower-message-id="history"]')).toBe(history);
    expect(changes.filter((record) => record.addedNodes.length || record.removedNodes.length).map((record) => ({
      target: (record.target as Element).outerHTML, added: [...record.addedNodes].map((node) => node.textContent), removed: [...record.removedNodes].map((node) => node.textContent),
    }))).toEqual([]);
  });
});

// Use complete runtime facts for the same shared component exercised by the
// production-build performance runner; controls are not replaced with stubs.

async function mountFixture(fixture: ReturnType<typeof streamingFixture>, overrides: Partial<FlowerSurfaceAdapter> = {}) {
  await page.viewport(1280, 900);
  const runtime = renderSurfaceWithAdapter({ ...adapter(true), ...fixture.adapter, ...overrides });
  runtime.style.height = '780px';
  await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${fixture.thread.thread_id}"] button`)));
  runtime.querySelector<HTMLButtonElement>(`[data-thread-id="${fixture.thread.thread_id}"] button`)!.click();
  await waitFor(() => Boolean(runtime.querySelector('[data-flower-message-id="streaming-tail"]')));
  await waitFor(() => runtime.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
  return runtime;
}
async function unrelatedUpdates(fixture: ReturnType<typeof streamingFixture>, count = 300) {
  for (let index = 0; index < count; index += 1) {
    const current = structuredClone(fixture.current());
    fixture.replace({ ...current, view_version: current.view_version + 1, items: current.items?.map((item) => item.id === 'streaming-tail' ? { ...item, text: `Unrelated stream update ${index}` } : item) });
    await Promise.resolve();
  }
}

describe('Redi complete interaction subtree stability', () => {
  it('animates edit previews only while live presentation is confirmed', async () => {
    await page.viewport(1280, 900);
    const fixture = streamingFixture(8, 0);
    const base = fixture.current();
    const request = { logical_request_id: 'preview-request', attempt_id: 'preview-attempt', attempt_epoch: 1,
      started_at: new Date().toISOString(), first_output_at: new Date().toISOString(), estimated_output_tokens: 128 };
    fixture.replace({ ...base, view_version: 2, sampled_at_ms: Date.now(), run_progress: { phase: 'streaming', request },
      tool_call_previews: ['file_write', 'file_apply_patch'].map((name) => ({
        thread_id: base.thread_id, turn_id: base.turn_id!, run_id: base.run_id!,
        logical_request_id: request.logical_request_id, attempt_id: request.attempt_id, attempt_epoch: request.attempt_epoch, call_id: name, name,
        arguments_complete: false, preview: { display_name: 'example.ts', additions: 8 },
      })),
    });
    const ready = deferred<void>();
    const disconnected = deferred<void>();
    let connections = 0;
    onTestFinished(() => { ready.resolve(); disconnected.resolve(); });
    const runtime = await mountFixture(fixture, {
      async *connectLiveStream({ signal }) {
        const connection = ++connections;
        if (connection > 1) await ready.promise;
        if (signal.aborted) return;
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [fixture.thread] };
        if (connection === 1) {
          await disconnected.promise;
          if (!signal.aborted) throw Object.assign(new Error('Test live transport disconnected'), { code: 'envelope_encoding_failed' });
        } else if (!signal.aborted) {
          await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
        }
      },
    });
    const icons = [...runtime.querySelectorAll('.flower-tool-sequence-preview .flower-tool-icon')];
    expect(icons).toHaveLength(2);
    expect(icons.every(icon => icon.getAnimations({ subtree: true }).length > 0)).toBe(true);
    disconnected.resolve();
    await waitFor(() => icons.every(icon => icon.getAnimations({ subtree: true }).length === 0));
    expect(icons.every(icon => icon.isConnected)).toBe(true);
    runtime.querySelector<HTMLButtonElement>('.flower-workspace-sync button')!.click();
    await waitFor(() => connections === 2);
    expect(icons.every(icon => icon.getAnimations({ subtree: true }).length === 0)).toBe(true);
    ready.resolve();
    await waitFor(() => icons.every(icon => icon.getAnimations({ subtree: true }).length > 0));
  });

  it.each(['file_write', 'file_apply_patch'])('keeps one animated %s row through argument generation, approval and actual zero changes', async (toolName) => {
    const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
    onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: 'no-preference' }));
    onTestFinished(() => page.viewport(1280, 900));
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    await page.viewport(1280, 900);
    const fixture = streamingFixture(8, 0);
    const base = fixture.current();
    const call = { thread_id: base.thread_id, turn_id: base.turn_id!, run_id: base.run_id!, logical_request_id: 'output-request', attempt_id: 'output-attempt', attempt_epoch: 1,
      call_id: 'edit-preview', name: toolName, arguments_complete: false, preview: { display_name: 'example.ts', additions: 8 } };
    const startedAt = Date.now() - 4000;
    const request = { logical_request_id: call.logical_request_id, attempt_id: call.attempt_id, attempt_epoch: 1,
      started_at: new Date(startedAt).toISOString(), estimated_output_tokens: 0 };
    fixture.replace({ ...base, view_version: 2, sampled_at_ms: Date.now(), run_progress: { phase: 'waiting_response', request } });
    const runtime = await mountFixture(fixture);
    await waitFor(() => Boolean(runtime.querySelector('.flower-model-status-metric')?.textContent?.includes('4 s')));
    const indicator = runtime.querySelector('.flower-model-status-indicator');
    const streamingProgress = { phase: 'streaming' as const, request: { ...request, first_output_at: new Date().toISOString(), estimated_output_tokens: 128 } };
    fixture.replace({ ...base, view_version: 3, sampled_at_ms: Date.now(), run_progress: streamingProgress, tool_call_previews: [{ ...call, preview: { additions: 4096 } }] });
    await waitFor(() => Boolean(runtime.querySelector('.flower-model-status-metric')?.textContent?.includes('128 tokens')));
    expect(runtime.querySelector('[data-flower-argument-generation]')).toBeNull();
    expect(runtime.textContent).not.toContain('+4096');
    fixture.replace({ ...base, view_version: 4, sampled_at_ms: Date.now(), run_progress: streamingProgress, tool_call_previews: [call] });
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-argument-generation]')));
    const row = runtime.querySelector('[data-flower-tool-row-identity]')!;
    const icon = row.querySelector('.flower-tool-icon')!;
    await waitFor(() => row.querySelector('.flower-activity-inline-title-target')?.textContent === 'example.ts');
    expect(runtime.querySelector('[data-flower-tool-row-identity]')).toBe(row);
    expect(row.querySelector('.flower-activity-inline-title-target')?.getAttribute('title')).toBe('example.ts');
    const names = toolName === 'file_apply_patch' ? 'example.ts (+2)' : 'example.ts';
    if (toolName === 'file_apply_patch') {
      fixture.replace({ ...base, view_version: 5, sampled_at_ms: Date.now(), run_progress: streamingProgress, tool_call_previews: [{ ...call, preview: { ...call.preview, display_name: names } }] });
      await waitFor(() => row.querySelector('.flower-activity-inline-title-target')?.textContent === names);
      expect(row.querySelector('.flower-activity-inline-title-target')?.getAttribute('title')).toBe(names);
      expect(runtime.querySelector('[data-flower-tool-row-identity]')).toBe(row);
    }
    expect(icon.getAnimations({ subtree: true }).length).toBeGreaterThan(0);
    expect(row.querySelector('.flower-activity-inline-detail')).toBeNull();
    expect(row.querySelector('.flower-activity-inline-title-verb')?.textContent).toBe('Proposed edit');
    expect(row.textContent).not.toContain('Generating arguments');
    expect(row.querySelector('.flower-activity-inline-change-stats')?.getAttribute('title')).toBe('These line counts preview the changes being prepared. Actual changes are shown after the tool finishes.');
    expect(row.textContent).toContain('+8');
    expect(row.querySelector('button')).toBeNull();
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    await waitFor(() => icon.getAnimations({ subtree: true }).length === 0);
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    await waitFor(() => icon.getAnimations({ subtree: true }).length > 0);
    expect(fixture.calls.preview).toBe(0);
    expect(runtime.querySelector('.flower-model-status-indicator')).toBe(indicator);
    expect(runtime.querySelector('.flower-model-status-metric')?.textContent).toContain('128 tokens');
    expect(runtime.querySelector('.flower-model-status-metric')?.closest('[aria-live="polite"]')).toBeNull();
    await page.screenshot({ element: runtime, path: '__screenshots__/flower-output-progress-wide.png' });
    await page.viewport(390, 844);
    const target = row.querySelector<HTMLElement>('.flower-activity-inline-title-target')!;
    expect(getComputedStyle(target).textOverflow).toBe('ellipsis');
    expect(target.getBoundingClientRect().right).toBeLessThanOrEqual(runtime.getBoundingClientRect().right + 1);
    await page.screenshot({ element: runtime, path: '__screenshots__/flower-output-progress-narrow.png' });
    const preparedCall = { ...call, arguments_complete: true, preview: { ...call.preview, display_name: names } };
    const operation = 'write';
    const presentation = toolName === 'file_apply_patch'
      ? { renderer: 'patch', payload: { operation: 'file_apply_patch' } }
      : { renderer: 'file', payload: { operation, display_name: 'example.ts' } };
    const resultPresentation = toolName === 'file_apply_patch'
      ? { renderer: 'patch', payload: { operation: 'file_apply_patch', mutations: [{ display_name: 'example.ts', change_type: 'noop' }] } }
      : { renderer: 'file', payload: { operation, display_name: 'example.ts', change_type: 'noop' } };
    const tool = { id: `tool:${base.turn_id}:${call.call_id}`, turn_id: base.turn_id!, run_id: base.run_id!, ordinal: base.items!.length + 1, kind: 'tool' as const,
      activity: { item_id: 'journal-tool-entry', tool_id: call.call_id, tool_name: call.name, kind: 'tool', status: 'waiting', severity: 'normal',
        presentation } };
    fixture.replace({ ...base, view_version: 6, run_progress: null, attention: { approval_count: 1 }, interactions: [{ id: 'approval-preview', turn_id: base.turn_id!, run_id: base.run_id!, kind: 'approval', tool_call_id: call.call_id, approval: { tool_call_id: call.call_id, tool_name: call.name, label: 'Edit example.ts' } }], tool_call_previews: [preparedCall], items: [...base.items!, tool] });
    await waitFor(() => Boolean(row.querySelector('[data-flower-activity-status="waiting"]')));
    expect(row.textContent).not.toContain('Preparing changes');
    expect(runtime.querySelector('[data-flower-tool-row-identity]')).toBe(row);
    expect(row.textContent).toContain('+8');
    expect(row.textContent).toContain(names);
    expect(row.querySelector('.flower-tool-icon')!.getAnimations({ subtree: true })).toHaveLength(0);
    expect(runtime.querySelectorAll('[data-flower-tool-row-identity]')).toHaveLength(1);
    fixture.replace({ ...base, view_version: 7, run_progress: { phase: 'tool_execution' }, tool_call_previews: [preparedCall], items: [...base.items!, { ...tool, activity: { ...tool.activity, status: 'running' } }] });
    await waitFor(() => Boolean(row.querySelector('[data-flower-activity-status="running"]')));
    expect(row.textContent).not.toContain('Preparing changes');
    expect(row.textContent).toContain(names);
    expect(runtime.querySelector('[data-flower-tool-row-identity]')).toBe(row);
    expect(row.querySelector('.flower-tool-icon')!.getAnimations({ subtree: true }).length).toBeGreaterThan(0);
    fixture.replace({ ...base, view_version: 8, run_progress: { phase: 'tool_execution' }, tool_call_previews: [], items: [...base.items!, { ...tool, activity: { ...tool.activity, status: 'success', presentation: resultPresentation } }] });
    await waitFor(() => row.textContent?.includes('+0') === true);
    expect(row.textContent).toContain('−0');
    expect(row.textContent).not.toContain('+8');
    expect(row.textContent).not.toContain('(+2)');
    expect(row.textContent).not.toContain('Edited');
    expect(runtime.querySelector('[data-flower-tool-row-identity]')).toBe(row);
    expect(runtime.querySelectorAll('[data-flower-tool-row-identity]')).toHaveLength(1);
    expect(row.querySelector('.flower-tool-icon')!.getAnimations({ subtree: true })).toHaveLength(0);
  });

  it.each(['before path', 'body', 'approval'])('settles Stop during edit %s without blocking navigation', async (phase) => {
    await page.viewport(1280, 900);
    const fixture = streamingFixture(8, 0);
    const base = fixture.current();
    const call = { thread_id: base.thread_id, turn_id: base.turn_id!, run_id: base.run_id!, logical_request_id: 'stop-edit-request', attempt_id: 'stop-edit-attempt', attempt_epoch: 1,
      call_id: 'stop-edit', name: 'file_write', arguments_complete: phase === 'approval', preview: phase === 'before path' ? { additions: 4096 } : { display_name: 'example.ts', additions: 4096 } };
    const tool = { id: 'stop-edit-tool', turn_id: base.turn_id!, run_id: base.run_id!, ordinal: base.items!.length + 1, kind: 'tool' as const,
      activity: { item_id: 'stop-edit-tool', tool_id: call.call_id, tool_name: call.name, kind: 'tool', status: 'waiting', severity: 'normal',
        presentation: { renderer: 'file', payload: { operation: 'write', display_name: 'example.ts' } } } };
    fixture.replace({ ...base, view_version: 2, queue: [], run_progress: phase === 'approval' ? null : { phase: 'streaming' }, tool_call_previews: [call],
      ...(phase === 'approval' ? { attention: { approval_count: 1 }, items: [...base.items!, tool], interactions: [{ id: 'stop-edit-approval', turn_id: base.turn_id!, run_id: base.run_id!, kind: 'approval', tool_call_id: call.call_id,
        approval: { tool_call_id: call.call_id, tool_name: call.name, label: 'Write example.ts' } }] } : {}) });
    const stop = vi.fn(async () => {
      const current = fixture.current();
      fixture.replace({ ...current, view_version: current.view_version + 1, activity: 'idle', last_outcome: 'cancelled', run_progress: null, tool_call_previews: [], attention: { approval_count: 0 }, interactions: [],
        items: phase === 'approval' ? [...base.items!, { ...tool, activity: { ...tool.activity, status: 'canceled' } }] : base.items });
    });
    const runtime = await mountFixture(fixture, { stopThread: stop });
    if (phase === 'before path') {
      await waitFor(() => Boolean(runtime.querySelector('[data-flower-primary-action="stop"]')));
      expect(runtime.querySelector('[data-flower-argument-generation]')).toBeNull();
    } else await waitFor(() => Boolean(runtime.querySelector('[data-flower-tool-row-identity]')));
    const navigation = runtime.querySelector<HTMLButtonElement>(`[data-thread-id="${fixture.thread.thread_id}"] button`)!;
    expect(navigation.disabled).toBe(false);
    const button = runtime.querySelector<HTMLButtonElement>(phase === 'approval' ? '.flower-composer-stop-thread' : '[data-flower-primary-action="stop"]')!;
    expect(button.disabled).toBe(false);
    await userEvent.click(button);
    await waitFor(() => stop.mock.calls.length === 1);
    await waitFor(() => !runtime.querySelector('[data-flower-argument-generation]'));
    await waitFor(() => !runtime.querySelector('[data-flower-bottom-mode="approval"]'));
    expect(runtime.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(false);
    expect(navigation.disabled).toBe(false);
    fixture.reconnect(1);
    await waitFor(() => fixture.calls.connections >= 2);
    expect(runtime.querySelector('[data-flower-argument-generation]')).toBeNull();
  });

  it('keeps queue drag ownership and row nodes through 300 updates and a real reorder', async () => {
    const fixture = streamingFixture(8, 0);
    const reorder = vi.fn(async (_threadID: string, ids: readonly string[]) => {
      const current = fixture.current();
      const reordered = { ...current, view_version: current.view_version + 1, queue: ids.map((id) => current.queue!.find((item) => item.id === id)!) };
      fixture.replace(reordered);

    });
    const runtime = await mountFixture(fixture, { reorderQueuedTurns: reorder });
    const rows = [...runtime.querySelectorAll<HTMLElement>('[data-flower-queued-turn-dock-id]')];
    const transfer = new DataTransfer();
    rows[0]!.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    await unrelatedUpdates(fixture);
    // A burst of 300 complete baselines yields between commits; interaction stays live.
    await waitFor(() => runtime.textContent?.includes('Unrelated stream update 299') === true, 5000);
    expect(rows[0]!.getAttribute('data-flower-queued-turn-dragging')).toBe('true');
    expect([...runtime.querySelectorAll('[data-flower-queued-turn-dock-id]')]).toEqual(rows);
    for (const type of ['dragover', 'drop']) rows[1]!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientY: rows[1]!.getBoundingClientRect().bottom + 1, dataTransfer: transfer }));
    await waitFor(() => reorder.mock.calls.length === 1);
    expect(reorder).toHaveBeenCalledWith(fixture.thread.thread_id, ['queued-second', 'queued-first']);
    await waitFor(() => runtime.querySelector('[data-flower-queued-turn-dock-id]') === rows[1]);
    expect([...runtime.querySelectorAll('[data-flower-queued-turn-dock-id]')]).toEqual([rows[1], rows[0]]);
  });

  it('retains open tool details, selection, readers and observers through 300 unrelated snapshots', async () => {
    await page.viewport(1280, 900);
    const fixture = streamingFixture(16, 5);
    const source = fixture.current();
    const extraDetails = [
      { renderer: 'patch', tool_name: 'file_apply_patch', payload: { mutations: [{ target: {kind:'file',label:'app.ts',path:'/workspace/app.ts'}, display_name: 'app.ts', change_type: 'update', additions: 1, deletions: 1, unified_diff: '@@ -1 +1 @@\n-old\n+new\n' }] } },
      { renderer: 'structured', tool_name: 'inspect', payload: { summary: 'Verified file permissions' } },
      { renderer: 'structured', tool_name: 'inspect', status: 'error', payload: { error: { message: 'Visible tool failure' } } },
      { renderer: 'question', tool_name: 'ask_user', payload: { questions: [{ id: 'historical-question', question: 'Choose a route', options: ['Fast', 'Scenic'] }] } },
      { renderer: 'subagent_operation', tool_name: 'subagents', payload: { action: 'wait', targets: [{ thread_id: 'detail-child', task_name: 'Review', status: 'completed' }] } },
      { renderer: 'web_fetch', tool_name: 'web_fetch', payload: { url: 'https://example.com/guide', format: 'markdown', content_preview: '# Stable document\n\nVisible excerpt' } },
    ];
    const extraItems = extraDetails.map(({ tool_name, status, ...presentation }, index) => ({ id: `extra-${index}`, turn_id: source.turn_id!, run_id: source.run_id!, ordinal: source.items!.length + index + 1, kind: 'tool' as const, activity: { item_id: `extra-${index}`, tool_id: `extra-${index}`, tool_name, kind: 'tool', status: status ?? 'success', severity: 'quiet', needs_attention: false, requires_approval: false, presentation: { label: `Extra detail ${index}`, ...presentation } } }));
    const parallel = source.items!.filter(item => item.id === 'tool-0' || item.id === 'tool-2');
    const current = { ...source, items: [...source.items!.slice(0, -1).filter(item => !parallel.includes(item)), ...parallel, ...extraItems, source.items!.at(-1)!]
      .map((item, index) => ({ ...item, ordinal: index + 1 })) };

    fixture.replace({ ...current, items: current.items.map(item => item.id === 'tool-2' ? { ...item, activity: { ...item.activity, status: 'running' } }
      : item.id !== 'tool-0' ? item : { ...item, activity: { ...item.activity, status: 'running', presentation: { ...item.activity?.presentation as object, payload: { operation: 'exec', command: 'git status', process_id: 'fixture-process', output: 'Stable terminal output', first_seq: 1, last_seq: 1 } } } }) });
    const runtime = await mountFixture(fixture);
    // Visibility drives the live process reader. Keep both the file selection
    // and the terminal visible while the ten disclosures change height.
    await page.viewport(1280, 2500);
    runtime.style.height = '2360px';
    onTestFinished(() => page.viewport(1280, 900));
    for (const button of runtime.querySelectorAll<HTMLButtonElement>('.flower-tool-sequence-toggle[aria-expanded="false"]')) button.click();
    await waitFor(() => runtime.querySelectorAll('[data-flower-activity-item-id]').length === 11);
    // Open the live terminal last. Expanding its neighbors can move it out of
    // view and legitimately stop a read before the snapshot test starts.
    const terminal = runtime.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="tool-0"] [data-flower-disclosure-trigger]')!;
    for (const button of runtime.querySelectorAll<HTMLButtonElement>('[data-flower-disclosure-trigger][aria-expanded="false"]')) {
      if (button !== terminal) button.click();
    }
    await expect.poll(() => runtime.querySelectorAll('.flower-activity-inline-details[data-state="open"]').length, { timeout: 5000 }).toBe(9);
    terminal.scrollIntoView({ block: 'center' });
    await userEvent.click(terminal);
    await expect.poll(() => runtime.querySelectorAll('.flower-activity-inline-details[data-state="open"]').length, { timeout: 5000 }).toBe(10);
    const roots = [...runtime.querySelectorAll('.flower-activity-inline-details')];
    for (const selector of ['.flower-activity-terminal-output', '.flower-activity-file-read', '.flower-activity-structured-rows', '.flower-activity-todo-list', '.flower-activity-web-panel', '.flower-activity-file-diff-file', '.flower-activity-inline-detail-line', '.flower-activity-error-panel', '.flower-activity-question-panel', '.flower-activity-subagents-panel', '.flower-activity-web-fetch-panel']) expect(runtime.querySelector(selector), selector).not.toBeNull();
    const button = runtime.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="tool-1"] .flower-activity-file-actions button')!;
    const bounds = terminal.getBoundingClientRect();
    expect(bounds.top).toBeGreaterThan(0);
    expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
    await waitFor(() => fixture.calls.terminal === 1);
    button.focus({ preventScroll: true });
    const code = runtime.querySelector('.flower-activity-file-read-content code')!.firstChild!;
    const range = document.createRange(); range.setStart(code, 0); range.setEnd(code, 14);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
    const selectedText = window.getSelection()!.toString();
    const records: MutationRecord[] = []; const observer = new MutationObserver((values) => records.push(...values));
    roots.forEach((root) => observer.observe(root, { childList: true, subtree: true }));
    const animation = vi.spyOn(Element.prototype, 'animate');
    const OriginalResizeObserver = window.ResizeObserver;
    let observerStarts = 0;
    vi.stubGlobal('ResizeObserver', class extends OriginalResizeObserver {
      constructor(callback: ResizeObserverCallback) { super(callback); observerStarts += 1; }
    });
    onTestFinished(() => { vi.unstubAllGlobals(); animation.mockRestore(); observer.disconnect(); window.getSelection()?.removeAllRanges(); });
    expect(fixture.calls.terminal).toBe(1);
    const requests = { ...fixture.calls };
    await unrelatedUpdates(fixture);
    // A burst of 300 complete baselines yields between commits; interaction stays live.
    await waitFor(() => runtime.textContent?.includes('Unrelated stream update 299') === true, 5000);
    records.push(...observer.takeRecords()); observer.disconnect();
    expect(records).toHaveLength(0);
    expect([...runtime.querySelectorAll('.flower-activity-inline-details')]).toEqual(roots);
    expect(document.activeElement).toBe(button);
    expect(window.getSelection()!.toString()).toBe(selectedText);
    expect(fixture.calls).toEqual(requests);
    expect(animation).not.toHaveBeenCalled(); animation.mockRestore();
    expect(observerStarts).toBe(0); vi.unstubAllGlobals();
    window.getSelection()!.removeAllRanges();
    const latest = fixture.current();
    fixture.replace({ ...latest, view_version: latest.view_version + 1, items: latest.items?.map((item) => item.id !== 'tool-1' ? item : { ...item, activity: { ...item.activity, presentation: { ...item.activity?.presentation as object, payload: { operation: 'read', content: 'Changed file content', line_count: 1, total_lines: 1 } } } }) });
    await waitFor(() => runtime.textContent?.includes('Changed file content') === true);
    expect(button.isConnected).toBe(true);
    button.click(); expect(fixture.calls.preview).toBe(1);
  });

  it('executes one native queue click during 300 snapshots and transfers focus after real deletion', async () => {
    const fixture = streamingFixture(8, 0);
    const runtime = await mountFixture(fixture);
    const first = runtime.querySelector<HTMLElement>('[data-flower-queued-turn-dock-id="queued-first"]')!;
    const button = first.querySelector<HTMLButtonElement>('[data-flower-queued-turn-delete]')!;
    let updating: Promise<void> | undefined;
    button.addEventListener('pointerdown', () => { updating = unrelatedUpdates(fixture); }, { once: true });
    await userEvent.click(button, { delay: 160 }); await updating;
    await waitFor(() => !first.isConnected);
    expect(fixture.calls.delete).toBe(1);
    expect(runtime.querySelector('[data-flower-queued-turn-dock-id="queued-second"]')?.contains(document.activeElement)).toBe(true);
    runtime.querySelector<HTMLButtonElement>('[data-flower-queued-turn-delete]')!.click();
    await waitFor(() => runtime.querySelectorAll('[data-flower-queued-turn-dock-id]').length === 0);
    await waitFor(() => document.activeElement?.tagName === 'TEXTAREA');
  });

  it.each(['approval', 'input', 'subagents'] as const)('preserves %s controls and applies real semantic changes', async (mode) => {
    const fixture = streamingFixture(8, 0);
    const current = fixture.current();
    const request = inputRequest({ prompt_id: 'question-stability', tool_id: 'ask-tool', questions: [{ id: 'channel', header: 'Channel', question: 'Choose a channel', response_mode: 'select_or_write', choices: [{ choice_id: 'stable', value: 'stable', label: 'Stable', kind: 'select' }, { choice_id: 'beta', value: 'beta', label: 'Beta', kind: 'select' }], write_label: 'Custom' }] });
    if (mode !== 'subagents') fixture.replace({ ...current, interactions: [{ id: mode === 'input' ? request.prompt_id : 'approval-stability', turn_id: current.turn_id!, run_id: current.run_id!, kind: mode === 'input' ? 'input' : 'approval', ...(mode === 'input' ? { input: { summary: 'Choose a channel', questions: [{ id: 'channel', prompt: 'Choose a channel', kind: 'select_or_write', options: ['Stable', 'Beta'], write_label: 'Custom' }] } } : { approval: { label: 'Inspect directory', command: 'ls', tool_name: 'terminal_exec', tool_call_id: 'approve-tool' } }) }] });
    const runtime = await mountFixture(fixture);
    if (mode === 'subagents') {
      const summary = subagentSummary({ parent_thread_id: fixture.thread.thread_id, thread_id: 'child-stability', status: 'completed' });
      fixture.emit({ schema_version: 3, kind: 'thread.batch', thread_id: fixture.thread.thread_id, child_change: { thread_id: summary.thread_id, summary, count: 1 } });
      await openThreadStatus(runtime);
      await waitFor(() => Boolean(runtime.querySelector('[data-flower-subagent-row]')));
    }
    const selector = mode === 'approval' ? '[data-flower-bottom-mode="approval"]' : mode === 'input' ? '[data-flower-bottom-mode="input_request"]' : '.flower-status-subagents';
    await waitFor(() => Boolean(document.querySelector(selector)));
    const panel = document.querySelector(selector)!;
    if (mode === 'input') {
      await vi.waitFor(() => expect(panel.querySelector('[data-flower-input-answer-kind="custom"]')).not.toBeNull(), { timeout: 5000 });
      panel.querySelector<HTMLButtonElement>('[data-flower-input-answer-kind="custom"]')!.click();
    }
    const input = panel.querySelector<HTMLTextAreaElement>('textarea');
    if (input) { input.value = 'Keep this answer'; input.dispatchEvent(new InputEvent('input', { bubbles: true })); }
    // The approval header also contains a hidden inspect placeholder. Focus
    // the real decision control whose stability this scenario exercises.
    const button = panel.querySelector<HTMLButtonElement>(mode === 'approval'
      ? '.flower-composer-approval-decision:not(:disabled)'
      : 'button:not(:disabled)')!;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    button.focus();
    expect(document.activeElement).toBe(button);
    const nodes = [...panel.querySelectorAll('button, input, textarea')];
    const records: MutationRecord[] = []; const observer = new MutationObserver((values) => records.push(...values)); observer.observe(panel, { childList: true, subtree: true });
    await unrelatedUpdates(fixture); // A burst of 300 complete baselines yields between commits; interaction stays live.
    await waitFor(() => runtime.textContent?.includes('Unrelated stream update 299') === true, 5000);
    records.push(...observer.takeRecords()); observer.disconnect();
    expect(records).toHaveLength(0);
    expect([...panel.querySelectorAll('button, input, textarea')]).toEqual(nodes);
    expect(document.activeElement).toBe(button);
    if (input) expect(input.value).toBe('Keep this answer');
    const latest = fixture.current();
    if (mode === 'input') {
      fixture.replace({ ...latest, view_version: latest.view_version + 1, interactions: latest.interactions?.map((interaction) => ({ ...interaction, input: { ...interaction.input!, questions: interaction.input!.questions.map((question) => ({ ...question, prompt: 'Updated channel prompt' })) } })) });
      await waitFor(() => panel.textContent?.includes('Updated channel prompt') === true);
      expect(button.isConnected).toBe(true); if (input) expect(input.value).toBe('Keep this answer');
    } else if (mode === 'approval') {
      fixture.replace({ ...latest, view_version: latest.view_version + 1, interactions: [] });
      await waitFor(() => !runtime.querySelector('[data-flower-bottom-mode="approval"]'));
      await waitFor(() => document.activeElement?.tagName === 'TEXTAREA');
    }
  });
});

it.each([390, 1280])('keeps recovery controls usable during a model pause at %s px', async (width) => {
  await page.viewport(width, 900);
  onTestFinished(() => page.viewport(1280, 900));
  const fixture = streamingFixture(8, 0);
  const base = fixture.current();
  const sampledAt = Date.now();
  const request = { logical_request_id: 'stalled-request', attempt_id: 'stalled-attempt', attempt_epoch: 1,
    started_at: new Date(sampledAt - 20000).toISOString(), first_output_at: new Date(sampledAt - 19000).toISOString(),
    last_progress_at: new Date(sampledAt - 16000).toISOString(), estimated_output_tokens: 42 };
  fixture.replace({ ...base, view_version: 2, queue: [], sampled_at_ms: sampledAt, run_progress: { phase: 'streaming', request } });
  const retry = vi.fn(async () => undefined);
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), ...fixture.adapter, retryThread: retry },
    { focusThreadRequest: { request_id: 'focus-paused', thread_id: fixture.thread.thread_id } });
  runtime.style.height = '780px';
  await waitFor(() => runtime.querySelector('.flower-model-status-text')?.textContent?.includes('Waiting for model to continue') === true);
  expect(runtime.querySelector('.flower-model-status-metric')?.textContent).toContain('42 tokens');
  expect(runtime.querySelector<HTMLButtonElement>('[data-flower-primary-action="stop"]')?.disabled).toBe(false);
  if (width < 600) {
    const navigation = runtime.querySelector<HTMLButtonElement>('.flower-mobile-navigation-button')!;
    await userEvent.click(navigation);
    await waitFor(() => navigation.getAttribute('aria-expanded') === 'true');
    const selection = document.querySelector<HTMLButtonElement>(`.flower-mobile-thread-drawer [data-thread-id="${fixture.thread.thread_id}"] button`)!;
    expect(selection.disabled).toBe(false);
    await userEvent.click(selection);
    await waitFor(() => navigation.getAttribute('aria-expanded') === 'false');
  } else {
    expect(runtime.querySelector<HTMLButtonElement>(`[data-thread-id="${fixture.thread.thread_id}"] button`)?.disabled).toBe(false);
  }
  const indicator = runtime.querySelector('.flower-model-status-indicator')!;
  expect(indicator.scrollWidth).toBeLessThanOrEqual(indicator.clientWidth + 1);
  fixture.replace({ ...fixture.current(), view_version: 3, activity: 'idle', last_outcome: 'failed', run_progress: null, tool_call_previews: [],
    error: 'The model request timed out.', run_error_code: 'provider_request_timeout' });
  await waitFor(() => !!runtime.querySelector('.flower-run-error'));
  const details = await openReplyDetails(runtime);
  expect(details.textContent).toContain('The model request timed out.');
  await closeReplyDetails();
  expect(runtime.querySelector('.flower-model-status-indicator')).toBeNull();
  const notice = runtime.querySelector('.flower-run-error')!;
  const buttons = [...notice.querySelectorAll<HTMLButtonElement>('button')];
  expect(buttons.some(button => button.textContent?.includes('Configure') && !button.disabled)).toBe(true);
  const retryButton = buttons.find(button => button.textContent?.includes('Retry reply'));
  expect(retryButton?.disabled).toBe(false);
  retryButton!.click();
  await waitFor(() => retry.mock.calls.length === 1);
  expect(runtime.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(false);
});
