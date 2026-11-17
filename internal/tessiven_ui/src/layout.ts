import type { GraphLayoutEngine, GraphLayoutOptions } from '@floegence/floe-webapp-core/graph';
import { projectCanvas, projectLayoutOptions, type NodeServiceScope, type Projection } from './projection';
import type { RenderModel } from './types';

/** Canvas and preview share the same canonical spatial map, including after reopening. */
export async function layoutCanvasGeometry(
  engine: GraphLayoutEngine,
  model: RenderModel,
  projection: Projection,
  placement?: GraphLayoutOptions,
  serviceScope: NodeServiceScope = 'all',
) {
  const groups = [...projection.cards.values()].filter(card => card.kind === 'group');
  const options = placement ?? projectLayoutOptions(model, projection);
  if (!placement && groups.length && groups.every(card => !card.expanded)) {
    // Direction can be expressed by authored coordinates without a direction
    // field. Resolve the complete layout before compressing its visible peers;
    // never guess direction from names, edges, aspect ratio or a default axis.
    const selectedNodes = Object.fromEntries(groups.flatMap(card => card.selectedNode ? [[card.group.id, card.selectedNode]] : []));
    const expanded = projectCanvas(model, new Set((model.groups ?? []).map(group => group.id)), selectedNodes, serviceScope);
    const reference = await engine.layout(expanded.graph, { ...projectLayoutOptions(model, expanded), routing: 'none' });
    const visible = new Map(projection.graph.nodes.map(node => [node.id, node]));
    options.positions = reference.nodes.filter(node => visible.has(node.id)).map(node => {
      const card = visible.get(node.id)!;
      // Summaries retain the container's top and horizontal center. Different
      // group widths therefore keep their column instead of forming a staircase.
      return { nodeId: node.id, x: node.x + (node.width - card.width) / 2, y: node.y };
    });
    options.layers = undefined;
    options.positionMode = 'compressed';
  }
  return engine.layout(projection.graph, { ...options, routing: 'none' });
}
