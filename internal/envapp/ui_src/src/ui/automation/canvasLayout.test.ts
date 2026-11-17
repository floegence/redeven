import { expect, it } from "vitest";
import { editorCanvasGraph, layoutCanvas } from "./canvasLayout";
import type { FlowNode } from "./api";
const nodes: FlowNode[] = [
  { id: "start", kind: "trigger", title: "Start" },
  { id: "parallel", kind: "parallel", title: "Inspect", depends_on: ["start"], steps: [
    { id: "task", kind: "task", title: "Inspect service" },
    { id: "next", kind: "task", title: "Verify", depends_on: ["task"] },
  ] },
  { id: "task", kind: "task", title: "Continue", depends_on: ["parallel"] },
];
it("keeps nested IDs and edges scoped without rewriting execution data", () => {
  const original = structuredClone(nodes);
  const graph = editorCanvasGraph(nodes);
  expect(graph.paths.get("parallel/task")).toEqual(["parallel", "task"]);
  expect(graph.nodes[1].steps![1].depends_on).toEqual(["parallel/task"]);
  expect(graph.nodes[2].depends_on).toEqual(["parallel"]);
  expect(nodes).toEqual(original);
});
it("expands in place, contains children, moves downstream work and restores the original layout", () => {
  const graph = editorCanvasGraph(nodes);
  const positions = { start: { x: 0, y: 0 }, parallel: { x: 340, y: 0 }, task: { x: 680, y: 0 } };
  const before = layoutCanvas(graph.nodes, positions, new Set());
  const expanded = layoutCanvas(graph.nodes, positions, new Set(["parallel"]));
  const block = expanded.find(item => item.node.id === "parallel")!;
  expect(block.x).toBe(340); expect(block.y).toBe(0);
  for (const child of expanded.filter(item => item.parent === "parallel")) {
    expect(child.visible).toBe(true);
    expect(child.x).toBeGreaterThan(block.x);
    expect(child.x + child.width).toBeLessThan(block.x + block.width);
    expect(child.y + child.height).toBeLessThan(block.y + block.height);
  }
  expect(expanded.find(item => item.node.id === "task")!.x).toBeGreaterThan(block.x + block.width);
  expect(layoutCanvas(graph.nodes, positions, new Set())).toEqual(before);
  expect(before.find(item => item.node.id === "parallel/task")!.visible).toBe(false);
});

it("keeps manual translations independent of overlap and carries nested content with its parent", () => {
  const graph = editorCanvasGraph(nodes), expanded = new Set(["parallel"]);
  const before = layoutCanvas(graph.nodes, {}, expanded);
  const parent = before.find(item => item.node.id === "parallel")!;
  for (const distance of [10, 200, 500, -400]) {
    const after = layoutCanvas(graph.nodes, { parallel: { x: parent.base.x + distance, y: parent.base.y + 20 } }, expanded);
    for (const point of before) {
      const next = after.find(item => item.node.id === point.node.id)!;
      const moved = point.node.id === "parallel" || point.ancestors.includes("parallel");
      expect(next.x - point.x).toBe(moved ? distance : 0);
      expect(next.y - point.y).toBe(moved ? 20 : 0);
    }
  }
  const child = before.find(item => item.node.id === "parallel/task")!;
  const moved = layoutCanvas(graph.nodes, { [child.node.id]: { x: child.base.x + 350, y: child.base.y + 90 } }, expanded);
  expect(moved.find(item => item.node.id === child.node.id)!.x - child.x).toBe(350);
  expect(moved.find(item => item.node.id === "parallel")!.x).toBe(parent.x);
});
it("keeps independent run steps in compact rows without moving the block anchor", () => {
  const block: FlowNode = {id:"parallel",kind:"parallel",title:"Research",steps:Array.from({length:4},(_,i)=>({id:`step-${i}`,kind:"task",title:`Source ${i}`}))};
  const points=layoutCanvas([block],{},new Set(["parallel"]),176,true);
  const frame=points[0];
  expect(frame.x).toBe(0);expect(frame.y).toBe(0);
  expect(frame.height).toBeLessThan(520);
  const children=points.filter(point=>point.parent==="parallel");
  const child = (id: string) => children.find(point => point.node.id === id)!;
  expect(child("step-0").y).toBe(child("step-1").y);
  expect(child("step-2").y).toBe(child("step-3").y);
  for(const a of children)for(const b of children)if(a!==b)expect(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y).toBe(true);
});
