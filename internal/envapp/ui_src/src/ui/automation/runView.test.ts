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
  expect(graph.state("block")).toBe("running");
  expect(graph.attempts.get("child")).toHaveLength(2);
});
it.each(["submitted", "running", "dispatching"])("shows nested block activity while its child is %s", childState => {
  const value = run([{ ...task("outer"), kind: "parallel" }, { ...task("inner"), kind: "loop", groups: ["outer"] }, { ...task("child"), groups: ["outer", "inner"] }]);
  value.attempts = [
    { id: "outer-attempt", node_id: "outer", state: "waiting", number: 1, context_revision: 1 },
    { id: "inner-attempt", node_id: "inner", state: "waiting", number: 1, context_revision: 1 },
    { id: "child-attempt", node_id: "child", state: childState, number: 1, context_revision: 1 },
  ];
  const graph = runGraph(value);
  expect(graph.state("outer")).toBe("running");
  expect(graph.state("inner")).toBe("running");
  expect(graph.state("child")).toBe(childState);
  expect(graph.progress(graph.roots)).toEqual({ finished: 0, total: 1 });
  expect(value.attempts[0].state).toBe("waiting");
});
it.each(["waiting", "review", "unknown"])("retains a real %s pause when no child is executing", childState => {
  const value = run([{ ...task("block"), kind: "parallel" }, { ...task("wait"), kind: "wait", groups: ["block"] }, { ...task("next"), groups: ["block"], depends_on: ["wait"] }]);
  value.attempts = [
    { id: "parent", node_id: "block", state: "waiting", number: 1, context_revision: 1 },
    { id: "pause", node_id: "wait", state: childState, number: 1, context_revision: 1 },
  ];
  expect(runGraph(value).state("block")).toBe(childState);
  expect(runGraph(value).state("wait")).toBe(childState);
  value.attempts.push({ id: "active", node_id: "next", state: "submitted", number: 1, context_revision: 1 });
  expect(runGraph(value).state("block")).toBe("running");
});
it("waits for the block receipt across retries, partial joins and terminal outcomes", () => {
  const value = run([{ ...task("block"), kind: "parallel", join_policy: "partial" }, { ...task("child"), groups: ["block"] }]);
  value.attempts = [
    { id: "parent", node_id: "block", state: "waiting", number: 1, context_revision: 1 },
    { id: "old", node_id: "child", state: "unknown", invalidated: true, number: 1, context_revision: 1 },
    { id: "child", node_id: "child", state: "failed", number: 2, context_revision: 1 },
  ];
  expect(runGraph(value).state("block")).toBe("running");
  for (const state of ["completed", "failed", "canceled", "blocked", "partial"]) {
    value.attempts[0].state = state;
    expect(runGraph(value).state("block")).toBe(state);
  }
  value.attempts = [];
  expect(runGraph(value).state("block")).toBe("pending");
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
