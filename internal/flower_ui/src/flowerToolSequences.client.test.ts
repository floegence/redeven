import { createComputed, createMemo, createRoot, createSignal, getListener } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { createStore } from 'solid-js/store';
import { createFlowerSequenceTokens, createFlowerSequenceTurns, projectFlowerToolSequences } from './flowerToolSequences';
import type { FlowerTimelineEntry, FlowerRenderableMessageBlock } from './flowerTimelineProjection';

it('does not reindex retained message tokens on tail admission or reorder', () => createRoot(dispose => {
  try {
    type Message = Extract<FlowerTimelineEntry, { type: 'message' }>;
    const row = (id: string): Message => ({ type: 'message', key: id,
      message: { id, turn_id: 'turn', role: 'assistant', content: id, status: 'complete', created_at_ms: 1 },
      blocks: [{ type: 'content', key: id, block_index: 0, block_type: 'markdown', content: id }] });
    const history = Array.from({ length: 600 }, (_, index) => row('history-' + index));
    const retained = new Set(history);
    const next = row('arrival');
    const [entries, setEntries] = createSignal<readonly Message[]>(history);
    const tokens = createFlowerSequenceTokens(entries);
    const first = tokens().get(history[0]);
    const writes = vi.spyOn(Map.prototype, 'set');
    let retainedWrites: number;
    try {
      setEntries([...history, next]);
      expect(tokens().get(next)).toEqual([null]);
      setEntries([next, ...history.slice().reverse()]);
      expect(tokens().get(history[0])).toBe(first);
      retainedWrites = writes.mock.calls.filter(([key, value]) => retained.has(key) && typeof value !== 'number').length;
    } finally { writes.mockRestore(); }
    expect(retainedWrites).toBe(0);
    setEntries([next, next]);
    expect(tokens().get(history[0])).toBeUndefined();
    setEntries([next]);
    expect(tokens().get(next)).toEqual([null]);
    setEntries([]);
    expect(tokens().get(next)).toBeUndefined();
  } finally { dispose(); }
}));

it('reuses proven prose-delimited groups and invalidates changed prefix facts', () => createRoot(dispose => {
  try {
    type Message = Extract<FlowerTimelineEntry, { type: 'message' }>;
    let reads = 0;
    const [boundary, setBoundary] = createSignal('prose');
    const row = (index: number): Message => {
      const id = `item-${index}`;
      return { type: 'message', get key() { reads++; return id; },
        message: { id, thread_id: 'thread', turn_id: 'turn', run_id: 'run', role: 'assistant', content: '', status: 'complete', canonical_ordinal: index + 1, created_at_ms: 1 },
        blocks: index % 3 === 1 ? [{ type: 'tool_preview', key: id, block_index: 0, block: { type: 'tool-call-preview', call: {
          thread_id: 'thread', turn_id: 'turn', run_id: 'run', logical_request_id: id, attempt_id: id, attempt_epoch: 1, call_id: id, name: 'read', arguments_complete: true, preview: null,
        } } }] : [{ type: 'content', key: id, block_type: index % 3 === 0 ? 'thinking' : 'text', block_index: 0, get content() { return index === 2 ? boundary() : id; } }],
      };
    };
    const history = Array.from({ length: 2400 }, (_, index) => row(index));
    const [entries, setEntries] = createSignal<readonly Message[]>(history);
    const tokens = createFlowerSequenceTokens(entries);
    const turns: never[] = [];
    let previous: ReturnType<typeof projectFlowerToolSequences> | undefined;
    const project = (breaks?: Set<string>) => projectFlowerToolSequences(entries(), 'thread', turns, previous, breaks, undefined, tokens());
    previous = project();
    setEntries([...history, row(2400), row(2401)]);
    reads = 0;
    const extended = project();
    expect(reads).toBeLessThan(200);
    expect(extended.groups.size).toBe(801);
    const check = (breaks?: Set<string>) => {
      const expected = projectFlowerToolSequences(entries(), 'thread', turns, previous, breaks);
      const actual = project(breaks);
      expect(actual).toEqual(expected);
      previous = actual;
    };
    previous = extended;
    setBoundary(''); check();
    setBoundary('restored'); check();
    setEntries([row(3000), ...entries()]); check();
    setEntries([...entries().slice(5), ...entries().slice(0, 5)]); check();
    check(new Set(['item-601']));
  } finally { dispose(); }
}));

it('keeps ordered projection subscriptions bounded as retained entries grow', () => createRoot(dispose => {
  try {
    const rows: FlowerTimelineEntry[] = Array.from({ length: 2400 }, (_, i) => ({ type: 'message', key: 'row-' + i,
      message: { id: 'row-' + i, thread_id: 'thread', turn_id: 'turn', run_id: 'run', role: 'assistant', content: 'Text', status: 'complete', created_at_ms: 1 },
      blocks: [{ type: 'content', key: 'row-' + i, block_index: 0, block_type: 'markdown', content: 'Text' }],
    }));
    const [entries, setEntries] = createSignal<readonly FlowerTimelineEntry[]>(rows);
    const tokens = createFlowerSequenceTokens(entries);
    let sources = 0;
    const projection = createMemo(() => {
      const value = projectFlowerToolSequences(entries(), 'thread', [], undefined, undefined, undefined, tokens());
      sources = (getListener() as unknown as { sources: unknown[] }).sources.length;
      return value;
    });
    createComputed(projection);
    expect(sources).toBeLessThanOrEqual(3);
    setEntries([...rows, { ...rows[0], key: 'next' }]);
    expect(sources).toBeLessThanOrEqual(3);
  } finally { dispose(); }
}));

it('reprojects only at content boundaries while preserving every live character', () => createRoot(dispose => {
  try {
    const [text, setText] = createSignal('');
    const block: Extract<FlowerRenderableMessageBlock, { type: 'content' }> = {
      type: 'content', key: 'tail:0', block_type: 'markdown', block_index: 0, get content() { return text(); },
    };
    const entries: FlowerTimelineEntry[] = [{ type: 'message', key: 'tail', blocks: [block],
      message: { id: 'tail', thread_id: 'thread', turn_id: 'turn', run_id: 'run', role: 'assistant', content: '', status: 'streaming', live: true, created_at_ms: 1 } }];
    const sequenceTokens = createFlowerSequenceTokens(() => entries);
    let projections = 0;
    const project = createMemo(() => { projections++; return projectFlowerToolSequences(entries, 'thread', [], undefined, new Set(), { hasBefore: false, hasAfter: false }, sequenceTokens()); });
    createComputed(project);
    expect(projections).toBe(1);
    setText('  '); expect(projections).toBe(1);
    setText('First'); expect(projections).toBe(2);
    for (let i = 0; i < 300; i++) setText(previous => previous + '中🌸');
    expect(projections).toBe(2);
    expect(block.content).toBe('First' + '中🌸'.repeat(300));
    setText(''); expect(projections).toBe(3);
  } finally { dispose(); }
}));

it('classifies retained rows once and follows live, body, preview and replacement boundaries', () => createRoot(dispose => {
  try {
    type Message = Extract<FlowerTimelineEntry, { type: 'message' }>;
    let historicalReads = 0;
    const history: Message[] = Array.from({ length: 600 }, (_, index) => ({ type: 'message', key: 'history-' + index,
      message: { id: 'history-' + index, thread_id: 'thread', turn_id: 'turn', run_id: 'run', get role() { historicalReads++; return 'assistant' as const; }, content: '', status: 'complete', created_at_ms: 1 },
      blocks: [{ type: 'content', key: 'history-' + index, block_index: 0, block_type: 'thinking',
        content: 'Retained reasoning' }],
    }));
    const [live, setLive] = createStore({ live: true, body_pending: { kind: 'text' as const, bytes: 400 }, text: '' });
    const tail: Message = { type: 'message', key: 'tail', message: { ...history[0].message, id: 'tail',
      get live() { return live.live; }, get body_pending() { return live.body_pending; } },
      blocks: [{ type: 'content', key: 'tail', block_index: 0, block_type: 'thinking', get content() { return live.text; } }] };
    const [entries, setEntries] = createSignal<readonly FlowerTimelineEntry[]>([...history, tail]);
    const tokens = createFlowerSequenceTokens(entries);
    const prior = tokens().get(history[0])!;
    // Count classification reads, independently of ordered-list invalidation.
    historicalReads = 0;
    for (let index = 0; index < 100; index++) {
      setLive('text', 'reasoning '.repeat(index + 1));
      setEntries([...history, tail]);
    }
    expect(tokens().get(history[0])!).toBe(prior);
    expect(historicalReads).toBe(0);
    expect(tokens().get(tail)![0]).toMatchObject({ active: true });
    setLive('live', false);
    expect(tokens().get(tail)![0]).toMatchObject({ active: false });
    const prose: Message = { ...tail, blocks: [{ ...tail.blocks[0], block_type: 'text', get content() { return live.text; } } as Extract<FlowerRenderableMessageBlock, { type: 'content' }>] };
    setLive('text', ''); setEntries([prose]);
    expect(tokens().get(prose)!).toEqual([{ gap: true }]);
    setLive('text', 'Now visible');
    expect(tokens().get(prose)![0]).toBeNull();
    const [preview, setPreview] = createStore({ call: { thread_id: 'thread', turn_id: 'turn', run_id: 'run', logical_request_id: 'request',
      attempt_id: 'attempt', attempt_epoch: 1, call_id: 'call', name: 'write', arguments_complete: false, preview: { display_name: 'First label' } } });
    const tool: Message = { ...tail, key: 'tool', blocks: [{ type: 'tool_preview', key: 'tool', block_index: 0,
      block: { type: 'tool-call-preview', get call() { return preview.call; } } }] };
    setEntries([tool]);
    const grouped = projectFlowerToolSequences([tail, tool], 'thread');
    expect(tokens().get(tool)![0]).toMatchObject({ active: true });
    setPreview('call', { ...preview.call, preview: { display_name: 'Updated label' } });
    expect(projectFlowerToolSequences([tail, tool], 'thread', [], grouped)).toBe(grouped);
    for (const source of [[...history, tail], [prose], [tool], []]) {
      setEntries(source);
      expect(projectFlowerToolSequences(source, 'thread', [], undefined, undefined, undefined, tokens()))
        .toEqual(projectFlowerToolSequences(source, 'thread'));
    }
    setEntries([]);
    const afterRemoval = historicalReads;
    setLive('text', 'Disposed');
    expect(historicalReads).toBe(afterRemoval);
  } finally { dispose(); }
}));


it('publishes sequence turns only when identity or settlement changes', () => createRoot(dispose => {
  try {
    const turn = { turn_id: 'turn', run_id: 'run', started_at: '2026-01-01', elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, final_item_ids: [], intermediate_item_ids: [], final_boundary_complete: false };
    const [turns, setTurns] = createSignal<readonly import('./contracts/flowerSurfaceContracts').FlowerRuntimeTurn[]>([turn]);
    const facts = createFlowerSequenceTurns(turns);
    let publications = 0;
    createComputed(() => { facts(); publications++; });
    for (let i = 0; i < 600; i++) setTurns([{ ...turn, intermediate_item_ids: ['part-' + i] }]);
    expect(publications).toBe(1);
    setTurns([{ ...turn, outcome: 'completed', ended_at: '2026-01-02' }]);
    expect(publications).toBe(2);
    setTurns([{ ...turn, run_id: 'retry' }]);
    expect(publications).toBe(3);
    setTurns([turn, turn]);
    expect(publications).toBe(4);
    expect(facts()).toHaveLength(2);
    setTurns([]);
    expect(publications).toBe(5);
  } finally { dispose(); }
}));
