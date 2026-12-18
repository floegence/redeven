import { Popover } from '@floegence/floe-webapp-core/ui';
import type { Component } from 'solid-js';
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';

import { rediProgressScene, type RediScene } from '../icons/rediScene';
import { createFlowerMotionState } from '../flowerMotionPreference';
import { createRediBodyScene } from '../icons/rediMotion';
import { RediIcon } from '../icons/RediIcon';
import '../icons/redi-progress.css';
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
  scene?: RediScene;
  onStallChange?: (stalled: boolean) => void;
  label: string;
  compactionCopy?: FlowerSurfaceCopy['chat']['compactionDivider'];
  outputCopy?: FlowerSurfaceCopy['chat']['outputProgress'];
}>;

const summaryGestures = {
  preparing: 'working', requesting: 'sync', waiting: 'wait', generating: 'compact',
  retrying: 'retry', validating: 'search', installing: 'finish',
} as const satisfies Record<FlowerCompactionProgress['phase'], RediScene>;

function ProgressRedi(props: { scene: RediScene; phase?: FlowerCompactionProgress['phase'] }) {
  // Token estimates must never restart the handoff timer.
  const summary = createMemo(() => props.scene === 'compact' && props.phase ? summaryGestures[props.phase] : null);
  const gesture = createMemo(() => summary() ?? props.scene);
  const mode = createFlowerMotionState();
  // Finish the tap across brief writes between calls. Summary checks share
  // the search gesture but always follow the reported phase immediately.
  const body = createRediBodyScene(gesture, mode, previous =>
    !summary() && (previous === 'tool' || previous === 'search') ? 240 : 0);
  return <RediIcon size={16} scene={props.scene} progressMotion={body()}
    still={mode() === 'still'} class="flower-model-status-redi-icon" />;
}

function retryReason(labels: FlowerSurfaceCopy['chat']['compactionDivider'], reason?: string): string {
  switch (reason) {
    case 'stream_interrupted': return labels.summaryInterrupted;
    case 'timeout': return labels.summaryTimeout;
    case 'rate_limit': return labels.summaryLimited;
    case 'transient': return labels.summaryUnavailable;
    case 'invalid_checkpoint': return labels.summaryInvalid;
    case 'provider_truncated':
    case 'over_budget': return labels.summaryOutputLimit;
    default: return '';
  }
}

export const FlowerProgressIndicator: Component<FlowerProgressIndicatorProps> = (props) => {
  const runID = () => trimString(props.progress?.runID) || null;

  const [elapsedSeconds, setElapsedSeconds] = createSignal<number | null>(null);
  const waiting = createMemo(() => props.progress?.kind === 'waiting_response'
    && props.progress.request != null && !props.progress.request.first_output_at);
  const streaming = createMemo(() => !!props.progress?.request?.first_output_at
    && (props.progress.kind === 'streaming' || props.progress.kind === 'thinking' || props.progress.kind === 'waiting_response'));
  const stalledSeconds = () => streaming() ? elapsedSeconds() : null;
  const stalled = createMemo(() => stalledSeconds() !== null);
  createEffect(() => props.onStallChange?.(stalled()));
  onCleanup(() => props.onStallChange?.(false));
  const scene = (): RediScene => {
    if (stalled()) return 'wait';
    if (!props.progress && props.delivery) return props.delivery === 'sending' ? 'send' : 'sync';
    return props.scene ?? rediProgressScene(props.progress);
  };
  const label = () => stalledSeconds() !== null && props.outputCopy
    ? props.outputCopy.waitingForContinuation : props.label.replace(/(?:\.{3}|…+)$/u, '');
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
    if (progress?.kind === 'compacting' && props.compactionCopy) {
      const seconds = elapsedSeconds();
      return seconds === null ? null : { label: props.compactionCopy.summaryElapsed(seconds) };
    }
    if (waiting() || progress?.kind === 'compacting') {
      const seconds = elapsedSeconds();
      return seconds === null ? null : { label: props.outputCopy.elapsed(seconds) };
    }
    if (!request?.first_output_at || (!streaming() && progress?.kind !== 'finalizing')) return null;
    const seconds = stalledSeconds();
    const tokens = props.outputCopy.tokens(request.estimated_output_tokens);
    return { label: seconds === null ? tokens : `${tokens} · ${props.outputCopy.elapsed(seconds)}`, title: props.outputCopy.outputTooltip };
  });

  const summary = () => props.progress?.kind === 'compacting' ? props.progress.compaction : undefined;
  const details = createMemo(() => {
    const progress = summary();
    const labels = props.compactionCopy;
    if (!progress || !labels) return [];
    return [
      progress.batch && progress.batch > 1 ? labels.batch(progress.batch) : '',
      progress.first_text_ms ? labels.summaryFirstText(Math.ceil(progress.first_text_ms / 100) / 10) : '',
      progress.retries ? [labels.summaryRetries(progress.retries), retryReason(labels, progress.retry_reason)].filter(Boolean).join(' · ') : '',
    ].filter(Boolean);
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
          <span class="flower-model-status-redi" aria-hidden="true">
            <ProgressRedi scene={scene()} phase={summary()?.phase} />
          </span>
          <span class="flower-model-status-text" data-floe-progress-shimmer="text" role="status" aria-live="polite" aria-atomic="true">
            {label()}
            <Show when={!metric() && props.progress?.kind !== 'awaiting_confirmation'}>
              <span class="flower-model-status-dots" aria-hidden="true">...</span>
            </Show>
          </span>
          <Show when={metric()}>
            {(value) => <Show when={details().length > 0 && props.compactionCopy} fallback={
              <span class="flower-model-status-metric" title={value().title} aria-live="off">
                <span aria-hidden="true">· </span>{value().label}
              </span>
            }>{(labels) => (
              <Popover placement="top-start" ariaLabel={labels().summaryDetails} width={248}
                trigger={bindings => <button {...bindings} type="button" class="flower-model-status-metric flower-summary-clock"
                  aria-live="off" aria-label={[labels().summaryDetails, value().label].join(' · ')}>
                  <span aria-hidden="true">· </span>{value().label}
                </button>}>
                <div class="flower-summary-details">
                  <strong>{label()}</strong>
                  <span>{value().label}</span>
                  <For each={details()}>{line => <span>{line}</span>}</For>
                </div>
              </Popover>
            )}</Show>}
          </Show>
        </div>
      )}
    </Show>
  );
};
