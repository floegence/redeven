import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, onCleanup, Show } from 'solid-js';

import { FlowerIcon } from '../icons/FlowerIcon';
import { trimString } from '../flowerSurfaceModel';
import type { FlowerCompactionProgress, FlowerProviderTransportProgress, FlowerProviderRequestProgress } from '../contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from '../copy';
import { FLOWER_STALL_LABEL_MS, FLOWER_WAIT_LABEL_MS, flowerRequestStallSeconds, flowerRequestWaitSeconds } from '../providerRequestProgress';

export type FlowerProgressIndicatorState = Readonly<{
  kind: string;
  runID: string;
  compaction?: FlowerCompactionProgress;
  request?: FlowerProviderRequestProgress;
  transport?: FlowerProviderTransportProgress;
}>;

export type FlowerProgressIndicatorProps = Readonly<{
  progress: FlowerProgressIndicatorState | null;
  delivery?: 'sending' | 'syncing';
  label: string;
  outputCopy?: FlowerSurfaceCopy['chat']['outputProgress'];
}>;

export const FlowerProgressIndicator: Component<FlowerProgressIndicatorProps> = (props) => {
  const runID = () => trimString(props.progress?.runID) || null;

  const [elapsedSeconds, setElapsedSeconds] = createSignal<number | null>(null);
  const waiting = createMemo(() => props.progress?.kind === 'waiting_response'
    && props.progress.request != null && !props.progress.request.first_output_at);
  const streaming = createMemo(() => !!props.progress?.request?.first_output_at
    && (props.progress.kind === 'streaming' || props.progress.kind === 'waiting_response'));
  const stalledSeconds = () => streaming() ? elapsedSeconds() : null;
  const label = () => stalledSeconds() !== null && props.outputCopy
    ? props.outputCopy.waitingForContinuation : props.label.replace(/\.\.\.$/, '');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dueAt = Infinity;
  const clearClock = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    dueAt = Infinity;
  };
  const refreshClock = () => {
    const request = props.progress?.request;
    const compacting = props.progress?.kind === 'compacting';
    const anchor = compacting ? props.progress?.compaction?.anchor_monotonic_ms
      : waiting() ? request?.wait_anchor_monotonic_ms : streaming() ? request?.progress_anchor_monotonic_ms : undefined;
    if (anchor === undefined) {
      clearClock();
      setElapsedSeconds(null);
      return;
    }
    const now = performance.now();
    const seconds = compacting ? Math.max(0, Math.floor((now - anchor) / 1000))
      : waiting() ? flowerRequestWaitSeconds(request, now) : flowerRequestStallSeconds(request, now);
    setElapsedSeconds(seconds);
    const next = anchor + (seconds === null ? (waiting() ? FLOWER_WAIT_LABEL_MS : FLOWER_STALL_LABEL_MS) : (seconds + 1) * 1000);
    if (dueAt <= next) return;
    clearClock();
    dueAt = next;
    timer = setTimeout(() => {
      timer = undefined;
      dueAt = Infinity;
      refreshClock();
    }, Math.ceil(next - now));
  };
  createEffect(refreshClock);
  onCleanup(clearClock);
  const metric = createMemo(() => {
    const progress = props.progress;
    const request = progress?.request;
    if (!props.outputCopy) return null;
    if (waiting() || progress?.kind === 'compacting') {
      const seconds = elapsedSeconds();
      return seconds === null ? null : { label: props.outputCopy.elapsed(seconds) };
    }
    if (!request?.first_output_at || (!streaming() && progress?.kind !== 'finalizing')) return null;
    const seconds = stalledSeconds();
    const tokens = props.outputCopy.tokens(request.estimated_output_tokens);
    return { label: seconds === null ? tokens : `${tokens} · ${props.outputCopy.elapsed(seconds)}`, title: props.outputCopy.outputTooltip };
  });

  return (
    <Show keyed when={runID() ?? props.delivery}>
      {(_identity) => (
        <div
          class="flower-model-status-indicator"
          data-flower-progress-kind={props.progress?.kind ?? props.delivery}
          data-flower-compaction-phase={props.progress?.compaction?.phase}
          data-flower-progress-run-id={runID() ?? undefined}
        >
          <span class="flower-model-status-flower" aria-hidden="true">
            <FlowerIcon class="flower-model-status-flower-icon" />
          </span>
          <span class="flower-model-status-text" data-floe-progress-shimmer="text" role="status" aria-live="polite" aria-atomic="true">
            {label()}
            <Show when={!metric()}>
              <span class="flower-model-status-dots" aria-hidden="true">...</span>
            </Show>
          </span>
          <Show when={metric()}>
            {(value) => <span class="flower-model-status-metric" title={value().title} aria-live="off">
              <span aria-hidden="true">· </span>{value().label}
            </span>}
          </Show>
        </div>
      )}
    </Show>
  );
};
