import { Show, createUniqueId, onCleanup, untrack, type JSX } from 'solid-js';
import { Check, ChevronDown, FileText } from '@floegence/floe-webapp-core/icons';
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
    <div class="flower-subagent-reading-heading">
      <FileText class="flower-subagent-step-icon" aria-hidden="true" />
      <h3>{props.copy.detailTask}</h3>
      <FlowerMessageTime timestamp={props.timestamp} />
      <button type="button" class="flower-subagent-original" ref={trigger} data-flower-disclosure-trigger
        aria-expanded={props.expanded} aria-controls={bodyID} onClick={() => {
          props.scroll.activateDisclosure(trigger);
          props.onExpandedChange(!props.expanded);
        }}>
        {props.expanded ? props.copy.detailCollapse : props.originalLabel}
        <ChevronDown class="size-3.5" aria-hidden="true" />
      </button>
    </div>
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
  return <div class="flower-subagent-reading-heading flower-subagent-report">
    <span class="flower-subagent-step-icon"><Check class="size-3" aria-hidden="true" /></span>
    <h3>{props.label}</h3>
    <FlowerMessageTime timestamp={props.timestamp} />
  </div>;
}
