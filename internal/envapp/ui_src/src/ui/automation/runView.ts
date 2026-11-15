import { latestAttempts, type Attempt, type FlowNode, type Run } from "./api";

const settled = new Set(["completed", "skipped", "failed", "canceled", "blocked", "discarded", "partial"]);
export function attemptState(attempts: Attempt[]): string {
  if (!attempts.length) return "pending";
  for (const state of ["unknown", "failed", "review", "submitted", "running", "dispatching", "waiting", "canceling", "queued", "accepted", "ready", "pending", "blocked", "canceled", "partial", "discarded"])
    if (attempts.some(attempt => attempt.state === state)) return state;
  return attempts.every(attempt => attempt.state === "skipped") ? "skipped" : "completed";
}

/** Inspect runtime identities, never the mutable editor or template child IDs. */
export function runGraph(run: Run) {
  const nodes = run.execution ?? run.definition.nodes;
  const byID = new Map(nodes.map(node => [node.id, node]));
  const attempts = new Map<string, Attempt[]>();
  for (const attempt of run.attempts) {
    const entries = attempts.get(attempt.node_id) ?? [];
    entries.push(attempt);
    attempts.set(attempt.node_id, entries);
  }
  const latest = new Map(nodes.map(node => [node.id, latestAttempts({ ...run, attempts: attempts.get(node.id) ?? [] }, node.id)]));
  const children = new Map<string, FlowNode[]>();
  for (const node of nodes) {
    const parent = node.groups?.at(-1);
    if (!parent) continue;
    const entries = children.get(parent) ?? [];
    entries.push(node);
    children.set(parent, entries);
  }
  const state = (id: string) => attemptState(latest.get(id) ?? []);
  const progress = (entries: FlowNode[]) => {
    const states = entries.flatMap(node => (latest.get(node.id)?.length ? latest.get(node.id)!.map(a => a.state) : ["pending"]));
    return { finished: states.filter(value => settled.has(value)).length, total: states.length };
  };
  return { nodes, byID, latest, attempts, children, state, progress,
    roots: nodes.filter(node => !node.groups?.length),
    progressFor: (id: string) => progress(children.get(id) ?? (byID.has(id) ? [byID.get(id)!] : [])),
  };
}
export function executionGroups(nodes: FlowNode[]) {
  const groups = new Map<string, { id: string; item?: FlowNode["assigned_item"]; iteration?: number; nodes: FlowNode[] }>();
  for (const node of nodes) {
    const id = JSON.stringify([node.assigned_item?.id ?? "", node.iteration ?? 0]);
    const group = groups.get(id) ?? { id, item: node.assigned_item, iteration: node.iteration, nodes: [] };
    group.nodes.push(node);
    groups.set(id, group);
  }
  return [...groups.values()];
}
