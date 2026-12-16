import { AutomationEvidence } from "./AutomationEvidence";
import { For, Show } from "solid-js";
import { Button } from "@floegence/floe-webapp-core/ui";
import { ChevronRight, Layers } from "lucide-solid";
import { NodeIcon } from "./AutomationCanvas";
import { attemptDuration, nodeSummary, runGraph } from "./runView";
import type { Attempt, FlowNode, Run } from "./api";

/** Control nodes expose execution facts; their internal receipt is secondary. */
export function AutomationRunDetails(props: {
  run: Run; node: FlowNode; attempt?: Attempt; graph: ReturnType<typeof runGraph>;
  expanded: boolean; t: (key: string) => string;
  onToggle: () => void; onSelect: (id: string) => void;
}) {
  const children = () => props.attempt?.invalidated ? [] : props.graph.children.get(props.node.id) ?? [];
  const summary = () => {
    const value = props.attempt?.result;
    return typeof value === "string" ? value : value && typeof value === "object" && "summary" in value && typeof value.summary === "string" ? value.summary : "";
  };
  return <aside class="automation-run-detail">
    <Show when={props.node.kind === "parallel" || props.node.kind === "loop"}>
      <section class="automation-block-report">
        <header><h3>{props.t("recovery.steps")}<span>{children().length}</span></h3><Button variant="ghost" size="sm" onClick={props.onToggle}><Layers size={14}/>{props.t(props.expanded ? "flow.collapseBlock" : "flow.openBlock")}</Button></header>
        <Show when={children().length} fallback={<p class="automation-run-detail-meta">{props.t("runView.unexpanded")}</p>}>
          <ul><For each={children()}>{node => <li><button type="button" class="automation-run-child" onClick={() => props.onSelect(node.id)}>
            <NodeIcon kind={node.kind} size={18}/><span class="automation-run-child-body"><strong>{node.title}</strong><span>{[node.assigned_item?.label || node.assigned_item?.id, node.iteration && props.node.kind === "loop" ? `${props.t("runView.iteration")} ${node.iteration}` : "", nodeSummary(props.run, node.id)].filter(Boolean).join(" · ")}</span></span>
            <span class="automation-run-child-state"><span class="automation-status" data-state={props.graph.state(node.id)}>{props.t(`states.${props.graph.state(node.id)}`)}</span><time>{attemptDuration(props.graph.latest.get(node.id)?.at(-1))}</time></span><ChevronRight size={13}/>
          </button></li>}</For></ul>
        </Show>
      </section>
    </Show>
    <Show when={summary()}><p class="automation-run-result-summary">{summary()}</p></Show>
    <Show when={props.node.kind === 'task' && !props.node.instruction && !props.node.tool}>
      <Show keyed when={props.node.id}>{id => <AutomationEvidence path={'/runs/' + props.run.id + '/instructions/' + id} label={props.t('recovery.instruction')} error={props.t('loadError')}/>}</Show>
    </Show>
    <Show when={props.node.instruction}><details class="automation-run-fold"><summary>{props.t("recovery.instruction")}</summary><p class="automation-run-instruction">{props.node.instruction}</p></details></Show>
    <Show when={props.node.references?.length}><section class="automation-run-references"><h3>{props.t("flow.references")}</h3><For each={props.node.references}>{reference => <details><summary>{reference.label}</summary><pre tabIndex={0}>{reference.value}</pre></details>}</For></section></Show>
    <Show when={props.attempt} fallback={<Show when={!props.node.steps}><p class="automation-run-detail-meta">{props.t("runView.notStarted")}</p></Show>}>{a => <><Show keyed when={a().result_bytes && a().id}>{id => <AutomationEvidence path={`/runs/${props.run.id}/results/${id}`} label={props.t("recovery.technical")} error={props.t("loadError")} />}</Show><Show when={a().result !== undefined}><details class="automation-run-fold automation-attempt" data-attempt-id={a().id}><summary>{props.t("recovery.technical")}</summary><pre tabIndex={0}>{JSON.stringify(a().result, null, 2)}</pre></details></Show></>}</Show>
  </aside>;
}
