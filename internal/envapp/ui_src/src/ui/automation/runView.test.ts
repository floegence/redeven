import { expect, it } from "vitest";
import { attemptState, executionGroups, runGraph, nodeSummary, attemptDuration } from "./runView";
import type { FlowNode, Run } from "./api";
const task = (id: string): FlowNode => ({ id, kind: "task", title: id });
const run = (execution: FlowNode[]): Run => ({ id: "run", workflow_id: "flow", definition_version: 1, definition: { title: "Snapshot", goal: "", model: "m", working_directory: "/", max_concurrent: 1, timeout_seconds: 60, allow_partial: false, nodes: [task("edited")] }, execution, status: "running", revision: 1, context_revision: 1, scheduled_at: "2026-11-15T00:00:00Z", attempts: [], contributions: [], artifacts: [] });
it("retains nested runtime identities and separates repeated items and iterations", () => {
  const nodes = [task("block"), ...Array.from({length: 500}, (_, index) => ({ ...task(`item-${index}`), groups: ["block"], assigned_item: { id: `cluster-${index}`, label: "Duplicate label" } })), { ...task("loop-1"), groups: ["block", "item-1"], iteration: 1 }, { ...task("loop-2"), groups: ["block", "item-1"], iteration: 2 }];
  const graph = runGraph(run(nodes));
  expect(graph.roots.map(node => node.id)).toEqual(["block"]);
  expect(executionGroups(graph.children.get("block")!)).toHaveLength(500);
  expect(executionGroups(graph.children.get("item-1")!).map(group => group.iteration)).toEqual([1, 2]);
  expect(graph.byID.has("edited")).toBe(false);
});
it("counts actual settled attempts without treating unknown work or an expanding block as complete", () => {
  const value = run([{ ...task("block"), kind: "parallel" }, { ...task("child"), groups: ["block"] }, task("pending")]);
  value.attempts = [{ id: "parent", node_id: "block", state: "waiting", number: 1, context_revision: 1 }, { id: "old", node_id: "child", state: "failed", number: 1, invalidated: true, context_revision: 1 }, { id: "new", node_id: "child", state: "unknown", number: 2, context_revision: 1 }];
  let graph = runGraph(value);
  expect(graph.progress(graph.roots)).toEqual({ finished: 0, total: 2 });
  expect(graph.state("child")).toBe("unknown");
  expect(graph.progressFor("block")).toEqual({ finished: 0, total: 1 });
  value.attempts[2].state = "completed";
  graph = runGraph(value);
  expect(graph.progressFor("block")).toEqual({ finished: 1, total: 1 });
  expect(graph.state("block")).toBe("waiting");
  expect(graph.attempts.get("child")).toHaveLength(2);
});
it("reports mixed legacy item outcomes and skips without hiding incomplete work", () => {
  const values = ["completed", "skipped", "submitted"].map((state, index) => ({ id: `${index}`, node_id: "fleet", item: { id: `${index}`, label: `${index}` }, number: 1, state, context_revision: 1 }));
  expect(attemptState(values)).toBe("submitted");
  expect(attemptState([])).toBe("pending");
  expect(attemptState([values[1]])).toBe("skipped");
});

it("uses current evidence and explicit summaries without inventing a result", () => {
  const value = run([task("work")]);
  value.attempts = [{ id: "old", node_id: "work", number: 1, state: "failed", error: "Old failure", invalidated: true, context_revision: 1 }, { id: "now", node_id: "work", number: 2, state: "completed", result: { summary: "Verified all services" }, context_revision: 1 }];
  expect(nodeSummary(value, "work")).toBe("Verified all services");
  value.attempts[1].result = { arbitrary: "Do not invent a summary" };
  expect(nodeSummary(value, "work")).toBe("");
  value.contributions = [{ id: "evidence", node_id: "work", kind: "finding", text: "Published observation", revision: 2, basis: 1, created_at: "2026-11-16T00:00:00Z" }];
  expect(nodeSummary(value, "work")).toBe("Published observation");
  value.contributions[0].invalidated = true;
  expect(nodeSummary(value, "work")).toBe("");
  expect(attemptDuration({ ...value.attempts[1], started_at: "2026-11-16T00:00:00Z", finished_at: "2026-11-16T00:01:05Z" })).toBe("1:05");
  expect(attemptDuration({ ...value.attempts[1], started_at: "bad", finished_at: "bad" })).toBe("");
});
