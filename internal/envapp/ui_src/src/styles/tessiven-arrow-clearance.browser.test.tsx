import '../index.css';
import '../../../../tessiven_ui/src/tessiven.css';
import '@floegence/floe-webapp-core/graph.css';
import { createGraphLayoutEngine, GraphCanvas, fitGraphViewport, type GraphLayout } from '@floegence/floe-webapp-core/graph';
import { render } from 'solid-js/web';
import { page } from 'vitest/browser';
import { expect, it } from 'vitest';
import { canvasRoutingOptions } from '../../../../tessiven_ui/src/projection';

// A peer blocks the direct approach, reproducing the tiny turn into the target's top-left corner.
const geometry = (): GraphLayout => ({
  nodes: [
    { id: 'source', label: 'Gateway', x: -320, y: 140, width: 220, height: 158 },
    { id: 'group', label: 'Application services', kind: 'group', x: 0, y: 0, width: 688, height: 480 },
    { id: 'a', label: 'Application A', parentId: 'group', x: 32, y: 112, width: 280, height: 324 },
    { id: 'b', label: 'Application B', parentId: 'group', x: 376, y: 112, width: 280, height: 324 },
  ],
  edges: [{ id: 'in', source: 'source', target: 'b', label: '4', sections: [] }],
  bounds: { x: -320, y: 0, width: 1008, height: 480 },
});
it.each([0, 1, 2, 3])('leaves straight arrow approaches and corner clearance after %s quarter turns', async rotation => {
  const engine = createGraphLayoutEngine();
  try {
    const input = geometry();
    for (let i = 0; i < rotation; i++) for (const n of input.nodes) {
      const { x, y, width, height } = n;
      Object.assign(n, { x: -y - height, y: x, width: height, height: width });
    }
    const original = JSON.stringify(input.nodes);
    const edges = await engine.route(input, input.edges, canvasRoutingOptions);
    expect(JSON.stringify(input.nodes)).toBe(original);
    const path = edges[0].sections[0];
    const target = input.nodes.find(n => n.id === 'b')!;
    const end = path.at(-1)!, previous = path.at(-2)!;
    expect(Math.abs(end.x - previous.x) + Math.abs(end.y - previous.y)).toBeGreaterThanOrEqual(24);
    const corners = [{ x: target.x, y: target.y }, { x: target.x + target.width, y: target.y },
      { x: target.x, y: target.y + target.height }, { x: target.x + target.width, y: target.y + target.height }];
    expect(Math.min(...corners.map(c => Math.abs(end.x - c.x) + Math.abs(end.y - c.y)))).toBeGreaterThanOrEqual(24);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      expect(a.x === b.x || a.y === b.y).toBe(true);
      for (const n of input.nodes.filter(n => n.id !== 'group'))
        expect(Math.max(a.x, b.x) <= n.x || Math.min(a.x, b.x) >= n.x + n.width || Math.max(a.y, b.y) <= n.y || Math.min(a.y, b.y) >= n.y + n.height).toBe(true);
    }
    if (rotation !== 0) return;
    await page.viewport(1200, 720);
    const host = document.createElement('div'); host.className = 'tessiven dark';
    host.style.cssText = 'width:1200px;height:720px;position:relative'; document.body.append(host);
    const result = { ...input, edges };
    const dispose = render(() => <GraphCanvas ariaLabel="Arrow clearance qualification" layout={result} viewport={fitGraphViewport(result.bounds, { width: 1200, height: 720 }, 64)} onViewportChange={() => {}}
      selected={{ kind: 'node', id: 'b' }}
      renderNode={node => <section class="tessiven-node"><header><strong>{node.label}</strong></header></section>}
      renderGroup={node => <section class="tessiven-group" data-expanded="true"><header><strong>{node.label}</strong></header></section>} />, host);
    try { await page.screenshot({ element: host, path: '../../.vitest-attachments/tessiven-arrow-clearance.png' }); }
    finally { dispose(); host.remove(); }
  } finally { engine.dispose(); }
});
