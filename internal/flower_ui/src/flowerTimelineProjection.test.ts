import { describe, expect, it, vi } from 'vitest';
import { applyFlowerRuntimeCurrentView } from './runtimeCurrentView';
import { currentThinkingRecords } from './flowerThinkingRecords';

import type {
  FlowerActivityItem,
  FlowerActivityTimelineBlock,
  FlowerParentEvent,
  FlowerThreadSnapshot,
} from './contracts/flowerSurfaceContracts';
import {
  buildFlowerTimelineEntries,
  createFlowerTimelineProjection,
  flowerTimelineHasUserRejectedTool,
} from './flowerTimelineProjection';

function activityItem(overrides: Partial<FlowerActivityItem> = {}): FlowerActivityItem {
  return {
    item_id: 'tool-1',
    tool_id: 'tool-1',
    tool_name: 'terminal_exec',
    kind: 'tool',
    status: 'success',
    severity: 'quiet',
    needs_attention: false,
    requires_approval: false,
    ...overrides,
  };
}

function activityTimeline(overrides: Partial<FlowerActivityTimelineBlock> = {}): FlowerActivityTimelineBlock {
  const items = overrides.items ?? [activityItem()];
  return {
    type: 'activity-timeline',
    schema_version: 1,
    thread_id: 'thread-1',
    run_id: 'run-1',
    turn_id: 'turn-1',
    summary: {
      status: 'success',
      severity: 'quiet',
      needs_attention: false,
      total_items: items.length,
      counts: { success: items.length },
      ...overrides.summary,
    },
    items,
    ...overrides,
  };
}

function thread(overrides: Partial<FlowerThreadSnapshot> = {}): FlowerThreadSnapshot {
  return {
    thread_id: 'thread-1',
    title: 'Thread',
    model_id: 'openai/gpt-5.2',
    working_dir: '/workspace',
    settings_revision: 1,
    created_at_ms: 1,
    updated_at_ms: 2,
    status: 'success',
    source_label: 'This host',
    target_labels: [],
    messages: [],
    read_status: {
      is_unread: false,
      snapshot: { activity_revision: 1 },
      read_state: { last_seen_activity_revision: 1 },
    },
    ...overrides,
    title_status: overrides.title_status ?? 'ready',
    title_generation: overrides.title_generation ?? (overrides.title_status === 'unset' ? 0 : 1),
  };
}

describe('thinking records in the current window', () => {
  const scope = { thread_id: 'thread-1', turn_id: 'turn-1', run_id: 'run-1', role: 'assistant' as const,
    content: '', created_at_ms: 1, status: 'complete' as const };
  const thought = { ...scope, id: 'think', canonical_ordinal: 1, blocks: [{ type: 'thinking' as const, content: 'PRIVATE' }] };
  const tool = { ...scope, id: 'call', canonical_ordinal: 3, blocks: [activityTimeline()] };
  const messages = [thought, tool];
  it('uses the canonical order and ignores browser observation times', () => {
    const measured = { ...thought, thinking_timing: { started_at_ms: 1, ended_at_ms: 2000 } };
    expect([...currentThinkingRecords(thread({ messages: [tool, measured] })).values()]).toEqual([{ before: {} }]);
    expect(currentThinkingRecords(thread({ messages: [tool, { ...thought, canonical_ordinal: 4, live: true }] })).size).toBe(0);
    expect(currentThinkingRecords(thread({ messages: [tool, { ...thought, canonical_ordinal: 4 }], status: 'running' })).size).toBe(0);
  });
  it('blocks unknown edges, interaction, retry, compaction and identity boundaries', () => {
    for (const patch of [{ thread_id: 'child' }, { turn_id: 'another' }, { run_id: 'retry' }, { attempt_epoch: 2 },
      { logical_request_id: 'other' }, { live: true }, { status: 'canceled' as const }]) {
      expect(currentThinkingRecords(thread({ messages: [{ ...thought, ...patch }, tool] })).size).toBe(0);
    }
    expect(currentThinkingRecords(thread({ messages }), new Set(['call'])).size).toBe(0);
    expect(currentThinkingRecords(thread({ messages, history_window: { has_before: false, has_after: false,
      sequence_gaps: [{ before_id: 'think', after_id: 'call', first: 2, last: 2, turn_id: scope.turn_id, run_id: scope.run_id }] } })).size).toBe(0);
    expect(currentThinkingRecords(thread({ messages, context_compactions: [{ operation_id: 'op', turn_id: scope.turn_id,
      canonical_ordinal: 2, phase: 'complete', status: 'compacted', updated_at_ms: 1 }] })).size).toBe(0);
    expect(currentThinkingRecords(thread({ messages, parent_events: { thread_id: scope.thread_id, events: [{ canonical_ordinal: 2,
      id: 'e', parent_thread_id: scope.thread_id, source_thread_id: 'child', source_turn_id: 'child-turn', source_run_id: 'child-run',
      source_entry_id: 'entry', kind: 'approval_required', received_at: '2026-12-02T00:00:00Z', admitted: true }] } })).size).toBe(0);
    const ask = { ...tool, blocks: [activityTimeline({ items: [activityItem({ tool_name: 'user_ask' })] })] };
    expect(currentThinkingRecords(thread({ messages: [thought, ask] })).size).toBe(0);
  });
  it.each([17, 50])('retains the public Markdown of %i fragments without tool records', count => {
    const source = ['# Review', '> A quote', '- [Link](https://example.test)', '|a|b|\n|-|-|\n|1|2|', '```ts\nconst x = 1;\n```'].join('\n\n');
    const text = Array.from({ length: count }, (_, i) => ({ type: 'markdown' as const,
      content: source.slice(Math.floor(i * source.length / count), Math.floor((i + 1) * source.length / count)) }));
    const hidden = thought.blocks[0];
    const answer = { ...scope, id: 'reply', blocks: [hidden, ...text.flatMap(block => [block, hidden])] };
    const projection = (message: typeof answer) => buildFlowerTimelineEntries(thread({ messages: [message] }));
    const actual = projection(answer);
    expect(actual).toHaveLength(1);
    expect(actual.map(entry => entry.type === 'message' && entry.message.blocks)).toEqual([text]);
    expect(actual.flatMap(entry => entry.type === 'message' ? entry.message.blocks?.map(block => 'content' in block && block.content) : []).join('')).toBe(source);
    expect(JSON.stringify(actual)).not.toContain('PRIVATE');
    expect(currentThinkingRecords(thread({ messages: [answer] })).size).toBe(0);
    expect(answer.blocks.filter(block => block.type === 'thinking')).toHaveLength(count + 1);
  });
});

describe('buildFlowerTimelineEntries', () => {
  it('reuses verified canonical history while preserving order, duplicates and cursor ownership', () => {
    const messages = Array.from({ length: 1200 }, (_, index) => ({ id: `row-${index}`, role: 'assistant' as const,
      content: 'History', status: 'complete' as const, active_cursor: false, created_at_ms: 1, canonical_ordinal: index + 1 }));
    const project = createFlowerTimelineProjection();
    const document = (rows: typeof messages) => thread({ messages: rows, status: 'running' });
    project(document(messages));
    const tail = { ...messages.at(-1)!, id: 'tail', active_cursor: true, canonical_ordinal: 1201 };
    const lookups = vi.spyOn(WeakMap.prototype, 'get');
    let reads: number;
    try { project(document([...messages, tail])); reads = lookups.mock.calls.length; }
    finally { lookups.mockRestore(); }
    expect(reads).toBeLessThan(300);
    for (const rows of [[...messages, tail, messages[2]], [tail, ...messages], [...messages].reverse(),
      [{ ...messages[0], active_cursor: true }, ...messages.slice(1)]]) {
      expect(project(document(rows))).toEqual(buildFlowerTimelineEntries(document([...rows])));
    }
  });
  it.each(['before', 'after'] as const)('renders one complete referenced user message with a %s compaction boundary', edge => {
    for (const content of ['Review this clock', '']) {
      const message = { id: 'comment', role: 'user' as const, content, status: 'complete' as const, created_at_ms: 1, canonical_ordinal: 10,
        references: [{ reference_id: 'context:0', kind: 'text' as const, label: 'Comment', text: 'Frozen visual context' }] };
      const entries = buildFlowerTimelineEntries(thread({ messages: [message], timeline_decorations: [{
        decoration_id: 'compact-comment', kind: 'context_compaction', ordinal: 0,
        anchor: { target_kind: 'message', message_id: message.id, edge },
        compaction: { operation_id: 'compact-comment', turn_id: 'turn', canonical_ordinal: 11, phase: 'start', status: 'compacting', updated_at_ms: 2 },
      }] }));
      expect(entries.filter(entry => entry.type === 'message')).toHaveLength(1);
      expect(entries.filter(entry => entry.type === 'context_compaction')).toHaveLength(1);
      const visible = entries.find(entry => entry.type === 'message')!;
      expect(visible.message.references).toEqual(message.references);
      expect(visible.blocks).toHaveLength(content ? 1 : 0);
    }
  });
  it('keeps an already canonical ordered document without sorting it again', () => {
    const messages = Array.from({ length: 2400 }, (_, index) => ({ id: 'ordered-' + index, role: 'assistant' as const,
      content: 'Retained answer', status: 'complete' as const, created_at_ms: 1, canonical_ordinal: index + 1 }));
    const sorting = vi.spyOn(Array.prototype, 'sort');
    let entries: ReturnType<typeof buildFlowerTimelineEntries>;
    try {
      entries = buildFlowerTimelineEntries(thread({ messages }));
      expect(sorting.mock.contexts.filter(entries => Array.isArray(entries) && entries.length === messages.length)).toEqual([]);
    } finally { sorting.mockRestore(); }
    expect(entries!.map(entry => entry.key)).toEqual(messages.map(message => 'message:' + message.id));
    expect(buildFlowerTimelineEntries(thread({ messages: [messages[2], messages[0], messages[1]] })).map(entry => entry.key))
      .toEqual(messages.slice(0, 3).map(message => 'message:' + message.id));
  });

  it('hides repeated automatic noops without losing manual feedback or completed checkpoints', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [{ id: 'tail', role: 'assistant', content: 'answer', status: 'complete', created_at_ms: 1 }],
      timeline_decorations: Array.from({ length: 7 }, (_, index) => ({
        decoration_id: String(index), kind: 'context_compaction' as const, ordinal: index,
        anchor: { target_kind: 'message' as const, message_id: 'tail', edge: 'after' as const },
        compaction: { operation_id: String(index), turn_id: 'turn', canonical_ordinal: index + 1, phase: 'complete' as const,
          trigger: index === 5 ? 'manual' : 'pre_request', status: index === 6 ? 'compacted' as const : 'noop' as const,
          reason: index < 5 ? 'compaction_hosted_tools_conflict' : 'context_too_small', updated_at_ms: 3 },
      })),
    }));
    expect(entries.map(entry => entry.key)).toEqual(['message:tail', 'timeline-decoration:5', 'timeline-decoration:6']);
  });

  it('keeps an uncommitted message and its after-decoration together in the tail', () => {
    const value = thread({
      messages: [
        { id: 'tail', role: 'assistant', content: 'In progress', status: 'complete', created_at_ms: 1 },
        { id: 'persisted', role: 'assistant', content: 'Earlier answer', status: 'complete', created_at_ms: 2, canonical_ordinal: 4 },
      ],
      timeline_decorations: [{
        decoration_id: 'compact-tail', kind: 'context_compaction', ordinal: 0,
        anchor: { target_kind: 'message', message_id: 'tail', edge: 'after' },
        compaction: { operation_id: 'compact-tail', turn_id: 'turn', canonical_ordinal: 3, phase: 'complete', status: 'compacted', updated_at_ms: 3 },
      }],
    });
    expect(buildFlowerTimelineEntries(value).map(entry => entry.key)).toEqual([
      'message:persisted', 'message:tail', 'timeline-decoration:compact-tail',
    ]);
  });

  it('retains unrelated message and receipt identities when another history page adds decorations', () => {
    const messages: FlowerThreadSnapshot['messages'] = [
      { id: 'old', role: 'assistant', content: 'Earlier answer', status: 'complete', created_at_ms: 1, canonical_ordinal: 2 },
      { id: 'new', role: 'assistant', content: 'Later answer', status: 'complete', created_at_ms: 2, canonical_ordinal: 5 },
    ];
    const event: FlowerParentEvent = { id: 'receipt', canonical_ordinal: 3, kind: 'report', parent_thread_id: 'thread-1',
      source_thread_id: 'child', source_turn_id: 'child-turn', source_run_id: 'child-run', source_entry_id: 'child-entry', received_at: new Date(1).toISOString(), admitted: false };
    const before = buildFlowerTimelineEntries(thread({ messages }), [event]);
    const after = buildFlowerTimelineEntries(thread({ messages, timeline_decorations: [{
      decoration_id: 'compact', kind: 'context_compaction', ordinal: 0,
      anchor: { target_kind: 'message', message_id: 'new', edge: 'after' },
      compaction: { operation_id: 'compact', turn_id: 'turn', canonical_ordinal: 6, phase: 'complete', status: 'compacted', updated_at_ms: 3 },
    }] }), [event]);
    for (const key of ['message:old', 'parent-event:receipt']) expect(after.find(entry => entry.key === key)).toBe(before.find(entry => entry.key === key));
    expect(after.at(-1)?.key).toBe('timeline-decoration:compact');
  });
  it('orders multiple compactions by first canonical lifecycle among parent events and preserves position on completion', () => {
    const message = { id: 'anchor', role: 'assistant' as const, content: 'Before compression', status: 'complete' as const, canonical_ordinal: 2, created_at_ms: 100 };
    const compact = (id: string, ordinal: number, phase: 'start' | 'complete' = 'start') => ({
      decoration_id: id, kind: 'context_compaction' as const, ordinal: 0,
      anchor: { target_kind: 'message' as const, message_id: 'anchor', edge: 'after' as const },
      compaction: { operation_id: id, turn_id: 'turn', canonical_ordinal: ordinal, phase,
        status: phase === 'start' ? 'compacting' as const : 'compacted' as const, updated_at_ms: 100 - ordinal },
    });
    const event: FlowerParentEvent = { id: 'event', canonical_ordinal: 4, kind: 'report', parent_thread_id: 'thread-1',
      source_thread_id: 'child', source_turn_id: 'child-turn', source_run_id: 'child-run', source_entry_id: 'child-entry', received_at: new Date(1).toISOString(), admitted: false };
    const build = (phase: 'start' | 'complete') => buildFlowerTimelineEntries(thread({ messages: [message], timeline_decorations: [compact('later', 5, phase), compact('earlier', 3, phase)] }), [event]);
    const keys = ['message:anchor', 'timeline-decoration:earlier', 'parent-event:event', 'timeline-decoration:later'];
    expect(build('start').map(entry => entry.key)).toEqual(keys);
    expect(build('complete').map(entry => entry.key)).toEqual(keys);
  });

  it('interleaves parent events by canonical position despite rewritten clocks without reordering messages and refreshes with the same message array', () => {
    const messages: FlowerThreadSnapshot['messages'] = [
      { id: 'user', role: 'user', content: 'Research', status: 'complete', created_at_ms: 1000, canonical_ordinal: 2 },
      { id: 'assistant', role: 'assistant', content: 'Results', status: 'complete', created_at_ms: 30, canonical_ordinal: 4 },
    ];
    const report: FlowerParentEvent = { id: 'report', canonical_ordinal: 3, kind: 'report', parent_thread_id: 'thread-1', source_thread_id: 'child',
      source_turn_id: 'turn-child', source_run_id: 'run-child', source_entry_id: 'entry-child', received_at: new Date(20).toISOString(), admitted: false };
    const value = thread({ messages, parent_events: { thread_id: 'thread-1', events: [report] } });
    const initial = buildFlowerTimelineEntries(value);
    expect(initial.map(entry => entry.key)).toEqual(['message:user', 'parent-event:report', 'message:assistant']);
    const events = [{ ...report, admitted: true, message: 'Complete report' }, { ...report, id: 'failed', canonical_ordinal: 5, kind: 'failed' as const, received_at: new Date(40).toISOString() }];
    const updated = buildFlowerTimelineEntries(value, events);
    expect(updated.map(entry => entry.key)).toEqual(['message:user', 'parent-event:report', 'message:assistant', 'parent-event:failed']);
    expect(updated[1]).toMatchObject({ event: { admitted: true, message: 'Complete report' } });
    expect(buildFlowerTimelineEntries(value, events)).toBe(updated);
    expect(buildFlowerTimelineEntries(thread({ messages }), [report, report, { ...report, id: 'inherited', parent_thread_id: 'ancestor' }]).filter(entry => entry.type === 'parent_event')).toHaveLength(2);
  });

  it('preserves same-record item order, canonical receipt pagination and uncommitted tail order', () => {
    const messages: FlowerThreadSnapshot['messages'] = [
      { id: 'user', role: 'user', content: 'Work', status: 'complete', canonical_ordinal: 2, created_at_ms: 100 },
      { id: 'thinking', role: 'assistant', content: 'Reasoning', status: 'complete', canonical_ordinal: 3, created_at_ms: 90 },
      { id: 'draft', role: 'assistant', content: 'Draft', status: 'complete', canonical_ordinal: 3, created_at_ms: 80 },
      { id: 'tail-a', role: 'assistant', content: 'First tail', status: 'streaming', created_at_ms: 10 },
      { id: 'tail-b', role: 'assistant', content: 'Second tail', status: 'streaming', created_at_ms: 5 },
    ];
    const event: FlowerParentEvent = { id: 'first', canonical_ordinal: 4, kind: 'report', parent_thread_id: 'thread-1', source_thread_id: 'child',
      source_turn_id: 'child-turn', source_run_id: 'child-run', source_entry_id: 'child-entry', received_at: new Date(0).toISOString(), admitted: false };
    const value = thread({ messages });
    const rows = buildFlowerTimelineEntries(value, [{ ...event, id: 'late', canonical_ordinal: 6 }, event]);
    expect(rows.map(row => row.key)).toEqual(['message:user', 'message:thinking', 'message:draft', 'parent-event:first', 'parent-event:late', 'message:tail-a', 'message:tail-b']);
    expect(buildFlowerTimelineEntries(value, [event]).filter(row => row.type === 'message').map(row => row.key)).toEqual(messages.map(message => 'message:' + message.id));
  });
  it('keeps transient run progress out of the canonical message timeline', () => {
    const user = {
      id: 'user:turn-live', turn_id: 'turn-live', role: 'user' as const,
      content: 'continue', status: 'complete' as const, created_at_ms: 10,
    };
    const waiting = buildFlowerTimelineEntries(thread({
      status: 'running', active_run_id: 'run-live',
      run_progress: { phase: 'waiting_response', run_id: 'run-live', turn_id: 'turn-live' },
      messages: [user],
    }));
    expect(waiting.map((entry) => entry.type)).toEqual(['message']);

    const thinking = buildFlowerTimelineEntries(thread({
      status: 'running', active_run_id: 'run-live',
      run_progress: { phase: 'streaming', run_id: 'run-live', turn_id: 'turn-live' },
      messages: [user, {
        id: 'thinking:turn-live', turn_id: 'turn-live', role: 'assistant', content: '',
        status: 'streaming', created_at_ms: 11, live: true,
        blocks: [{ type: 'thinking', content: 'Inspecting the request' }],
      }],
    }));
    expect(thinking.map((entry) => entry.type)).toEqual(['message']);
    expect(thinking.some(entry => entry.type === 'message' && entry.blocks.some(block => block.type === 'content' && block.block_type === 'thinking'))).toBe(false);
  });

  it('omits reasoning while preserving ordered assistant text and tool activity', () => {
    const messages = [
      { id: 'user:turn-1', role: 'user' as const, content: 'run both', status: 'complete' as const, created_at_ms: 10 },
      { id: 'thinking:turn-1:1', role: 'assistant' as const, content: '', status: 'complete' as const, created_at_ms: 50, blocks: [{ type: 'thinking' as const, content: 'first' }] },
      { id: 'tool:turn-1:call-1', role: 'assistant' as const, content: '', status: 'complete' as const, created_at_ms: 20, blocks: [activityTimeline({ items: [activityItem({ item_id: 'call-1', tool_id: 'call-1' })] })] },
      { id: 'thinking:turn-1:2', role: 'assistant' as const, content: '', status: 'complete' as const, created_at_ms: 40, blocks: [{ type: 'thinking' as const, content: 'second' }] },
      { id: 'tool:turn-1:call-2', role: 'assistant' as const, content: '', status: 'complete' as const, created_at_ms: 30, blocks: [activityTimeline({ items: [activityItem({ item_id: 'call-2', tool_id: 'call-2' })] })] },
      { id: 'assistant:turn-1:1', role: 'assistant' as const, content: 'done', status: 'complete' as const, created_at_ms: 1 },
    ];

    const entries = buildFlowerTimelineEntries(thread({ messages }));
    expect(entries.filter((entry) => entry.type === 'message').map((entry) => entry.message.id)).toEqual(
      ['user:turn-1', 'tool:turn-1:call-1', 'tool:turn-1:call-2', 'assistant:turn-1:1'],
    );
    expect(entries.filter(entry => entry.type === 'message').flatMap(entry => entry.type === 'message'
      ? entry.blocks.filter(block => block.type === 'content').map(block => block.type === 'content' ? block.content : '') : [])).toEqual(['run both', 'done']);
  });

  it('joins visible content blocks around embedded reasoning without crossing tool boundaries', () => {
    const embeddedMessage = { id: 'assistant-before', role: 'assistant' as const, content: '', status: 'complete' as const, created_at_ms: 1,
      blocks: [{ type: 'markdown' as const, content: 'Before reasoning.' }, { type: 'thinking' as const, content: 'private reasoning' }, { type: 'markdown' as const, content: 'After reasoning.' }] };
    const entries = buildFlowerTimelineEntries(thread({ messages: [
      embeddedMessage,
      { id: 'thinking-only', role: 'assistant', content: '', status: 'complete', created_at_ms: 2, blocks: [{ type: 'thinking', content: 'more private reasoning' }] },
      { id: 'tool-boundary', role: 'assistant', content: '', status: 'complete', created_at_ms: 3, blocks: [activityTimeline()] },
      { id: 'assistant-after', role: 'assistant', content: 'The tool result is ready.', status: 'complete', created_at_ms: 4 },
    ] }));
    const messages = entries.filter((entry): entry is Extract<typeof entry, { type: 'message' }> => entry.type === 'message');
    expect(messages.map(entry => entry.message.id)).toEqual(['assistant-before', 'tool-boundary', 'assistant-after']);
    expect(messages[0]?.blocks).toMatchObject([
      { type: 'content', content: 'Before reasoning.' },
      { type: 'content', content: 'After reasoning.' },
    ]);
    expect(messages[1]?.blocks[0]?.type).toBe('activity');
    expect(messages[2]?.blocks[0]).toMatchObject({ type: 'content', content: 'The tool result is ready.' });
    expect(JSON.stringify(entries)).not.toContain('private reasoning');
    expect(messages[0]?.message.blocks).toEqual([
      { type: 'markdown', content: 'Before reasoning.' },
      { type: 'markdown', content: 'After reasoning.' },
    ]);
    expect(messages[0]?.message).not.toBe(embeddedMessage);
    expect(embeddedMessage.blocks[1]?.content).toBe('private reasoning');
  });

  it('does not create an empty transcript row for a body-pending reasoning item', () => {
    const entries = buildFlowerTimelineEntries(thread({ messages: [{
      id: 'reasoning-pending', role: 'assistant', content: '', status: 'complete', created_at_ms: 1,
      body_pending: { kind: 'text', bytes: 12000 }, blocks: [{ type: 'thinking', content: '' }],
    }] }));
    expect(entries).toEqual([]);
  });

  it('does not render duplicate message identities twice', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        { id: 'assistant-duplicate', role: 'assistant', content: 'same reply', status: 'complete', created_at_ms: 1 },
        { id: 'assistant-duplicate', role: 'assistant', content: 'same reply', status: 'complete', created_at_ms: 2 },
      ],
    }));

    expect(entries.filter((entry) => entry.type === 'message')).toHaveLength(1);
  });

  it('keeps an input response as one ordered structured receipt', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [{
        id: 'interaction-answer',
        thread_id: 'thread-1',
        turn_id: 'turn-1',
        run_id: 'run-1',
        role: 'user',
        content: 'Second question?\nsecond answer\n\nFirst question?\nfirst answer',
        status: 'complete',
        created_at_ms: 2,
        blocks: [{
          type: 'input-response',
          questions: [
            { question_id: 'second', question: 'Second question?', answer: 'second answer' },
            { question_id: 'first', question: 'First question?', answer: 'first answer' },
          ],
        }],
      }],
    }));

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: 'message',
      blocks: [{
        type: 'input_response',
        block: {
          questions: [
            { question_id: 'second', question: 'Second question?', answer: 'second answer' },
            { question_id: 'first', question: 'First question?', answer: 'first answer' },
          ],
        },
      }],
    });
  });

  it('recognizes a canonical declined tool from the rendered timeline without an approval marker', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [{
        id: 'assistant-declined',
        role: 'assistant',
        content: '',
        status: 'error',
        created_at_ms: 2,
        blocks: [activityTimeline({
          items: [activityItem({ status: 'declined', approval_state: undefined })],
          summary: {
            status: 'declined',
            severity: 'quiet',
            needs_attention: false,
            total_items: 1,
            counts: { declined: 1 },
          },
        })],
      }],
    }));

    expect(flowerTimelineHasUserRejectedTool(entries)).toBe(true);
  });

  it('keeps a canonical reference-only user message visible', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [{
        id: 'entry-user-reference-only',
        turn_id: 'turn-reference-only',
        role: 'user',
        content: '',
        status: 'complete',
        created_at_ms: 20,
        references: [{
          reference_id: 'ref-text',
          kind: 'text',
          label: 'Quoted selection',
          text: 'Only the linked reference is visible.',
        }],
      }],
    }));

    expect(entries).toHaveLength(1);
    expect(entries[0]?.type).toBe('message');
    if (entries[0]?.type !== 'message') throw new Error('expected canonical message entry');
    expect(entries[0].blocks).toEqual([]);
    expect(entries[0].message.references?.[0]?.reference_id).toBe('ref-text');
  });

  it('projects server queued turns as non-message entries with attachments and linked context', () => {
    const contextAction = {
      schema_version: 2,
      action_id: 'assistant.ask.flower',
      provider: 'flower',
      target: { target_id: 'current', locality: 'auto' },
      source: { surface: 'file_browser' },
      context: [{ kind: 'file_path', path: '/workspace/app.ts', is_directory: false }],
      presentation: { label: 'Ask Redi', priority: 100 },
    };
    const entries = buildFlowerTimelineEntries(thread({
      queued_turn_count: 1,
      queued_turns: [{
        queue_id: 'queue-queued-1',
        prompt: 'Inspect the attachment',
        created_at_ms: 20,
        attachments: [
          { attachment_id: 'image-1', name: 'screenshot.png', mime_type: 'image/png', size_bytes: 512, url: '/api/uploads/image-1' },
          { attachment_id: 'file-1', name: 'notes.txt', mime_type: 'text/plain', size_bytes: 128, url: '/api/uploads/file-1' },
        ],
        context_action: contextAction,
      }],
    }));

    expect(entries).toHaveLength(1);
    expect(entries[0]?.type).toBe('queued_turn');
    if (entries[0]?.type !== 'queued_turn') throw new Error('expected queued turn entry');
    expect(entries[0].turn.context_action).toEqual(contextAction);
    expect(entries[0].blocks.map((block) => block.type)).toEqual(['image', 'file', 'content']);
  });

  it('keeps duplicate queued prompts distinct by queue identity', () => {
    const entries = buildFlowerTimelineEntries(thread({
      queued_turn_count: 2,
      queued_turns: [
        { queue_id: 'queue-queued-a', prompt: 'continue', created_at_ms: 20 },
        { queue_id: 'queue-queued-b', prompt: 'continue', created_at_ms: 21 },
      ],
    }));

    expect(entries.map((entry) => entry.key)).toEqual([
      'queued-turn:thread-1:queue-queued-a',
      'queued-turn:thread-1:queue-queued-b',
    ]);
  });

  it('keeps queued product state separate from canonical user messages until the queue patch clears it', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [{
        id: 'entry-user-canonical',
        turn_id: 'turn-admitted',
        role: 'user',
        content: 'canonical prompt',
        status: 'complete',
        created_at_ms: 20,
      }],
      queued_turn_count: 1,
      queued_turns: [{ queue_id: 'queue-admitting', prompt: 'queued prompt', created_at_ms: 19 }],
    }));

    expect(entries.map((entry) => entry.type)).toEqual(['message', 'queued_turn']);
    expect(entries[0]?.key).toBe('message:entry-user-canonical');
    expect(entries[1]?.key).toBe('queued-turn:thread-1:queue-admitting');
  });

  it('rejects malformed queued attachments instead of synthesizing partial content', () => {
    expect(() => buildFlowerTimelineEntries(thread({
      queued_turn_count: 1,
      queued_turns: [{
        queue_id: 'queue-invalid-attachment',
        prompt: 'inspect',
        created_at_ms: 20,
        attachments: [{ attachment_id: '', name: 'notes.txt', mime_type: 'text/plain', size_bytes: 128 }],
      }],
    }))).toThrow(/queued turn queue-invalid-attachment attachment 0 is invalid/);
  });

  it.each([
    { name: 'image', kinds: ['image'] },
    { name: 'file', kinds: ['file'] },
    { name: 'mixed', kinds: ['image', 'file'] },
  ] as const)('keeps canonical message text beside $name attachments', ({ kinds }) => {
    const body = 'Inspect these files.\n\nKeep the complete message body.';
    const snapshot = applyFlowerRuntimeCurrentView(thread(), {
      thread_id: 'thread-1', view_version: 1, activity: 'idle',
      items: [{
        id: 'entry-mixed', turn_id: 'turn-mixed', run_id: 'run-mixed',
        ordinal: 1, kind: 'user', text: body,
        attachments: kinds.map((kind) => kind === 'image'
          ? { name: 'screen.png', mime_type: 'image/png', size_bytes: 12, url: '/uploads/image-1' }
          : { name: 'notes.txt', mime_type: 'text/plain', size_bytes: 8, url: '/uploads/file-1' }),
      }],
    });
    // Runtime items keep text in content and only attachments in blocks.
    expect(snapshot.messages[0]?.content).toBe(body);
    expect(snapshot.messages[0]?.blocks?.map(block => block.type)).toEqual(kinds);
    const entry = buildFlowerTimelineEntries(snapshot)[0];
    if (entry?.type !== 'message') throw new Error('expected message entry');
    expect(entry.blocks.map(block => block.type)).toEqual([...kinds, 'content']);
    expect(entry.blocks.at(-1)).toMatchObject({
      type: 'content', key: 'entry-mixed:content', block_type: 'markdown', content: body,
    });
    expect(new Set(entry.blocks.map(block => block.key)).size).toBe(entry.blocks.length);
  });

  it('keeps structured user text beside attachments without duplicating aggregate content', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [{
        id: 'entry-attachments',
        thread_id: 'thread-1',
        turn_id: 'turn-attachments',
        run_id: 'run-attachments',
        role: 'user',
        content: 'Inspect these files.',
        status: 'complete',
        created_at_ms: 2,
        blocks: [
          { type: 'image', src: '/api/uploads/image-1', alt: 'Screenshot' },
          { type: 'file', name: 'notes.txt', size: 12, mimeType: 'text/plain', url: '/api/uploads/file-1' },
          { type: 'markdown', content: 'Inspect these files.' },
        ],
      }],
    }));

    const entry = entries[0];
    expect(entry?.type).toBe('message');
    if (entry?.type !== 'message') throw new Error('expected message entry');
    expect(entry.blocks.map((block) => block.type)).toEqual(['image', 'file', 'content']);
    expect(entry.blocks.filter(block => block.type === 'content').map(block => block.content)).toEqual(['Inspect these files.']);
  });

  it.each(['', ' \n '])('keeps attachment-only messages free of empty body blocks (%j)', (content) => {
    const entry = buildFlowerTimelineEntries(thread({ messages: [{
      id: 'image-only', role: 'user', content, status: 'complete', created_at_ms: 2,
      blocks: [{ type: 'image', src: '/uploads/image' }, { type: 'file', name: 'notes.txt', size: 8, mimeType: 'text/plain' }],
    }] }))[0];
    if (entry?.type !== 'message') throw new Error('expected message entry');
    expect(entry.blocks.map(block => block.type)).toEqual(['image', 'file']);
  });

  it('keeps canonical activity render identity when final projection moves its block', () => {
    const runningTimeline = activityTimeline({
      thread_id: 'thread-1',
      summary: {
        status: 'running',
        severity: 'normal',
        needs_attention: true,
        total_items: 1,
        counts: { running: 1 },
      },
      items: [activityItem({
        status: 'running',
        severity: 'normal',
        needs_attention: true,
        renderer: 'terminal',
        payload: { command: 'npm test', output: 'running\n' },
      })],
    });
    const completedTimeline = activityTimeline({
      thread_id: 'thread-1',
      items: [activityItem({
        renderer: 'terminal',
        payload: { command: 'npm test', output: 'done\n', exit_code: 0 },
      })],
    });
    const running = buildFlowerTimelineEntries(thread({
      status: 'running',
      messages: [{
        id: 'turn-1',
        role: 'assistant',
        content: '',
        status: 'streaming',
        created_at_ms: 2,
        active_cursor: true,
        blocks: [runningTimeline],
      }],
    }));
    const completed = buildFlowerTimelineEntries(thread({
      messages: [{
        id: 'turn-1',
        role: 'assistant',
        content: 'Running tests.\n\nDone.',
        status: 'complete',
        created_at_ms: 2,
        blocks: [
          { type: 'markdown', content: 'Running tests.' },
          completedTimeline,
          { type: 'markdown', content: 'Done.' },
        ],
      }],
    }));
    const runningEntry = running.find((entry) => entry.type === 'message');
    const completedEntry = completed.find((entry) => entry.type === 'message');
    const runningActivity = runningEntry?.type === 'message'
      ? runningEntry.blocks.find((block) => block.type === 'activity')
      : undefined;
    const completedActivity = completedEntry?.type === 'message'
      ? completedEntry.blocks.find((block) => block.type === 'activity')
      : undefined;

    expect(completedEntry?.key).toBe(runningEntry?.key);
    expect(completedActivity?.key).toBe(runningActivity?.key);
    expect(completedActivity?.block_index).toBe(1);
  });

  it('keeps message block order across content, activity, and final content', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-1',
          role: 'assistant',
          content: 'I will inspect.\n\nFinal answer.',
          status: 'complete',
          created_at_ms: 2,
          blocks: [
            { type: 'markdown', content: 'I will inspect.' },
            activityTimeline(),
            { type: 'markdown', content: 'Final answer.' },
          ],
        },
      ],
    }));

    expect(entries).toHaveLength(1);
    const first = entries[0];
    expect(first?.type).toBe('message');
    if (first?.type !== 'message') throw new Error('expected message entry');
    expect(first.blocks.map((block) => block.type)).toEqual(['content', 'activity', 'content']);
    expect(first.blocks.map((block) => (
      block.type === 'content' ? block.content : block.type === 'activity' ? block.block.run_id : ''
    ))).toEqual([
      'I will inspect.',
      'run-1',
      'Final answer.',
    ]);
  });

  it('keeps separate activity segments between assistant text blocks', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-ordered',
          role: 'assistant',
          content: '',
          status: 'complete',
          created_at_ms: 2,
          blocks: [
            { type: 'markdown', content: 'I will inspect.' },
            activityTimeline({
              run_id: 'run-terminal',
              items: [activityItem({
                item_id: 'tool-terminal',
                tool_id: 'tool-terminal',
                tool_name: 'terminal_exec',
                renderer: 'terminal',
                label: 'ls -la',
                payload: { command: 'ls -la' },
              })],
            }),
            { type: 'markdown', content: 'Now I will read a file.' },
            activityTimeline({
              run_id: 'run-file',
              items: [activityItem({
                item_id: 'tool-file',
                tool_id: 'tool-file',
                tool_name: 'file.read',
                renderer: 'file',
                label: 'package.json',
                payload: { operation: 'read', display_name: 'package.json' },
              })],
            }),
            { type: 'markdown', content: 'Done.' },
          ],
        },
      ],
    }));

    const first = entries[0];
    expect(first?.type).toBe('message');
    if (first?.type !== 'message') throw new Error('expected message entry');
    expect(first.blocks.map((block) => block.type)).toEqual(['content', 'activity', 'content', 'activity', 'content']);
    expect(first.blocks.map((block) => (
      block.type === 'activity' ? block.block.items[0]?.label : block.type === 'content' ? block.content : ''
    ))).toEqual([
      'I will inspect.',
      'ls -la',
      'Now I will read a file.',
      'package.json',
      'Done.',
    ]);
  });

  it('keeps adjacent todo and subagent activity segments separate', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-adjacent-activity',
          role: 'assistant',
          content: '',
          status: 'complete',
          created_at_ms: 2,
          blocks: [
            activityTimeline({
              run_id: 'run-todos',
              items: [activityItem({
                item_id: 'tool:todos',
                tool_id: 'todos',
                tool_name: 'todo_write',
                renderer: 'todos',
                label: 'Update plan',
                payload: { items: [{ text: 'Inspect projection', status: 'completed' }] },
              })],
            }),
            activityTimeline({
              run_id: 'run-subagents',
              items: [activityItem({
                item_id: 'tool:subagents',
                tool_id: 'subagents',
                tool_name: 'subagent_manage',
                renderer: 'structured',
                label: 'Research sources',
                payload: { task_name: 'Research sources', status: 'completed' },
              })],
            }),
          ],
        },
      ],
    }));

    const first = entries[0];
    expect(first?.type).toBe('message');
    if (first?.type !== 'message') throw new Error('expected message entry');
    expect(first.blocks.map((block) => block.type)).toEqual(['activity', 'activity']);
    expect(first.blocks.map((block) => (block.type === 'activity' ? block.block.items[0]?.tool_name : ''))).toEqual([
      'todo_write',
      'subagent_manage',
    ]);
  });

  it('keeps activity-only assistant messages visible', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-tools',
          role: 'assistant',
          content: '',
          status: 'complete',
          created_at_ms: 2,
          blocks: [activityTimeline()],
        },
      ],
    }));

    expect(entries).toHaveLength(1);
    const first = entries[0];
    expect(first?.type).toBe('message');
    if (first?.type !== 'message') throw new Error('expected message entry');
    expect(first.blocks).toHaveLength(1);
    expect(first.blocks[0]?.type).toBe('activity');
  });

  it('inserts context compaction decorations before their anchored message', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'user-1',
          role: 'user',
          content: 'Hello',
          status: 'complete',
          created_at_ms: 1,
        },
        {
          id: 'assistant-1',
          role: 'assistant',
          content: 'Working.',
          status: 'complete',
          created_at_ms: 2,
          blocks: [{ type: 'markdown', content: 'Working.' }],
        },
      ],
      timeline_decorations: [{
        decoration_id: 'context-compaction:compact-1',
        kind: 'context_compaction',
        anchor: {
          target_kind: 'message',
          message_id: 'assistant-1',
          edge: 'before',
        },
        ordinal: 0,
        compaction: {
          operation_id: 'compact-1', turn_id: 'turn-1', canonical_ordinal: 1,
          run_id: 'run-1',
          phase: 'complete',
          status: 'compacted',
          tokens_before: 900,
          tokens_after_estimate: 200,
          updated_at_ms: 3,
        },
      }],
    }));

    expect(entries.map((entry) => entry.type)).toEqual(['message', 'context_compaction', 'message']);
    const divider = entries[1];
    expect(divider?.type).toBe('context_compaction');
    if (divider?.type !== 'context_compaction') throw new Error('expected context compaction entry');
    expect(divider.decoration.compaction.status).toBe('compacted');
  });

  it('inserts context compaction decorations between activity items', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-1',
          role: 'assistant',
          content: '',
          status: 'complete',
          created_at_ms: 2,
          blocks: [activityTimeline({
            items: [
              activityItem({ item_id: 'tool-before', label: 'before' }),
              activityItem({ item_id: 'tool-after', label: 'after' }),
            ],
          })],
        },
      ],
      timeline_decorations: [{
        decoration_id: 'context-compaction:compact-between',
        kind: 'context_compaction',
        anchor: {
          target_kind: 'activity_item',
          message_id: 'assistant-1',
          block_index: 0,
          activity_item_id: 'tool-before',
          edge: 'after',
        },
        ordinal: 0,
        compaction: {
          operation_id: 'compact-between', turn_id: 'turn-1', canonical_ordinal: 1,
          phase: 'start',
          status: 'compacting',
          updated_at_ms: 3,
        },
      }],
    }));

    expect(entries.map((entry) => entry.type)).toEqual(['message', 'context_compaction', 'message']);
    const before = entries[0];
    const after = entries[2];
    expect(before?.type).toBe('message');
    expect(after?.type).toBe('message');
    if (before?.type !== 'message' || after?.type !== 'message') throw new Error('expected split message entries');
    expect(before.blocks[0]?.type).toBe('activity');
    expect(after.blocks[0]?.type).toBe('activity');
    if (before.blocks[0]?.type !== 'activity' || after.blocks[0]?.type !== 'activity') throw new Error('expected activity blocks');
    expect(before.blocks[0].block.items.map((item) => item.item_id)).toEqual(['tool-before']);
    expect(after.blocks[0].block.items.map((item) => item.item_id)).toEqual(['tool-after']);
  });

  it('keeps context compaction anchors stable across empty persisted block placeholders', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-1',
          role: 'assistant',
          content: '',
          status: 'canceled',
          created_at_ms: 2,
          blocks: [
            { type: 'markdown', content: 'Intro.' },
            { type: 'markdown', content: '' },
            activityTimeline({
              items: [
                activityItem({ item_id: 'tool-before-placeholder', label: 'before' }),
                activityItem({ item_id: 'tool-after-placeholder', label: 'after' }),
              ],
            }),
          ],
        },
      ],
      timeline_decorations: [{
        decoration_id: 'context-compaction:compact-placeholder-anchor',
        kind: 'context_compaction',
        anchor: {
          target_kind: 'activity_item',
          message_id: 'assistant-1',
          block_index: 2,
          activity_item_id: 'tool-before-placeholder',
          edge: 'after',
        },
        ordinal: 0,
        compaction: {
          operation_id: 'compact-placeholder-anchor', turn_id: 'turn-1', canonical_ordinal: 1,
          phase: 'complete',
          status: 'compacted',
          tokens_before: 26_104,
          tokens_after_estimate: 6_311,
          updated_at_ms: 3,
        },
      }],
    }));

    expect(entries.map((entry) => entry.type)).toEqual(['message', 'context_compaction', 'message']);
    const before = entries[0];
    const divider = entries[1];
    const after = entries[2];
    expect(before?.type).toBe('message');
    expect(divider?.type).toBe('context_compaction');
    expect(after?.type).toBe('message');
    if (before?.type !== 'message' || divider?.type !== 'context_compaction' || after?.type !== 'message') {
      throw new Error('expected split message around compaction divider');
    }
    expect(before.blocks.map((block) => block.type)).toEqual(['content', 'activity']);
    expect(after.blocks[0]?.type).toBe('activity');
    if (after.blocks[0]?.type !== 'activity') throw new Error('expected activity block after divider');
    expect(after.blocks[0].block.items.map((item) => item.item_id)).toEqual(['tool-after-placeholder']);
    expect(divider.decoration.compaction.status).toBe('compacted');
  });

  it('keeps context compaction decorations anchored after the final activity item', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-final-tool',
          role: 'assistant',
          content: '',
          status: 'canceled',
          created_at_ms: 2,
          blocks: [
            { type: 'markdown', content: '' },
            activityTimeline({
              items: [
                activityItem({ item_id: 'tool-before-final', label: 'before' }),
                activityItem({ item_id: 'tool-final', label: 'final' }),
              ],
            }),
          ],
        },
      ],
      timeline_decorations: [{
        decoration_id: 'context-compaction:compact-final-tool',
        kind: 'context_compaction',
        anchor: {
          target_kind: 'activity_item',
          message_id: 'assistant-final-tool',
          block_index: 1,
          activity_item_id: 'tool-final',
          edge: 'after',
        },
        ordinal: 0,
        compaction: {
          operation_id: 'compact-final-tool', turn_id: 'turn-1', canonical_ordinal: 1,
          phase: 'complete',
          status: 'compacted',
          tokens_before: 25_814,
          tokens_after_estimate: 10_151,
          updated_at_ms: 3,
        },
      }],
    }));

    expect(entries.map((entry) => entry.type)).toEqual(['message', 'context_compaction']);
    const messageEntry = entries[0];
    const divider = entries[1];
    expect(messageEntry?.type).toBe('message');
    expect(divider?.type).toBe('context_compaction');
    if (messageEntry?.type !== 'message' || divider?.type !== 'context_compaction') {
      throw new Error('expected final activity item divider after message');
    }
    expect(messageEntry.blocks[0]?.type).toBe('activity');
    if (messageEntry.blocks[0]?.type !== 'activity') throw new Error('expected activity block before divider');
    expect(messageEntry.blocks[0].block.items.map((item) => item.item_id)).toEqual(['tool-before-final', 'tool-final']);
    expect(divider.decoration.compaction.operation_id).toBe('compact-final-tool');
  });

  it('keeps context compaction anchors on the original block index after multiple empty placeholders', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-natural-compact',
          role: 'assistant',
          content: 'first batch\n\nsecond batch\n\nthird batch',
          status: 'canceled',
          created_at_ms: 2,
          blocks: [
            { type: 'markdown', content: '' },
            activityTimeline({
              items: [activityItem({ item_id: 'tool:preamble', label: 'preamble' })],
            }),
            { type: 'markdown', content: 'first batch' },
            activityTimeline({
              items: [
                activityItem({ item_id: 'tool:first-1', label: 'first 1' }),
                activityItem({ item_id: 'tool:first-2', label: 'first 2' }),
              ],
            }),
            { type: 'markdown', content: 'second batch' },
            activityTimeline({
              items: [activityItem({ item_id: 'tool:second-1', label: 'second 1' })],
            }),
            { type: 'markdown', content: 'third batch' },
            activityTimeline({
              items: [
                activityItem({ item_id: 'tool:third-1', label: 'third 1' }),
                activityItem({ item_id: 'tool:third-final', label: 'third final' }),
              ],
            }),
          ],
        },
      ],
      timeline_decorations: [{
        decoration_id: 'context-compaction:natural-threshold',
        kind: 'context_compaction',
        anchor: {
          target_kind: 'activity_item',
          message_id: 'assistant-natural-compact',
          block_index: 7,
          activity_item_id: 'tool:third-final',
          edge: 'after',
        },
        ordinal: 0,
        compaction: {
          operation_id: 'natural-threshold', turn_id: 'turn-1', canonical_ordinal: 1,
          phase: 'complete',
          status: 'compacted',
          tokens_before: 25_814,
          tokens_after_estimate: 10_151,
          updated_at_ms: 3,
        },
      }],
    }));

    expect(entries.map((entry) => entry.type)).toEqual(['message', 'context_compaction']);
    const messageEntry = entries[0];
    const divider = entries[1];
    expect(messageEntry?.type).toBe('message');
    expect(divider?.type).toBe('context_compaction');
    if (messageEntry?.type !== 'message' || divider?.type !== 'context_compaction') {
      throw new Error('expected divider after final original-index activity item');
    }
    const activityBlocks = messageEntry.blocks.filter((block): block is Extract<typeof block, { type: 'activity' }> => block.type === 'activity');
    expect(activityBlocks.map((block) => block.block_index)).toEqual([1, 3, 5, 7]);
    expect(activityBlocks.at(-1)?.block.items.map((item) => item.item_id)).toEqual(['tool:third-1', 'tool:third-final']);
    expect(divider.decoration.compaction.operation_id).toBe('natural-threshold');
  });

  it('rejects context compaction decorations without a valid anchor', () => {
    expect(() => buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-1',
          role: 'assistant',
          content: 'Done.',
          status: 'complete',
          created_at_ms: 2,
          blocks: [{ type: 'markdown', content: 'Done.' }],
        },
      ],
      timeline_decorations: [{
        decoration_id: 'context-compaction:compact-invalid',
        kind: 'context_compaction',
        anchor: {
          target_kind: 'message',
          message_id: '',
          edge: 'after',
        },
        ordinal: 3,
        compaction: {
          operation_id: 'compact-invalid', turn_id: 'turn-1', canonical_ordinal: 1,
          phase: 'start',
          status: 'compacting',
          updated_at_ms: 3,
        },
      }],
    }))).toThrow(/valid timeline anchor/);
  });

  it('does not render empty activity timeline blocks', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-empty-activity',
          role: 'assistant',
          content: '',
          status: 'complete',
          created_at_ms: 2,
          blocks: [activityTimeline({ items: [], summary: { status: 'success', severity: 'quiet', needs_attention: false, total_items: 0, counts: {} } })],
        },
      ],
    }));

    expect(entries).toHaveLength(0);
  });

  it('does not keep empty streaming messages without an active cursor', () => {
    const entries = buildFlowerTimelineEntries(thread({
      status: 'running',
      messages: [
        {
          id: 'assistant-streaming-empty',
          role: 'assistant',
          content: '',
          status: 'streaming',
          created_at_ms: 2,
        },
      ],
    }));

    expect(entries).toHaveLength(0);
  });

  it('keeps empty active cursor messages visible', () => {
    const entries = buildFlowerTimelineEntries(thread({
      status: 'running',
      messages: [
        {
          id: 'assistant-active-cursor',
          role: 'assistant',
          content: '',
          status: 'streaming',
          active_cursor: true,
          created_at_ms: 2,
        },
      ],
    }));

    expect(entries).toHaveLength(1);
    expect(entries[0]?.type).toBe('message');
  });

  it('keeps only the latest active cursor in a running thread', () => {
    const entries = buildFlowerTimelineEntries(thread({
      status: 'running',
      messages: [
        {
          id: 'assistant-old-active',
          role: 'assistant',
          content: 'Older partial output',
          status: 'streaming',
          active_cursor: true,
          created_at_ms: 2,
          blocks: [{ type: 'markdown', content: 'Older partial output' }],
        },
        {
          id: 'assistant-empty-stale-active',
          role: 'assistant',
          content: '',
          status: 'streaming',
          active_cursor: true,
          created_at_ms: 3,
        },
        {
          id: 'assistant-current-active',
          role: 'assistant',
          content: '',
          status: 'streaming',
          active_cursor: true,
          created_at_ms: 4,
        },
      ],
    }));

    const messages = entries.filter((entry): entry is Extract<typeof entry, { type: 'message' }> => entry.type === 'message');
    expect(messages.map((entry) => entry.message.id)).toEqual(['assistant-old-active', 'assistant-current-active']);
    expect(messages.map((entry) => entry.message.active_cursor === true)).toEqual([false, true]);
  });

  it('preserves canonical running queued send message order while keeping one running cursor', () => {
    const entries = buildFlowerTimelineEntries(thread({
      status: 'running',
      messages: [
        {
          id: 'user-first',
          role: 'user',
          content: 'first request',
          status: 'complete',
          created_at_ms: 10,
        },
        {
          id: 'assistant-first',
          role: 'assistant',
          content: 'partial old answer',
          status: 'streaming',
          active_cursor: true,
          created_at_ms: 20,
          blocks: [{ type: 'markdown', content: 'partial old answer' }],
        },
        {
          id: 'user-second',
          role: 'user',
          content: 'second request',
          status: 'complete',
          created_at_ms: 30,
        },
        {
          id: 'assistant-current',
          role: 'assistant',
          content: '',
          status: 'streaming',
          active_cursor: true,
          created_at_ms: 40,
        },
      ],
    }));

    const messages = entries.filter((entry): entry is Extract<typeof entry, { type: 'message' }> => entry.type === 'message');
    expect(messages.map((entry) => entry.message.id)).toEqual([
      'user-first',
      'assistant-first',
      'user-second',
      'assistant-current',
    ]);
    expect(messages.map((entry) => entry.message.active_cursor === true)).toEqual([false, false, false, true]);
  });

  it('drops stale empty active cursor messages when the thread is no longer running', () => {
    for (const status of ['canceled', 'success', 'waiting_approval'] as const) {
      const entries = buildFlowerTimelineEntries(thread({
        status,
        messages: [
          {
            id: `assistant-stale-cursor-${status}`,
            role: 'assistant',
            content: '',
            status: 'streaming',
            active_cursor: true,
            created_at_ms: 2,
          },
        ],
      }));

      expect(entries, status).toHaveLength(0);
    }
  });

  it('keeps failure at turn level and invalidates a cached status-only transition', () => {
    const messages = [{ id: 'empty', role: 'assistant' as const, content: '', status: 'error' as const, created_at_ms: 2 }];
    const initial = thread({ messages, status: 'success' });
    expect(buildFlowerTimelineEntries(initial)).toEqual([]);
    const failed = buildFlowerTimelineEntries({ ...initial, status: 'failed' });
    expect(failed.map(entry => entry.type)).toEqual(['error']);
    expect(buildFlowerTimelineEntries(initial)).toEqual([]);
  });

  it('appends waiting input and thread errors as transcript entries', () => {
    const entries = buildFlowerTimelineEntries(thread({
      status: 'waiting_user',
      messages: [
        {
          id: 'assistant-1',
          role: 'assistant',
          content: 'I need a decision.',
          status: 'complete',
          created_at_ms: 2,
          blocks: [{ type: 'markdown', content: 'I need a decision.' }],
        },
      ],
      input_request: {
        prompt_id: 'prompt-1',
        message_id: 'assistant-1',
        tool_id: 'tool-ask',
        tool_name: 'user_ask',
        questions: [
          {
            id: 'choice',
            header: 'Decision',
            question: 'Continue?',
            response_mode: 'select_or_write',
            choices: [{ choice_id: 'yes', value: 'yes', label: 'Yes', kind: 'select' }],
          },
        ],
      },
      error: {
        code: 'failed',
        message: 'Provider stopped.',
      },
    }));

    expect(entries.map((entry) => entry.type)).toEqual(['message', 'input_request', 'error']);
  });

  it('uses message content as the transcript fallback when structured blocks are absent', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-content-only',
          role: 'assistant',
          content: '**content-only markdown**',
          status: 'complete',
          created_at_ms: 2,
        },
      ],
    }));

    expect(entries).toHaveLength(1);
    const first = entries[0];
    expect(first?.type).toBe('message');
    if (first?.type !== 'message') throw new Error('expected message entry');
    expect(first.blocks).toEqual([{
      type: 'content',
      key: 'assistant-content-only:content',
      block_index: 0,
      block_type: 'markdown',
      content: '**content-only markdown**',
    }]);
  });

  it('prefers structured message blocks over message content fallback', () => {
    const entries = buildFlowerTimelineEntries(thread({
      messages: [
        {
          id: 'assistant-with-blocks',
          role: 'assistant',
          content: 'Older content fallback',
          status: 'complete',
          created_at_ms: 2,
          blocks: [{ type: 'markdown', content: 'Structured answer.' }],
        },
      ],
    }));

    const first = entries[0];
    expect(first?.type).toBe('message');
    if (first?.type !== 'message') throw new Error('expected message entry');
    expect(first.blocks.map((block) => (block.type === 'content' ? block.content : 'activity'))).toEqual(['Structured answer.']);
  });

  it('preserves exact resource targets in timeline presentation', () => {
    for (const path of ['/one/app.ts', '/two/app.ts']) {
      const timeline = activityTimeline({ items: [activityItem({
        tool_name: 'file_read', renderer: 'file', target_refs: [{ kind: 'file', label: 'app.ts', path }],
        payload: { operation: 'read', display_name: 'app.ts' },
      })] });
      const entries = buildFlowerTimelineEntries(thread({ messages: [{
        id: 'file-target', role: 'assistant', content: '', status: 'complete', created_at_ms: 2, blocks: [timeline],
      }] }));
      const first = entries[0];
      if (first?.type !== 'message' || first.blocks[0]?.type !== 'activity') throw new Error('expected activity presentation');
      expect(first.blocks[0].block.items[0].target_refs).toEqual([{ kind: 'file', label: 'app.ts', path }]);
    }
  });

  it('keeps nested payloads available without accepting host-only path fields', () => {
    const timeline = activityTimeline({
      items: [activityItem({
        item_id: 'completion-1',
		tool_name: 'retired_tool',
        renderer: 'structured',
        payload: { result: { summary: 'done', details: 'ok' } },
      })],
    });

    const entries = buildFlowerTimelineEntries(thread({ messages: [{
      id: 'nested-payload', role: 'assistant', content: '', status: 'complete', created_at_ms: 2, blocks: [timeline],
    }] }));
    const first = entries[0];
    if (first?.type !== 'message' || first.blocks[0]?.type !== 'activity') throw new Error('expected activity presentation');
    expect(first.blocks[0].block.items[0]).toMatchObject({
      item_id: 'completion-1', payload: { result: { summary: 'done', details: 'ok' } },
    });
  });
});
