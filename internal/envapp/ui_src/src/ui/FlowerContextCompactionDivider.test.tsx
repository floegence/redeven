// @vitest-environment jsdom
import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { FlowerContextCompactionDivider } from '../../../../flower_ui/src/chat/FlowerContextCompactionDivider';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';

let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); dispose = undefined; document.body.replaceChildren(); });

const threshold = {
  trigger: 'pre_request', reason: 'threshold',
  decision: { pressure: { compaction_needed: true, projected_input_tokens: 291778, threshold_tokens: 290430 } },
};
const thresholdLabel = DEFAULT_FLOWER_SURFACE_COPY.chat.compactionDivider.threshold('291.8k', '290.4k');

it('shows the trigger projection and dismisses by keyboard, outside pointer and focus', () => {
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FlowerContextCompactionDivider copy={DEFAULT_FLOWER_SURFACE_COPY} decoration={{
    decoration_id: 'context-compaction:one', kind: 'context_compaction', ordinal: 0,
    anchor: { target_kind: 'message', message_id: 'message-1', edge: 'after' },
    compaction: { ...threshold, operation_id: 'one', turn_id: 'turn-1', canonical_ordinal: 1, phase: 'complete', status: 'compacted', tokens_before: 316799, tokens_after_estimate: 18470, updated_at_ms: 1 },
  }} />, host);
  const trigger = host.querySelector<HTMLElement>('[role="button"]')!;
  trigger.focus();
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')?.textContent).toBe(thresholdLabel);
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).not.toBeNull();
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).toBeNull();
  trigger.click();
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).not.toBeNull();
  const outside = document.createElement('button'); document.body.append(outside); outside.focus();
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).toBeNull();
  expect(document.activeElement).toBe(outside);
});

it('closes the floating detail when hidden and can reopen after disclosure', () => {
  const host = document.createElement('div'); document.body.append(host);
  const [visible, setVisible] = createSignal(true);
  dispose = render(() => <FlowerContextCompactionDivider visible={visible()} copy={DEFAULT_FLOWER_SURFACE_COPY} decoration={{
    decoration_id: 'context-compaction:visible', kind: 'context_compaction', ordinal: 0,
    anchor: { target_kind: 'message', message_id: 'message-1', edge: 'after' },
    compaction: { ...threshold, operation_id: 'visible', turn_id: 'turn-1', canonical_ordinal: 1, phase: 'complete', status: 'compacted', updated_at_ms: 1 },
  }} />, host);
  const trigger = host.querySelector<HTMLElement>('[role="button"]')!;
  trigger.focus();
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).not.toBeNull();
  setVisible(false);
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).toBeNull();
  trigger.click();
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).toBeNull();
  setVisible(true);
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).toBeNull();
  trigger.click();
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).not.toBeNull();
});

it('leaves historical success without trigger evidence as a noninteractive label', () => {
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FlowerContextCompactionDivider copy={DEFAULT_FLOWER_SURFACE_COPY} decoration={{
    decoration_id: 'context-compaction:historical', kind: 'context_compaction', ordinal: 0,
    anchor: { target_kind: 'message', message_id: 'message-1', edge: 'after' },
    compaction: { operation_id: 'historical', turn_id: 'turn-1', canonical_ordinal: 1, phase: 'complete', status: 'compacted', updated_at_ms: 1 },
  }} />, host);
  const trigger = host.querySelector<HTMLElement>('.flower-compaction-divider-pill')!;
  expect(trigger.textContent).toBe('Context compacted');
  expect(trigger.hasAttribute('role')).toBe(false);
  expect(trigger.tabIndex).toBe(-1);
  trigger.click();
  expect(document.querySelector('[role="tooltip"]')).toBeNull();
});

it('keeps failure details and an independent icon retry with a focus tooltip', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const retry = vi.fn();
  dispose = render(() => <FlowerContextCompactionDivider copy={DEFAULT_FLOWER_SURFACE_COPY} onRetry={retry} decoration={{
    decoration_id: 'context-compaction:failed', kind: 'context_compaction', ordinal: 0,
    anchor: { target_kind: 'message', message_id: 'message-1', edge: 'after' },
    compaction: { operation_id: 'failed', turn_id: 'turn-1', canonical_ordinal: 1, phase: 'failed', status: 'failed', error: 'Summary unavailable', updated_at_ms: 1 },
  }} />, host);
  host.querySelector<HTMLElement>('[role="button"]')!.focus();
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')?.textContent).toBe('Summary unavailable');
  const action = host.querySelector<HTMLButtonElement>('button')!;
  expect(action.textContent).toBe('');
  expect(action.getAttribute('aria-label')).toBe(DEFAULT_FLOWER_SURFACE_COPY.chat.compactionDivider.retry);
  action.focus();
  await vi.waitFor(() => expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')?.textContent).toBe(DEFAULT_FLOWER_SURFACE_COPY.chat.compactionDivider.retry));
  action.click();
  expect(retry).toHaveBeenCalledOnce();
});

it('disables duplicate retries while showing pending feedback', () => {
  const host = document.createElement('div'); document.body.append(host);
  const retry = vi.fn();
  const [pending, setPending] = createSignal(false);
  const [blocked, setBlocked] = createSignal(false);
  dispose = render(() => <FlowerContextCompactionDivider copy={DEFAULT_FLOWER_SURFACE_COPY}
    onRetry={retry} retrying={pending()} retryDisabled={blocked()} decoration={{
      decoration_id: 'context-compaction:pending', kind: 'context_compaction', ordinal: 0,
      anchor: { target_kind: 'message', message_id: 'message-1', edge: 'after' },
      compaction: { operation_id: 'pending', turn_id: 'turn-1', canonical_ordinal: 1, phase: 'failed', status: 'failed', error: 'Summary unavailable', updated_at_ms: 1 },
    }} />, host);
  const action = host.querySelector<HTMLButtonElement>('button')!;
  setPending(true);
  expect(action.disabled).toBe(true);
  expect(action.getAttribute('aria-busy')).toBe('true');
  expect(action.textContent).toBe('');
  expect(action.getAttribute('aria-label')).toBe(DEFAULT_FLOWER_SURFACE_COPY.chat.compactionDivider.retrying);
  action.click();
  expect(retry).not.toHaveBeenCalled();
  setPending(false);
  setBlocked(true);
  expect(action.disabled).toBe(true);
  expect(action.hasAttribute('aria-busy')).toBe(false);
  setBlocked(false);
  action.click();
  expect(retry).toHaveBeenCalledOnce();
});

it('keeps keyboard focus on the status when an accepted retry removes its action', () => {
  const host = document.createElement('div'); document.body.append(host);
  const [retryable, setRetryable] = createSignal(true);
  dispose = render(() => <FlowerContextCompactionDivider copy={DEFAULT_FLOWER_SURFACE_COPY}
    onRetry={retryable() ? () => setRetryable(false) : undefined} decoration={{
      decoration_id: 'context-compaction:focus', kind: 'context_compaction', ordinal: 0,
      anchor: { target_kind: 'message', message_id: 'message-1', edge: 'after' },
      compaction: { operation_id: 'focus', turn_id: 'turn-1', canonical_ordinal: 1, phase: 'failed', status: 'failed', updated_at_ms: 1 },
    }} />, host);
  const action = host.querySelector<HTMLButtonElement>('button')!;
  action.focus();
  action.click();
  expect(host.querySelector('button')).toBeNull();
  expect(document.activeElement).toBe(host.querySelector('.flower-compaction-divider-pill'));
});

it('keeps an open trigger explanation stable as message estimates change', () => {
  const host = document.createElement('div'); document.body.append(host);
  const [tokens, setTokens] = createSignal<number | undefined>(20000);
  dispose = render(() => <FlowerContextCompactionDivider copy={DEFAULT_FLOWER_SURFACE_COPY} decoration={{
    decoration_id: 'context-compaction:updated', kind: 'context_compaction', ordinal: 0,
    anchor: { target_kind: 'message', message_id: 'message-1', edge: 'after' },
    compaction: { ...threshold, operation_id: 'updated', turn_id: 'turn-1', canonical_ordinal: 1, phase: 'complete', status: 'compacted', tokens_before: 150000, tokens_after_estimate: tokens(), updated_at_ms: 1 },
  }} />, host);
  const trigger = host.querySelector<HTMLElement>('[role="button"]')!;
  trigger.focus();
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')).not.toBeNull();
  setTokens(undefined);
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')?.textContent).toBe(thresholdLabel);
  expect(trigger.hasAttribute('aria-describedby')).toBe(true);
  expect(trigger.tabIndex).toBe(0);
  setTokens(21000);
  expect(document.querySelector('[role="tooltip"]:not([aria-hidden="true"])')?.textContent).toBe(thresholdLabel);
});
