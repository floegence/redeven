import { For, Show, createEffect, createMemo, createSignal, untrack, type JSX } from "solid-js";
import { Button, FloatingWindow } from "@floegence/floe-webapp-core/ui";
import { ChevronLeft, ChevronRight, FileText, Layers } from "lucide-solid";
import { AutomationCanvas, NodeIcon } from "./AutomationCanvas";
import { AutomationChoice } from "./AutomationChoice";
import { executionGroups, runGraph } from "./runView";
import type { AutomationFlowerSurfaceProps } from "./AutomationFlowerPanel";
import type { Run } from "./api";
import "./automation-run.css";

export function AutomationRunCanvas(props: {
  active?: boolean; run: Run; storageKey: string; t: (key: string) => string;
  busy: boolean; canWrite: boolean;
  onResume: (attemptID: string) => void;
  onFiles: () => void;
  renderFlower?: (props: Omit<AutomationFlowerSurfaceProps, "prepareTurnRoute">) => JSX.Element;
}) {
  const graph = createMemo(() => runGraph(props.run));
  const [scope, setScope] = createSignal<{ block: string; group: string }[]>([]);
  const [selected, setSelected] = createSignal("");
  const [inspected, setInspected] = createSignal("");
  const [attemptID, setAttemptID] = createSignal("");
  const [boundary, setBoundary] = createSignal<HTMLDivElement>();
  const block = () => scope().at(-1)?.block;
  const groups = createMemo(() => executionGroups(graph().children.get(block() ?? "") ?? []));
  const group = () => groups().find(item => item.id === scope().at(-1)?.group) ?? groups()[0];
  const nodes = createMemo(() => block() ? group()?.nodes ?? [] : graph().roots);
  const current = () => graph().byID.get(inspected());
  const attempts = createMemo(() => graph().attempts.get(inspected()) ?? []);
  const attempt = () => attempts().find(item => item.id === attemptID()) ?? graph().latest.get(inspected())?.at(-1) ?? attempts().at(-1);
  const progress = () => graph().progress(nodes());
  const groupLabel = (entry: ReturnType<typeof executionGroups>[number]) => [entry.item?.label || entry.item?.id, entry.iteration ? `${props.t("runView.iteration")} ${entry.iteration}` : ""].filter(Boolean).join(" · ") || props.t("flow.once");
  const choose = (id: string) => { setSelected(id); if (id && inspected() !== id) { setInspected(id); setAttemptID(""); } };
  const openBlock = (id: string) => {
    const first = executionGroups(graph().children.get(id) ?? [])[0];
    setScope(previous => [...previous, { block: id, group: first?.id ?? "" }]);
    choose("");
  };
  createEffect(() => {
    const missing = scope().findIndex(entry => !graph().byID.has(entry.block));
    if (missing >= 0) { setScope(previous => previous.slice(0, missing)); choose(""); }
    if (selected() && !nodes().some(node => node.id === selected())) choose("");
  });
  const threadID = createMemo(() => attempt()?.thread_id);
  // Flower owns its transcript outside the floating window's presence lifecycle.
  const flower = createMemo(() => {
    const thread = threadID();
    if (!thread) return undefined;
    return untrack(() => props.renderFlower?.({
      get engaged() { return props.active !== false && !!selected(); },
      get transcriptVisible() { return props.active !== false && !!selected(); },
      embeddedConversation: {
        get scope() { return `automation-run:${props.run.id}:${thread}`; },
        threadID: thread,
        render: parts => <><div class="automation-run-flower flower-surface flower-surface-companion"><div class="flower-chat-main" data-flower-action-layout={parts.actionLayout()}><div class="automation-flower-conversation">{parts.conversation}</div></div></div>{parts.actionOverlays}</>,
      },
    }));
  });
  const noop = () => {};
  return <div class="automation-run-canvas" ref={setBoundary}>
    <div class="automation-run-navigation" classList={{ "automation-run-navigation-nested": !!block() }}>
      <Show when={block()}><nav class="automation-run-breadcrumb" aria-label={props.t("runView.path")}>
        <Button variant="ghost" size="sm" onClick={() => { setScope([]); choose(""); }} aria-current={!block() ? "location" : undefined}><Layers size={14} />{props.t("runView.overview")}</Button>
        <For each={scope().map(entry => entry.block)}>{(id, index) => <><ChevronRight size={12} /><Button variant="ghost" size="sm" onClick={() => { setScope(scope().slice(0, index() + 1)); choose(""); }} aria-current={index() === scope().length - 1 ? "location" : undefined}>{graph().byID.get(id)?.title}</Button></>}</For>
      </nav></Show>
      <Show when={groups().length > 0}><div class="automation-run-instance"><AutomationChoice label={props.t("runView.instance")} value={group()?.id ?? ""} items={groups().map(item => ({ id: item.id, label: `${groupLabel(item)} · ${graph().progress(item.nodes).finished}/${graph().progress(item.nodes).total}` }))} onChange={id => { setScope(previous => previous.map((entry, index) => index === previous.length - 1 ? { ...entry, group: id } : entry)); choose(""); }} /></div></Show>
      <span class="automation-run-progress" aria-label={props.t("runView.progress")}><span>{progress().finished}<span> / {progress().total} {props.t("runView.settled")}</span></span><progress aria-label={props.t("runView.progress")} max={Math.max(1, progress().total)} value={progress().finished} /></span>
    </div>
    <div class="automation-run-stage">
      <Show when={`${props.run.id}:${block() ?? "root"}:${group()?.id ?? ""}`} keyed>{key => <AutomationCanvas active={props.active !== false} inspect canEdit={false} nodes={nodes()} selected={selected()} storageKey={`${props.storageKey}:automation-run-view:${key}`} t={props.t}
        status={id => graph().state(id)} progress={id => { const value = graph().progressFor(id); return value.total > 1 ? `${value.finished}/${value.total}` : undefined; }} blockCount={id => executionGroups(graph().children.get(id) ?? []).length}
        onSelect={choose} onEdit={choose} onOpenBlock={openBlock} onAdd={noop} onDuplicate={noop} onRemove={noop} onConnect={noop} onUndo={noop} onRedo={noop} onControl={noop} onLayoutChange={noop} onFlower={noop} flowerDisabled />}</Show>
      <Show when={!nodes().length}><div class="automation-run-unexpanded"><Layers size={24} /><p>{props.t("runView.unexpanded")}</p><Button variant="ghost" size="sm" onClick={() => setScope(previous => previous.slice(0, -1))}><ChevronLeft size={14} />{props.t("flow.backToFlow")}</Button></div></Show>
    </div>
    <Show when={inspected()}><FloatingWindow open={props.active !== false && !!selected() && !!current()} onOpenChange={open => { if (!open) choose(""); }} boundary={boundary()} title={current()?.title ?? props.t("runView.details")} titleIcon={<NodeIcon kind={current()?.kind ?? "task"} size={18} />}
      defaultPosition={{ x: Math.max(12, (boundary()?.clientWidth ?? 1200) - 580), y: 64 }} defaultSize={{ width: 560, height: 640 }} minSize={{ width: 300, height: 280 }} compactBelow={620} viewportInsets={{ top: 56, bottom: 70, left: 12, right: 12 }} labels={{ close: props.t("close"), maximize: props.t("expand"), restore: props.t("restore") }} class="automation-run-inspector" zIndex={20}
      footer={<Show when={props.run.workspace_ready || props.run.artifacts.length}><Button variant="ghost" size="sm" onClick={props.onFiles}><FileText size={14} />{props.t(props.run.definition.format === 2 ? "flow.files" : "artifacts")}</Button></Show>}>
      <Show when={current()}><div class="automation-run-work">
        <div class="automation-run-work-header">
          <span class="automation-status" data-state={attempt()?.state ?? "pending"}>{props.t(`states.${attempt()?.state ?? "pending"}`)}</span>
          <Show when={current()!.assigned_item || current()!.iteration}><span>{current()!.assigned_item?.label || current()!.assigned_item?.id}<Show when={current()!.iteration}> · {props.t("runView.iteration")} {current()!.iteration}</Show></span></Show>
          <Show when={attempts().length > 1} fallback={<Show when={attempt()}>{a => <span>{props.t("attempt")} {a().number}</span>}</Show>}><AutomationChoice label={props.t("attempt")} value={attempt()?.id ?? ""} items={[...attempts()].reverse().map(item => ({ id: item.id, label: [item.item?.label || item.item?.id, `${props.t("attempt")} ${item.number}`, props.t(`states.${item.state}`), item.invalidated ? props.t("invalidated") : ""].filter(Boolean).join(" · ") }))} onChange={setAttemptID} /></Show>
        </div>
        <Show when={attempt()?.invalidated || attempt()?.state === "unknown" || attempt()?.error || attempt()?.state === "review" && !attempt()?.invalidated}>
          <div class="automation-run-work-notice">
            <Show when={attempt()?.invalidated}><p>{props.t("invalidated")}</p></Show>
            <Show when={attempt()?.state === "unknown"}><p>{props.t("unknownHelp")}</p></Show>
            <Show when={attempt()?.error}><p class="automation-run-error" role="status">{attempt()!.error}</p></Show>
            <Show when={attempt()?.state === "review" && !attempt()?.invalidated}><Button variant="secondary" size="sm" disabled={!props.canWrite || props.busy} onClick={() => props.onResume(attempt()!.id)}>{props.t(props.run.definition.format === 2 ? "flow.resume" : "approve")}</Button></Show>
          </div>
        </Show>
        <Show when={attempt()?.thread_id} fallback={
          <aside class="automation-run-detail">
            <Show when={current()!.instruction}><p class="automation-run-instruction">{current()!.instruction}</p></Show>
            <Show when={current()!.steps}><Button variant="secondary" size="sm" onClick={() => openBlock(inspected())}><Layers size={14} />{props.t("flow.openBlock")}<ChevronRight size={14} /></Button></Show>
            <Show when={current()!.references?.length}><section class="automation-run-references"><h3>{props.t("flow.references")}</h3><For each={current()!.references}>{reference => <details><summary>{reference.label}</summary><pre tabIndex={0}>{reference.value}</pre></details>}</For></section></Show>
            <Show when={attempt()} fallback={<p class="automation-run-detail-meta">{props.t("runView.notStarted")}</p>}>{a => <div class="automation-attempt" data-attempt-id={a().id}>
              <Show when={a().item}><p>{a().item?.label || a().item?.id}</p></Show>
              <Show when={a().result !== undefined}><section><h3>{props.t("result")}</h3><pre tabIndex={0}>{typeof a().result === "string" ? a().result as string : JSON.stringify(a().result, null, 2)}</pre></section></Show>
            </div>}</Show>
          </aside>
        }><div class="automation-run-flower-layer" data-floe-dialog-surface-host="true" data-floe-surface-portal-layer="true">
          {flower()}
        </div></Show>
      </div></Show>
    </FloatingWindow></Show>
  </div>;
}
