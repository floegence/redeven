import { describe, expect, it, vi } from 'vitest';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';
import type { FlowerActivityItem, FlowerParentEvent, FlowerRuntimeTurn } from './contracts/flowerSurfaceContracts';
import { projectFlowerToolSequences } from './flowerToolSequences';
import { directReadingAnswer, foldableTurnActivity, projectReadingProcess, readingActivityGroups, reconcileReadingCalls } from './flowerReadingActivityGroups';
import { createFlowerReadingDocument, readingRoot, type ReadingNode } from './flowerReadingDocument';

type Message = Extract<FlowerTimelineEntry, { type: 'message' }>;
const text = (id: string, thinking = false): Message => ({ type: 'message', key: id,
  message: { id, role: 'assistant', content: '', created_at_ms: 1, status: 'complete', thread_id: 'thread', turn_id: 'turn', run_id: 'run' },
  blocks: [{ type: 'content', key: id, block_index: 0, block_type: thinking ? 'thinking' : 'text', content: id }],
});
const emptyLiveText = (id: string): Message => ({ ...text(id),
  message: { ...text(id).message, live: true, status: 'streaming' },
  blocks: [{ type: 'content', key: id, block_index: 0, block_type: 'text', content: '' }],
});
const tool = (id: string, overrides: Partial<FlowerActivityItem> = {}): Message => ({ ...text(id), blocks: [{
  type: 'activity', key: id, block_index: 0, block: { type: 'activity-timeline', schema_version: 1,
    thread_id: 'thread', run_id: 'run', turn_id: 'turn',
    summary: { status: 'success', severity: 'quiet', needs_attention: false, total_items: 1, counts: { success: 1 } },
    items: [{ item_id: id, tool_id: id, tool_name: 'terminal_exec', kind: 'tool', status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false, ...overrides }],
  },
}] });
const scopedTool = (id: string, runID: string, overrides: Partial<FlowerActivityItem> = {}): Message => {
  const value = tool(id, overrides);
  const block = value.blocks[0];
  if (block.type !== 'activity') throw new Error('test tool fixture must be an activity');
  return { ...value, message: { ...value.message, run_id: runID }, blocks: [{ ...block, block: { ...block.block, run_id: runID } }] };
};
const toolPreview = (id: string, name: string): Message => ({ ...text(id), blocks: [{
  type: 'tool_preview', key: `activity:${id}`, block_index: 0, block: { type: 'tool-call-preview', call: {
    thread_id: 'thread', turn_id: 'turn', run_id: 'run', logical_request_id: 'request',
    attempt_id: 'attempt', attempt_epoch: 0, call_id: id, name, arguments_complete: true, preview: null,
  } },
}] });
const runtimeTurn = (changes: Partial<FlowerRuntimeTurn> = {}): FlowerRuntimeTurn => ({
  turn_id: 'turn', run_id: 'run', started_at: '2026-10-21T10:00:00Z', elapsed_ms: 0, waiting_ms: 0,
  work_duration_ms: 0, final_item_ids: [], final_boundary_complete: false, ...changes,
});
const parentEvent = (id: string, kind: FlowerParentEvent['kind'] = 'completed'): FlowerTimelineEntry => ({
  type: 'parent_event', key: `parent-event:${id}`, event: {
    id, parent_thread_id: 'thread', parent_turn_id: 'turn', source_thread_id: `child-${id}`,
    source_turn_id: `child-turn-${id}`, source_run_id: `child-run-${id}`, source_entry_id: `child-entry-${id}`,
    kind, received_at: '2026-10-21T10:00:00Z', admitted: true,
  },
});

describe('consecutive tool presentation', () => {
  it('keeps seven calls in order when a middle command settles as canceled', () => {
    const entries = [tool('one'), tool('two'), tool('three'), tool('command', { status: 'running' }), tool('five'), tool('six', { status: 'error' }), tool('seven')];
    const before = projectFlowerToolSequences(entries);
    const settled = [...entries];
    settled[3] = tool('command', { status: 'canceled', severity: 'warning' });
    const after = projectFlowerToolSequences(settled, undefined, [], before);
    const original = [...before.groups.values()][0];
    expect([...after.groups.values()]).toMatchObject([{ key: original.key, nodeKeys: original.nodeKeys, toolCount: 7, failedCount: 1, canceledCount: 1 }]);
  });
  it('joins the published groups through the canceled item only within its execution', () => {
    const base = { turn_id: 'turn', run_id: 'run', revision: 1, created_at: '' };
    const left: ReadingNode = { ...base, key: { kind: 'sequence', id: 'left' }, tool_count: 3 };
    const right = { ...left, key: { ...left.key, id: 'right' }, failure_count: 1 };
    const command: ReadingNode = { ...base, key: { kind: 'item', id: 'command' }, tool: { name: 'terminal_exec', status: 'canceled', facts: 32 } };
    expect(readingActivityGroups([left, command, right])).toMatchObject([{ key: left.key, parts: [left, command, right], tool_count: 7, failure_count: 1, canceled_count: 1 }]);
    for (const facts of [33, 96, 160]) {
      const boundary = { ...command, tool: { ...command.tool!, facts } };
      expect(readingActivityGroups([left, boundary, right])).toEqual([left, boundary, right]);
    }
    expect(readingActivityGroups([left, { ...command, run_id: 'other' }, right])).toHaveLength(3);
  });
  it('only synthesizes a settled heading for the known trailing tool of the active process', () => {
    const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '' };
    const call = (id: string, status = 'success'): ReadingNode => ({ ...process, key: { kind: 'item', id }, tool: { name: 'terminal_exec', status } });
    const blank: ReadingNode = { ...process, key: { kind: 'item', id: 'blank' }, item: { kind: 'assistant', text: ' ', canonical_ordinal: 2 } };
    const project = (rows: ReadingNode[], after = false, owner = process) => projectReadingProcess({
      initialized: () => true, hasMore: (_, direction) => after && direction === 'after', rows: () => rows,
    }, process.key, { process: owner, threadID: 'thread', entries: [] }).rows[0].sequence_previews?.map(item => item.item_id);
    const completed = [call('first'), blank, call('last', 'error')];
    expect(project(completed)).toEqual(['last']);
    expect(project([call('first'), blank, call('last', 'canceled')])).toBeUndefined();
    expect(project([call('first', 'running'), ...completed.slice(1)])).toEqual(['first']);
    expect(project(completed, true)).toBeUndefined();
    expect(project(completed, false, { ...process, run_id: 'retry' })).toBeUndefined();
    expect(project([...completed, { ...blank, key: { kind: 'item', id: 'next' }, item: { ...blank.item!, text: 'Next step' } }])).toBeUndefined();
    expect(project([call('first'), blank, { ...process, key: { kind: 'sequence', id: 'unknown' }, tool_count: 2 }])).toBeUndefined();
  });
  it('excludes reasoning from process membership without mutating the reading page or grouping a single tool', () => {
    const thought: ReadingNode = { key: { kind: 'item', id: 'thought' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '',
      item: { kind: 'thinking', text: 'Private reasoning', canonical_ordinal: 1 } };
    const call: ReadingNode = { ...thought, key: { kind: 'item', id: 'call' }, item: undefined, tool: { name: 'file_read', status: 'success' } };
    const rows = Object.freeze([thought, call]);
    expect(readingActivityGroups([thought])).toEqual([]);
    expect(readingActivityGroups(rows)).toEqual([call]);
    expect(rows[0].item?.text).toBe('Private reasoning');
  });
  it('only presents provisional answer text from one execution without a process heading', () => {
    const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '' };
    const item = { kind: 'assistant' as const, text: 'Checking.', canonical_ordinal: 1 };
    const first: ReadingNode = { ...process, key: { kind: 'item', id: 'first' }, item };
    const body: ReadingNode = { ...first, key: { kind: 'item', id: 'last' }, item: { kind: 'assistant', canonical_ordinal: 2,
      body: { field: 'content', bytes: 7120, preview_bytes: 0, source_id: 'last' } } };
    expect(directReadingAnswer(process, [first, body])).toBe(true);
    expect(directReadingAnswer(process, [])).toBe(false);
    for (const other of [
      { ...first, run_id: 'retry' }, { ...first, turn_id: 'other' }, { ...first, item: { ...item, final: true } },
      { ...first, item: { ...item, deferred: { sha256: 'pending', interaction: true } } },
      { ...first, item: undefined, tool: { name: 'file_read', status: 'success' } },
      { ...first, item: { ...item, kind: 'user' as const } }, { ...process, key: { kind: 'sequence' as const, id: 'tools' } },
    ]) expect(directReadingAnswer(process, [first, other])).toBe(false);
  });
  it('projects the same chronological group across cold, mixed and published inputs', () => {
    const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '' };
    const first: ReadingNode = { ...process, key: { kind: 'item', id: 'first' }, tool: { name: 'file_read', status: 'success' } };
    const intro: ReadingNode = { ...process, key: {kind: 'item', id: 'intro'}, item: { kind: 'assistant', text: 'Progress', canonical_ordinal: 1 } };
    const key = { kind: 'sequence' as const, id: 'first' };
    const group: ReadingNode = { ...process, key, tool_count: 2 };
    const live = [tool('first'), tool('second')];
    const project = (rows: ReadingNode[], entries: readonly Message[], gap = false) => projectReadingProcess({ rows: () => rows, initialized: () => true, hasMore: (_, direction) => gap && direction === 'after' }, process.key, { threadID: 'thread', process, entries });
    for (const prefix of [[], [intro]]) {
      for (const [rows, drafts] of [[[], live], [[first], live], [[first], live.slice(1)], [[group], live], [[group], []]] as const) {
        expect(project([...prefix, ...rows], drafts).rows.map(row => row.key)).toEqual([...prefix.map(row => row.key), key]);
      }
    }
    expect(project([first], live.slice(0, 1)).rows).toEqual([first]);
    expect(project([intro], [tool('a'), text('boundary'), tool('b'), tool('c')]).rows.map(row => row.key)).toEqual([
      intro.key, { kind: 'item', id: 'a' }, { kind: 'item', id: 'boundary' }, { kind: 'sequence', id: 'b' },
    ]);
    expect(project([first], live, true).rows).toEqual([first]);
    expect(project([first], [scopedTool('other', 'other-run')]).rows).toEqual([first]);
    const unapplied = tool('goal', { tool_name: 'goal_manage', payload: { goal: { operation: 'set', applied: false } } });
    expect(project([first], [unapplied, ...live]).rows.map(row => row.key)).toEqual([key]);
    expect([...projectFlowerToolSequences([live[0], unapplied, live[1]]).groups.values()]).toMatchObject([{ toolCount: 3 }]);
  });
  it('uses the ordinary live tool rules throughout an agent goal set', () => {
    const project = (item: Partial<FlowerActivityItem>) => [...projectFlowerToolSequences([
      tool('first'), tool('subject', item), tool('last'),
    ]).groups.values()];
    for (const status of ['pending', 'running', 'success', 'error', 'canceled', 'unknown', 'declined', 'waiting'] as const) {
      const expected = project({ status });
      for (const payload of [{ operation: 'set' }, { goal: { operation: 'set', applied: false } }]) {
        expect(project({ status, tool_name: 'goal_manage', payload }), status).toEqual(expected);
      }
    }
    const set = { tool_name: 'goal', payload: { goal: { operation: 'set', applied: true } } };
    expect(project({ ...set, requires_approval: true })).toEqual([]);
    expect(project({ ...set, chips: [{ kind: 'effect_outcome', value: 'uncertain', label: 'Unknown' }] })).toEqual([]);
    expect(project({ tool_name: 'goal_manage', payload: { operation: 'review' } })).toEqual([]);
    expect(project({ tool_name: 'goal_manage', payload: { operation: 'delete' } })).toEqual([]);
  });
  it('folds a published goal set like any tool and counts its outcome once across a linked receipt', () => {
    const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, revision: 1, created_at: '', turn_id: 'turn', run_id: 'run' };
    const first: ReadingNode = { ...process, key: { kind: 'sequence', id: 'first' }, tool_count: 2 };
    const last: ReadingNode = { ...first, key: { kind: 'sequence', id: 'last' } };
    const receipt: ReadingNode = { ...process, key: { kind: 'item', id: 'receipt' }, item: { kind: 'goal', source_tool_item_id: 'goal', canonical_ordinal: 4 } };
    const set = (status: string, facts = 8): ReadingNode => ({ ...process, key: { kind: 'item', id: 'goal' },
      tool: { name: 'goal_manage', status, facts, goal: { operation: 'set', version: 1, applied: status === 'success' } } });
    for (const call of [set('running'), set('success'), set('error', 10), set('canceled', 40)]) {
      const status = call.tool!.status;
      expect(foldableTurnActivity(call), status).toBe(true);
      const rows = [first, call, ...(status === 'success' ? [receipt] : [])];
      expect(readingActivityGroups([...rows, last])).toMatchObject([{ key: first.key, parts: [first, call, last],
        tool_count: 5, failure_count: Number(status === 'error'), canceled_count: Number(status === 'canceled') }]);
      const active = projectReadingProcess({ initialized: () => true, hasMore: () => false, rows: () => rows }, process.key,
        { process, threadID: 'thread', entries: [] });
      expect(active.rows[0].sequence_previews?.map(item => item.item_id)).toEqual(status === 'canceled' ? undefined : ['goal']);
    }
    for (const boundary of [set('success', 9), set('success', 72), set('success', 136), set('unknown'), set('declined'), { ...set('success'), run_id: 'retry' }]) {
      expect(readingActivityGroups([first, boundary, last])).toEqual([first, boundary, last]);
    }
  });
  it('requires a matching process tail and forgets prior ownership on a run or generation change', async () => {
    const execution = { turn_id: 'turn', run_id: 'run' };
    const process: ReadingNode = { ...execution, key: { kind: 'process', id: 'turn' }, revision: 1, created_at: '' };
    const group: ReadingNode = { ...process, key: { kind: 'sequence', id: 'first' }, tool_count: 2 };
    const model = createFlowerReadingDocument('thread', async ({ parent }) => ({ thread_id: 'thread', generation: 1, parent,
      leaf_id: parent.kind ? 'next' : 'start', nodes: parent.kind ? [group] : [process] }), () => {});
    try {
      await model.read(readingRoot, 'before');
      await model.open(readingRoot, process.key, 'before', true);
      const live = [tool('first'), tool('next')];
      const observed = reconcileReadingCalls(model, 'thread', execution, process, 'start', live);
      expect(observed.entries).toEqual([]);
      expect(observed.owners.has('first')).toBe(true);
      expect(reconcileReadingCalls(model, 'thread', execution, process, 'next', live, observed).entries).toEqual([]);
      model.acceptOpening({ thread_id: 'thread', generation: 2, leaf_id: 'next', parent: readingRoot, nodes: [process] });
      const fresh = reconcileReadingCalls(model, 'thread', execution, process, 'next', live, observed);
      expect(fresh.entries).toEqual(live);
      const retry = scopedTool('first', 'retry');
      const replaced = reconcileReadingCalls(model, 'thread', { ...execution, run_id: 'retry' }, undefined, 'pending', [retry], fresh);
      expect(replaced.entries).toEqual([]);
      expect(replaced.placed.size).toBe(0);
    } finally { model.dispose(); }
  });
  it.each(['before', 'after'] as const)('bounds automatic tool members when paging %s and restores the evicted edge', async direction => {
    const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, revision: 1, created_at: '' };
    const groups: ReadingNode[] = Array.from({ length: 240 }, (_, index) => ({
      ...process, key: { kind: 'sequence', id: String(index) }, tool_count: 1,
    }));
    const edge = direction === 'before' ? groups[239] : groups[0];
    const reverse = direction === 'before' ? 'after' : 'before';
    let protectedID = edge.key.id;
    const model = createFlowerReadingDocument('thread', async ({ parent, direction, cursor, start_at }) => {
      const page = { thread_id: 'thread', generation: 1, parent, leaf_id: 'leaf' };
      if (parent.kind === 'sequence') return { ...page, nodes: [{ ...process, key: { kind: 'item' as const, id: parent.id } }] };
      const before = direction === 'before';
      const offset = start_at ? Number(start_at.id) : cursor ? Number(cursor.anchor.id) + (before ? -1 : 1) : before ? groups.length - 1 : 0;
      const nodes = before ? groups.slice(Math.max(0, offset - 39), offset + 1) : groups.slice(offset, offset + 40);
      const anchor = (before ? nodes[0] : nodes.at(-1))!.key;
      const more = before ? anchor.id !== '0' : anchor.id !== '239';
      return { ...page, nodes, next: more ? { ...page, scope: 'test', anchor } : undefined };
    }, () => {}, key => key.id === protectedID);
    try {
      model.acceptOpening({ thread_id: 'thread', parent: readingRoot, leaf_id: 'leaf', generation: 1, nodes: [process] });
      await model.open(readingRoot, process.key, direction);
      await model.loadMembers(process.key, edge.key);
      for (let page = 1; page < 5; page++) await model.read(process.key, direction);
      expect(model.rows(process.key)).toContain(edge);
      expect(model.initialized(edge.key)).toBe(true);
      protectedID = '';
      const pinned = direction === 'before' ? groups[150] : groups[89];
      model.expandSequence(process.key, pinned.key);
      await model.loadMembers(process.key, pinned.key);
      await model.read(process.key, direction);
      expect(model.rows(process.key)).toHaveLength(160);
      expect(model.initialized(edge.key)).toBe(false);
      expect(model.initialized(pinned.key)).toBe(true);
      const retained = model.rows(process.key);
      const anchor = direction === 'before' ? retained[0] : retained.at(-1)!;
      await model.loadMembers(process.key, anchor.key);
      model.expandSequence(process.key, anchor.key);
      await model.read(process.key, reverse);
      expect(model.rows(process.key)).toContain(anchor);
      expect(model.rows(process.key)).toHaveLength(199);
      expect(model.expanded(anchor.key)).toBe(true);
      model.close(anchor.key);
      while (model.hasMore(process.key, reverse)) await model.read(process.key, reverse);
      expect(model.rows(process.key)).toHaveLength(160);
      expect(model.rows(process.key)).toContain(edge);
      await model.loadMembers(process.key, edge.key);
      expect(model.rows(edge.key)[0].key.id).toBe(edge.key.id);
    } finally { model.dispose(); }
  });
  it('never records a member page read as a disclosure choice', async () => {
    const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, revision: 1, created_at: '' };
    const group: ReadingNode = { ...process, key: { kind: 'sequence', id: 'first' } };
    const model = createFlowerReadingDocument('thread', async ({ parent }) => ({ thread_id: 'thread', leaf_id: 'leaf', generation: 1, parent,
      nodes: parent.kind === 'process' ? [group] : parent.kind === 'sequence' ? [] : [process] }), () => {});
    try {
      await model.read(readingRoot, 'before');
      await model.open(readingRoot, process.key, 'after', true);
      await model.loadMembers(process.key, group.key);
      expect(model.initialized(group.key)).toBe(true);
      expect(model.expanded(group.key)).toBe(false);
      expect(model.choices().expanded).toEqual([]);
      model.expandSequence(process.key, group.key);
      model.releaseMembers(group.key);
      expect(model.initialized(group.key)).toBe(false);
      expect(model.expanded(group.key)).toBe(true);
      model.close(process.key);
      expect(model.expanded(group.key)).toBe(false);
    } finally { model.dispose(); }
  });
  it('bridges adjacent reading sequences across a confirmed no-op goal review', () => {
    const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, revision: 1, created_at: '', turn_id: 'turn', run_id: 'run' };
    const before: ReadingNode = { ...process, key: { kind: 'sequence', id: 'before' }, tool_count: 3 };
    const review: ReadingNode = { ...process, key: { kind: 'item', id: 'review' }, tool: {
      name: 'goal_manage', status: 'success', facts: 8,
      goal: { operation: 'review', version: 1, applied: false, outcome: 'completed' },
    } };
    const after: ReadingNode = { ...process, key: { kind: 'sequence', id: 'after' }, tool_count: 4 };
    const pendingReview: ReadingNode = { ...review, tool: { ...review.tool!, status: 'running' } };
    const unknownReview: ReadingNode = { ...review, tool: { ...review.tool!, goal: { operation: 'review', version: 1, applied: false } } };

    expect(readingActivityGroups([before, review, after])).toMatchObject([{
      key: before.key,
      parts: [before, review, after],
      tool_count: 8,
    }]);
    expect(foldableTurnActivity(review)).toBe(true);
    expect(readingActivityGroups([before, pendingReview, after])).toEqual([before, pendingReview, after]);
    expect(readingActivityGroups([before, unknownReview, after])).toEqual([before, unknownReview, after]);
  });
  it('retains a finished preview only at the known tail of the matching working execution', () => {
    const entries = [tool('first'), tool('last'), emptyLiveText('placeholder')];
    const turn = runtimeTurn();
    const coverage = { hasAfter: false, hasBefore: false, workingExecution: turn };
    const project = (options: Parameters<typeof projectFlowerToolSequences>[5], turns = [turn]) =>
      [...projectFlowerToolSequences(entries, 'thread', turns, undefined, undefined, options).groups.values()][0];
    const group = project(coverage);
    expect(group.recentToolKey).toBe(group.nodeKeys[1]);
    expect(group.runningCount).toBe(0);
    expect(project({ ...coverage, workingExecution: undefined }).recentToolKey).toBeUndefined();
    expect(project({ ...coverage, workingExecution: { ...turn, run_id: 'other' } }).recentToolKey).toBeUndefined();
    expect(project({ ...coverage, hasAfter: true }).recentToolKey).toBeUndefined();
    expect(project(coverage, [{ ...turn, outcome: 'completed', ended_at: '2026-10-21T10:01:00Z' }]).recentToolKey).toBeUndefined();
  });
  it('updates the visible members even when replacing one active call leaves all counts unchanged', () => {
    const first = projectFlowerToolSequences([tool('first', { status: 'running' }), tool('second')]);
    const next = projectFlowerToolSequences([tool('first'), tool('second', { status: 'running' })], undefined, [], first);
    const [before] = first.groups.values(), [after] = next.groups.values();
    expect(after).toEqual({ ...before, activeKeys: [before.nodeKeys[1]] });
    expect(before.activeKeys).toEqual([before.nodeKeys[0]]);
    expect([...first.members.values()].map(member => member.active)).toEqual([true, false]);
    expect([...next.members.values()].map(member => member.active)).toEqual([false, true]);
  });
  it('isolates confirmed repeated read failures without folding unrelated attempts or unknown gaps', () => {
    const failed = (id: string, cause: string) => tool(id, { tool_name: 'automation_read_definition', status: 'error', chips: [{ kind: 'read_validation', label: 'cause', value: cause }] });
    const calls = [failed('outline', 'unexpected_id'), text('thinking', true), failed('full', 'unexpected_id')];
    const project = (entries: Message[]) => [...projectFlowerToolSequences(entries).groups.values()];
    expect(project(calls)).toMatchObject([{ failedCount: 2 }]);
    expect(project([...calls, failed('receipt', 'not_found'), text('more', true)])).toMatchObject([{ failedCount: 2 }, { failedCount: 1 }]);
    expect(projectFlowerToolSequences(calls, undefined, [], undefined, new Set(['full'])).groups.size).toBe(1);
    expect(project([tool('start'), ...calls, tool('success'), text('next', true)])).toMatchObject([{ failedCount: 2 }, { failedCount: 0 }]);
  });
  it('reuses unchanged sequence summaries while a long active turn adds groups', () => {
    const entries: Message[] = [];
    type Lookup = NonNullable<Parameters<typeof projectFlowerToolSequences>[6]>;
    const tokens = new Map<Message, NonNullable<ReturnType<Lookup['get']>>>();
    const append = (index: number) => {
      const thinking = text('thinking-' + index, true), call = tool('call-' + index), prose = text('prose-' + index);
      entries.push(thinking, call, prose);
      tokens.set(thinking, [{ key: thinking.key, entryKey: thinking.key, scope: 'scope', turnID: 'turn', kind: 'thinking', active: false, failed: false }]);
      tokens.set(call, [{ key: call.key, entryKey: call.key, scope: "scope", kind: "tool", active: false, failed: false }]);
      tokens.set(prose, [null]);
    };
    for (let index = 0; index < 600; index++) append(index);
    const before = projectFlowerToolSequences(entries, 'thread', [], undefined, undefined, undefined, tokens);
    expect(before.groups.size).toBe(600);
    append(600);
    const slices = vi.spyOn(entries, 'slice');
    const after = projectFlowerToolSequences(entries, 'thread', [], before, undefined, undefined, tokens);
    expect(slices).toHaveBeenCalledTimes(1);
    slices.mockRestore();
    expect(after.groups.size).toBe(601);
    for (const [key, group] of before.groups) expect(after.groups.get(key)).toBe(group);
    const changed = entries[1];
    tokens.set(changed, [{ key: changed.key, entryKey: changed.key, scope: 'scope', turnID: 'turn', kind: 'tool', active: false, failed: true }]);
    const failed = projectFlowerToolSequences(entries, 'thread', [], after, undefined, undefined, tokens);
    expect(failed.groups.get('thinking-0')).toMatchObject({ failedCount: 1 });
    expect(failed.groups.get('thinking-1')).toBe(after.groups.get('thinking-1'));
  });

  it('keeps certified islands in one group without claiming complete counts or crossing compaction', () => {
    const call = (ordinal: number) => { const row = tool(String(ordinal)); return { ...row, message: { ...row.message, canonical_ordinal: ordinal } }; };
    const entries = [text('before'), call(1), call(2), call(9), call(10), text('after')];
    const gap = { beforeID: '2', afterID: '9', first: 3, last: 9, height: 44, sequence: { turnID: 'turn', runID: 'run' } };
    const coverage = { hasBefore: false, hasAfter: false, sequenceGaps: new Map([['9', gap]]) };
    const value = projectFlowerToolSequences(entries, 'thread', [], undefined, new Set(['9']), coverage);
    expect(value.groups.size).toBe(1);
    const group = [...value.groups.values()][0];
    expect(group).toMatchObject({ countsComplete: false, missingBefore: false, missingAfter: false, missingItemAfter: '2', missingItemBefore: '9', toolCount: 4 });
    const filled = projectFlowerToolSequences([text('before'), ...Array.from({ length: 10 }, (_, i) => call(i + 1)), text('after')], 'thread', [], value);
    expect([...filled.groups.values()][0]).toMatchObject({ key: group.key, countsComplete: true, toolCount: 10 });
    for (const extra of [
      { compactions: [{ operation_id: 'compact', turn_id: 'turn', run_id: 'run', canonical_ordinal: 5, phase: 'complete' as const, status: 'compacted' as const, updated_at_ms: 1 }] },
      { missingEvents: [{ after: 2, before: 9 }] },
      { sequenceGaps: new Map([['9', { ...gap, sequence: { turnID: 'other', runID: 'run' } }]]) },
      { sequenceGaps: new Map([['9', { ...gap, beforeID: 'replaced' }]]) },
    ]) expect(projectFlowerToolSequences(entries, 'thread', [], undefined, new Set(['9']), { ...coverage, ...extra }).groups.size).toBe(2);
    for (const boundary of [text('prose'), parentEvent('approval', 'approval_required')]) {
      expect(projectFlowerToolSequences([...entries.slice(0, 3), boundary, ...entries.slice(3)], 'thread', [runtimeTurn()], undefined, new Set(['9']), coverage).groups.size).toBe(2);
    }
  });
  it('reserves candidate controls before grouping and preserves projection identity', () => {
    const first = projectFlowerToolSequences([tool('a')]);
    expect(first.groups.size).toBe(0);
    const next = projectFlowerToolSequences([tool('a'), tool('b')], undefined, [], first);
    expect(next.groups.size).toBe(1);
    expect(projectFlowerToolSequences([tool('a'), tool('b')], undefined, [], next)).toBe(next);
  });
  it('reports counts only when the loaded sequence has both boundaries', () => {
    const entries = [tool('a'), tool('b')];
    for (const [hasBefore, hasAfter, complete] of [[true, false, false], [false, true, false], [true, true, false], [false, false, true]]) {
      const value = projectFlowerToolSequences(entries, 'thread', [], undefined, new Set(), { hasBefore, hasAfter });
      expect([...value.groups.values()][0].countsComplete).toBe(complete);
    }
    const bounded = projectFlowerToolSequences([text('before'), ...entries, text('after')], 'thread', [], undefined, new Set(), { hasBefore: true, hasAfter: true });
    expect([...bounded.groups.values()][0].countsComplete).toBe(true);
  });
  it('does not mistake an unloaded interval for a known sequence boundary', () => {
    const value = projectFlowerToolSequences([tool('a'), tool('b'), tool('c'), tool('d')], 'thread', [], undefined, new Set(['c']));
    expect([...value.groups.values()].map(group => group.countsComplete)).toEqual([false, false]);
    const bounded = projectFlowerToolSequences([tool('a'), tool('b'), text('before'), tool('c'), tool('d'), text('after')], 'thread', [], undefined, new Set(['before']));
    expect([...bounded.groups.values()].map(group => group.countsComplete)).toEqual([false, true]);
  });
  it('counts complete running sequences without requiring a settled turn or full bodies', () => {
    const entries = [text('before'), tool('a'), tool('b', { status: 'running' }), { ...text('thinking', true), message: { ...text('thinking', true).message, live: true, status: 'streaming' as const } }];
    const value = projectFlowerToolSequences(entries, 'thread', [], undefined, new Set(), { hasBefore: true, hasAfter: false });
    expect([...value.groups.values()][0]).toMatchObject({ countsComplete: true, toolCount: 2, runningCount: 1 });
  });
  it('retains a partial group identity when normal pagination completes its prefix', () => {
    const first = projectFlowerToolSequences([tool('c'), tool('d')], 'thread', [], undefined, new Set(), { hasBefore: true, hasAfter: false });
    const prior = [...first.groups.values()][0];
    const next = projectFlowerToolSequences([text('boundary'), tool('a'), tool('b'), tool('c'), tool('d')], 'thread', [], first, new Set(), { hasBefore: true, hasAfter: false });
    expect([...next.groups.values()][0]).toMatchObject({ key: prior.key, countsComplete: true, toolCount: 4 });
    expect(prior.countsComplete).toBe(false);
  });
  it('keeps empty pending text uncertain without downloading its body for counts', () => {
    const pending = { ...emptyLiveText('pending'), message: { ...text('pending').message, body_pending: { kind: 'text' as const, bytes: 8000 } } };
    const value = projectFlowerToolSequences([tool('a'), tool('b'), pending, tool('c'), tool('d')]);
    expect([...value.groups.values()].map(group => group.countsComplete)).toEqual([false, false]);
  });
  it('withholds only groups that overlap missing parent event intervals', () => {
    const entries = [text('start'), tool('a'), tool('b'), text('middle'), tool('c'), tool('d'), text('end')]
      .map((entry, index) => ({ ...entry, message: { ...entry.message, canonical_ordinal: index * 10 + 10 } }));
    for (const missingEvents of [[{ after: 15, before: 35 }], [{ after: -Infinity, before: 15 }]]) {
      const value = projectFlowerToolSequences(entries, 'thread', [], undefined, new Set(), { hasBefore: false, hasAfter: false, missingEvents });
      expect([...value.groups.values()].map(group => group.countsComplete)).toEqual([false, true]);
    }
    const complete = projectFlowerToolSequences(entries, 'thread', [], undefined, new Set(), { hasBefore: true, hasAfter: true,
      missingEvents: [{ after: -Infinity, before: 10 }, { after: 70, before: Infinity }] });
    expect([...complete.groups.values()].map(group => group.countsComplete)).toEqual([true, true]);
  });
  it('does not join tool sequences across an unloaded reading interval', () => {
    const entries = [tool('a'), tool('b'), tool('c'), tool('d')];
    const value = projectFlowerToolSequences(entries, 'thread', [], undefined, new Set(['c']));
    expect([...value.groups.values()].map(group => group.toolCount)).toEqual([2, 2]);
    expect([...value.groups.values()].map(group => group.entryKeys)).toEqual([['a', 'b'], ['c', 'd']]);
  });
  it('tracks following prose blocks without crossing activity or execution boundaries', () => {
    const paragraphs = { ...text('prose'), blocks: [...text('first').blocks, ...text('second').blocks] };
    const entries = [tool('a'), tool('b'), paragraphs, text('third'), tool('c'), tool('d'), text('fourth'),
      { ...text('other-run'), message: { ...text('other-run').message, run_id: 'other-run' } }, text('after-boundary')];
    const first = projectFlowerToolSequences(entries, 'thread');
    const updated = entries.map(entry => entry !== paragraphs ? entry : { ...paragraphs,
      blocks: paragraphs.blocks.map(block => block.type === 'content' ? { ...block, content: 'More streamed text.' } : block) });
    expect(projectFlowerToolSequences(updated, 'thread', [], first)).toBe(first);
    expect(first.groupedEntries).toEqual(new Set(['a', 'b', 'c', 'd']));
  });
  it('keeps field-backed safety facts identical to complete presentation boundaries', () => {
    for (const [complete, summary] of [
      [{ payload: { error: { message: 'unconfirmed' } } }, { has_error: true }],
      [{ chips: [{ kind: 'effect_outcome', label: 'Result unconfirmed', value: 'uncertain' }] }, { uncertain_effect: true }],
    ] as const) {
      const full = projectFlowerToolSequences([tool('a'), tool('boundary', complete), tool('b')]);
      const partial = projectFlowerToolSequences([tool('a'), tool('boundary', { field_summary: { fields: [], ...summary } }), tool('b')]);
      expect(partial).toEqual(full);
      expect(partial.groups.size).toBe(0);
    }
    const wait = { tool_name: 'subagent_manage', renderer: 'subagent_operation' as const, status: 'waiting' as const, severity: 'blocking' as const,
      needs_attention: true, attention_reasons: ['waiting' as const] };
    expect(projectFlowerToolSequences([tool('a'), tool('wait', { ...wait, field_summary: { action: 'wait', fields: [] } }), tool('b')]))
      .toEqual(projectFlowerToolSequences([tool('a'), tool('wait', { ...wait, payload: { action: 'wait' } }), tool('b')]));
  });
  it('retains unchanged projections and replaces only changed groups', () => {
    const entries = [tool('a'), tool('b'), text('prose'), tool('c'), tool('d')];
    const first = projectFlowerToolSequences(entries, 'thread');
    const contentOnly = entries.map(entry => entry.key !== 'prose' ? entry : {
      ...entry, blocks: [{ ...text('prose').blocks[0], content: 'Updated prose.' }],
    });
    const unchanged = projectFlowerToolSequences(contentOnly, 'thread', [], first);
    expect(unchanged).toBe(first);
    const changed = projectFlowerToolSequences([tool('a'), tool('b'), text('prose'), tool('c'), tool('d', { status: 'running' })], 'thread', [], first);
    const [stableKey, changedKey] = [...first.groups.keys()];
    expect(changed.groups.get(stableKey)).toBe(first.groups.get(stableKey));
    expect(changed.members.get(stableKey)).toBe(first.members.get(stableKey));
    expect(changed.groups.get(changedKey)).not.toBe(first.groups.get(changedKey));
    expect(changed.groups.get(changedKey)?.runningCount).toBe(1);
    expect(first.groups.get(changedKey)?.runningCount).toBe(0);
    const removed = projectFlowerToolSequences([text('only prose')], 'thread', [], changed);
    expect(removed).toEqual(projectFlowerToolSequences([text('only prose')], 'thread'));
  });
  it('matches fresh projection through membership, authority and status changes', () => {
    const variants = [
      [tool('a'), tool('b')],
      [tool('a'), tool('b'), text('thinking', true)],
      [tool('a'), tool('b', { status: 'running' }), text('thinking', true)],
      [tool('a'), tool('b', { requires_approval: true }), text('thinking', true)],
      [tool('a'), scopedTool('b', 'other-run'), text('thinking', true)],
      [tool('a'), tool('b'), text('prose'), tool('c'), tool('d')],
      [tool('c'), tool('d'), text('prose'), tool('a'), tool('b')],
      [tool('c'), tool('d', { status: 'error', needs_attention: true, severity: 'error' })],
      [],
    ];
    let previous = projectFlowerToolSequences([], 'thread');
    for (const entries of variants) {
      const before = structuredClone(previous);
      const next = projectFlowerToolSequences(entries, 'thread', [], previous);
      expect(next).toEqual(projectFlowerToolSequences(entries, 'thread'));
      expect(previous).toEqual(before);
      previous = next;
    }
  });
  it('groups adjacent leading, middle, and trailing thinking with tools', () => {
    const result = projectFlowerToolSequences([text('leading', true), tool('a'), text('middle', true), text('middle-two', true), tool('b'), text('trailing', true)]);
    const group = [...result.groups.values()][0];
    expect(result.groups.size).toBe(1);
    expect(group.toolCount).toBe(2);
    expect(group.nodeKeys).toHaveLength(6);
    expect(result.members.get('leading')?.group).toBe(group);
    expect(result.members.get('trailing')?.group).toBe(group);
    expect(result.members.get('middle')?.group).toBe(group);
  });
  it('groups web search, goal tools and trailing thinking under one disclosure', () => {
    const result = projectFlowerToolSequences([
      tool('search', { tool_name: 'web_search', renderer: 'web_search' }),
      tool('goal', { tool_name: 'goal', renderer: 'structured', payload: { goal: { operation: 'set', applied: true } } }),
      text('after-goal', true),
    ]);
    const group = [...result.groups.values()][0];
    expect(result.groups.size).toBe(1);
    expect(group).toMatchObject({ toolCount: 2, failedCount: 0 });
    expect(group.nodeKeys).toHaveLength(3);
    expect([...result.members.values()].filter(member => member.group === group)).toHaveLength(3);
  });
  it('allows one tool and its following thought to be folded together', () => {
    const result = projectFlowerToolSequences([tool('only'), text('after', true)]);
    const group = [...result.groups.values()][0];
    expect(group).toMatchObject({ toolCount: 1 });
    expect(result.members.get('after')?.group).toBe(group);
  });
  it('treats goal call previews like ordinary calls while preserving explicit input boundaries', () => {
    const goalPreview = projectFlowerToolSequences([tool('search'), toolPreview('goal-preview', 'goal'), tool('last')]);
    expect([...goalPreview.groups.values()][0]).toMatchObject({ toolCount: 3 });
    expect(projectFlowerToolSequences([tool('a'), toolPreview('question', 'user_ask'), tool('b')]).groups.size).toBe(0);
  });
  it('folds older settled sequences while retaining the latest and active calls', () => {
    const result = projectFlowerToolSequences([tool('a'), tool('b'), text('progress'), tool('c'), tool('d', { status: 'running' }), text('update'), tool('e'), tool('f')]);
    expect([...result.groups.values()].map(group => group.runningCount)).toEqual([0, 1, 0]);
    expect([...result.groups.values()][1].runningCount).toBe(1);
  });
  it('groups failed and successful tool calls and reports failures without treating them as active', () => {
    const failed = tool('failed', { status: 'error', severity: 'error', needs_attention: true, attention_reasons: ['error'], payload: { error: { message: 'Denied' } } });
    const result = projectFlowerToolSequences([failed, tool('success')]);
    const group = [...result.groups.values()][0];
    expect(result.groups.size).toBe(1);
    expect(group.toolCount).toBe(2);
    expect(group.failedCount).toBe(1);
    expect(group.runningCount).toBe(0);
  });
  it('groups failed tools with any error attention shape', () => {
    const result = projectFlowerToolSequences([
      tool('failed', { status: 'error', severity: 'error', needs_attention: true }),
      tool('succeeded'),
    ]);
    expect([...result.groups.values()][0]).toMatchObject({ toolCount: 2, failedCount: 1 });
  });
  it('keeps normal running attention inside the tool sequence', () => {
    const result = projectFlowerToolSequences([
      tool('a'),
      tool('running', { status: 'running', severity: 'normal', needs_attention: true, attention_reasons: ['running'] }),
      tool('c'),
    ]);
    expect([...result.groups.values()][0]).toMatchObject({ toolCount: 3, runningCount: 1 });
  });
  it('keeps an active SubAgent wait foldable and counts it as running', () => {
    const result = projectFlowerToolSequences([
      tool('before'),
      tool('wait', { tool_name: 'subagent_manage', renderer: 'subagent_operation', status: 'waiting', severity: 'blocking',
        needs_attention: true, attention_reasons: ['waiting'], payload: { action: 'wait' } }),
      tool('after'),
    ]);
    expect([...result.groups.values()][0]).toMatchObject({ toolCount: 3, runningCount: 1 });
  });
  it.each<Partial<FlowerActivityItem>>([
    { status: 'waiting' }, { requires_approval: true }, { needs_attention: true },
    { status: 'running', severity: 'normal', needs_attention: true, attention_reasons: ['approval'] },
    { status: 'running', severity: 'normal', needs_attention: true, attention_reasons: ['running', 'approval'] },
    { tool_name: 'user_ask' }, { kind: 'control' },
  ])('keeps attention and interactions as boundaries: %j', overrides => {
    expect(projectFlowerToolSequences([tool('a'), tool('boundary', overrides), tool('b')]).groups.size).toBe(0);
  });
  it('folds SubAgent activity, adjacent thinking, and ordinary tools as one sequence', () => {
    const result = projectFlowerToolSequences([
      text('leading', true),
      tool('subagent-a', { tool_name: 'subagent_manage', renderer: 'subagent_operation' }),
      text('middle', true),
      tool('subagent-b', { tool_name: 'subagent_manage', renderer: 'subagent_operation' }),
      text('trailing', true),
    ]);
    expect(result.groups.size).toBe(1);
    const group = [...result.groups.values()][0];
    expect(group).toMatchObject({ toolCount: 2, subagentEventCount: 0 });
    expect([...result.members.values()].map(member => [member.first, member.last])).toEqual([
      [true, false], [false, false], [false, false], [false, false], [false, true],
    ]);
  });
  it('folds canonical SubAgent reports and completion rows between tools and thinking', () => {
    const entries = [
      text('thinking-before', true),
      tool('spawn', { tool_name: 'subagent_manage', renderer: 'subagent_operation' }),
      parentEvent('report', 'report'),
      text('thinking-middle', true),
      parentEvent('completed'),
      tool('read-result', { tool_name: 'subagent_read_events', renderer: 'subagent' }),
      parentEvent('failed', 'failed'),
    ];
    const result = projectFlowerToolSequences(entries, 'thread', [runtimeTurn()]);
    const group = [...result.groups.values()][0];
    expect(result.groups.size).toBe(1);
    expect(group).toMatchObject({ toolCount: 2, subagentEventCount: 3, failedSubagentEventCount: 1 });
    expect(group.entryKeys).toEqual(entries.map(entry => entry.key));
    expect(result.members.get('parent-event:report')?.group).toBe(group);
    expect(result.members.get('parent-event:completed')?.group).toBe(group);
    expect(result.continuingEntries).toEqual(new Set(entries.slice(0, -1).map(entry => entry.key)));
    expect(result.groupedEntries).toEqual(new Set(entries.map(entry => entry.key)));
  });
  it.each(['input_required', 'approval_required'] as const)('keeps parent %s events as sequence boundaries', kind => {
    const entries = [tool('a'), parentEvent('interaction', kind), tool('b')];
    expect(projectFlowerToolSequences(entries, 'thread', [runtimeTurn()]).groups.size).toBe(0);
  });
  it('auto-collapses an older SubAgent sequence and keeps the newest one available', () => {
    const result = projectFlowerToolSequences([
      tool('older-tool'), parentEvent('older-event'), tool('separating-tool'),
      text('prose'), tool('newer-tool'), parentEvent('newer-event'),
    ], 'thread', [runtimeTurn()]);
    expect([...result.groups.values()].map(group => group.subagentEventCount)).toEqual([1, 1]);
  });
  it('requires exact parent-thread and turn-to-run authority for SubAgent event continuity', () => {
    const event = parentEvent('completed');
    const otherThread = { ...event, event: { ...(event as Extract<FlowerTimelineEntry, { type: 'parent_event' }>).event, parent_thread_id: 'other' } };
    const otherTurn = { ...event, event: { ...(event as Extract<FlowerTimelineEntry, { type: 'parent_event' }>).event, parent_turn_id: 'missing' } };
    const uncertain = { ...event, event: { ...(event as Extract<FlowerTimelineEntry, { type: 'parent_event' }>).event, reason_code: 'effect_outcome_unknown' } };
    for (const candidate of [otherThread, otherTurn, uncertain]) {
      expect(projectFlowerToolSequences([tool('a'), candidate, tool('b')], 'thread', [runtimeTurn()]).groups.size).toBe(0);
    }
    expect(projectFlowerToolSequences([tool('a'), event, tool('b')], 'thread').groups.size).toBe(0);
    expect(projectFlowerToolSequences([tool('a'), event, tool('b')], 'thread', [runtimeTurn(), runtimeTurn({ run_id: 'other-run' })]).groups.size).toBe(0);
  });
  it('folds subagent_report tool results while preserving interaction and uncertainty boundaries', () => {
    const report = tool('report', { tool_name: 'subagent_report', target_refs: [{ kind: 'parent_event', label: 'parent' }] });
    expect(projectFlowerToolSequences([report, tool('next')]).groups.values().next().value?.toolCount).toBe(2);
    const uncertain = tool('uncertain', { chips: [{ kind: 'effect_outcome', label: 'uncertain', value: 'uncertain' }] });
    expect(projectFlowerToolSequences([tool('a'), uncertain, tool('b')]).groups.size).toBe(0);
  });
  it('keeps returned uncertain errors in one stable sequence with a visible count', () => {
    const prior = projectFlowerToolSequences([tool('a'), tool('uncertain', { status: 'running' })]);
    const uncertain = { status: 'error' as const, severity: 'error' as const, needs_attention: true };
    const full = projectFlowerToolSequences([tool('a'), tool('uncertain', { ...uncertain,
      chips: [{ kind: 'effect_outcome', label: 'result', value: 'uncertain' }] }), tool('b')], undefined, [], prior);
    const partial = projectFlowerToolSequences([tool('a'), tool('uncertain', { ...uncertain,
      field_summary: { fields: [], uncertain_effect: true } }), tool('b')]);
    expect(partial).toEqual(full);
    expect(full.groups.size).toBe(1);
    const group = [...full.groups.values()][0];
    expect(group).toMatchObject({ toolCount: 3, failedCount: 1, uncertainCount: 1 });
    expect(group.key).toBe([...prior.groups.keys()][0]);
    expect(projectFlowerToolSequences([tool('a'), tool('uncertain', { ...uncertain, requires_approval: true }), tool('b')]).groups.size).toBe(0);
  });
  it('keeps recorded goal state messages outside tool sequences', () => {
    const source = text('goal-state');
    const goalState: Message = { ...source, message: { ...source.message, goal: {
      goal: { version: 1, text: 'Review the release', status: 'active', actor: 'model' },
      operation: 'set', actor: 'model', at: '2026-10-21T10:00:00Z',
    } } };
    expect(projectFlowerToolSequences([tool('a'), goalState, tool('b')]).groups.size).toBe(0);
  });
  it('does not cross prose, user, event, compaction, run or turn boundaries', () => {
    const boundaries: FlowerTimelineEntry[] = [text('prose'), { ...text('user'), message: { ...text('user').message, role: 'user' } },
      { type: 'error', key: 'error', error: { message: 'Failure' } }];
    for (const boundary of boundaries) expect(projectFlowerToolSequences([tool('a'), boundary, tool('b')]).groups.size).toBe(0);
    const other = tool('other');
    expect(projectFlowerToolSequences([tool('a'), { ...other, message: { ...other.message, run_id: 'other' } }]).groups.size).toBe(0);
  });
  it('keeps both tool groups folded when a resolved user interaction separates them', () => {
    const answer: Message = { ...text('answer'), message: { ...text('answer').message, role: 'user' }, blocks: [{
      type: 'input_response', key: 'answer:0', block_index: 0,
      block: { type: 'input-response', questions: [{ question_id: 'continue', question: 'Continue?', answer: 'Yes' }] },
    }] };
    const result = projectFlowerToolSequences([
      tool('before-one'), tool('before-two'), answer, tool('after-one'), tool('after-two'),
    ], 'thread', [runtimeTurn({ outcome: 'interrupted', ended_at: '2026-10-21T10:01:00Z' })]);
    expect([...result.groups.values()].map(group => [group.toolCount, group.runningCount])).toEqual([
      [2, 0], [2, 0],
    ]);
  });
  it('keeps continuation-run tool groups folded after a resolved interaction', () => {
    const answer: Message = { ...text('answer'), message: { ...text('answer').message, role: 'user', run_id: 'run-a' }, blocks: [{
      type: 'input_response', key: 'answer:0', block_index: 0,
      block: { type: 'input-response', questions: [{ question_id: 'continue', question: 'Continue?', answer: 'Yes' }] },
    }] };
    const result = projectFlowerToolSequences([
      scopedTool('before-one', 'run-a'), scopedTool('before-two', 'run-a'), answer,
      scopedTool('after-one', 'run-b'), scopedTool('after-two', 'run-b'),
    ], 'thread', [runtimeTurn({ run_id: 'run-b', outcome: 'interrupted', ended_at: '2026-10-21T10:01:00Z' })]);
    expect([...result.groups.values()].map(group => [group.toolCount, group.runningCount])).toEqual([
      [2, 0], [2, 0],
    ]);
  });
  it('ages an earlier group when the newest segment contains just one tool', () => {
    expect([...projectFlowerToolSequences([tool('a'), tool('b'), text('progress'), tool('c')]).groups.values()][0].runningCount).toBe(0);
  });
  it('rejects activity whose execution scope differs from its containing message', () => {
    const other = tool('other');
    expect(projectFlowerToolSequences([tool('a'), { ...other, message: { ...other.message, thread_id: 'different' } }]).groups.size).toBe(0);
  });
  it('retains a sequence identity through status updates and later appends', () => {
    const first = projectFlowerToolSequences([tool('a'), tool('b', { status: 'running' })]);
    const next = projectFlowerToolSequences([tool('a'), tool('b'), text('thought', true), tool('c')]);
    expect([...first.groups.keys()]).toEqual([...next.groups.keys()]);
    expect([...next.groups.values()][0].toolCount).toBe(3);
  });
  it('keeps live empty assistant placeholders transparent to tool continuity and row spacing', () => {
    const result = projectFlowerToolSequences([
      tool('a'), tool('b'), emptyLiveText('live-empty-1'), tool('c', { status: 'running' }),
      emptyLiveText('live-empty-2'), tool('d', { status: 'running' }),
    ]);
    const group = [...result.groups.values()][0];
    expect(result.groups.size).toBe(1);
    expect(group.toolCount).toBe(4);
    expect(group.runningCount).toBe(2);
    expect(group.entryKeys).toEqual(['a', 'b', 'live-empty-1', 'c', 'live-empty-2', 'd']);
    expect([...result.continuingEntries]).toEqual(['a', 'b', 'live-empty-1', 'c', 'live-empty-2']);
  });
});

it('does not count observation interruptions as failed calls in a tool group', () => {
  const interrupted = tool('read', {tool_name:'computer_exec',status:'error',severity:'error',needs_attention:true,
    chips:[{kind:'computer_observation',label:'observation',value:'unavailable'}]});
  const result = projectFlowerToolSequences([interrupted,tool('next')], 'thread');
  expect([...result.groups.values()][0]).toMatchObject({toolCount:2,failedCount:0});
});

it('keeps unknown outcomes outside successful or active tool sequences', () => {
  const unknown = tool('unknown', { status: 'unknown', severity: 'warning', needs_attention: true, attention_reasons: ['unknown'] });
  const result = projectFlowerToolSequences([tool('a'), tool('b'), unknown, tool('c'), tool('d')]);
  expect(result.groups.size).toBe(2);
  for (const group of result.groups.values()) expect(group.toolCount).toBe(2);
});
