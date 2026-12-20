import { For, Show, createContext, createEffect, createMemo, createRenderEffect, createSignal, onCleanup, onMount, untrack, useContext, type Accessor, type JSX } from 'solid-js';
import { ChevronRight, Layers } from '@floegence/floe-webapp-core/icons';
import type { FlowerTurnProcessCopy } from './copy';
import type { FlowerToolSequence, FlowerToolSequenceMember } from './flowerToolSequences';
import type { FlowerToolSequenceElement } from './flowerToolSequenceLayout';
import type { createFlowerProcessSubscriptions } from './flowerPresentationSubscriptions';
import type { FlowerTurnDisclosurePolicy } from './flowerTurnPresentation';
import { createFlowerActivityDisclosureMotion } from './activityDisclosure';
import type { FlowerScrollTailController } from './flowerScrollTail';
import { FlowerFoldStats, flowerFoldText, type FlowerFoldFields } from './FlowerFoldStats';
import { bindFlowerHeading } from './flowerHeadingFocus';
import { FlowerThinkingRecord, ThinkingRecordsContext } from './FlowerThinkingRecord';

export const FlowerToolSequenceContext = createContext<Readonly<{
  previewSlot: (key: string) => HTMLSpanElement | undefined;
  bindPreview: (key: string, slot: HTMLSpanElement) => void;
  standaloneActive: (key: string) => Accessor<boolean | undefined>;
  subscribeProcess: ReturnType<typeof createFlowerProcessSubscriptions>;
  subscribe: (key: string) => Accessor<FlowerToolSequenceMember | undefined>;
  demand: (group: FlowerToolSequence, expanded: boolean) => void;
  expanded: (group: FlowerToolSequence) => boolean;
  toggle: (group: FlowerToolSequence, button: HTMLButtonElement) => void;
  scroll: FlowerScrollTailController;
  live: Accessor<boolean>;
  contentID: (key: string) => string;
  copy: Accessor<FlowerTurnProcessCopy>;
  processExpanded: (turnID: string, disclosure: FlowerTurnDisclosurePolicy) => boolean;
  register: (key: string, element: FlowerToolSequenceElement) => () => void;
}>>();

const StaticToolRow = createContext<Accessor<boolean>>(() => false);
export const useStaticFlowerToolRow = () => useContext(StaticToolRow);

const PreviewSlot = createContext<Accessor<HTMLSpanElement | undefined>>();

export function FlowerSequenceHeadingPart(props: Readonly<{ children: JSX.Element }>) {
  const slot = useContext(PreviewSlot);
  if (!slot) return props.children;
  const part = <span class="flower-sequence-heading-part">{props.children}</span> as HTMLSpanElement;
  const home = <span class="flower-sequence-heading-home">{part}</span> as HTMLSpanElement;
  createRenderEffect(() => {
    const target = slot() ?? home;
    if (part.parentElement !== target) target.append(part);
  });
  onCleanup(() => part.remove());
  return home;
}

function SequenceHeader(props: Readonly<{ group: FlowerToolSequence; expanded: boolean; viewport: () => HTMLDivElement; content: () => HTMLDivElement }>) {
  const context = useContext(FlowerToolSequenceContext)!;
  let button!: HTMLButtonElement;
  let manual = false;
  onMount(() => {
    const viewport = props.viewport();
    const motion = createFlowerActivityDisclosureMotion(() => props.expanded, {
      initialOpen: props.expanded, adaptive: true, closeDurationMs: 210, closeMaxFrameMs: 1000 / 30,
      reducedMotion: () => context.scroll.isPreparing() || context.scroll.reducedMotionPreferred(),
      animateOpen: () => manual, animateClose: () => manual,
      onLayoutFrame: context.scroll.measureAfterLayout,
      onMotionEnd: () => { if (manual) context.scroll.finishDisclosure(button); manual = false; },
    });
    motion.bindViewport(viewport);
    motion.bindContent(props.content());
    createRenderEffect(() => {
      viewport.dataset.motion = motion.state();
      viewport.inert = !props.expanded;
      viewport.style.height = motion.height();
    });
    onCleanup(() => {
      context.scroll.releaseDisclosure(button);
      delete viewport.dataset.motion;
      viewport.inert = false;
      viewport.style.removeProperty('height');
    });
  });
  onCleanup(() => {
    if (document.activeElement !== button) return;
    const node = button.closest('.flower-tool-sequence-node');
    queueMicrotask(() => {
      if (node?.isConnected && document.activeElement === document.body) node.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true });
    });
  });
  const parts = createMemo<FlowerFoldFields>(() => {
    const group = props.group, copy = context.copy();
    if (!group.countsComplete) return { calls: copy.continuousTools };
    return {
      calls: group.toolCount && copy.toolCalls(group.toolCount),
      failed: group.failedCount && copy.failedCalls(group.failedCount),
      canceled: group.canceledCount && copy.canceledCalls(group.canceledCount),
      ...(props.expanded || !group.toolCount ? {
        uncertain: group.uncertainCount && `${copy.effectUncertain} · ${group.uncertainCount}`,
        failedUpdates: group.failedSubagentEventCount && copy.failedSubtaskUpdates(group.failedSubagentEventCount),
        updates: group.subagentEventCount && copy.subtaskUpdates(group.subagentEventCount),
        running: group.runningCount && copy.runningTools(group.runningCount),
      } : {}),
    };
  });
  const previewKeys = createMemo(() => props.group.recentToolKey ? [props.group.recentToolKey] : props.group.activeKeys);
  const preview = () => !props.expanded && previewKeys().length > 0;
  const summary = () => preview() ? JSON.stringify(previewKeys()) : flowerFoldText(parts());
  return <div class="flower-tool-sequence-header"><button ref={node => {
    button = node;
  }} type="button" class="flower-tool-sequence-toggle" data-flower-disclosure-trigger
    aria-expanded={props.expanded} data-flower-manual-open={props.expanded ? 'true' : undefined}
    aria-controls={context.contentID(props.group.key)} data-flower-loaded-members={props.group.nodeKeys.length}
    data-flower-first-message={props.group.firstMessageID} data-flower-last-message={props.group.lastMessageID}
    aria-label={preview() ? undefined : `${props.expanded ? context.copy().collapseTools : context.copy().expandTools}: ${flowerFoldText(parts())}`}
    onClick={event => { manual = true; context.toggle(props.group, event.currentTarget); }}>
    <Show when={props.expanded}><span class="flower-tool-sequence-rail" aria-hidden="true" title={context.copy().collapseTools} /></Show>
    <span class="flower-tool-sequence-summary" ref={node => bindFlowerHeading(() => node, { change: summary, enabled: context.live, expanded: () => props.expanded })}
      data-preview={preview() ? props.group.recentToolKey ? 'recent' : 'active' : undefined}>
      <Show when={preview()} fallback={<><Layers class="flower-tool-sequence-icon" aria-hidden="true" />
        <span class="flower-tool-sequence-label"><FlowerFoldStats fields={parts()} /></span></>}>
        <span class="flower-visually-hidden">{context.copy().expandTools}: </span>
        <span class="flower-tool-sequence-current"><For each={previewKeys()}>{(key, index) =>
          <span class="flower-tool-sequence-preview" data-flower-sequence-preview={key} ref={slot => context.bindPreview(key, slot)}>
            <span class="flower-visually-hidden">{index() > 0 ? ' · ' : ''}</span>
          </span>
        }</For></span>
      </Show>
      <ChevronRight class="flower-tool-sequence-chevron" aria-hidden="true" />
    </span>
  </button></div>;
}

export function FlowerToolSequenceNode(props: Readonly<{ nodeKey: string; tool?: boolean; children: JSX.Element }>) {
  const context = useContext(FlowerToolSequenceContext);
  const thinking = useContext(ThinkingRecordsContext);
  const records = () => props.tool ? thinking?.records().get(props.nodeKey) : undefined;
  const subscription = createMemo(() => context?.subscribe(props.nodeKey));
  const member = createMemo(() => subscription()?.());
  const parent = createMemo(() => { const key = member()?.group.entryKeys[0]; return key ? context?.subscribeProcess(key) : undefined; });
  const expanded = createMemo(() => !member() || context!.expanded(member()!.group));
  const standalone = createMemo(() => context?.standaloneActive(props.nodeKey));
  const staticTool = () => Boolean(standalone()?.());
  const needed = () => expanded() || member()?.active === true || member()?.group.recentToolKey === props.nodeKey;
  const [mounted, setMounted] = createSignal(untrack(needed));
  const shellNeeded = createMemo<boolean>(previous => previous || needed() || Boolean(member()?.first), false);
  createEffect(() => { if (needed()) setMounted(true); });
  createEffect(() => {
    const value = member();
    if (!value?.first || !expanded()) return;
    const process = parent()?.();
    if (process && !context!.processExpanded(process.turnID, process.disclosure)) return;
    context!.demand(value.group, true);
    onCleanup(() => context!.demand(value.group, false));
  });
  const Shell = () => {
    let slot!: HTMLDivElement, node!: HTMLDivElement, body!: HTMLDivElement, viewport!: HTMLDivElement;
    onMount(() => { const unregister = context?.register(props.nodeKey, { node, slot, body }); onCleanup(() => unregister?.()); });
    return <div class="flower-tool-sequence-slot" data-flower-sequence-owner={member()?.group.key} ref={slot}>
      <div class="flower-tool-sequence-node" ref={node} data-flower-tool-row-identity={props.nodeKey}
        classList={{ 'flower-activity-inline': Boolean(member()), 'flower-standalone-tool': props.tool && !member() }} data-flower-sequence={member()?.group.key}
        data-flower-sequence-start={member() && String(member()!.first)} data-flower-sequence-end={member() && String(member()!.last)}
        data-state={expanded() ? 'open' : 'closed'}>
        <Show when={member()?.first}><SequenceHeader group={member()!.group} expanded={expanded()} viewport={() => viewport} content={() => body} /></Show>
        <div id={member()?.first ? context!.contentID(member()!.group.key) : undefined} class="flower-tool-sequence-body" ref={viewport}>
          <div ref={body} class="flower-tool-sequence-interior">
            <div class="flower-tool-sequence-viewport" hidden={!expanded()} inert={!expanded()} aria-hidden={!expanded() ? 'true' : undefined}>
              <div class="flower-tool-sequence-content"><Show when={mounted()}>
                {thinking && <FlowerThinkingRecord record={records()?.before} copy={thinking.copy()} hidden={!expanded()} />}
                <PreviewSlot.Provider value={() => context?.previewSlot(props.nodeKey)}><StaticToolRow.Provider value={staticTool}>{props.children}</StaticToolRow.Provider></PreviewSlot.Provider>
                {thinking && <FlowerThinkingRecord record={records()?.after} copy={thinking.copy()} hidden={!expanded()} />}
              </Show></div>
            </div>
          </div>
        </div>
      </div>
    </div>;
  };
  return <Show when={shellNeeded()}><Shell /></Show>;
}
