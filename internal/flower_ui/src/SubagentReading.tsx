import { Show, createUniqueId, onCleanup, untrack, type JSX } from 'solid-js';
import { ChevronDown } from '@floegence/floe-webapp-core/icons';
import { createFlowerActivityDisclosureMotion } from './activityDisclosure';
import type { FlowerSubagentsCopy } from './copy';
import { FlowerMessageTime } from './FlowerMessageTime';
import type { FlowerScrollTailController } from './flowerScrollTail';

type TaskProps = Readonly<{
  enabled: boolean;
  copy: FlowerSubagentsCopy;
  description: string;
  preview: string;
  originalLabel: string;
  timestamp: number;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  scroll: FlowerScrollTailController;
  children: JSX.Element;
}>;

export function SubagentTask(props: TaskProps) {
  return <Show when={props.enabled} fallback={props.children}>
    <Assignment {...props} />
  </Show>;
}

function ReadingHeading(props: { kind: 'task' | 'report'; label: string; timestamp: number; children?: JSX.Element }) {
  return <div class="flower-subagent-reading-heading" classList={{ 'flower-subagent-report': props.kind === 'report' }}>
    <h3>
      <span class="flower-subagent-step-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          {props.kind === 'task' ? <>
            <path d="M8 4.5H7A3 3 0 0 0 4 7.5V18a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7.5a3 3 0 0 0-3-3h-1" />
            <rect x="8" y="2.5" width="8" height="4.5" rx="1.75" fill="currentColor" fill-opacity=".2" />
            <path d="M8.5 11.5h7m-7 4H13" />
          </> : <>
            <path d="M12 4H8a5 5 0 0 0-5 5v5a5 5 0 0 0 3 4.58V22l5-3h5a5 5 0 0 0 5-5v-3" />
            <path d="M7.5 10H13m-5.5 4H16" />
            <path d="M18.5 1.5Q19 5 22.5 5.5 19 6 18.5 9.5 18 6 14.5 5.5 18 5 18.5 1.5Z" fill="currentColor" stroke-width="1.25" />
          </>}
        </svg>
      </span>
      <span>{props.label}</span>
    </h3>
    <FlowerMessageTime timestamp={props.timestamp} />
    {props.children}
  </div>;
}

function Assignment(props: TaskProps) {
  let trigger!: HTMLButtonElement;
  const bodyID = createUniqueId();
  const motion = createFlowerActivityDisclosureMotion(() => props.expanded, {
    initialOpen: untrack(() => props.expanded),
    adaptive: true,
    reducedMotion: () => props.scroll.isPreparing() || props.scroll.reducedMotionPreferred(),
    onLayoutFrame: props.scroll.measureAfterLayout,
    onMotionEnd: () => props.scroll.finishDisclosure(trigger),
  });
  onCleanup(() => props.scroll.releaseDisclosure(trigger));
  return <section class="flower-subagent-assignment">
    <ReadingHeading kind="task" label={props.copy.detailTask} timestamp={props.timestamp}>
      <button type="button" class="flower-subagent-original" ref={trigger} data-flower-disclosure-trigger
        aria-expanded={props.expanded} aria-controls={bodyID} onClick={() => {
          props.scroll.activateDisclosure(trigger);
          props.onExpandedChange(!props.expanded);
        }}>
        {props.expanded ? props.copy.detailCollapse : props.originalLabel}
        <ChevronDown class="size-3.5" aria-hidden="true" />
      </button>
    </ReadingHeading>
    <Show when={props.description || (!props.expanded && props.preview)}>{brief =>
      <p class="flower-subagent-brief" title={props.description || undefined} data-expanded={props.expanded}>{brief()}</p>}
    </Show>
    <div class="flower-subagent-original-viewport" ref={motion.bindViewport} id={bodyID} inert={!props.expanded}
      data-state={motion.state()} style={{ height: motion.height() }}>
      <Show when={motion.mounted()}>
        <div ref={motion.bindContent} class="flower-subagent-original-body">{props.children}</div>
      </Show>
    </div>
  </section>;
}

export function SubagentReportHeading(props: { label: string; timestamp: number }) {
  return <ReadingHeading kind="report" label={props.label} timestamp={props.timestamp} />;
}
