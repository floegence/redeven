// @vitest-environment jsdom

import { batch, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { mapFlowerProviderRequestProgress } from '../../../../flower_ui/src/providerRequestProgress';

import {
  FlowerProgressIndicator,
  type FlowerProgressIndicatorState,
} from '../../../../flower_ui/src/chat/FlowerProgressIndicator';

const disposers: Array<() => void> = [];

afterEach(() => {
  while (disposers.length > 0) disposers.pop()?.();
  document.body.replaceChildren();
  vi.useRealTimers();
});

async function flushEffects(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function renderIndicator() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const [progress, setProgress] = createSignal<FlowerProgressIndicatorState | null>({
    kind: 'waiting_response',
    runID: 'run-1',
  });
  const [label, setLabel] = createSignal('Waiting for model response...');
  disposers.push(render(() => (
    <FlowerProgressIndicator progress={progress()} label={label()} outputCopy={DEFAULT_FLOWER_SURFACE_COPY.chat.outputProgress} />
  ), host));
  return { host, setProgress, setLabel };
}

describe('FlowerProgressIndicator', () => {
  it('follows the reported summary phase without changing the live scene or run', () => {
    const { host, setProgress } = renderIndicator();
    const icon = host.querySelector('svg')!;
    const operation = { operation_id: 'op', started_at: '', updated_at: '' };
    for (const [phase, gesture] of [
      ['preparing', 'working'], ['requesting', 'sync'], ['waiting', 'wait'], ['generating', 'compact'],
      ['retrying', 'retry'], ['validating', 'search'], ['installing', 'finish'],
    ] as const) {
      setProgress({ kind: 'compacting', runID: 'run-1', compaction: { ...operation, phase } });
      expect(host.querySelector('svg')).toBe(icon);
      expect(icon.dataset.rediScene).toBe('compact');
      expect(icon.querySelector('[data-redi-motion]')?.getAttribute('data-redi-motion')).toBe(gesture);
    }
  });

  it('times the whole compaction across batches without announcing each second', () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const { host, setProgress, setLabel } = renderIndicator();
    const operation = { operation_id: 'op', started_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:04Z', anchor_monotonic_ms: performance.now() - 4000 };
    setProgress({ kind: 'compacting', runID: 'run-1', compaction: { ...operation, phase: 'waiting', batch: 1 } });
    setLabel('Waiting for summary');
    expect(host.textContent).toContain('4 s');
    vi.advanceTimersByTime(3000);
    setProgress({ kind: 'compacting', runID: 'run-1', compaction: { ...operation, phase: 'generating', batch: 2 } });
    setLabel('Generating summary');
    expect(host.querySelector('[role=status]')?.textContent).toBe('Generating summary');
    expect(host.querySelector('[aria-live=off]')?.textContent).toContain('7 s');
    setProgress({ kind: 'preparing', runID: 'run-1' });
    expect(host.querySelector('[aria-live=off]')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([['streaming', 'write'], ['thinking', 'think']] as const)('lets sustained %s take over from a tool even with frequent token updates', (kind, expected) => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const { host, setProgress } = renderIndicator();
    const pose = () => host.querySelector('[data-redi-motion]')?.getAttribute('data-redi-motion');
    setProgress({ kind: 'tool_execution', runID: 'run-1' });
    const request = mapFlowerProviderRequestProgress({ logical_request_id: 'r', attempt_id: 'a', attempt_epoch: 1,
      started_at: '2026-01-01T00:00:00Z', first_output_at: '2026-01-01T00:00:01Z', estimated_output_tokens: 1 }, Date.parse('2026-01-01T00:00:01Z'));
    for (let tokens = 1; tokens <= 12; tokens++) {
      setProgress({ kind, runID: 'run-1', request: { ...request, estimated_output_tokens: tokens } });
      vi.advanceTimersByTime(25);
      if (tokens === 6) expect(pose()).toBe('tool');
    }
    expect(pose()).toBe(expected);
  });

  it.each(['streaming', 'thinking'] as const)('keeps one clock while %s token updates postpone the stall boundary', kind => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const { host, setProgress } = renderIndicator();
    const schedule = vi.spyOn(globalThis, 'setTimeout');
    try {
      for (let tokens = 1; tokens <= 200; tokens++) {
        vi.advanceTimersByTime(25);
        setProgress({ kind, runID: 'run-1', request: {
          logical_request_id: 'request', attempt_id: 'attempt', attempt_epoch: 1,
          started_at: '2026-01-01T00:00:00Z', first_output_at: '2026-01-01T00:00:01Z',
          estimated_output_tokens: tokens, progress_anchor_monotonic_ms: performance.now(),
        } });
      }
      expect(schedule).toHaveBeenCalledTimes(1);
      expect(host.textContent).toContain('200 tokens');
      vi.advanceTimersByTime(14999);
      expect(host.textContent).not.toContain('Waiting for model to continue');
      vi.advanceTimersByTime(1);
      expect(host.textContent).toContain('15 s');
      expect(host.querySelector('[data-redi-scene="wait"]')).toBeTruthy();
      setProgress(null);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      schedule.mockRestore();
    }
  });

  it('shows elapsed time at exactly three seconds, stops at output, and resets for a new attempt', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const { host, setProgress } = renderIndicator();
    const request = mapFlowerProviderRequestProgress({ logical_request_id: 'request-1', attempt_id: 'attempt-1', attempt_epoch: 1,
      started_at: '2026-01-01T00:00:00Z', estimated_output_tokens: 0 }, Date.parse('2026-01-01T00:00:00Z'));
    setProgress({ kind: 'waiting_response', runID: 'run-1', request });
    await vi.advanceTimersByTimeAsync(2999);
    expect(host.querySelector('.flower-model-status-metric')).toBeNull();
    expect(host.querySelector('.flower-model-status-text')?.textContent).toBe('Waiting for model response...');
    await vi.advanceTimersByTimeAsync(1);
    expect(host.querySelector('.flower-model-status-metric')?.textContent).toContain('3 s');
    expect(host.querySelector('.flower-model-status-text')?.textContent).toBe('Waiting for model response');
    expect(host.querySelector('.flower-model-status-dots')).toBeNull();
    expect(host.querySelector('.flower-model-status-text')?.getAttribute('data-floe-progress-shimmer')).toBe('text');
    await vi.advanceTimersByTimeAsync(2000);
    expect(host.querySelector('.flower-model-status-metric')?.textContent).toContain('5 s');
    const indicator = host.querySelector('.flower-model-status-indicator');
    setProgress({ kind: 'streaming', runID: 'run-1', request: { ...request, first_output_at: '2026-01-01T00:00:05Z', estimated_output_tokens: 128 } });
    await flushEffects();
    expect(host.querySelector('.flower-model-status-indicator')).toBe(indicator);
    const metric = host.querySelector('.flower-model-status-metric');
    expect(metric?.textContent).toContain('128 tokens');
    expect(host.querySelector('.flower-model-status-text')?.textContent).toBe('Waiting for model response');
    expect(metric?.getAttribute('title')).toContain('Estimated');
    expect(metric?.closest('[aria-live="polite"]')).toBeNull();
    await vi.advanceTimersByTimeAsync(10000);
    expect(metric?.textContent).toContain('128 tokens');
    setProgress({ kind: 'retrying', runID: 'run-1', request });
    expect(host.querySelector('.flower-model-status-metric')).toBeNull();
    expect(host.querySelector('.flower-model-status-text')?.textContent).toBe('Waiting for model response...');
    setProgress({ kind: 'waiting_response', runID: 'run-1', request: { ...request, attempt_id: 'attempt-2', wait_anchor_monotonic_ms: performance.now() } });
    await vi.advanceTimersByTimeAsync(2999);
    expect(host.querySelector('.flower-model-status-metric')).toBeNull();
    expect(host.querySelector('.flower-model-status-text')?.textContent).toBe('Waiting for model response...');
    await vi.advanceTimersByTimeAsync(1);
    expect(host.querySelector('.flower-model-status-metric')?.textContent).toContain('3 s');
  });

  it('keeps the server-sampled waiting age when a cached thread is reopened', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const { host, setProgress } = renderIndicator();
    const request = mapFlowerProviderRequestProgress({ logical_request_id: 'request', attempt_id: 'attempt', attempt_epoch: 1,
      started_at: '2026-01-01T00:00:00Z', estimated_output_tokens: 0 }, Date.parse('2026-01-01T00:00:07Z'));
    setProgress({ kind: 'waiting_response', runID: 'run-1', request });
    expect(host.textContent).toContain('7 s');
    setProgress(null);
    await vi.advanceTimersByTimeAsync(5000);
    setProgress({ kind: 'waiting_response', runID: 'run-1', request });
    expect(host.textContent).toContain('12 s');
    setProgress({ kind: 'tool_execution', runID: 'run-1', request });
    expect(host.querySelector('.flower-model-status-metric')).toBeNull();
  });
  it('renders only canonical run progress', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const [progress, setProgress] = createSignal<FlowerProgressIndicatorState | null>(null);
    disposers.push(render(() => <FlowerProgressIndicator progress={progress()} label="Waiting for model response" />, host));
    expect(host.querySelector('.flower-model-status-indicator')).toBeNull();
    setProgress({ kind: 'preparing', runID: 'run-1' });
    await flushEffects();
    expect(host.querySelector('.flower-model-status-indicator')?.getAttribute('data-flower-progress-run-id')).toBe('run-1');
    setProgress(null);
    await flushEffects();
    expect(host.querySelector('.flower-model-status-indicator')).toBeNull();
  });

  it('keeps Redi, the label and the dots mounted while one run changes phase', async () => {
    const { host, setProgress, setLabel } = renderIndicator();
    await flushEffects();
    const indicator = host.querySelector('.flower-model-status-indicator');
    const flower = indicator?.querySelector('.flower-model-status-redi');
    const eyes = indicator?.querySelector('.redi-glance');
    const text = indicator?.querySelector('.flower-model-status-text');
    const dots = text?.querySelector('.flower-model-status-dots');
    expect(dots?.getAttribute('aria-hidden')).toBe('true');
    expect(text?.getAttribute('data-floe-progress-shimmer')).toBe('text');

    batch(() => {
      setProgress({ kind: 'streaming', runID: 'run-1' });
      setLabel('Thinking…');
    });
    await flushEffects();

    expect(host.querySelector('.flower-model-status-indicator')).toBe(indicator);
    expect(indicator?.querySelector('.flower-model-status-redi')).toBe(flower);
    expect(indicator?.querySelector('.redi-glance')).toBe(eyes);
    expect(indicator?.querySelector('.flower-model-status-text')).toBe(text);
    expect(indicator?.getAttribute('data-flower-progress-kind')).toBe('streaming');
    expect(text?.querySelector('.flower-model-status-dots')).toBe(dots);
    expect(text?.textContent).toBe('Thinking...');
    setProgress({ kind: 'awaiting_confirmation', runID: 'run-1' });
    setLabel('Waiting for confirmation.');
    expect(text?.textContent).toBe('Waiting for confirmation.');
  });

  it('clears when upstream run progress clears', async () => {
    const { host, setProgress } = renderIndicator();
    await flushEffects();

    setProgress(null);
    await flushEffects();

    expect(host.querySelector('.flower-model-status-indicator')).toBeNull();
    expect(host.querySelector('[data-floe-progress-shimmer]')).toBeNull();
  });

  it('remounts only when the real run identity changes', async () => {
    const { host, setProgress } = renderIndicator();
    await flushEffects();
    const firstIndicator = host.querySelector('.flower-model-status-indicator');

    setProgress({ kind: 'preparing', runID: 'run-2' });
    await flushEffects();

    const nextIndicator = host.querySelector('.flower-model-status-indicator');
    expect(nextIndicator).not.toBeNull();
    expect(nextIndicator).not.toBe(firstIndicator);
    expect(nextIndicator?.getAttribute('data-flower-progress-run-id')).toBe('run-2');
  });
});

it('shows a pause after fifteen seconds, retains tokens, and resumes on semantic progress', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  const { host, setProgress } = renderIndicator();
  const raw = { logical_request_id: 'request', attempt_id: 'attempt', attempt_epoch: 1,
    started_at: '2026-01-01T00:00:00Z', first_output_at: '2026-01-01T00:00:01Z', last_progress_at: '2026-01-01T00:00:02Z', estimated_output_tokens: 42 };
  const request = mapFlowerProviderRequestProgress(raw, Date.parse(raw.last_progress_at));
  setProgress({ kind: 'streaming', runID: 'run-1', request });
  await vi.advanceTimersByTimeAsync(14999);
  expect(host.textContent).not.toContain('Waiting for model to continue');
  await vi.advanceTimersByTimeAsync(1);
  expect(host.textContent).toContain('Waiting for model to continue');
  expect(host.textContent).toContain('42 tokens');
  expect(host.textContent).toContain('15 s');
  expect(host.querySelector('[data-redi-scene="wait"]')).toBeTruthy();
  const resumed = mapFlowerProviderRequestProgress({ ...raw, last_progress_at: '2026-01-01T00:00:17Z', estimated_output_tokens: 43 }, Date.parse('2026-01-01T00:00:17Z'), request);
  setProgress({ kind: 'streaming', runID: 'run-1', request: resumed });
  await flushEffects();
  expect(host.textContent).not.toContain('Waiting for model to continue');
  expect(host.textContent).toContain('43 tokens');
  expect(host.querySelector('[data-redi-scene="write"]')).toBeTruthy();
  setProgress({ kind: 'tool_execution', runID: 'run-1', request: resumed });
  await vi.advanceTimersByTimeAsync(30000);
  expect(host.textContent).not.toContain('Waiting for model to continue');
  expect(host.querySelector('.flower-model-status-metric')).toBeNull();
  setProgress(null);
  expect(host.querySelector('.flower-model-status-indicator')).toBeNull();
});

it('keeps transport recovery details out of conversation progress', async () => {
  const { host, setProgress } = renderIndicator();
  const transport = { logical_request_id: 'request', attempt_id: 'attempt-1', attempt_epoch: 1, transport: 'websocket' as const, phase: 'failed' as const, next_transport: 'http_sse' as const, reason: 'connection_lost' };
  setProgress({ kind: 'retrying', runID: 'run-1', transport });
  await flushEffects();
  expect(host.textContent).toBe('Waiting for model response...');
  expect(host.querySelector('[data-flower-transport]')).toBeNull();
  const request = mapFlowerProviderRequestProgress({ logical_request_id: 'request', attempt_id: 'attempt-2', attempt_epoch: 2, started_at: '2026-01-01T00:00:00Z', estimated_output_tokens: 0 }, Date.parse('2026-01-01T00:00:00Z'));
  setProgress({ kind: 'waiting_response', runID: 'run-1', request, transport: { ...transport, attempt_id: 'attempt-2', attempt_epoch: 2, transport: 'http_sse', phase: 'sending' } });
  expect(host.textContent).toBe('Waiting for model response...');
  expect(host.querySelector('[data-flower-transport]')).toBeNull();
  setProgress({ kind: 'streaming', runID: 'run-1', request: { ...request, first_output_at: '2026-01-01T00:00:01Z', estimated_output_tokens: 1 }, transport });
  expect(host.querySelector('[data-flower-transport]')).toBeNull();
  setProgress(null);
  expect(host.querySelector('.flower-model-status-indicator')).toBeNull();
});


it.each([
  ['preparing', 'working'], ['waiting_response', 'wait'], ['streaming', 'working'],
  ['tool_execution', 'tool'], ['retrying', 'retry'], ['finalizing', 'finish'],
  ['awaiting_confirmation', 'confirm'], ['compacting', 'compact'],
])('renders %s without announcing the decorative %s icon', (kind, scene) => {
  const host = document.createElement('div');
  disposers.push(render(() => <FlowerProgressIndicator progress={{ runID: 'one', kind }} label="Working" />, host));
  const icon = host.querySelector('.redeven-redi-icon');
  expect(icon?.getAttribute('data-redi-scene')).toBe(scene);
  expect(icon?.getAttribute('aria-hidden')).toBe('true');
  expect(host.querySelectorAll('[role="status"]')).toHaveLength(1);
});

it('reserves the paper plane and the sync panel for explicit delivery signals', () => {
  const [delivery, setDelivery] = createSignal<'sending' | 'syncing'>('sending');
  const host = document.createElement('div');
  disposers.push(render(() => <FlowerProgressIndicator progress={null} delivery={delivery()} label="Delivering" />, host));
  expect(host.querySelector('[data-redi-scene="send"]')).toBeTruthy();
  setDelivery('syncing');
  expect(host.querySelector('[data-redi-scene="sync"]')).toBeTruthy();
});
