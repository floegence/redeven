import { For, Show, createMemo } from "solid-js";
import type { Definition } from "./api";
import { NodeIcon } from "./AutomationNodeIcon";

const labels: Record<string, string> = { title: "workflow", goal: "goal", model: "model", working_directory: "directory", max_concurrent: "concurrency", timeout_seconds: "timeout", allow_partial: "partial", kind: "kind", depends_on: "dependencies", instruction: "instruction", tool: "tool", parameters: "parameters", items: "items", items_from: "itemsFrom", concurrency: "concurrency", condition: "condition", template: "template", join_policy: "partial", minimum_success: "minimumSuccess", require_review: "review", output_schema: "outputFormat" };
export function AutomationRevisionReview(props: { saved: Definition; draft: Definition; savedRevision: number; draftRevision: number; t: (key: string) => string }) {
  const changedFields = (left: object, right: object) => [...new Set([...Object.keys(left), ...Object.keys(right)])]
    .filter(key => key !== "id" && JSON.stringify((left as Record<string, unknown>)[key]) !== JSON.stringify((right as Record<string, unknown>)[key]));
  const changes = createMemo(() => {
    const { nodes: saved, ...left } = props.saved, { nodes: draft, ...right } = props.draft;
    return { fields: changedFields(left, right), nodes: [...new Set([...saved, ...draft].map(node => node.id))].map(id => {
      const a = saved.find(node => node.id === id), b = draft.find(node => node.id === id);
      return { id, modified: !!a && !!b, fields: changedFields(a ?? {}, b ?? {}).filter(key => key !== "title" && key !== "kind"), changed: JSON.stringify(a) !== JSON.stringify(b) };
    }).filter(node => node.changed) };
  });
  const value = (key: string, input: unknown, definition: Definition): string => {
    if (input === undefined || input === null || input === "") return "—";
    if (key === "kind") return props.t(`kinds.${input}`);
    if (key === "depends_on" && Array.isArray(input)) return input.map(id => definition.nodes.find(node => node.id === id)?.title ?? id).join(" · ") || "—";
    if (key === "items_from" && typeof input === "string") return definition.nodes.find(node => node.id === input)?.title ?? input;
    return typeof input === "string" ? input : JSON.stringify(input, null, 2);
  };
  return <div class="automation-revision-grid" style={{ "--automation-revision-rows": String(3 + changes().fields.length + changes().nodes.length) }}>
    <For each={["savedVersion", "yourDraft"]}>{side => {
      const definition = () => side === "savedVersion" ? props.saved : props.draft;
      return <section class="automation-revision" aria-label={props.t(side)}>
        <header><h3>{props.t(side)}</h3><span>r{side === "savedVersion" ? props.savedRevision : props.draftRevision}</span></header>
        <h4>{definition().title}</h4>
        <For each={changes().fields}>{key => <div class="automation-revision-field"><span>{props.t(labels[key] ?? key)}</span><p>{value(key, (definition() as unknown as Record<string, unknown>)[key], definition())}</p></div>}</For>
        <For each={changes().nodes}>{change => {
          const node = () => definition().nodes.find(node => node.id === change.id);
          return <div class="automation-revision-node">
            <h4><Show when={node()}>{item => <NodeIcon kind={item().kind} size={16} />}</Show>{node()?.title ?? "—"}</h4>
            <Show when={node()}>
              <p class="automation-revision-kind">{props.t(`kinds.${node()!.kind}`)}</p>
              <Show when={change.fields.length}>
                <details class="automation-revision-fields" open={change.modified}>
                  <summary>{props.t("advanced")}</summary>
                  <For each={change.fields}>{key => <div class="automation-revision-field"><span>{props.t(labels[key] ?? key)}</span><p>{value(key, (node() as unknown as Record<string, unknown> | undefined)?.[key], definition())}</p></div>}</For>
                </details>
              </Show>
            </Show>
          </div>;
        }}</For>
        <details class="automation-disclosure"><summary>{props.t("advanced")}</summary><pre tabIndex={0}>{JSON.stringify(definition(), null, 2)}</pre></details>
      </section>;
    }}</For>
  </div>;
}
