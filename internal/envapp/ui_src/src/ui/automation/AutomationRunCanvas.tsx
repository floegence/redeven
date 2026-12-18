import { For, Show, Suspense, createEffect, createMemo, createSignal, on, type JSX } from "solid-js";
import { Button, FloatingWindow } from "@floegence/floe-webapp-core/ui";
import { ArrowLeft, ArrowRight, FileText, RefreshCw } from "lucide-solid";
import { AutomationCanvas, NodeIcon } from "./AutomationCanvas";
import { AutomationRunDetails } from "./AutomationRunDetails";
import { AutomationRunOutputs } from "./AutomationRunOutputs";
import { AutomationChoice } from "./AutomationChoice";
import { executionGroups, runGraph, nodeSummary, attemptDuration } from "./runView";
import type { AutomationFlowerSurfaceProps } from "./AutomationFlowerPanel";
import type { Run } from "./api";
import "./automation-flower.css";
import "./automation-run.css";

export type AutomationRunFlowerSurfaceProps = Omit<AutomationFlowerSurfaceProps, "prepareTurnRoute"> & {
  run: Run; onPreview?: import('./automationFiles').PreviewRunFile; onOpenDirectory?: (path: string) => void;
};

export function AutomationRunCanvas(props: {
  locate?: {node:string;attempt:string;run:string};
  projectID?: string;
  ready?: boolean; onPreview?: import('./automationFiles').PreviewRunFile; onOpenDirectory?: (path: string) => void;
  active?: boolean; run: Run; storageKey: string; t: (key: string) => string;
  busy: boolean; canWrite: boolean;
  onResume: (attemptID: string) => void;
  onRecover?: () => void; onRefresh?: () => void;
  onFiles: () => void;
  renderFlower?: (props: AutomationRunFlowerSurfaceProps) => JSX.Element;
}) {
  const graph = createMemo(() => runGraph(props.run));
  const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set());
  const [chosenGroups, setChosenGroups] = createSignal<Record<string, string>>({});
  const [selected, setSelected] = createSignal("");
  const [inspected, setInspected] = createSignal("");
  const [attemptID, setAttemptID] = createSignal("");
  const [boundary, setBoundary] = createSignal<HTMLDivElement>();
  const groupsFor = (id: string) => executionGroups(graph().children.get(id) ?? []);
  const groupFor = (id: string) => groupsFor(id).find(item => item.id === chosenGroups()[id]) ?? groupsFor(id)[0];
  const nodes = createMemo(() => {
    const visit = (entries: Run["definition"]["nodes"]): Run["definition"]["nodes"] => entries.map(node => ({ ...node, steps: node.steps || graph().children.has(node.id) ? visit(groupFor(node.id)?.nodes ?? []) : undefined }));
    return visit(graph().roots);
  });
  const current = () => graph().byID.get(inspected());
  const attempts = createMemo(() => graph().attempts.get(inspected()) ?? []);
  const attempt = () => attempts().find(item => item.id === attemptID()) ?? graph().latest.get(inspected())?.at(-1) ?? attempts().at(-1);
  const inspectedState = (value = attempt()) => value?.state === "waiting" && value.id === graph().latest.get(inspected())?.at(-1)?.id
    ? graph().state(inspected()) : value?.state ?? "pending";
  const progress = () => graph().progress(graph().roots);
  const groupLabel = (entry: ReturnType<typeof executionGroups>[number], parent: string) => [entry.item?.label || entry.item?.id, entry.iteration && graph().byID.get(parent)?.kind === "loop" ? `${props.t("runView.iteration")} ${entry.iteration}` : ""].filter(Boolean).join(" · ") || props.t("flow.once");
  const choose = (id: string) => { setSelected(id); if (id && inspected() !== id) { setInspected(id); setAttemptID(""); } };
  const inspectNode = (id: string) => {
    const node = graph().byID.get(id);
    for (const parent of node?.groups ?? []) {
      const group = groupsFor(parent).find(group => group.nodes.some(child => child.id === id || node?.groups?.includes(child.id)));
      if (group) setChosenGroups(previous => ({ ...previous, [parent]: group.id }));
    }
    setExpanded(previous => new Set([...previous, ...node?.groups ?? []]));
    choose(id);
  };
  createEffect(on(() => props.locate, target => {
    if (!target || target.run !== props.run.id) return;
    inspectNode(target.node);
    setAttemptID(target.attempt);
  }, { defer: true }));
  const needsRecovery = () => props.run.actions?.retry && !attempt()?.invalidated && props.run.actions.steps?.includes(inspected());
  const canApprove = () => attempt()?.state === "review" && props.run.actions?.approve?.includes(attempt()!.id);
  const openBlock = (id: string) => {
    const closing = expanded().has(id);
    setExpanded(previous => { const next = new Set(previous); if (closing) next.delete(id); else next.add(id); return next; });
    if (closing && graph().byID.get(selected())?.groups?.includes(id)) choose("");
  };
  createEffect(() => { if (selected() && !graph().byID.has(selected())) choose(""); });
  createEffect(on(() => props.run.retries?.at(-1)?.id, (id, previous) => { if (id && id !== previous) setAttemptID(""); }));
  const threadID = createMemo<string>(previous => attempt()?.thread_id || previous, "");
  // One Redi owner per run: its canonical thread cache handles selection and history.
  // Keep async readiness inside the inspector, never the surrounding page boundary.
  const flower = <Suspense fallback={<div class="automation-run-reading" role="status">{props.t("runView.loading")}</div>}><Show when={!!threadID()}>{_ready => props.renderFlower?.({
    get run() { return props.run; },
    onPreview: (...args) => props.onPreview?.(...args),
    onOpenDirectory: path => props.onOpenDirectory ? props.onOpenDirectory(path) : props.onFiles(),
    get engaged() { return props.active !== false && !!selected() && !!attempt()?.thread_id; },
    get transcriptVisible() { return props.active !== false && !!selected() && !!attempt()?.thread_id; },
    embeddedConversation: {
      progressPlacement: 'conversation',
      get scope() { return `automation-run:${props.run.id}`; },
      get threadID() { return threadID(); },
      render: parts => <><div class="automation-run-flower flower-surface flower-surface-companion"><div class="flower-chat-main" data-flower-action-layout={parts.actionLayout()}><div class="automation-flower-conversation">{parts.conversation}</div></div></div>{parts.actionOverlays}</>,
    },
  })}</Show></Suspense>;
  const noop = () => {};
  return <div class="automation-run-canvas" ref={setBoundary}>
    <div class="automation-run-navigation">
      <span class="automation-run-progress" aria-label={props.t("runView.progress")}><span>{progress().finished}<span> / {progress().total} {props.t("runView.settled")}</span></span><progress aria-label={props.t("runView.progress")} max={Math.max(1, progress().total)} value={progress().finished} /></span>
    </div>
    <div class="automation-run-stage">
      <AutomationCanvas active={props.active !== false} inspect canEdit={false} nodes={nodes()} expanded={expanded()} selected={selected()} storageKey={`${props.storageKey}:automation-run-view:${props.run.id}:root:`} t={props.t}
        attachments={props.run.definition.attachments} summary={id => nodeSummary(props.run, id)} detail={id => attemptDuration(graph().latest.get(id)?.at(-1))}
        status={id => graph().state(id)} progress={id => { const value = graph().progressFor(id); return value.total > 1 ? `${value.finished}/${value.total}` : undefined; }} blockCount={id => graph().children.get(id)?.length ?? 0}
        renderBlockControls={id => <Show when={groupsFor(id).length}><Show when={groupsFor(id).length > 1} fallback={<span class="automation-block-instance">{graph().progress(groupFor(id)!.nodes).finished} / {groupFor(id)!.nodes.length} {props.t("recovery.steps")}</span>}><AutomationChoice label={`${props.t("runView.instance")} · ${graph().byID.get(id)?.title}`} value={groupFor(id)?.id ?? ""} items={groupsFor(id).map(item => ({ id: item.id, label: `${groupLabel(item, id)} · ${graph().progress(item.nodes).finished}/${graph().progress(item.nodes).total}` }))} onChange={group => {
          setChosenGroups(previous => ({ ...previous, [id]: group }));
          if (graph().byID.get(selected())?.groups?.includes(id)) choose("");
        }} /></Show><span class="automation-status" data-state={graph().state(id)}>{props.t(`states.${graph().state(id)}`)}</span></Show>}
        onSelect={choose} onEdit={choose} onOpenBlock={openBlock} onAdd={noop} onDuplicate={noop} onRemove={noop} onConnect={noop} onUndo={noop} onRedo={noop} onControl={noop} onLayoutChange={noop} onFlower={noop} flowerDisabled />
    </div>
    <AutomationRunOutputs projectID={props.projectID} active={props.active} run={props.run} ready={props.ready} t={props.t} onPreview={props.onPreview} onOpenDirectory={props.onOpenDirectory} onFiles={props.onFiles} />
    <Show when={inspected()}><FloatingWindow open={props.active !== false && !!selected() && !!current()} onOpenChange={open => { if (!open) choose(""); }} boundary={boundary()} title={current()?.title ?? props.t("runView.details")} titleIcon={<NodeIcon kind={current()?.kind ?? "task"} size={18} />}
      defaultPosition={{ x: Math.max(12, (boundary()?.clientWidth ?? 1200) - 580), y: 64 }} defaultSize={{ width: 560, height: 640 }} minSize={{ width: 300, height: 280 }} compactBelow={620} viewportInsets={{ top: 56, bottom: 70, left: 12, right: 12 }} labels={{ close: props.t("close"), maximize: props.t("expand"), restore: props.t("restore") }} class="automation-run-inspector" zIndex={20}
      footer={<div class="automation-run-inspector-actions"><Show when={needsRecovery()}><Button size="sm" disabled={!props.canWrite || props.busy || props.ready === false} onClick={props.onRecover}>{props.t("recovery.continue")}<ArrowRight size={14}/></Button></Show><Show when={props.run.workspace_ready || props.run.artifacts.length}><Button variant="ghost" size="sm" onClick={props.onFiles}><FileText size={14} />{props.t(props.run.definition.format === 2 ? "flow.files" : "artifacts")}</Button></Show></div>}>
      <Show when={current()}><div class="automation-run-work">
        <Show when={current()?.groups?.at(-1)}>{parent => <button type="button" class="automation-run-parent" onClick={() => inspectNode(parent())}><ArrowLeft size={13}/>{props.t("recovery.back")}<span>{graph().byID.get(parent())?.title}</span></button>}</Show>
        <div class="automation-run-work-header">
          <span class="automation-status" data-state={inspectedState()}>{props.t(`states.${inspectedState()}`)}</span>
          <Show when={current()!.assigned_item || current()!.iteration}><span>{current()!.assigned_item?.label || current()!.assigned_item?.id}<Show when={current()!.iteration}> · {props.t("runView.iteration")} {current()!.iteration}</Show></span></Show>
          <Show when={attempts().length > 1} fallback={<Show when={attempt()}>{a => <span>{props.t("attempt")} {a().number}</span>}</Show>}><AutomationChoice label={props.t("attempt")} value={attempt()?.id ?? ""} items={[...attempts()].reverse().map(item => ({ id: item.id, label: [item.item?.label || item.item?.id, `${props.t("attempt")} ${item.number}`, props.t(`states.${inspectedState(item)}`), item.invalidated ? props.t("invalidated") : ""].filter(Boolean).join(" · ") }))} onChange={setAttemptID} /></Show>
        </div>
        <Show when={attempt()?.state === "waiting" && current()?.wait && !attempt()?.invalidated}>
          <div class="automation-run-work-notice">
            <Show when={current()?.wait?.event}><strong>{props.t("flow.event")} · {current()?.wait?.event}</strong></Show>
            <span>{props.t("runtime.attempt")} · <code>{attempt()?.id}</code></span>
            <Show when={props.run.deadline_at}><span>{props.t("flow.stopAt")} · {new Date(props.run.deadline_at!).toLocaleString()}</span></Show>
            <Show when={current()?.wait?.mode === "duration" && attempt()?.wake_at}><span>{props.t("flow.resume")} · {new Date(attempt()!.wake_at!).toLocaleString()}</span></Show>
          </div>
        </Show>
        <Show when={attempt()?.stale || attempt()?.invalidated || attempt()?.state === "unknown" || attempt()?.error || canApprove()}>
          <div class="automation-run-work-notice">
            <Show when={attempt()?.stale || attempt()?.invalidated}><p>{props.t("invalidated")}</p></Show>
            <Show when={attempt()?.state === "unknown"}><p>{props.t("recovery.unknown")}</p><p>{props.t("runtime.attempt")} · <code>{attempt()?.id}</code></p>
            <Button variant="ghost" size="sm" disabled={props.ready === false} onClick={props.onRefresh}><RefreshCw size={14}/>{props.t("refresh")}</Button></Show>
            <For each={attempt()?.fixed_invocation ? [attempt()!.fixed_invocation!] : attempt()?.effects}>{call =>
              <code>{[call.turn_id, call.run_id, call.call_id].join(' / ')}</code>
            }</For>
            <Show when={attempt()?.error}><p class="automation-run-error" role="status">{attempt()!.error}</p></Show>
            <Show when={canApprove()}><Button variant="secondary" size="sm" disabled={!props.canWrite || props.busy || props.ready === false} onClick={() => props.onResume(attempt()!.id)}>{props.t(props.run.definition.format === 2 ? "flow.resume" : "approve")}</Button></Show>
          </div>
        </Show>
        <Show when={attempt()?.thread_id} fallback={
          <AutomationRunDetails run={props.run} node={current()!} attempt={attempt()} graph={graph()} expanded={expanded().has(inspected())} t={props.t} onToggle={() => openBlock(inspected())} onSelect={inspectNode}/>
        }><div class="automation-run-flower-layer" data-floe-dialog-surface-host="true" data-floe-surface-portal-layer="true">
          {flower}
        </div></Show>
      </div></Show>
    </FloatingWindow></Show>
  </div>;
}
