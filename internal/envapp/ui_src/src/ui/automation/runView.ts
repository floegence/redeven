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
  const states = new Map<string, string>();
  const state = (id: string): string => {
    const cached = states.get(id);
    if (cached) return cached;
    const node = byID.get(id);
    let value = attemptState(latest.get(id) ?? []);
    // A control attempt waits for its children internally; it is still executing
    // from the reader's perspective. Only its own receipt can settle the block.
    if (value === "waiting" && (node?.kind === "parallel" || node?.kind === "loop")) {
      const childStates = (children.get(id) ?? []).map(child => state(child.id));
      value = childStates.some(child => ["submitted", "running", "dispatching", "canceling"].includes(child))
        ? "running"
        : ["unknown", "review", "waiting"].find(pause => childStates.includes(pause)) ?? "running";
    }
    states.set(id, value);
    return value;
  };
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

/** Display only explicit receipt summaries or published contributions; never infer business results. */
export function nodeSummary(run: Run, nodeID: string): string {
  const latest = latestAttempts(run, nodeID);
  const failure = latest.find(attempt => attempt.error)?.error;
  if (failure) return failure;
  const receipt = latest.at(-1)?.result;
  if (typeof receipt === "string") return receipt;
  if (receipt && typeof receipt === "object" && "summary" in receipt && typeof receipt.summary === "string") return receipt.summary;
  const contribution = [...run.contributions].reverse().find(item => item.node_id === nodeID && !item.invalidated && item.text);
  return contribution?.text ?? "";
}
export function attemptDuration(attempt: Attempt | undefined): string {
  if (!attempt?.started_at || !attempt.finished_at) return "";
  const seconds = Math.round((Date.parse(attempt.finished_at) - Date.parse(attempt.started_at)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  return seconds < 60 ? `0:${String(seconds).padStart(2, "0")}` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Explain the existing whole-run retry boundary; never guess safety from errors. */
export function runRecovery(run: Run) {
  const graph = runGraph(run);
  const attempts = [...graph.latest.values()].flat();
  const failed = graph.nodes.filter(node => graph.latest.get(node.id)?.some(a => a.state === "failed"));
  const reason = attempts.some(a => a.state === "unknown") ? "unknown"
    : run.cancel_requested || run.status === "canceled" ? "canceled"
    : run.status === "blocked" ? "unavailable"
    : !["failed", "partial"].includes(run.status) ? "active"
    : attempts.some(a => a.state !== "completed" && a.number >= 10) ? "limit"
    : !failed.length ? "unavailable" : "";
  return { reason, failed };
}
