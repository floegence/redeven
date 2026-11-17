import { describe, expect, it } from 'vitest';
import { definitionEdits } from './definitionEdits';
import type { Definition } from './api';
const definition = (): Definition => ({
  format: 2,
  title: 'Work',
  goal: 'Goal',
  model: 'm',
  working_directory: '/work',
  max_concurrent: 2,
  timeout_seconds: 60,
  allow_partial: false,
  nodes: [
    {
      id: 'block',
      kind: 'parallel',
      title: 'Block',
      concurrency: 2,
      steps: [
        {
          id: 'task',
          kind: 'task',
          title: 'Task',
          instruction: 'Keep this instruction',
          parameters: { http: { timeout: 30 }, other: 'retained' },
        },
      ],
    },
  ],
});
describe('canvas edit intent', () => {
  it('sends only a nested leaf and keeps all other content out of the request', () => {
    const base = definition(),
      next = structuredClone(base);
    (
      next.nodes[0].steps![0].parameters as { http: { timeout: number } }
    ).http.timeout = 45;
    expect(definitionEdits(base, next)).toEqual([
      {
        op: 'set',
        target: { node_path: ['block', 'task'] },
        path: '/parameters/http/timeout',
        value: 45,
      },
    ]);
  });
  it('keeps absent versus empty items meaningful', () => {
    const base = definition(),
      next = structuredClone(base);
    next.nodes[0].items = [];
    expect(definitionEdits(base, next)).toEqual([
      {
        op: 'set',
        target: { node_path: ['block'] },
        path: '/items',
        value: [],
      },
    ]);
  });
  it('addresses references by ID and business array indexes with expectations', () => {
    const base = definition();
    base.nodes[0].references = [
      {
        id: 'guide',
        kind: 'text',
        mode: 'fixed',
        label: 'Guide',
        value: 'Before',
      },
    ];
    base.nodes[0].parameters = { list: [1, 2] };
    const next = structuredClone(base);
    next.nodes[0].references![0].value = 'After';
    next.nodes[0].parameters = { list: [1, 3] };
    expect(definitionEdits(base, next)).toContainEqual({
      op: 'set',
      target: {
        node_path: ['block'],
        member: { collection: 'references', id: 'guide' },
      },
      path: '/value',
      value: 'After',
    });
    expect(definitionEdits(base, next)).toContainEqual({
      op: 'set',
      target: { node_path: ['block'] },
      path: '/parameters/list/1',
      value: 3,
      expect: { exists: true, value: 2 },
    });
  });
  it('uses anchored moves for reordering and no operation for object key order', () => {
    const base = definition();
    base.nodes.push({
      id: 'last',
      kind: 'task',
      title: 'Last',
      instruction: 'Work',
    });
    const next = structuredClone(base);
    next.nodes.reverse();
    expect(definitionEdits(base, next)).toEqual([
      {
        op: 'move',
        target: { node_path: ['block'] },
        destination: { target: { node_path: [] }, path: '/nodes' },
      },
    ]);
    expect(
      definitionEdits(base, {
        ...base,
        nodes: base.nodes.map((n) => ({ ...n })),
      }),
    ).toEqual([]);
  });
});
