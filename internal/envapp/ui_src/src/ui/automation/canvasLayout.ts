import { dependencies, layoutNodes, type FlowNode } from "./api";

export const NODE_WIDTH = 248;
export const NODE_HEIGHT = 136;
export type CanvasPoint = { x: number; y: number };
export type CanvasNode = CanvasPoint & {
  node: FlowNode; parent?: string; ancestors: string[]; visible: boolean;
  width: number; height: number; base: CanvasPoint;
};

/** Project local definition IDs into canvas identities without changing the definition. */
export function editorCanvasGraph(nodes: FlowNode[]) {
  const paths = new Map<string, string[]>();
  const visit = (entries: FlowNode[], scope: string[]): FlowNode[] => entries.map(node => {
    const path = [...scope, node.id], id = path.join("/");
    paths.set(id, path);
    return { ...node, id, depends_on: dependencies(node).map(dependency => [...scope, dependency].join("/")),
      branches: node.branches && Object.fromEntries(Object.entries(node.branches).map(([dependency, value]) => [[...scope, dependency].join("/"), value])),
      steps: node.steps && visit(node.steps, path) };
  });
  return { nodes: visit(nodes, []), paths };
}

/** Keep user positions local to their block; expansion adds only temporary layout space. */
export function layoutCanvas(nodes: FlowNode[], positions: Record<string, CanvasPoint>, expanded: ReadonlySet<string>, nodeHeight = NODE_HEIGHT, compactBlocks = false): CanvasNode[] {
  function scope(entries: FlowNode[], ancestors: string[]): CanvasNode[] {
    const compact = compactBlocks && ancestors.length > 0 && entries.every(node => !dependencies(node).length);
    const siblings = layoutNodes(entries).map(({ node, x, y }, index) => {
      const base = compact ? { x: index % 2 * (NODE_WIDTH + 24), y: Math.floor(index / 2) * (nodeHeight + 24) } : { x: (x - 48) * 1.25, y: (y - 56) * 1.4 * nodeHeight / NODE_HEIGHT };
      const children = scope(node.steps ?? [], [...ancestors, node.id]);
      const roots = children.filter(child => child.parent === node.id);
      const left = Math.min(0, ...roots.map(child => child.x));
      const top = Math.min(0, ...roots.map(child => child.y));
      const open = expanded.has(node.id) && !!node.steps;
      const width = open ? Math.max(400, ...roots.map(child => child.x - left + child.width + 48)) : NODE_WIDTH;
      const height = open ? Math.max(180, ...roots.map(child => child.y - top + child.height + 116)) : nodeHeight;
      return { node, base, children, left, top, width, height, x: base.x, y: base.y };
    }).sort((a, b) => a.base.x - b.base.x || a.base.y - b.base.y);
    const placed: typeof siblings = [];
    for (const item of siblings) {
      // Propagate each expanded column/row once, leaving the expanded anchor fixed.
      item.x += Math.max(0, ...placed.filter(other => other.base.x + NODE_WIDTH + 24 <= item.base.x).map(other => other.x - other.base.x + other.width - NODE_WIDTH));
      item.y += Math.max(0, ...placed.filter(other => Math.abs(other.base.x - item.base.x) < NODE_WIDTH && other.base.y + nodeHeight + 24 <= item.base.y).map(other => other.y - other.base.y + other.height - nodeHeight));
      // Expanded structural siblings may share vertical space.
      for (const other of placed) {
        if (item.x < other.x + other.width + 24 && item.x + item.width + 24 > other.x && item.y < other.y + other.height + 24 && item.y + item.height + 24 > other.y && (expanded.has(item.node.id) || expanded.has(other.node.id))) {
          if (item.base.x > other.base.x + NODE_WIDTH / 2) item.x = other.x + other.width + 72;
          else item.y = other.y + other.height + 48;
        }
      }
      placed.push(item);
    }
    return placed.flatMap(item => [{ node: item.node, base: item.base, x: item.x, y: item.y, width: item.width, height: item.height, ancestors, parent: ancestors.at(-1), visible: ancestors.every(id => expanded.has(id)) },
      ...item.children.map(child => ({ ...child, x: child.x + item.x + 24 - item.left, y: child.y + item.y + 88 - item.top }))]);
  }
  const automatic = scope(nodes, []);
  const deltas = new Map(automatic.map(point => [point.node.id, {
    x: (positions[point.node.id]?.x ?? point.base.x) - point.base.x,
    y: (positions[point.node.id]?.y ?? point.base.y) - point.base.y,
  }]));
  // Manual placement is a translation over structural layout, never collision input.
  // Only expansion changes structural spacing; dragging cannot repel its own target.
  const placed = automatic.map(point => {
    const delta = [point.node.id, ...point.ancestors].map(id => deltas.get(id)!);
    return { ...point, base: positions[point.node.id] ?? point.base,
      x: point.x + delta.reduce((sum, value) => sum + value.x, 0),
      y: point.y + delta.reduce((sum, value) => sum + value.y, 0) };
  });
  for (const point of [...placed].reverse()) if (expanded.has(point.node.id)) {
    for (const child of placed.filter(item => item.parent === point.node.id)) {
      point.width = Math.max(point.width, child.x + child.width - point.x + 24);
      point.height = Math.max(point.height, child.y + child.height - point.y + 28);
    }
  }
  return placed;
}
