import { For, Show, createContext, createEffect, createMemo, createSignal, onCleanup, onMount, untrack, useContext, type Accessor, type JSX } from 'solid-js';
import { ChevronRight, Layers } from '@floegence/floe-webapp-core/icons';
import type { FlowerTurnProcessCopy } from './copy';
import type { FlowerToolSequence, FlowerToolSequenceMember } from './flowerToolSequences';
import type { FlowerToolSequenceElement } from './flowerToolSequenceLayout';
import type { createFlowerProcessSubscriptions } from './flowerPresentationSubscriptions';
import type { FlowerTurnDisclosurePolicy } from './flowerTurnPresentation';

export const FlowerToolSequenceContext = createContext<Readonly<{
  standaloneActive: (key: string) => Accessor<boolean | undefined>;
  subscribeProcess: ReturnType<typeof createFlowerProcessSubscriptions>;
  subscribe: (key: string) => Accessor<FlowerToolSequenceMember | undefined>;
  demand: (group: FlowerToolSequence, expanded: boolean) => void;
  expanded: (group: FlowerToolSequence) => boolean;
  toggle: (group: FlowerToolSequence, button: HTMLButtonElement) => void;
  contentID: (key: string) => string;
  copy: Accessor<FlowerTurnProcessCopy>;
  processExpanded: (turnID: string, disclosure: FlowerTurnDisclosurePolicy) => boolean;
  register: (key: string, element: FlowerToolSequenceElement) => () => void;
}>>();

const StaticToolRow = createContext<Accessor<boolean>>(() => false);
export const useStaticFlowerToolRow = () => useContext(StaticToolRow);

function SequenceHeader(props: Readonly<{ group: FlowerToolSequence; expanded: boolean }>) {
  const context = useContext(FlowerToolSequenceContext)!;
  let button!: HTMLButtonElement;
  onCleanup(() => {
    if (document.activeElement !== button) return;
    const node = button.closest('.flower-tool-sequence-node');
    queueMicrotask(() => {
      if (node?.isConnected && document.activeElement === document.body) node.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true });
    });
  });
  const parts = createMemo(() => {
    const group = props.group, copy = context.copy();
    const warning = 'flower-tool-sequence-failures';
    if (!group.countsComplete) return [{ text: copy.continuousTools, style: group.failedCount || group.uncertainCount || group.failedSubagentEventCount ? warning : '' }];
    return [
      { text: group.toolCount && copy.toolCalls(group.toolCount), style: '' },
      { text: group.failedCount && copy.failedCalls(group.failedCount), style: warning },
      { text: group.uncertainCount && `${copy.effectUncertain} · ${group.uncertainCount}`, style: warning },
      { text: group.failedSubagentEventCount && copy.failedSubtaskUpdates(group.failedSubagentEventCount), style: 'flower-tool-sequence-subagent-failures' },
      { text: group.subagentEventCount && copy.subtaskUpdates(group.subagentEventCount), style: 'flower-tool-sequence-subtasks' },
      { text: group.runningCount && copy.runningTools(group.runningCount), style: 'flower-tool-sequence-running' },
    ].filter(part => part.text);
  });
  return <div class="flower-tool-sequence-header"><button ref={button} type="button" class="flower-tool-sequence-toggle" data-flower-disclosure-trigger
    aria-expanded={props.expanded} data-flower-manual-open={props.expanded ? 'true' : undefined}
    aria-controls={props.group.nodeKeys.map(context.contentID).join(' ')}
    aria-label={`${props.expanded ? context.copy().collapseTools : context.copy().expandTools}: ${parts().map(part => part.text).join(' · ')}`}
    onClick={event => context.toggle(props.group, event.currentTarget)}>
    <Show when={props.expanded}><span class="flower-tool-sequence-rail" aria-hidden="true" title={context.copy().collapseTools} /></Show>
    <span class="flower-tool-sequence-summary"><Layers class="flower-tool-sequence-icon" aria-hidden="true" />
      <span class="flower-tool-sequence-label"><For each={parts()}>{part => <span class={part.style}>{part.text}</span>}</For></span>
      <ChevronRight class="flower-tool-sequence-chevron" aria-hidden="true" />
    </span>
  </button></div>;
}

export function FlowerToolSequenceNode(props: Readonly<{ nodeKey: string; children: JSX.Element }>) {
  const context = useContext(FlowerToolSequenceContext);
  const subscription = createMemo(() => context?.subscribe(props.nodeKey));
  const member = createMemo(() => subscription()?.());
  const parent = createMemo(() => { const key = member()?.group.entryKeys[0]; return key ? context?.subscribeProcess(key) : undefined; });
  const expanded = createMemo(() => !member() || context!.expanded(member()!.group));
  const standalone = createMemo(() => context?.standaloneActive(props.nodeKey));
  const singleActive = createMemo(() => !expanded() && member()?.group.singleActiveTool === true);
  const staticTool = () => singleActive() && member()?.active === true || Boolean(standalone()?.());
  const visible = createMemo(() => expanded() || member()?.active === true);
  const [mounted, setMounted] = createSignal(untrack(visible));
  let slot!: HTMLDivElement, node!: HTMLDivElement, body!: HTMLDivElement;
  createEffect(() => { if (visible()) setMounted(true); });
  createEffect(() => {
    const value = member();
    if (!value?.first || !expanded()) return;
    const process = parent()?.();
    if (process && !context!.processExpanded(process.turnID, process.disclosure)) return;
    context!.demand(value.group, true);
    onCleanup(() => context!.demand(value.group, false));
  });
  onMount(() => { const unregister = context?.register(props.nodeKey, { node, slot, body }); onCleanup(() => unregister?.()); });
  return <div class="flower-tool-sequence-slot" data-flower-sequence-owner={member()?.group.key} ref={slot}>
    <div class="flower-tool-sequence-node" ref={node} data-flower-tool-row-identity={props.nodeKey}
      classList={{ 'flower-activity-inline': Boolean(member()) }} data-flower-sequence={member()?.group.key}
      data-flower-sequence-start={member() && String(member()!.first)} data-flower-sequence-end={member() && String(member()!.last)}
      data-state={expanded() ? 'open' : 'closed'}>
      <Show when={member()?.first && !singleActive()}><SequenceHeader group={member()!.group} expanded={expanded()} /></Show>
      <div class="flower-tool-sequence-body" ref={body}>
        <div id={context?.contentID(props.nodeKey)} class="flower-tool-sequence-viewport" hidden={!visible()} inert={!visible()} aria-hidden={!visible() ? 'true' : undefined}>
          <div class="flower-tool-sequence-content"><Show when={mounted()}><StaticToolRow.Provider value={staticTool}>{props.children}</StaticToolRow.Provider></Show></div>
        </div>
      </div>
    </div>
  </div>;
}
