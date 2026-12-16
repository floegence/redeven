import { Show, createEffect, createMemo, createSignal, onCleanup, useContext, type Accessor } from 'solid-js';
import { ChevronRight, Layers } from '@floegence/floe-webapp-core/icons';
import type { FlowerThreadStatus } from './contracts/flowerSurfaceContracts';
import type { FlowerTurnProcessCopy } from './copy';
import { flowerDurationParts, type FlowerTurnProcess } from './flowerTurnPresentation';
import { flowerTurnElapsedMS, type FlowerTurnClockSample } from './flowerTurnClock';
import { bindFlowerFoldSpace } from './flowerFoldMotion';
import { bindFlowerHeading } from './flowerHeadingFocus';
import { FlowerSubagentReading, FlowerFailureShortcut, FlowerFoldStats, flowerFoldText } from './FlowerFoldStats';

export function FlowerTurnHeader(props: Readonly<{
  group: FlowerTurnProcess;
  status?: FlowerThreadStatus;
  sample?: FlowerTurnClockSample;
  tick: Accessor<number>;
  visible: Accessor<boolean>;
  connected: Accessor<boolean>;
  animate: Accessor<boolean>;
  inserted?: boolean;
  reducedMotion: Accessor<boolean>;
  viewport: () => HTMLElement | undefined;
  toggleable: boolean;
  expanded: boolean;
  controls: string;
  copy: FlowerTurnProcessCopy;
  errorStatusLabel?: string;
  onToggle: (button: HTMLButtonElement) => void;
}>) {
  let header!: HTMLDivElement;
  let toggle!: HTMLButtonElement;
  const child = useContext(FlowerSubagentReading);
  const [onScreen, setOnScreen] = createSignal(false);
  const terminal = createMemo(() => Boolean(props.group.turn?.outcome && props.group.turn?.ended_at));
  createEffect(() => {
    if (terminal() || !props.visible()) { setOnScreen(false); return; }
    const observer = new IntersectionObserver(records => setOnScreen(records[0].isIntersecting), { root: props.viewport() });
    observer.observe(header);
    onCleanup(() => observer.disconnect());
  });
  const duration = (ms: number) => {
    const parts = flowerDurationParts(ms);
    return parts.length ? parts.map(part => props.copy[part.unit](part.count)).join(' ') : props.copy.lessThanSecond;
  };
  // Only this text memo subscribes to the shared tick. History, projections and
  // disclosure never observe time. Hidden or settled headers unsubscribe.
  const elapsed = createMemo(() => {
    if (terminal()) return props.group.turn!.elapsed_ms;
    if (!props.status || !props.sample) return undefined;
    if (props.visible() && onScreen() && props.connected()) props.tick();
    return flowerTurnElapsedMS(props.group.turn, props.sample, performance.now());
  });
  const phase = createMemo(() => {
    const outcome = props.group.turn?.outcome;
    if (terminal()) return outcome!;
    if (!props.connected()) return 'reconnecting';
    return props.status === 'waiting_user' || props.status === 'waiting_approval' ? props.status : 'running';
  });
  const status = () => {
    const outcome = phase();
    if (terminal()) return outcome === 'completed' ? props.copy.completed
      : outcome === 'failed' ? props.copy.failedShort : outcome === 'cancelled' ? props.copy.cancelled : props.copy.interruptedShort;
    if (outcome === 'reconnecting') return props.copy.reconnecting;
    return outcome === 'waiting_user' ? props.copy.waitingUser
      : outcome === 'waiting_approval' ? props.copy.waitingApproval : props.copy.inProgress;
  };
  const timeLabel = () => elapsed() === undefined ? '' : terminal() ? props.copy.total(duration(elapsed()!)) : props.copy.elapsed(duration(elapsed()!));
  const fields = createMemo(() => {
    const current = props.group;
    if (!terminal() || !current.countsComplete) return {};
    const detailed = child || current.interleavedInputs || current.toolErrorCount !== undefined;
    return {
      calls: detailed && current.toolCallCount ? props.copy.toolCalls(current.toolCallCount) : '',
      inputs: detailed && current.inputResponseCount ? props.copy.userResponses(current.inputResponseCount) : '',
      failed: !detailed ? '' : current.toolErrorCount !== undefined ? current.toolErrorCount && props.errorStatusLabel ? `${props.errorStatusLabel}: ${current.toolErrorCount}` : '' : current.failedCallCount ? props.copy.failedCalls(current.failedCallCount) : '',
      updates: current.parentEventCount ? props.copy.subtaskUpdates(current.parentEventCount) : '',
    };
  });
  const details = () => flowerFoldText(fields());
  const headerStatus = () => terminal() && (phase() === 'failed' || phase() === 'interrupted') ? '' : status();
  const label = () => [headerStatus(), timeLabel(), details()].filter(Boolean).join(' · ');
  const compact = () => child && phase() === 'completed' && fields().calls;
  const timingDetail = () => terminal() ? props.copy.timingDetail(duration(props.group.turn!.work_duration_ms), duration(props.group.turn!.waiting_ms)) : undefined;
  let text!: HTMLSpanElement;
  // Elapsed clock ticks update the visible value without replaying the heading.
  const finishMotion = bindFlowerHeading(() => text, {
    change: () => terminal() ? label() : phase() === 'reconnecting' ? 'running' : phase(),
    enabled: () => props.animate() && !props.reducedMotion() && props.visible() && props.connected()
      && (phase() === 'running' || phase() === 'completed'),
    arriving: !terminal(), viewport: props.viewport,
  });
  // One JSX owner survives the non-interactive label becoming a native button.
  // Moving this node retains text identity and the active animation.
  const content = <span class="flower-turn-header-label">
    <span ref={text} class="flower-turn-header-text">
      <Show when={!compact()}>
        <span class="flower-turn-header-status" aria-live={terminal() ? 'off' : 'polite'}>{headerStatus()}</span>
        <Show when={timeLabel()}><span class="flower-turn-header-time">{headerStatus() && ' · '}{timeLabel()}</span></Show>
      </Show>
      <Show when={details()}><span class="flower-turn-header-details">{!compact() && (headerStatus() || timeLabel()) && ' · '}<FlowerFoldStats turn fields={fields()} /></span></Show>
    </span>
  </span>;
  return <div ref={node => {
    header = node;
    if (props.inserted) bindFlowerFoldSpace(node, { lines: () => 1, active: () => true, appended: true, expanded: () => props.expanded,
      enabled: () => props.animate() && !props.reducedMotion() && props.visible() && props.connected(), gap: () => [node, 'marginBlockEnd'] });
  }} class="flower-turn-summary" data-flower-turn-header={props.group.turnID}
    onPointerDown={finishMotion} onFocusIn={finishMotion}>
    <Show when={props.toggleable} fallback={<div class="flower-turn-summary-label" title={timingDetail()} aria-description={timingDetail()}>
      {content}
    </div>}>
      <button type="button" ref={toggle} class="flower-turn-summary-button" data-flower-disclosure-trigger
        aria-expanded={props.expanded} aria-controls={props.controls}
        aria-label={(props.expanded ? props.copy.collapse : props.copy.expand) + ': ' + label()}
        title={timingDetail()} aria-description={timingDetail()} onClick={event => props.onToggle(event.currentTarget)}>
        <Show when={compact()}><Layers aria-hidden="true" /></Show>
        {content}<ChevronRight class="flower-turn-summary-chevron" aria-hidden="true" />
      </button>
      <FlowerFailureShortcut label={fields().failed} controls={props.controls} expanded={props.expanded} expand={() => props.onToggle(toggle)} />
    </Show>
  </div>;
}
